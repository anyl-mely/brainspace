import type { Database } from '../../database/client.js'
import { Prisma } from '../../generated/prisma/client.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { requireRole } from '../auth/require-role.js'
import { lockIndexSession, roles, write } from '../library/library-db.js'
import { inconsistent } from '../quiz/attempt.schemas.js'
import { cards } from './analytics.service.js'
import { normalize, textField, validOptions } from './quiz-totals.js'
import { recommendationLimit, recommendationsSchema } from './recommendations.schemas.js'
import { classifyTopic, minimumSamples, reinforceThreshold } from './topics.schemas.js'
import { count, invalidData, topicFactsSql } from './topics.service.js'

// Check the complete current quiz (including non-matching questions) before
// ranking a fallback. Sort order is unique and non-negative by DB constraint.
function currentQuizzes(owner: string) {
  return Prisma.sql`
   quiz_links AS (
    SELECT w.id AS topic,q.id,q.document_id,q.title,q.updated_at,count(*) AS matches
    FROM selected w JOIN questions x ON x.topic_id=w.id
    JOIN quizzes q ON q.id=x.quiz_id AND q.owner_id=${owner}::uuid
    GROUP BY w.id,q.id
   ), usable AS (
    SELECT x.quiz_id FROM questions x
    LEFT JOIN owned o ON o.id=x.topic_id
    WHERE x.quiz_id IN (SELECT id FROM quiz_links)
    GROUP BY x.quiz_id
    HAVING count(*) BETWEEN 1 AND 20 AND max(x.sort_order)=count(*)-1
      AND count(DISTINCT ${normalize(Prisma.sql`x.prompt`)})=count(*)
      AND bool_and((o.id IS NOT NULL AND ${textField(Prisma.sql`to_jsonb(o.label)`, 150)}
        AND length(${normalize(Prisma.sql`o.label`)}) BETWEEN 1 AND 150
        AND ${textField(Prisma.sql`to_jsonb(x.prompt)`, 500)}
        AND ${textField(Prisma.sql`to_jsonb(x.explanation)`, 2000)}
        AND ${validOptions(Prisma.sql`x.options_json`)}) IS TRUE)
   ), quizzes_by_topic AS (
    SELECT q.* FROM quiz_links q JOIN usable u ON u.quiz_id=q.id
    WHERE ${textField(Prisma.sql`to_jsonb(q.title)`, 150)}
   )`
}

function resources(owner: string, asOf: Date) {
  return Prisma.sql`
  results AS (
    SELECT DISTINCT ON (w.id) w.id AS topic,t.id,t.s->>'title' AS title
    FROM selected w JOIN occurrences x ON x.id=w.id
    JOIN submitted t ON t.id=x.attempt_id
    WHERE x.selected_index IS NOT NULL AND NOT x.is_correct
      AND (t.quiz_id IS NULL OR EXISTS(
        SELECT FROM quizzes q WHERE q.id=t.quiz_id AND q.owner_id=${owner}::uuid))
    ORDER BY w.id,t.submitted_at DESC,t.id DESC
  ), ${currentQuizzes(owner)}, decks_by_topic AS (
    SELECT w.id AS topic,d.id,d.document_id,d.title,d.updated_at,count(*) AS matches,
      count(*) FILTER(WHERE f.due_at<=${asOf}) AS due
    FROM selected w JOIN flashcards f ON f.topic_id=w.id
    JOIN flashcard_decks d ON d.id=f.deck_id AND d.owner_id=${owner}::uuid
    WHERE ${textField(Prisma.sql`to_jsonb(d.title)`, 150)}
    GROUP BY w.id,d.id
  ), documents_by_topic AS (
    SELECT DISTINCT ON (r.topic) r.topic,d.id,d.title
    FROM (SELECT topic,document_id FROM quizzes_by_topic
          UNION SELECT topic,document_id FROM decks_by_topic) r
    JOIN documents d ON d.id=r.document_id AND d.owner_id=${owner}::uuid
    WHERE d.status<>'DELETING' AND ${textField(Prisma.sql`to_jsonb(d.title)`, 150)}
    ORDER BY r.topic,(d.status='READY') DESC,d.updated_at DESC,d.id
  ), best_deck AS (
    SELECT DISTINCT ON (topic) topic,id,title FROM decks_by_topic
    ORDER BY topic,due DESC,matches DESC,updated_at DESC,id
  ), best_quiz AS (
    SELECT DISTINCT ON (topic) topic,id,title FROM quizzes_by_topic
    ORDER BY topic,matches DESC,updated_at DESC,id
  )`
}

export function recommendationSql(owner: string, asOf: Date) {
  const { numerator, denominator } = reinforceThreshold
  // Two distinct fractions with positive int8 denominators differ by more
  // than 10^-38. Keep 40 fractional digits for sorting, never display rounding.
  return Prisma.sql`
  ${topicFactsSql(owner, asOf, null)},
  weak AS (
    SELECT o.id,o.label,o.normalized_name,f.correct,f.answered,
      f.correct::numeric(60,40)/nullif(f.answered,0) AS ratio
    FROM facts f JOIN owned o ON o.id=f.id
    WHERE f.answered>=${minimumSamples}
      AND f.correct::numeric*${denominator}<f.answered::numeric*${numerator}
  ), selected AS (
    SELECT * FROM weak ORDER BY ratio,answered DESC,normalized_name COLLATE "C",id
    LIMIT ${recommendationLimit}
  ), ${resources(owner, asOf)}
  SELECT m.invalid,(SELECT count(*) FROM weak) AS total,w.id,w.label,w.answered,w.correct,
    CASE WHEN r.id IS NOT NULL THEN jsonb_build_object('type','QUIZ_RESULT','attemptId',r.id,'title',r.title)
         WHEN q.id IS NOT NULL THEN jsonb_build_object('type','QUIZ','quizId',q.id,'title',q.title) END AS quiz,
    CASE WHEN d.id IS NOT NULL THEN jsonb_build_object('type','FLASHCARD_DECK','deckId',d.id,'title',d.title) END AS deck,
    CASE WHEN doc.id IS NOT NULL THEN jsonb_build_object('type','DOCUMENT','documentId',doc.id,'title',doc.title) END AS document
  FROM metadata m LEFT JOIN selected w ON true
  LEFT JOIN results r ON r.topic=w.id LEFT JOIN best_quiz q ON q.topic=w.id
  LEFT JOIN best_deck d ON d.topic=w.id LEFT JOIN documents_by_topic doc ON doc.topic=w.id
  ORDER BY w.ratio,w.answered DESC,w.normalized_name COLLATE "C",w.id`
}

type Row = {
  invalid: boolean
  total: bigint
  id: string | null
  label: string | null
  answered: bigint | null
  correct: bigint | null
  quiz: unknown
  deck: unknown
  document: unknown
}

export function readRecommendations(db: Database, actor: AuthIdentity, now = Date.now) {
  return write(
    db,
    actor,
    async (tx) => {
      await lockIndexSession(tx, actor)
      const asOf = new Date(now())
      const [due] = await tx.$queryRaw<{ due: bigint }[]>(Prisma.sql`
    WITH ${cards(actor.id)} SELECT count(*) AS due FROM cards WHERE due_at<=${asOf}`)
      const rows = await tx.$queryRaw<Row[]>(recommendationSql(actor.id, asOf))
      await requireRole(tx, actor, roles)
      const meta = rows[0]
      if (!meta || !due) throw invalidData()
      if (meta.invalid) return inconsistent()
      const weakTopicCount = count(meta.total)
      const weakTopics = rows
        .filter((r) => r.id !== null)
        .map((r) => {
          if (r.answered === null || r.correct === null) throw invalidData()
          const correctCount = count(r.correct)
          const answeredCount = count(r.answered)
          return {
            topicId: r.id,
            label: r.label,
            correctCount,
            answeredCount,
            accuracy: (correctCount / answeredCount) * 100,
            classification: classifyTopic(correctCount, answeredCount),
            targets: [r.quiz, r.deck, r.document].filter((t) => t !== null),
          }
        })
      const parsed = recommendationsSchema.safeParse({
        asOf: asOf.toISOString(),
        dueCards: count(due.due),
        weakTopicCount,
        hasMoreWeakTopics: weakTopicCount > recommendationLimit,
        weakTopics,
      })
      if (!parsed.success) throw invalidData()
      return parsed.data
    },
    'RepeatableRead',
  )
}
