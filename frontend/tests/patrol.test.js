import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useGameStore } from '../src/stores/gameStore.js'
import { GameLoop } from '../src/engine/GameLoop.js'

function jsonResponse(body, status = 200) {
  return { ok: status < 400, status, headers: { get: () => 'application/json' }, json: async () => body }
}

describe('Feindfahrt beenden', () => {
  let store, loop
  beforeEach(() => {
    setActivePinia(createPinia())
    store = useGameStore()
    loop = new GameLoop(store)
    loop.advance(10)
  })
  afterEach(() => vi.unstubAllGlobals())

  function sailIntoLorient() {
    Object.assign(store.uboat, { lat: 47.66, lon: -3.5, depthMeters: 0, targetDepthMeters: 0 })
  }

  it('Einlaufen nur aufgetaucht und in Stützpunktnähe möglich', () => {
    expect(store.nearbyBase).toBeNull()
    sailIntoLorient()
    expect(store.nearbyBase?.name).toBe('Lorient')
    store.uboat.depthMeters = 20
    expect(store.nearbyBase).toBeNull()
  })

  it('verbucht die Versenkungen beim Server und rüstet das Boot neu aus', async () => {
    const fetchMock = vi.fn(async (url, opts) => {
      expect(url).toBe('/api/patrol/complete')
      const body = JSON.parse(opts.body)
      expect(body.captainName).toBe('KptLt. Remo')
      expect(body.sunkShips).toEqual([{ name: 'Empire Star', type: 'Tanker', brt: 8200, grid: 'AL 47' }])
      return jsonResponse({ captainName: 'KptLt. Remo', totalBrt: 8200, patrolsCompleted: 1 }, 201)
    })
    vi.stubGlobal('fetch', fetchMock)
    store.sunkLog.push({ id: 'x', name: 'Empire Star', type: 'Tanker', brt: 8200, grid: 'AL 47', patrol: 1, timestamp: 0 })
    store.campaign.totalSunkBRT = 8200
    Object.assign(store.uboat, { dieselPercent: 12, hullIntegrity: 55, reserveTorpedoes: 0 })
    const before = store.campaign.worldTimeMs
    sailIntoLorient()

    const summary = await store.endPatrol()
    expect(summary.remote).toBe(true)
    expect(summary.brt).toBe(8200)
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(store.campaign.patrolNumber).toBe(2)
    expect(store.campaign.worldTimeMs - before).toBeGreaterThanOrEqual(21 * 86400000)
    expect(store.uboat.dieselPercent).toBe(100)
    expect(store.uboat.hullIntegrity).toBe(100)
    expect(store.uboat.reserveTorpedoes).toBe(9)
    expect(store.patrolSunk.length).toBe(0) // neue Fahrt, Liste beginnt leer
    expect(store.campaign.totalSunkBRT).toBe(8200) // Gesamtbilanz bleibt
    // Nächster Tick erzeugt neues Lagebild und Befehl
    loop.advance(10)
    expect(store.entities.some((e) => e.kind === 'convoy')).toBe(true)
    expect(store.radioLog.some((m) => m.plainText.includes('Angriffsraum'))).toBe(true)
  })

  it('ohne Server läuft das Spiel lokal weiter', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    sailIntoLorient()
    const summary = await store.endPatrol()
    expect(summary.remote).toBe(false)
    expect(summary.error).toBe('Kein Backend erreichbar')
    expect(store.ui.backend).toBe('offline')
    expect(store.campaign.patrolNumber).toBe(2)
  })
})
