// Run from frontend after building backend. Uses the local two-origin configuration.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { createServer } from 'vite'
import { createFlashcardRouter } from '../../backend/dist/modules/flashcard/flashcard.routes.js'
import { createLearningPathRouter } from '../../backend/dist/modules/learning-path/learning-path.routes.js'
import { createApp } from '../../backend/dist/app.js'
import { readEnv } from '../../backend/dist/config/env.js'
import { createDatabase } from '../../backend/dist/database/client.js'
import { createAccountRouter } from '../../backend/dist/modules/account/account.routes.js'
import { createSessionVerifier } from '../../backend/dist/modules/auth/session-verifier.js'
import { createCourseRouter } from '../../backend/dist/modules/course/course.routes.js'
import { createLibraryRouter } from '../../backend/dist/modules/library/library.routes.js'
import { createDocumentIndexer } from '../../backend/dist/modules/library/document-indexer.js'
import { createAiService } from '../../backend/dist/modules/ai/ai.service.js'
import { createAiUsage } from '../../backend/dist/modules/ai/ai-usage.service.js'
import { processNextDocument } from '../../backend/dist/modules/library/document-worker.js'
import { createLocalObjectStorage } from '../../backend/dist/storage/object-storage.js'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'

const { hash } = createRequire(new URL('../../backend/package.json', import.meta.url))('bcryptjs')
const { chromium } = await import(
  process.argv[2] ? pathToFileURL(process.argv[2]).href : 'playwright-core'
)
const review = process.argv[3]
const matrix = process.argv[4] === '--matrix'
if (!['OFF', 'MOCK'].includes(review) || (matrix && review !== 'MOCK'))
  throw Error('Use OFF or MOCK')
if (process.env.AI_API_KEY || process.env.AI_GEMINI_FREE_TIER_CONFIRMED === '1')
  throw Error('Fixtures only')
const smoke = process.argv[4] === '--smoke'
// Keep headless tests separate from an interactive review session.
const uiPort = matrix || smoke ? 15431 : 15430
const pdf = await readFile(
  new URL('../../spikes/rag-provider/fixtures/documents/react-fundamentals.pdf', import.meta.url),
)

async function start(t) {
  const url = new URL(process.env.DATABASE_URL)
  if (
    process.env.NODE_ENV !== 'test' ||
    process.env.BRAINSPACE_RUN_DB_TESTS !== '1' ||
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.hostname !== '127.0.0.1' ||
    url.port !== '5434' ||
    url.pathname !== '/brainspace_test' ||
    url.username !== 'brainspace_app' ||
    url.search ||
    url.hash
  )
    throw new Error('Isolated test database required')
  const db = createDatabase(url.href)
  t.after(() => db.$disconnect())
  const [identity] =
    await db.$queryRaw`SELECT current_database() AS db, current_user AS role, EXISTS(SELECT 1 FROM pg_extension WHERE extname='vector') AS vector`
  assert.deepEqual(identity, { db: 'brainspace_test', role: 'brainspace_app', vector: true })
  const secret = randomBytes(32).toString('hex')
  const config = readEnv({
    NODE_ENV: 'test',
    CLIENT_URL: `http://localhost:${uiPort},http://127.0.0.1:${uiPort}`,
  })
  const verifySession = createSessionVerifier(db, secret)
  const root = await mkdtemp(join(tmpdir(), 'brainspace-browser-'))
  const storage = createLocalObjectStorage(root)
  t.after(() => rm(root, { recursive: true, force: true }))

  const mock = { calls: 0 }
  const provider = {
    metadata: {
      provider: 'gemini',
      generationModel: 'fixture',
      embeddingModel: 'gemini-embedding-2',
      dimension: 768,
      formatVersion: 'gemini2-qa-v1',
    },
    embed: (inputs, _, dispatch) =>
      dispatch(async () => ({ value: inputs.map(() => [1, ...Array(767).fill(0)]) })),
    generate: (input, _, dispatch) =>
      dispatch(async () => {
        const n = input.jsonSchema.properties.cards.maxItems
        const sources = input.context.map((s) => JSON.parse(s)).filter((s) => s.sourceId)
        const batch = mock.calls++
        const cards = Array.from({ length: n }, (_, i) => {
          const src = sources[i % sources.length]
          return {
            front:
              'Câu ' + (batch * 5 + i + 1) + ' · Đoạn ' + src.sourceId + ' nêu điều gì về React?',
            back: src.content.slice(0, 110),
            topicLabel: 'React',
            sourceId: src.sourceId,
          }
        })
        return { value: JSON.stringify({ cards }) }
      }),
  }
  const ai = createAiService(provider, createAiUsage(db), 30000)
  const indexer = createDocumentIndexer(db, ai)
  t.after(() => indexer.stop())
  const app = createApp(config, {
    verifySession,
    accountRouter: createAccountRouter(db, secret, verifySession, config, async () => {
      throw new Error('Mail disabled')
    }),
    courseRouter: createCourseRouter(db, verifySession),
    libraryRouter: createLibraryRouter(db, verifySession, storage, Date.now, indexer),
    learningPathRouter: createLearningPathRouter(db, verifySession),
    flashcardRouter: createFlashcardRouter(
      db,
      verifySession,
      secret,
      review === 'OFF' ? undefined : ai,
    ),
  })
  const api = app.listen(0, '127.0.0.1')
  t.after(() => api.close())
  await once(api, 'listening')
  const apiPort = api.address().port
  process.env.VITE_API_BASE_URL = `http://localhost:${apiPort}/api/v1`
  const vite = await createServer({
    envFile: false,
    cacheDir: join(root, 'vite'),
    server: { host: '127.0.0.1', port: uiPort, strictPort: true },
    logLevel: 'error',
  })
  t.after(() => vite.close())
  await vite.listen()
  return { db, storage, apiPort, mock, indexer }
}

test('FLASH-01 #30 · isolated Chrome, API, Auth, PostgreSQL, Shared AI', async (t) => {
  const { db, storage, mock, indexer, apiPort } = await start(t)
  const users = []
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: matrix || smoke,
    handleSIGINT: false,
  })
  t.diagnostic('Chrome ' + browser.version())
  const origin = 'http://127.0.0.1:' + uiPort
  async function login(page) {
    const email = randomUUID() + '@example.test'
    const password = randomBytes(20).toString('hex') + 'Aa1!'
    const { id } = await db.user.create({
      data: {
        email,
        displayName: 'Học viên',
        emailVerifiedAt: new Date(),
        passwordHash: await hash(password, 10),
      },
      select: { id: true },
    })
    users.push(id)
    await page.goto(origin + '/app/library/upload')
    await page.locator('input[type=email]').fill(email)
    await page.locator('input[type=password]').fill(password)
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
    await page.getByLabel('Chọn tệp', { exact: true }).waitFor()
    return id
  }
  try {
    for (const [width, height] of !matrix
      ? [[1280, 720]]
      : [
          [320, 568],
          [390, 844],
          [768, 1024],
          [1280, 720],
          [1440, 900],
        ]) {
      await t.test(width + '×' + height, async () => {
        const touch = width < 768
        const context = await browser.newContext({
          viewport: { width, height },
          hasTouch: touch,
          reducedMotion: width === 320 ? 'reduce' : 'no-preference',
        })
        const page = await context.newPage()
        page.setDefaultTimeout(10000)
        const errors = []
        page.on('pageerror', (e) => errors.push(e.name))
        let posts = 0
        page.on('request', (req) => {
          if (req.url().endsWith('/generate') && req.method() === 'POST') posts++
          if (/requestKey=|proof=|token=/i.test(req.url())) errors.push('private URL')
        })
        const main = page.getByRole('main')
        const button = (name) => main.getByRole('button', { name, exact: true })
        const link = (name) => main.getByRole('link', { name, exact: true })
        const dialog = page.getByRole('dialog')
        const confirm = (name) => dialog.getByRole('button', { name, exact: true }).click()
        async function check(name) {
          assert.equal(
            await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
            0,
            name,
          )
          if (process.env.FLASHCARD_SCREENSHOTS) {
            await page.mouse.move(1, 1)
            await page.evaluate(() => window.scrollTo(0, 0))
            await page.screenshot({
              path: join(process.env.FLASHCARD_SCREENSHOTS, name + '-' + width + '.png'),
              fullPage: true,
              animations: 'disabled',
            })
            if (name === 'detail' || name === 'flipped') {
              if (touch) await main.evaluate((el) => el.scrollIntoView({ block: 'start' }))
              await page.screenshot({
                path: join(process.env.FLASHCARD_SCREENSHOTS, name + '-view-' + width + '.png'),
                animations: 'disabled',
              })
            }
          }
        }
        // F-01: hold the first POST until after a real reload. Only that POST
        // reaches the test API. The manual retry gets a synthetic 429.
        async function saveWithDelayedCommit(save, suffix, count) {
          if (width !== 390) return button(save).click()
          const url = 'http://127.0.0.1:' + apiPort + '/api/v1/flashcard-decks' + suffix
          const before = await count()
          let first
          const keys = []
          await page.route(url, async (route) => {
            const request = route.request()
            if (request.method() !== 'POST') return route.continue()
            keys.push(request.postDataJSON().requestKey)
            if (!first) {
              first = request
              return route.abort()
            }
            return route.fulfill({
              status: 429,
              headers: { 'access-control-allow-origin': origin },
              json: { success: false, error: { code: 'RATE_LIMITED', message: 'Test' } },
            })
          })
          const lookup = button('Kiểm tra kết quả')
          await button(save).click()
          await lookup.click()
          await main.getByText(/Chưa tìm thấy bản ghi/).waitFor()
          await button(save).click()
          await main.getByText(/Có quá nhiều yêu cầu/).waitFor()
          await page.reload()
          await lookup.waitFor()
          assert.equal(await count(), before)
          const response = await page.request.fetch(first, { maxRedirects: 0 })
          assert.equal(response.status(), 201)
          await lookup.click()
          await lookup.waitFor({ state: 'hidden' })
          assert.equal(keys.length, 2)
          assert.ok(keys[0] && keys[0] === keys[1])
          assert.equal(await count(), before + 1)
          await page.unroute(url)
        }
        const ownerId = await login(page)
        await main
          .getByLabel('Chọn tệp', { exact: true })
          .setInputFiles({ name: 'react.pdf', buffer: pdf, mimeType: 'application/pdf' })
        await main.getByLabel('Tiêu đề', { exact: true }).fill('React căn bản')
        await button('Tải lên').click()
        await main.getByText(/UPLOADED/).waitFor()
        const documentUrl = page.url()
        await processNextDocument(db, storage, ownerId)
        await page.reload()
        await button('Lập chỉ mục AI').click()
        await Promise.all([
          page.waitForResponse((r) => r.url().endsWith('/index') && r.status() === 202),
          confirm('Đồng ý gửi'),
        ])
        await indexer.drain()
        await page.reload()
        await link('Tạo thẻ ghi nhớ').click()
        const initial = mock.calls
        if (review === 'OFF') {
          await main.getByText(/Tạo thẻ bằng AI đang tắt/).waitFor()
          assert.equal(await button('Tạo bằng AI').isDisabled(), true)
          await button('Tạo thủ công').click()
          await main.getByLabel('Tên bộ thẻ').waitFor()
        } else {
          await button('Tạo bản nháp').waitFor()
        }
        assert.equal(posts, 0)
        if (!matrix) {
          if (smoke) {
            await check('new')
            await context.close()
            return
          }
          console.info(
            'Flashcards ' +
              review +
              ' · ' +
              origin +
              ' · Đóng Chrome hoặc nhấn Ctrl+C để dọn fixture.',
          )
          await new Promise((resolve) => {
            process.once('SIGINT', resolve)
            browser.once('disconnected', resolve)
            page.once('close', resolve)
          })
          return
        }
        const field = (text) => main.getByLabel(text, { exact: true })
        await main.getByLabel(/Số thẻ/).fill('6')
        await button('Tạo bản nháp').click()
        await dialog.getByText(/Tối đa 2 lượt AI/).waitFor()
        await check('consent')
        await confirm('Hủy')
        assert.equal(posts, 0)
        await button('Tạo bản nháp').click()
        await dialog.getByRole('button', { name: 'Đồng ý gửi' }).dblclick()
        await button('Xác nhận lưu bộ thẻ').waitFor()
        assert.equal(posts, 1)
        assert.equal(mock.calls, initial + 2)
        assert.equal(await db.flashcardDeck.count({ where: { ownerId } }), 0)
        await main.getByText(/Đoạn nguồn gốc/).waitFor()
        await check('preview')
        const samples = [
          [
            'Props được dùng để làm gì trong React?',
            'Props truyền dữ liệu từ component cha xuống component con. Component con chỉ đọc các giá trị này.',
          ],
          [
            'State khác props ở điểm nào?',
            'Component nhận props từ bên ngoài và tự quản lý state của mình.',
          ],
          [
            'useState trả về những giá trị nào?',
            'Một mảng gồm giá trị state hiện tại và hàm cập nhật state.',
          ],
          [
            'Vì sao cần key khi hiển thị danh sách?',
            'Key giúp React nhận ra từng phần tử khi danh sách được sắp xếp, thêm hoặc xóa.',
          ],
          [
            'Khi nào nên dùng useEffect?',
            'Khi cần đồng bộ component với hệ thống bên ngoài, chẳng hạn như kết nối mạng hoặc bộ đếm thời gian.',
          ],
        ]
        await field('Tên bộ thẻ').fill('Kiến thức nền tảng React')
        await field('Mặt trước').fill(samples[0][0])
        await field('Mặt sau').fill(samples[0][1])
        await button('Thẻ sau').click()
        await button('Bỏ thẻ').click()
        await confirm('Bỏ thẻ')
        for (let i = 1; i < samples.length; i++) {
          await button('Thẻ ' + (i + 1)).click()
          await field('Mặt trước').fill(samples[i][0])
          await field('Mặt sau').fill(samples[i][1])
        }
        await button('Thẻ 1').click()
        const [question, answer] = samples[0]
        assert.equal(await field('Mặt trước').inputValue(), question)
        assert.equal(await field('Mặt sau').inputValue(), answer)
        await button('Xác nhận lưu bộ thẻ').click()
        await button('Đổi tên').waitFor()
        const saved = page.url()
        const source = main.getByRole('link', { name: /Tài liệu nguồn.*React căn bản/ })
        assert.equal(new URL(await source.getAttribute('href'), origin).href, documentUrl)
        const article = (n) => main.getByRole('article', { name: 'Thẻ ' + n, exact: true })
        const flip = (n) => article(n).getByRole('button', { name: /^Lật thẻ / })
        const text = (value) => main.getByText(value, { exact: true })
        async function expectFronts() {
          await text(question).waitFor()
          const tree = await main.ariaSnapshot()
          for (const [front, back] of samples) {
            assert.equal(await text(front).count(), 1)
            assert.equal(await text(back).count(), 0)
            assert.equal(tree.includes(back), false)
          }
        }
        await expectFronts()
        await check('detail')
        if (touch) await text(question).tap()
        else await text(question).click()
        await text(answer).waitFor()
        assert.equal(await text(question).count(), 0)
        assert.equal(await text(samples[1][0]).count(), 1)
        assert.equal(await flip(1).getAttribute('aria-label'), 'Lật thẻ 1 · Mặt sau · Xem câu hỏi')
        if (width === 320) {
          assert.equal(
            await flip(1).evaluate((el) => el.getAnimations({ subtree: true }).length),
            0,
          )
        }
        await check('flipped')
        await flip(2).press('Enter')
        await text(samples[1][1]).waitFor()
        assert.ok(
          await flip(2).evaluate(
            (el) => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle !== 'none',
          ),
        )
        assert.equal(await text(answer).count(), 1)
        await flip(2).press('Space')
        await text(samples[1][0]).waitFor()
        await flip(1).getByText('Lật thẻ').click()
        await expectFronts()
        await flip(1).click()
        await text(answer).waitFor()
        await page.reload()
        await expectFronts()
        await source.click()
        await page.waitForURL(documentUrl)
        await page.goBack()
        await expectFronts()
        await button('Đổi tên').click()
        await dialog.getByLabel('Tên bộ thẻ').fill('React nâng cao')
        await confirm('Lưu tên')
        await main.getByText('React nâng cao', { exact: true }).waitFor()
        await button('Thêm thẻ').click()
        const long = width === 320
        const addedFront = long ? '🧩'.repeat(250) : 'Thẻ mới'
        const addedBack = long ? '思考🌱'.repeat(500) : 'Câu trả lời'
        await field('Mặt trước').fill(addedFront)
        await field('Mặt sau').fill(addedBack)
        await field('Chủ đề').fill(long ? 'Đ'.repeat(150) : 'React')
        const deckId = new URL(saved).pathname.split('/').at(-1)
        await saveWithDelayedCommit('Lưu thẻ', '/' + deckId + '/cards', () =>
          db.flashcard.count({ where: { deckId } }),
        )
        await button('Lưu thẻ').waitFor({ state: 'hidden' })
        await text(addedFront).waitFor()
        assert.equal(await text(addedBack).count(), 0)
        if (long) {
          for (const value of [addedFront, addedBack]) {
            await text(value).waitFor()
            assert.equal(await text(value).textContent(), value)
            assert.ok(
              await flip(6).evaluate(
                (el) => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth,
              ),
            )
            assert.equal(
              await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
              0,
            )
            await flip(6).press('Enter')
          }
        }
        await button('Sửa thẻ').last().click()
        assert.equal(await field('Mặt trước').inputValue(), addedFront)
        assert.equal(await field('Mặt sau').inputValue(), addedBack)
        assert.equal(await article(6).getByText(addedFront, { exact: true }).count(), 1)
        await field('Mặt sau').fill('Nội dung bổ sung')
        await check('edit')
        await button('Lưu thẻ').click()
        await button('Lưu thẻ').waitFor({ state: 'hidden' })
        assert.equal(await text('Nội dung bổ sung').count(), 0)
        await flip(6).click()
        await text('Nội dung bổ sung').waitFor()
        await button('Xóa thẻ').last().click()
        await dialog.getByText('Xóa thẻ?', { exact: true }).waitFor()
        await confirm('Hủy')
        assert.equal(await text('Nội dung bổ sung').count(), 1)
        await button('Xóa thẻ').last().click()
        await confirm('Xác nhận xóa')
        await article(6).waitFor({ state: 'hidden' })
        await flip(1).click()
        await text(answer).waitFor()
        const tab = await context.newPage()
        await tab.goto(documentUrl)
        await tab.getByRole('button', { name: 'Xóa', exact: true }).click()
        await tab.getByRole('dialog').getByRole('button', { name: 'Xóa tài liệu' }).click()
        await main.getByText('Không có nguồn liên kết', { exact: true }).waitFor()
        await tab.close()
        assert.equal(await source.count(), 0)
        await text(answer).waitFor()
        await check('no-source')
        await link('← Thẻ ghi nhớ').click()
        await link('React nâng cao').waitFor()
        await check('list')
        await link('+ Tạo bộ thẻ').click()
        await field('Tên bộ thẻ').fill('Tự soạn')
        if (width === 768) {
          for (let i = 1; i <= 21; i++) {
            await button('+ Thêm thẻ').click()
            await field('Mặt trước').fill('Câu ' + i)
            await field('Mặt sau').fill('Đáp án ' + i)
            await field('Chủ đề').fill('React')
          }
        }
        await saveWithDelayedCommit('Lưu bộ thẻ', '', () =>
          db.flashcardDeck.count({ where: { ownerId } }),
        )
        await text('Không có nguồn liên kết').waitFor()
        if (width === 768) {
          await flip(1).click()
          await text('Đáp án 1').waitFor()
          await button('Sau').click()
          await text('Câu 21').waitFor()
          await flip(21).click()
          await text('Đáp án 21').waitFor()
          await button('Trước').click()
          await text('Câu 1').waitFor()
          assert.equal(await text('Đáp án 1').count(), 0)
        }
        await button('Xóa bộ thẻ').click()
        await dialog.getByText('Xóa bộ thẻ?', { exact: true }).waitFor()
        await confirm('Hủy')
        await button('Xóa bộ thẻ').click()
        await confirm('Xác nhận xóa')
        await link('React nâng cao').waitFor()
        assert.equal(await db.flashcardDeck.count({ where: { ownerId } }), 1)
        if (width === 390) {
          await page.locator('summary[aria-label^="Tài khoản"]').click()
          await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click()
          await page.locator('input[type=email]').waitFor()
          await login(page)
          await page.goto(saved)
          await main.getByText(/Không tìm thấy dữ liệu/).waitFor()
          for (const value of [question, answer, 'React nâng cao'])
            assert.equal(await text(value).count(), 0)
        }
        assert.equal(posts, 1)
        assert.deepEqual(errors, [])
        await context.close()
      })
    }
  } finally {
    await browser.close()
    await indexer.stop()
    const where = { ownerId: { in: users } }
    await db.$transaction([
      db.flashcardDeck.deleteMany({ where }),
      db.topic.deleteMany({ where }),
      db.document.deleteMany({ where }),
      db.tag.deleteMany({ where }),
      db.aiUsageLog.deleteMany({ where: { userId: { in: users } } }),
      db.user.deleteMany({ where: { id: { in: users } } }),
    ])
  }
})
