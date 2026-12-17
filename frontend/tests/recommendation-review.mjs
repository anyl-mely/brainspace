// T21. The analytics harness owns only the temporary A/B users and storage.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { attemptService } from '../../backend/dist/modules/quiz/attempt.service.js'
import { seedTopics } from './topic-review.mjs'

const endpoint = '/api/v1/analytics/recommendations'
const empty = 'Chưa có hoạt động cần ưu tiên ôn tập'
async function seed(db, storage, a, b, now, width) {
  const ownerId = a.id
  const ids = await seedTopics(db, a, now)
  const other = await db.topic.create({
    data: { ownerId: b.id, label: 'React State', normalizedName: 'react state' },
  })
  assert.notEqual(ids[7], other.id)
  const objectKey = randomUUID()
  const bytes = Buffer.from('Tài liệu thực hành React State.')
  await storage.put(objectKey, bytes)
  const doc = await db.document.create({
    data: {
      ownerId,
      objectKey,
      originalName: 'react.txt',
      mimeType: 'text/plain',
      sizeBytes: bytes.length,
      status: 'UPLOADED',
      title:
        width === 320 ? 'React · ' + 'QuảnLýTrạngThái'.repeat(9) : 'Quản lý trạng thái trong React',
    },
  })
  const deck = await db.flashcardDeck.create({
    data: { ownerId, documentId: doc.id, title: 'Thẻ ôn tập React' },
  })
  const future = await db.flashcard.findFirstOrThrow({
    where: { deck: { ownerId }, dueAt: { gt: new Date(now) } },
    orderBy: { dueAt: 'desc' },
  })
  await db.flashcard.update({
    where: { id: future.id },
    data: { deckId: deck.id, topicId: ids[7] },
  })
  const quiz = await db.quiz.create({
    data: {
      ownerId,
      title: 'Thực hành React State',
      difficulty: 'BEGINNER',
      documentId: doc.id,
      questions: {
        create: {
          topicId: ids[7],
          prompt: 'Hook nào khai báo state?',
          optionsJson: ['useState', 'useRef', 'useEffect', 'useMemo'],
          correctIndex: 0,
          sortOrder: 0,
          explanation: 'Khai báo biến trạng thái.',
        },
      },
    },
  })
  return { ids, doc, deck, quiz, other }
}
// Give B six tied groups through actual submissions, independently of A.
async function seedRanking(db, b, other) {
  const ownerId = b.id
  const session = await db.session.findFirstOrThrow({
    where: { userId: ownerId, revokedAt: null },
    select: { id: true },
  })
  const actor = { id: ownerId, role: b.role, sessionId: session.id }
  const topics = [other]
  for (const label of ['JSON', 'API', 'Node', 'CSS', 'HTML']) {
    topics.push(
      await db.topic.create({ data: { ownerId, label, normalizedName: label.toLowerCase() } }),
    )
  }
  const source = await db.quiz.create({
    data: {
      ownerId,
      title: 'Ôn kiến thức web',
      difficulty: 'BEGINNER',
      questions: {
        create: topics.map(({ id }, sortOrder) => ({
          topicId: id,
          sortOrder,
          prompt: 'Chọn ví dụ ' + (sortOrder + 1),
          optionsJson: ['Ví dụ A', 'Ví dụ B', 'Ví dụ C', 'Ví dụ D'],
          correctIndex: 0,
          explanation: 'Bài tập thực hành.',
        })),
      },
    },
  })
  const service = attemptService(db)
  const submitted = new Set()
  for (let i = 0; i < 5; i++) {
    const player = await service.start(actor, source.id, randomUUID())
    await service.submit(actor, player.id, {
      answers: player.questions.map(({ questionKey }) => ({ questionKey, selectedIndex: 1 })),
    })
    submitted.add(player.id)
  }
  return submitted
}

async function read(response, due, weak) {
  assert.equal(response.status(), 200)
  assert.equal(response.headers()['cache-control'], 'private, no-store')
  const { data } = await response.json()
  assert.deepEqual(
    [data.dueCards, data.weakTopicCount, data.hasMoreWeakTopics, data.weakTopics.length],
    [due, weak, weak > 5, Math.min(weak, 5)],
  )
  assert.deepEqual(Object.keys(data).sort(), [
    'asOf',
    'dueCards',
    'hasMoreWeakTopics',
    'weakTopicCount',
    'weakTopics',
  ])
  for (const t of data.weakTopics) {
    assert.deepEqual(Object.keys(t).sort(), [
      'accuracy',
      'answeredCount',
      'classification',
      'correctCount',
      'label',
      'targets',
      'topicId',
    ])
    assert.equal(t.classification, 'REINFORCE')
    for (const link of t.targets) {
      const field = {
        QUIZ: 'quizId',
        QUIZ_RESULT: 'attemptId',
        FLASHCARD_DECK: 'deckId',
        DOCUMENT: 'documentId',
      }[link.type]
      assert.ok(field)
      assert.deepEqual(Object.keys(link).sort(), [field, 'title', 'type'])
    }
  }
  return data.weakTopics
}

export async function reviewRecommendations({
  page,
  db,
  a,
  b,
  now,
  storage,
  manual,
  width,
  capture,
  login,
  openAnalytics,
  waitRead,
  openSecond,
  advance,
}) {
  const main = page.getByRole('main')
  const panel = main.getByRole('region', { name: 'Đề xuất ôn tập' })
  const link = (name) => panel.getByRole('link', { name })
  const button = (name) => main.getByRole('button', { name })
  const dialog = page.getByRole('dialog')
  const next = (suffix = endpoint, method = 'GET') =>
    page.waitForResponse((r) => r.request().method() === method && r.url().endsWith(suffix))
  const writes = []
  let reads = 0,
    cancelled = 0
  page.on('requestfailed', (r) => {
    if (r.url().endsWith(endpoint) && r.failure()?.errorText === 'net::ERR_ABORTED') cancelled++
  })
  page.on('request', (r) => {
    const url = new URL(r.url())
    if (url.pathname === endpoint) {
      reads++
      if (url.search || r.method() !== 'GET') writes.push('invalid scope')
    }
    if (
      url.pathname.startsWith('/api/v1/') &&
      !url.pathname.startsWith('/api/v1/auth/') &&
      !['GET', 'OPTIONS'].includes(r.method())
    )
      writes.push(url.pathname.split('/').at(-1))
  })
  const { ids, doc, deck, quiz, other } = await seed(db, storage, a, b, now, width)
  // Use the workspace link on return. Full navigation also rotates the
  // refresh cookie, consuming a shared per-IP budget across the matrix.
  const returnToAnalytics = () =>
    new URL(page.url()).pathname === '/app/analytics' ? page.reload() : openAnalytics()
  async function dashboard(due, weak = 2, go = returnToAnalytics) {
    const [response, overview] = await Promise.all([next(), waitRead(page, 7), go()])
    const rows = await read(response, due, weak)
    assert.equal(overview.status(), 200)
    if (due) await panel.getByText(due + ' thẻ đến hạn', { exact: true }).waitFor()
    else if (weak) await panel.getByRole('article', { name: 'HTTP' }).waitFor()
    else await panel.getByText(empty).waitFor()
    assert.equal(await link('Ôn tập ngay').count(), Number(due > 0))
    return rows
  }
  const rows = await dashboard(3, 2, openAnalytics)
  assert.deepEqual(
    rows.map((t) => [t.topicId, t.correctCount, t.answeredCount, t.accuracy]),
    [
      [ids[1], 0, 5, 0],
      [ids[7], 2, 5, 40],
    ],
  )
  const attempt = await db.quizAttempt.findFirstOrThrow({
    where: { userId: a.id, submittedAt: new Date(now), quizId: null },
  })
  assert.deepEqual(
    rows.map((t) => t.targets.map((x) => x.attemptId ?? x.deckId ?? x.documentId)),
    [[attempt.id], [attempt.id, deck.id, doc.id]],
  )
  assert.equal(await panel.getByRole('link').first().getAttribute('href'), '/app/flashcards/review')
  await main
    .getByRole('region', { name: 'Kết quả theo chủ đề' })
    .getByText('React State', { exact: true })
    .waitFor()
  assert.deepEqual(writes, [])
  console.log(
    width +
      ' | RR01 expected=actual A due 3/5 · HTTP 0/5 · React State 2/5 · 2 results, 1 deck, 1 document',
  )
  if (manual) return openSecond()
  await capture('rr-all')
  // StrictMode can cancel the first mount. Compare dispatch counts across the two filters.
  const initial = reads
  console.log('Initial requests', initial, 'aborted', cancelled)
  for (const n of [7, 30, null]) {
    const switched = page.waitForResponse(
      (r) =>
        r.url().includes('/analytics/topics?') &&
        new URL(r.url()).searchParams.get('days') === (n ? String(n) : null),
    )
    await button((n ? n + ' ngày' : 'Toàn bộ') + ' theo chủ đề').click()
    assert.equal((await switched).status(), 200)
  }
  const month = waitRead(page, 30)
  await main.getByRole('button', { name: '30 ngày', exact: true }).click()
  assert.equal((await month).status(), 200)
  assert.equal(reads, initial)
  const dueLink = link('Ôn tập ngay')
  await dueLink.focus()
  await page.keyboard.press('Enter')
  await button(/Mặt trước/).waitFor()
  assert.deepEqual(writes, [])
  async function rate(done) {
    await button(/Mặt trước/).click()
    const posted = next('/reviews', 'POST')
    await button(/Good/).click()
    assert.ok((await posted).ok())
    await main.getByText(done, { exact: true }).waitFor()
  }
  await rate('Hoàn thành 1/3 thẻ')
  await dashboard(2)
  await dueLink.click()
  await rate('Hoàn thành 1/2 thẻ')
  await rate('Hoàn thành phiên ôn')
  await dashboard(0)
  console.log('RR02 due 3→2→0')
  await capture('rr-weak')
  const result = next('/quiz-attempts/' + attempt.id)
  await panel
    .getByRole('article', { name: 'HTTP' })
    .getByRole('link', { name: /Xem kết quả và luyện lại/ })
    .click()
  assert.equal((await result).status(), 200)
  await main.getByText('Bài kiểm tra gốc đã bị xóa').waitFor()
  await button(/Luyện lại .*câu chưa đúng/).click()
  const confirm = dialog.getByRole('button', { name: 'Xác nhận luyện lại' })
  await confirm.waitFor()
  assert.deepEqual(writes, ['reviews', 'reviews', 'reviews'])
  const retry = next('/retry', 'POST')
  await confirm.click()
  assert.equal((await retry).status(), 201)
  await button('Câu sau').click()
  await main.getByRole('radio').first().click()
  await button('Nộp bài').click()
  const submitted = next('/submit', 'POST')
  await dialog.getByRole('button', { name: 'Xác nhận nộp' }).click()
  assert.ok((await submitted).ok())
  await main.getByText('Đã nộp bài', { exact: true }).waitFor()
  advance()
  const revised = await dashboard(0)
  assert.deepEqual(
    revised.map((t) => [t.correctCount, t.answeredCount]),
    [
      [1, 6],
      [2, 5],
    ],
  )
  console.log('RR03 retry and submit confirmed')
  const opened = next('/flashcard-decks/' + deck.id + '?page=1')
  await link(/Mở bộ thẻ/).click()
  assert.equal((await opened).status(), 200)
  await main.getByText(deck.title, { exact: true }).first().waitFor()
  await dashboard(0)
  const document = next('/documents/' + doc.id)
  await link(/Mở tài liệu/).click()
  assert.equal((await document).status(), 200)
  await main.getByText(doc.title, { exact: true }).first().waitFor()
  await dashboard(0)
  // Corruption fixture only. Suppress unsafe retry parents to exercise the
  // fallback without altering any snapshot, answer or existing Test account.
  const foreign = await db.quiz.create({
    data: { ownerId: b.id, title: 'Ví dụ riêng B', difficulty: 'BEGINNER' },
  })
  const changed = await db.quizAttempt.updateMany({
    where: {
      userId: a.id,
      quizId: null,
      snapshotJson: { path: ['title'], equals: 'Kiến thức phát triển web' },
    },
    data: { quizId: foreign.id },
  })
  assert.ok(changed.count >= 5)
  const fallback = await dashboard(0)
  assert.equal(fallback[0].targets.length, 0)
  assert.equal(fallback[1].targets[0].quizId, quiz.id)
  console.log('RR03 deck and document verified')
  await capture('rr-fallback')
  const quizDetail = next('/quizzes/' + quiz.id)
  await link(/Mở bài kiểm tra/).click()
  assert.equal((await quizDetail).status(), 200)
  await button('Bắt đầu làm bài').waitFor()
  assert.deepEqual(writes, ['reviews', 'reviews', 'reviews', 'retry', 'submit'])
  await db.quizAttempt.updateMany({
    where: { userId: a.id, quizId: foreign.id },
    data: { quizId: null },
  })
  await db.quiz.delete({ where: { id: foreign.id, ownerId: b.id } })
  await dashboard(0)
  await db.document.delete({ where: { id: doc.id, ownerId: a.id } })
  await storage.remove(doc.objectKey)
  const deleted = next('/documents/' + doc.id)
  await link(/Mở tài liệu/).click()
  assert.equal((await deleted).status(), 404)
  await main.getByText(/Không tìm thấy tài liệu/).waitFor()
  await capture('rr-deleted')
  const fresh = await dashboard(0)
  assert.equal(
    fresh[1].targets.some((x) => x.type === 'DOCUMENT'),
    false,
  )
  assert.equal(await link(/Mở tài liệu/).count(), 0)
  await page.route('**/analytics/recommendations', (route) =>
    route.fulfill({
      status: 503,
      json: { success: false, error: { code: 'SERVICE_UNAVAILABLE', message: 'Fixture' } },
    }),
  )
  const outage = next()
  await page.reload()
  assert.equal((await outage).status(), 503)
  await panel.getByRole('alert').waitFor()
  await main
    .getByRole('region', { name: 'Kết quả theo chủ đề' })
    .getByText('React State', { exact: true })
    .waitFor()
  await capture('rr-error')
  await page.unroute('**/analytics/recommendations')
  const recover = next()
  await panel.getByRole('button', { name: 'Thử lại' }).click()
  await read(await recover, 0, 2)
  await link(/Mở bộ thẻ/).waitFor()
  await capture('rr-recovery')
  await page.locator('summary[aria-label^="Tài khoản"]').click()
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click()
  await page.locator('input[type=email]').waitFor()
  await dashboard(0, 0, () => login(page, b, '/app/analytics'))
  await main.getByText('0 / 0', { exact: true }).waitFor()
  await capture('rr-empty')
  await db.flashcardDeck.create({
    data: {
      ownerId: b.id,
      title: 'Thẻ riêng',
      cards: {
        create: { topicId: other.id, front: 'Khái niệm', back: 'Minh họa', dueAt: new Date(now) },
      },
    },
  })
  await dashboard(1, 0)
  assert.equal(await panel.getByRole('link').count(), 1)
  await capture('rr-due')
  const ownAttempts = await seedRanking(db, b, other)
  advance()
  const top = await dashboard(1, 6)
  assert.deepEqual(
    top.map((t) => t.label),
    ['API', 'CSS', 'HTML', 'JSON', 'Node'],
  )
  for (const t of top) {
    assert.deepEqual([t.correctCount, t.answeredCount, t.targets.length], [0, 5, 1])
    assert.ok(ownAttempts.has(t.targets[0].attemptId))
  }
  await panel.getByText(/trong tổng số 6 chủ đề/).waitFor()
  assert.equal(await panel.getByRole('article').count(), 5)
  await capture('rr-top')
  await db.session.updateMany({ where: { userId: b.id }, data: { revokedAt: new Date() } })
  const denied = waitRead(page, 30)
  await main.getByRole('button', { name: '30 ngày', exact: true }).click()
  assert.equal((await denied).status(), 401)
  await main.getByRole('alert').waitFor()
  assert.equal(await panel.count(), 0)
  assert.deepEqual(writes, ['reviews', 'reviews', 'reviews', 'retry', 'submit'])
  console.log(
    width +
      ' | RR02–06 due 3→2→0 · confirmed retry + submit HTTP 1/6 · deck/doc/quiz GET 200 · deleted 404 · 503→200 · B empty→due 1→top 5/6→revoked 401 · overflow=0',
  )
}
