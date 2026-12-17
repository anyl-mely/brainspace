import { createApplicationRouter } from './modules/instructor-application/routes.js'
import { startEvidenceCleanup } from './modules/instructor-application/cleanup.js'
import { createAnalyticsRouter } from './modules/analytics/analytics.routes.js'
import { createQuizRouter, createAttemptRouter } from './modules/quiz/quiz.routes.js'
import { createDatabase, readDatabaseConfig } from './database/client.js'
import { createSessionVerifier } from './modules/auth/session-verifier.js'
import { createApp } from './app.js'
import { createCourseRouter } from './modules/course/course.routes.js'
import { createLearningPathRouter } from './modules/learning-path/learning-path.routes.js'
import { createAccountRouter } from './modules/account/account.routes.js'
import { readEnv } from './config/env.js'
import { createLibraryRouter } from './modules/library/library.routes.js'
import { createDocumentIndexer } from './modules/library/document-indexer.js'
import { aiConsumers } from './modules/ai/index.js'
import { createTutorRouter } from './modules/tutor/tutor.routes.js'
import { createFlashcardRouter } from './modules/flashcard/flashcard.routes.js'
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
  const ai = aiConsumers(db)
  const indexer = createDocumentIndexer(db, ai.indexing, config.documentProcessingFrom)
  const app = createApp(config, {
    verifySession,
    applicationRouter: createApplicationRouter(db, verifySession, storage),
    courseRouter: createCourseRouter(db, verifySession),
    learningPathRouter: createLearningPathRouter(db, verifySession, ai.learningPaths),
    libraryRouter: createLibraryRouter(db, verifySession, storage, Date.now, indexer),
    notesRouter: createNotesRouter(db, verifySession),
    tutorRouter: createTutorRouter(db, verifySession, ai.tutor, config.documentProcessingFrom),
    analyticsRouter: createAnalyticsRouter(db, verifySession),
    attemptRouter: createAttemptRouter(db, verifySession),
    quizRouter: createQuizRouter(
      db,
      verifySession,
      databaseConfig.jwtSecret,
      ai.quizzes,
      config.documentProcessingFrom,
    ),
    flashcardRouter: createFlashcardRouter(
      db,
      verifySession,
      databaseConfig.jwtSecret,
      ai.flashcards,
      config.documentProcessingFrom,
    ),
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

  let stopEvidence: (() => Promise<void>) | undefined
  let stopCleanup: (() => void) | undefined
  let stopWorker: (() => Promise<void>) | undefined
  const server = app.listen(config.port, '0.0.0.0', () => {
    stopEvidence = startEvidenceCleanup(db, storage)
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
    const drained = Promise.all([stopEvidence?.(), stopWorker?.(), indexer.stop()])
    server.close((error) => {
      void drained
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
