// TA01–06. Called only by the isolated T20 harness after the real #32 retry.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { attemptService } from '../../backend/dist/modules/quiz/attempt.service.js'

const day = 86400000
const endpoint = '/api/v1/analytics/topics'
const longLabel = 'Unicode · ' + 'CấuTrúcDữLiệu'.repeat(10)
const expected = [
  // label, all-time correct/answered, 7 days, 30 days
  ['CSS Grid', [0, 2], [0, 2], [0, 2]],
  ['HTTP', [0, 5], [0, 2], [0, 4]],
  ['JavaScript', [4, 5], [4, 5], [4, 5]],
  ['Node.js', [0, 0], [0, 0], [0, 0]],
  ['PostgreSQL Join', [2, 2], [2, 2], [2, 2]],
  ['React Components', [4, 5], [1, 2], [3, 4]],
  ['React Hooks', [3, 5], [0, 2], [2, 4]],
  ['React State', [2, 5], [0, 2], [1, 4]],
  ['SQL Server', [0, 0], [0, 0], [0, 0]],
  [longLabel, [0, 0], [0, 0], [0, 0]],
]
const levels = {
  INSUFFICIENT_DATA: 'Chưa đủ dữ liệu',
  REINFORCE: 'Cần củng cố',
  PRACTICE_MORE: 'Luyện thêm',
  GOOD: 'Kết quả tốt',
}
const createTopic = (db, ownerId, label) =>
  db.topic.create({ data: { ownerId, label, normalizedName: label.toLowerCase() } })
export async function seedTopics(db, a, now) {
  const ownerId = a.id
  const ids = []
  for (const [label] of expected) {
    const t =
      label === 'JavaScript'
        ? await db.topic.findFirstOrThrow({ where: { ownerId, label } })
        : await createTopic(db, ownerId, label)
    ids.push(t.id)
  }
  const service = attemptService(db)
  const session = await db.session.findFirstOrThrow({ where: { userId: ownerId, revokedAt: null } })
  const actor = { id: ownerId, role: a.role, sessionId: session.id }
  const positions = [0, 1, 4, 5, 6, 7]
  const source = await db.quiz.create({
    data: {
      ownerId,
      title: 'Kiến thức phát triển web',
      difficulty: 'BEGINNER',
      questions: {
        create: positions.map((idx, sortOrder) => ({
          topicId: ids[idx],
          sortOrder,
          prompt: 'Chủ đề nào phù hợp với ví dụ ' + (sortOrder + 1) + '?',
          optionsJson: ['Ví dụ A', 'Ví dụ B', 'Ví dụ C', 'Ví dụ D'],
          correctIndex: 0,
          explanation: 'Bài tập minh họa.',
        })),
      },
    },
  })
  const offsets = [0, 7 * day, 7 * day + 1, 30 * day, 30 * day + 1]
  for (const [i, offset] of offsets.entries()) {
    const player = await service.start(actor, source.id, randomUUID())
    const choices = [
      i < 2 ? 1 : null,
      1,
      i < 2 ? 0 : null,
      i >= 1 ? 0 : 1,
      i >= 2 ? 0 : 1,
      i >= 3 ? 0 : 1,
    ]
    await service.submit(actor, player.id, {
      answers: player.questions.map(({ questionKey }, j) => ({
        questionKey,
        selectedIndex: choices[j],
      })),
    })
    await db.quizAttempt.update({
      where: { id: player.id },
      data: { createdAt: new Date(now - offset - 60000), submittedAt: new Date(now - offset) },
    })
  }
  await db.question.updateMany({ where: { quizId: source.id }, data: { topicId: ids[3] } })
  await db.quiz.delete({ where: { id: source.id, ownerId } })
  // Independent oracle over this small, synthetic Test fixture only.
  const attempts = await db.quizAttempt.findMany({
    where: { userId: ownerId, status: 'SUBMITTED' },
    select: {
      submittedAt: true,
      snapshotJson: true,
      answers: { select: { snapshotQuestionKey: true, selectedIndex: true, isCorrect: true } },
    },
  })
  assert.equal(attempts.length, 7)
  for (const [k, days] of [null, 7, 30].entries()) {
    const totals = ids.map(() => [0, 0])
    for (const attempt of attempts) {
      if (attempt.submittedAt > now || (days && attempt.submittedAt < now - days * day)) continue
      for (const q of attempt.snapshotJson.questions) {
        const answer = attempt.answers.find((a) => a.snapshotQuestionKey === q.questionKey)
        if (answer.selectedIndex === null) continue
        const counts = totals[ids.indexOf(q.topic.id)]
        counts[0] += Number(answer.isCorrect)
        counts[1]++
      }
    }
    assert.deepEqual(
      totals,
      expected.map((row) => row[k + 1]),
    )
  }
  return ids
}

function waitForTopics(page, days = null, number = 1) {
  return page.waitForResponse((r) => {
    const url = new URL(r.url())
    return (
      url.pathname === endpoint &&
      url.searchParams.get('days') === (days ? String(days) : null) &&
      url.searchParams.get('page') === String(number) &&
      r.request().method() === 'GET'
    )
  })
}
async function responseData(response) {
  assert.equal(response.status(), 200)
  assert.equal(response.headers()['cache-control'], 'private, no-store')
  const { data } = await response.json()
  assert.ok(
    !/userId|ownerId|prompt|snapshot|options|selectedIndex|correctIndex|explanation|email|token|url/i.test(
      JSON.stringify(data),
    ),
  )
  return data
}
export async function reviewTopics({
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
  attemptId,
}) {
  const ids = await seedTopics(db, a, now)
  const main = page.getByRole('main')
  const section = main.getByRole('region', { name: 'Kết quả theo chủ đề' })
  const filter = (n) =>
    section.getByRole('button', {
      name: (n ? n + ' ngày' : 'Toàn bộ') + ' theo chủ đề',
      exact: true,
    })
  const activity = (n) => main.getByRole('button', { name: n + ' ngày', exact: true })
  const metric = main.getByText('Đúng 15 / 29 câu đã trả lời', { exact: true })
  async function check(promise, days = null, number = 1) {
    const data = await responseData(await promise)
    assert.equal(data.days, days)
    assert.equal(data.asOf, new Date(now).toISOString())
    assert.equal(data.from, days ? new Date(now - days * day).toISOString() : null)
    assert.deepEqual(data.pagination, { page: number, limit: 8, total: 10 })
    const start = (number - 1) * 8
    const slice = expected.slice(start, start + 8)
    assert.equal(data.items.length, slice.length)
    for (const [i, entry] of slice.entries()) {
      const [correctCount, answeredCount] = entry[days === 7 ? 2 : days === 30 ? 3 : 1]
      const accuracy = answeredCount ? (correctCount / answeredCount) * 100 : null
      const classification =
        answeredCount < 5
          ? 'INSUFFICIENT_DATA'
          : accuracy < 60
            ? 'REINFORCE'
            : accuracy < 80
              ? 'PRACTICE_MORE'
              : 'GOOD'
      const item = data.items[i]
      assert.equal(item.topicId, ids[start + i])
      assert.deepEqual(
        [item.label, item.correctCount, item.answeredCount, item.accuracy, item.classification],
        [entry[0], correctCount, answeredCount, accuracy, classification],
      )
      const line = section.locator('tbody tr').nth(i)
      await line.getByText(entry[0], { exact: true }).waitFor()
      await line.getByText(correctCount + ' / ' + answeredCount, { exact: true }).waitFor()
      await line
        .getByText(accuracy === null ? 'Chưa có dữ liệu' : accuracy + '%', { exact: true })
        .waitFor()
      await line.getByText(levels[classification], { exact: true }).waitFor()
    }
    assert.equal(await filter(days).getAttribute('aria-pressed'), 'true')
    assert.equal(await section.getByRole('link').count(), 0)
  }
  const overview = waitRead(page, 7)
  const first = waitForTopics(page)
  await openAnalytics()
  await check(first)
  const summary = await responseData(await overview)
  assert.deepEqual(
    [
      summary.quizzes.correctAnswers,
      summary.quizzes.answeredQuestions,
      summary.quizzes.submittedAttempts,
    ],
    [15, 29, 7],
  )
  await metric.waitFor()
  console.log(
    width +
      ' | expected = DB = API = UI | all 15/29 · React State 2/5 · Hooks 3/5 · Components 4/5 · Join 2/2 · Node 0/0 · CSS 0/2 · HTTP 0/5 · JavaScript 4/5 (50%, 100%)',
  )
  if (manual) {
    const topic = await createTopic(db, b.id, 'React State')
    assert.notEqual(topic.id, ids[7])
    await openSecond()
    return
  }
  await capture('topics-all')
  const page2 = waitForTopics(page, null, 2)
  await section.getByRole('button', { name: 'Trang sau' }).click()
  await check(page2, null, 2)
  await capture('topics-page2')
  for (const days of [7, 30]) {
    const response = waitForTopics(page, days)
    await filter(days).focus()
    await page.keyboard.press(days === 7 ? 'Enter' : 'Space')
    await check(response, days)
    await metric.waitFor()
    assert.equal(await activity(7).getAttribute('aria-pressed'), 'true')
    assert.equal(new URL(page.url()).search, '')
    await capture('topics-' + days)
  }
  const feed = waitRead(page, 30)
  await activity(30).click()
  assert.deepEqual((await responseData(await feed)).quizzes, summary.quizzes)
  await metric.waitFor()
  assert.equal(await filter(30).getAttribute('aria-pressed'), 'true')
  await section.getByRole('rowheader', { name: 'React State', exact: true }).waitFor()
  await page.route(
    '**/analytics/topics?*',
    (route) =>
      route.fulfill({
        status: 503,
        json: { success: false, error: { code: 'SERVICE_UNAVAILABLE', message: 'Fixture' } },
      }),
    { times: 1 },
  )
  const error = waitForTopics(page)
  await filter(null).click()
  assert.equal((await error).status(), 503)
  await section.getByRole('alert').waitFor()
  await metric.waitFor()
  assert.equal(await section.locator('tbody tr').count(), 0)
  await capture('topics-error')
  const retry = waitForTopics(page)
  await section.getByRole('button', { name: 'Thử lại' }).click()
  await check(retry)
  await capture('topics-recovery')
  assert.equal(new URL(page.url()).search, '?days=30')
  assert.equal(
    await page.evaluate(() =>
      /topic-analytics|React State|answeredCount/.test(
        JSON.stringify([localStorage, sessionStorage]),
      ),
    ),
    false,
  )
  await main.locator('a[href="/app/quiz-attempts/' + attemptId + '/result"]').click()
  await main.getByText('Bài kiểm tra gốc đã bị xóa').waitFor()
  await main.getByText('100%', { exact: true }).waitFor()
  await page.locator('summary[aria-label^="Tài khoản"]').click()
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click()
  await page.locator('input[type=email]').waitFor()
  const empty = waitForTopics(page)
  await login(page, b, '/app/analytics')
  assert.deepEqual((await responseData(await empty)).items, [])
  await section.getByText('Chưa có chủ đề', { exact: true }).waitFor()
  await main.getByText('Chưa có lộ trình', { exact: true }).waitFor()
  await capture('topics-empty')
  const own = await createTopic(db, b.id, 'React State')
  assert.notEqual(own.id, ids[7])
  const read = waitForTopics(page, 7)
  await filter(7).click()
  const data = await responseData(await read)
  assert.equal(data.items.length, 1)
  assert.equal(data.items[0].topicId, own.id)
  assert.equal(data.items[0].accuracy, null)
  await section.getByText('0 / 0', { exact: true }).waitFor()
  await capture('topics-zero')
  await db.session.updateMany({ where: { userId: b.id }, data: { revokedAt: new Date() } })
  const denied = waitForTopics(page, 30)
  await filter(30).click()
  assert.equal((await denied).status(), 401)
  await section.getByRole('alert').waitFor()
  assert.equal(await section.locator('tbody tr').count(), 0)
  console.log(
    width +
      ' | 7d 7/17 · 30d 12/25 | 10 topics / 2 pages | GET 200 private no-store | 503 → 200 | A → B empty → same label 0/0 → revoked 401 | overflow=0',
  )
}
