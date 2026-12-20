import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useGameStore } from '../src/stores/gameStore.js'
import { BOAT_TYPES, crushDepth } from '../src/engine/uboatSpecs.js'
import {
  applyCombatSubsystemDamage,
  deptEfficiency,
  evaluateCampaignProgress,
  rewardSinking,
  updateCrewAndRepairs,
} from '../src/engine/CrewSystem.js'
import { updateWolfpack } from '../src/engine/WolfpackSystem.js'
import { fireTorpedo, isOpticMeasurementActive, tdcAutoFill, tdcSetValue, tdcTakeOptics, tubeName, updateTdc } from '../src/engine/TorpedoSystem.js'
import { updateShips } from '../src/engine/DamageSystem.js'
import { updateDirector } from '../src/engine/AiDirector.js'
import { updateUboat } from '../src/engine/PhysicsEngine.js'
import { orderKnots } from '../src/engine/uboatSpecs.js'
import { syncTutorialProgress } from '../src/engine/tutorial.js'
import { bearingDeg, normalize180 } from '../src/utils/geo.js'
import { formatEta } from '../src/utils/format.js'

describe('P3 Langzeitmotivation: Besatzung, Schäden, Kampagne, Wolfspack & Realismus', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('konfiguriert Bootstypen (VII B, VII C, IX B) mit passenden Rohren, Reserven und Zerstörtiefe', () => {
    const store = useGameStore()
    store.newGame({ boatType: 'IXB', realism: 'standard' })
    expect(store.campaign.boatType).toBe('IXB')
    expect(store.uboat.tubes).toHaveLength(6)
    expect(store.uboat.tubes.filter((t) => t.location === 'stern')).toHaveLength(2)
    expect(tubeName(6)).toBe('VI')
    expect(store.uboat.reserveTorpedoes).toBe(BOAT_TYPES.IXB.reserveTorpedoes)
    expect(crushDepth(100, 'IXB')).toBeGreaterThan(crushDepth(100, 'VIIB'))
  })

  it('sperrt Zieldaten-Automatik im Realismusgrad „Realistisch“ und erlaubt sie in „Standard“', () => {
    const store = useGameStore()
    const target = {
      ship: { type: 'Stückgutfrachter' },
      pose: { lat: 51.2, lon: -14.6, course: 90, speed: 9 },
    }
    store.setRealism('realistisch')
    expect(tdcAutoFill(store, target)).toBe(false)
    expect(store.uboat.tdc.hasData).toBe(false)

    store.setRealism('standard')
    expect(tdcAutoFill(store, target)).toBe(true)
    expect(store.uboat.tdc.hasData).toBe(true)
  })

  it('simuliert Besatzungsmüdigkeit, Moral (inkl. Schallplatten-Bonus) und Reparaturaufträge', () => {
    const store = useGameStore()
    store.newGame()
    store.setWatchMode('maschine', 'battle')
    const fatBefore = store.uboat.crew.maschine.fatigue
    updateCrewAndRepairs(store, 3600) // 1 Spielstunde Gefechtswache
    expect(store.uboat.crew.maschine.fatigue).toBeGreaterThan(fatBefore)

    // Ruhewache + Bordgrammophon erholt Müdigkeit und hebt Moral
    store.uboat.crew.maschine.morale = 60
    store.ui.recordPlaying = true
    store.setWatchMode('maschine', 'rest')
    const fatPeak = store.uboat.crew.maschine.fatigue
    updateCrewAndRepairs(store, 3600)
    expect(store.uboat.crew.maschine.fatigue).toBeLessThan(fatPeak)
    expect(store.uboat.crew.maschine.morale).toBeGreaterThan(60)

    // Verwundung reduziert Wirkungsgrad
    const effHealthy = deptEfficiency(store.uboat.crew.torpedo)
    store.uboat.crew.torpedo.injured = 4
    expect(deptEfficiency(store.uboat.crew.torpedo)).toBeLessThan(effHealthy)

    // Komponentenschaden + Reparaturauftrag
    store.uboat.subsystems.tubes.health = 10
    store.uboat.subsystems.tubes.status = 'offline'
    store.uboat.tubes[0].status = 'ready'
    expect(fireTorpedo(store).ok).toBe(false)

    store.setRepairTarget('tubes')
    updateCrewAndRepairs(store, 7200) // 2 Stunden Reparatur aufgetaucht
    expect(store.uboat.subsystems.tubes.health).toBeGreaterThan(50)
    expect(store.uboat.subsystems.tubes.status).not.toBe('offline')
  })

  it('vergibt Beförderungen und Auszeichnungen automatisch bei Tonnage-Meilensteinen', () => {
    const store = useGameStore()
    store.newGame()
    store.sunkLog.push({ id: 's1', name: 'SS Test', type: 'Tanker', brt: 12000, timestamp: 0, grid: 'AM 38' })
    store.campaign.totalSunkBRT = 26000
    rewardSinking(store, 12000)
    evaluateCampaignProgress(store)

    expect(store.campaign.rankId).toBe('kptlt')
    expect(store.campaign.decorations).toContain('ukabz')
    expect(store.campaign.decorations).toContain('ek2')
    expect(store.campaign.decorations).toContain('ek1')
  })

  it('ruft ein verbündetes U-Boot-Rudel auf einen aktiven Geleitzug und führt es heran', () => {
    const store = useGameStore()
    store.newGame()
    updateDirector(store, 10)
    const convoy = store.entities.find((e) => e.kind === 'convoy')
    expect(convoy).toBeTruthy()
    // Boot in Fühlungshalte-Reichweite setzen
    store.uboat.lat = convoy.lat + 0.1
    store.uboat.lon = convoy.lon + 0.1

    const res = store.callWolfpack(convoy.id)
    expect(res.ok).toBe(true)
    const pack = store.entities.filter((e) => e.kind === 'wolfpack')
    expect(pack.length).toBeGreaterThanOrEqual(2)

    const startLat = pack[0].lat
    const startLon = pack[0].lon
    updateWolfpack(store, 600)
    expect(pack[0].lat !== startLat || pack[0].lon !== startLon).toBe(true)
  })

  it('beschädigt Subsysteme gezielt bei schwerer Wasserbomben-Erschütterung und zählt Statistik mit', () => {
    const store = useGameStore()
    store.newGame()
    applyCombatSubsystemDamage(store, 0.85, 'Wasserbombe')
    const anyDamaged = Object.values(store.uboat.subsystems).some((s) => s.health < 100)
    expect(anyDamaged).toBe(true)
    expect(store.uboat.repairTarget).toBeTruthy()
    expect(store.campaign.patrolStats.subsystemHits).toBeGreaterThan(0)
  })

  it('entfernt ein versenktes Schiff automatisch aus dem Vorhaltrechner (TVhRe)', () => {
    const store = useGameStore()
    store.newGame()
    const ship = {
      id: 's-halcyon',
      name: 'Halcyon',
      type: 'Stückgutfrachter',
      brt: 6910,
      mastHeight: 28,
      state: 'sinking',
      sinkProgress: 0.99,
      sinkDurationMs: 1000,
      lat: 51.21,
      lon: -14.52,
      course: 90,
      speed: 0,
    }
    const entity = {
      id: 'i-halcyon',
      kind: 'independent',
      name: 'Halcyon',
      lat: 51.21,
      lon: -14.52,
      course: 90,
      speed: 0,
      ships: [ship],
      escorts: [],
    }
    store.entities.push(entity)
    tdcAutoFill(store, { entity, ship, pose: { lat: ship.lat, lon: ship.lon, course: 90, speed: 0 } })
    expect(store.uboat.tdc.hasData).toBe(true)
    expect(store.uboat.tdc.targetShipId).toBe('s-halcyon')

    // Schiff versinkt vollständig -> TVhRe wird automatisch geleert
    updateShips(store, 2)
    updateTdc(store)
    expect(store.uboat.tdc.hasData).toBe(false)
    expect(store.uboat.tdc.targetShipId).toBeNull()
    expect(store.uboat.tdc.solution).toBeNull()
  })

  it('zeigt bei mehrtägigen ETA-Prognosen das Datum mit an', () => {
    const now = Date.parse('1941-09-14T10:00:00Z')
    expect(formatEta(Date.parse('1941-09-14T18:30:00Z'), now)).toBe('18:30')
    expect(formatEta(Date.parse('1941-09-17T06:15:00Z'), now)).toBe('17.09. 06:15')
  })

  it('erfasst abgefeuerte Torpedos in der Gefechtsauswertung', () => {
    const store = useGameStore()
    store.newGame()
    store.uboat.tubes[0].status = 'ready'
    store.uboat.tubes[1].status = 'ready'
    store.setSalvo(2, 2)
    const res = fireTorpedo(store)
    expect(res.ok).toBe(true)
    expect(store.campaign.patrolStats.torpedoesFired).toBe(2)
  })

  it('aktualisiert automatisch verfolgte TVhRe-Zieldaten bei Treffer und markiert manuelle Daten als veraltet', () => {
    const store = useGameStore()
    store.newGame()
    const ship = {
      id: 's-aldebaran',
      name: 'SS Aldebaran',
      type: 'Stückgutfrachter',
      brt: 5240,
      mastHeight: 28,
      state: 'damaged',
      lat: 51.21,
      lon: -14.52,
      course: 20,
      speed: 8.5,
    }
    const entity = {
      id: 'i-aldebaran',
      kind: 'independent',
      name: 'SS Aldebaran',
      lat: 51.21,
      lon: -14.52,
      course: 20,
      speed: 8.5,
      ships: [ship],
      escorts: [],
    }
    store.entities.push(entity)
    store.contacts.push({ entityId: entity.id, source: 'visual', lost: false, lat: ship.lat, lon: ship.lon })
    tdcAutoFill(store, { entity, ship, pose: { lat: ship.lat, lon: ship.lon, course: 20, speed: 8.5 } })

    // Nach Treffer: Frachter dreht auf 310° ab und verlangsamt auf 3 kn
    ship.course = 310
    ship.speed = 3.0
    entity.course = 310
    entity.speed = 3.0
    updateTdc(store)
    expect(store.uboat.tdc.targetCourse).toBe(310)
    expect(store.uboat.tdc.targetSpeedKnots).toBe(3)
    expect(store.uboat.tdc.stale).toBe(false)

    // Bei manueller Einstellung ohne Automatik wird Kurs-/Fahrtänderung als veraltet markiert
    tdcSetValue(store, 'targetCourse', 325) // bewusste manuelle Schätzung weicht vom wahren Kurs ab
    tdcSetValue(store, 'targetSpeedKnots', 4.5)
    expect(store.uboat.tdc.stale).toBe(false) // frische manuelle Schätzung ist NICHT veraltet (kein Orakel)
    ship.course = 180
    ship.speed = 0
    entity.course = 180
    entity.speed = 0
    updateTdc(store)
    expect(store.uboat.tdc.stale).toBe(true)
    expect(store.uboat.tdc.solution.quality).toBe('stale')

    // Zielwechsel per optischer Peilung auf anderes Schiff oder ins Leere setzt auto-Quellen auf Vorgabe zurück
    tdcAutoFill(store, { entity, ship, pose: { lat: ship.lat, lon: ship.lon, course: 180, speed: 0 } })
    const shipB = { id: 's-b', name: 'SS Beta', type: 'Tanker', brt: 6000, mastHeight: 28, state: 'ok', lat: 51.22, lon: -14.51, course: 250, speed: 12 }
    const entityB = { id: 'i-b', kind: 'independent', name: 'SS Beta', lat: 51.22, lon: -14.51, course: 250, speed: 12, ships: [shipB], escorts: [] }
    store.entities.push(entityB)
    store.contacts.push({ entityId: entityB.id, source: 'visual', lost: false, lat: shipB.lat, lon: shipB.lon })
    tdcTakeOptics(store, 240, undefined, { source: 'optic', targetShipId: shipB.id, targetName: 'SS Beta (Tanker)' })
    expect(store.uboat.tdc.sources.range).toBe('default')
    expect(store.uboat.tdc.sources.course).toBe('default')
    expect(store.uboat.tdc.sources.speed).toBe('default')
    expect(store.uboat.tdc.stale).toBe(false)
    expect(store.uboat.tdc.solution.quality).toBe('estimated')

    // Freie Peilung ins Leere nach Versenkung nutzt saubere Standardwerte und meldet Schätzlösung
    store.entities = []
    updateTdc(store) // Schiff weg -> TVhRe zurückgesetzt
    expect(store.uboat.tdc.hasData).toBe(false)
    expect(store.uboat.tdc.targetSpeedKnots).toBe(8)
    tdcTakeOptics(store, 285, undefined, { source: 'optic', targetShipId: null, targetName: null })
    expect(store.uboat.tdc.targetShipId).toBeNull()
    expect(store.uboat.tdc.sources.range).toBe('default')
    expect(store.uboat.tdc.solution.quality).toBe('estimated')
  })

  it('beendet die optische Messkennzeichnung beim Abtauchen auf 80 m oder Verlust des Sichtkontakts', () => {
    const store = useGameStore()
    store.newGame()
    const ship = { id: 's-vestfold', name: 'Vestfold', type: 'Tanker', brt: 7100, mastHeight: 28, state: 'ok', lat: 51.21, lon: -14.52, course: 6, speed: 9 }
    const entity = { id: 'i-vestfold', kind: 'independent', name: 'Vestfold', lat: 51.21, lon: -14.52, course: 6, speed: 9, ships: [ship], escorts: [] }
    store.entities.push(entity)
    store.contacts.push({ entityId: entity.id, source: 'visual', lost: false, lat: ship.lat, lon: ship.lon, visualMs: store.campaign.worldTimeMs })
    tdcAutoFill(store, { entity, ship, pose: { lat: ship.lat, lon: ship.lon, course: 6, speed: 9 } })

    expect(isOpticMeasurementActive(store)).toBe(true)
    expect(store.uboat.tdc.solution.opticLive).toBe(true)

    // Abtauchen auf 80 m (Sehrohr unter Wasser) -> Peilung gilt sofort als fortgeschrieben und aktualisiert nicht heimlich
    store.uboat.depthMeters = 80
    ship.course = 351
    entity.course = 351
    updateTdc(store)
    expect(isOpticMeasurementActive(store)).toBe(false)
    expect(store.uboat.tdc.solution.opticLive).toBe(false)
    expect(store.uboat.tdc.targetCourse).toBe(6)

    // Auftauchen auf Sehrohrtiefe (12 m) mit eingefahrenem Sehrohr -> weiter nicht optisch aktiv
    store.uboat.depthMeters = 12
    store.uboat.periscopeRaised = false
    updateTdc(store)
    expect(isOpticMeasurementActive(store)).toBe(false)

    // Sehrohr ausfahren, aber 46° neben das Ziel gerichtet -> weiterhin fortgeschrieben, nicht aktiv gemessen
    const shipBearing = bearingDeg(store.uboat.lat, store.uboat.lon, ship.lat, ship.lon)
    store.uboat.periscopeRaised = true
    store.optics.periscopeYaw = normalize180(shipBearing + 46 - store.uboat.heading)
    updateTdc(store)
    expect(isOpticMeasurementActive(store)).toBe(false)
    expect(store.uboat.tdc.targetCourse).toBe(6)

    // Sehrohr auf das Ziel richten -> sofort wieder optisch gemessen und nachgeführt
    store.optics.periscopeYaw = normalize180(shipBearing - store.uboat.heading)
    updateTdc(store)
    expect(isOpticMeasurementActive(store)).toBe(true)
    expect(store.uboat.tdc.targetCourse).toBe(351)

    // Veralteter Sichtkontakt (> 20 s ohne Sichtung) beendet optische Messung ebenfalls
    store.campaign.worldTimeMs += 30 * 1000
    updateTdc(store)
    expect(isOpticMeasurementActive(store)).toBe(false)
  })

  it('bremst beim Alarmtauchen zügig ab, hält Nenn-Fahrstufen je Bootstyp ein und drosselt Zeitraffer bei BdU-Funk', () => {
    const store = useGameStore()
    store.newGame({ boatType: 'IXB', realism: 'standard' })

    // Typ IX B: Nennfahrt AK = 18,2 kn und tatsächliche Fahrt übersteigt Nennfahrt nicht
    expect(orderKnots('ak', false, 'IXB')).toBe(18.2)
    expect(orderKnots('ak', false, 'VIIC')).toBe(17.7)
    store.setTelegraph('ak')
    expect(store.uboat.targetSpeedKnots).toBe(18.2)
    store.uboat.speedKnots = 18.2
    for (let i = 0; i < 60; i++) updateUboat(store, 1)
    expect(store.uboat.speedKnots).toBeLessThanOrEqual(18.21)
    expect(store.uboat.speedKnots).toBeGreaterThanOrEqual(18.1)

    // Alarmtauchen aus AK: nach 60 s auf Tiefe deutlich abgebremst (≤ 8 kn statt 16,7 kn)
    store.alarmDive()
    for (let i = 0; i < 60; i++) updateUboat(store, 1)
    expect(store.uboat.depthMeters).toBeGreaterThan(30)
    expect(store.uboat.speedKnots).toBeLessThanOrEqual(8.0)

    // BdU-Funkspruch drosselt hohen Zeitraffer (2000x -> 1x)
    store.campaign.timeScale = 2000
    store.receiveRadio({ kind: 'convoy', header: 'FT 1200', cipherText: 'AAAA', plainText: 'Geleitzug gesichtet' })
    expect(store.campaign.timeScale).toBe(1)

    // Tutorial-Schritt „Sichtkontakt“ wird getaucht auf 30 m nicht automatisch abgehakt
    store.startTutorial()
    store.tutorial.stepIndex = 4 // Schritt 5: visual
    store.uboat.depthMeters = 30
    store.uboat.targetDepthMeters = 30
    store.uboat.periscopeRaised = false
    store.contacts.push({ entityId: store.entities[0].id, source: 'visual', lost: false, visualMs: store.campaign.worldTimeMs })
    syncTutorialProgress(store)
    expect(store.tutorial.stepIndex).toBe(4)
  })
})
