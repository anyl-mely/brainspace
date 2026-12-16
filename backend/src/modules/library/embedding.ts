import { randomUUID } from 'node:crypto'
import { limits } from '../ai/ai-config.js'
import { AiError, type AiService } from '../ai/index.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import type { DispatchGuard } from '../ai/ai-usage.service.js'

export const MODEL = 'gemini-embedding-2'
export const FORMAT = 'gemini2-qa-v1'
const DIMENSION = 768

export function compatible(ai: AiService) {
  const { provider, embeddingModel, dimension, formatVersion } = ai.metadata
  return (
    provider === 'gemini' &&
    embeddingModel === MODEL &&
    dimension === DIMENSION &&
    formatVersion === FORMAT
  )
}

// gemini2-qa-v1 from spikes/rag-provider/src/embeddings/embedding-service.ts.
function checkedInput(input: string) {
  if (Buffer.byteLength(input) > limits.embeddingBytes || /[\p{Cs}\0]/u.test(input))
    throw new AiError('INVALID_INPUT')
  return input
}
export function documentInput(title: string, content: string) {
  if (!content.trim()) throw new AiError('INVALID_INPUT')
  return checkedInput(`title: ${title.trim() || 'none'} | text: ${content}`)
}
export function queryInput(question: string) {
  const text = question.trim()
  if (!text || text.length > 1000) throw new AiError('INVALID_INPUT')
  return checkedInput(`task: question answering | query: ${text}`)
}

// pgvector stores float4 components and accumulates squared norms in float4.
export function vectorLiteral(values: number[]) {
  if (values.length !== DIMENSION || !values.every(Number.isFinite))
    throw new AiError('INVALID_PROVIDER_RESPONSE')
  const floats = values.map(Math.fround)
  let squared = 0
  for (const x of floats) squared = Math.fround(squared + Math.fround(x * x))
  if (!Number.isFinite(squared) || squared <= 0) throw new AiError('INVALID_PROVIDER_RESPONSE')
  return JSON.stringify(floats)
}

export async function embedBatch(
  ai: AiService,
  actor: AuthIdentity,
  inputs: string[],
  guard: DispatchGuard,
  requestKey: string = randomUUID(),
) {
  if (!compatible(ai)) throw new AiError('AI_CONFIGURATION_ERROR')
  const { value } = await ai.embed(actor, { requestKey, inputs }, guard)
  if (value.length !== inputs.length) throw new AiError('INVALID_PROVIDER_RESPONSE')
  return value.map(vectorLiteral)
}
