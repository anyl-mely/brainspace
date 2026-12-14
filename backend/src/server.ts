import { createDatabase, readDatabaseConfig } from './database/client.js'
import { createSessionVerifier } from './modules/auth/session-verifier.js'
import { createApp } from './app.js'
import { createCourseRouter } from './modules/course/course.routes.js'
import { createLearningPathRouter } from './modules/learning-path/learning-path.routes.js'
import { createAccountRouter } from './modules/account/account.routes.js'
import { readEnv } from './config/env.js'

function main(): void {
  const config = readEnv()
  const databaseConfig = readDatabaseConfig()
  const db = createDatabase(databaseConfig.url)
  const verifySession = createSessionVerifier(db, databaseConfig.jwtSecret)
  const app = createApp(config, {
    verifySession,
    courseRouter: createCourseRouter(db, verifySession),
    learningPathRouter: createLearningPathRouter(db, verifySession),
    accountRouter: createAccountRouter(db, databaseConfig.jwtSecret, verifySession, config),
    checkDatabase: async () => {
      await db.$queryRaw`SELECT 1`
      return true
    },
  })

  const server = app.listen(config.port, '0.0.0.0', () => {
    console.info(`BrainSpace API listening on port ${config.port}`)
  })

  server.on('error', () => {
    console.error('Unable to start the HTTP server.')
    process.exitCode = 1
  })

  const shutdown = () => {
    server.close((error) => {
      void db.$disconnect().catch(() => {
        process.exitCode = 1
      })
      if (error) {
        process.exitCode = 1
      }
    })
  }

  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
}

try {
  main()
} catch {
  console.error('Backend startup failed. Check configuration.')
  process.exitCode = 1
}
