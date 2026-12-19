import { describe, it, expect, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useGameStore } from '../src/stores/gameStore.js'
import { GameLoop } from '../src/engine/GameLoop.js'
import { movePosition, distanceNm } from '../src/utils/geo.js'
import { shipPose } from '../src/engine/shipPositions.js'
import { sendStatusReport } from '../src/engine/AiDirector.js'

const MIN = 60

function setup() {
  setActivePinia(createPinia())
  const store = useGameStore()
  const loop = new GameLoop(store)
  loop.advance(10)
  const convoy = store.entities.find((e) => e.kind === 'convoy')
  return { store, loop, convoy }
}

/** Boot `nm` Seemeilen querab vom Geleitzug platzieren. */
function placeBoat(store, convoy, nm, { depth = 0, hour = 13 } = {}) {
  const d = new Date(store.campaign.worldTimeMs)
  d.setUTCHours(hour, 0, 0, 0)
  store.campaign.worldTimeMs = d.getTime()
  store.weather.fogDensity = 0.05
  store.weather.waveHeightMeters = 1.2
  const p = movePosition(convoy.lat, convoy.lon, convoy.course + 90, nm)
  Object.assign(store.uboat, { lat: p.lat, lon: p.lon, heading: convoy.course, targetHeading: convoy.course })
  store.setTelegraph('stop')
  store.uboat.speedKnots = 0
  store.uboat.depthMeters = depth
  store.orderDepth(depth)
  store.uboat.periscopeRaised = false
}

describe('Geleitschutz-KI', () => {
  let store, loop, convoy
  beforeEach(() => ({ store, loop, convoy } = setup()))

  it('Torpedotreffer schickt Bewacher auf die Suche', () => {
    placeBoat(store, convoy, 2, { depth: 60 })
    convoy.lastAttack = { lat: store.uboat.lat, lon: store.uboat.lon, timeMs: store.campaign.worldTimeMs, wake: true }
    loop.advance(5)
    const hunting = convoy.escorts.filter((e) => e.aiState !== 'PATROL')
    expect(hunting.length).toBeGreaterThan(0)
    expect(hunting.every((e) => e.state === 'maneuver')).toBe(true)
  })

  it('ASDIC fasst ein getauchtes Boot, Wasserbomben beschädigen es', () => {
    placeBoat(store, convoy, 4, { depth: 50 })
    convoy.lastAttack = { lat: store.uboat.lat, lon: store.uboat.lon, timeMs: store.campaign.worldTimeMs, wake: true }
    let attacked = false
    let dropped = false
    for (let i = 0; i < 90 && !store.campaign.gameOver; i++) {
      loop.advance(MIN)
      if (convoy.escorts.some((e) => e.aiState === 'ATTACK')) attacked = true
      if (store.logbook.some((l) => l.text.startsWith('Wasserbomben!'))) dropped = true
      if (attacked && dropped && store.uboat.hullIntegrity < 100) break
    }
    expect(attacked).toBe(true)
    expect(dropped).toBe(true)
    expect(store.uboat.hullIntegrity).toBeLessThan(100)
  }, 30000)

  it('aufgetauchtes Boot wird am Tag aus der Nähe gesichtet und beschossen', () => {
    placeBoat(store, convoy, 1.2, { depth: 0 })
    let seen = false
    for (let i = 0; i < 30; i++) {
      loop.advance(20)
      if (store.logbook.some((l) => l.text.startsWith('Wir sind gesichtet'))) seen = true
      if (store.logbook.some((l) => /eröffnet das Feuer/.test(l.text))) break
    }
    expect(seen).toBe(true)
    expect(store.logbook.some((l) => /eröffnet das Feuer/.test(l.text))).toBe(true)
  })

  it('Funkspruch in der Nähe wird angepeilt (HF/DF)', () => {
    placeBoat(store, convoy, 15, { depth: 0, hour: 1 })
    sendStatusReport(store)
    loop.advance(5)
    expect(convoy.escorts.filter((e) => e.aiState === 'INVESTIGATE').length).toBeGreaterThan(0)
  })

  it('Bewacher kehren nach erfolgloser Suche in die Formation zurück', () => {
    placeBoat(store, convoy, 30, { depth: 100 })
    const esc = convoy.escorts[0]
    const pose = shipPose(convoy, esc, store.campaign.worldTimeMs)
    // falsche Spur weit weg vom Boot
    convoy.lastAttack = { lat: pose.lat + 0.03, lon: pose.lon, timeMs: store.campaign.worldTimeMs, wake: true }
    loop.advance(5)
    expect(esc.aiState).toBe('INVESTIGATE')
    for (let i = 0; i < 120 && esc.aiState !== 'PATROL'; i++) loop.advance(MIN)
    expect(esc.aiState).toBe('PATROL')
    expect(esc.state).toBe('formation')
  }, 30000)

  it('Bewacher ohne Wasserbomben wechselt bei getauchtem Boot nicht in eine RETURN↔INVESTIGATE-Schleife', () => {
    placeBoat(store, convoy, 0.8, { depth: 12, hour: 13 })
    store.uboat.periscopeRaised = true
    const esc = convoy.escorts[0]
    convoy.escorts = [esc]
    const pose = shipPose(convoy, esc, store.campaign.worldTimeMs)
    esc.state = 'maneuver'
    esc.lat = pose.lat
    esc.lon = pose.lon
    esc.course = pose.course
    esc.speed = pose.speed
    esc.charges = 0
    esc.aiState = 'RETURN'
    store.logbook = []
    store.campaign.timeScale = 10
    for (let i = 0; i < 12; i++) loop.advance(10)
    expect(['RETURN', 'PATROL']).toContain(esc.aiState)
    expect(store.logbook.filter((l) => l.text.startsWith('Wir sind gesichtet')).length).toBe(0)
  })

  it('Alarmstatus klingt automatisch ab, sobald keine akute Bedrohung mehr besteht', () => {
    placeBoat(store, convoy, 35, { depth: 40 })
    store.ui.alarm = 'alarm'
    store.uboat.diveMode = 'normal'
    loop.advance(15)
    expect(store.ui.alarm).toBe('none')
  })
})

describe('Schadensmodell U-Boot', () => {
  let store, loop
  beforeEach(() => ({ store, loop } = setup()))

  it('Wasserbombe auf gleicher Tiefe direkt am Boot ist verheerend', () => {
    store.uboat.depthMeters = 60
    store.orderDepth(60)
    store.setTelegraph('stop')
    store.uboat.speedKnots = 0
    store.entities.push({ id: 'w1', kind: 'depthCharge', lat: store.uboat.lat, lon: store.uboat.lon, depth: 58, setDepth: 60 })
    loop.advance(2)
    expect(store.uboat.hullIntegrity).toBeLessThan(55)
    expect(store.uboat.floodingRate).toBeGreaterThan(20)
  })

  it('Wasserbombe in 150 m Entfernung richtet keinen Schaden an', () => {
    store.uboat.depthMeters = 60
    store.orderDepth(60)
    const p = movePosition(store.uboat.lat, store.uboat.lon, 0, 150 / 1852)
    store.entities.push({ id: 'w1', kind: 'depthCharge', lat: p.lat, lon: p.lon, depth: 58, setDepth: 60 })
    loop.advance(2)
    expect(store.uboat.hullIntegrity).toBe(100)
  })

  it('starker Wassereinbruch lässt ein langsames Boot durchsacken – Anblasen rettet', () => {
    store.uboat.depthMeters = 80
    store.orderDepth(80)
    store.setTelegraph('schleich')
    store.uboat.speedKnots = 2.5
    store.uboat.floodingRate = 120
    loop.advance(60)
    expect(store.uboat.depthMeters).toBeGreaterThan(85)
    store.surface()
    loop.advance(5 * MIN)
    expect(store.uboat.depthMeters).toBe(0)
  })

  it('beschädigter Druckkörper verringert die Zerstörtiefe', () => {
    store.uboat.hullIntegrity = 40
    store.uboat.depthMeters = 130
    store.orderDepth(130)
    loop.advance(10 * MIN)
    expect(store.uboat.hullIntegrity).toBeLessThan(40)
  })
})

describe('Distanz-Hilfe', () => {
  it('movePosition/distanceNm konsistent', () => {
    const p = movePosition(50, -20, 45, 1)
    expect(distanceNm(50, -20, p.lat, p.lon)).toBeCloseTo(1, 2)
  })
})
