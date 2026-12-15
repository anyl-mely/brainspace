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
import { createNotesRouter } from '../../backend/dist/modules/notes/notes.routes.js'
import { createLibraryRouter } from '../../backend/dist/modules/library/library.routes.js'
import { createLocalObjectStorage } from '../../backend/dist/storage/object-storage.js'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'

const { hash } = createRequire(new URL('../../backend/package.json', import.meta.url))('bcryptjs')
const { chromium } = await import(
  process.argv[2] ? pathToFileURL(process.argv[2]).href : 'playwright-core'
)

const uiPort = Number(process.env.NOTES_UI_PORT ?? 5173)
const apiPort = Number(process.env.NOTES_API_PORT ?? 3000)
for (const port of [uiPort, apiPort])
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535, 'Invalid test port')
assert.notEqual(uiPort, apiPort)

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
  const [identity] = await db.$queryRaw`SELECT current_database() AS db, current_user AS role`
  assert.deepEqual(identity, { db: 'brainspace_test', role: 'brainspace_app' })
  const secret = randomBytes(32).toString('hex')
  const config = readEnv({
    NODE_ENV: 'test',
    CLIENT_URL: `http://localhost:${uiPort},http://127.0.0.1:${uiPort}`,
  })
  const verifySession = createSessionVerifier(db, secret)
  const root = await mkdtemp(join(tmpdir(), 'brainspace-notes-browser-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const app = createApp(config, {
    verifySession,
    accountRouter: createAccountRouter(db, secret, verifySession, config, async () => {
      throw new Error('Mail disabled')
    }),
    notesRouter: createNotesRouter(db, verifySession),
    libraryRouter: createLibraryRouter(db, verifySession, createLocalObjectStorage(root)),
  })
  const api = app.listen(apiPort, '127.0.0.1')
  t.after(() => api.close())
  await once(api, 'listening')
  process.env.VITE_API_BASE_URL = `http://localhost:${apiPort}/api/v1`
  const vite = await createServer({
    envFile: false,
    server: { host: '127.0.0.1', port: uiPort, strictPort: true },
    logLevel: 'error',
  })
  t.after(() => vite.close())
  await vite.listen()
  return db
}

test('Smart Notes with Vite, Express and isolated PostgreSQL', async (t) => {
  const db = await start(t)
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
        `${width}×${height} owner CRUD, safe preview, keyboard and document unlinking`,
        async (t) => {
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
            if (process.env.NOTES_SCREENSHOTS)
              await page.screenshot({
                path: join(process.env.NOTES_SCREENSHOTS, `${name}-${width}.png`),
                fullPage: true,
              })
          }

          const where = { ownerId: user.id }
          const doc = await db.document.create({
            data: {
              ...where,
              title: 'Cơ sở dữ liệu',
              objectKey: 'documents/' + user.id + '/' + randomUUID(),
              originalName: 'db.txt',
              sizeBytes: 12,
              mimeType: 'text/plain',
            },
            select: { id: true, title: true },
          })
          await page.goto(origin + '/app/notes')
          await page.locator('input[type=email]').fill(email)
          await page.locator('input[type=password]').fill(password)
          await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
          const empty = main.getByText('Bạn chưa có ghi chú nào')
          await empty.waitFor()
          await check('empty')
          await link('Tạo ghi chú').press('Enter')
          const title = main.getByLabel('Tiêu đề', { exact: true })
          const selector = main.getByRole('combobox', { name: /Tài liệu liên kết/ })
          const editor = main.getByLabel('Nội dung Markdown', { exact: true })
          const preview = main.getByRole('region', { name: 'Xem trước' })
          const name = 'Ôn tập chương 3'
          const source =
            '# Chỉ mục\n- Tra cứu **nhanh**\n- Tối ưu truy vấn\n\n[Đọc thêm](https://example.test/)'
          await title.fill(name)
          await page.keyboard.press('Tab')
          assert.equal(await selector.evaluate((el) => el === document.activeElement), true)
          await selector.selectOption(doc.id)
          await editor.fill(
            source +
              '\n<script>window.xss=1</script>\n<img src=x onerror="window.xss=1">\n[Bấm](javascript:alert)\n' +
              'x'.repeat(512),
          )
          await preview.getByRole('heading', { name: 'Chỉ mục' }).waitFor()
          assert.equal(await preview.locator('script,img,iframe').count(), 0)
          assert.deepEqual(
            await preview.locator('a').evaluateAll((links) => links.map((a) => a.href)),
            ['https://example.test/'],
          )
          assert.equal(await page.evaluate(() => window.xss), undefined)
          await check('security')
          await editor.fill(source)
          await check('editor')
          await link('Hủy').press('Enter')
          const dialog = page.getByRole('dialog')
          const confirm = (label) => dialog.getByRole('button', { name: label, exact: true })
          await dialog.getByText('Bỏ thay đổi chưa lưu?').waitFor()
          await page.keyboard.press('Escape')
          await dialog.waitFor({ state: 'hidden' })
          assert.equal(await editor.inputValue(), source)
          await button('Lưu ghi chú').press('Enter')
          await link(name).waitFor()
          await main.getByText(doc.title, { exact: true }).waitFor()
          await check('list')
          const row = () =>
            db.note.findFirstOrThrow({
              where,
              select: { title: true, markdown: true, documentId: true },
            })
          assert.deepEqual(await row(), { title: name, markdown: source, documentId: doc.id })
          await link('Sửa ' + name).click()
          await selector.selectOption('')
          await editor.fill(source + '\nNội dung bổ sung')
          await button('Lưu ghi chú').click()
          await link(name).waitFor()
          await main.getByText('Không liên kết tài liệu', { exact: true }).waitFor()
          assert.deepEqual(await row(), {
            title: name,
            markdown: source + '\nNội dung bổ sung',
            documentId: null,
          })
          await button('Xóa ' + name).press('Enter')
          await dialog.waitFor()
          assert.equal(await confirm('Hủy').evaluate((el) => el === document.activeElement), true)
          await check('delete')
          await confirm('Hủy').press('Enter')
          await link(name).press('Enter')
          await button('Xóa ghi chú').click()
          await confirm('Xóa ghi chú').press('Enter')
          await empty.waitFor()
          assert.equal(await db.note.count({ where }), 0)
          assert.equal(await db.document.count({ where }), 1)
          assert.deepEqual(errors, [])
        },
      )
    }
  } finally {
    await browser.close()
    const where = { ownerId: { in: users } }
    await db.$transaction([
      db.note.deleteMany({ where }),
      db.document.deleteMany({ where }),
      db.user.deleteMany({ where: { id: { in: users } } }),
    ])
  }
})
