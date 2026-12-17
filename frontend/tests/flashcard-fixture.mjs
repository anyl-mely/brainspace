import { createApplicationRouter } from '../../backend/dist/modules/instructor-application/routes.js'
import { createAnalyticsRouter } from '../../backend/dist/modules/analytics/analytics.routes.js'
import {
  createQuizRouter,
  createAttemptRouter,
} from '../../backend/dist/modules/quiz/quiz.routes.js'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'vite'
import { createFlashcardRouter } from '../../backend/dist/modules/flashcard/flashcard.routes.js'
import { createLearningPathRouter } from '../../backend/dist/modules/learning-path/learning-path.routes.js'
import { createApp } from '../../backend/dist/app.js'
import { readEnv } from '../../backend/dist/config/env.js'
import { createDatabase } from '../../backend/dist/database/client.js'
import { createAccountRouter } from '../../backend/dist/modules/account/account.routes.js'
import { createSessionVerifier } from '../../backend/dist/modules/auth/session-verifier.js'
import { createCourseRouter } from '../../backend/dist/modules/course/course.routes.js'
import { createLibraryRouter } from '../../backend/dist/modules/library/library.routes.js'
import { createDocumentIndexer } from '../../backend/dist/modules/library/document-indexer.js'
import { createAiService } from '../../backend/dist/modules/ai/ai.service.js'
import { createAiUsage } from '../../backend/dist/modules/ai/ai-usage.service.js'
import { createLocalObjectStorage } from '../../backend/dist/storage/object-storage.js'

export async function startFlashcardFixture(t, uiPort, mode, now = Date.now, quizMock, pathMock) {
  const url = new URL(process.env.DATABASE_URL)
  if (
    process.env.NODE_ENV !== 'test' ||
    process.env.BRAINSPACE_RUN_DB_TESTS !== '1' ||
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.hostname !== '127.0.0.1' ||
    url.port !== '5434' ||
    url.pathname !== '/brainspace_test' ||
    url.username !== 'brainspace_app' ||
    url.search ||
    url.hash
  )
    throw new Error('Isolated test database required')
  const db = createDatabase(url.href)
  t.after(() => db.$disconnect())
  const [identity] =
    await db.$queryRaw`SELECT current_database() AS db, current_user AS role, EXISTS(SELECT 1 FROM pg_extension WHERE extname='vector') AS vector`
  assert.deepEqual(identity, { db: 'brainspace_test', role: 'brainspace_app', vector: true })
  const secret = randomBytes(32).toString('hex')
  const config = readEnv({
    NODE_ENV: 'test',
    CLIENT_URL: `http://localhost:${uiPort},http://127.0.0.1:${uiPort}`,
  })
  const verifySession = createSessionVerifier(db, secret)
  const root = await mkdtemp(join(tmpdir(), 'brainspace-browser-'))
  const storage = createLocalObjectStorage(root)
  t.after(() => rm(root, { recursive: true, force: true }))

  const mock = { calls: 0 }
  const provider = {
    metadata: {
      provider: 'gemini',
      generationModel: 'fixture',
      embeddingModel: 'gemini-embedding-2',
      dimension: 768,
      formatVersion: 'gemini2-qa-v1',
    },
    embed: (inputs, _, dispatch) =>
      dispatch(async () => ({ value: inputs.map(() => [1, ...Array(767).fill(0)]) })),
    generate: (input, _, dispatch) =>
      dispatch(async () => {
        if (quizMock && input.jsonSchema.properties.questions) return quizMock(input, mock)
        const n = input.jsonSchema.properties.cards.maxItems
        const sources = input.context.map((s) => JSON.parse(s)).filter((s) => s.sourceId)
        const batch = mock.calls++
        const cards = Array.from({ length: n }, (_, i) => {
          const src = sources[i % sources.length]
          return {
            front:
              'Câu ' + (batch * 5 + i + 1) + ' · Đoạn ' + src.sourceId + ' nêu điều gì về React?',
            back: src.content.slice(0, 110),
            topicLabel: 'React',
            sourceId: src.sourceId,
          }
        })
        return { value: JSON.stringify({ cards }) }
      }),
  }
  // #30 exercises mock document indexing even when generation is disabled.
  const ai =
    mode === 'REVIEW' || mode === 'ATTEMPT' || mode === 'ANALYTICS' || mode === 'APPLICATION'
      ? undefined
      : createAiService(provider, createAiUsage(db), 30000)
  const indexer = createDocumentIndexer(db, ai)
  t.after(() => indexer.stop())
  const app = createApp(config, {
    verifySession,
    ...(mode === 'APPLICATION' && {
      applicationRouter: createApplicationRouter(db, verifySession, storage, now),
    }),
    accountRouter: createAccountRouter(db, secret, verifySession, config, async () => {
      throw new Error('Mail disabled')
    }),
    courseRouter: createCourseRouter(db, verifySession),
    libraryRouter: createLibraryRouter(db, verifySession, storage, Date.now, indexer),
    learningPathRouter: createLearningPathRouter(
      db,
      verifySession,
      pathMock ? createAiService(pathMock, createAiUsage(db), 30000) : undefined,
    ),
    ...(mode === 'ANALYTICS' && { analyticsRouter: createAnalyticsRouter(db, verifySession, now) }),
    ...((quizMock || mode === 'ATTEMPT' || mode === 'ANALYTICS') && {
      attemptRouter: createAttemptRouter(db, verifySession),
      quizRouter: createQuizRouter(db, verifySession, secret, mode === 'MOCK' ? ai : undefined),
    }),
    flashcardRouter: createFlashcardRouter(
      db,
      verifySession,
      secret,
      mode === 'MOCK' ? ai : undefined,
      undefined,
      now,
    ),
  })
  const api = app.listen(0, '127.0.0.1')
  t.after(() => api.close())
  await once(api, 'listening')
  const apiPort = api.address().port
  process.env.VITE_API_BASE_URL = `http://localhost:${apiPort}/api/v1`
  const vite = await createServer({
    envFile: false,
    cacheDir: join(root, 'vite'),
    server: { host: '127.0.0.1', port: uiPort, strictPort: true },
    logLevel: 'error',
  })
  t.after(() => vite.close())
  await vite.listen()
  return { db, storage, apiPort, mock, indexer }
}
