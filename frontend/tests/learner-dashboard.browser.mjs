// Run from frontend after building backend. See docs/development/TESTING_GUIDE.md.
// Chrome, the production route tree and Express use an isolated loopback server.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'vite'
import { createApp } from '../../backend/dist/app.js'
import { readEnv } from '../../backend/dist/config/env.js'
import { createDatabase } from '../../backend/dist/database/client.js'
import { createAccountRouter } from '../../backend/dist/modules/account/account.routes.js'
import { createSessionVerifier } from '../../backend/dist/modules/auth/session-verifier.js'
import { createCourseRouter } from '../../backend/dist/modules/course/course.routes.js'
import { createFlashcardRouter } from '../../backend/dist/modules/flashcard/flashcard.routes.js'

const { hash } = createRequire(new URL('../../backend/package.json', import.meta.url))('bcryptjs')
const { chromium } = await import(
  process.argv[2] ? pathToFileURL(process.argv[2]).href : 'playwright-core'
)

async function testDatabase(t) {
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
  return db
}

async function serve(t, db) {
  let app
  const assets = new Map()
  const server = createServer((req, res) => {
    if (req.url.startsWith('/api/')) return app(req, res)
    const file = assets.get(req.url) ?? assets.get('/index.html')
    res.setHeader('Content-Type', file.type)
    res.end(file.body)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  const config = readEnv({ NODE_ENV: 'test', CLIENT_URL: origin })
  const secret = randomBytes(32).toString('hex')
  const verifySession = createSessionVerifier(db, secret)
  app = createApp(config, {
    verifySession,
    accountRouter: createAccountRouter(db, secret, verifySession, config, async () => {
      throw new Error('Mail is disabled in this test')
    }),
    courseRouter: createCourseRouter(db, verifySession),
    flashcardRouter: createFlashcardRouter(db, verifySession, secret),
  })
  process.env.VITE_API_BASE_URL = origin + '/api/v1'
  const { output } = await build({ envFile: false, build: { write: false }, logLevel: 'error' })
  for (const file of output) {
    const type = file.fileName.endsWith('.js')
      ? 'application/javascript'
      : file.fileName.endsWith('.css')
        ? 'text/css'
        : 'text/html; charset=utf-8'
    assets.set('/' + file.fileName, { type, body: file.type === 'chunk' ? file.code : file.source })
  }
  return origin
}

async function fixtures(db, users) {
  const password = randomBytes(20).toString('hex') + 'A1!'
  const passwordHash = await hash(password, 10)
  async function account(displayName, role) {
    const user = await db.user.create({
      data: {
        email: randomUUID() + '@example.test',
        displayName,
        role,
        passwordHash,
        emailVerifiedAt: new Date(),
      },
      select: { id: true, email: true },
    })
    users.push(user.id)
    return user
  }
  const owner = await account('Giảng viên', 'INSTRUCTOR')
  const learner = await account('Minh Anh', 'STUDENT')
  const beginner = await account('Hải Đăng', 'STUDENT')
  const course = async (title, lessons, completed) => {
    const row = await db.course.create({
      data: {
        instructorId: owner.id,
        title,
        category: 'Test',
        level: 'BEGINNER',
        status: 'PUBLISHED',
        chapters: {
          create: {
            title: 'Kiến thức nền tảng',
            sortOrder: 1,
            lessons: {
              create: lessons.map((title, i) => ({
                title,
                sortOrder: i + 1,
                markdown: 'Nội dung kiểm thử',
              })),
            },
          },
        },
      },
      include: { chapters: { include: { lessons: { orderBy: { sortOrder: 'asc' } } } } },
    })
    const ids = row.chapters[0].lessons.map((lesson) => lesson.id)
    const enrolledAt = new Date(Date.now() - 10 * 86400000)
    await db.enrollment.create({
      data: {
        userId: learner.id,
        courseId: row.id,
        enrolledAt,
        progress: { create: completed.map((i) => ({ lessonId: ids[i] })) },
      },
    })
    return { id: row.id, ids }
  }
  const current = await course(
    'Nhập môn lập trình Python',
    ['Biến và kiểu dữ liệu', 'Câu lệnh điều kiện', 'Vòng lặp'],
    [0, 2],
  )
  const fresh = await course('Cơ sở dữ liệu quan hệ', ['Tạo bảng dữ liệu'], [])
  await course('Tư duy tính toán', ['Phân tích bài toán'], [0])
  return { password, learner, beginner, current, fresh }
}

test('Learner dashboard with Express and PostgreSQL', async (t) => {
  const db = await testDatabase(t)
  const origin = await serve(t, db)
  const browser = await chromium.launch({ channel: 'chrome' })
  t.diagnostic('Chrome ' + browser.version())
  const users = []
  try {
    const { learner, beginner, password, current, fresh } = await fixtures(db, users)
    async function login(page, account) {
      page.setDefaultTimeout(8000)
      await page.goto(origin + '/app')
      await page.locator('input[type=email]').fill(account.email)
      await page.locator('input[type=password]').fill(password)
      await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
      await page.waitForURL(origin + '/app')
    }
    const nextPath = '/app/enrollments/' + current.id + '/lessons/' + current.ids[1]
    const checkWidth = async (page) => {
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0)
    }
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [768, 1024],
      [1280, 720],
      [1440, 900],
    ]) {
      await t.test(`${width}×${height} layout, statistics, activity and keyboard`, async (t) => {
        const page = await browser.newPage({ viewport: { width, height } })
        t.after(() => page.close())
        await login(page, learner)
        const main = page.getByRole('main')
        const next = main.getByRole('link', { name: 'Tiếp tục học', exact: true })
        await next.waitFor()
        await main.getByText('Xin chào, Minh Anh!').waitFor()
        await main.getByText('0 thẻ', { exact: true }).waitFor()
        assert.equal(
          await main.getByRole('link', { name: 'Ôn tập' }).getAttribute('href'),
          '/app/flashcards/review',
        )
        assert.equal(await next.getAttribute('href'), nextPath)
        assert.deepEqual(await main.locator('dd').allTextContents(), ['3', '1', '1', '3'])
        assert.deepEqual(
          await main.locator('progress').evaluateAll((nodes) => nodes.map((n) => n.value)),
          [67, 0, 100],
        )
        assert.equal(await main.locator('time').count(), 5)
        await checkWidth(page)
        if (process.env.DASHBOARD_SCREENSHOTS) {
          await page.screenshot({
            path: join(process.env.DASHBOARD_SCREENSHOTS, 'dashboard-' + width + '.png'),
            fullPage: true,
          })
        }
        const filter = main.getByRole('combobox', { name: 'Thời gian hoạt động' })
        await filter.selectOption('7')
        assert.equal(await main.locator('time').count(), 3)
        await filter.selectOption('30')
        assert.equal(await main.locator('time').count(), 5)
        await main.getByRole('link', { name: 'Khóa học của tôi' }).focus()
        await page.keyboard.press('Tab')
        await page.keyboard.press('Tab')
        assert.ok(
          await next.evaluate(
            (node) =>
              node === document.activeElement && getComputedStyle(node).outlineStyle !== 'none',
          ),
        )
        await page.keyboard.press('Enter')
        await page.waitForURL(origin + nextPath)
        await page.getByText('Nội dung kiểm thử').waitFor()
        await page.goBack()
        await next.waitFor()
        await checkWidth(page)
      })
    }

    await t.test('progress update, retry and access change', async (t) => {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
      t.after(() => page.close())
      await login(page, learner)
      const next = page.getByRole('link', { name: 'Tiếp tục học', exact: true })
      await next.click()
      await page.getByRole('button', { name: 'Đánh dấu hoàn thành' }).click()
      await page.getByText('Bạn đã hoàn thành khóa học!').waitFor()
      await page.goBack()
      await page.getByRole('link', { name: 'Bắt đầu học', exact: true }).waitFor()
      assert.deepEqual(await page.locator('main dd').allTextContents(), ['3', '0', '2', '4'])
      await db.course.update({ where: { id: current.id }, data: { status: 'DRAFT' } })
      const route = '**/enrollments/me/overview'
      const delay = Promise.withResolvers()
      await page.route(route, async (request) => {
        await delay.promise
        return request.fulfill({
          status: 403,
          json: { success: false, error: { code: 'FORBIDDEN', message: 'test' } },
        })
      })
      await page.reload()
      await page.getByText('Đang tải tổng quan học tập…').waitFor()
      delay.resolve()
      await page.getByRole('alert').waitFor()
      await page.unroute(route)
      await page.getByRole('button', { name: 'Thử lại' }).click()
      await page.getByText('Tạm thời không khả dụng', { exact: true }).waitFor()
      await page.getByText(/Có 1 khóa học tạm thời không khả dụng/).waitFor()
      assert.deepEqual(await page.locator('main dd').allTextContents(), ['3', '0', '1', '1'])
      assert.equal(await page.locator('main a[href*="' + current.id + '"]').count(), 0)
      assert.equal(await page.getByText('Câu lệnh điều kiện').count(), 0)
    })

    await t.test('independent new learner on mobile', async (t) => {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
      t.after(() => page.close())
      await login(page, beginner)
      await page.getByText('Bạn chưa ghi danh khóa học nào.').waitFor()
      assert.deepEqual(await page.locator('main dd').allTextContents(), ['0', '0', '0', '0'])
      await checkWidth(page)
      if (process.env.DASHBOARD_SCREENSHOTS) {
        await page.screenshot({
          path: join(process.env.DASHBOARD_SCREENSHOTS, 'dashboard-empty.png'),
          fullPage: true,
        })
      }
      await page.getByRole('main').getByRole('link', { name: 'Khám phá khóa học' }).click()
      await page.waitForURL(origin + '/courses')
      await page.locator('a[href="/courses/' + fresh.id + '"]').click()
      await page.getByRole('button', { name: 'Ghi danh miễn phí' }).click()
      await page.getByText('Nội dung kiểm thử').waitFor()
      await page.goto(origin + '/app')
      const first = page.getByRole('link', { name: 'Bắt đầu học', exact: true })
      assert.equal(
        await first.getAttribute('href'),
        '/app/enrollments/' + fresh.id + '/lessons/' + fresh.ids[0],
      )
      assert.deepEqual(await page.locator('main dd').allTextContents(), ['1', '0', '0', '0'])
      await checkWidth(page)
    })
  } finally {
    await browser.close()
    await db.$transaction([
      db.enrollment.deleteMany({
        where: { userId: { in: users }, course: { instructorId: { in: users } } },
      }),
      db.course.deleteMany({ where: { instructorId: { in: users } } }),
      db.user.deleteMany({ where: { id: { in: users } } }),
    ])
  }
})
