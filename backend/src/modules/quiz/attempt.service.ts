import type { Database } from '../../database/client.js'
import type { Prisma } from '../../generated/prisma/client.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { missing, type Tx } from '../library/library-db.js'
import { quizScope, lockQuiz, quizReceipt } from './quiz-db.js'
import {
  checked,
  grade,
  inconsistent,
  player,
  result,
  selections,
  snapshot,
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
export function attemptService(db: Database) {
  const scoped = quizScope(db)
  return {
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
        const rows = await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM quiz_attempts WHERE user_id=${userId}::uuid AND id=${id}::uuid FOR UPDATE`
        if (!rows.length) throw missing()
        const row = await tx.quizAttempt.findUniqueOrThrow({ where: { id, userId }, select })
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
