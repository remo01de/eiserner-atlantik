// Bewegung, Treibstoff, Tauchen (Torpedoballistik folgt in Meilenstein 3).
import { angleDiff, bearingDeg, distanceNm, movePosition, normalize360 } from '../utils/geo.js'
import { batteryPerHour, CONSUMPTION, crushDepth, DEPTH, DIVE_RATE, dieselPerHour, FLOOD_SINK_PER_T, orderKnots } from './uboatSpecs.js'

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
      store.addLog(u.waypoints.length ? 'Wegpunkt erreicht – neuer Kurs angelegt.' : 'Letzter Wegpunkt erreicht.')
    } else {
      u.targetHeading = bearingDeg(u.lat, u.lon, wp.lat, wp.lon)
    }
  }

  // --- Ruder ---------------------------------------------------------------
  const speedFactor = Math.min(1, Math.max(0.15, Math.abs(u.speedKnots) / 6))
  const maxTurn = (submerged ? 2.0 : 2.5) * speedFactor * dt
  const diff = angleDiff(u.heading, u.targetHeading)
  u.heading = normalize360(u.heading + Math.max(-maxTurn, Math.min(maxTurn, diff)))

  // --- Energieverfügbarkeit ------------------------------------------------
  let target = u.targetSpeedKnots
  const usingDiesel = !submerged && u.dieselPercent > 0
  if (!usingDiesel) {
    // E-Maschine: unter Wasser oder Diesel leer
    if (!submerged) target = Math.max(-2, Math.min(target, orderKnots('halb', true)))
    if (u.batteryPercent <= 0) {
      target = 0
      if (!store._batteryWarned) {
        store.addLog('Batterie erschöpft! E-Maschine steht. Auftauchen nötig.', 'alarm')
        store._batteryWarned = true
      }
    }
  } else {
    store._batteryWarned = false
  }
  if (submerged) target = Math.max(-2, Math.min(target, orderKnots('ak', true)))

  // --- Fahrt ---------------------------------------------------------------
  const accel = (submerged ? 0.02 : 0.03) * dt
  const decel = (submerged ? 0.04 : 0.05) * dt
  const dv = target - u.speedKnots
  const step = Math.abs(target) < Math.abs(u.speedKnots) ? decel : accel
  u.speedKnots += Math.max(-step, Math.min(step, dv))
  if (Math.abs(u.speedKnots) < 0.01 && target === 0) u.speedKnots = 0

  // --- Position (Koppelnavigation) ----------------------------------------
  if (u.speedKnots !== 0) {
    const p = movePosition(u.lat, u.lon, u.heading, u.speedKnots * hours)
    u.lat = p.lat
    u.lon = p.lon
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
    u.dieselPercent = Math.max(0, u.dieselPercent - dieselPerHour(u.speedKnots, charging) * hours)
    if (charging) {
      const rate = u.telegraph === 'ak' ? CONSUMPTION.chargeRateAtFlank : CONSUMPTION.chargeRate
      u.batteryPercent = Math.min(100, u.batteryPercent + rate * hours)
    }
    if (u.dieselPercent <= 0 && !store._dieselWarned) {
      store.addLog('Brennstoff verbraucht! Nur noch E-Maschine verfügbar.', 'alarm')
      store._dieselWarned = true
    }
  } else {
    u.batteryPercent = Math.max(0, u.batteryPercent - batteryPerHour(u.speedKnots) * hours)
  }

  // --- Lecks abdichten (aufgetaucht pumpen die Lenzpumpen schneller) -------------
  if (u.floodingRate > 0) {
    const repair = Math.max(3, u.floodingRate * 0.25) * (submerged ? 1 : 3)
    u.floodingRate = Math.max(0, u.floodingRate - repair * hours)
    if (u.floodingRate === 0) store.addLog('Leckwehr meldet: Wassereinbruch gestoppt.')
  }

  // --- Druckkörper ---------------------------------------------------------
  const crush = crushDepth(u.hullIntegrity)
  if (u.depthMeters > crush) {
    // Schaden pro Stunde wächst linear mit der Überschreitung (40 m drüber ≈ 2 %/min)
    const damagePerHour = (u.depthMeters - crush) * 3
    u.hullIntegrity = Math.max(0, u.hullIntegrity - damagePerHour * hours)
    if (!store._crushWarned) {
      store.addLog(`Druckkörper knackt! Tiefe ${Math.round(u.depthMeters)} m – Schäden!`, 'alarm')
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
  const before = u.depthMeters
  const diff = u.targetDepthMeters - u.depthMeters
  // Tiefenruder halten das Boot nur mit Fahrt; Wassereinbruch macht es schwer.
  // Anblasen (Soll 0 m) wirkt immer.
  const blowing = u.targetDepthMeters === 0
  // Mit Geschützbedienung an Deck wird erst nach deren Einsteigen geflutet
  const holdDive = u.diveDelayUntilMs != null && store.campaign.worldTimeMs < u.diveDelayUntilMs
  if (u.diveDelayUntilMs != null && !holdDive) u.diveDelayUntilMs = null
  const lift = DIVE_RATE.surface * Math.min(1, Math.max(0.25, Math.abs(u.speedKnots) / 4))
  const sink = !blowing && u.depthMeters > DEPTH.surfaceMax ? u.floodingRate * FLOOD_SINK_PER_T : 0
  if (diff < -0.01) {
    const up = blowing ? DIVE_RATE.surface : lift - sink
    if (up > 0) u.depthMeters -= Math.min(-diff, up * dt)
    else u.depthMeters += -up * dt
  } else {
    if (diff > 0.01 && !holdDive) {
      const rate = u.diveMode === 'alarm' ? DIVE_RATE.alarm : DIVE_RATE.normal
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
  }
  if (before !== u.targetDepthMeters && u.depthMeters === u.targetDepthMeters && u.targetDepthMeters > 0) {
    store.addLog(`Boot steht auf ${Math.round(u.targetDepthMeters)} m.`)
    if (u.diveMode === 'alarm') u.diveMode = 'normal'
  }
}

/**
 * Bewegung eines KI-Schiffs entlang seines Kurses.
 */
export function moveEntity(entity, dt) {
  const p = movePosition(entity.lat, entity.lon, entity.course, entity.speed * (dt / 3600))
  entity.lat = p.lat
  entity.lon = p.lon
}
