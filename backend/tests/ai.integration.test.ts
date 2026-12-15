import { randomUUID } from 'node:crypto'
import express from 'express'
import http from 'supertest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { createDatabase, type Database } from '../src/database/client.js'
import { errorHandler } from '../src/middlewares/error-handler.js'
import { createSharedAiService, AiError } from '../src/modules/ai/index.js'
import { createAiService } from '../src/modules/ai/ai.service.js'
import { createAiUsage } from '../src/modules/ai/ai-usage.service.js'
import type { AiProvider } from '../src/modules/ai/ai-provider.js'
import type { AuthIdentity } from '../src/modules/auth/auth.middleware.js'

let db: Database
let other: Database
const users: string[] = []
const request = () => ({ requestKey: randomUUID(), prompt: 'Synthetic example' })
const schema = z.strictObject({ ok: z.boolean() })

async function session(role: AuthIdentity['role'] = 'STUDENT'): Promise<AuthIdentity> {
  const sessionId = randomUUID()
  const { id } = await db.user.create({
    data: {
      email: randomUUID() + '@example.test',
      emailVerifiedAt: new Date(),
      displayName: 'AI fixture',
      passwordHash: randomUUID(),
      role,
      sessions: {
        create: {
          id: sessionId,
          refreshHash: randomUUID(),
          expiresAt: new Date(Date.now() + 600_000),
        },
      },
    },
    select: { id: true },
  })
  users.push(id)
  return { id, role, sessionId }
}

function services(timeoutMs = 30_000) {
  const provider = {
    metadata: {
      provider: 'mock',
      generationModel: 'g',
      embeddingModel: 'e',
      dimension: 2,
      formatVersion: 'mock-v1',
    },
    generate: vi
      .fn<() => ReturnType<AiProvider['generate']>>()
      .mockResolvedValue({ value: '{"ok":true}', tokenCount: 11 }),
    embed: vi
      .fn<() => ReturnType<AiProvider['embed']>>()
      .mockResolvedValue({ value: [[1, 2]], tokenCount: 4 }),
  }
  const adapter: AiProvider = {
    metadata: provider.metadata,
    generate: (_input, _signal, dispatch) => dispatch(provider.generate),
    embed: (_inputs, _signal, dispatch) => dispatch(provider.embed),
  }
  return {
    provider,
    adapter,
    first: createAiService(adapter, createAiUsage(db), timeoutMs),
    second: createAiService(adapter, createAiUsage(other), timeoutMs),
  }
}

async function databaseNow() {
  const [clock] = await db.$queryRaw<
    { now: Date }[]
  >`SELECT clock_timestamp()::timestamptz(3) AS now`
  return clock!.now
}

async function previousDispatches(user: AuthIdentity, count: number) {
  const now = await databaseNow()
  await db.aiUsageLog.createMany({
    data: Array.from({ length: count }, () => ({
      userId: user.id,
      operation: 'GENERATE_TEXT',
      status: 'SUCCESS' as const,
      requestKey: randomUUID(),
      createdAt: now,
      dispatchedAt: now,
    })),
  })
}

function record(id: string) {
  return other.aiUsageLog.findUniqueOrThrow({
    where: { id },
    select: { status: true, dispatchedAt: true, tokenCount: true },
  })
}

async function makeStale(id: string, dispatched: boolean) {
  const past = new Date((await databaseNow()).getTime() - 121_000)
  await db.aiUsageLog.update({
    where: { id },
    data: { createdAt: past, ...(dispatched && { dispatchedAt: past }) },
    select: { id: true },
  })
  return past
}

function rows(user: AuthIdentity) {
  return other.aiUsageLog.findMany({
    where: { userId: user.id },
    select: {
      status: true,
      operation: true,
      tokenCount: true,
      requestKey: true,
    },
  })
}

describe.skipIf(process.env.BRAINSPACE_RUN_DB_TESTS !== '1')(
  'AI usage on isolated PostgreSQL',
  () => {
    beforeAll(async () => {
      const url = new URL(process.env.DATABASE_URL ?? '')
      if (
        process.env.NODE_ENV !== 'test' ||
        !['postgresql:', 'postgres:'].includes(url.protocol) ||
        url.hostname !== '127.0.0.1' ||
        url.port !== '5434' ||
        url.pathname !== '/brainspace_test' ||
        url.username !== 'brainspace_app' ||
        url.search ||
        url.hash
      )
        throw new Error('Isolated test DB required')
      db = createDatabase(url.href)
      other = createDatabase(url.href)
      for (const client of [db, other]) {
        const [identity] = await client.$queryRaw<
          unknown[]
        >`SELECT current_database() AS db,current_user AS role`
        expect(identity).toEqual({ db: 'brainspace_test', role: 'brainspace_app' })
      }
    })

    afterAll(async () => {
      try {
        if (users.length)
          await db.$transaction([
            db.aiUsageLog.deleteMany({ where: { userId: { in: users } } }),
            db.user.deleteMany({ where: { id: { in: users } } }),
          ])
      } finally {
        await Promise.all([db?.$disconnect(), other?.$disconnect()])
      }
    })

    it('preserves the nullable historical marker and quota index on the migrated table', async () => {
      const columns = await db.$queryRaw<unknown[]>`
        SELECT data_type, is_nullable, datetime_precision, column_default
        FROM information_schema.columns
        WHERE table_schema='public' AND table_name='ai_usage_logs' AND column_name='dispatched_at'`
      expect(columns).toEqual([
        {
          data_type: 'timestamp with time zone',
          is_nullable: 'YES',
          datetime_precision: 3,
          column_default: null,
        },
      ])
      const indexes = await db.$queryRaw<{ indexdef: string }[]>`
        SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='ai_usage_logs'
        AND indexname='ai_usage_logs_user_id_operation_dispatched_at_idx'`
      expect(indexes[0]?.indexdef).toContain('(user_id, operation, dispatched_at)')
      const user = await session()
      await previousDispatches(user, 19)
      const historical = await db.aiUsageLog.create({
        data: { userId: user.id, operation: 'GENERATE_TEXT', status: 'SUCCESS', tokenCount: 17 },
        select: { id: true },
      })
      await services().first.generateText(user, request())
      expect(await record(historical.id)).toEqual({
        status: 'SUCCESS',
        tokenCount: 17,
        dispatchedAt: null,
      })
    })

    it('returns HTTP 429 through the shared Express handler without a 21st dispatch', async () => {
      const user = await session()
      const { first, provider } = services()
      await previousDispatches(user, 19)
      await first.generateStructured(user, request(), schema)
      const app = express()
      // Test-only harness. No route is added to the application.
      app.post('/', async (_req, res) => {
        res.json(await first.generateText(user, request()))
      })
      app.use(errorHandler)
      const response = await http(app).post('/').expect(429)
      expect(response.body).toMatchObject({ success: false, error: { code: 'AI_QUOTA_EXCEEDED' } })
      expect(provider.generate).toHaveBeenCalledTimes(1)
      expect(await rows(user)).toHaveLength(20)
    })

    it('admits 20 mixed generations per user, rejects 21, and tracks embedding separately', async () => {
      const student = await session()
      const instructor = await session('INSTRUCTOR')
      const { first, second, provider } = services()
      const shared = request()
      await first.generateText(student, shared)
      for (let i = 1; i < 20; i++) await first.generateStructured(student, request(), schema)
      await expect(second.generateText(student, request())).rejects.toMatchObject({
        reason: 'QUOTA_EXCEEDED',
        code: 'AI_QUOTA_EXCEEDED',
        status: 429,
      })
      expect(provider.generate).toHaveBeenCalledTimes(20)
      await second.generateText(instructor, shared)
      await first.embed(student, { requestKey: shared.requestKey, inputs: ['example'] })
      const usage = await rows(student)
      expect(usage).toHaveLength(21)
      expect(usage.filter((row) => row.status === 'SUCCESS' && row.tokenCount === 11)).toHaveLength(
        20,
      )
      expect(usage).toContainEqual({
        status: 'SUCCESS',
        tokenCount: 4,
        operation: 'EMBED',
        requestKey: shared.requestKey,
      })
      expect(await rows(instructor)).toEqual([
        {
          status: 'SUCCESS',
          tokenCount: 11,
          operation: 'GENERATE_TEXT',
          requestKey: shared.requestKey,
        },
      ])
    }, 15000)

    it('serializes two dispatch transactions competing for slot 20 after both reserved', async () => {
      const user = await session()
      const { adapter, provider } = services()
      await previousDispatches(user, 19)
      let release!: () => void
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      let ready!: () => void
      const barrier = new Promise<void>((resolve) => {
        ready = resolve
      })
      let preparing = 0
      const original = adapter.generate
      adapter.generate = async (...args) => {
        if (++preparing === 2) ready()
        await barrier
        return original(...args)
      }
      provider.generate.mockImplementation(async () => {
        await gate
        return { value: '{"ok":true}', tokenCount: 17 }
      })
      const first = createAiService(adapter, createAiUsage(db), 30_000)
      const second = createAiService(adapter, createAiUsage(other), 30_000)
      const attempts = [
        first.generateText(user, request()),
        second.generateStructured(user, request(), schema),
      ]
      const results = Promise.allSettled(attempts)
      try {
        await expect(Promise.race(attempts)).rejects.toMatchObject({
          reason: 'QUOTA_EXCEEDED',
          status: 429,
        })
        const usage = await db.aiUsageLog.findMany({
          where: { userId: user.id },
          select: { status: true, dispatchedAt: true },
        })
        expect(usage).toHaveLength(21)
        expect(usage.filter((row) => row.dispatchedAt !== null)).toHaveLength(20)
        expect(
          usage.filter((row) => row.status === 'PENDING' && row.dispatchedAt !== null),
        ).toHaveLength(1)
        expect(
          usage.filter((row) => row.status === 'FAILED' && row.dispatchedAt === null),
        ).toHaveLength(1)
      } finally {
        release()
        await results
      }
      expect((await results).filter((r) => r.status === 'fulfilled')).toHaveLength(1)
      expect(provider.generate).toHaveBeenCalledTimes(1)
      expect((await rows(user)).filter((row) => row.status === 'SUCCESS')).toHaveLength(20)
    })

    it('uses dispatchedAt across UTC midnight, not createdAt, including FAILED at midnight', async () => {
      const user = await session()
      const start = await databaseNow()
      start.setUTCHours(0, 0, 0, 0)
      const yesterday = new Date(start.getTime() - 1)
      await previousDispatches(user, 18)
      await db.aiUsageLog.createMany({
        data: [yesterday, start, null].map((dispatchedAt) => ({
          userId: user.id,
          operation: 'GENERATE_STRUCTURED',
          status: 'FAILED' as const,
          createdAt: yesterday,
          dispatchedAt,
          requestKey: randomUUID(),
        })),
      })
      const { first } = services()
      await first.generateText(user, request())
      await expect(first.generateText(user, request())).rejects.toMatchObject({
        reason: 'QUOTA_EXCEEDED',
      })
    })

    it('blocks concurrent duplicate keys and repeat attempts after completion, scoped by operation', async () => {
      const user = await session()
      const { first, second, provider } = services()
      const input = request()
      const pair = await Promise.allSettled([
        first.generateText(user, input),
        second.generateText(user, { ...input, requestKey: input.requestKey.toUpperCase() }),
      ])
      expect(pair.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
      expect(pair).toContainEqual(
        expect.objectContaining({
          status: 'rejected',
          reason: expect.objectContaining({ reason: 'DUPLICATE_REQUEST', status: 409 }),
        }),
      )
      await expect(first.generateText(user, input)).rejects.toMatchObject({
        reason: 'DUPLICATE_REQUEST',
      })
      expect(provider.generate).toHaveBeenCalledTimes(1)
      await second.generateStructured(user, input, schema)
      expect(await rows(user)).toHaveLength(2)
    })

    it('limits simultaneous operations across pools and users independently; handles stale reservations', async () => {
      const user = await session()
      const peer = await session()
      const usage = createAiUsage(db)
      const remote = createAiUsage(other)
      const key = randomUUID()
      const [id, embedding] = await Promise.all([
        usage.reserve(user, 'GENERATE_TEXT', key),
        remote.reserve(user, 'EMBED', randomUUID()),
      ])
      await expect(remote.reserve(user, 'GENERATE_TEXT', key)).rejects.toMatchObject({
        reason: 'DUPLICATE_REQUEST',
      })
      await expect(remote.reserve(user, 'GENERATE_STRUCTURED', randomUUID())).rejects.toMatchObject(
        { status: 429, reason: 'CONCURRENCY_LIMIT' },
      )
      const peerId = await remote.reserve(peer, 'GENERATE_TEXT', key)
      await remote.dispatch(peer, peerId)
      await remote.finish(peerId, 'SUCCESS', 5)
      await remote.dispatch(user, embedding)
      await db.aiUsageLog.update({
        where: { id },
        data: { createdAt: new Date(0) },
        select: { id: true },
      })
      const next = await remote.reserve(user, 'GENERATE_TEXT', randomUUID())
      await expect(usage.finish(id, 'SUCCESS', 9)).rejects.toMatchObject({
        reason: 'USAGE_UNAVAILABLE',
      })
      await usage.finish(embedding, 'SUCCESS', null)
      await usage.cancel(next)
      expect(await rows(user)).toContainEqual({
        requestKey: key,
        operation: 'GENERATE_TEXT',
        status: 'FAILED',
        tokenCount: null,
      })
    })

    it('records timeout, unknown failure and invalid structured output without refund or replay', async () => {
      const user = await session()
      const { first, provider } = services(25)
      const timeout = request()
      provider.generate
        .mockImplementationOnce(() => new Promise(() => {}))
        .mockRejectedValueOnce(new Error('private-provider-detail'))
        .mockResolvedValueOnce({ value: '{"ok":1}', tokenCount: 23 })
      await expect(first.generateText(user, timeout)).rejects.toMatchObject({
        reason: 'PROVIDER_TIMEOUT',
      })
      await expect(first.generateText(user, timeout)).rejects.toMatchObject({ status: 409 })
      await expect(first.generateText(user, request())).rejects.toMatchObject({
        reason: 'PROVIDER_UNAVAILABLE',
      })
      await expect(first.generateStructured(user, request(), schema)).rejects.toMatchObject({
        reason: 'INVALID_STRUCTURED_OUTPUT',
      })
      const usage = await rows(user)
      expect(usage).toHaveLength(3)
      expect(usage.every((row) => row.status === 'FAILED')).toBe(true)
      expect(usage.filter((row) => row.tokenCount === null)).toHaveLength(2)
      expect(usage).toContainEqual(
        expect.objectContaining({ operation: 'GENERATE_STRUCTURED', tokenCount: 23 }),
      )
      await previousDispatches(user, 17)
      const capped = createAiUsage(other)
      await expect(capped.reserve(user, 'GENERATE_TEXT', randomUUID())).rejects.toMatchObject({
        reason: 'QUOTA_EXCEEDED',
      })
      expect(provider.generate).toHaveBeenCalledTimes(3)
    })

    it('reserves the final slot twice without charging either reservation', async () => {
      const user = await session()
      await previousDispatches(user, 19)
      const usage = createAiUsage(db)
      const first = await usage.reserve(user, 'GENERATE_TEXT', randomUUID())
      const second = await usage.reserve(user, 'GENERATE_STRUCTURED', randomUUID())
      for (const id of [first, second]) {
        expect(await record(id)).toMatchObject({ status: 'PENDING', dispatchedAt: null })
        await expect(usage.finish(id, 'SUCCESS', 1)).rejects.toMatchObject({
          reason: 'USAGE_UNAVAILABLE',
        })
      }
      await usage.cancel(first)
      await usage.dispatch(user, second)
      await usage.finish(second, 'SUCCESS', 5)
      expect(await record(first)).toMatchObject({ status: 'FAILED', dispatchedAt: null })
      expect(await record(second)).toMatchObject({
        status: 'SUCCESS',
        dispatchedAt: expect.any(Date),
      })
    })

    it('ignores validation, configuration and internal failures before transport', async () => {
      const user = await session()
      await previousDispatches(user, 19)
      const { adapter, first, provider } = services()
      await expect(first.generateText(user, { ...request(), prompt: '  ' })).rejects.toMatchObject({
        status: 400,
      })
      await expect(first.generateStructured(user, request(), z.object({}))).rejects.toMatchObject({
        reason: 'AI_CONFIGURATION_ERROR',
      })
      expect(await rows(user)).toHaveLength(19)
      const original = adapter.generate
      for (const error of [new Error('internal failure'), new AiError('AI_CONFIGURATION_ERROR')]) {
        adapter.generate = async () => {
          throw error
        }
        await expect(first.generateText(user, request())).rejects.toBeInstanceOf(AiError)
      }
      expect(
        await db.aiUsageLog.count({
          where: { userId: user.id, status: 'FAILED', dispatchedAt: null },
        }),
      ).toBe(2)
      expect(provider.generate).not.toHaveBeenCalled()
      adapter.generate = original
      await first.generateText(user, request())
    })

    it('refuses an expired pre-dispatch reservation and releases its slot without charge', async () => {
      const user = await session()
      await previousDispatches(user, 19)
      const { adapter, first, provider } = services()
      const original = adapter.generate
      adapter.generate = async (...args) => {
        const row = await db.aiUsageLog.findFirstOrThrow({
          where: { userId: user.id, status: 'PENDING' },
          select: { id: true },
        })
        await makeStale(row.id, false)
        return original(...args)
      }
      await expect(first.generateText(user, request())).rejects.toMatchObject({
        reason: 'RESERVATION_EXPIRED',
      })
      expect(provider.generate).not.toHaveBeenCalled()
      expect(
        await db.aiUsageLog.count({
          where: { userId: user.id, status: 'FAILED', dispatchedAt: null },
        }),
      ).toBe(1)
      adapter.generate = original
      await first.generateText(user, request())
    })

    it('checks session revocation again at handoff and never sends the request', async () => {
      const user = await session()
      const { adapter, first, provider } = services()
      const original = adapter.generate
      adapter.generate = async (...args) => {
        await other.session.update({
          where: { id: user.sessionId },
          data: { revokedAt: new Date() },
          select: { id: true },
        })
        return original(...args)
      }
      await expect(first.generateText(user, request())).rejects.toMatchObject({ status: 401 })
      expect(provider.generate).not.toHaveBeenCalled()
      expect(
        await db.aiUsageLog.count({
          where: { userId: user.id, status: 'FAILED', dispatchedAt: null },
        }),
      ).toBe(1)
    })

    it.each(['success', 'timeout', 'provider error', 'invalid response'] as const)(
      'charges exactly once for post-dispatch %s',
      async (outcome) => {
        const user = await session()
        await previousDispatches(user, 19)
        const { first, provider } = services(100)
        const input = request()
        provider.generate.mockImplementationOnce(async () => {
          if (outcome === 'timeout') return new Promise(() => {})
          if (outcome === 'provider error') throw new Error('mock failure')
          return { value: outcome === 'success' ? 'ok' : undefined, tokenCount: 7 }
        })
        const result = first.generateText(user, input)
        if (outcome === 'success') await expect(result).resolves.toMatchObject({ value: 'ok' })
        else
          await expect(result).rejects.toMatchObject({
            reason:
              outcome === 'timeout'
                ? 'PROVIDER_TIMEOUT'
                : outcome === 'provider error'
                  ? 'PROVIDER_UNAVAILABLE'
                  : 'INVALID_PROVIDER_RESPONSE',
          })
        const row = await other.aiUsageLog.findFirstOrThrow({
          where: { userId: user.id, requestKey: input.requestKey },
          select: { id: true },
        })
        expect(await record(row.id)).toEqual({
          status: outcome === 'success' ? 'SUCCESS' : 'FAILED',
          dispatchedAt: expect.any(Date),
          tokenCount: ['success', 'invalid response'].includes(outcome) ? 7 : null,
        })
        await expect(first.generateText(user, input)).rejects.toMatchObject({
          reason: 'DUPLICATE_REQUEST',
        })
        await expect(first.generateStructured(user, request(), schema)).rejects.toMatchObject({
          reason: 'QUOTA_EXCEEDED',
        })
        expect(provider.generate).toHaveBeenCalledTimes(1)
      },
    )

    it('shares two active slots with embeddings without spending generation quota', async () => {
      const user = await session()
      await previousDispatches(user, 18)
      const first = createAiUsage(db)
      const second = createAiUsage(other)
      const generation = await first.reserve(user, 'GENERATE_TEXT', randomUUID())
      const embedding = await second.reserve(user, 'EMBED', randomUUID())
      await Promise.all([first.dispatch(user, generation), second.dispatch(user, embedding)])
      await expect(first.reserve(user, 'GENERATE_STRUCTURED', randomUUID())).rejects.toMatchObject({
        reason: 'CONCURRENCY_LIMIT',
      })
      await expect(second.reserve(user, 'EMBED', randomUUID())).rejects.toMatchObject({
        reason: 'CONCURRENCY_LIMIT',
      })
      await second.finish(embedding, 'SUCCESS', 4)
      expect(await record(embedding)).toEqual({
        status: 'SUCCESS',
        dispatchedAt: expect.any(Date),
        tokenCount: 4,
      })
      await services().first.generateText(user, request())
      await first.finish(generation, 'SUCCESS', 5)
    })

    it('allows only one marker for the same reservation across workers', async () => {
      const user = await session()
      const local = createAiUsage(db)
      const remote = createAiUsage(other)
      const id = await local.reserve(user, 'GENERATE_TEXT', randomUUID())
      const pair = await Promise.allSettled([local.dispatch(user, id), remote.dispatch(user, id)])
      expect(pair.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
      expect(pair).toContainEqual(
        expect.objectContaining({
          status: 'rejected',
          reason: expect.objectContaining({ reason: 'DUPLICATE_REQUEST' }),
        }),
      )
      const before = await record(id)
      await remote.cancel(id)
      expect(await record(id)).toEqual(before)
      await local.finish(id, 'SUCCESS', 12)
    })

    it.each([false, true])(
      'only one worker recovers an expired row, dispatched=%s',
      async (dispatched) => {
        const user = await session()
        const local = createAiUsage(db)
        const remote = createAiUsage(other)
        const id = await local.reserve(user, 'GENERATE_TEXT', randomUUID())
        if (dispatched) await local.dispatch(user, id)
        const past = await makeStale(id, dispatched)
        const counts = await Promise.all([local.recoverExpired(user), remote.recoverExpired(user)])
        expect(counts.sort()).toEqual([0, 1])
        expect(await record(id)).toEqual({
          status: 'FAILED',
          dispatchedAt: dispatched ? past : null,
          tokenCount: null,
        })
        await expect(remote.dispatch(user, id)).rejects.toMatchObject({
          reason: 'DUPLICATE_REQUEST',
        })
        await expect(remote.finish(id, 'SUCCESS', 3)).rejects.toMatchObject({
          reason: 'USAGE_UNAVAILABLE',
        })
        const a = await local.reserve(user, 'EMBED', randomUUID())
        const b = await remote.reserve(user, 'EMBED', randomUUID())
        await Promise.all([local.cancel(a), remote.cancel(b)])
      },
    )

    it('keeps a fresh dispatch active even if preparation started near expiry', async () => {
      const user = await session()
      const usage = createAiUsage(db)
      const id = await usage.reserve(user, 'GENERATE_TEXT', randomUUID())
      await usage.dispatch(user, id)
      await makeStale(id, false)
      expect(await usage.recoverExpired(user)).toBe(0)
      await usage.finish(id, 'SUCCESS', 8)
    })

    it('has one terminal writer when completion races recovery', async () => {
      const user = await session()
      const local = createAiUsage(db)
      const remote = createAiUsage(other)
      const id = await local.reserve(user, 'GENERATE_STRUCTURED', randomUUID())
      await local.dispatch(user, id)
      const past = await makeStale(id, true)
      const [completion, recovered] = await Promise.all([
        local.finish(id, 'SUCCESS', 16).then(
          () => true,
          (error: unknown) => {
            expect(error).toMatchObject({ reason: 'USAGE_UNAVAILABLE' })
            return false
          },
        ),
        remote.recoverExpired(user),
      ])
      expect(Number(completion) + recovered).toBe(1)
      const terminal = {
        status: completion ? 'SUCCESS' : 'FAILED',
        dispatchedAt: past,
        tokenCount: completion ? 16 : null,
      }
      expect(await record(id)).toEqual(terminal)
      expect(await remote.recoverExpired(user)).toBe(0)
      await expect(local.finish(id, 'FAILED', null)).rejects.toMatchObject({
        reason: 'USAGE_UNAVAILABLE',
      })
      expect(await record(id)).toEqual(terminal)
    })

    it('composes the service with PostgreSQL and the real SDK over a mock transport', async () => {
      const user = await session()
      const fetch = vi.fn(async () =>
        Response.json({
          candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"ok":true}' }] } }],
          usageMetadata: { totalTokenCount: 12 },
          modelVersion: 'mock-version',
        }),
      )
      vi.stubGlobal('fetch', fetch)
      try {
        const ai = createSharedAiService(db, {
          AI_API_KEY: 'fixture-only',
          AI_GEMINI_FREE_TIER_CONFIRMED: '1',
        })
        const input = request()
        await expect(ai.generateStructured(user, input, schema)).resolves.toEqual({
          value: { ok: true },
          tokenCount: 12,
          modelVersion: 'mock-version',
        })
        expect(fetch).toHaveBeenCalledTimes(1)
        expect(await rows(user)).toEqual([
          {
            requestKey: input.requestKey,
            operation: 'GENERATE_STRUCTURED',
            tokenCount: 12,
            status: 'SUCCESS',
          },
        ])
      } finally {
        vi.unstubAllGlobals()
      }
    })

    it('checks the stored user, role and live session before charging or calling the provider', async () => {
      const user = await session()
      const admin = await session('ADMIN')
      const { first, provider } = services()
      await expect(
        first.generateText({ id: user.id, role: user.role } as AuthIdentity, request()),
      ).rejects.toMatchObject({ status: 401 })
      await expect(first.generateText({ ...user, id: admin.id }, request())).rejects.toMatchObject({
        status: 401,
      })
      await expect(
        first.generateText({ ...admin, role: 'STUDENT' }, request()),
      ).rejects.toMatchObject({ status: 403 })
      await db.user.update({
        where: { id: user.id },
        data: { status: 'LOCKED' },
        select: { id: true },
      })
      await expect(first.generateText(user, request())).rejects.toMatchObject({ status: 401 })
      await db.user.update({
        where: { id: user.id },
        data: { status: 'ACTIVE', emailVerifiedAt: null },
        select: { id: true },
      })
      await expect(first.generateText(user, request())).rejects.toMatchObject({ status: 401 })
      await db.user.update({
        where: { id: user.id },
        data: { emailVerifiedAt: new Date() },
        select: { id: true },
      })
      await db.session.update({
        where: { id: user.sessionId },
        data: { revokedAt: new Date() },
        select: { id: true },
      })
      await expect(first.generateText(user, request())).rejects.toMatchObject({ status: 401 })
      expect(await rows(user)).toHaveLength(0)
      expect(await rows(admin)).toHaveLength(0)
      expect(provider.generate).not.toHaveBeenCalled()
    })
  },
)
