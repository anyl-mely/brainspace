import pg from 'pg'
const { Client } = pg
const url = process.env.MIGRATION_DATABASE_URL
if (!url) throw new Error('Missing MIGRATION_DATABASE_URL')
const target = new URL(url)
const args = process.argv.slice(2)
const eventsOnly = args.length === 1 && args[0] === '--course-content-events-only'
const applicationsOnly = args.length === 1 && args[0] === '--instructor-applications-only'
if (args.length && !eventsOnly && !applicationsOnly) throw new Error('Unknown grant option.')
if (
  target.hostname !== '127.0.0.1' ||
  target.username !== 'brainspace_migrator' ||
  !['postgresql:', 'postgres:'].includes(target.protocol) ||
  target.search ||
  target.hash ||
  !(
    (target.pathname === '/brainspace_test' && target.port === '5434') ||
    (!eventsOnly &&
      !applicationsOnly &&
      target.pathname === '/brainspace_dev' &&
      target.port === '15433')
  )
) {
  throw new Error('Local grant refused: unexpected target.')
}
const db = new Client({ connectionString: url })
try {
  await db.connect()
  const { rows } = await db.query('SELECT current_database() AS db, current_user AS role')
  if (rows[0]?.db !== target.pathname.slice(1) || rows[0]?.role !== target.username)
    throw new Error('Unexpected local database identity.')
  await db.query('BEGIN')
  if (applicationsOnly) {
    await db.query(
      'GRANT SELECT, INSERT, UPDATE, DELETE ON public.instructor_applications, public.instructor_application_evidence TO brainspace_app',
    )
  } else if (!eventsOnly) {
    // Existing bootstrap for fresh local/CI databases. Never use it for the scoped upgrade.
    await db.query(
      'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO brainspace_app',
    )
    await db.query('REVOKE ALL ON TABLE public._prisma_migrations FROM brainspace_app')
  }
  if (!applicationsOnly) {
    await db.query('GRANT SELECT, INSERT ON TABLE public.course_content_events TO brainspace_app')
    await db.query(
      'REVOKE UPDATE, DELETE ON TABLE public.course_content_events FROM brainspace_app',
    )
  }
  await db.query('COMMIT')
  console.log('Local application permissions: PASS')
} catch {
  console.error('Local grant failed.')
  process.exitCode = 1
} finally {
  await db.end()
}
