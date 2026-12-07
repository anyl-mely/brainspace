import pg from 'pg'
const { Client } = pg
const url = process.env.MIGRATION_DATABASE_URL
if (!url) throw new Error('Missing MIGRATION_DATABASE_URL')
const target = new URL(url)
if (
  target.hostname !== '127.0.0.1' ||
  target.username !== 'brainspace_migrator' ||
  !['/brainspace_dev', '/brainspace_test'].includes(target.pathname)
) {
  throw new Error('Local grant refused: unexpected target.')
}
const db = new Client({ connectionString: url })
try {
  await db.connect()
  await db.query('BEGIN')
  await db.query(
    'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO brainspace_app',
  )
  await db.query('REVOKE ALL ON TABLE public._prisma_migrations FROM brainspace_app')
  await db.query('COMMIT')
  console.log('Local application permissions: PASS')
} catch {
  console.error('Local grant failed.')
  process.exitCode = 1
} finally {
  await db.end()
}
