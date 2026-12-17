import type { Database } from '../../database/client.js'
import { Prisma } from '../../generated/prisma/client.js'
import { AppError } from '../../shared/app-error.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { requireRole } from '../auth/require-role.js'
import { lockIndexSession, roles, write } from '../library/library-db.js'
import { inconsistent } from '../quiz/attempt.schemas.js'
import { activityFrom } from './analytics.schemas.js'
import { checkedAttemptsSql, snapshotQuestions } from './quiz-totals.js'
import { classifyTopic, topicStatsSchema, type TopicQuery } from './topics.schemas.js'

// Validate all in-scope attempts and topic references before pagination. A missing
// canonical topic must also invalidate a blank answer or an out-of-page result.
export function topicFactsSql(owner: string, asOf: Date, from: Date | null) {
  const lower = from ? Prisma.sql`AND submitted_at >= ${from}` : Prisma.empty
  const range = Prisma.sql`AND (submitted_at IS NULL OR (submitted_at <= ${asOf} ${lower}))`
  return Prisma.sql`
  ${checkedAttemptsSql(owner, range)},
  owned AS (
    SELECT id,label,normalized_name FROM topics WHERE owner_id=${owner}::uuid
  ), occurrences AS (
    SELECT o.id,c.id AS attempt_id,a.selected_index,a.is_correct
    FROM checked c JOIN submitted t ON t.id=c.id
    CROSS JOIN LATERAL ${snapshotQuestions} item
    LEFT JOIN owned o ON o.id::text = lower(item#>>'{topic,id}')
    LEFT JOIN quiz_answers a ON a.attempt_id=c.id AND a.snapshot_question_key=lower(item->>'questionKey')
    WHERE c.valid
  ), facts AS (
    SELECT id,count(selected_index) AS answered,
      count(*) FILTER (WHERE selected_index IS NOT NULL AND is_correct) AS correct
    FROM occurrences GROUP BY id
  ), metadata AS (
    SELECT (SELECT count(*) FROM owned) AS total,
      EXISTS(SELECT FROM checked WHERE NOT valid) OR EXISTS(SELECT FROM facts WHERE id IS NULL) AS invalid
  )`
}

export function topicCountsSql(
  owner: string,
  asOf: Date,
  from: Date | null,
  page: number,
  limit: number,
) {
  return Prisma.sql`${topicFactsSql(owner, asOf, from)}, selection AS (
    SELECT * FROM owned ORDER BY normalized_name COLLATE "C", id LIMIT ${limit} OFFSET ${(page - 1) * limit}
  )
  SELECT m.total,m.invalid,p.id,p.label,coalesce(f.correct,0) AS correct,coalesce(f.answered,0) AS answered
  FROM metadata m LEFT JOIN selection p ON true LEFT JOIN facts f ON f.id=p.id
  ORDER BY p.normalized_name COLLATE "C",p.id`
}

type Row = {
  total: bigint
  invalid: boolean
  id: string | null
  label: string | null
  correct: bigint
  answered: bigint
}
export const invalidData = () =>
  new AppError(409, 'INVALID_ANALYTICS', 'Inconsistent learning data.')
export function count(n: bigint) {
  const value = Number(n)
  if (!Number.isSafeInteger(value) || value < 0) throw invalidData()
  return value
}

export function readTopicStats(
  db: Database,
  actor: AuthIdentity,
  { days, page, limit }: TopicQuery,
  now = Date.now,
) {
  return write(
    db,
    actor,
    async (tx) => {
      await lockIndexSession(tx, actor)
      const asOf = new Date(now())
      const from = days === undefined ? null : activityFrom(asOf, days)
      const rows = await tx.$queryRaw<Row[]>(topicCountsSql(actor.id, asOf, from, page, limit))
      await requireRole(tx, actor, roles)
      const meta = rows[0]
      if (!meta) throw invalidData()
      if (meta.invalid) return inconsistent()
      const items = rows
        .filter((row) => row.id !== null)
        .map((row) => {
          const correctCount = count(row.correct)
          const answeredCount = count(row.answered)
          return {
            topicId: row.id,
            label: row.label,
            correctCount,
            answeredCount,
            accuracy: answeredCount ? (correctCount / answeredCount) * 100 : null,
            classification: classifyTopic(correctCount, answeredCount),
          }
        })
      const parsed = topicStatsSchema.safeParse({
        asOf: asOf.toISOString(),
        days: days ?? null,
        from: from?.toISOString() ?? null,
        items,
        pagination: { page, limit, total: count(meta.total) },
      })
      if (!parsed.success) throw invalidData()
      return parsed.data
    },
    'RepeatableRead',
  )
}
