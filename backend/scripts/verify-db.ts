import 'dotenv/config'
import { createDatabase } from '../src/database/client.js'

async function main() {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('Missing database URL')
  const target = new URL(url)
  if (
    target.hostname !== '127.0.0.1' ||
    !['/brainspace_dev', '/brainspace_test'].includes(target.pathname)
  )
    throw new Error('Use isolated local database.')
  const db = createDatabase(url)
  try {
    const rows = await db.$queryRaw<
      {
        db: string
        role: string
        canCreate: boolean
        canReadMigrations: boolean
        dimension: string
      }[]
    >`
      SELECT current_database() AS db, current_user AS role,
      has_schema_privilege(current_user, 'public', 'CREATE') AS "canCreate",
      has_table_privilege(current_user, 'public._prisma_migrations', 'SELECT') AS "canReadMigrations",
      format_type(a.atttypid, a.atttypmod) AS dimension
      FROM pg_attribute a
      WHERE a.attrelid = 'public.document_chunks'::regclass AND a.attname = 'embedding'
    `
    const row = rows[0]
    if (
      !row ||
      row.role !== 'brainspace_app' ||
      row.canCreate ||
      row.canReadMigrations ||
      row.dimension !== 'vector(768)'
    )
      throw new Error('Unexpected runtime permissions or dimension.')
    for (const table of [
      'public.instructor_applications',
      'public.instructor_application_evidence',
    ]) {
      const [grants] = await db.$queryRaw<
        { allowed: boolean }[]
      >`SELECT bool_and(has_table_privilege(current_user, ${table}::text, p))
          AND NOT has_table_privilege(current_user, ${table}::text, 'TRUNCATE,TRIGGER') AS allowed
         FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) p`
      if (!grants?.allowed) throw new Error('Unexpected application privileges.')
    }
    const literal = '[' + Array.from({ length: 768 }, (_, i) => (i === 0 ? 1 : 0)).join(',') + ']'
    const result = await db.$queryRaw<
      { dimensions: number; distance: number }[]
    >`SELECT vector_dims(${literal}::vector) AS dimensions, ${literal}::vector <=> ${literal}::vector AS distance`
    if (result[0]?.dimensions !== 768 || result[0]?.distance !== 0)
      throw new Error('Vector operation failed.')
    const users = await db.user.count({
      where: {
        email: { in: ['student@example.test', 'instructor@example.test', 'admin@example.test'] },
      },
    })
    if (users !== 3) throw new Error('Seed verification failed.')
    console.table({
      database: row.db,
      runtimeRole: row.role,
      dimension: row.dimension,
      vectorDistance: result[0].distance,
      demoUsers: users,
    })
    console.log('Database, Prisma, pgvector and runtime privileges: PASS')
  } finally {
    await db.$disconnect()
  }
}
main().catch(() => {
  console.error('Database verification: FAIL')
  process.exitCode = 1
})
