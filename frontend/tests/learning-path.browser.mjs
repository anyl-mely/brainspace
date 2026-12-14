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
import { createLearningPathRouter } from '../../backend/dist/modules/learning-path/learning-path.routes.js'

const { hash } = createRequire(new URL('../../backend/package.json', import.meta.url))('bcryptjs')
const { chromium } = await import(
  process.argv[2] ? pathToFileURL(process.argv[2]).href : 'playwright-core'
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
  const [identity] = await db.$queryRaw`SELECT current_database() AS db, current_user AS role`
  assert.deepEqual(identity, { db: 'brainspace_test', role: 'brainspace_app' })
  const secret = randomBytes(32).toString('hex')
  const config = readEnv({
    NODE_ENV: 'test',
    CLIENT_URL: 'http://localhost:5173,http://127.0.0.1:5173',
  })
  const verifySession = createSessionVerifier(db, secret)
  const app = createApp(config, {
    verifySession,
    accountRouter: createAccountRouter(db, secret, verifySession, config, async () => {
      throw new Error('Mail disabled')
    }),
    courseRouter: createCourseRouter(db, verifySession),
    learningPathRouter: createLearningPathRouter(db, verifySession),
  })
  const api = app.listen(3000, '127.0.0.1')
  t.after(() => api.close())
  await once(api, 'listening')
  process.env.VITE_API_BASE_URL = 'http://localhost:3000/api/v1'
  const vite = await createServer({
    envFile: false,
    server: { host: '127.0.0.1', port: 5173, strictPort: true },
    logLevel: 'error',
  })
  t.after(() => vite.close())
  await vite.listen()
  return db
}

test('Learning Path Core with Vite, Express and isolated PostgreSQL', async (t) => {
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
      await t.test(`${width}×${height} owner CRUD, progress, keyboard and refresh`, async (t) => {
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
        const errors = []
        page.on('pageerror', (e) => errors.push(e.name))
        page.setDefaultTimeout(8000)
        const host = width === 390 || width === 1280 ? 'localhost' : '127.0.0.1'
        const origin = 'http://' + host + ':5173'
        const main = page.getByRole('main')
        const button = (name) => main.getByRole('button', { name, exact: true })
        const link = (name) => main.getByRole('link', { name, exact: true })
        const check = async (name) => {
          assert.equal(
            await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
            0,
            name,
          )
          if (process.env.PATH_SCREENSHOTS)
            await page.screenshot({
              path: join(process.env.PATH_SCREENSHOTS, `${name}-${width}.png`),
              fullPage: true,
            })
        }
        await page.goto(origin + '/app')
        await page.locator('input[type=email]').fill(email)
        await page.locator('input[type=password]').fill(password)
        await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
        const listUrl = 'http://' + host + ':3000/api/v1/learning-paths'
        if (width === 320) await page.route(listUrl, (route) => route.abort('internetdisconnected'))
        await link('Lộ trình của tôi').click()
        if (width === 320) {
          await main.getByText('Đang tải danh sách lộ trình…').waitFor()
          await main.getByRole('alert').filter({ hasText: 'Mất kết nối' }).waitFor()
          await page.unroute(listUrl)
          await button('Thử lại').click()
        }
        await main.getByText('Bạn chưa có lộ trình nào').waitFor()
        await link('Tạo lộ trình').click()
        const title = main.getByLabel('Tiêu đề', { exact: true })
        await title.fill('Lập trình React')
        await main.getByLabel('Mục tiêu học tập').fill('Tự xây dựng một ứng dụng quản lý chi tiêu')
        await main.getByLabel(/Số ngày/).fill('366')
        await button('Tạo lộ trình').click()
        await main.getByRole('alert').waitFor()
        await main.getByLabel(/Số ngày/).fill('30')
        await link('Hủy').click()
        await page.getByRole('dialog').getByRole('button', { name: 'Hủy' }).click()
        assert.equal(await title.inputValue(), 'Lập trình React')
        await check('create')
        await button('Tạo lộ trình').click()
        await main.getByText('0/0 nhiệm vụ đã hoàn thành').waitFor()
        await link('Chỉnh sửa').click()
        await title.fill('React căn bản')
        await button('Lưu thay đổi').click()
        await main.getByRole('heading', { name: 'React căn bản' }).waitFor()
        const names = ['Cài đặt môi trường', 'Tạo component', 'Truyền dữ liệu', 'Thực hành']
        for (const [index, name] of names.entries()) {
          await button('Thêm nhiệm vụ').click()
          await main.getByLabel('Tên nhiệm vụ').fill(name)
          if (index === 0) await main.getByLabel('Chủ đề', { exact: true }).fill('React   JS')
          else if (index === 1) await main.getByLabel('Chủ đề', { exact: true }).fill(' react JS ')
          else await button('React JS').click()
          if (index === 2) await check('item')
          await button('Lưu nhiệm vụ').click()
          await main.getByText('0/' + (index + 1) + ' nhiệm vụ đã hoàn thành').waitFor()
        }
        assert.equal(await db.topic.count({ where: { ownerId: user.id } }), 1)
        await button('Sửa nhiệm vụ ' + names[0]).click()
        await main.getByLabel(/Mô tả/).fill('Cài Node.js và khởi chạy dự án.')
        await button('Lưu nhiệm vụ').click()
        await main.getByText('Cài Node.js và khởi chạy dự án.').waitFor()
        for (let i = 0; i < 2; i++) {
          await main.getByLabel('Trạng thái ' + names[i]).selectOption('COMPLETED')
          await main.getByText((i + 1) * 25 + '%', { exact: true }).waitFor()
        }
        const up = button('Chuyển lên: ' + names[1])
        await up.focus()
        await page.keyboard.press('Enter')
        await main.getByText('Đã chuyển nhiệm vụ đến vị trí 1.').waitFor()
        assert.ok(await up.evaluate((node) => node === document.activeElement))
        assert.equal(await main.getByRole('article').first().getAttribute('aria-label'), names[1])
        await page.reload()
        await main.getByText('50%', { exact: true }).waitFor()
        const progress = main.getByRole('progressbar')
        assert.equal(await progress.evaluate((node) => node.value), 50)
        assert.equal(await progress.evaluate((node) => getComputedStyle(node).appearance), 'none')
        assert.equal(await main.getByRole('article').first().getAttribute('aria-label'), names[1])
        await check('detail')
        await link('Danh sách lộ trình').click()
        await main.getByText('50%', { exact: true }).waitFor()
        await main.getByLabel('Tìm theo tiêu đề').fill('không có')
        await button('Áp dụng').click()
        await main.getByText('Không tìm thấy lộ trình').waitFor()
        await main.getByLabel('Tìm theo tiêu đề').fill('React')
        await main.getByLabel('Trạng thái').selectOption('IN_PROGRESS')
        await main.getByLabel('Trình độ').selectOption('BEGINNER')
        await button('Áp dụng').click()
        await link('React căn bản').waitFor()
        const filtered = page.url()
        await check('list')
        await link('React căn bản').click()
        await button('Xóa nhiệm vụ ' + names[0]).click()
        await page.getByRole('dialog').getByRole('button', { name: 'Hủy' }).click()
        assert.equal(await main.getByRole('article').count(), 4)
        await button('Xóa nhiệm vụ ' + names[0]).click()
        await page.getByRole('dialog').getByRole('button', { name: 'Xóa nhiệm vụ' }).click()
        await main.getByText('1/3 nhiệm vụ đã hoàn thành').waitFor()
        await link('Danh sách lộ trình').click()
        await main.getByText('1/3 nhiệm vụ đã hoàn thành').waitFor()
        assert.equal(page.url(), filtered)
        await button('Xóa lộ trình React căn bản').click()
        await page.getByRole('dialog').getByRole('button', { name: 'Xóa lộ trình' }).click()
        await main.getByText('Không tìm thấy lộ trình').waitFor()
        assert.equal(await db.learningPath.count({ where: { ownerId: user.id } }), 0)
        assert.equal(await db.topic.count({ where: { ownerId: user.id } }), 1)
        assert.deepEqual(errors, [])
      })
    }
  } finally {
    await browser.close()
    await db.$transaction([
      db.learningPath.deleteMany({ where: { ownerId: { in: users } } }),
      db.topic.deleteMany({ where: { ownerId: { in: users } } }),
      db.user.deleteMany({ where: { id: { in: users } } }),
    ])
  }
})
