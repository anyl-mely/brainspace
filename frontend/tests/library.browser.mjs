// Run from frontend after building backend. Uses the local two-origin configuration.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { createServer } from 'vite'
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
const uiPort = 15324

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
  const mock = { calls: 0, gate: null, fail: false, disabled: true }
  const provider = {
    metadata: {
      provider: 'gemini',
      embeddingModel: 'gemini-embedding-2',
      formatVersion: 'gemini2-qa-v1',
      dimension: 768,
    },
    embed: (inputs, _, dispatch) =>
      dispatch(async () => {
        mock.calls++
        await mock.gate?.promise
        if (mock.fail) throw new Error('fixture failure')
        return { value: inputs.map(() => Array(768).fill(0.1)) }
      }),
  }
  const indexer = createDocumentIndexer(db, createAiService(provider, createAiUsage(db), 30000))
  const disabled = createLibraryRouter(db, verifySession, storage)
  const enabled = createLibraryRouter(db, verifySession, storage, Date.now, indexer)
  t.after(() => indexer.stop())
  const app = createApp(config, {
    verifySession,
    accountRouter: createAccountRouter(db, secret, verifySession, config, async () => {
      throw new Error('Mail disabled')
    }),
    courseRouter: createCourseRouter(db, verifySession),
    libraryRouter: (req, res, next) => (mock.disabled ? disabled : enabled)(req, res, next),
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

test('Knowledge Library Core with Vite, Express and isolated PostgreSQL', async (t) => {
  const { db, storage, apiPort, mock, indexer } = await start(t)
  const browser = await chromium.launch({ channel: 'chrome' })
  t.diagnostic('Chrome ' + browser.version())
  const users = []
  try {
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [768, 1024],
      [1280, 720],
      [1440, 900],
    ]) {
      await t.test(
        `${width}×${height} owner CRUD, extraction, disabled AI, consent and indexing`,
        async (t) => {
          mock.disabled = true
          const before = mock.calls
          const password = randomBytes(20).toString('hex') + 'Aa1!'
          const email = randomUUID() + '@example.test'
          const user = await db.user.create({
            data: {
              email,
              displayName: 'Minh Anh',
              emailVerifiedAt: new Date(),
              role: width === 768 ? 'INSTRUCTOR' : 'STUDENT',
              passwordHash: await hash(password, 10),
            },
            select: { id: true },
          })
          users.push(user.id)
          const page = await browser.newPage({ viewport: { width, height } })
          t.after(() => page.close())
          page.on('request', (req) => {
            if (/grant=|token=/i.test(req.url())) errors.push('secret in URL')
          })
          const errors = []
          page.on('pageerror', (e) => errors.push(e.name))
          page.setDefaultTimeout(8000)
          const host = width === 390 || width === 1280 ? 'localhost' : '127.0.0.1'
          const origin = 'http://' + host + ':' + uiPort
          const main = page.getByRole('main')
          const button = (name) => main.getByRole('button', { name, exact: true })
          const link = (name) => main.getByRole('link', { name, exact: true })
          const check = async (name) => {
            assert.equal(
              await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
              0,
              name,
            )
            if (process.env.LIBRARY_SCREENSHOTS)
              await page.screenshot({
                path: join(process.env.LIBRARY_SCREENSHOTS, `${name}-${width}.png`),
                fullPage: true,
              })
          }
          await page.goto(origin + '/app')
          await page.locator('input[type=email]').fill(email)
          await page.locator('input[type=password]').fill(password)
          await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()

          const listUrl = 'http://' + host + ':' + apiPort + '/api/v1/documents'
          if (width === 320)
            await page.route(listUrl, (route) => route.abort('internetdisconnected'))
          await link('Thư viện của tôi').click()
          if (width === 320) {
            await main.getByText('Đang tải tài liệu…').waitFor()
            await main.getByRole('alert').filter({ hasText: 'Mất kết nối' }).waitFor()
            await page.unroute(listUrl)
            await button('Thử lại').click()
          }
          const empty = main.getByText('Thư viện của bạn còn trống')
          await empty.waitFor()
          await link('Quản lý thẻ').press('Enter')
          const input = main.getByLabel('Tên thẻ', { exact: true })
          await input.fill('  Phát   triển Web ')
          await button('Tạo thẻ').click()
          await button('Đổi tên thẻ Phát triển Web').click()
          await input.fill('Lập trình')
          await button('Lưu tên').click()
          await button('Xóa thẻ Lập trình').waitFor()
          await check('tags')
          await link('Thư viện của tôi').click()
          const txt = Buffer.from('Ghi nhớ các bước kiểm thử và triển khai.')
          const pdf = await readFile(
            new URL(
              '../../spikes/rag-provider/fixtures/documents/react-fundamentals.pdf',
              import.meta.url,
            ),
          )
          const title = main.getByLabel('Tiêu đề', { exact: true })
          const confirm = async (name) =>
            page.getByRole('dialog').getByRole('button', { name, exact: true }).click()
          for (const [name, buffer, mimeType, label] of [
            ['ke-hoach.txt', txt, 'text/plain', 'Kế hoạch ôn tập'],
            ['react.pdf', pdf, 'application/pdf', 'React căn bản'],
          ]) {
            await link('Tải tài liệu lên').click()
            const picker = main.getByLabel('Chọn tệp', { exact: true })
            if (name.endsWith('.txt')) {
              await button('Tải lên').click()
              await main.getByRole('alert').waitFor()
              const drop = await page.evaluateHandle((text) => {
                const dt = new DataTransfer()
                dt.items.add(new File([text], 'ke-hoach.txt', { type: 'text/plain' }))
                return dt
              }, txt.toString())
              await picker.locator('..').dispatchEvent('drop', { dataTransfer: drop })
            } else await picker.setInputFiles({ name, buffer, mimeType })
            await title.fill(label)
            await main.getByRole('checkbox', { name: 'Lập trình' }).check()
            if (name.endsWith('.pdf')) {
              await link('Thư viện của tôi').click()
              await confirm('Hủy')
              assert.equal(await title.inputValue(), label)
              await check('upload')
            }
            await button('Tải lên').click()
            await main.getByText(/UPLOADED/).waitFor()
            await main.getByRole('heading', { name: label }).waitFor()
            if (name.endsWith('.pdf')) await check('detail')
            const [download] = await Promise.all([
              page.waitForEvent('download'),
              button('Tải xuống').click(),
            ])
            assert.match(download.suggestedFilename(), /^document-[\da-f-]+\.(txt|pdf)$/)
            assert.deepEqual(await readFile(await download.path()), buffer)
            await download.delete()
            if (name.endsWith('.txt')) {
              await button('Chỉnh sửa').click()
              await title.fill('Kế hoạch ôn tập cuối kỳ')
              await main.getByRole('checkbox', { name: 'Lập trình' }).uncheck()
              await button('Lưu thay đổi').click()
              await main.getByText('Đã lưu thay đổi.').waitFor()
            }
            await link('Thư viện của tôi').click()
          }
          const react = main.getByRole('link', { name: /React căn bản/ })
          const txtLink = main.getByRole('link', { name: /Kế hoạch ôn tập cuối kỳ/ })
          await react.waitFor()
          await txtLink.waitFor()
          await check('list')
          if (width < 640) await button('Bộ lọc').click()
          await main.getByLabel('Tìm theo tiêu đề').fill('react')
          await main.getByLabel('Thẻ phân loại').selectOption({ label: 'Lập trình' })
          await main.getByLabel('Loại tệp').selectOption('pdf')
          await main.getByLabel('Trạng thái').selectOption('UPLOADED')
          await button('Áp dụng').click()
          await txtLink.waitFor({ state: 'hidden' })
          await react.waitFor()
          const url = page.url()
          await react.click()
          await button('Xóa').click()
          await confirm('Hủy')
          await link('Thư viện của tôi').click()
          await react.waitFor()
          assert.equal(page.url(), url)
          await button('Xóa bộ lọc').click()
          await txtLink.waitFor()
          await link('Quản lý thẻ').click()
          await button('Xóa thẻ Lập trình').click()
          await confirm('Xóa thẻ')
          await main.getByText('Chưa có thẻ nào').waitFor()
          await link('Thư viện của tôi').click()
          // Control when the real worker reads this user's fixtures. Keep the original
          // upload and UPLOADED filter checks above independent of processing speed.
          await txtLink.press('Enter')
          await main.getByText(/UPLOADED/).waitFor()
          const gate = Promise.withResolvers()
          const first = processNextDocument(
            db,
            {
              ...storage,
              read: async () => {
                await gate.promise
                throw Error('temporary storage outage')
              },
            },
            user.id,
          )
          try {
            await main.getByText('Đang trích xuất', { exact: true }).waitFor()
            await check('extracting')
          } finally {
            gate.resolve()
            assert.equal(await first, true)
          }
          await main.getByText('Xử lý thất bại', { exact: true }).waitFor()
          await main.getByText(/Chưa đọc được tệp gốc/).waitFor()
          await check('failed')
          const [original] = await Promise.all([
            page.waitForEvent('download'),
            button('Tải xuống').press('Enter'),
          ])
          assert.deepEqual(await readFile(await original.path()), txt)
          await original.delete()
          const retry = button('Thử lại')
          const retryUrl = listUrl + '/' + new URL(page.url()).pathname.split('/').at(-1) + '/retry'
          await page.route(retryUrl, (route) => route.abort('internetdisconnected'), { times: 1 })
          await retry.press('Enter')
          await main.getByText(/Mất kết nối/).waitFor()
          const [accepted] = await Promise.all([
            page.waitForResponse(retryUrl),
            retry.press('Enter'),
          ])
          assert.equal(accepted.status(), 202)
          await main.getByText(/UPLOADED/).waitFor()
          assert.equal(await processNextDocument(db, storage, user.id), true)
          const waiting = main.getByText('Đã trích xuất, chờ lập chỉ mục', { exact: true })
          await waiting.waitFor()
          await main.getByText(txt.toString()).waitFor()
          await page.reload()
          await waiting.waitFor()
          await main.getByText(txt.toString()).waitFor()
          await check('extracted')
          await main.getByText(/AI hiện không khả dụng/).waitFor()
          assert.equal(await button('Lập chỉ mục AI').count(), 0)
          assert.equal(await button('Tải xuống').isEnabled(), true)
          let reads = 0
          const count = (req) => {
            if (req.url() + '/retry' === retryUrl && req.method() === 'GET') reads++
          }
          page.on('request', count)
          assert.equal(await processNextDocument(db, storage, user.id), true)
          await page.waitForTimeout(3300)
          page.off('request', count)
          assert.equal(reads, 0, 'polling stopped after extraction')
          mock.disabled = false
          await link('Thư viện của tôi').press('Enter')
          await react.getByText('Đã trích xuất, chờ lập chỉ mục').waitFor()
          await txtLink.getByText('Đã trích xuất, chờ lập chỉ mục').waitFor()
          await check('waiting-list')
          await react.press('Enter')
          await main.getByRole('heading', { name: 'Văn bản trích xuất' }).waitFor()
          await main.locator('section p').filter({ hasText: /React/ }).waitFor()
          const index = button('Lập chỉ mục AI')
          const indexUrl = listUrl + '/' + new URL(page.url()).pathname.split('/').at(-1) + '/index'
          await index.press('Enter')
          const dialog = page.getByRole('dialog')
          await dialog.getByText(/Không gửi dữ liệu cá nhân/).waitFor()
          await dialog.getByText(/Google có thể dùng nội dung/).waitFor()
          await check('consent')
          await confirm('Hủy')
          assert.equal(mock.calls, before)
          let submissions = 0
          page.on('request', (req) => {
            if (req.method() === 'POST' && req.url() === indexUrl) submissions++
          })
          const accept = async (doubleClick = false) => {
            await index.click()
            const [response] = await Promise.all([
              page.waitForResponse((r) => r.url() === indexUrl && r.request().method() === 'POST'),
              doubleClick
                ? dialog.getByRole('button', { name: 'Đồng ý gửi', exact: true }).dblclick()
                : confirm('Đồng ý gửi'),
            ])
            const payload = response.request().postDataJSON()
            assert.equal(
              new Date(payload.expectedUpdatedAt).toISOString(),
              payload.expectedUpdatedAt,
            )
            assert.deepEqual(payload, {
              confirmProviderTransfer: true,
              expectedUpdatedAt: payload.expectedUpdatedAt,
            })
            assert.equal(response.status(), 202)
          }
          if (width === 320 || width === 1280) {
            mock.fail = true
            await accept()
            await main.getByText(/Chưa thể lập chỉ mục/).waitFor()
            mock.fail = false
            await retry.click()
            await waiting.waitFor()
            assert.equal(mock.calls, before + 1, 'retry requires fresh confirmation')
          }
          const previousSubmissions = submissions
          const previousCalls = mock.calls
          const chunkCount = await db.documentChunk.count({
            where: { documentId: new URL(page.url()).pathname.split('/').at(-1) },
          })
          assert.ok(chunkCount > 0)
          mock.gate = Promise.withResolvers()
          try {
            await accept(true)
            await main.getByText('Đang lập chỉ mục AI', { exact: true }).waitFor()
            assert.equal(await index.count(), 0)
            await check('indexing')
            await page.reload()
            await main.getByText('Đang lập chỉ mục AI', { exact: true }).waitFor()
            assert.equal(await index.count(), 0)
            assert.equal(await main.getByText('Đã sẵn sàng', { exact: true }).count(), 0)
            assert.equal(submissions, previousSubmissions + 1)
            assert.equal(mock.calls, previousCalls + 1)
          } finally {
            mock.gate.resolve()
            await indexer.drain()
          }
          await main.getByText('Đã sẵn sàng', { exact: true }).waitFor()
          assert.equal(submissions, previousSubmissions + 1)
          assert.equal(mock.calls, previousCalls + Math.ceil(chunkCount / 4))
          await check('ready')
          await link('Thư viện của tôi').press('Enter')
          await react.getByText('Đã sẵn sàng').waitFor()
          for (const item of [react, txtLink]) {
            await item.click()
            await button('Xóa').click()
            await confirm('Xóa tài liệu')
          }
          await empty.waitFor()
          assert.equal(await db.document.count({ where: { ownerId: user.id } }), 0)
          assert.equal(await db.tag.count({ where: { ownerId: user.id } }), 0)
          assert.deepEqual(errors, [])
        },
      )
    }
  } finally {
    await browser.close()
    await indexer.stop()
    const where = { ownerId: { in: users } }
    await db.$transaction([
      db.document.deleteMany({ where }),
      db.tag.deleteMany({ where }),
      db.aiUsageLog.deleteMany({ where: { userId: { in: users } } }),
      db.user.deleteMany({ where: { id: { in: users } } }),
    ])
  }
})
