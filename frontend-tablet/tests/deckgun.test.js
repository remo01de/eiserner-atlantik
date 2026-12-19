import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useGameStore } from '../src/stores/gameStore.js'
import { GameLoop } from '../src/engine/GameLoop.js'
import { bearingDeg, distanceNm, movePosition } from '../src/utils/geo.js'
import { shipPose } from '../src/engine/shipPositions.js'
import { GUN, resolveImpact } from '../src/engine/DeckGun.js'

const from = { lat: 50, lon: -20 }

/** Ein Schiff `rangeM` nördlich, Kurs Ost (Breitseite zum Geschütz). */
function broadside(rangeM, type = 'Stückgutfrachter', brt = 5000) {
  const p = movePosition(from.lat, from.lon, 0, rangeM / 1852)
  return [{ entity: { kind: 'independent' }, ship: { id: 's1', type, brt, state: 'damaged' }, pose: { lat: p.lat, lon: p.lon, course: 90, speed: 8 } }]
}

describe('Ballistik des Deckgeschützes', () => {
  it('Granate auf richtiger Entfernung trifft die Breitseite', () => {
    expect(resolveImpact(from, 0, 2000, broadside(2000)).hit).toBeTruthy()
  })
  it('zu kurz eingestellt: Aufschlag vor dem Ziel, mit Korrekturangabe', () => {
    const r = resolveImpact(from, 0, 1700, broadside(2000))
    expect(r.hit).toBeNull()
    expect(r.spot.text).toMatch(/^kurz, ca\. \d+ m$/)
  })
  it('etwas zu weit trifft trotzdem die Aufbauten (fallende Flugbahn)', () => {
    expect(resolveImpact(from, 0, 2250, broadside(2000)).hit).toBeTruthy()
  })
  it('deutlich zu weit: Granate geht über das Ziel', () => {
    expect(resolveImpact(from, 0, 2800, broadside(2000)).spot.text).toMatch(/^weit/)
  })
  it('seitlich daneben wird als links/rechts gemeldet', () => {
    expect(resolveImpact(from, 5, 2000, broadside(2000)).spot.text).toContain('rechts vorbei')
    expect(resolveImpact(from, 355, 2000, broadside(2000)).spot.text).toContain('links vorbei')
  })
  it('flache Korvette: Granate fliegt bei gleicher Überschreitung eher drüber', () => {
    // Bei 2 km fällt die Granate mit ~1,8°: 400 m zu weit trifft noch die ~15 m hohen Aufbauten
    // eines Frachters, aber nicht mehr eine ~11 m hohe Korvette.
    expect(resolveImpact(from, 0, 2400, broadside(2000)).hit).toBeTruthy()
    expect(resolveImpact(from, 0, 2400, broadside(2000, 'Korvette', 925)).hit).toBeNull()
  })
})

describe('Deckgeschütz im Spiel', () => {
  let store, loop
  beforeEach(() => {
    setActivePinia(createPinia())
    store = useGameStore()
    loop = new GameLoop(store)
    loop.advance(10)
    store.weather.waveHeightMeters = 1.2
    store.weather.windSpeedKnots = 10
  })
  afterEach(() => vi.restoreAllMocks())

  /** advance() bricht bei neuen Kontakten den Rest des Schritts ab (Zeitraffer-Stopp) – hier bis zum Ziel vorrücken. */
  function wait(seconds) {
    const until = store.campaign.worldTimeMs + seconds * 1000
    while (store.campaign.worldTimeMs < until && !store.campaign.gameOver) loop.advance((until - store.campaign.worldTimeMs) / 1000)
  }

  function setupTarget({ brt = 3000 } = {}) {
    const u = store.uboat
    Object.assign(u, { heading: 90, targetHeading: 90 })
    store.setTelegraph('stop')
    u.speedKnots = 0
    const e = store.entities.find((x) => x.kind === 'independent')
    const p = movePosition(u.lat, u.lon, 90, 2000 / 1852)
    Object.assign(e, {
      lat: p.lat, lon: p.lon, course: 0, baseCourse: 0, formationHeading: 0, speed: 0.01,
      waypoints: [[p.lat + 5, p.lon]], wpIndex: 0, zigzagOffset: 0, nextZigzagMs: Number.MAX_SAFE_INTEGER,
    })
    Object.assign(e.ships[0], { type: 'Kleiner Frachter', brt })
    for (const other of store.entities) if (other !== e) other.lat -= 10
    store.optics.gunYaw = 0
    store.setGunRange(2000)
    return e
  }

  it('Bedienung braucht 45 s; vorher kein Schuss', () => {
    expect(store.fireDeckGun().ok).toBe(false)
    store.manDeckGun()
    wait(30)
    expect(store.uboat.deckGun.manned).toBe(false)
    expect(store.fireDeckGun().ok).toBe(false)
    wait(20)
    expect(store.uboat.deckGun.manned).toBe(true)
  })

  it('bei schwerer See nicht besetzbar', () => {
    store.weather.waveHeightMeters = GUN.maxWaveHeight + 0.5
    expect(store.manDeckGun().ok).toBe(false)
  })

  it('Feuergeschwindigkeit und Munition', () => {
    store.manDeckGun()
    wait(50)
    expect(store.fireDeckGun().ok).toBe(true)
    expect(store.fireDeckGun().ok).toBe(false) // lädt noch
    expect(store.uboat.deckGun.ammo).toBe(GUN.rounds - 1)
    wait(6)
    expect(store.fireDeckGun().ok).toBe(true)
  })

  it('Turm verdeckt das Schussfeld achteraus', () => {
    store.manDeckGun()
    wait(50)
    store.optics.gunYaw = 175
    expect(store.fireDeckGun().ok).toBe(false)
  })

  it('Beschuss versenkt einen kleinen Frachter', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5) // keine Streuung, feste Wirkung
    setupTarget()
    store.manDeckGun()
    wait(50)
    const target = store.entities.find((x) => x.kind === 'independent')
    let shots = 0
    while (shots < 30 && !store.logbook.some((l) => /sinkt nach/.test(l.text))) {
      // nachrichten wie der Richtschütze: Peilung und Entfernung auf das (abdrehende) Ziel
      const pose = shipPose(target, target.ships[0])
      store.optics.gunYaw = bearingDeg(store.uboat.lat, store.uboat.lon, pose.lat, pose.lon) - store.uboat.heading
      store.setGunRange(distanceNm(store.uboat.lat, store.uboat.lon, pose.lat, pose.lon) * 1852)
      expect(store.fireDeckGun().ok).toBe(true)
      shots++
      wait(6)
    }
    expect(store.logbook.some((l) => l.text.startsWith('Treffer! Granate sitzt'))).toBe(true)
    expect(shots).toBeGreaterThanOrEqual(6)
    expect(shots).toBeLessThanOrEqual(12)
    wait(20 * 60)
    expect(store.sunkLog.length).toBe(1)
    expect(store.uboat.deckGun.ammo).toBe(GUN.rounds - shots)
  })

  it('Alarmtauchen mit Bedienung an Deck verzögert das Tauchen um 15 s', () => {
    store.manDeckGun()
    wait(50)
    store.alarmDive()
    expect(store.uboat.deckGun.manned).toBe(false)
    wait(10)
    expect(store.uboat.depthMeters).toBe(0)
    wait(30)
    expect(store.uboat.depthMeters).toBeGreaterThan(10)
  })

  it('Mündungsfeuer alarmiert die Bewacher eines nahen Geleitzugs', () => {
    const c = store.entities.find((e) => e.kind === 'convoy')
    const p = movePosition(c.lat, c.lon, c.course + 90, 5)
    Object.assign(store.uboat, { lat: p.lat, lon: p.lon })
    store.manDeckGun()
    wait(50)
    store.fireDeckGun()
    wait(5)
    expect(c.lastAttack?.gunfire).toBe(true)
    expect(c.escorts.some((e) => e.aiState === 'INVESTIGATE')).toBe(true)
  })

  it('Spielstand ohne Geschützdaten (vor dem Update) wird nachgerüstet', () => {
    const snap = JSON.parse(JSON.stringify(store.$state))
    delete snap.uboat.deckGun
    store.applyState(snap)
    expect(store.uboat.deckGun.ammo).toBe(GUN.rounds)
  })
})
