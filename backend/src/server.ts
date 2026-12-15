import { createDatabase, readDatabaseConfig } from './database/client.js'
import { createSessionVerifier } from './modules/auth/session-verifier.js'
import { createApp } from './app.js'
import { createCourseRouter } from './modules/course/course.routes.js'
import { createLearningPathRouter } from './modules/learning-path/learning-path.routes.js'
import { createAccountRouter } from './modules/account/account.routes.js'
import { readEnv } from './config/env.js'
import { createLibraryRouter } from './modules/library/library.routes.js'
import { createNotesRouter } from './modules/notes/notes.routes.js'
import { startCleanup } from './modules/library/document-cleanup.js'
import { startDocumentWorker } from './modules/library/document-worker.js'
import { createObjectStorage } from './storage/object-storage.js'

function main(): void {
  const config = readEnv()
  const databaseConfig = readDatabaseConfig()
  const db = createDatabase(databaseConfig.url)
  const verifySession = createSessionVerifier(db, databaseConfig.jwtSecret)
  const storage = createObjectStorage(config.nodeEnv)
  const app = createApp(config, {
    verifySession,
    courseRouter: createCourseRouter(db, verifySession),
    learningPathRouter: createLearningPathRouter(db, verifySession),
    libraryRouter: createLibraryRouter(db, verifySession, storage),
    notesRouter: createNotesRouter(db, verifySession),
    accountRouter: createAccountRouter(
      db,
      databaseConfig.jwtSecret,
      verifySession,
      config,
      undefined,
      storage,
    ),
    checkDatabase: async () => {
      await db.$queryRaw`SELECT 1`
      return true
    },
  })

  let stopCleanup: (() => void) | undefined
  let stopWorker: (() => Promise<void>) | undefined
  const server = app.listen(config.port, '0.0.0.0', () => {
    stopCleanup = startCleanup(db, storage)
    stopWorker = startDocumentWorker(db, storage, undefined, config.documentProcessingFrom)
    console.info(`BrainSpace API listening on port ${config.port}`)
  })

  server.on('error', () => {
    console.error('Unable to start the HTTP server.')
    process.exitCode = 1
  })

  const shutdown = () => {
    stopCleanup?.()
    const drained = stopWorker?.()
    server.close((error) => {
      void Promise.resolve(drained)
        .then(() => db.$disconnect())
        .catch(() => {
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
