// From frontend: node tests/move-lesson.browser.mjs /path/to/playwright-core/index.mjs
// Requires local Chrome. All assets and API responses are served from memory.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test, after } from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'vite'

const { chromium } = await import(
  process.argv[2] ? pathToFileURL(process.argv[2]).href : 'playwright-core'
)
const origin = 'http://127.0.0.1:54978'
process.env.VITE_API_BASE_URL = origin + '/api/v1'
const { output } = await build({ envFile: false, build: { write: false }, logLevel: 'error' })
const assets = new Map(
  output.map((file) => ['/' + file.fileName, file.type === 'chunk' ? file.code : file.source]),
)
const browser = await chromium.launch({ channel: 'chrome' })
after(() => browser.close())

const date = '2026-01-01T00:00:00Z'
const user = {
  id: randomUUID(),
  email: 'instructor@example.test',
  displayName: 'Instructor',
  role: 'INSTRUCTOR',
  status: 'ACTIVE',
  emailVerifiedAt: date,
  createdAt: date,
  updatedAt: date,
  avatarUrl: null,
  bio: null,
  preferences: {},
}
const course = {
  id: randomUUID(),
  title: 'Move Lesson',
  status: 'DRAFT',
  description: '',
  category: 'CS',
  level: 'BEGINNER',
  createdAt: date,
  updatedAt: date,
  instructor: { displayName: user.displayName },
  instructorId: user.id,
  chapterCount: 2,
  enrollmentCount: 0,
  moderationReason: null,
}
const lesson = { id: randomUUID(), title: 'A2', sortOrder: 1 }
const destination = { id: randomUUID(), title: 'B', lessons: [], sortOrder: 2 }
// Exercise the scroll boundary at 320px with a valid long chapter title.
const source = {
  id: randomUUID(),
  title: 'Chương nguồn '.repeat(11).trim(),
  lessons: [lesson],
  sortOrder: 1,
}
const outline = {
  ...course,
  chapters: [source, destination],
  completedIds: [],
  canManage: true,
  progress: 0,
  total: 1,
}

async function checkLayout(dialog, requireScroll) {
  const result = await dialog.evaluate((node) => {
    const body = document.getElementById(node.getAttribute('aria-describedby'))
    const actions = [...node.querySelectorAll('button')].slice(-2)
    const inside = (rect, box) =>
      rect.width > 0 &&
      rect.height > 0 &&
      rect.left >= box.left &&
      rect.right <= box.right &&
      rect.top >= box.top &&
      rect.bottom <= box.bottom
    const bounds = node.getBoundingClientRect()
    const viewport = { left: 0, top: 0, right: innerWidth, bottom: innerHeight }
    const positions = () =>
      actions.map((button) => {
        const box = button.getBoundingClientRect()
        return inside(box, bounds) && box.top >= body.getBoundingClientRect().bottom
          ? box.top
          : null
      })
    const initial = positions()
    body.scrollTop = 0
    const top = positions()
    body.scrollTop = body.scrollHeight
    return {
      visible: inside(bounds, viewport),
      initial,
      top,
      bottom: positions(),
      scrolled: body.scrollTop,
      outer: node.scrollTop,
      overflow: [document.documentElement, node, body].map((el) => el.scrollWidth - el.clientWidth),
    }
  })
  assert.ok(result.visible)
  assert.deepEqual(result.overflow, [0, 0, 0])
  assert.equal(result.initial.length, 2)
  assert.ok(
    result.initial.every(Number.isFinite),
    'Both actions must be fully visible before scrolling',
  )
  assert.deepEqual(result.top, result.initial)
  assert.deepEqual(result.bottom, result.initial)
  assert.equal(result.outer, 0)
  if (requireScroll) assert.ok(result.scrolled > 0, 'Only the body should scroll')
}

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [768, 1024],
  [1280, 720],
  [1440, 900],
]) {
  test(`Move dialog ${width}×${height} — actions, scrolling and error focus`, async (t) => {
    const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block' })
    t.after(() => page.close())
    page.setDefaultTimeout(6000)
    const path = '/api/v1/courses/' + course.id
    const moves = []
    let failReload = false
    await page.route('**/*', (route) => {
      const req = route.request()
      const url = new URL(req.url())
      if (url.origin !== origin) return route.abort()
      const ok = (data) => route.fulfill({ json: { success: true, data } })
      const fail = (code) =>
        route.fulfill({
          status: code,
          json: {
            success: false,
            error: { code: code === 409 ? 'CONFLICT' : 'INTERNAL_ERROR', message: 'fixture' },
          },
        })
      const key = req.method() + ' ' + url.pathname
      if (key === 'POST /api/v1/auth/refresh') return ok({ user, accessToken: 'fixture' })
      if (key === 'GET /api/v1/users/me') return ok(user)
      if (key === 'GET ' + path) return ok(course)
      if (key === 'GET ' + path + '/content') return failReload ? fail(500) : ok(outline)
      if (key === 'PATCH ' + path + '/lessons/' + lesson.id + '/move') {
        const status = moves.length === 0 ? 409 : 500
        moves.push(status)
        return fail(status)
      }
      const file = req.resourceType() === 'document' ? '/index.html' : url.pathname
      if (!assets.has(file)) return route.abort()
      const contentType = file.endsWith('.js')
        ? 'application/javascript'
        : file.endsWith('.css')
          ? 'text/css'
          : 'text/html; charset=utf-8'
      return route.fulfill({ body: assets.get(file), contentType })
    })
    await page.goto(origin + '/instructor/courses/' + course.id + '/edit')
    const trigger = page.getByRole('button', { name: 'Thao tác bài học: A2' })
    // ActionMenu closes on viewport scroll. Finish scrolling before opening it.
    await trigger.scrollIntoViewIfNeeded()
    await trigger.click()
    await page.getByRole('menuitem', { name: 'Chuyển sang chương khác' }).click()
    const dialog = page.getByRole('dialog', { name: 'Chuyển sang chương khác' })
    const target = dialog.getByRole('combobox', { name: 'Chương đích' })
    const reload = dialog.getByRole('button', { name: 'Tải lại chương trình' })
    const confirm = dialog.getByRole('button', { name: 'Chuyển bài học' })
    const focused = (control) => control.and(page.locator(':focus')).waitFor()
    await focused(dialog.getByRole('button', { name: 'Hủy' }))
    await checkLayout(dialog, false)
    for (const status of [409, 500]) {
      await target.selectOption(destination.id)
      await confirm.press('Enter')
      await focused(reload)
      assert.equal(moves.at(-1), status)
      assert.ok(await dialog.getByRole('alert').isVisible())
      assert.ok(await confirm.isDisabled())
      await checkLayout(dialog, width === 320)
      if (status === 500) {
        failReload = true
        await page.keyboard.press('Enter')
        await dialog.getByText(/Chưa tải được chương trình/).waitFor()
        await focused(reload)
        await checkLayout(dialog, width === 320)
        failReload = false
      }
      await page.keyboard.press('Enter')
      await focused(target)
      assert.equal(await target.inputValue(), '')
      await checkLayout(dialog, false)
    }
    assert.deepEqual(moves, [409, 500])
  })
}
