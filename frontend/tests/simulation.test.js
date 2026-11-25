import { describe, it, expect, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useGameStore } from '../src/stores/gameStore.js'
import { GameLoop } from '../src/engine/GameLoop.js'

const HOUR = 3600

describe('Simulation (headless)', () => {
  let store
  let loop
  beforeEach(() => {
    setActivePinia(createPinia())
    store = useGameStore()
    loop = new GameLoop(store)
  })

  it('initialisiert Geleitzug, Einzelfahrer und Operationsbefehl', () => {
    loop.advance(10)
    expect(store.entities.filter((e) => e.kind === 'convoy').length).toBe(1)
    expect(store.entities.filter((e) => e.kind === 'independent').length).toBe(2)
    expect(store.radioLog.some((m) => m.plainText.includes('Angriffsraum'))).toBe(true)
    const convoy = store.entities.find((e) => e.kind === 'convoy')
    expect(convoy.ships.length).toBeGreaterThanOrEqual(6)
    expect(convoy.escorts.length).toBeGreaterThanOrEqual(2)
  })

  it('Überwasserfahrt verbraucht Diesel und bewegt das Boot', () => {
    const start = { lat: store.uboat.lat, lon: store.uboat.lon, diesel: store.uboat.dieselPercent }
    loop.advance(10 * HOUR)
    expect(store.uboat.dieselPercent).toBeLessThan(start.diesel)
    // ~10 kn × 10 h ≈ 100 sm
    const moved = Math.hypot((store.uboat.lat - start.lat) * 60, (store.uboat.lon - start.lon) * 60 * Math.cos((start.lat * Math.PI) / 180))
    expect(moved).toBeGreaterThan(90)
    expect(moved).toBeLessThan(105)
  })

  it('Tauchfahrt verbraucht Batterie, Hydrophon aktiv bei Schleichfahrt', () => {
    store.orderDepth(40)
    store.setTelegraph('schleich')
    loop.advance(2 * HOUR)
    expect(store.uboat.depthMeters).toBe(40)
    expect(store.uboat.speedKnots).toBeCloseTo(2.5, 1)
    expect(store.uboat.batteryPercent).toBeLessThan(100)
    expect(store.environment.hydrophoneActive).toBe(true)
  })

  it('Alarmtauchen erreicht 40 m in unter einer Minute', () => {
    store.alarmDive()
    loop.advance(35)
    expect(store.uboat.depthMeters).toBeGreaterThanOrEqual(40)
  })

  it('unterhalb 160 m entstehen Druckschäden bis zum Verlust', () => {
    store.orderDepth(230)
    loop.advance(3 * HOUR)
    expect(store.uboat.hullIntegrity).toBe(0)
    expect(store.campaign.gameOver).not.toBeNull()
  })

  it('zeichnet die gefahrene Kurslinie auf (Regression: negative Zeitstempel 1941)', () => {
    loop.advance(2 * HOUR)
    expect(store.uboat.track.length).toBeGreaterThanOrEqual(7)
  })

  it('Wegpunkt-Autopilot steuert zum Ziel', () => {
    store.addWaypoint(store.uboat.lat + 0.5, store.uboat.lon) // 30 sm nördlich
    store.setTelegraph('ak')
    loop.advance(3 * HOUR)
    expect(store.uboat.waypoints.length).toBe(0)
  })

  it('läuft 4 Spieltage stabil und erzeugt Kontakte und Funksprüche', () => {
    // Boot direkt vor den Geleitzug setzen, um eine Sichtung zu provozieren
    loop.advance(10)
    const convoy = store.entities.find((e) => e.kind === 'convoy')
    store.uboat.lat = convoy.lat + 0.02 // 1,2 sm – Start ist nachts (Sicht ~2,8 sm)
    store.uboat.lon = convoy.lon
    store.campaign.timeScale = 500
    loop.advance(60)
    expect(store.contacts.length).toBeGreaterThan(0)
    expect(store.campaign.timeScale).toBe(1)

    // Weg vom Geleitzug, bevor die Bewacher das aufgetauchte Boot zusammenschießen
    store.uboat.lat += 3
    for (let i = 0; i < 96; i++) loop.advance(HOUR)
    expect(store.campaign.gameOver).toBeNull()
    expect(store.radioLog.length).toBeGreaterThan(2)
    expect(Number.isFinite(store.uboat.lat)).toBe(true)
    for (const e of store.entities) expect(Number.isFinite(e.lat)).toBe(true)
    // Spielstand muss JSON-sicher sein
    const roundTrip = JSON.parse(JSON.stringify(store.$state))
    expect(roundTrip.entities.length).toBe(store.entities.length)
  }, 30000)
})
