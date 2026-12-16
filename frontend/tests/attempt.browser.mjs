// T16 uses the real HTTP routers, auth and isolated PostgreSQL. No provider is installed.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { checkResults } from './quiz-results.browser.mjs'
import { startFlashcardFixture } from './flashcard-fixture.mjs'

const { hash } = createRequire(new URL('../../backend/package.json', import.meta.url))('bcryptjs')
const { chromium } = await import(
  process.argv[2] ? pathToFileURL(process.argv[2]).href : 'playwright-core'
)
const mode = process.argv[3] ?? '--manual'
if (!['--smoke', '--matrix', '--manual'].includes(mode)) throw Error('Unknown mode')
if (
  process.env.AI_API_KEY ||
  process.env.GEMINI_API_KEY ||
  process.env.GOOGLE_API_KEY ||
  Object.entries(process.env).some(
    ([key, value]) =>
      /^AI_.*(ENABLED|CONFIRMED)$/.test(key) && value !== '0' && value !== 'false' && value,
  )
)
  throw Error('AI must be OFF')
const manual = mode === '--manual'
const results = process.argv[4] === '--results'
const port = results ? (manual ? 15471 : 15472) : manual ? 15461 : 15462
const explanations = [
  'useState lưu giá trị giữa các lần kết xuất. Hàm cập nhật trạng thái yêu cầu React hiển thị lại với giá trị mới.',
  'React dùng key ổn định để nhận diện từng phần tử khi danh sách được thêm, xóa hoặc sắp xếp lại.',
  'map tạo mảng mới. Mỗi số được nhân đôi, nên kết quả lần lượt là 2, 4 và 6.',
  'Component cha truyền dữ liệu qua props. Component con đọc giá trị được truyền vào.',
]
const origin = 'http://127.0.0.1:' + port
const route = '/app/quizzes'
const examples = [
  [
    'Công cụ nào giúp lưu trạng thái trong một component React?',
    ['useState', 'useEffect', 'useMemo', 'useRef'],
    0,
    'React Hooks',
  ],
  [
    'Thuộc tính nào giúp React nhận diện từng phần tử trong danh sách?',
    ['title', 'key', 'value', 'className'],
    1,
    'Danh sách',
  ],
  [
    'Kết quả của biểu thức sau là gì?\n[1, 2, 3].map(n => n * 2)',
    ['[1, 2, 3]', '[1, 4, 9]', '[2, 4, 6]', '6'],
    2,
    'JavaScript',
  ],
  [
    'Props được truyền theo hướng nào?',
    ['Từ trình duyệt đến DB', 'Từ con lên cha', 'Giữa các tab', 'Từ cha xuống con'],
    3,
    'Component',
  ],
]
function inspect(value) {
  if (value && typeof value === 'object')
    for (const [key, item] of Object.entries(value)) {
      assert.doesNotMatch(
        key,
        /correct|explanation|selected|score|snapshot|answer|owner|source|document|token|userId/i,
      )
      inspect(item)
    }
}
test((results ? 'T17' : 'T16') + ' · Chrome / API / PostgreSQL Test · AI OFF', async (t) => {
  const { db, mock, apiPort } = await startFlashcardFixture(t, port, 'ATTEMPT')
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: !manual,
    handleSIGINT: false,
  })
  t.diagnostic('Chrome ' + browser.version() + ' | FE ' + port + ' | API ' + apiPort)
  const users = []
  async function login(page, role = 'STUDENT') {
    const email = randomUUID() + '@example.test'
    const password = randomBytes(20).toString('hex') + 'Aa1!'
    const user = await db.user.create({
      data: {
        email,
        role,
        displayName: 'Minh An',
        emailVerifiedAt: new Date(),
        passwordHash: await hash(password, 10),
      },
    })
    users.push(user.id)
    const ownerId = user.id
    const questions = []
    for (const [sortOrder, [prompt, optionsJson, correctIndex, label]] of examples.entries()) {
      const topic = await db.topic.create({
        data: { ownerId, label, normalizedName: label.toLowerCase() },
      })
      questions.push({
        prompt,
        optionsJson,
        correctIndex,
        topicId: topic.id,
        explanation: results
          ? explanations[sortOrder] +
            (!manual && sortOrder === 2 && page.viewportSize().width === 320
              ? '\nconst víDụ = "' + 'ĐồThị'.repeat(60) + '"'
              : '')
          : 'T16 · Lời giải riêng ' + sortOrder,
        sortOrder,
      })
    }
    const quiz = await db.quiz.create({
      data: {
        ownerId,
        title: 'React và JavaScript cơ bản',
        difficulty: 'BEGINNER',
        questions: { create: questions },
      },
    })
    await page.goto(origin + route)
    await page.locator('input[type=email]').fill(email)
    await page.locator('input[type=password]').fill(password)
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
    await page.getByRole('button', { name: 'Bắt đầu làm bài' }).waitFor()
    return quiz
  }
  const interrupted = () => void browser.close()
  process.once('SIGINT', interrupted)
  try {
    const matrix =
      mode === '--matrix'
        ? [
            [320, 568],
            [390, 844],
            [768, 1024],
            [1280, 720],
            [1440, 900],
          ]
        : [[1280, 720]]
    for (const [width, height] of matrix)
      await t.test(width + '×' + height, async () => {
        const context = await browser.newContext({
          viewport: { width, height },
          hasTouch: width < 768,
        })
        const page = await context.newPage()
        page.setDefaultTimeout(15000)
        const quiz = await login(page, width === 768 ? 'INSTRUCTOR' : 'STUDENT')
        if (manual) {
          t.diagnostic('Đã đăng nhập bằng tài khoản Test. Đóng cửa sổ Chrome để dọn fixture.')
          await new Promise((resolve) => {
            browser.once('disconnected', resolve)
            context.once('close', resolve)
            page.once('close', resolve)
          })
          return
        }
        const main = page.getByRole('main')
        const button = (name) => main.getByRole('button', { name, exact: true })
        const radio = (name) => main.getByRole('radio', { name, exact: true })
        const dialog = page.getByRole('dialog')
        const errors = []
        page.on('pageerror', (e) => errors.push(e.name))
        let starts = 0,
          submits = 0,
          details = 0
        page.on('request', (r) => {
          if (r.url().endsWith('/attempts') && r.method() === 'POST') starts++
          if (r.url().endsWith('/submit') && r.method() === 'POST') submits++
          if (r.url().endsWith('/quizzes/' + quiz.id) && r.method() === 'GET') details++
          if (/requestKey=|token=|proof=/.test(r.url())) errors.push('private URL')
        })
        async function capture(name) {
          assert.equal(
            await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
            0,
            name,
          )
          if (process.env.ATTEMPT_SCREENSHOTS) {
            await page.mouse.move(1, 1)
            await page.evaluate(() => window.scrollTo(0, 0))
            await page.screenshot({
              path: join(process.env.ATTEMPT_SCREENSHOTS, name + '-' + width + '.png'),
              animations: 'disabled',
              fullPage: name !== 'retry-confirm',
            })
          }
        }
        const start = page.waitForResponse(
          (r) => r.url().endsWith('/attempts') && r.request().method() === 'POST',
        )
        const opened = page.waitForResponse(
          (r) => /\/quiz-attempts\/[\da-f-]+$/.test(r.url()) && r.request().method() === 'GET',
        )
        await button('Bắt đầu làm bài').dblclick()
        const [a, b] = await Promise.all([start, opened])
        assert.equal(a.status(), 201)
        assert.equal(b.status(), 200)
        const body = await a.json()
        for (const r of [a, b]) {
          assert.equal(r.headers()['cache-control'], 'private, no-store')
          const json = await r.json()
          inspect(json)
          assert.equal(json.data.status, 'IN_PROGRESS')
          assert.ok(!JSON.stringify(json).includes('Lời giải riêng'))
          assert.deepEqual(json, body)
        }
        const id = body.data.id
        const url = origin + '/app/quiz-attempts/' + id
        const first = radio('A useState')
        await first.waitFor()
        assert.equal(await main.locator('input:checked').count(), 0)
        assert.equal(details, 0)
        assert.equal(starts, 1)
        assert.equal(await db.quizAttempt.count({ where: { quizId: quiz.id } }), 1)
        await capture('player')
        await button('Nộp bài').click()
        await dialog.getByText(/4 câu bỏ trống/).waitFor()
        assert.equal(
          await dialog
            .getByRole('button', { name: 'Hủy' })
            .evaluate((el) => el === document.activeElement),
          true,
        )
        await capture('confirm-blank')
        await page.keyboard.press('Escape')
        await dialog.waitFor({ state: 'hidden' })
        assert.equal(submits, 0)
        await first.focus()
        await page.keyboard.press('Space')
        await page.keyboard.press('ArrowDown')
        assert.ok(await radio('B useEffect').isChecked())
        await button('Xóa lựa chọn').click()
        assert.equal(await main.locator('input:checked').count(), 0)
        await first.click()
        await button('Câu sau').click()
        await radio('A title').click()
        await button('Câu sau').click()
        await radio('C [2, 4, 6]').click()
        await main.getByText('Đã trả lời 3/4').waitFor()
        await capture('selected')
        if (results) {
          await checkResults({
            t,
            page,
            main,
            dialog,
            radio,
            button,
            capture,
            db,
            id,
            quiz,
            width,
            inspect,
            browser,
            login,
            url,
          })
          assert.equal(starts, 1)
          assert.equal(submits, 2)
          assert.equal(details, 0)
          assert.equal(mock.calls, 0)
          assert.deepEqual(errors, [])
          await context.close()
          return
        }
        if (width === 768 || width === 1280) {
          await db.quiz.delete({ where: { id: quiz.id, ownerId: quiz.ownerId } })
          assert.equal((await db.quizAttempt.findUniqueOrThrow({ where: { id } })).quizId, null)
        }
        const loss = width === 390 || width === 1280
        if (loss)
          await page.route(
            '**/quiz-attempts/*/submit',
            async (route) => {
              const response = await route.fetch()
              assert.equal(response.status(), 200)
              await route.abort('failed')
            },
            { times: 1 },
          )
        await button('Nộp bài').click()
        await dialog.getByText(/1 câu bỏ trống/).waitFor()
        await page.keyboard.press('Tab')
        const confirm = dialog.getByRole('button', { name: 'Xác nhận nộp' })
        assert.ok(await confirm.evaluate((el) => el === document.activeElement))
        if (width === 320) await page.keyboard.press('Enter')
        else await confirm.dblclick()
        async function record() {
          const row = await db.quizAttempt.findUniqueOrThrow({
            where: { id },
            select: {
              quizId: true,
              status: true,
              score: true,
              updatedAt: true,
              submittedAt: true,
              answers: {
                orderBy: { snapshotQuestionKey: 'asc' },
                select: { id: true, selectedIndex: true, isCorrect: true },
              },
            },
          })
          assert.equal(row.status, 'SUBMITTED')
          assert.equal(row.score, 50)
          assert.equal(row.answers.length, 4)
          assert.equal(row.answers.filter((a) => a.selectedIndex === null).length, 1)
          return row
        }
        if (loss) {
          await button('Gửi lại bài nộp').waitFor()
          assert.equal(submits, 1)
          const before = await record()
          await capture('reconcile')
          if (width === 390) await button('Kiểm tra kết quả').click()
          else await button('Gửi lại bài nộp').click()
          await main.getByText('50%').waitFor()
          assert.deepEqual(await record(), before)
        }
        await main.getByText('50%').waitFor()
        await capture('summary')
        const submitted = await record()
        assert.equal(submits, width === 1280 ? 2 : 1)
        assert.equal(await main.getByRole('radio').count(), 0)
        await page.reload()
        await main.getByText('50%').waitFor()
        assert.deepEqual(await record(), submitted)
        assert.equal(starts, 1)
        assert.equal(details, 0)
        if (width === 1280) {
          const other = await browser.newContext()
          const foreign = await other.newPage()
          await login(foreign)
          const denied = foreign.waitForResponse(
            (r) =>
              r.url().endsWith('/api/v1/quiz-attempts/' + id) && r.request().method() === 'GET',
          )
          await foreign.goto(url)
          assert.equal((await denied).status(), 404)
          await foreign.getByText(/Không tìm thấy lượt/).waitFor()
          await other.close()
          await db.session.updateMany({
            where: { userId: quiz.ownerId },
            data: { revokedAt: new Date() },
          })
          await page.reload()
          await page.locator('input[type=email]').waitFor()
          assert.equal(await page.getByText('50%').count(), 0)
        }
        assert.deepEqual(errors, [])
        assert.equal(mock.calls, 0)
        t.diagnostic(
          'Player allowlist + no-store PASS | start=' +
            starts +
            ' | submit=' +
            submits +
            ' | canonical answers=4 | score=50% | source removed=' +
            !submitted.quizId +
            ' | response loss=' +
            loss,
        )
        await context.close()
      })
  } finally {
    process.off('SIGINT', interrupted)
    await browser.close()
    const userId = { in: users }
    const usage = await db.aiUsageLog.count({ where: { userId } })
    await db.$transaction([
      db.quizAttempt.deleteMany({ where: { userId } }),
      db.quiz.deleteMany({ where: { ownerId: userId } }),
      db.topic.deleteMany({ where: { ownerId: userId } }),
      db.user.deleteMany({ where: { id: userId } }),
    ])
    assert.equal(await db.user.count({ where: { id: userId } }), 0)
    assert.equal(usage, 0)
    t.diagnostic('Cleanup PASS | AI usage=0')
  }
})
