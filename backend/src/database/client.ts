import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '../generated/prisma/client.js'

export function createDatabase(url: string) {
  const adapter = new PrismaPg({ connectionString: url, connectionTimeoutMillis: 5000, max: 5 })
  return new PrismaClient({ adapter })
}

export type Database = ReturnType<typeof createDatabase>

export function readDatabaseConfig(source: NodeJS.ProcessEnv = process.env) {
  const url = source.DATABASE_URL
  const jwtSecret = source.JWT_SECRET
  if (!url || !jwtSecret || Buffer.byteLength(jwtSecret, 'utf8') < 32) {
    throw new Error('DATABASE_URL and JWT_SECRET (at least 32 bytes) are required.')
  }
  const parsed = new URL(url)
  if (!['postgresql:', 'postgres:'].includes(parsed.protocol)) {
    throw new Error('Invalid database configuration.')
  }
  return { url, jwtSecret }
}
