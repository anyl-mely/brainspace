import type { RequestHandler } from 'express'

import { getHealth } from './health.service.js'

export const getHealthController: RequestHandler = (_req, res) => {
  res.status(200).json({
    success: true,
    data: getHealth(),
  })
}
