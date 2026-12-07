import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'

const root = 'prisma/migrations'
const target = `${root}/20261207_init`
if (existsSync(root) && readdirSync(root).some((name) => name !== 'migration_lock.toml')) {
  throw new Error('Migration already exists; do not regenerate applied migration.')
}
const sql = readFileSync('tmp/m1-schema.sql', 'utf8')
if (
  !sql.includes('CREATE TABLE') ||
  !sql.includes('document_chunks') ||
  !sql.includes('vector(768)')
) {
  throw new Error('Unexpected generated SQL; review before migration.')
}
const checks = `
ALTER TABLE "users" ADD CONSTRAINT "users_email_normalized" CHECK (email = lower(btrim(email)));
ALTER TABLE "learning_paths" ADD CONSTRAINT "path_bounds" CHECK (target_days BETWEEN 1 AND 365 AND minutes_per_day BETWEEN 15 AND 480);
ALTER TABLE "learning_path_items" ADD CONSTRAINT "item_bounds" CHECK (sort_order >= 0 AND estimated_minutes >= 0);
ALTER TABLE "chapters" ADD CONSTRAINT "chapter_order" CHECK (sort_order >= 0);
ALTER TABLE "lessons" ADD CONSTRAINT "lesson_order" CHECK (sort_order >= 0);
ALTER TABLE "documents" ADD CONSTRAINT "document_size" CHECK (size_bytes > 0 AND size_bytes <= 10485760);
ALTER TABLE "document_chunks" ADD CONSTRAINT "chunk_bounds" CHECK (chunk_index >= 0 AND segment_index >= 0 AND start_offset >= 0 AND end_offset > start_offset AND ((page_start IS NULL AND page_end IS NULL) OR (page_start IS NOT NULL AND page_end IS NOT NULL AND page_start > 0 AND page_end >= page_start)));
ALTER TABLE "questions" ADD CONSTRAINT "question_bounds" CHECK (sort_order >= 0 AND correct_index BETWEEN 0 AND 3 AND jsonb_typeof(options_json) = 'array' AND jsonb_array_length(options_json) = 4);
ALTER TABLE "quiz_answers" ADD CONSTRAINT "answer_bounds" CHECK (selected_index IS NULL OR selected_index BETWEEN 0 AND 3);
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "score_bounds" CHECK (score IS NULL OR score BETWEEN 0 AND 100);
ALTER TABLE "learning_sessions" ADD CONSTRAINT "session_bounds" CHECK (active_seconds >= 0 AND (end_at IS NULL OR end_at >= start_at));
`
mkdirSync(target, { recursive: true })
writeFileSync(`${root}/migration_lock.toml`, 'provider = "postgresql"\n')
writeFileSync(
  `${target}/migration.sql`,
  'BEGIN;\nCREATE EXTENSION IF NOT EXISTS vector;\nSET LOCAL search_path TO public, extensions;\n' +
    sql +
    '\n' +
    checks +
    '\nCOMMIT;\n',
)
console.log('Initial migration created. Review SQL before applying.')
