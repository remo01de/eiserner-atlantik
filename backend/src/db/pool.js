import pg from 'pg'
import { readFile } from 'node:fs/promises'

// BIGINT (total_brt) als Zahl statt als String liefern – Werte bleiben weit unter 2^53.
pg.types.setTypeParser(20, (v) => Number(v))

export function createPool(connectionString = process.env.DATABASE_URL) {
  return new pg.Pool({ connectionString, max: 10 })
}

/** Schema einspielen; wartet, bis die Datenbank erreichbar ist (Docker-Start). */
export async function initSchema(pool, { retries = 30, delayMs = 1000, log = console } = {}) {
  const sql = await readFile(new URL('./schema.sql', import.meta.url), 'utf8')
  for (let attempt = 1; ; attempt++) {
    try {
      await pool.query(sql)
      return
    } catch (err) {
      if (attempt >= retries) throw err
      log.warn?.(`Datenbank nicht erreichbar (${err.code ?? err.message}) – neuer Versuch ${attempt}/${retries}`)
      await new Promise((r) => setTimeout(r, delayMs))
    }
  }
}
