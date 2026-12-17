import { Prisma } from '../../generated/prisma/client.js'
import { inconsistent } from '../quiz/attempt.schemas.js'
import type { Tx } from '../library/library-db.js'

// Mirror snapshot v1 on the database side. Never materialize an owner's entire
// history of prompts, choices, answers or explanations in the API process.
const uuid =
  '^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[1-8][a-fA-F0-9]{3}-[89aAbB][a-fA-F0-9]{3}-[a-fA-F0-9]{12}$'
export const normalize = (value: Prisma.Sql) =>
  Prisma.sql`lower(btrim(regexp_replace(normalize(${value}, NFKC), '[[:space:]]+', ' ', 'g')))`
export function textField(value: Prisma.Sql, max: number) {
  const trimmed = Prisma.sql`btrim(${value} #>> '{}', E' \\t\\r\\n\\f')`
  // Count supplementary Unicode code points twice, as Zod does with UTF-16.
  return Prisma.sql`(jsonb_typeof(${value})='string' AND ${trimmed} ~ '[^[:space:]]'
 AND length(${trimmed}) + regexp_count(${trimmed}, U&'[^\\0001-\\FFFF]') <= ${max})`
}

export function validOptions(value: Prisma.Sql) {
  return Prisma.sql`(SELECT count(*)=4 AND count(DISTINCT ${normalize(Prisma.sql`opt #>> '{}'`)})=4
               AND bool_and(${textField(Prisma.sql`opt`, 300)})
              FROM jsonb_array_elements(CASE WHEN jsonb_typeof(${value})='array' THEN ${value} END) opt)`
}

export const snapshotQuestions = Prisma.sql`jsonb_array_elements(CASE WHEN jsonb_typeof(s->'questions')='array' THEN s->'questions' END)`
export function checkedAttemptsSql(userId: string, range = Prisma.empty) {
  return Prisma.sql`
 WITH submitted AS (
    SELECT id, quiz_id, submitted_at, created_at, score, snapshot_json AS s
    FROM quiz_attempts WHERE user_id=${userId}::uuid AND status='SUBMITTED' ${range}
 ), totals AS (
    SELECT t.id, count(*)::int AS total, count(a.selected_index)::int AS answered,
      count(*) FILTER (WHERE a.selected_index IS NOT NULL AND a.is_correct)::int AS correct,
      jsonb_object_agg(a.snapshot_question_key, jsonb_build_array(a.selected_index,a.is_correct)) AS answers
    FROM submitted t JOIN quiz_answers a ON a.attempt_id=t.id GROUP BY t.id
 ), checked AS (
    SELECT t.id, a.total, a.answered, a.correct, (
      t.submitted_at >= t.created_at AND t.score = a.correct::float8 / nullif(a.total,0) * 100
      AND s->'version'='1'::jsonb AND s->>'difficulty' IN ('BEGINNER','INTERMEDIATE','ADVANCED')
      AND ${textField(Prisma.sql`s->'title'`, 150)}
      AND CASE WHEN jsonb_typeof(s)='object' THEN s - ARRAY['version','title','difficulty','questions']='{}'::jsonb END
      AND q.n BETWEEN 1 AND 20 AND q.n=a.total AND q.n=q.keys AND q.n=q.prompts AND q.valid
    ) IS TRUE AS valid
    FROM submitted t LEFT JOIN totals a ON t.id=a.id
    CROSS JOIN LATERAL (
      SELECT count(*) AS n, count(DISTINCT lower(item->>'questionKey')) AS keys,
        count(DISTINCT ${normalize(Prisma.sql`item->>'prompt'`)}) AS prompts,
        bool_and((
         CASE WHEN jsonb_typeof(item)='object' THEN item - ARRAY['questionKey','prompt','options','correctIndex','explanation','topic']='{}'::jsonb END
         AND item->>'questionKey' ~ ${uuid}
         AND ${textField(Prisma.sql`item->'prompt'`, 500)}
         AND ${textField(Prisma.sql`item->'explanation'`, 2000)}
         AND item->'correctIndex' IN ('0'::jsonb,'1'::jsonb,'2'::jsonb,'3'::jsonb)
         AND CASE WHEN jsonb_typeof(item->'topic')='object' THEN (item->'topic') - ARRAY['id','label']='{}'::jsonb END
         AND item#>>'{topic,id}' ~ ${uuid}
         AND ${textField(Prisma.sql`item#>'{topic,label}'`, 150)}
         AND length(${normalize(Prisma.sql`item#>>'{topic,label}'`)}) BETWEEN 1 AND 150
         AND ${validOptions(Prisma.sql`item->'options'`)}
         AND a.answers ? lower(item->>'questionKey')
         AND a.answers->lower(item->>'questionKey')->1 =
           to_jsonb(a.answers->lower(item->>'questionKey')->0 = item->'correctIndex')
        ) IS TRUE) AS valid
      FROM ${snapshotQuestions} item
    ) q
 )`
}

export function quizTotalsSql(userId: string) {
  return Prisma.sql`${checkedAttemptsSql(userId)}
 SELECT count(*)::int AS "submittedAttempts", coalesce(sum(total),0)::int AS "totalQuestions",
   coalesce(sum(answered),0)::int AS "answeredQuestions", coalesce(sum(correct),0)::int AS "correctAnswers",
   count(*) FILTER (WHERE NOT valid)::int AS invalid
 FROM checked`
}
type Counts = {
  submittedAttempts: number
  totalQuestions: number
  answeredQuestions: number
  correctAnswers: number
  invalid: number
}
export async function readQuizTotals(tx: Tx, userId: string) {
  const [row] = await tx.$queryRaw<Counts[]>(quizTotalsSql(userId))
  if (!row || row.invalid) return inconsistent()
  const { submittedAttempts, totalQuestions, answeredQuestions, correctAnswers } = row
  return {
    submittedAttempts,
    totalQuestions,
    answeredQuestions,
    correctAnswers,
    unansweredQuestions: totalQuestions - answeredQuestions,
    accuracyPercent: answeredQuestions ? (correctAnswers / answeredQuestions) * 100 : null,
  }
}
