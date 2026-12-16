import type { Database } from '../../database/client.js'
import type { Prisma } from '../../generated/prisma/client.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { AppError } from '../../shared/app-error.js'
import { missing, pageArgs, type Tx } from '../library/library-db.js'
import { quizScope, lockQuiz, quizReceipt } from './quiz-db.js'
import {
  checked,
  grade,
  inconsistent,
  player,
  result,
  selections,
  snapshot,
  summary,
  type HistoryQuery,
  type Snapshot,
  type Submission,
} from './attempt.schemas.js'

const select = {
  id: true,
  quizId: true,
  createdAt: true,
  status: true,
  snapshotJson: true,
  score: true,
  submittedAt: true,
  answers: {
    take: 21,
    select: { snapshotQuestionKey: true, selectedIndex: true, isCorrect: true },
  },
} as const
type Row = Prisma.QuizAttemptGetPayload<{ select: typeof select }>
function receipt(row: Row, data: Snapshot) {
  const { title, difficulty, questions } = data
  const { id, quizId, createdAt, status, score, submittedAt, answers } = row
  const meta = { title, difficulty, id, quizId, createdAt, status }
  if (status === 'IN_PROGRESS') {
    if (score !== null || submittedAt !== null || answers.length) return inconsistent()
    return checked(player, {
      ...meta,
      questionCount: questions.length,
      questions: questions.map(({ questionKey, prompt, options, topic }) => ({
        questionKey,
        prompt,
        options,
        topic,
      })),
    })
  }
  if (!submittedAt || submittedAt < createdAt || answers.length !== questions.length)
    return inconsistent()
  const byKey = new Map(answers.map((a) => [a.snapshotQuestionKey, a]))
  const items = questions.map((q) => {
    const answer = byKey.get(q.questionKey)
    if (!answer || answer.isCorrect !== (q.correctIndex === answer.selectedIndex))
      return inconsistent()
    return { ...q, selectedIndex: answer.selectedIndex, isCorrect: answer.isCorrect }
  })
  const correctCount = items.filter((q) => q.isCorrect).length
  if (score !== (correctCount / items.length) * 100) return inconsistent()
  return checked(result, {
    ...meta,
    score,
    submittedAt,
    correctCount,
    totalQuestions: items.length,
    unansweredCount: items.filter((q) => q.selectedIndex === null).length,
    questions: items,
  })
}
async function capture(tx: Tx, ownerId: string, id: string) {
  const quiz = await tx.quiz.findUnique({
    where: { id, ownerId },
    select: {
      title: true,
      difficulty: true,
      questions: {
        orderBy: { sortOrder: 'asc' },
        take: 21,
        select: {
          id: true,
          sortOrder: true,
          prompt: true,
          optionsJson: true,
          correctIndex: true,
          explanation: true,
          topic: { select: { id: true, label: true, ownerId: true } },
        },
      },
    },
  })
  if (!quiz) throw missing()
  return snapshot({
    version: 1,
    title: quiz.title,
    difficulty: quiz.difficulty,
    questions: quiz.questions.map(({ id, sortOrder, optionsJson, topic, ...fields }, index) => {
      if (topic.ownerId !== ownerId) throw missing()
      if (sortOrder !== index) return inconsistent()
      return {
        ...fields,
        questionKey: id,
        options: optionsJson,
        topic: { id: topic.id, label: topic.label },
      }
    }),
  })
}
// Hold the row across Prisma's separate answer read. A concurrent submit
// cannot expose an IN_PROGRESS row paired with newly committed answers.
async function existing(tx: Tx, userId: string, id: string, sourceId?: string) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM quiz_attempts WHERE user_id=${userId}::uuid AND id=${id}::uuid FOR SHARE`
  if (!rows.length) return null
  const row = await tx.quizAttempt.findUniqueOrThrow({ where: { id, userId }, select })
  if (sourceId && row.quizId && sourceId !== row.quizId) return inconsistent()
  return receipt(row, snapshot(row.snapshotJson))
}
async function lockAttempt(tx: Tx, userId: string, id: string) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM quiz_attempts WHERE user_id=${userId}::uuid AND id=${id}::uuid FOR UPDATE`
  if (!rows.length) throw missing()
  return tx.quizAttempt.findUniqueOrThrow({ where: { id, userId }, select })
}

function historyItem(row: Row) {
  const current = receipt(row, snapshot(row.snapshotJson))
  if (current.status !== 'SUBMITTED') return inconsistent()
  const meta = {
    id: current.id,
    status: current.status,
    quizId: current.quizId,
    title: current.title,
    difficulty: current.difficulty,
    createdAt: current.createdAt,
    submittedAt: current.submittedAt,
    score: current.score,
    correctCount: current.correctCount,
    totalQuestions: current.totalQuestions,
    unansweredCount: current.unansweredCount,
  }
  return checked(summary, meta)
}

export function attemptService(db: Database) {
  const scoped = quizScope(db)
  return {
    history(actor: AuthIdentity, query: HistoryQuery) {
      return scoped(
        actor,
        async (tx, userId) => {
          const { page, limit } = query
          const where = { userId, status: 'SUBMITTED' as const }
          const rows = await tx.quizAttempt.findMany({
            where,
            ...pageArgs(query),
            orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }],
            select,
          })
          const total = await tx.quizAttempt.count({ where })
          return { items: rows.map(historyItem), pagination: { page, limit, total } }
        },
        'RepeatableRead',
      )
    },
    retry(actor: AuthIdentity, sourceId: string, requestKey: string) {
      return scoped(actor, async (tx, userId) => {
        // DELETE locks the Quiz before SET NULL on attempts. Respect that order
        // and re-read the source after waiting, including a concurrent submit.
        const candidate = await tx.quizAttempt.findFirst({
          where: { id: sourceId, userId },
          select: { quizId: true },
        })
        if (!candidate) throw missing()
        const parent = candidate.quizId && (await lockQuiz(tx, userId, candidate.quizId))
        const source = await lockAttempt(tx, userId, sourceId)
        const { quizId } = source
        if (quizId && (!parent || quizId !== candidate.quizId)) return inconsistent()
        const data = snapshot(source.snapshotJson)
        const prior = receipt(source, data)
        if (prior.status !== 'SUBMITTED')
          throw new AppError(409, 'ATTEMPT_NOT_SUBMITTED', 'Submit the attempt first.')
        // receipt pairs each persisted answer with its question in snapshot order.
        const questions = data.questions.filter((_, i) => !prior.questions[i]!.isCorrect)
        if (!questions.length)
          throw new AppError(409, 'NO_WRONG_QUESTIONS', 'All questions were answered correctly.')
        const id = quizReceipt(['quiz-retry/v1', userId, sourceId, requestKey])
        const replay = await existing(tx, userId, id, quizId ?? undefined)
        if (replay) return replay
        const subset = snapshot({ ...data, questions })
        const row = await tx.quizAttempt.create({
          data: { id, userId, quizId, snapshotJson: subset },
          select,
        })
        return receipt(row, subset)
      })
    },
    start(actor: AuthIdentity, quizId: string, requestKey: string) {
      return scoped(actor, async (tx, userId) => {
        const id = quizReceipt(['quiz-attempt/v1', userId, quizId, requestKey])
        const prior = await existing(tx, userId, id, quizId)
        if (prior) return prior
        const locked = await lockQuiz(tx, userId, quizId)
        // A winner may have committed and the source may even have been deleted while waiting.
        const concurrent = await existing(tx, userId, id, quizId)
        if (concurrent) return concurrent
        if (!locked) throw missing()
        const data = await capture(tx, userId, quizId)
        const row = await tx.quizAttempt.create({
          data: { id, userId, quizId, snapshotJson: data },
          select,
        })
        return receipt(row, data)
      })
    },
    get(actor: AuthIdentity, id: string) {
      return scoped(actor, async (tx, userId) => {
        const found = await existing(tx, userId, id)
        if (!found) throw missing()
        return found
      })
    },
    submit(actor: AuthIdentity, id: string, input: Submission) {
      return scoped(actor, async (tx, userId) => {
        const row = await lockAttempt(tx, userId, id)
        const data = snapshot(row.snapshotJson)
        const chosen = selections(data, input)
        const current = receipt(row, data)
        if (current.status === 'SUBMITTED') return current
        const { answers, score } = grade(data, chosen)
        await tx.quizAnswer.createMany({ data: answers.map((a) => ({ ...a, attemptId: id })) })
        const saved = await tx.quizAttempt.update({
          where: { id, userId, status: 'IN_PROGRESS' },
          data: {
            score,
            status: 'SUBMITTED',
            submittedAt: new Date(Math.max(Date.now(), +row.createdAt)),
          },
          select,
        })
        return receipt(saved, data)
      })
    },
  }
}
