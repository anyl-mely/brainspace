import { createHash } from 'node:crypto'
import type { Database } from '../../database/client.js'
import type { Prisma } from '../../generated/prisma/client.js'
import { AppError } from '../../shared/app-error.js'
import type { AiService } from '../ai/index.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { requireRole } from '../auth/require-role.js'
import { resolveTopic } from '../learning-path/learning-path.service.js'
import { confirmSource, enabled } from '../library/draft-source.js'
import {
  lockIndexSession,
  lockSource,
  missing,
  newest,
  pageArgs,
  roles,
  searchTitle,
  write,
  type Tx,
} from '../library/library-db.js'
import { draft } from './draft.js'
import type { CreateQuiz, EditQuiz, ListQuizzes, GenerateDraft } from './quiz.schemas.js'

const select = {
  id: true,
  title: true,
  difficulty: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { questions: true } },
  document: { select: { id: true, title: true, ownerId: true, status: true } },
} as const
function summary(
  { document, _count, ...item }: Prisma.QuizGetPayload<{ select: typeof select }>,
  ownerId: string,
) {
  return {
    ...item,
    questionCount: _count.questions,
    document:
      document?.ownerId === ownerId && document.status !== 'DELETING'
        ? { id: document.id, title: document.title }
        : null,
  }
}
export function receiptId(owner: string, key: string) {
  const bytes = createHash('sha256')
    .update(JSON.stringify(['quiz-create/v1', owner, key]))
    .digest()
    .subarray(0, 16)
  bytes[6] = (bytes[6]! & 15) | 128
  bytes[8] = (bytes[8]! & 63) | 128
  const s = bytes.toString('hex')
  return [s.slice(0, 8), s.slice(8, 12), s.slice(12, 16), s.slice(16, 20), s.slice(20)].join('-')
}
// The same parent lock must precede any future snapshot operation.
async function lockQuiz(tx: Tx, ownerId: string, id: string) {
  const [row] = await tx.$queryRaw<
    { updatedAt: Date }[]
  >`SELECT updated_at AS "updatedAt" FROM quizzes WHERE owner_id=${ownerId}::uuid AND id=${id}::uuid FOR UPDATE`
  if (!row) throw missing()
  return row.updatedAt
}
async function saveQuestions(tx: Tx, ownerId: string, quizId: string, rows: EditQuiz['questions']) {
  for (const [sortOrder, q] of rows.entries()) {
    const topicId = await resolveTopic(tx, ownerId, q)
    if (!topicId) throw missing()
    const data = {
      topicId,
      prompt: q.prompt,
      optionsJson: q.options,
      correctIndex: q.correctIndex,
      explanation: q.explanation,
      sortOrder,
    }
    if (q.id) {
      await tx.question.update({ where: { id: q.id, quizId }, data, select: { id: true } })
    } else await tx.question.create({ data: { ...data, quizId }, select: { id: true } })
  }
}
export function quizService(db: Database, secret: string, ai?: AiService, from?: Date) {
  function scoped<T>(
    actor: AuthIdentity,
    run: (tx: Tx, ownerId: string) => Promise<T>,
    isolation?: 'RepeatableRead',
  ) {
    return write(
      db,
      actor,
      async (tx) => {
        await lockIndexSession(tx, actor)
        const result = await run(tx, actor.id)
        await requireRole(tx, actor, roles)
        return result
      },
      isolation,
    )
  }
  return {
    list(actor: AuthIdentity, query: ListQuizzes) {
      return scoped(
        actor,
        async (tx, ownerId) => {
          const { page, limit, search, difficulty } = query
          const where = { ownerId, title: searchTitle(search), ...(difficulty && { difficulty }) }
          const items = await tx.quiz.findMany({
            where,
            ...pageArgs(query),
            orderBy: [...newest],
            select,
          })
          const total = await tx.quiz.count({ where })
          return {
            items: items.map((q) => summary(q, ownerId)),
            pagination: { page, limit, total },
            generationEnabled: enabled(ai),
            ...(from && enabled(ai) && { generationFrom: from }),
          }
        },
        'RepeatableRead',
      )
    },
    detail(actor: AuthIdentity, id: string) {
      return scoped(
        actor,
        async (tx, ownerId) => {
          const row = await tx.quiz.findFirst({
            where: { id, ownerId },
            select: {
              ...select,
              questions: {
                where: { topic: { ownerId } },
                orderBy: { sortOrder: 'asc' },
                take: 20,
                select: {
                  id: true,
                  prompt: true,
                  optionsJson: true,
                  correctIndex: true,
                  explanation: true,
                  topic: { select: { id: true, label: true } },
                },
              },
            },
          })
          if (!row || row.questions.length !== row._count.questions) throw missing()
          const { questions, ...quiz } = row
          return {
            ...summary(quiz, ownerId),
            questions: questions.map(({ optionsJson, ...q }) => ({ ...q, options: optionsJson })),
          }
        },
        'RepeatableRead',
      )
    },
    generate: (actor: AuthIdentity, input: GenerateDraft, signal: AbortSignal) =>
      draft(db, actor, input, signal, secret, ai, from),
    create(actor: AuthIdentity, input: CreateQuiz) {
      return scoped(actor, async (tx, ownerId) => {
        const id = receiptId(ownerId, input.requestKey)
        const existing = await tx.quiz.findFirst({ where: { id, ownerId }, select })
        if (existing) return summary(existing, ownerId)
        if (input.mode === 'ai')
          await confirmSource('quiz-source/v1', tx, actor, input, secret, from)
        else if (input.documentId) await lockSource(tx, ownerId, input.documentId)
        const { title, difficulty, documentId } = input
        await tx.quiz.create({
          data: { id, ownerId, title, difficulty, documentId: documentId ?? null },
          select: { id: true },
        })
        await saveQuestions(tx, ownerId, id, input.questions)
        return summary(await tx.quiz.findUniqueOrThrow({ where: { id, ownerId }, select }), ownerId)
      })
    },
    edit(actor: AuthIdentity, id: string, input: EditQuiz) {
      return scoped(actor, async (tx, ownerId) => {
        const current = await lockQuiz(tx, ownerId, id)
        if (+current !== +input.expectedUpdatedAt)
          throw new AppError(409, 'CONFLICT', 'Resource changed. Reload it.')
        const { title, difficulty, questions } = input
        const ids = questions.flatMap((q) => (q.id ? [q.id] : []))
        if ((await tx.question.count({ where: { quizId: id, id: { in: ids } } })) !== ids.length)
          throw missing()
        await tx.question.deleteMany({ where: { quizId: id, id: { notIn: ids } } })
        // Park retained rows outside [0,19] until every final position is free.
        await tx.question.updateMany({
          where: { quizId: id },
          data: { sortOrder: { increment: 20 } },
        })
        await saveQuestions(tx, ownerId, id, questions)
        const updatedAt = new Date(Math.max(Date.now(), +current + 1))
        return summary(
          await tx.quiz.update({
            where: { id, ownerId },
            data: { title, difficulty, updatedAt },
            select,
          }),
          ownerId,
        )
      })
    },
    remove(actor: AuthIdentity, id: string) {
      return scoped(actor, async (tx, ownerId) => {
        await lockQuiz(tx, ownerId, id)
        await tx.quiz.delete({ where: { id, ownerId }, select: { id: true } })
      })
    },
  }
}
