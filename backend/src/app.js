import express from 'express'
import { createApiRouter, errorHandler } from './routes/api.js'

export function createApp(pool) {
  const app = express()
  app.disable('x-powered-by')
  app.use(express.json({ limit: '4mb' }))
  app.use('/api', createApiRouter(pool))
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Unbekannter Endpunkt' }))
  app.use(errorHandler)
  return app
}
