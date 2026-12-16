import { z } from 'zod'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { AppError } from '../../shared/app-error.js'
import { limits, quotaPolicy } from './ai-config.js'
import { AiError } from './ai-error.js'
import type { AiProvider, Dispatch, GenerationInput, ProviderResponse } from './ai-provider.js'
import type { AiOperation, AiUsage, DispatchGuard } from './ai-usage.service.js'
import { parseStructured, providerSchema } from './structured-output.js'

const requestKey = z.uuidv4().toLowerCase()
const text = (bytes: number) =>
  z
    .string()
    .max(bytes)
    .refine((value) => value.trim().length > 0 && Buffer.byteLength(value) <= bytes)
const generation = z.strictObject({
  requestKey,
  prompt: text(limits.promptBytes),
  context: z.array(text(limits.inputBytes)).max(limits.contextItems).default([]),
  maxOutputTokens: z.int().positive().max(limits.outputTokens).default(limits.outputTokens),
})
const embedding = z.strictObject({
  requestKey,
  inputs: z.array(text(limits.embeddingBytes)).min(1).max(limits.embeddingBatch),
})
const tokenCountSchema = z.int().nonnegative().max(2_147_483_647)
const versionSchema = z.string().regex(/^[a-zA-Z0-9._-]{1,128}$/)
type GenerateRequest = z.input<typeof generation>
type EmbedRequest = z.input<typeof embedding>

export interface AiResult<T> {
  value: T
  tokenCount: number | null
  modelVersion: string | null
}

type ProviderCall<T> = (signal: AbortSignal, dispatch: Dispatch) => Promise<ProviderResponse<T>>

async function execute<T>(
  call: ProviderCall<T>,
  markDispatched: () => Promise<void>,
  timeoutMs: number,
) {
  const controller = new AbortController()
  let timer: NodeJS.Timeout | undefined
  let rejectDeadline!: (error: AiError) => void
  const deadline = new Promise<never>((_, reject) => {
    rejectDeadline = reject
  })
  function arm(ms: number, reason: 'RESERVATION_EXPIRED' | 'PROVIDER_TIMEOUT') {
    timer = setTimeout(() => {
      rejectDeadline(new AiError(reason))
      controller.abort()
    }, ms)
  }

  let started = false
  let dispatched = false
  let refusal: unknown
  const dispatch: Dispatch = async (send) => {
    if (started || controller.signal.aborted) throw new AiError('DUPLICATE_REQUEST')
    started = true
    // Bound the DB decision by its transaction timeout. The DB also checks the reservation age.
    clearTimeout(timer)
    try {
      await markDispatched()
    } catch (error) {
      refusal = error
      throw error
    }
    dispatched = true
    arm(timeoutMs, 'PROVIDER_TIMEOUT')
    return send()
  }

  arm(quotaPolicy.expiryMs, 'RESERVATION_EXPIRED')
  try {
    const response = await Promise.race([call(controller.signal, dispatch), deadline])
    if (!dispatched) throw new AiError('INVALID_PROVIDER_RESPONSE')
    return response
  } catch (error) {
    // A transport library may wrap an authorization or quota refusal.
    if (refusal instanceof AppError) throw refusal
    throw new AiError(error instanceof AiError ? error.reason : 'PROVIDER_UNAVAILABLE')
  } finally {
    clearTimeout(timer)
    if (!started) controller.abort()
  }
}

function prepare(request: GenerateRequest, schema?: z.ZodObject) {
  const parsed = generation.safeParse(request)
  if (!parsed.success) throw new AiError('INVALID_INPUT')
  const { requestKey, ...data } = parsed.data
  const input: GenerationInput = { ...data, ...(schema && { jsonSchema: providerSchema(schema) }) }
  if (Buffer.byteLength(JSON.stringify(input)) > limits.inputBytes)
    throw new AiError('INVALID_INPUT')
  return { requestKey, input }
}

export function createAiService(provider: AiProvider, usage: AiUsage, timeoutMs: number) {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > quotaPolicy.timeoutMs)
    throw new AiError('AI_CONFIGURATION_ERROR')
  const vector = z
    .array(z.number())
    .length(provider.metadata.dimension)
    .refine((values) => {
      const norm = Math.hypot(...values)
      return Number.isFinite(norm) && norm > 0
    })

  async function run<T, R>(
    identity: AuthIdentity,
    operation: AiOperation,
    key: string,
    call: ProviderCall<T>,
    validate: (value: T, outputTokens: number | undefined) => R,
    guard?: DispatchGuard,
  ): Promise<AiResult<R>> {
    const actor = { ...identity }
    const id = await usage.reserve(actor, operation, key)
    let dispatched = false
    let tokenCount: number | null = null
    let result: AiResult<R>
    let stage: 'TOKEN_COUNT' | 'MODEL_VERSION' | 'OUTPUT_TOKENS' | 'OUTPUT' | undefined
    try {
      const response = await execute(
        call,
        async () => {
          if (guard) await usage.dispatch(actor, id, guard)
          else await usage.dispatch(actor, id)
          dispatched = true
        },
        timeoutMs,
      )
      if (response.tokenCount !== undefined) {
        stage = 'TOKEN_COUNT'
        tokenCount = tokenCountSchema.parse(response.tokenCount)
        stage = undefined
      }
      if (response.value === undefined) throw new AiError('INVALID_PROVIDER_RESPONSE')
      stage = 'MODEL_VERSION'
      const modelVersion =
        response.modelVersion === undefined ? null : versionSchema.parse(response.modelVersion)
      stage = 'OUTPUT_TOKENS'
      const outputTokens = tokenCountSchema.optional().parse(response.outputTokens)
      if (tokenCount !== null && outputTokens !== undefined && outputTokens > tokenCount)
        throw new AiError('INVALID_PROVIDER_RESPONSE')
      stage = 'OUTPUT'
      result = { value: validate(response.value, outputTokens), tokenCount, modelVersion }
    } catch (error) {
      if (dispatched) await usage.finish(id, 'FAILED', tokenCount)
      else await usage.cancel(id)
      if (
        operation === 'GENERATE_STRUCTURED' &&
        stage &&
        (error instanceof z.ZodError ||
          (error instanceof AiError && error.reason === 'INVALID_PROVIDER_RESPONSE'))
      )
        console.warn(JSON.stringify({ event: 'ai_response_rejected', operation, stage }))
      throw error instanceof AppError ? error : new AiError('INVALID_PROVIDER_RESPONSE')
    }
    // If finalization is uncertain, withhold the result and never overwrite a possible SUCCESS.
    await usage.finish(id, 'SUCCESS', tokenCount)
    return result
  }

  function generate<T>(
    identity: AuthIdentity,
    request: GenerateRequest,
    parse: (text: string) => T,
    schema?: z.ZodObject,
    guard?: DispatchGuard,
  ) {
    const { requestKey, input } = prepare(request, schema)
    return run(
      identity,
      schema ? 'GENERATE_STRUCTURED' : 'GENERATE_TEXT',
      requestKey,
      (signal, dispatch) => provider.generate(input, signal, dispatch),
      (value, outputTokens) => {
        if (outputTokens !== undefined && outputTokens > input.maxOutputTokens)
          throw new AiError('INVALID_PROVIDER_RESPONSE')
        return parse(text(limits.outputBytes).parse(value))
      },
      guard,
    )
  }

  return {
    metadata: provider.metadata,
    async generateText(identity: AuthIdentity, request: GenerateRequest) {
      return generate(identity, request, (value) => value)
    },
    async generateStructured<T extends z.ZodObject>(
      identity: AuthIdentity,
      request: GenerateRequest,
      schema: T,
      guard?: DispatchGuard,
    ) {
      return generate(identity, request, (value) => parseStructured(value, schema), schema, guard)
    },
    async embed(identity: AuthIdentity, request: EmbedRequest, guard?: DispatchGuard) {
      const parsed = embedding.safeParse(request)
      if (!parsed.success) throw new AiError('INVALID_INPUT')
      const { requestKey, inputs } = parsed.data
      const batch = z.array(vector).length(inputs.length)
      return run(
        identity,
        'EMBED',
        requestKey,
        (signal, dispatch) => provider.embed(inputs, signal, dispatch),
        (value) => batch.parse(value),
        guard,
      )
    },
  }
}

export type AiService = ReturnType<typeof createAiService>
