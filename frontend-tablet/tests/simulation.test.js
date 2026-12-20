import { describe, it, expect, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useGameStore } from '../src/stores/gameStore.js'
import { GameLoop } from '../src/engine/GameLoop.js'
import { beamReading, groupAcousticSources } from '../src/engine/acoustics.js'
import { DEEP_WATER_M, distanceToCoastNm, isLand, KEEL_DRAFT_M, nearestSeaPoint, underKeelClearance, waterDepthMeters } from '../src/data/coastline.js'
import { CONVOY_ROUTES, INDEPENDENT_ROUTES } from '../src/data/routes.js'
import { moveEntity, updateUboat } from '../src/engine/PhysicsEngine.js'
import { updateShips } from '../src/engine/DamageSystem.js'
import { updateSensors } from '../src/engine/SensorSystem.js'
import { DEPTH, orderKnots } from '../src/engine/uboatSpecs.js'
import { shipPose } from '../src/engine/shipPositions.js'
import { bearingDeg, distanceNm, movePosition } from '../src/utils/geo.js'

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

  it('Auslaufen nach dem Abtauchen aus AK-Fahrt entlädt die Batterie nicht übermäßig', () => {
    store.uboat.speedKnots = 17.7
    store.uboat.batteryPercent = 100
    store.orderDepth(30)
    store.setTelegraph('stop')
    loop.advance(180)
    expect(store.uboat.depthMeters).toBeGreaterThan(5)
    expect(store.uboat.batteryPercent).toBeGreaterThan(99)
  })

  it('Übergang von Horchpeilung zu Sichtkontakt meldet Sichtung und bremst Zeitraffer', () => {
    loop.advance(10)
    const convoy = store.entities.find((e) => e.kind === 'convoy')
    const d = new Date(store.campaign.worldTimeMs)
    d.setUTCHours(13, 0, 0, 0)
    store.campaign.worldTimeMs = d.getTime()
    store.weather.fogDensity = 0.05

    // Zuerst nur im Horchbereich (14 sm, getaucht, Schleichfahrt)
    const far = movePosition(convoy.lat, convoy.lon, convoy.course + 90, 14)
    Object.assign(store.uboat, { lat: far.lat, lon: far.lon, depthMeters: 30, speedKnots: 2.5 })
    store.orderDepth(30)
    store.setTelegraph('schleich')
    loop.advance(15)
    expect(store.contacts.some((c) => c.entityId === convoy.id && c.source === 'hydrophone')).toBe(true)

    // Nun aufgetaucht in Sichtweite (4 sm) bei hohem Zeitraffer
    const near = movePosition(convoy.lat, convoy.lon, convoy.course + 90, 4)
    Object.assign(store.uboat, { lat: near.lat, lon: near.lon, depthMeters: 0, targetDepthMeters: 0 })
    store.campaign.timeScale = 500
    loop.advance(15)
    expect(store.contacts.some((c) => c.entityId === convoy.id && c.source === 'visual')).toBe(true)
    expect(store.campaign.timeScale).toBe(1)
    expect(store.logbook.some((l) => l.text.startsWith('Rauchfahnen!'))).toBe(true)
  })

  it('GHG beamReading erkennt entfernte Geleitzüge auch bei vielen schwachen Einzelquellen', () => {
    const sources = Array.from({ length: 8 }, (_, i) => ({
      id: `m${i}`,
      kind: 'merchant',
      bearing: 120 + (i - 4) * 0.5,
      level: 0.014,
      rpmHz: 1.4,
      rangeRate: -3,
      label: 'Langsame Kolbenmaschine – Handelsschiff',
    }))
    const reading = beamReading(sources, 120)
    expect(reading.source).not.toBeNull()
    expect(reading.count).toBe(8)
    expect(reading.level).toBeGreaterThan(0.1)
  })

  it('Landkollision verhindert Fahren über Land (Irland/Frankreich)', () => {
    expect(isLand(53.3, -8.0)).toBe(true) // Irland
    expect(isLand(48.0, -2.0)).toBe(true) // Bretagne
    expect(isLand(51.2, -14.5)).toBe(false) // Atlantik
    expect(isLand(47.66, -3.5)).toBe(false) // vor Lorient

    // Boot direkt vor der irischen Westküste mit Kurs Ost Richtung Land
    Object.assign(store.uboat, { lat: 53.0, lon: -10.5, heading: 90, targetHeading: 90, speedKnots: 14 })
    store.setTelegraph('gross')
    store.campaign.timeScale = 500
    loop.advance(3 * HOUR)
    expect(isLand(store.uboat.lat, store.uboat.lon)).toBe(false)
    expect(store.uboat.speedKnots).toBe(0)
    expect(store.uboat.telegraph).toBe('stop')
    expect(store.campaign.timeScale).toBe(1)
    expect(store.logbook.some((l) => /Grundberührung|Küste voraus/.test(l.text))).toBe(true)

    // Auslaufpunkt-Suche liefert immer freies Wasser (z. B. Kiel / Bordeaux)
    const kielSea = nearestSeaPoint(54.17, 9.84)
    expect(isLand(kielSea.lat, kielSea.lon)).toBe(false)
  })

  it('Atlas-Echolot: Tiefsee im offenen Atlantik, Flachwasserwarnung und Grundberührung vor der Küste', () => {
    // Offener Atlantik: Tiefsee (> 500 m), keine Warnung
    expect(distanceToCoastNm(50, -25)).toBe(Infinity)
    expect(waterDepthMeters(50, -25)).toBe(DEEP_WATER_M)
    expect(underKeelClearance(50, -25, 0).level).toBe('none')

    // Vor Brest im freien Wasser: Flachwasserzone finden (~1–3 sm vor der Küste)
    let shallowPt = null
    for (let lon = -4.55; lon >= -5.2; lon -= 0.02) {
      if (isLand(48.35, lon)) continue
      const d = waterDepthMeters(48.35, lon)
      if (d >= 12 && d <= 32) {
        shallowPt = { lat: 48.35, lon, depth: d }
        break
      }
    }
    expect(shallowPt).not.toBeNull()

    // Boot dort hinsetzen (gestoppt), tief tauchen befehlen -> Echolot warnt und stoppt auf dem Meeresgrund
    store.uboat.lat = shallowPt.lat
    store.uboat.lon = shallowPt.lon
    store.uboat.depthMeters = 0
    store.uboat.speedKnots = 0
    store.setTelegraph('stop')
    store.campaign.timeScale = 500
    store.orderDepth(120)
    loop.advance(120)

    expect(store.environment.waterDepthMeters).toBe(waterDepthMeters(store.uboat.lat, store.uboat.lon))
    expect(store.environment.shallowWarning).toBe('danger')
    expect(store.uboat.depthMeters).toBeLessThanOrEqual(store.environment.waterDepthMeters - KEEL_DRAFT_M + 0.01)
    expect(store.campaign.timeScale).toBe(1)
    expect(store.logbook.some((l) => /Atlas-Echolot/.test(l.text))).toBe(true)
  })

  it('alle alliierten Routen (inkl. ±2,5 sm Formationsbreite) liegen vollständig im freien Meer', () => {
    const allRoutes = [
      ...CONVOY_ROUTES.map((r) => ({ name: r.prefix, wps: r.waypoints })),
      ...INDEPENDENT_ROUTES.map((wps, i) => ({ name: `IND#${i + 1}`, wps })),
    ]
    for (const { name, wps } of allRoutes) {
      for (let i = 1; i < wps.length; i++) {
        const [la1, lo1] = wps[i - 1]
        const [la2, lo2] = wps[i]
        const seg = distanceNm(la1, lo1, la2, lo2)
        const brg = bearingDeg(la1, lo1, la2, lo2)
        for (let d = 0; d <= seg; d += 2) {
          const p = movePosition(la1, lo1, brg, d)
          expect(isLand(p.lat, p.lon), `${name} seg ${i - 1} @ (${p.lat.toFixed(2)}, ${p.lon.toFixed(2)})`).toBe(false)
          for (const side of [-90, 90]) {
            const wing = movePosition(p.lat, p.lon, (brg + side + 360) % 360, 2.5)
            expect(isLand(wing.lat, wing.lon), `${name} wing @ (${wing.lat.toFixed(2)}, ${wing.lon.toFixed(2)})`).toBe(false)
          }
        }
      }
    }
  })

  it('KI-Schiffe weichen Küsten aus und Formationsschiffe ragen nicht auf Land', () => {
    // Schiff direkt vor der irischen Westküste mit Kurs auf Land
    const nearCoast = nearestSeaPoint(52.1, -10.4)
    const entity = {
      kind: 'convoy',
      lat: nearCoast.lat,
      lon: nearCoast.lon,
      baseCourse: 90,
      course: 90,
      formationHeading: 0,
      speed: 10,
      zigzagOffset: 0,
    }
    for (let i = 0; i < 60; i++) {
      moveEntity(entity, 60)
      expect(isLand(entity.lat, entity.lon)).toBe(false)
    }

    // Flanken-Offset Richtung Land wird ins freie Wasser zurückgezogen
    const flankShip = { id: 'esc1', offsetX: 3500, offsetY: 0, maxSpeed: 28, state: 'formation' }
    const pose = shipPose(entity, flankShip, 0)
    expect(isLand(pose.lat, pose.lon)).toBe(false)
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

  it('Wegpunkt-Autopilot steuert zum Ziel und pausiert standardmäßig bei Ankunft (P0)', () => {
    store.campaign.timeScale = 60
    store.addWaypoint(store.uboat.lat + 0.5, store.uboat.lon) // 30 sm nördlich
    store.setTelegraph('ak')
    loop.advance(3 * HOUR)
    expect(store.uboat.waypoints.length).toBe(0)
    expect(store.campaign.timeScale).toBe(0)
  })

  it('Horchfahrt, Konvoi-Gruppierung (H01..) und Heimkurs funktionieren zuverlässig (P1)', () => {
    store.orderListeningMode()
    expect(store.uboat.targetDepthMeters).toBe(30)
    expect(store.uboat.telegraph).toBe('schleich')

    const reg = { next: 1, byId: {} }
    const groups = groupAcousticSources([
      { id: 's1', kind: 'merchant', bearing: 210, level: 0.2 },
      { id: 's2', kind: 'merchant', bearing: 212, level: 0.18 },
      { id: 's3', kind: 'escort', bearing: 214, level: 0.15 },
      { id: 's4', kind: 'merchant', bearing: 45, level: 0.1 },
    ], reg)
    const convoyGrp = groups.find((g) => g.type === 'convoy')
    expect(convoyGrp).toBeDefined()
    expect(convoyGrp.count).toBe(3)
    expect(convoyGrp.items.map((x) => x.code)).toContain('H01')
    expect(groups.some((g) => g.type === 'single' && g.item.code === 'H04')).toBe(true)

    expect(store.plotCourseHome()).toBe(true)
    expect(store.uboat.waypoints.length).toBeGreaterThanOrEqual(1)
    for (const wp of store.uboat.waypoints) expect(isLand(wp.lat, wp.lon)).toBe(false)
  })

  it('Geleitzug mit Bewachern springt nicht zum Nachzügler und zählt Nachzügler nicht doppelt', () => {
    loop.advance(10)
    const convoy = store.entities.find((e) => e.kind === 'convoy')
    const anchorLat = convoy.lat
    const anchorLon = convoy.lon
    // Alle Handelsschiffe weit zurückgefallen als Nachzügler markieren, Bewacher bleiben aktiv
    for (const s of convoy.ships) {
      s.state = 'damaged'
      s.lat = anchorLat - 0.5
      s.lon = anchorLon - 0.5
      s.course = convoy.course
      s.speed = 2
    }
    updateShips(store, 10)
    expect(convoy.lat).toBeCloseTo(anchorLat, 4)
    expect(convoy.lon).toBeCloseTo(anchorLon, 4)

    store.uboat.lat = anchorLat + 0.01
    store.uboat.lon = anchorLon
    updateSensors(store)
    const convoyContact = store.contacts.find((c) => c.entityId === convoy.id)
    expect(convoyContact).toBeDefined()
    expect(convoyContact.ships).toBe(0)
    expect(convoyContact.escorts).toBe(convoy.escorts.length)
  })

  it('Alt-Spielstand ohne ship.state bewegt Einzelfahrer weiterhin normal', () => {
    loop.advance(10)
    const ind = store.entities.find((e) => e.kind === 'independent')
    delete ind.ships[0].state
    const startLat = ind.lat
    const startLon = ind.lon
    loop.advance(600)
    expect(distanceNm(startLat, startLon, ind.lat, ind.lon)).toBeGreaterThan(0.5)
  })

  it('Grundberührung im sehr flachen Wasser synchronisiert Telegraf beim Auftauchen', () => {
    // Punkt mit Wassertiefe <= 6 m (so dass maxSafeDepth <= 1 m <= DEPTH.surfaceMax) suchen
    let shallow = null
    for (let lat = 47.4; lat <= 48.0 && !shallow; lat += 0.004) {
      for (let lon = -4.2; lon <= -2.8 && !shallow; lon += 0.004) {
        if (isLand(lat, lon)) continue
        const wd = waterDepthMeters(lat, lon)
        if (wd - KEEL_DRAFT_M <= DEPTH.surfaceMax) shallow = { lat, lon, wd }
      }
    }
    expect(shallow).not.toBeNull()
    store.uboat.lat = shallow.lat
    store.uboat.lon = shallow.lon
    store.uboat.depthMeters = 10
    store.uboat.targetDepthMeters = 10
    store.setTelegraph('ak')
    expect(store.uboat.targetSpeedKnots).toBe(orderKnots('ak', true))
    store._lastSounding = null
    updateUboat(store, 1)
    expect(store.uboat.depthMeters).toBeLessThanOrEqual(DEPTH.surfaceMax)
    expect(store.uboat.targetSpeedKnots).toBe(orderKnots('ak', false))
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
