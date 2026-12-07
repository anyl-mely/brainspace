import { performance } from 'node:perf_hooks'

const apiKey = process.env.AI_API_KEY?.trim()
const provider = process.env.AI_PROVIDER
const aiModel = process.env.AI_MODEL
const embeddingModel = process.env.EMBEDDING_MODEL
const dimension = Number(process.env.EMBEDDING_DIMENSION)
const timeout = Number(process.env.AI_TIMEOUT_MS)

const baseUrl = 'https://generativelanguage.googleapis.com/v1beta'

if (
  provider !== 'gemini' ||
  !apiKey ||
  apiKey === 'YOUR_GEMINI_API_KEY' ||
  aiModel !== 'gemini-3.5-flash-lite' ||
  embeddingModel !== 'gemini-embedding-2' ||
  dimension !== 768 ||
  !Number.isInteger(timeout) ||
  timeout <= 0 ||
  timeout > 60000
) {
  console.error('FAIL: Invalid environment configuration.')
  process.exit(1)
}

async function request(endpoint, payload) {
  const startedAt = performance.now()

  let response
  let body

  try {
    response = await fetch(`${baseUrl}/${endpoint}`, {
      method: 'POST',

      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },

      body: JSON.stringify(payload),

      signal: AbortSignal.timeout(timeout),

      redirect: 'error',
    })

    body = await response.json()
  } catch (error) {
    const name = error instanceof Error ? error.name : 'UnknownError'

    throw new Error(`${endpoint}: ${name}`)
  }

  console.log({
    endpoint,
    httpStatus: response.status,
    latencyMs: Math.round(performance.now() - startedAt),
  })

  if (!response.ok) {
    const status = body?.error?.status

    const errorCode =
      typeof status === 'string' && /^[A-Z_]+$/.test(status) ? status : 'PROVIDER_ERROR'

    throw new Error(`${endpoint}: HTTP ${response.status} - ${errorCode}`)
  }

  return body
}

async function testEmbedding() {
  console.log('\n--- EMBEDDING API TEST ---')

  const response = await request(`models/${embeddingModel}:embedContent`, {
    content: {
      parts: [
        {
          text: 'React is a JavaScript library for building user interfaces.',
        },
      ],
    },

    outputDimensionality: dimension,
  })

  const values = response.embedding?.values

  if (
    !Array.isArray(values) ||
    values.length !== dimension ||
    !values.every(Number.isFinite) ||
    !values.some((value) => value !== 0)
  ) {
    throw new Error('Invalid embedding response')
  }

  console.log('Model:', embeddingModel)
  console.log('Expected dimension:', dimension)
  console.log('Actual dimension:', values.length)

  console.log('First five values:', values.slice(0, 5))

  console.log('Embedding API: PASS')
}

async function testGeneration() {
  console.log('\n--- GENERATION API TEST ---')

  const response = await request(`models/${aiModel}:generateContent`, {
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: 'Reply with exactly: BrainSpace AI is ready.',
          },
        ],
      },
    ],

    generationConfig: {
      maxOutputTokens: 512,
    },
  })

  const parts = response.candidates?.[0]?.content?.parts ?? []

  const text = parts
    .filter((part) => !part.thought)
    .map((part) => part.text ?? '')
    .join('')
    .trim()

  if (!text || !text.includes('BrainSpace AI is ready.')) {
    throw new Error('Unexpected generation response')
  }

  console.log('Model:', aiModel)
  console.log('Response:', text)
  console.log('Token usage:', response.usageMetadata ?? 'Unavailable')

  console.log('Generation API: PASS')
}

async function main() {
  console.log('BrainSpace RAG Provider Spike')
  console.log('Provider:', provider)

  await testEmbedding()

  await testGeneration()

  console.log('\nProvider Smoke Test: PASS')
}

main().catch((error) => {
  console.error(
    '\nProvider Smoke Test: FAIL -',
    error instanceof Error ? error.message : 'UnknownError',
  )

  process.exitCode = 1
})
