// Run from frontend after building backend. Uses the local two-origin configuration.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { createServer } from 'vite'
import { createTutorRouter } from '../../backend/dist/modules/tutor/tutor.routes.js'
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
if (review && !['OFF', 'MOCK'].includes(review)) throw Error('Use OFF or MOCK')
const uiPort = 15427
const quote = 'The useEffect hook synchronizes a React component with an external system.'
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

  const mock = { disabled: review === 'OFF', fail: false, queries: 0, calls: 0 }
  const vector = (good) => [good ? 1 : 0, good ? 0 : 1, ...Array(766).fill(0)]
  const provider = {
    metadata: {
      provider: 'gemini',
      generationModel: 'fixture',
      embeddingModel: 'gemini-embedding-2',
      dimension: 768,
      formatVersion: 'gemini2-qa-v1',
    },
    embed: (inputs, _, dispatch) =>
      dispatch(async () => {
        if (inputs[0].startsWith('task:')) mock.queries++
        return {
          value: inputs.map((s) =>
            s.startsWith('task:') && s.includes('ngoài phạm vi')
              ? [0, 0, 1, ...Array(765).fill(0)]
              : vector(s.startsWith('task:') || s.includes(quote)),
          ),
        }
      }),
    generate: (input, _, dispatch) =>
      dispatch(async () => {
        mock.calls++
        if (mock.fail) throw Error('test provider unavailable')
        if (mock.gate) {
          mock.gate.started.resolve()
          await mock.gate.release.promise
        }
        const question = JSON.parse(input.context[0]).question
        const answer = /ví dụ/i.test(question)
          ? 'Ví dụ minh họa do AI diễn giải: đồng bộ kết nối với phòng trò chuyện.'
          : /tóm tắt/i.test(question)
            ? 'Trong các đoạn được cung cấp, useEffect đồng bộ thành phần React với hệ thống ngoài.'
            : 'useEffect giúp đồng bộ thành phần React với một hệ thống bên ngoài.'
        return {
          value: JSON.stringify({
            status: 'answered',
            answer,
            citations: [{ sourceId: 'S1', quote }],
          }),
        }
      }),
  }
  const ai = createAiService(provider, createAiUsage(db), 30000)
  const indexer = createDocumentIndexer(db, ai)
  const enabled = createTutorRouter(db, verifySession, ai)
  const disabled = createTutorRouter(db, verifySession)
  t.after(() => indexer.stop())
  const app = createApp(config, {
    verifySession,
    accountRouter: createAccountRouter(db, secret, verifySession, config, async () => {
      throw new Error('Mail disabled')
    }),
    courseRouter: createCourseRouter(db, verifySession),
    libraryRouter: createLibraryRouter(db, verifySession, storage, Date.now, indexer),
    tutorRouter: (req, res, next) => (mock.disabled ? disabled : enabled)(req, res, next),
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

test('Tutor #27 · isolated Chrome, API, Auth, PostgreSQL, Shared AI', async (t) => {
  const { db, storage, mock, indexer } = await start(t)
  const users = []
  const smoke = process.argv[4] === '--smoke'
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: !review || smoke,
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
    for (const [width, height] of review
      ? [[1280, 720]]
      : [
          [320, 568],
          [390, 844],
          [768, 1024],
          [1280, 720],
          [1440, 900],
        ]) {
      await t.test(width + '×' + height, async () => {
        const context = await browser.newContext({ viewport: { width, height } })
        const page = await context.newPage()
        page.setDefaultTimeout(10000)
        const errors = []
        page.on('pageerror', (e) => errors.push(e.name))
        let posts = 0
        page.on('request', (req) => {
          if (req.url().endsWith('/messages') && req.method() === 'POST') posts++
          if (/useEffect|grant=|token=/i.test(req.url())) errors.push('private URL')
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
          if (process.env.TUTOR_SCREENSHOTS)
            await page.screenshot({
              path: join(process.env.TUTOR_SCREENSHOTS, name + '-' + width + '.png'),
              fullPage: true,
            })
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
        await link('Hỏi Gia sư AI').press('Enter')
        await main.getByText('React căn bản', { exact: true }).waitFor()
        assert.equal(await db.conversation.count({ where: { ownerId } }), 0)
        if (review) {
          if (smoke) {
            await main.getByLabel('Tiêu đề', { exact: true }).fill('Học React')
            await button('Tạo hội thoại').click()
            if (review === 'OFF') await main.getByText(/Gia sư AI đang tắt/).waitFor()
            else await main.getByLabel('Câu hỏi', { exact: true }).waitFor()
            return
          }
          console.info(
            'Tutor ' +
              review +
              ' · ' +
              origin +
              ' · Đóng Chrome hoặc nhấn Ctrl+C để dừng và dọn fixture.',
          )
          await new Promise((resolve) => {
            process.once('SIGINT', resolve)
            browser.once('disconnected', resolve)
            page.once('close', resolve)
          })
          return
        }
        const initial = mock.queries
        await main.getByLabel('Tiêu đề', { exact: true }).fill('Học React')
        await check('create')
        await button('Tạo hội thoại').click()
        const input = main.getByLabel('Câu hỏi', { exact: true })
        await input.waitFor()
        const chat = page.url()
        const conversationId = new URL(chat).pathname.split('/').at(-1)
        await button('Giải thích').click()
        assert.match(await input.inputValue(), /Giải thích/)
        await input.fill('useEffect dùng để làm gì?')
        await button('Gửi câu hỏi').click()
        await dialog.getByText(/Google có thể/).waitFor()
        await check('consent')
        await confirm('Hủy')
        assert.equal(mock.queries, initial)
        assert.equal(posts, 0)
        await button('Gửi câu hỏi').click()
        await dialog.getByRole('button', { name: 'Đồng ý gửi' }).dblclick()
        const citation = button('Nguồn 1 · Trang 3 · Mở đoạn gốc')
        await citation.waitFor()
        assert.equal(posts, 1)
        assert.equal(mock.queries, initial + 1)
        await check('chat')
        await citation.press('Enter')
        await main.locator('mark').filter({ hasText: quote }).waitFor()
        await check('excerpt')
        await button('Giải thích đoạn này').click()
        assert.ok((await input.inputValue()).includes(quote))
        assert.equal(posts, 1)
        await page.reload()
        await citation.waitFor()
        assert.equal(await input.inputValue(), '')
        mock.disabled = true
        await page.reload()
        await main.getByText(/Gia sư AI đang tắt/).waitFor()
        assert.equal(await input.count(), 0)
        await citation.waitFor()
        await check('off')
        mock.disabled = false
        await page.reload()
        await button('Cho ví dụ').click()
        await input.fill('Cho ví dụ về useEffect')
        mock.fail = true
        await button('Gửi câu hỏi').click()
        await confirm('Đồng ý gửi')
        await main.getByText(/Gia sư tạm thời/).waitFor()
        assert.equal(await input.inputValue(), 'Cho ví dụ về useEffect')
        assert.equal(await db.message.count({ where: { conversationId } }), 2)
        mock.fail = false
        const drop = async (route) => {
          if (route.request().method() !== 'POST') return route.continue()
          const result = await route.fetch()
          assert.equal(result.status(), 201)
          await route.abort('failed')
        }
        await page.route('**/messages', drop)
        await button('Thử lại').click()
        await main.getByText(/Đã tìm thấy câu hỏi/).waitFor()
        await page.unroute('**/messages', drop)
        await main.getByText(/Ví dụ minh họa/).waitFor()
        assert.equal(posts, 3)
        assert.equal(await db.message.count({ where: { conversationId } }), 4)
        await input.fill('Tóm tắt chủ đề useEffect')
        await button('Gửi câu hỏi').click()
        await main.getByText(/Trong các đoạn được/).waitFor()
        const calls = mock.calls
        await input.fill('ngoài phạm vi')
        await button('Gửi câu hỏi').click()
        await main.getByText(/chưa tìm thấy đủ/).waitFor()
        assert.equal(mock.calls, calls)
        assert.equal(posts, 5)
        await check('insufficient')
        // F-01: forward the original POST once, but drop the browser connection
        // while generation is still in flight, before the message transaction.
        const gate = { started: Promise.withResolvers(), release: Promise.withResolvers() }
        const before = { queries: mock.queries, calls: mock.calls }
        const heldQuestion = 'Giải thích lại useEffect'
        const savedQuestion = main.locator('article').getByText(heldQuestion, { exact: true })
        const recheck = button('Kiểm tra lại lịch sử')
        const readHistory = () =>
          page.waitForResponse(
            (r) => r.request().method() === 'GET' && r.url().endsWith('/messages') && r.ok(),
          )
        let original, requestKey
        const interrupt = async (route) => {
          const req = route.request()
          if (req.method() !== 'POST') return route.continue()
          requestKey = req.postDataJSON().requestKey
          original = context.request.fetch(req, { maxRetries: 0 })
          await gate.started.promise
          await route.abort('failed')
        }
        mock.gate = gate
        await page.route('**/messages', interrupt)
        try {
          await input.fill(heldQuestion)
          await Promise.all([readHistory(), button('Gửi câu hỏi').click()])
          await recheck.waitFor()
          await check('pending')
          for (let n = 0; n < 2; n++) {
            await Promise.all([readHistory(), recheck.click()])
            assert.equal(await button('Gửi câu hỏi').isDisabled(), true)
            await input.evaluate((el) => el.form.requestSubmit())
          }
          assert.equal(await db.message.count({ where: { conversationId } }), 8)
          assert.equal(await savedQuestion.count(), 0)
          await page.reload()
          await recheck.waitFor()
          assert.equal(await input.inputValue(), '')
          assert.equal(await input.isEditable(), false)
          await main.getByText(/Cần xác nhận gửi/).waitFor()
          assert.equal(posts, 6)
          gate.release.resolve()
          assert.equal((await original).status(), 201)
          await Promise.all([readHistory(), recheck.click()])
          await main.getByText(/Đã tìm thấy câu hỏi/).waitFor()
          assert.equal(await savedQuestion.count(), 1)
          assert.equal(await input.isEditable(), true)
          assert.equal(posts, 6)
          assert.equal(mock.queries, before.queries + 1)
          assert.equal(mock.calls, before.calls + 1)
          assert.equal(await db.message.count({ where: { conversationId } }), 10)
          const usage = await db.aiUsageLog.findMany({
            where: { userId: ownerId, requestKey, status: 'SUCCESS', dispatchedAt: { not: null } },
            select: { operation: true },
          })
          assert.deepEqual(usage.map((log) => log.operation).sort(), [
            'EMBED',
            'GENERATE_STRUCTURED',
          ])
        } finally {
          gate.release.resolve()
          mock.gate = null
          await original?.catch(() => {})
          await page.unroute('**/messages', interrupt)
        }
        const tab = await page.context().newPage()
        await tab.goto(documentUrl)
        await tab.getByRole('button', { name: 'Xóa', exact: true }).click()
        await tab.getByRole('dialog').getByRole('button', { name: 'Xóa tài liệu' }).click()
        await main
          .getByText(/Nguồn không còn khả dụng/)
          .first()
          .waitFor()
        assert.equal(await main.getByText(/The useEffect hook/).count(), 0)
        assert.equal(await input.count(), 0)
        await tab.close()
        await page.reload()
        await main
          .getByText(/Nguồn không còn khả dụng/)
          .first()
          .waitFor()
        await check('lost')
        await link('← Hội thoại của tôi').click()
        await button('Đổi tên').click()
        await dialog.getByLabel('Tiêu đề').fill('Buổi học')
        await confirm('Lưu tên')
        await link('Buổi học').waitFor()
        await button('Xóa').click()
        await confirm('Hủy')
        await link('Buổi học').waitFor()
        if (width === 390) {
          await page.locator('summary[aria-label^="Tài khoản"]').click()
          await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click()
          await page.locator('input[type=email]').waitFor()
          await login(page)
          await page.goto(chat)
          await main.getByText(/Không tìm thấy hội thoại/).waitFor()
          assert.equal(await main.getByText(/Buổi học|useEffect/).count(), 0)
        } else {
          await button('Xóa').click()
          await confirm('Xóa hội thoại')
          await main.getByText(/Chưa có hội thoại/).waitFor()
          assert.equal(await db.message.count({ where: { conversationId } }), 0)
        }
        assert.deepEqual(errors, [])
        await context.close()
      })
    }
  } finally {
    await browser.close()
    await indexer.stop()
    const where = { ownerId: { in: users } }
    await db.$transaction([
      db.conversation.deleteMany({ where }),
      db.document.deleteMany({ where }),
      db.tag.deleteMany({ where }),
      db.aiUsageLog.deleteMany({ where: { userId: { in: users } } }),
      db.user.deleteMany({ where: { id: { in: users } } }),
    ])
  }
})
