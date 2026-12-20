import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useGameStore } from '../src/stores/gameStore.js'
import { GameLoop } from '../src/engine/GameLoop.js'
import { movePosition, distanceNm } from '../src/utils/geo.js'
import { findTargetAtBearing } from '../src/engine/optics.js'
import { tdcAutoFill, tdcPreviewTracks, tdcTakeOptics, tdcTargetEstimate } from '../src/engine/TorpedoSystem.js'
import { shipPose } from '../src/engine/shipPositions.js'
import { applyShellHit, applyTorpedoHit } from '../src/engine/DamageSystem.js'
import { acousticSources } from '../src/engine/acoustics.js'

/** Einzelfahrer 2 000 m östlich, Kurs Nord – Boot liegt gestoppt mit Kurs Ost. */
function setupTarget(store, loop, { type = 'Kleiner Frachter', brt = 3000, rangeM = 2000 } = {}) {
  loop.advance(10)
  const u = store.uboat
  u.heading = 90
  u.targetHeading = 90
  store.setTelegraph('stop')
  u.speedKnots = 0
  const e = store.entities.find((x) => x.kind === 'independent')
  const p = movePosition(u.lat, u.lon, 90, rangeM / 1852)
  Object.assign(e, {
    lat: p.lat, lon: p.lon, course: 0, baseCourse: 0, formationHeading: 0, speed: 8,
    waypoints: [[p.lat + 5, p.lon]], wpIndex: 0, zigzagOffset: 0, nextZigzagMs: Number.MAX_SAFE_INTEGER,
  })
  Object.assign(e.ships[0], { type, brt })
  // andere Schiffe weit weg schieben, damit nur dieses Ziel im Spiel ist
  for (const other of store.entities) if (other !== e && other.kind !== 'torpedo') { other.lat -= 10 }
  loop.advance(10) // Sensoren aktualisieren
  return e
}

describe('Waffensystem', () => {
  let store
  let loop
  beforeEach(() => {
    setActivePinia(createPinia())
    store = useGameStore()
    loop = new GameLoop(store)
  })
  afterEach(() => vi.restoreAllMocks())

  it('Rohr muss bewässert werden, bevor geschossen werden kann', () => {
    loop.advance(10)
    expect(store.fireTorpedo().ok).toBe(false)
    store.floodTube(1)
    expect(store.uboat.tubes[0].status).toBe('flooding')
    loop.advance(25)
    expect(store.uboat.tubes[0].status).toBe('ready')
    expect(store.fireTorpedo().ok).toBe(true)
    expect(store.entities.some((e) => e.kind === 'torpedo')).toBe(true)
  })

  it('Koppelrechnung des TVhRe folgt dem Ziel', () => {
    const e = setupTarget(store, loop)
    const target = findTargetAtBearing(store, 90, 2)
    expect(target).not.toBeNull()
    tdcAutoFill(store, target)
    loop.advance(120)
    const est = tdcTargetEstimate(store)
    const truth = shipPose(e, e.ships[0])
    expect(distanceNm(est.lat, est.lon, truth.lat, truth.lon) * 1852).toBeLessThan(15)
    expect(store.uboat.tdc.solution.valid).toBe(true)
    // Ziel läuft nach Norden, wir schauen nach Osten → Vorhalt nach links (negativer Schusswinkel)
    expect(store.uboat.tdc.calculatedGyroAngle).toBeLessThan(0)
  })

  it('Treffer versenkt einen kleinen Frachter und schreibt BRT gut', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5) // kein Versager, feste Trefferwirkung
    setupTarget(store, loop)
    tdcAutoFill(store, findTargetAtBearing(store, 90, 2))
    store.floodTube(1)
    loop.advance(25)
    expect(store.fireTorpedo().ok).toBe(true)
    loop.advance(200)
    expect(store.logbook.some((l) => l.text.startsWith('Treffer!'))).toBe(true)
    loop.advance(45 * 60)
    expect(store.sunkLog.length).toBe(1)
    expect(store.campaign.totalSunkBRT).toBe(3000)
    expect(store.sunkLog[0].grid).toMatch(/^[A-Z]{2} \d\d$/)
  })

  it('trifft auch bei großem Schusswinkel (Ziel querab, Drehkreis wird berücksichtigt)', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    // Boot läuft Kurs Nord, Ziel 2 000 m östlich (querab Stb) auf Parallelkurs Nord
    setupTarget(store, loop, { type: 'Stückgutfrachter', brt: 5000 })
    store.uboat.heading = 0
    store.uboat.targetHeading = 0
    tdcAutoFill(store, findTargetAtBearing(store, 90, 2))
    expect(Math.abs(store.uboat.tdc.calculatedGyroAngle)).toBeGreaterThan(55)
    store.floodTube(1)
    loop.advance(25)
    expect(store.fireTorpedo().ok).toBe(true)
    loop.advance(200)
    expect(store.logbook.some((l) => l.text.startsWith('Treffer!'))).toBe(true)
  })

  it('leicht beschädigtes, gestopptes Schiff nimmt keine Fahrt auf (Regression)', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    const e = setupTarget(store, loop, { type: 'Stückgutfrachter', brt: 6000 })
    e.speed = 0.01
    const ship = e.ships[0]
    applyShellHit(store, e, ship, shipPose(e, ship)) // leichter Schaden (< 0,8): Grenze 3 kn
    ship.speed = 0.5 // Schiff lag (fast) gestoppt
    loop.advance(600)
    expect(ship.state).toBe('damaged')
    expect(ship.speed).toBeLessThanOrEqual(0.5)
  })

  it('schwer beschädigter Einzelfahrer läuft nicht als Geisterkontakt weiter und bleibt optisch am Kartenort', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.6) // Treffer mit schwerem Schaden, aber noch nicht sofort sinkend
    const e = setupTarget(store, loop, { type: 'Tanker', brt: 10000, rangeM: 1800 })
    const ship = e.ships[0]
    // Tag & klare Sicht sicherstellen
    const d = new Date(store.campaign.worldTimeMs)
    d.setUTCHours(13, 0, 0, 0)
    store.campaign.worldTimeMs = d.getTime()
    store.weather.fogDensity = 0.05

    applyTorpedoHit(store, e, ship, shipPose(e, ship))
    ship.damage = 0.95 // schwer beschädigt → stoppt auf 0 kn
    ship.floodPerHour = 0 // soll während des Tests nicht wegsinken

    // 25 Minuten vorrücken (auch falls beim ersten Tick ein neuer Sichtkontakt den Rest eines advance-Schritts abbricht)
    const until = store.campaign.worldTimeMs + 25 * 60 * 1000
    while (store.campaign.worldTimeMs < until) loop.advance((until - store.campaign.worldTimeMs) / 1000)

    expect(ship.state).toBe('damaged')
    expect(ship.speed).toBe(0)
    expect(e.speed).toBe(0)
    // Karten-Entity und echtes Schiff liegen exakt übereinander (kein Geisterkontakt!)
    expect(distanceNm(e.lat, e.lon, ship.lat, ship.lon) * 1852).toBeLessThan(1)

    const c = store.contacts.find((x) => x.entityId === e.id)
    expect(c).toBeTruthy()
    expect(c.source).toBe('visual')
    expect(c.speed).toBe(0)
    expect(c.state).toBe('damaged')
    expect(distanceNm(c.lat, c.lon, ship.lat, ship.lon) * 1852).toBeLessThan(1)

    // Schiff ist optisch genau in der Peilung des Kartenkontakts sichtbar
    const seen = findTargetAtBearing(store, c.bearing, 2)
    expect(seen).not.toBeNull()
    expect(seen.ship.id).toBe(ship.id)

    // Gestopptes Wrack erzeugt kein Schraubengeräusch im Horchraum
    expect(acousticSources(store).some((s) => s.id === ship.id)).toBe(false)

    // Spielstand-Reparatur: auseinander gelaufener alter Spielstand wird beim Laden geheilt
    const snap = store.snapshot()
    const savedInd = snap.entities.find((x) => x.id === e.id)
    savedInd.lat += 0.5 // simuliert alten Bug-Spielstand mit weggelaufenem Container
    savedInd.speed = 12
    store.applyState(snap)
    const healed = store.entities.find((x) => x.id === e.id)
    expect(healed.speed).toBe(0)
    expect(distanceNm(healed.lat, healed.lon, healed.ships[0].lat, healed.ships[0].lon)).toBeLessThan(0.001)
  })

  it('Rohr wird aus der Reserve nachgeladen', () => {
    loop.advance(10)
    store.floodTube(1)
    loop.advance(25)
    store.fireTorpedo()
    loop.advance(10)
    expect(store.uboat.tubes[0].status).toBe('reloading')
    expect(store.uboat.reserveTorpedoes).toBe(8)
    loop.advance(16 * 60)
    expect(store.uboat.tubes[0].status).toBe('loaded')
  })

  it('zu tief eingestellter Torpedo unterläuft eine Korvette', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    setupTarget(store, loop, { type: 'Korvette', brt: 925 })
    tdcAutoFill(store, findTargetAtBearing(store, 90, 2))
    store.setTubeDepth(1, 7) // Tiefgang Korvette 3,5 m
    store.floodTube(1)
    loop.advance(25)
    store.fireTorpedo()
    loop.advance(400)
    expect(store.logbook.some((l) => l.text.startsWith('Treffer!'))).toBe(false)
  })

  it('ohne Daten läuft der Torpedo geradeaus', () => {
    loop.advance(10)
    store.floodTube(5)
    store.selectTube(5)
    loop.advance(25)
    store.fireTorpedo()
    const t = store.entities.find((e) => e.kind === 'torpedo')
    // Heckrohr: Laufrichtung = Kurs + 180°
    expect(t.targetHeading).toBeCloseTo((store.uboat.heading + 180) % 360, 5)
  })

  it('Rohrwechsel berechnet Schusswinkel sofort neu – auch während Pause (P0)', () => {
    setupTarget(store, loop, { rangeM: 2200 })
    tdcAutoFill(store, findTargetAtBearing(store, 90, 2))
    store.setTimeScale(0)
    store.selectTube(1) // G7a (44 kn)
    const g7aAngle = store.uboat.tdc.solution.gyroAngle
    store.selectTube(3) // G7e (30 kn)
    const g7eAngle = store.uboat.tdc.solution.gyroAngle
    expect(Math.abs(g7eAngle)).toBeGreaterThan(Math.abs(g7aAngle))
  })

  it('kennzeichnet reine Horchpeilung als Schätzlösung und volle Zielübernahme als bestätigt (P0)', () => {
    setupTarget(store, loop, { rangeM: 2000 })
    tdcTakeOptics(store, 90, undefined, { source: 'hydrophone' })
    expect(store.uboat.tdc.solution.quality).toBe('estimated')
    expect(store.uboat.tdc.sources.bearing).toBe('hydrophone')

    tdcAutoFill(store, findTargetAtBearing(store, 90, 2))
    expect(store.uboat.tdc.solution.quality).toBe('confirmed')
    expect(store.uboat.tdc.sources.range).toBe('auto')
  })

  it('Fächerschuss feuert mehrere klare Bugrohre mit Streuwinkel und liefert Bahn-Vorschau (P1)', () => {
    setupTarget(store, loop, { rangeM: 2000 })
    tdcAutoFill(store, findTargetAtBearing(store, 90, 2))
    store.floodAllTubes()
    loop.advance(25)
    store.selectTube(1)
    store.setSalvo(3, 2)
    const preview = tdcPreviewTracks(store)
    expect(preview.tracks.length).toBe(3)
    const baseAim = store.uboat.tdc.solution.aimBearing
    const res = store.fireTorpedo()
    expect(res.ok).toBe(true)
    expect(res.launched).toBe(3)
    const torpedoes = store.entities.filter((e) => e.kind === 'torpedo')
    expect(torpedoes.length).toBe(3)
    const offsets = torpedoes.map((t) => ((t.targetHeading - baseAim + 540) % 360) - 180).sort((a, b) => a - b)
    expect(offsets[0]).toBeCloseTo(-2, 3)
    expect(offsets[1]).toBeCloseTo(0, 3)
    expect(offsets[2]).toBeCloseTo(2, 3)
  })
})
