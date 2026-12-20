// Bewegung, Treibstoff, Tauchen (Torpedoballistik folgt in Meilenstein 3).
import { angleDiff, bearingDeg, distanceNm, movePosition, normalize360 } from '../utils/geo.js'
import { DEEP_WATER_M, isLand, KEEL_DRAFT_M, nearestSeaPoint, SHALLOW_DANGER_M, SHALLOW_WARN_M, waterDepthMeters } from '../data/coastline.js'
import { batteryPerHour, CONSUMPTION, crushDepth, DEPTH, DIVE_RATE, dieselPerHour, FLOOD_SINK_PER_T, getBoatSpec, orderKnots } from './uboatSpecs.js'
import { deptEfficiency, subsystemFactor } from './CrewSystem.js'

const WAYPOINT_REACHED_NM = 0.5

/**
 * Ein Simulationsschritt für das eigene Boot.
 * @param {ReturnType<import('../stores/gameStore.js').useGameStore>} store
 * @param {number} dt Simulationssekunden
 */
export function updateUboat(store, dt) {
  const u = store.uboat
  const hours = dt / 3600

  updateDepth(store, dt)
  const submerged = u.depthMeters > DEPTH.surfaceMax

  // --- Autopilot: Wegpunkte abfahren --------------------------------------
  if (u.waypoints.length) {
    const wp = u.waypoints[0]
    if (distanceNm(u.lat, u.lon, wp.lat, wp.lon) < WAYPOINT_REACHED_NM) {
      u.waypoints.shift()
      if (u.waypoints.length) {
        store.addLog('Wegpunkt erreicht – neuer Kurs angelegt.')
      } else {
        const mode = u.waypointArrival ?? 'pause'
        if (mode === 'pause') {
          store.campaign.timeScale = 0
          store.addLog('Letzter Wegpunkt erreicht – Simulation pausiert.', 'warn')
        } else if (mode === 'stop') {
          store.setTelegraph('stop')
          if (store.campaign.timeScale > 1) store.campaign.timeScale = 1
          store.addLog('Letzter Wegpunkt erreicht – Maschinen Stopp.', 'warn')
        } else {
          store.addLog('Letzter Wegpunkt erreicht.')
        }
      }
    } else {
      u.targetHeading = bearingDeg(u.lat, u.lon, wp.lat, wp.lon)
    }
  }

  // --- Ruder ---------------------------------------------------------------
  const boat = getBoatSpec(store.campaign.boatType)
  const speedFactor = Math.min(1, Math.max(0.15, Math.abs(u.speedKnots) / 6))
  const maxTurn = (submerged ? 2.0 : 2.5) * boat.turnScale * speedFactor * dt
  const diff = angleDiff(u.heading, u.targetHeading)
  u.heading = normalize360(u.heading + Math.max(-maxTurn, Math.min(maxTurn, diff)))

  // --- Energieverfügbarkeit & Komponenten-Schäden --------------------------
  const dieselFac = subsystemFactor(store, 'diesel')
  const emotorFac = subsystemFactor(store, 'emotor')
  const maschEff = deptEfficiency(u.crew?.maschine)
  // Ausgeruhte Normalbesatzung fährt exakt Nennfahrt (1,0); nur Ermüdung/Verwundungen mindern die Leistung
  const crewSpeedScale = Math.min(1, 0.8 + Math.max(0, maschEff) * 0.22)

  let target = u.targetSpeedKnots
  const usingDiesel = !submerged && u.dieselPercent > 0 && dieselFac > 0
  const nominalMaxSub = orderKnots('ak', true, boat.id)
  const maxSub = nominalMaxSub * emotorFac * crewSpeedScale
  if (!usingDiesel) {
    // E-Maschine: unter Wasser, Diesel leer oder Diesel ausgefallen
    if (target > 0) target *= crewSpeedScale
    if (!submerged) target = Math.max(-2 * emotorFac, Math.min(target, orderKnots('halb', true, boat.id) * emotorFac))
    else target = Math.max(-2 * emotorFac, Math.min(target, maxSub))
    if (u.batteryPercent <= 0 || emotorFac <= 0) {
      target = 0
      if (u.batteryPercent <= 0 && !store._batteryWarned) {
        store.addLog('Batterie erschöpft! E-Maschine steht. Auftauchen nötig.', 'alarm')
        store.$audio?.voice?.('battery_low', { priority: 2 })
        store._batteryWarned = true
      }
    } else if (submerged && u.batteryPercent <= 15 && !store._batteryLowSpoken) {
      store.$audio?.voice?.('battery_low', { priority: 2 })
      store._batteryLowSpoken = true
    }
  } else {
    store._batteryWarned = false
    if (u.batteryPercent > 25) store._batteryLowSpoken = false
    if (target > 0) target *= crewSpeedScale
    const maxSurf = orderKnots('ak', false, boat.id) * dieselFac * crewSpeedScale
    target = Math.max(-5 * dieselFac, Math.min(target, maxSurf))
  }

  // --- Fahrt ---------------------------------------------------------------
  // Beim Abtauchen aus hoher Überwasserfahrt bremst der starke Wasserwiderstand an Turm und Tiefenrudern
  // das Boot innerhalb von ~35–45 s auf die getauchte Höchstfahrt ab.
  const excess = submerged ? Math.max(0, Math.abs(u.speedKnots) - nominalMaxSub) : 0
  const dragDecel = excess > 0 ? (0.14 + 0.032 * excess) * dt : 0
  const accel = (submerged ? 0.025 : 0.035) * dt
  const decel = (submerged ? 0.055 : 0.06) * dt + dragDecel
  const dv = target - u.speedKnots
  const step = Math.abs(target) < Math.abs(u.speedKnots) ? decel : accel
  u.speedKnots += Math.max(-step, Math.min(step, dv))
  if (Math.abs(u.speedKnots) < 0.01 && target === 0) u.speedKnots = 0

  // --- Position (Koppelnavigation & Küstenkollision) -----------------------
  if (u.speedKnots !== 0) {
    const p = movePosition(u.lat, u.lon, u.heading, u.speedKnots * hours)
    if (isLand(p.lat, p.lon) && !isLand(u.lat, u.lon)) {
      const impactSpeed = Math.abs(u.speedKnots)
      u.speedKnots = 0
      u.targetSpeedKnots = 0
      u.telegraph = 'stop'
      u.waypoints = []
      if (impactSpeed > 6) {
        const dmg = Math.min(12, Math.round((impactSpeed - 5) * 0.8))
        u.hullIntegrity = Math.max(Math.min(10, u.hullIntegrity), u.hullIntegrity - dmg)
        store.addLog(`Grundberührung an der Küste! Rumpfschaden (Druckkörper ${Math.round(u.hullIntegrity)} %), Maschinen gestoppt.`, 'alarm')
      } else if (!store._landWarned) {
        store.addLog('Flachwasser / Küste voraus! Maschinen gestoppt – Kurs ins offene Meer absetzen.', 'warn')
      }
      store._landWarned = true
      if (store.campaign.timeScale > 1) store.campaign.timeScale = 1
    } else {
      u.lat = p.lat
      u.lon = p.lon
      store._landWarned = false
    }
  }

  // Kurslinie alle 15 Spielminuten fortschreiben
  const now = store.campaign.worldTimeMs
  if (now - u.lastTrackMs >= 15 * 60 * 1000) {
    u.track.push({ lat: u.lat, lon: u.lon })
    if (u.track.length > 1500) u.track.splice(0, u.track.length - 1500)
    u.lastTrackMs = now
  }

  // --- Verbrauch -----------------------------------------------------------
  if (usingDiesel) {
    const charging = u.batteryPercent < 100
    const burnMult = boat.dieselBurnScale * (dieselFac < 1 ? 1.2 : 1)
    u.dieselPercent = Math.max(0, u.dieselPercent - dieselPerHour(u.speedKnots, charging) * burnMult * hours)
    if (charging) {
      const rate = (u.telegraph === 'ak' ? CONSUMPTION.chargeRateAtFlank : CONSUMPTION.chargeRate) * dieselFac
      u.batteryPercent = Math.min(100, u.batteryPercent + rate * hours)
    }
    if (u.dieselPercent <= 0 && !store._dieselWarned) {
      store.addLog('Brennstoff verbraucht! Nur noch E-Maschine verfügbar.', 'alarm')
      store._dieselWarned = true
    }
  } else {
    // Beim Auslaufen nach dem Abtauchen zieht die E-Maschine höchstens die Soll-Leistung,
    // nicht die noch abklingende Überwasser-Restfahrt.
    const maxElectric = orderKnots('ak', true, boat.id)
    const motorSpeed = Math.min(maxElectric, Math.abs(u.speedKnots) > Math.abs(target) ? Math.abs(target) : Math.abs(u.speedKnots))
    u.batteryPercent = Math.max(0, u.batteryPercent - batteryPerHour(motorSpeed) * hours)
  }

  // --- Lecks abdichten (aufgetaucht pumpen die Lenzpumpen schneller) -------------
  if (u.floodingRate > 0) {
    const repair = Math.max(3, u.floodingRate * 0.25) * (submerged ? 1 : 3)
    u.floodingRate = Math.max(0, u.floodingRate - repair * hours)
    if (u.floodingRate === 0) {
      store.addLog('Leckwehr meldet: Wassereinbruch gestoppt.')
      store.$audio?.voice?.('leak_sealed', { priority: 1 })
    }
  }

  // --- Atlas-Echolot: Wassertiefe & Flachwasserwarnung --------------------
  // Wassertiefe nur neu loten, wenn sich das Boot merklich bewegt hat (Tiefsee: 1 sm, Schelf: ~90 m)
  const prevSound = store._lastSounding
  const recheckDeg = prevSound && prevSound.waterDepth >= DEEP_WATER_M ? 0.015 : 0.0008
  let waterDepth
  if (prevSound && Math.abs(u.lat - prevSound.lat) < recheckDeg && Math.abs(u.lon - prevSound.lon) < recheckDeg * 1.5) {
    waterDepth = prevSound.waterDepth
  } else {
    waterDepth = waterDepthMeters(u.lat, u.lon)
    store._lastSounding = { lat: u.lat, lon: u.lon, waterDepth }
  }
  const underKeel = Math.max(0, waterDepth - (u.depthMeters + KEEL_DRAFT_M))
  const shallowLevel =
    waterDepth >= 500 ? 'none' : underKeel < SHALLOW_DANGER_M ? 'danger' : underKeel < SHALLOW_WARN_M ? 'warn' : 'none'
  const sounding = { waterDepth, underKeel, level: shallowLevel }
  store.environment.waterDepthMeters = sounding.waterDepth
  store.environment.underKeelMeters = sounding.underKeel
  store.environment.shallowWarning = sounding.level

  // Grundberührung beim Tauchen auf den Meeresboden
  if (sounding.waterDepth < DEEP_WATER_M && u.depthMeters > 0) {
    const maxSafeDepth = Math.max(0, sounding.waterDepth - KEEL_DRAFT_M)
    if (u.depthMeters > maxSafeDepth) {
      const wasSub = u.depthMeters > DEPTH.surfaceMax
      u.depthMeters = maxSafeDepth
      if (u.targetDepthMeters > maxSafeDepth) {
        u.targetDepthMeters = maxSafeDepth <= DEPTH.surfaceMax ? 0 : Math.floor(maxSafeDepth)
      }
      if (wasSub && u.depthMeters <= DEPTH.surfaceMax) {
        u.periscopeRaised = false
        store.syncTelegraph()
        store.addLog('Boot ist aufgetaucht – Diesel klar.')
        store.$audio?.voice?.('surfaced', { priority: 0 })
      }
      if (!store._seabedWarned) {
        const scrape = Math.abs(u.speedKnots) > 3.5 ? Math.min(4, Math.round(Math.abs(u.speedKnots) * 0.5)) : 0
        if (scrape > 0) u.hullIntegrity = Math.max(Math.min(10, u.hullIntegrity), u.hullIntegrity - scrape)
        store.addLog(
          `Atlas-Echolot: Grundberührung in ${sounding.waterDepth} m Wassertiefe!${scrape > 0 ? ` Leichter Bodenschaden (${Math.round(u.hullIntegrity)} %).` : ' Boot liegt auf Grund.'}`,
          'alarm',
        )
        store.$audio?.echolot?.(true)
        store._seabedWarned = true
        if (store.campaign.timeScale > 1) store.campaign.timeScale = 1
      }
    } else if (sounding.underKeel >= 4) {
      store._seabedWarned = false
    }
  } else {
    store._seabedWarned = false
  }

  // Vorwarnung bei abnehmendem Wasser unter dem Kiel (mit 5 m Hysterese)
  if (sounding.level === 'danger') {
    if (store._shallowLevel !== 'danger') {
      store.addLog(
        `Atlas-Echolot: Grundnähe! Wassertiefe ${sounding.waterDepth} m – nur noch ${Math.round(sounding.underKeel)} m Wasser unter dem Kiel!`,
        'alarm',
      )
      store.$audio?.echolot?.(true)
      store.$audio?.voice?.('shallow_water', { priority: 2 })
      store._shallowLevel = 'danger'
      if (store.campaign.timeScale > 10) store.campaign.timeScale = 1
    }
  } else if (sounding.level === 'warn') {
    if (!store._shallowLevel || store._shallowLevel === 'none') {
      store.addLog(
        `Atlas-Echolot: Flachwasser – Wassertiefe ${sounding.waterDepth} m, noch ${Math.round(sounding.underKeel)} m unter dem Kiel.`,
        'warn',
      )
      store.$audio?.echolot?.(false)
      store.$audio?.voice?.('shallow_water', { priority: 1 })
      store._shallowLevel = 'warn'
      if (store.campaign.timeScale > 60) store.campaign.timeScale = 60
    }
  } else if (sounding.underKeel >= SHALLOW_WARN_M + 5) {
    store._shallowLevel = 'none'
  }

  // --- Druckkörper ---------------------------------------------------------
  const crush = crushDepth(u.hullIntegrity, store.campaign.boatType)
  if (u.depthMeters > crush) {
    // Schaden pro Stunde wächst linear mit der Überschreitung (40 m drüber ≈ 2 %/min)
    const damagePerHour = (u.depthMeters - crush) * 3
    u.hullIntegrity = Math.max(0, u.hullIntegrity - damagePerHour * hours)
    if (!store._crushWarned) {
      store.addLog(`Druckkörper knackt! Tiefe ${Math.round(u.depthMeters)} m – Schäden!`, 'alarm')
      store.$audio?.voice?.('hull_crack', { priority: 2 })
      store._crushWarned = true
    }
  } else {
    store._crushWarned = false
  }
  if (u.hullIntegrity <= 0 && !store.campaign.gameOver) {
    store.campaign.gameOver = { reason: `${store.campaign.boatName} wurde vom Wasserdruck zerdrückt.` }
    store.campaign.timeScale = 0
    store.addLog('Druckkörper gebrochen. Das Boot ist verloren.', 'alarm')
  }
}

function updateDepth(store, dt) {
  const u = store.uboat
  const boat = getBoatSpec(store.campaign.boatType)
  const planesFac = subsystemFactor(store, 'planes')
  const zEff = deptEfficiency(u.crew?.zentrale)
  const diveMult = boat.diveScale * (0.85 + Math.min(0.25, Math.max(0, (zEff - 0.6) * 0.35)))
  const planeRate = planesFac > 0 ? planesFac : 0.2
  const before = u.depthMeters
  const diff = u.targetDepthMeters - u.depthMeters
  // Tiefenruder halten das Boot nur mit Fahrt; Wassereinbruch macht es schwer.
  // Anblasen (Soll 0 m) wirkt immer.
  const blowing = u.targetDepthMeters === 0
  // Mit Geschützbedienung an Deck wird erst nach deren Einsteigen geflutet
  const holdDive = u.diveDelayUntilMs != null && store.campaign.worldTimeMs < u.diveDelayUntilMs
  if (u.diveDelayUntilMs != null && !holdDive) u.diveDelayUntilMs = null
  const lift = DIVE_RATE.surface * diveMult * planeRate * Math.min(1, Math.max(0.25, Math.abs(u.speedKnots) / 4))
  const sink = !blowing && u.depthMeters > DEPTH.surfaceMax ? u.floodingRate * FLOOD_SINK_PER_T : 0
  if (diff < -0.01) {
    const up = blowing ? DIVE_RATE.surface * diveMult : lift - sink
    if (up > 0) u.depthMeters -= Math.min(-diff, up * dt)
    else u.depthMeters += -up * dt
  } else {
    if (diff > 0.01 && !holdDive) {
      const rate = (u.diveMode === 'alarm' ? DIVE_RATE.alarm : DIVE_RATE.normal) * diveMult * planeRate
      u.depthMeters += Math.min(diff, rate * dt)
    } else if (diff <= 0.01) {
      u.depthMeters = u.targetDepthMeters
    }
    if (sink > lift) u.depthMeters += (sink - lift) * dt
  }
  u.depthMeters = Math.max(0, u.depthMeters)
  if (sink > lift && !store._sinkWarned) {
    store.addLog('Boot ist zu schwer – wir sacken durch! Mehr Fahrt oder anblasen.', 'alarm')
    store._sinkWarned = true
  } else if (sink <= lift) {
    store._sinkWarned = false
  }
  if (u.periscopeRaised && u.depthMeters > DEPTH.periscopeMax) u.periscopeRaised = false

  // Übergänge melden & Telegraf auf passende Maschine schalten
  const wasSub = before > DEPTH.surfaceMax
  const isSub = u.depthMeters > DEPTH.surfaceMax
  if (wasSub !== isSub) {
    store.syncTelegraph()
    store.addLog(isSub ? 'Boot ist getaucht – E-Maschinen übernehmen.' : 'Boot ist aufgetaucht – Diesel klar.')
    store.$audio?.voice?.(isSub ? 'submerged' : 'surfaced', { priority: 0 })
  }
  if (before !== u.targetDepthMeters && u.depthMeters === u.targetDepthMeters && u.targetDepthMeters > 0) {
    store.addLog(`Boot steht auf ${Math.round(u.targetDepthMeters)} m.`)
    if (u.diveMode === 'alarm') u.diveMode = 'normal'
  }
}

const AVOID_ANGLES = [0, 20, -20, 45, -45, 75, -75, 105, -105, 135, -135, 180]

/**
 * Bewegung eines KI-Schiffs entlang seines Kurses mit Küsten-Ausweichsteuerung.
 * Verhindert zuverlässig sowohl Fahren über Land als auch Festfahren an Küsten.
 */
export function moveEntity(entity, dt) {
  if (isLand(entity.lat, entity.lon)) {
    const sea = nearestSeaPoint(entity.lat, entity.lon)
    entity.lat = sea.lat
    entity.lon = sea.lon
  }
  const dist = entity.speed * (dt / 3600)
  if (dist <= 0) return

  const lookahead = Math.max(dist, entity.kind === 'convoy' ? 2.0 : 0.8)
  const isClear = (crs) => {
    const step = movePosition(entity.lat, entity.lon, crs, dist)
    if (isLand(step.lat, step.lon)) return null
    const ahead = movePosition(entity.lat, entity.lon, crs, lookahead)
    if (isLand(ahead.lat, ahead.lon)) return null
    return step
  }

  // Erst den aktuellen Kurs prüfen
  let next = isClear(entity.course)
  if (next) {
    entity.lat = next.lat
    entity.lon = next.lon
    return
  }

  // Bei Zickzackkurs in Küstennähe zuerst zurück auf den Generalkurs
  if (entity.zigzagOffset) {
    entity.zigzagOffset = 0
    if (entity.baseCourse != null) {
      next = isClear(entity.baseCourse)
      if (next) {
        entity.course = entity.baseCourse
        entity.lat = next.lat
        entity.lon = next.lon
        return
      }
    }
  }

  // Ausweichkurs um die Küste suchen
  const ref = entity.baseCourse ?? entity.course
  for (const off of AVOID_ANGLES) {
    const crs = normalize360(ref + off)
    next = isClear(crs)
    if (next) {
      entity.course = crs
      entity.lat = next.lat
      entity.lon = next.lon
      return
    }
  }

  // Letzter Fallback: kleinsten freien Schritt ohne Vorlaufprüfung
  for (const off of AVOID_ANGLES) {
    const crs = normalize360(ref + off)
    const p = movePosition(entity.lat, entity.lon, crs, dist)
    if (!isLand(p.lat, p.lon)) {
      entity.course = crs
      entity.lat = p.lat
      entity.lon = p.lon
      return
    }
  }
}
