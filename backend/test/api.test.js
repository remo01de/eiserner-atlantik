import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { newDb, DataType } from 'pg-mem'
import { createApp } from '../src/app.js'
import { initSchema } from '../src/db/pool.js'

let app

beforeEach(async () => {
  const db = newDb()
  db.public.registerFunction({ name: 'gen_random_uuid', returns: DataType.uuid, implementation: randomUUID, impure: true })
  const { Pool } = db.adapters.createPg()
  const pool = new Pool()
  await initSchema(pool, { retries: 1 })
  app = createApp(pool)
})

const state = { campaign: { captainName: 'KptLt. Remo', patrolNumber: 1 }, uboat: { lat: 51.2, lon: -14.5 } }

test('Health-Check', async () => {
  const res = await request(app).get('/api/health')
  assert.equal(res.status, 200)
  assert.deepEqual(res.body, { ok: true })
})

test('Spielstand speichern und laden', async () => {
  const save = await request(app).post('/api/saves').send({ captainName: 'KptLt. Remo', patrolNumber: 1, marineGrid: 'BE 29', stateJson: state })
  assert.equal(save.status, 201)
  assert.ok(save.body.id)
  const load = await request(app).get('/api/saves/' + encodeURIComponent('KptLt. Remo'))
  assert.equal(load.status, 200)
  assert.deepEqual(load.body.stateJson, state)
  assert.equal(load.body.marineGrid, 'BE 29')
})

test('neuester Spielstand gewinnt, alte werden ausgedünnt', async () => {
  for (let i = 1; i <= 7; i++) {
    await request(app).post('/api/saves').send({ captainName: 'Kretschmer', patrolNumber: i, marineGrid: 'AM 11', stateJson: { n: i } })
    await new Promise((r) => setTimeout(r, 5))
  }
  const load = await request(app).get('/api/saves/Kretschmer')
  assert.equal(load.body.stateJson.n, 7)
})

test('unbekannter Kapitän → 404', async () => {
  const res = await request(app).get('/api/saves/Niemand')
  assert.equal(res.status, 404)
})

test('ungültige Eingaben → 400', async () => {
  assert.equal((await request(app).post('/api/saves').send({ patrolNumber: 1, stateJson: {} })).status, 400)
  assert.equal((await request(app).post('/api/saves').send({ captainName: 'A', patrolNumber: 0, stateJson: {} })).status, 400)
  assert.equal((await request(app).post('/api/saves').send({ captainName: 'A', patrolNumber: 1, stateJson: [] })).status, 400)
  assert.equal((await request(app).post('/api/saves').send({ captainName: 'x'.repeat(65), patrolNumber: 1, stateJson: {} })).status, 400)
  assert.equal((await request(app).post('/api/patrol/complete').send({ captainName: 'A', sunkShips: [{ name: 'X', type: 'Y', brt: -5 }] })).status, 400)
  const bad = await request(app).post('/api/saves').set('Content-Type', 'application/json').send('{kaputt')
  assert.equal(bad.status, 400)
})

test('Feindfahrt verbuchen und Bestenliste', async () => {
  const done = await request(app).post('/api/patrol/complete').send({
    captainName: 'KptLt. Remo',
    sunkShips: [
      { name: 'Empire Star', type: 'Tanker', brt: 8200, grid: 'AL 47' },
      { name: 'City of Hope', type: 'Stückgutfrachter', brt: 5100, grid: 'AL 48' },
    ],
  })
  assert.equal(done.status, 201)
  assert.equal(done.body.totalBrt, 13300)
  assert.equal(done.body.patrolsCompleted, 1)

  await request(app).post('/api/patrol/complete').send({ captainName: 'Prien', sunkShips: [{ name: 'Clan Glen', type: 'Frachter', brt: 20000, grid: 'AM 52' }] })
  await request(app).post('/api/patrol/complete').send({ captainName: 'KptLt. Remo', sunkShips: [] })

  const lb = await request(app).get('/api/leaderboard')
  assert.equal(lb.status, 200)
  assert.deepEqual(lb.body.map((r) => [r.rank, r.captainName, r.totalBrt, r.shipsSunk, r.patrolsCompleted]), [
    [1, 'Prien', 20000, 1, 1],
    [2, 'KptLt. Remo', 13300, 2, 2],
  ])
})

test('unbekannter Endpunkt → 404 JSON', async () => {
  const res = await request(app).get('/api/gibtsnicht')
  assert.equal(res.status, 404)
  assert.ok(res.body.error)
})
