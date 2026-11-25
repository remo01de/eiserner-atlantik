// REST-API (PRD 7): Spielstände, Feindfahrt-Abschluss, Bestenliste.
import { Router } from 'express'

const MAX_NAME = 64

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function captainName(v) {
  if (typeof v !== 'string' || !v.trim()) throw new HttpError(400, 'captainName fehlt')
  const name = v.trim()
  if (name.length > MAX_NAME) throw new HttpError(400, `captainName ist länger als ${MAX_NAME} Zeichen`)
  return name
}

function text(v, field, max, fallback) {
  if (v == null || v === '') {
    if (fallback !== undefined) return fallback
    throw new HttpError(400, `${field} fehlt`)
  }
  return String(v).slice(0, max)
}

function int(v, field, { min = 0, max = 2 ** 31 - 1 } = {}) {
  const n = Number(v)
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${field} muss eine ganze Zahl ${min}–${max} sein`)
  return n
}

async function upsertCaptain(db, name) {
  const { rows } = await db.query(
    `INSERT INTO captains (name) VALUES ($1)
     ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
     RETURNING id, name, rank, total_brt, patrols_completed`,
    [name],
  )
  return rows[0]
}

async function inTransaction(pool, fn) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    client.release()
  }
}

const wrap = (fn) => (req, res, next) => fn(req, res).catch(next)

/** @param {import('pg').Pool} pool */
export function createApiRouter(pool) {
  const r = Router()

  r.get('/health', wrap(async (_req, res) => {
    await pool.query('SELECT 1')
    res.json({ ok: true })
  }))

  // Spielstand speichern
  r.post('/saves', wrap(async (req, res) => {
    const name = captainName(req.body?.captainName)
    const patrolNumber = int(req.body?.patrolNumber, 'patrolNumber', { min: 1, max: 10000 })
    const marineGrid = text(req.body?.marineGrid, 'marineGrid', 10, '–')
    const state = req.body?.stateJson
    if (!state || typeof state !== 'object' || Array.isArray(state)) throw new HttpError(400, 'stateJson muss ein Objekt sein')

    const saved = await inTransaction(pool, async (db) => {
      const captain = await upsertCaptain(db, name)
      const { rows } = await db.query(
        `INSERT INTO savegames (captain_id, patrol_number, marine_grid, state_json)
         VALUES ($1, $2, $3, $4) RETURNING id, updated_at`,
        [captain.id, patrolNumber, marineGrid, JSON.stringify(state)],
      )
      // Nur die letzten 5 Stände je Kapitän behalten
      await db.query(
        `DELETE FROM savegames WHERE captain_id = $1 AND id NOT IN (
           SELECT id FROM savegames WHERE captain_id = $1 ORDER BY updated_at DESC LIMIT 5)`,
        [captain.id],
      )
      return rows[0]
    })
    res.status(201).json({ id: saved.id, updatedAt: saved.updated_at })
  }))

  // Letzten Spielstand laden
  r.get('/saves/:captainName', wrap(async (req, res) => {
    const name = captainName(req.params.captainName)
    const { rows } = await pool.query(
      `SELECT s.id, s.state_json, s.updated_at, s.patrol_number, s.marine_grid
         FROM savegames s JOIN captains c ON c.id = s.captain_id
        WHERE c.name = $1
        ORDER BY s.updated_at DESC LIMIT 1`,
      [name],
    )
    if (!rows.length) throw new HttpError(404, 'Kein Spielstand für diesen Kapitän')
    const row = rows[0]
    const stateJson = typeof row.state_json === 'string' ? JSON.parse(row.state_json) : row.state_json
    res.json({ id: row.id, stateJson, updatedAt: row.updated_at, patrolNumber: row.patrol_number, marineGrid: row.marine_grid })
  }))

  // Feindfahrt verbuchen
  r.post('/patrol/complete', wrap(async (req, res) => {
    const name = captainName(req.body?.captainName)
    const ships = req.body?.sunkShips ?? []
    if (!Array.isArray(ships) || ships.length > 500) throw new HttpError(400, 'sunkShips muss eine Liste (≤ 500) sein')
    const clean = ships.map((s, i) => ({
      name: text(s?.name, `sunkShips[${i}].name`, 100),
      type: text(s?.type, `sunkShips[${i}].type`, 50),
      brt: int(s?.brt, `sunkShips[${i}].brt`, { min: 0, max: 100000 }),
      grid: text(s?.grid, `sunkShips[${i}].grid`, 10, '–'),
    }))
    const total = clean.reduce((sum, s) => sum + s.brt, 0)

    const captain = await inTransaction(pool, async (db) => {
      await upsertCaptain(db, name)
      for (const s of clean) {
        await db.query(
          `INSERT INTO sunk_ships_leaderboard (captain_name, ship_name, ship_type, brt, marine_grid)
           VALUES ($1, $2, $3, $4, $5)`,
          [name, s.name, s.type, s.brt, s.grid],
        )
      }
      const { rows } = await db.query(
        `UPDATE captains SET total_brt = total_brt + $2, patrols_completed = patrols_completed + 1
          WHERE name = $1 RETURNING name, rank, total_brt, patrols_completed`,
        [name, total],
      )
      return rows[0]
    })
    res.status(201).json({
      captainName: captain.name,
      rank: captain.rank,
      totalBrt: Number(captain.total_brt),
      patrolsCompleted: captain.patrols_completed,
      shipsRecorded: clean.length,
      patrolBrt: total,
    })
  }))

  // Top 20
  r.get('/leaderboard', wrap(async (_req, res) => {
    const { rows } = await pool.query(
      `SELECT c.name, c.total_brt, c.patrols_completed, COALESCE(s.cnt, 0) AS ships
         FROM captains c
         LEFT JOIN (SELECT captain_name, COUNT(*) AS cnt FROM sunk_ships_leaderboard GROUP BY captain_name) s
           ON s.captain_name = c.name
        ORDER BY c.total_brt DESC, c.name ASC
        LIMIT 20`,
    )
    res.json(rows.map((row, i) => ({
      rank: i + 1,
      captainName: row.name,
      totalBrt: Number(row.total_brt),
      shipsSunk: Number(row.ships),
      patrolsCompleted: row.patrols_completed,
    })))
  }))

  return r
}

/** Fehler als JSON; Details nur im Log. */
export function errorHandler(err, _req, res, _next) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message })
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Spielstand zu groß' })
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Ungültiges JSON' })
  console.error(err)
  res.status(500).json({ error: 'Interner Fehler' })
}
