import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { beforeAll, expect, it, vi } from 'vitest'
import type { Database } from '../src/database/client.js'
import { Prisma } from '../src/generated/prisma/client.js'
import { recommendationsSchema } from '../src/modules/analytics/recommendations.schemas.js'
import { recommendationSql } from '../src/modules/analytics/recommendations.service.js'
import { flashcardService } from '../src/modules/flashcard/flashcard.service.js'
import type { AnalyticsFixture } from './analytics.integration.test.js'

const url = '/api/v1/analytics/recommendations'
export function recommendationTests(setup: () => AnalyticsFixture) {
  let db: Database, owner: AnalyticsFixture['owner'], other: string
  const { app, at, time, quiz, topics } = setup()
  // References to DB clients and identities are initialized by the parent suite.
  beforeAll(() => {
    ;({ db, owner } = setup())
    other = setup().other()
  })
  const get = (query = '', key = 'owner', server = app()) =>
    request(server)
      .get(url + query)
      .set('Authorization', 'Bearer ' + key)
  const read = async (key = 'owner') => {
    const res = await get('', key).expect(200).expect('Cache-Control', 'private, no-store')
    expect(res.text).not.toMatch(
      /ownerId|userId|session|snapshot|prompt|options|correctIndex|selectedIndex|explanation|isCorrect|secret|objectKey|extractedText|url|token|front|back/i,
    )
    return recommendationsSchema.parse(res.body.data)
  }
  async function topic(label: string, ownerId = owner.id) {
    return (
      await db.topic.create({ data: { ownerId, label, normalizedName: label.toLowerCase() } })
    ).id
  }
  async function run(id: string, correct = 0, n = 5) {
    return quiz(
      Array.from({ length: n }, (_, i) => (i + (i < correct ? 0 : 1)) % 4),
      Array<string>(n).fill(id),
    )
  }
  const doc = (
    title: string,
    ownerId = owner.id,
    status: 'READY' | 'UPLOADED' | 'DELETING' = 'READY',
  ) =>
    db.document.create({
      data: {
        ownerId,
        status,
        title,
        objectKey: randomUUID(),
        extractedText: 'Secret',
        originalName: 'input.txt',
        sizeBytes: 4,
        mimeType: 'text/plain',
      },
    })
  const deck = (
    topicId: string,
    title: string,
    due: number,
    extra = 0,
    documentId: string | null = null,
    ownerId = owner.id,
  ) =>
    db.flashcardDeck.create({
      data: {
        ownerId,
        title,
        documentId,
        cards: {
          create: Array.from({ length: due + extra }, (_, i) => ({
            topicId,
            front: 'Secret',
            back: 'Secret',
            dueAt: i < due ? at(i) : at(-1),
          })),
        },
      },
    })
  const current = (topicId: string, n = 1, ownerId = owner.id) =>
    db.quiz.create({
      data: {
        ownerId,
        title: 'Quiz ' + n,
        difficulty: 'BEGINNER',
        questions: {
          create: Array.from({ length: n }, (_, i) => ({
            topicId,
            sortOrder: i,
            prompt: 'Question ' + i,
            optionsJson: ['a', 'b', 'c', 'd'],
            correctIndex: 0,
            explanation: 'Secret',
          })),
        },
      },
    })
  const counts = async () =>
    Promise.all([
      db.quizAttempt.count({ where: { userId: owner.id } }),
      db.flashcardReview.count({ where: { flashcard: { deck: { ownerId: owner.id } } } }),
      db.aiUsageLog.count({ where: { userId: owner.id } }),
      db.topic.count({ where: { ownerId: owner.id } }),
      db.document.count({ where: { ownerId: owner.id } }),
    ])
  it('BE-01 keeps empty, insufficient, blank, 60% and 80% out and performs no writes', async () => {
    const empty = {
      asOf: at().toISOString(),
      dueCards: 0,
      weakTopics: [],
      weakTopicCount: 0,
      hasMoreWeakTopics: false,
    }
    expect(await read()).toEqual(empty)
    await topic('Zero')
    await quiz([null, null])
    for (const [c, n] of [
      [0, 2],
      [0, 4],
      [3, 5],
      [4, 5],
    ] as const)
      await run(await topic('Sample ' + c + n), c, n)
    expect(await read()).toEqual(empty)
    expect(await counts()).toEqual([5, 0, 0, 6, 0])
  })
  it('BE-02 counts all due cards by both owners, then recomputes after an idempotent rating', async () => {
    const a = await topic('A')
    await deck(a, 'D1', 22, 1)
    const d = await deck(a, 'D2', 1, 2)
    await deck(a, 'Hidden', 2, 0, null, other)
    await deck(await topic('A', other), 'Foreign topic', 2)
    expect((await read()).dueCards).toBe(23)
    const service = flashcardService(db, 'test', undefined, undefined, () => time)
    const due = await service.due(owner, { page: 1, limit: 20 })
    expect(due.pagination.total).toBe(23)
    const row = await db.flashcard.findFirstOrThrow({ where: { deckId: d.id, dueAt: at() } })
    const input = {
      rating: 'GOOD' as const,
      expectedUpdatedAt: row.updatedAt,
      requestKey: randomUUID(),
    }
    expect((await service.review(owner, row.id, input)).created).toBe(true)
    expect((await service.review(owner, row.id, input)).created).toBe(false)
    expect((await read()).dueCards).toBe(22)
    await db.flashcardDeck.deleteMany({ where: { ownerId: owner.id, title: 'D1' } })
    expect((await read()).dueCards).toBe(0)
  })
  it('BE-03/04 ranks all topics beyond page one using exact ratios, samples and canonical name', async () => {
    await db.topic.createMany({
      data: Array.from({ length: 25 }, (_, i) => ({
        ownerId: owner.id,
        label: 'A' + i,
        normalizedName: 'a' + i,
      })),
    })
    for (const [label, c, n] of [
      ['Zulu', 0, 5],
      ['Echo', 2, 5],
      ['Bravo', 1, 5],
      ['Delta', 2, 10],
      ['Charlie', 1, 5],
      ['Hotel', 0, 5],
      ['Mike', 3, 5],
    ] as const)
      await run(await topic(label), c, n)
    const almost = await topic('Near')
    for (const c of [12, 12, 12, 12, 11]) await run(almost, c, 20)
    await deck(almost, 'Near cards', 1)
    const result = await read()
    expect(result).toMatchObject({ weakTopicCount: 7, hasMoreWeakTopics: true, dueCards: 1 })
    expect(result.weakTopics.map((t) => [t.label, t.correctCount, t.answeredCount])).toEqual([
      ['Hotel', 0, 5],
      ['Zulu', 0, 5],
      ['Delta', 2, 10],
      ['Bravo', 1, 5],
      ['Charlie', 1, 5],
    ])
    const all = (await topics('?limit=100')).items
    expect(all.filter((t) => t.classification === 'REINFORCE')).toHaveLength(result.weakTopicCount)
    expect(all.find((t) => t.topicId === almost)).toMatchObject({
      classification: 'REINFORCE',
      accuracy: 59,
    })
    expect(await read()).toEqual(result)
    const corrupt = await db.quizAttempt.findFirstOrThrow({
      where: { userId: owner.id, quiz: { questions: { some: { topicId: almost } } } },
    })
    await db.quizAttempt.update({ where: { id: corrupt.id }, data: { score: null } })
    await get().expect(409)
  })
  it('BE-05 picks latest selected mistake, skips blanks, unrelated wrong, future, unsafe source and in-progress', async () => {
    const t = await topic('A'),
      u = await topic('B')
    const first = await run(t)
    await db.quizAttempt.update({ where: { id: first.id }, data: { submittedAt: at(500) } })
    const chosen = await quiz([1, null, 2, 1], [t, t, t, u])
    await chosen.service.start(owner, chosen.source.id, randomUUID())
    const unrelated = await quiz([null, 0], [t, u])
    await db.quizAttempt.update({ where: { id: unrelated.id }, data: { submittedAt: at() } })
    const future = await run(t)
    await db.quizAttempt.update({ where: { id: future.id }, data: { submittedAt: at(-1) } })
    await db.quiz.update({
      where: { id: chosen.source.id },
      data: { title: 'Changed', questions: { updateMany: { where: {}, data: { topicId: u } } } },
    })
    const target = { type: 'QUIZ_RESULT', attemptId: chosen.id, title: chosen.source.title }
    expect((await read()).weakTopics[0]).toMatchObject({
      answeredCount: 7,
      correctCount: 1,
      targets: [target],
    })
    await db.quiz.delete({ where: { id: chosen.source.id } })
    expect((await read()).weakTopics[0]?.targets).toEqual([target])
    const key = randomUUID()
    const retry = await chosen.service.retry(owner, chosen.id, key)
    expect(retry).toMatchObject({ quizId: null, status: 'IN_PROGRESS', questionCount: 3 })
    expect((await chosen.service.retry(owner, chosen.id, key)).id).toBe(retry.id)
    const alien = await current(await topic('A', other), 1, other)
    await db.quizAttempt.update({ where: { id: chosen.id }, data: { quizId: alien.id } })
    expect((await read()).weakTopics[0]?.targets[0]).toMatchObject({ attemptId: first.id })
  })
  it('BE-06 chooses usable fallback after filtering invalid and foreign resources, then omits absent links', async () => {
    const id = await topic('HTTP'),
      foreign = await topic('HTTP', other)
    const history = await run(id)
    const alien = await current(foreign, 2, other)
    await db.quizAttempt.update({ where: { id: history.id }, data: { quizId: alien.id } })
    await db.quiz.delete({ where: { id: history.source.id } })
    const good = await current(id, 2)
    const mixed = await current(id, 5)
    await db.question.updateMany({
      where: { quizId: mixed.id, sortOrder: 4 },
      data: { topicId: foreign },
    })
    const bad = await current(id, 4)
    await db.question.updateMany({
      where: { quizId: bad.id, sortOrder: 1 },
      data: { optionsJson: ['A', 'a', 'b', 'c'] },
    })
    const gap = await current(id, 3)
    await db.question.updateMany({
      where: { quizId: gap.id, sortOrder: 2 },
      data: { sortOrder: 4 },
    })
    await current(id, 0)
    await current(id, 6, other)
    await deck(id, 'Empty', 0)
    const d = await deck(id, 'Future', 0, 6)
    const due = await deck(id, 'Due', 1)
    await deck(id, 'Other owner', 9, 0, null, other)
    await deck(foreign, 'Wrong topic', 8)
    expect((await read()).weakTopics[0]?.targets).toEqual([
      { type: 'QUIZ', quizId: good.id, title: good.title },
      { type: 'FLASHCARD_DECK', deckId: due.id, title: 'Due' },
    ])
    await db.quiz.delete({ where: { id: good.id } })
    await db.flashcard.deleteMany({ where: { deckId: due.id } })
    expect((await read()).weakTopics[0]?.targets).toEqual([
      { type: 'FLASHCARD_DECK', deckId: d.id, title: 'Future' },
    ])
    await db.flashcardDeck.delete({ where: { id: d.id } })
    expect((await read()).weakTopics[0]?.targets).toEqual([])
  })
  it('BE-07 selects a real non-deleting document via live FK, deduplicates and ignores title coincidences', async () => {
    const id = await topic('HTTP')
    const history = await run(id)
    const linked = await doc('Linked'),
      alt = await doc('Uploaded', owner.id, 'UPLOADED')
    const hidden = await doc('Private', other),
      deleting = await doc('Deleting', owner.id, 'DELETING')
    await doc('HTTP')
    await db.quiz.update({ where: { id: history.source.id }, data: { documentId: linked.id } })
    const lookup = async () =>
      (await read()).weakTopics[0]!.targets.filter((t) => t.type === 'DOCUMENT')
    expect(await lookup()).toEqual([
      { type: 'DOCUMENT', documentId: linked.id, title: linked.title },
    ])
    const d = await deck(id, 'Live', 1, 2, linked.id)
    await deck(id, 'More', 0, 2, alt.id)
    await deck(id, 'Deleted', 1, 0, deleting.id)
    await deck(id, 'Wrong', 1, 0, hidden.id)
    await deck(id, 'Wrong owner', 1, 0, (await doc('Hidden')).id, other)
    expect(await lookup()).toEqual([
      { type: 'DOCUMENT', documentId: linked.id, title: linked.title },
    ])
    await db.quiz.delete({ where: { id: history.source.id } })
    expect(await lookup()).toEqual([
      { type: 'DOCUMENT', documentId: linked.id, title: linked.title },
    ])
    await db.flashcardDeck.delete({ where: { id: d.id } })
    expect(await lookup()).toEqual([{ type: 'DOCUMENT', documentId: alt.id, title: alt.title }])
    await db.document.delete({ where: { id: alt.id } })
    expect(await lookup()).toEqual([])
    expect((await read()).weakTopics[0]?.answeredCount).toBe(5)
  })
  it('BE-08 enforces auth, current role, identity, no-store and the empty query contract', async () => {
    const t = await topic('Same'),
      u = await topic('Same', other)
    await run(t)
    const d = await deck(u, 'Private', 1, 0, null, other)
    const response = await get().set('X-Owner-Id', other).expect(200)
    for (const s of [u, d.id, d.title, other]) expect(response.text).not.toContain(s)
    expect(response.body.data.dueCards).toBe(0)
    expect(await read('foreign')).toMatchObject({ dueCards: 1, weakTopics: [] })
    for (const q of [
      '?days=7',
      '?page=1',
      '?limit=1',
      '?topicId=' + t,
      '?ownerId=' + other,
      '?userId=x',
      '?x=1&x=1',
      '?x[]=1',
      '?' + 'x'.repeat(4096),
    ])
      await get(q).expect(400).expect('Cache-Control', 'private, no-store')
    await get().send({ days: 7 }).expect(400)
    await request(app()).post(url).set('Authorization', 'Bearer owner').expect(405)
    await request(app()).head(url).set('Authorization', 'Bearer owner').expect(405)
    await request(app()).get(url).expect(401).expect('Cache-Control', 'private, no-store')
    await get('', 'admin').expect(403).expect('Cache-Control', 'private, no-store')
    const where = { id: owner.id }
    await db.user.update({ where, data: { role: 'ADMIN' } })
    await get().expect(403)
    await db.user.update({ where, data: { role: 'STUDENT', status: 'LOCKED' } })
    await get().expect(401)
    await db.user.update({ where, data: { status: 'ACTIVE', emailVerifiedAt: null } })
    await get().expect(401)
    await db.user.update({ where, data: { emailVerifiedAt: at() } })
    await db.session.update({ where: { id: owner.sessionId }, data: { expiresAt: new Date(0) } })
    await get().expect(401)
    await db.session.update({
      where: { id: owner.sessionId },
      data: { expiresAt: at(), revokedAt: new Date() },
    })
    await get().expect(401)
  })
  it('BE-10 snapshots both reads across a committed deletion and drops inaccessible targets on return', async () => {
    const t = await topic('HTTP')
    await run(t)
    const d = await deck(t, 'Old', 1)
    const prior = await counts(),
      clock = vi.fn(() => time)
    const client = db.$extends({
      query: {
        async $queryRaw({ args, query }) {
          const result = await query(args)
          if (Array.isArray(result) && result[0] && 'due' in result[0])
            await setup().peer.flashcardDeck.delete({ where: { id: d.id } })
          return result
        },
      },
    }) as unknown as Database
    const res = await get('', 'owner', app(client, clock)).expect(200)
    expect(clock).toHaveBeenCalledOnce()
    expect(res.body.data.dueCards).toBe(1)
    expect(res.body.data.weakTopics[0].targets[1].deckId).toBe(d.id)
    await expect(
      flashcardService(db, 'test').detail(owner, d.id, { page: 1, limit: 20 }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    const after = await read()
    expect(after.dueCards).toBe(0)
    expect(after.weakTopics[0]?.targets).toHaveLength(1)
    expect(await counts()).toEqual(prior)
  })
  it('BE-11 measures bounded results on over 120 submissions and 100 topics with ragged joins', async () => {
    const t = await topic('HTTP')
    const { id } = await run(t)
    const row = await db.quizAttempt.findUniqueOrThrow({
      where: { id },
      include: { answers: true },
    })
    const ids = Array.from({ length: 120 }, () => randomUUID())
    await db.topic.createMany({
      data: ids.map((id) => ({ ownerId: owner.id, label: 'Topic', normalizedName: id })),
    })
    await db.quizAttempt.createMany({
      data: ids.map((id) => ({
        id,
        userId: owner.id,
        status: 'SUBMITTED' as const,
        submittedAt: at(),
        score: 0,
        snapshotJson: row.snapshotJson!,
      })),
    })
    await db.quizAnswer.createMany({
      data: ids.flatMap((attemptId) =>
        row.answers.map(({ snapshotQuestionKey, selectedIndex, isCorrect }) => ({
          attemptId,
          snapshotQuestionKey,
          selectedIndex,
          isCorrect,
        })),
      ),
    })
    const linked = await doc('Guide')
    for (let n = 1; n <= 6; n++) await deck(t, 'D' + n, n, n % 2, n % 3 ? linked.id : null)
    for (let n = 0; n < 6; n++) await run(await topic('Extra ' + n), 1)
    const data = await read()
    expect(data.weakTopicCount).toBe(7)
    expect(data.weakTopics[0]).toMatchObject({ correctCount: 0, answeredCount: 605 })
    expect(data.weakTopics[0]?.targets).toHaveLength(3)
    const [p] = await db.$queryRaw<
      { 'QUERY PLAN': { Plan: { 'Actual Rows': number }; 'Execution Time': number }[] }[]
    >(Prisma.sql`EXPLAIN (ANALYZE,FORMAT JSON) ${recommendationSql(owner.id, at())}`)
    const info = p!['QUERY PLAN'][0]!
    expect(info.Plan['Actual Rows']).toBe(5)
    console.info(
      'T21 PLAN 127 topics, 127 attempts, 635 questions, 6 decks, 1 doc, rows',
      info.Plan['Actual Rows'],
      'ms',
      info['Execution Time'],
    )
  })
}
