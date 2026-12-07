import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { getHealth } from './health.api'

describe('Health API contract', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000/api/v1')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('accepts the agreed backend health response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json({
          success: true,
          data: {
            status: 'ok',
            service: 'brainspace-api',
          },
        }),
      ),
    )

    await expect(getHealth()).resolves.toEqual({
      status: 'ok',
      service: 'brainspace-api',
    })
  })

  it('rejects an incompatible health response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json({
          success: true,
          data: {
            status: 'unknown',
          },
        }),
      ),
    )

    await expect(getHealth()).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    })
  })
})
