import { describe, expect, it } from 'vitest'
import request from 'supertest'
import express from 'express'

import { createApp } from '../src/app.js'
import { readEnv } from '../src/config/env.js'
import { requestId } from '../src/middlewares/request-id.js'
import { errorHandler } from '../src/middlewares/error-handler.js'

const app = createApp(
  readEnv({
    NODE_ENV: 'test',
    PORT: '3000',
    CLIENT_URL: 'http://localhost:5173',
  }),
)

describe('Backend foundation', () => {
  it('returns the exact health response', async () => {
    const response = await request(app).get('/api/v1/health')

    expect(response.status).toBe(200)

    expect(response.body).toEqual({
      success: true,
      data: {
        status: 'ok',
        service: 'brainspace-api',
      },
    })

    expect(response.headers['x-request-id']).toMatch(/^[a-f0-9-]{36}$/)

    expect(response.headers['x-powered-by']).toBeUndefined()
  })

  it('generates unique server-side request IDs', async () => {
    const first = await request(app)
      .get('/api/v1/health')
      .set('X-Request-Id', 'untrusted-client-id')

    const second = await request(app).get('/api/v1/health')

    expect(first.headers['x-request-id']).not.toBe('untrusted-client-id')

    expect(first.headers['x-request-id']).not.toBe(second.headers['x-request-id'])
  })

  it('allows the configured frontend origin', async () => {
    const response = await request(app).get('/api/v1/health').set('Origin', 'http://localhost:5173')

    expect(response.status).toBe(200)

    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:5173')

    expect(response.headers['access-control-allow-credentials']).toBe('true')
  })

  it('rejects an unauthorized browser origin', async () => {
    const response = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'https://untrusted.example')

    expect(response.status).toBe(403)

    expect(response.body.error.code).toBe('FORBIDDEN')

    expect(response.headers['access-control-allow-origin']).toBeUndefined()
  })

  it('handles CORS preflight requests', async () => {
    const response = await request(app)
      .options('/api/v1/health')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'GET')
      .set('Access-Control-Request-Headers', 'Authorization')

    expect(response.status).toBe(204)

    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:5173')

    expect(response.text).toBe('')
  })

  it('returns a consistent 404 error', async () => {
    const response = await request(app).get('/api/v1/unknown')

    expect(response.status).toBe(404)

    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'NOT_FOUND',
        requestId: response.headers['x-request-id'],
      },
    })
  })

  it('rejects malformed JSON', async () => {
    const response = await request(app)
      .post('/api/v1/unknown')
      .set('Content-Type', 'application/json')
      .send('{"invalid":')

    expect(response.status).toBe(400)

    expect(response.body.error.code).toBe('VALIDATION_ERROR')
  })

  it('enforces the JSON body size limit', async () => {
    const response = await request(app)
      .post('/api/v1/unknown')
      .send({ value: 'a'.repeat(110 * 1024) })

    expect(response.status).toBe(413)

    expect(response.body.error.code).toBe('PAYLOAD_TOO_LARGE')
  })

  it('does not expose unexpected error details', async () => {
    const testApp = express()

    testApp.use(requestId)

    testApp.get('/failure', () => {
      throw new Error('sensitive-test-marker')
    })

    testApp.use(errorHandler)

    const response = await request(testApp).get('/failure')

    expect(response.status).toBe(500)

    expect(response.body.error.code).toBe('INTERNAL_ERROR')

    expect(response.text).not.toContain('sensitive-test-marker')

    expect(response.body.error).not.toHaveProperty('stack')
  })
})

describe('Environment validation', () => {
  it('loads valid development defaults', () => {
    expect(readEnv({})).toEqual({
      nodeEnv: 'development',
      port: 3000,
      clientOrigins: ['http://localhost:5173'],
    })
  })

  it('rejects invalid ports', () => {
    expect(() =>
      readEnv({
        PORT: 'invalid',
      }),
    ).toThrow()
  })

  it('accepts an upload cutoff only for local development', () => {
    const from = new Date(1000).toISOString()
    expect(readEnv({ DEV_DOCUMENT_PROCESSING_FROM: from }).documentProcessingFrom).toEqual(
      new Date(from),
    )
    expect(() => readEnv({ DEV_DOCUMENT_PROCESSING_FROM: 'invalid' })).toThrow()
    expect(() => readEnv({ NODE_ENV: 'test', DEV_DOCUMENT_PROCESSING_FROM: from })).toThrow()
    const production = { NODE_ENV: 'production', CLIENT_URL: 'https://example.com' }
    expect(readEnv(production).documentProcessingFrom).toBeUndefined()
    expect(() => readEnv({ ...production, DEV_DOCUMENT_PROCESSING_FROM: from })).toThrow()
  })

  it('requires a production frontend origin', () => {
    expect(() =>
      readEnv({
        NODE_ENV: 'production',
      }),
    ).toThrow()
  })

  it('requires HTTPS origins in production', () => {
    expect(() =>
      readEnv({
        NODE_ENV: 'production',
        CLIENT_URL: 'http://example.com',
      }),
    ).toThrow()
  })
})
