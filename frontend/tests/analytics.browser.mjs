// T20. Real learner sessions and private Test data. No provider or Development server.
import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { attemptService } from '../../backend/dist/modules/quiz/attempt.service.js'
import { reviewRecommendations } from './recommendation-review.mjs'
import { reviewTopics } from './topic-review.mjs'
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
      /^AI_.*(ENABLED|CONFIRMED)$/.test(key) && value && value !== '0' && value !== 'false',
  )
)
  throw Error('AI must be OFF')
const manual = mode === '--manual'
const topics = process.argv[4] === '--topics'
const recommendations = process.argv[4] === '--recommendations'
const manualPort = recommendations ? 15501 : topics ? 15491 : 15481
const port = manualPort + (manual ? 0 : 1)
const origin = 'http://127.0.0.1:' + port
const overview = '/api/v1/analytics/overview'
const day = 86400000
const now = Date.now()
const at = (ago = 0) => new Date(now - ago)
const quizTitle = 'JavaScript · Hàm và mảng'
const longTitle = 'Tư duy thuật toán · ' + 'CâyNhịPhân'.repeat(11)
const dims =
  mode === '--matrix'
    ? [
        [320, 568],
        [390, 844],
        [768, 1024],
        [1280, 720],
        [1440, 900],
      ]
    : [[1280, 720]]

async function populate(db, a, b, narrow) {
  const ownerId = a.id
  const { id: topicId } = await db.topic.create({
    data: { ownerId, label: 'JavaScript', normalizedName: 'javascript' },
  })
  for (const [title, n, days] of [
    ['Nền tảng lập trình', 1, 30],
    [narrow ? longTitle : 'JavaScript từ cơ bản đến nâng cao', 9, 7],
  ]) {
    await db.learningPath.create({
      data: {
        ownerId,
        createdAt: at(days * day),
        title,
        goal: 'Thực hành',
        level: 'BEGINNER',
        targetDays: 30,
        minutesPerDay: 30,
        items: {
          create: Array.from({ length: n }, (_, sortOrder) => ({
            topicId,
            sortOrder,
            title: 'Chủ đề ' + (sortOrder + 1),
            status: sortOrder === 0 ? 'COMPLETED' : 'NOT_STARTED',
          })),
        },
      },
    })
  }
  for (const [status, title, total, enrolled, completed] of [
    ['PUBLISHED', 'Lập trình web', 4, 31, [3 * day, 6 * day]],
    ['ARCHIVED', 'Cấu trúc dữ liệu', 6, 12, [7 * day + 1, 9 * day, 11 * day]],
    ['DRAFT', 'Nội dung riêng', 3, 2, [day]],
  ]) {
    const course = await db.course.create({
      data: {
        instructorId: b.id,
        title,
        level: 'BEGINNER',
        category: 'Web',
        status,
        chapters: {
          create: {
            title: 'Thực hành',
            sortOrder: 0,
            lessons: {
              create: Array.from({ length: total }, (_, sortOrder) => ({
                title: [
                  'Biến và kiểu dữ liệu',
                  'Câu lệnh điều kiện',
                  'Vòng lặp',
                  'Hàm',
                  'Mảng',
                  'Đối tượng',
                ][sortOrder],
                sortOrder,
                markdown: 'Bài học mẫu.',
              })),
            },
          },
        },
      },
      include: { chapters: { include: { lessons: { orderBy: { sortOrder: 'asc' } } } } },
    })
    await db.enrollment.create({
      data: {
        userId: ownerId,
        courseId: course.id,
        enrolledAt: at(enrolled * day),
        progress: {
          create: completed.map((ago, i) => ({
            lessonId: course.chapters[0].lessons[i].id,
            completedAt: at(ago),
          })),
        },
      },
    })
  }
  const examples = [
    [
      'Từ khóa khai báo hằng?',
      ['const', 'let', 'var', 'export'],
      'const tạo ràng buộc không thể gán lại.',
    ],
    [
      'Phương thức tạo mảng mới bằng cách biến đổi mỗi phần tử?',
      ['push', 'map', 'fill', 'sort'],
      'map tạo mảng mới từ kết quả của hàm chuyển đổi.',
    ],
    ['Giá trị của [1,2].length?', ['0', '1', '2', '3'], 'Mảng có hai phần tử.'],
    [
      'Kiểu của một hàm trong JavaScript khi dùng typeof?',
      ['object', 'number', 'string', 'function'],
      'typeof trả về chuỗi function cho một hàm.',
    ],
  ]
  const source = await db.quiz.create({
    data: {
      ownerId,
      title: quizTitle,
      difficulty: 'BEGINNER',
      questions: {
        create: examples.map(([prompt, optionsJson, explanation], i) => ({
          topicId,
          prompt,
          optionsJson,
          explanation,
          correctIndex: i,
          sortOrder: i,
        })),
      },
    },
  })
  const session = await db.session.findFirstOrThrow({
    where: { userId: ownerId, revokedAt: null },
    select: { id: true },
  })
  const actor = { id: ownerId, role: a.role, sessionId: session.id }
  const service = attemptService(db)
  const first = await service.start(actor, source.id, randomUUID())
  async function submit(player, choices, ago) {
    const result = await service.submit(actor, player.id, {
      answers: player.questions.map(({ questionKey }, i) => ({
        questionKey,
        selectedIndex: choices[i],
      })),
    })
    await db.quizAttempt.update({
      where: { id: player.id },
      data: { createdAt: at(ago + 60000), submittedAt: at(ago), updatedAt: at(ago) },
    })
    await db.quizAnswer.updateMany({
      where: { attemptId: player.id },
      data: { createdAt: at(ago), updatedAt: at(ago) },
    })
    return result
  }
  const parent = await submit(first, [0, 0, 2, null], 2 * day)
  const child = await service.retry(actor, parent.id, randomUUID())
  const second = await submit(child, [1, 3], day)
  assert.deepEqual([parent.score, second.score], [50, 100])
  await db.quiz.delete({ where: { id: source.id, ownerId } })
  const deck = await db.flashcardDeck.create({ data: { ownerId, title: 'Thuật ngữ lập trình' } })
  for (const [i, ago] of [day, 0, 1, -day, -5 * day].entries()) {
    const f = await db.flashcard.create({
      data: {
        topicId,
        deckId: deck.id,
        front: 'Thuật ngữ ' + (i + 1),
        back: 'Ví dụ ' + (i + 1),
        dueAt: at(ago),
      },
    })
    if (i === 1)
      await db.flashcardReview.createMany({
        data: [8, 3].map((d) => ({
          flashcardId: f.id,
          requestKey: randomUUID(),
          rating: 'GOOD',
          reviewedAt: at(d * day),
          nextDueAt: at((d - 3) * day),
        })),
      })
  }
  const rows = await db.quizAnswer.findMany({
    where: { attempt: { userId: ownerId, status: 'SUBMITTED' } },
    select: { selectedIndex: true, isCorrect: true },
  })
  const facts = [
    rows.filter((q) => q.isCorrect).length,
    rows.filter((q) => q.selectedIndex !== null).length,
    rows.length,
    await db.flashcard.count({ where: { deckId: deck.id, dueAt: { lte: at() } } }),
    await db.flashcard.count({ where: { deckId: deck.id } }),
  ]
  assert.deepEqual(facts, [4, 5, 6, 3, 5])
  return { attemptId: second.id, facts }
}

function waitRead(page, days) {
  return page.waitForResponse(
    (r) => r.request().method() === 'GET' && r.url().endsWith(overview + '?days=' + days),
  )
}
async function checkResponse(response, days, empty = false) {
  assert.equal(response.status(), 200)
  assert.equal(response.headers()['cache-control'], 'private, no-store')
  const { data } = await response.json()
  assert.ok(
    !/ownerId|userId|snapshot|correctIndex|selectedIndex|explanation|prompt|front|back|Nội dung riêng|refreshHash/i.test(
      JSON.stringify(data),
    ),
  )
  assert.equal(data.days, days)
  assert.equal(data.asOf, at().toISOString())
  assert.equal(data.activityFrom, at(days * day).toISOString())
  assert.deepEqual(data.studyTime, { status: 'UNAVAILABLE', activeSeconds: null })
  const { learningPaths: p, courses: c, quizzes: q, flashcards: f, activity } = data
  if (empty) {
    assert.equal(
      p.totalPaths +
        c.totalEnrollments +
        q.submittedAttempts +
        f.totalCards +
        activity.items.length,
      0,
    )
    assert.equal(q.accuracyPercent, null)
    return
  }
  assert.deepEqual(
    [p.completedItems, p.totalItems, p.completedPaths, p.totalPaths, p.progressPercent],
    [2, 10, 1, 2, 20],
  )
  assert.deepEqual(
    [
      c.completedLessons,
      c.totalLessons,
      c.accessibleEnrollments,
      c.unavailableEnrollments,
      c.progressPercent,
    ],
    [5, 10, 2, 1, 50],
  )
  assert.deepEqual(
    [
      q.correctAnswers,
      q.answeredQuestions,
      q.unansweredQuestions,
      q.submittedAttempts,
      q.accuracyPercent,
    ],
    [4, 5, 1, 2, 80],
  )
  assert.deepEqual([f.dueCards, f.totalCards], [3, 5])
  assert.equal(activity.items.length, days === 7 ? 6 : 12)
  assert.equal(activity.items.at(-1).occurredAt, data.activityFrom)
  assert.equal(
    activity.items.some((item) => item.occurredAt === at(7 * day + 1).toISOString()),
    days === 30,
  )
  assert.equal(activity.hasMore, false)
  return activity.items.length
}
const suite =
  (recommendations ? 'T21' : 'T20') + ' • Analytics • Chrome / API / PostgreSQL Test • AI OFF'
test(suite, async (t) => {
  let clock = now
  const { db, mock, apiPort, storage } = await startFlashcardFixture(
    t,
    port,
    'ANALYTICS',
    () => clock ?? Date.now(),
  )
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: !manual,
    handleSIGINT: false,
  })
  const users = []
  const stop = () => void browser.close()
  process.once('SIGINT', stop)
  t.diagnostic(
    'Chrome ' +
      browser.version() +
      ' | FE ' +
      port +
      ' | API ' +
      apiPort +
      ' | asOf ' +
      at().toISOString(),
  )
  async function account(displayName, role) {
    const password = randomBytes(16).toString('hex') + 'Aa1!'
    const user = await db.user.create({
      data: {
        email: randomUUID() + '@example.test',
        passwordHash: await hash(password, 10),
        displayName,
        role,
        emailVerifiedAt: new Date(),
      },
      select: { id: true, email: true, role: true },
    })
    users.push(user.id)
    return { ...user, password }
  }
  async function login(page, who, path) {
    await page.goto(origin + path)
    await page.locator('input[type=email]').fill(who.email)
    await page.locator('input[type=password]').fill(who.password)
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
  }
  try {
    for (const [width, height] of dims)
      await t.test(width + '×' + height, async () => {
        const viewport = { width, height }
        const context = await browser.newContext({ viewport, hasTouch: width < 768 })
        const page = await context.newPage()
        const main = page.getByRole('main')
        const accuracy = main
          .getByRole('region', { name: 'Chỉ số học tập' })
          .getByText('80%', { exact: true })
        const text = (value) => main.getByText(value, { exact: true })
        const button = (n) => main.getByRole('button', { name: n + ' ngày', exact: true })
        const errors = []
        page.on('pageerror', (e) => errors.push(e.name))
        page.on('request', (r) => {
          if (
            r.url().includes(overview) &&
            (r.method() !== 'GET' || !/^\?days=(7|30)$/.test(new URL(r.url()).search))
          )
            errors.push('invalid request')
        })
        async function capture(name) {
          assert.equal(
            await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
            0,
            name,
          )
          if (!process.env.ANALYTICS_SCREENSHOTS) return
          await page.mouse.move(0, 0)
          await page.evaluate(() => scrollTo(0, 0))
          await page.screenshot({
            path: join(process.env.ANALYTICS_SCREENSHOTS, name + '-' + width + '.png'),
            fullPage: true,
            animations: 'disabled',
          })
        }
        const a = await account('Minh An', width === 768 ? 'INSTRUCTOR' : 'STUDENT')
        const b = await account('Ngọc Anh', 'INSTRUCTOR')
        await login(page, a, '/app')
        await main.getByRole('heading', { name: 'Tổng quan học tập', exact: true }).waitFor()
        await text('Bạn chưa ghi danh khóa học nào.').waitFor()
        clock = now
        const fixture = await populate(db, a, b, width === 320)
        async function openSecond() {
          const other = await browser.newContext({ viewport })
          const blank = await other.newPage()
          const empty = waitRead(blank, 7)
          await login(blank, b, '/app/analytics')
          await checkResponse(await empty, 7, true)
          await blank.getByText('Chưa có lộ trình').waitFor()
          if (recommendations)
            await blank.getByText('Chưa có hoạt động cần ưu tiên ôn tập').waitFor()
          if (topics || recommendations) await blank.getByText('0 / 0', { exact: true }).waitFor()
          // Both initial sessions have read the fixture at the same boundary.
          // Let subsequent manual submissions enter the all-time window.
          if (recommendations) clock = null
          await page.bringToFront()
          console.log(
            recommendations
              ? 'RR01–06 • A Minh An 3/5 thẻ, 2 chủ đề • B Ngọc Anh React State 0/0. Đóng A để dọn Test.'
              : topics
                ? 'TA01–06 • A Minh An 10 chủ đề • B Ngọc Anh React State 0/0 • Đóng A để dọn Test.'
                : 'A Minh An • 20%, 50%, 80%, 3/5. B Ngọc Anh • mới. Đóng cửa sổ A để dọn Test.',
          )
          await new Promise((resolve) => {
            browser.once('disconnected', resolve)
            page.once('close', resolve)
          })
          return
        }
        async function openAnalytics() {
          if (width < 1024) await page.locator('button[data-nav-toggle]').click()
          await page.getByRole('link', { name: 'Phân tích học tập', exact: true }).click()
        }
        if (topics || recommendations) {
          const exercise = recommendations ? reviewRecommendations : reviewTopics
          await exercise({
            storage,
            advance: () => {
              clock = Date.now()
            },
            page,
            db,
            a,
            b,
            now,
            manual,
            width,
            capture,
            login,
            openAnalytics,
            waitRead,
            openSecond,
            attemptId: fixture.attemptId,
          })
          assert.deepEqual(errors, [])
          if (!manual) await context.close()
          return
        }
        const read = waitRead(page, 7)
        await openAnalytics()
        const week = await checkResponse(await read, 7)
        await accuracy.waitFor()
        const link = main.locator('a[href="/app/quiz-attempts/' + fixture.attemptId + '/result"]')
        await link.waitFor()
        assert.equal(
          await main.getByRole('link', { name: 'Ôn tập thẻ' }).getAttribute('href'),
          '/app/flashcards/review',
        )
        assert.equal(
          await main.getByRole('progressbar', { name: 'Tiến độ lộ trình' }).getAttribute('value'),
          '20',
        )
        assert.equal(
          await main.getByRole('progressbar', { name: 'Tiến độ khóa học' }).getAttribute('value'),
          '50',
        )
        if (manual) return openSecond()
        await capture('analytics-7')
        const month = waitRead(page, 30)
        await button(30).focus()
        await page.keyboard.press('Enter')
        const count = await checkResponse(await month, 30)
        await text('Nền tảng lập trình').waitFor()
        assert.equal(await button(30).getAttribute('aria-pressed'), 'true')
        assert.equal(new URL(page.url()).search, '?days=30')
        await capture('analytics-30')
        const reload = waitRead(page, 30)
        await page.reload()
        await checkResponse(await reload, 30)
        await text('Nền tảng lập trình').waitFor()
        const seven = waitRead(page, 7)
        await button(7).focus()
        await page.keyboard.press('Space')
        await checkResponse(await seven, 7)
        await accuracy.waitFor()
        const back = waitRead(page, 30)
        await page.goBack()
        await checkResponse(await back, 30)
        await text('Nền tảng lập trình').waitFor()
        const forward = waitRead(page, 7)
        await page.goForward()
        await checkResponse(await forward, 7)
        await link.click()
        await text('100%').waitFor()
        await text('Bài kiểm tra gốc đã bị xóa').waitFor()
        const again = waitRead(page, 7)
        await page.goBack()
        await checkResponse(await again, 7)
        await accuracy.waitFor()
        await page.route(
          '**/analytics/overview?days=30',
          (route) =>
            route.fulfill({
              status: 503,
              json: {
                success: false,
                error: { code: 'SERVICE_UNAVAILABLE', message: 'Fixture' },
              },
            }),
          { times: 1 },
        )
        await button(30).click()
        await main.getByRole('alert').waitFor()
        assert.equal(await accuracy.count(), 0)
        await capture('error')
        const recover = waitRead(page, 30)
        await main.getByRole('button', { name: 'Thử lại', exact: true }).click()
        await checkResponse(await recover, 30)
        await text('Nền tảng lập trình').waitFor()
        await capture('recovery')
        await page.locator('summary[aria-label^="Tài khoản"]').click()
        await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click()
        await page.locator('input[type=email]').waitFor()
        const empty = waitRead(page, 7)
        await login(page, b, '/app/analytics')
        await checkResponse(await empty, 7, true)
        await text('Chưa có hoạt động trong khoảng thời gian này').waitFor()
        assert.equal(await text(quizTitle).count(), 0)
        await capture('empty')
        await db.session.updateMany({ where: { userId: b.id }, data: { revokedAt: new Date() } })
        const denied = waitRead(page, 30)
        await button(30).click()
        assert.equal((await denied).status(), 401)
        await main.getByRole('alert').waitFor()
        assert.equal(await text('Chưa có lộ trình').count(), 0)
        assert.deepEqual(errors, [])
        t.diagnostic(
          width +
            ' | A expected = actual paths 2/10 courses 5/10 (2 accessible, 1 unavailable) quiz 80% due 3/5 | DB correct/answered/total/due/cards ' +
            fixture.facts.join('/') +
            ' | 7d/30d ' +
            week +
            '/' +
            count +
            ' HTTP 200 | result 100% | 503 → 200 | logout B empty → revoked 401 | overflow=0',
        )
        await context.close()
      })
  } finally {
    process.off('SIGINT', stop)
    await browser.close()
    const ids = { in: users }
    const usage = await db.aiUsageLog.count({ where: { userId: ids } })
    await db.$transaction([
      db.enrollment.deleteMany({ where: { userId: ids } }),
      db.course.deleteMany({ where: { instructorId: ids } }),
      db.learningPath.deleteMany({ where: { ownerId: ids } }),
      db.quizAttempt.deleteMany({ where: { userId: ids } }),
      db.quiz.deleteMany({ where: { ownerId: ids } }),
      db.flashcardDeck.deleteMany({ where: { ownerId: ids } }),
      ...(recommendations ? [db.document.deleteMany({ where: { ownerId: ids } })] : []),
      db.topic.deleteMany({ where: { ownerId: ids } }),
      db.user.deleteMany({ where: { id: ids } }),
    ])
    assert.equal(await db.user.count({ where: { id: ids } }), 0)
    assert.equal(mock.calls, 0)
    assert.equal(usage, 0)
    t.diagnostic('Cleanup PASS | AI usage=0')
  }
})
