import { createApp } from './app.js'
import { createPool, initSchema } from './db/pool.js'

const PORT = Number(process.env.PORT ?? 3080)
const pool = createPool()

await initSchema(pool)
const server = createApp(pool).listen(PORT, () => console.log(`Eiserner Atlantik API auf Port ${PORT}`))

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    server.close(() => pool.end().then(() => process.exit(0)))
  })
}
