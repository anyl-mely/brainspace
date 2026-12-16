import { lockQuiz, quizReceipt, quizScope } from './quiz-db.js'
import type { Database } from '../../database/client.js'
import type { Prisma } from '../../generated/prisma/client.js'
import { AppError } from '../../shared/app-error.js'
import type { AiService } from '../ai/index.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { resolveTopic } from '../learning-path/learning-path.service.js'
import { confirmSource, enabled } from '../library/draft-source.js'
import {
  lockSource,
  missing,
  newest,
  pageArgs,
  searchTitle,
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
  return quizReceipt(['quiz-create/v1', owner, key])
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
  const scoped = quizScope(db)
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
        if (!current) throw missing()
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
        if (!(await lockQuiz(tx, ownerId, id))) throw missing()
        await tx.quiz.delete({ where: { id, ownerId }, select: { id: true } })
      })
    },
  }
}
