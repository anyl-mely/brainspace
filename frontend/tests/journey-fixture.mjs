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

import { build, preview } from 'vite'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { createNotesRouter } from '../../backend/dist/modules/notes/notes.routes.js'
import { createTutorRouter } from '../../backend/dist/modules/tutor/tutor.routes.js'
import { startDocumentWorker } from '../../backend/dist/modules/library/document-worker.js'
import { cleanEvidence } from '../../backend/dist/modules/instructor-application/cleanup.js'
import { existsSync } from 'node:fs'
export const questions = [
  [
    'Props có vai trò gì trong React?',
    [
      'Truyền dữ liệu từ cha xuống con',
      'Quản lý cơ sở dữ liệu',
      'Biên dịch CSS',
      'Cấp quyền truy cập',
    ],
    0,
    'Component con nhận dữ liệu từ component cha thông qua props.',
  ],
  [
    'Hook nào dùng để khai báo state?',
    ['useRef', 'useState', 'useEffect', 'useMemo'],
    1,
    'useState cung cấp giá trị state hiện tại và hàm cập nhật.',
  ],
  [
    'Khi hiển thị danh sách, key nên có đặc điểm gì?',
    ['Luôn thay đổi', 'Giống nhau', 'Ổn định và duy nhất giữa các phần tử cùng cấp', 'Luôn là số'],
    2,
    'Key ổn định giúp React nhận diện từng phần tử qua các lần cập nhật.',
  ],
  [
    'Khi nào nên dùng useEffect?',
    ['Đặt tên biến', 'Định nghĩa kiểu', 'Nhập thư viện', 'Đồng bộ với hệ thống bên ngoài'],
    3,
    'Effect giúp đồng bộ component với hệ thống bên ngoài.',
  ],
  [
    'Giá trị của một controlled input thường đến từ đâu?',
    ['State của React', 'Tên tệp', 'Cấu hình máy chủ', 'Địa chỉ IP'],
    0,
    'Khi người dùng nhập liệu, onChange cập nhật state điều khiển ô nhập.',
  ],
]
const { hash } = createRequire(new URL('../../backend/package.json', import.meta.url))('bcryptjs')

export const title = 'React foundations TEST'
export const topic = 'React JS'
export const tasks = ['Khởi tạo dự án', 'Tạo component', 'Truyền props', 'Đồng bộ với useEffect']
export const quote = 'The useEffect hook synchronizes a React component with an external system.'
// The only simulated learning dependency. AiService, reservations, validation,
// pgvector retrieval, citation checks, grading and persistence run unchanged.
function provider() {
  const state = { calls: 0, quotes: 0, batch: 0 }
  return {
    state,
    metadata: {
      provider: 'gemini',
      generationModel: 'fixture',
      embeddingModel: 'gemini-embedding-2',
      dimension: 768,
      formatVersion: 'gemini2-qa-v1',
    },
    embed: (inputs, _, dispatch) =>
      dispatch(async () => {
        state.calls++
        return {
          value: inputs.map((s) =>
            s.includes('ngoài phạm vi')
              ? [0, 0, 1, ...Array(765).fill(0)]
              : s.startsWith('task:') || s.includes(quote)
                ? [1, 0, ...Array(766).fill(0)]
                : [0, 1, ...Array(766).fill(0)],
          ),
        }
      }),
    generate: (input, _, dispatch) =>
      dispatch(async () => {
        state.calls++
        const schema = input.jsonSchema.properties
        const sources = input.context.map((s) => JSON.parse(s)).filter((c) => c.sourceId)
        let payload
        if (schema.items) {
          const { targetDays, minutesPerDay } = JSON.parse(input.context[0])
          payload = {
            title,
            items: tasks.map((name, i) => ({
              title: name,
              topicLabel: i % 2 ? 'react   JS' : topic,
              description: 'Bài thực hành React ' + (i + 1),
              estimatedMinutes: Math.floor((targetDays * minutesPerDay) / 4),
            })),
          }
        } else if (schema.questions) {
          const start = (Number(input.prompt.match(/cho nhóm (\d+)/)[1]) - 1) * 2
          state.batch++
          payload = {
            questions: Array.from({ length: schema.questions.maxItems }, (_, i) => {
              const k = start + i
              const [prompt, options, correctIndex, explanation] = questions[k % questions.length]
              return {
                prompt,
                options,
                correctIndex,
                explanation,
                topicLabel: topic,
                sourceId:
                  sources.find((c) =>
                    c.content
                      .toLowerCase()
                      .includes(['props', 'usestate', 'key', 'useeffect', 'input'][k % 5]),
                  )?.sourceId ?? sources[0].sourceId,
              }
            }),
          }
        } else if (schema.cards) {
          payload = {
            cards: Array.from({ length: schema.cards.maxItems }, (_, i) => {
              const source = sources[i % sources.length]
              return {
                front: 'Ôn tập React ' + (i + 1) + ' · Nội dung chính của đoạn này là gì?',
                back: source.content.slice(0, 120),
                sourceId: source.sourceId,
                topicLabel: topic,
              }
            }),
          }
        } else {
          const source = sources.find((c) => String(c.content ?? c.text).includes(quote))
          assert.ok(source, 'Tutor must receive the retrieved passage')
          if (state.failTutor) {
            state.failedTutor = true
            throw Error('TEST provider unavailable')
          }
          state.quotes++
          payload = {
            status: 'answered',
            answer: 'useEffect đồng bộ thành phần React với hệ thống bên ngoài.',
            citations: [{ sourceId: source.sourceId, quote }],
          }
        }
        return { value: JSON.stringify(payload) }
      }),
  }
}

async function clean(db, addresses) {
  assert(addresses.every((x) => /^e37-[\da-f-]{36}@example[.]test$/.test(x)))
  const users = await db.user.findMany({
    where: { email: { in: addresses } },
    select: { id: true },
  })
  const ids = { in: users.map((u) => u.id) }
  const owned = { ownerId: ids }
  const courses = await db.course.findMany({ where: { instructorId: ids }, select: { id: true } })
  const courseId = { in: courses.map((c) => c.id) }
  await db.$transaction([
    db.registrationRequest.deleteMany({ where: { email: { in: addresses } } }),
    db.instructorApplicationEvidence.deleteMany({ where: { application: { applicantId: ids } } }),
    db.instructorApplication.deleteMany({ where: { applicantId: ids } }),
    db.adminAuditLog.deleteMany({ where: { targetId: ids } }),
    db.enrollment.deleteMany({ where: { userId: ids } }),
    // Append-only lesson movement events have no DELETE grant. Journeys do not move lessons.
    db.courseModerationLog.deleteMany({ where: { courseId } }),
    db.course.deleteMany({ where: { instructorId: ids } }),
    db.aiUsageLog.deleteMany({ where: { userId: ids } }),
    db.quizAttempt.deleteMany({ where: { userId: ids } }),
    db.quiz.deleteMany({ where: owned }),
    db.flashcardDeck.deleteMany({ where: owned }),
    db.learningPath.deleteMany({ where: owned }),
    db.topic.deleteMany({ where: owned }),
    db.conversation.deleteMany({ where: owned }),
    db.note.deleteMany({ where: owned }),
    db.document.deleteMany({ where: owned }),
    db.tag.deleteMany({ where: owned }),
    db.learningSession.deleteMany({ where: { userId: ids } }),
    db.user.deleteMany({ where: { id: ids } }),
  ])
  const counts = await db.$transaction([
    db.user.count({ where: { id: ids } }),
    db.document.count({ where: owned }),
    db.aiUsageLog.count({ where: { userId: ids } }),
    db.quizAttempt.count({ where: { userId: ids } }),
    db.instructorApplication.count({ where: { applicantId: ids } }),
    db.enrollment.count({ where: { userId: ids } }),
    db.registrationRequest.count({ where: { email: { in: addresses } } }),
    db.adminAuditLog.count({ where: { targetId: ids } }),
    db.courseModerationLog.count({ where: { courseId } }),
    db.courseContentEvent.count({ where: { courseId } }),
    db.session.count({ where: { userId: ids } }),
  ])
  assert.ok(
    counts.every((n) => !n),
    'Scoped cleanup failed',
  )
}

export async function startStack(t, lane, manual) {
  const url = new URL(process.env.DATABASE_URL)
  assert.equal(process.env.NODE_ENV, 'test')
  assert.equal(process.env.BRAINSPACE_RUN_DB_TESTS, '1')
  assert.ok(
    ['postgresql:', 'postgres:'].includes(url.protocol) &&
      url.hostname === '127.0.0.1' &&
      url.port === '5434' &&
      url.username === 'brainspace_app' &&
      url.pathname === '/brainspace_test' &&
      !url.search &&
      !url.hash,
  )
  for (const [key, val] of Object.entries(process.env)) {
    if (
      /^(?:AI_API_KEY|GEMINI_API_KEY|GOOGLE_API_KEY|SMTP_.*|STORAGE_LOCAL_ROOT|AI_.*(?:ENABLED|CONFIRMED))$/i.test(
        key,
      ) &&
      val &&
      !['0', 'false'].includes(val)
    )
      throw Error('External configuration refused')
  }
  const db = createDatabase(url.href)
  const stop = [],
    addresses = [],
    codes = new Map()
  let root
  t.after(async () => {
    const failures = []
    for (const close of stop.reverse())
      try {
        await close()
      } catch (e) {
        console.warn('Drain failure', e.name, e.code)
        failures.push('drain')
      }
    codes.clear()
    try {
      if (addresses.length) await clean(db, addresses)
    } catch (e) {
      console.warn('Scoped cleanup failure', e.name, e.code)
      failures.push('rows')
    }
    await db.$disconnect()
    if (root) {
      await rm(root, { recursive: true, force: true })
      assert(!existsSync(root))
    }
    assert.deepEqual(failures, [])
    if (addresses.length)
      console.info('E07 PASS · scoped users, grants, sessions, audit rows and storage remaining=0')
  })
  const [guard] =
    await db.$queryRaw`SELECT current_database() AS db, current_user AS role, current_setting('server_version_num')::int/10000 AS major, EXISTS(SELECT FROM pg_extension WHERE extname='vector') AS vector, to_regclass('public.ia_one_open') IS NOT NULL AS ia, has_table_privilege(current_user,'instructor_applications','INSERT') AND has_table_privilege(current_user,'instructor_application_evidence','INSERT') AS grants`
  assert.deepEqual(guard, {
    db: 'brainspace_test',
    role: 'brainspace_app',
    major: 17,
    vector: true,
    ia: true,
    grants: true,
  })
  const port = manual ? 15561 : 15562,
    host = '127.0.0.1'
  const origin = 'http://' + host + ':' + port
  const config = readEnv({ NODE_ENV: 'test', CLIENT_URL: origin })
  const secret = randomBytes(32).toString('hex')
  const verifySession = createSessionVerifier(db, secret)
  root = await mkdtemp(join(tmpdir(), 'brainspace-e2e37-'))
  const storage = createLocalObjectStorage(join(root, 'private'))
  const external = provider()
  const ai = lane === 'MOCK' ? createAiService(external, createAiUsage(db), 30000) : undefined
  const indexer = createDocumentIndexer(db, ai)
  stop.push(() => indexer.stop())
  const mail = async (email, purpose, code) => {
    assert.ok(
      addresses.includes(email) && purpose === 'VERIFY_EMAIL',
      'Unexpected mail destination',
    )
    codes.set(email, code)
  }
  const app = createApp(config, {
    verifySession,
    accountRouter: createAccountRouter(db, secret, verifySession, config, mail, storage),
    courseRouter: createCourseRouter(db, verifySession),
    applicationRouter: createApplicationRouter(db, verifySession, storage),
    learningPathRouter: createLearningPathRouter(db, verifySession, ai),
    libraryRouter: createLibraryRouter(db, verifySession, storage, Date.now, indexer),
    tutorRouter: createTutorRouter(db, verifySession, ai),
    notesRouter: createNotesRouter(db, verifySession),
    analyticsRouter: createAnalyticsRouter(db, verifySession),
    attemptRouter: createAttemptRouter(db, verifySession),
    quizRouter: createQuizRouter(db, verifySession, secret, ai),
    flashcardRouter: createFlashcardRouter(db, verifySession, secret, ai),
  })
  const api = app.listen(0, host)
  await once(api, 'listening')
  const apiOrigin = 'http://' + host + ':' + api.address().port
  const endpoint = apiOrigin + '/api/v1'
  const outDir = join(root, 'dist')
  process.env.VITE_API_BASE_URL = endpoint
  const vite = {
    mode: 'production',
    envFile: false,
    logLevel: 'error',
    cacheDir: join(root, 'vite'),
    build: { outDir, emptyOutDir: false, sourcemap: false },
  }
  try {
    await build(vite)
    const ui = await preview({ ...vite, preview: { host, port, strictPort: true } })
    stop.push(() => ui.close())
  } finally {
    stop.push(() => new Promise((resolve, reject) => api.close((e) => (e ? reject(e) : resolve()))))
  }
  async function identity(displayName, role) {
    const email = 'e37-' + randomUUID() + '@example.test'
    const password = randomBytes(16).toString('hex') + 'Aa1!'
    assert.equal(await db.user.count({ where: { email } }), 0)
    addresses.push(email)
    const person = { email, password, displayName }
    if (role) {
      const row = await db.user.create({
        data: {
          email,
          passwordHash: await hash(password, 10),
          displayName,
          role,
          emailVerifiedAt: new Date(),
        },
        select: { id: true },
      })
      person.id = row.id
    }
    return person
  }
  function workers(person) {
    stop.unshift(async () => {
      await cleanEvidence(db, storage, Date.now(), person.id)
    })
    stop.unshift(startDocumentWorker(db, storage, person.id))
  }
  return {
    db,
    origin,
    apiOrigin,
    endpoint,
    codes,
    identity,
    workers,
    indexer,
    stats: external.state,
  }
}
