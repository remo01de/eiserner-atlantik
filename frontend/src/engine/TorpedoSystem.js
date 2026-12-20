// Torpedorohre, Vorhaltrechner (TVhRe) mit Koppelrechnung und Torpedoballistik.
import { angleDiff, bearingDeg, distanceNm, DEG, METERS_PER_NM, movePosition, normalize180, normalize360, toLocalNm } from '../utils/geo.js'
import { firingSolution, TORPEDO_SPECS } from '../utils/ballistics.js'
import { shipDimensions } from '../data/ships.js'
import { isLand } from '../data/coastline.js'
import { DEPTH, getRealism } from './uboatSpecs.js'
import { allShips } from './shipPositions.js'
import { activeOptic, opticFov, opticTrueBearing } from './optics.js'
import { applyTorpedoHit } from './DamageSystem.js'
import { deptEfficiency, subsystemFactor } from './CrewSystem.js'
import { emit } from './events.js'

export const TUBE_FLOOD_MS = 20 * 1000
export const RELOAD_MS = { bow: 15 * 60 * 1000, stern: 25 * 60 * 1000 }
export const MAX_GYRO = 90
const ARMING_DISTANCE_M = 300
const DUD_RATE = { G7a: 0.08, G7e: 0.15 } // Torpedokrise 1940/41 lässt grüßen
const TURN_RATE = 12 // °/s nach dem Ausstoß
const LAUNCH_OFFSET_M = 35 // Geradeauslauf vor dem Eindrehen
const TUBE_NAMES = ['I', 'II', 'III', 'IV', 'V', 'VI']
const KN_TO_MPS = METERS_PER_NM / 3600

export const tubeName = (id) => TUBE_NAMES[id - 1] ?? String(id)

export function freshTdcSources() {
  return { bearing: 'none', range: 'default', course: 'default', speed: 'default' }
}

function ensureTdcMeta(tdc) {
  tdc.sources ??= freshTdcSources()
  if (tdc.targetName === undefined) tdc.targetName = null
  if (tdc.targetShipId === undefined) tdc.targetShipId = null
  if (tdc.stale === undefined) tdc.stale = false
  if (tdc.staleReason === undefined) tdc.staleReason = null
  if (tdc.trackedCourseRef === undefined) tdc.trackedCourseRef = null
  if (tdc.trackedSpeedRef === undefined) tdc.trackedSpeedRef = null
  if (!Number.isFinite(tdc.salvoCount) || tdc.salvoCount < 1) tdc.salvoCount = 1
  if (!Number.isFinite(tdc.salvoSpreadDeg) || tdc.salvoSpreadDeg <= 0) tdc.salvoSpreadDeg = 2
}

function findTrackedShip(store, shipId) {
  for (const cand of allShips(store)) {
    if (cand.ship.id === shipId && !cand.ship.sunk) return cand
  }
  return null
}

/** Steht aktuell eine einsatzbereite optische Sicht (Brücke/UZO oder ausgefahrenes, intaktes Sehrohr) zur Verfügung? */
function hasUsableOptic(store) {
  const optic = activeOptic(store)
  if (!optic) return false
  if (optic === 'periscope' && subsystemFactor(store, 'periscope') <= 0) return false
  return true
}

/**
 * Prüft, ob die gegebene rechtweisende Peilung im aktuellen Sichtfeld liegt.
 * Auf der Brücke beobachten die Ausgucks rundum (360°); im Sehrohr zählt das Okular-Gesichtsfeld.
 */
function isTargetInOpticView(store, targetBearing) {
  const optic = activeOptic(store)
  if (!optic) return false
  if (optic === 'bridge') return true
  if (subsystemFactor(store, 'periscope') <= 0) return false
  const scopeBearing = opticTrueBearing(store, 'periscope')
  const halfFov = opticFov(store, 'periscope') / 2 + 4
  return Math.abs(angleDiff(scopeBearing, targetBearing)) <= halfFov
}

function hasVisualContact(store, entityId, shipId) {
  if (!hasUsableOptic(store)) return false
  const now = store.campaign.worldTimeMs
  return (store.contacts ?? []).some(
    (c) =>
      !c.lost &&
      c.source === 'visual' &&
      (c.entityId === entityId || c.entityId === shipId) &&
      (c.visualMs == null || now - c.visualMs <= 20 * 1000),
  )
}

/** Liefert true, solange eine optische TVhRe-Peilung aktuell aktiv durch Brücke/Sehrohr gedeckt ist. */
export function isOpticMeasurementActive(store) {
  const tdc = store.uboat?.tdc
  if (!tdc?.hasData || tdc.sources?.bearing !== 'optic') return false
  if (!hasUsableOptic(store)) return false
  if (tdc.targetShipId) {
    const tracked = findTrackedShip(store, tdc.targetShipId)
    if (!tracked) return false
    if (!hasVisualContact(store, tracked.entity.id, tracked.ship.id)) return false
    const trueBrg = bearingDeg(store.uboat.lat, store.uboat.lon, tracked.pose.lat, tracked.pose.lon)
    return isTargetInOpticView(store, trueBrg)
  }
  if (tdc.inputTimeMs == null) return false
  const ageMs = store.campaign.worldTimeMs - tdc.inputTimeMs
  return ageMs >= 0 && ageMs <= 60 * 1000 && isTargetInOpticView(store, tdc.targetBearing)
}

// ---------------------------------------------------------------------------
// Rohre
// ---------------------------------------------------------------------------

export function selectedTube(store) {
  return store.uboat.tubes.find((t) => t.id === store.uboat.tdc.selectedTube)
}

export function floodTube(store, id) {
  const t = store.uboat.tubes.find((x) => x.id === id)
  if (!t || t.status !== 'loaded') return false
  const tubeFac = subsystemFactor(store, 'tubes')
  if (tubeFac <= 0) {
    store.addLog('Torpedorohre ausgefallen – Reparatur in der Zentrale anweisen.', 'warn')
    return false
  }
  const speed = Math.max(0.4, deptEfficiency(store.uboat.crew?.torpedo) * tubeFac)
  t.status = 'flooding'
  t.readyAtMs = store.campaign.worldTimeMs + Math.round(TUBE_FLOOD_MS / speed)
  store.addLog(`Rohr ${tubeName(id)} bewässern.`)
  store.$audio?.voice?.('tube_flood', { priority: 0 })
  return true
}

function updateTubes(store) {
  const now = store.campaign.worldTimeMs
  const tubeFac = subsystemFactor(store, 'tubes')
  const reloadSpeed = Math.max(0.4, deptEfficiency(store.uboat.crew?.torpedo) * Math.max(0.35, tubeFac))
  for (const t of store.uboat.tubes) {
    if (t.status === 'flooding' && now >= t.readyAtMs) {
      t.status = 'ready'
      store.addLog(`Rohr ${tubeName(t.id)} klar.`)
      store.$audio?.voice?.('tube_ready', { priority: 0 })
    } else if (t.status === 'empty' && store.uboat.reserveTorpedoes > 0 && !t.reloadAtMs && tubeFac > 0) {
      t.reloadAtMs = now + Math.round(RELOAD_MS[t.location] / reloadSpeed)
      t.status = 'reloading'
      store.uboat.reserveTorpedoes--
    } else if (t.status === 'reloading' && now >= t.reloadAtMs) {
      t.status = 'loaded'
      t.loaded = true
      t.reloadAtMs = null
      store.addLog(`Rohr ${tubeName(t.id)} nachgeladen.`)
    }
  }
}

// ---------------------------------------------------------------------------
// Vorhaltrechner
// ---------------------------------------------------------------------------

/** Geschätzte Zielposition jetzt (Koppelrechnung aus der letzten Eingabe). */
export function tdcTargetEstimate(store) {
  const tdc = store.uboat.tdc
  if (!tdc.hasData) return null
  const hours = (store.campaign.worldTimeMs - tdc.inputTimeMs) / 3600000
  return movePosition(tdc.anchorLat, tdc.anchorLon, tdc.targetCourse, tdc.targetSpeedKnots * hours)
}

/** Neue Ankerposition aus Peilung und Entfernung vom eigenen Boot. */
function setAnchor(store, trueBearing, rangeMeters) {
  const tdc = store.uboat.tdc
  const p = movePosition(store.uboat.lat, store.uboat.lon, trueBearing, rangeMeters / METERS_PER_NM)
  tdc.anchorLat = p.lat
  tdc.anchorLon = p.lon
  tdc.inputTimeMs = store.campaign.worldTimeMs
  tdc.hasData = true
}

/** Peilung (und optional Entfernung) von Optik oder Horchraum übernehmen. */
export function tdcTakeOptics(store, trueBearing, rangeMeters, meta = {}) {
  const tdc = store.uboat.tdc
  ensureTdcMeta(tdc)
  const bearingSource = meta.source ?? 'optic'
  const prevShipId = tdc.targetShipId
  const nextShipId =
    meta.targetShipId !== undefined
      ? meta.targetShipId
      : bearingSource === 'hydrophone' || bearingSource === 'optic'
        ? null
        : tdc.targetShipId
  const targetChanged = !tdc.hasData || nextShipId !== prevShipId
  const switchedShip = prevShipId != null && nextShipId !== prevShipId

  tdc.sources.bearing = bearingSource
  tdc.stale = false
  tdc.staleReason = null
  if (rangeMeters != null) {
    tdc.sources.range = meta.rangeSource ?? 'stadimeter'
  } else if (
    tdc.sources.range === 'none' ||
    !tdc.hasData ||
    switchedShip ||
    (targetChanged && tdc.sources.range !== 'manual')
  ) {
    tdc.sources.range = 'default'
  }
  if (targetChanged) {
    if (switchedShip || tdc.sources.course !== 'manual') tdc.sources.course = 'default'
    if (switchedShip || tdc.sources.speed !== 'manual') tdc.sources.speed = 'default'
  }
  tdc.targetShipId = nextShipId
  if (meta.targetName !== undefined) {
    tdc.targetName = meta.targetName
  } else if (bearingSource === 'hydrophone') {
    tdc.targetName = 'Horchziel'
  } else if (!tdc.targetShipId) {
    tdc.targetName = null
  }
  if (!tdc.targetShipId) {
    tdc.trackedCourseRef = null
    tdc.trackedSpeedRef = null
  } else if (targetChanged || tdc.trackedCourseRef == null || tdc.trackedSpeedRef == null) {
    const tracked = findTrackedShip(store, tdc.targetShipId)
    tdc.trackedCourseRef = tracked ? tracked.pose.course : null
    tdc.trackedSpeedRef = tracked ? tracked.pose.speed : null
  }
  setAnchor(store, trueBearing, rangeMeters ?? tdc.targetRangeMeters)
  updateTdc(store)
}

/** Einzelnen Wert am Rechner einstellen; die Koppelrechnung läuft vom aktuellen Schätzort weiter. */
export function tdcSetValue(store, field, value) {
  const tdc = store.uboat.tdc
  ensureTdcMeta(tdc)
  if (tdc.hasData) {
    const est = tdcTargetEstimate(store)
    tdc.anchorLat = est.lat
    tdc.anchorLon = est.lon
    tdc.inputTimeMs = store.campaign.worldTimeMs
  }
  const tracked = tdc.targetShipId ? findTrackedShip(store, tdc.targetShipId) : null
  if (field === 'targetRangeMeters') {
    tdc.targetRangeMeters = value
    tdc.sources.range = 'manual'
    // Ohne Peilung nur vormerken – der Anker entsteht erst mit der Übernahme von der Optik
    if (!tdc.hasData) return
    setAnchor(store, bearingDeg(store.uboat.lat, store.uboat.lon, tdc.anchorLat, tdc.anchorLon), value)
  } else if (field === 'targetCourse') {
    tdc.targetCourse = normalize360(value)
    tdc.sources.course = 'manual'
    if (tracked) tdc.trackedCourseRef = tracked.pose.course
  } else if (field === 'targetSpeedKnots') {
    tdc.targetSpeedKnots = Math.max(0, value)
    tdc.sources.speed = 'manual'
    if (tracked) tdc.trackedSpeedRef = tracked.pose.speed
  }
  tdc.stale = false
  tdc.staleReason = null
  updateTdc(store)
}

/** Hilfe: exakte Zieldaten eines erfassten Schiffs einspeisen (im Realismusgrad „Realistisch“ gesperrt). */
export function tdcAutoFill(store, target) {
  if (!getRealism(store.campaign.realism).tdcAutoFill) {
    store.addLog('Realismusgrad „Realistisch“: Zieldaten müssen manuell gemessen und eingestellt werden.', 'warn')
    return false
  }
  const tdc = store.uboat.tdc
  ensureTdcMeta(tdc)
  tdc.targetShipId = target.ship?.id ?? null
  tdc.targetName = target.ship?.name && target.ship?.type ? `${target.ship.name} (${target.ship.type})` : (target.ship?.type ?? null)
  tdc.sources = { bearing: 'optic', range: 'auto', course: 'auto', speed: 'auto' }
  tdc.targetCourse = normalize360(target.pose.course)
  tdc.targetSpeedKnots = Math.round(target.pose.speed * 10) / 10
  tdc.trackedCourseRef = target.pose.course
  tdc.trackedSpeedRef = target.pose.speed
  tdc.anchorLat = target.pose.lat
  tdc.anchorLon = target.pose.lon
  tdc.inputTimeMs = store.campaign.worldTimeMs
  tdc.hasData = true
  tdc.stale = false
  tdc.staleReason = null
  updateTdc(store)
  return true
}

export function tdcClear(store) {
  const tdc = store.uboat.tdc
  tdc.hasData = false
  tdc.targetShipId = null
  tdc.targetName = null
  tdc.targetCourse = 90
  tdc.targetSpeedKnots = 8
  tdc.targetRangeMeters = 1800
  tdc.sources = freshTdcSources()
  tdc.stale = false
  tdc.staleReason = null
  tdc.trackedCourseRef = null
  tdc.trackedSpeedRef = null
  tdc.solution = null
  tdc.calculatedGyroAngle = 0
}

/** Lage nach dem Ausstoß: Torpedo läuft 35 m geradeaus und dreht dann mit TURN_RATE auf den Schusswinkel. */
function turnEndPoint(launchHeading, aim, speedMps) {
  const d = normalize180(aim - launchHeading)
  const th = Math.abs(d) * DEG
  const r = speedMps / (TURN_RATE * DEG)
  const fwd = LAUNCH_OFFSET_M + r * Math.sin(th)
  const right = Math.sign(d) * r * (1 - Math.cos(th))
  const h = launchHeading * DEG
  return {
    x: fwd * Math.sin(h) + right * Math.cos(h),
    y: fwd * Math.cos(h) - right * Math.sin(h),
    time: Math.abs(d) / TURN_RATE + LAUNCH_OFFSET_M / speedMps,
    arc: LAUNCH_OFFSET_M + r * th,
  }
}

/**
 * Schusslösung mit Rohrparallaxe: Der Drehkreis versetzt den Torpedo vor dem Geradeauslauf.
 * Iteriert: Schusswinkel → Drehende → Sinussatz-Lösung ab dort → neuer Schusswinkel.
 */
export function solveWithTurn({ own, target, launchHeading, targetCourse, targetSpeedKnots, spec }) {
  const vP = spec.speedKnots * KN_TO_MPS
  const rel = toLocalNm(own.lat, own.lon, target.lat, target.lon)
  const T0 = { x: rel.x * METERS_PER_NM, y: rel.y * METERS_PER_NM }
  const vT = targetSpeedKnots * KN_TO_MPS
  const vx = vT * Math.sin(targetCourse * DEG)
  const vy = vT * Math.cos(targetCourse * DEG)
  let aim = normalize360((Math.atan2(T0.x, T0.y) / DEG))
  let sol = null
  for (let i = 0; i < 6; i++) {
    const P = turnEndPoint(launchHeading, aim, vP)
    const dx = T0.x + vx * P.time - P.x
    const dy = T0.y + vy * P.time - P.y
    sol = firingSolution({
      ownHeading: launchHeading,
      trueBearing: normalize360(Math.atan2(dx, dy) / DEG),
      rangeMeters: Math.hypot(dx, dy),
      targetCourse,
      targetSpeedKnots,
      torpedoSpeedKnots: spec.speedKnots,
      torpedoRangeMeters: spec.rangeMeters - P.arc,
    })
    if (sol.aimBearing == null) return sol
    const converged = Math.abs(normalize180(sol.aimBearing - aim)) < 0.01
    aim = sol.aimBearing
    if (converged) break
  }
  const P = turnEndPoint(launchHeading, aim, vP)
  return {
    ...sol,
    // Lagewinkel bleibt der vom Boot aus gemessene
    aob: firingSolution({ ownHeading: launchHeading, trueBearing: normalize360(Math.atan2(T0.x, T0.y) / DEG), rangeMeters: Math.hypot(T0.x, T0.y), targetCourse, targetSpeedKnots, torpedoSpeedKnots: spec.speedKnots }).aob,
    aimBearing: aim,
    gyroAngle: normalize180(aim - launchHeading),
    runTimeSeconds: (sol.runTimeSeconds ?? 0) + P.time,
    runDistanceMeters: (sol.runDistanceMeters ?? 0) + P.arc,
  }
}

/** Schusslösung für das gewählte Rohr laufend nachführen. */
export function updateTdc(store) {
  const u = store.uboat
  const tdc = u.tdc
  ensureTdcMeta(tdc)
  const tracked = tdc.hasData && tdc.targetShipId ? findTrackedShip(store, tdc.targetShipId) : null
  if (tdc.hasData && tdc.targetShipId && !tracked) {
    tdcClear(store)
    return
  }
  const tube = selectedTube(store)
  if (!tdc.hasData || !tube) {
    tdc.solution = null
    tdc.calculatedGyroAngle = 0
    return
  }

  // Bei Kurs-/Fahrtänderung des verfolgten Ziels (z. B. Treffer, Zickzack, Verlangsamung) nachführen oder als veraltet markieren
  let stale = Boolean(tdc.stale)
  let staleReason = tdc.staleReason ?? null
  const src = tdc.sources
  if (
    tracked &&
    hasVisualContact(store, tracked.entity.id, tracked.ship.id) &&
    isTargetInOpticView(store, bearingDeg(u.lat, u.lon, tracked.pose.lat, tracked.pose.lon))
  ) {
    const refCourse = tdc.trackedCourseRef ?? tracked.pose.course
    const refSpeed = tdc.trackedSpeedRef ?? tracked.pose.speed
    const courseDrifted = src.course !== 'default' && Math.abs(angleDiff(refCourse, tracked.pose.course)) > 8
    const speedDrifted = src.speed !== 'default' && Math.abs(refSpeed - tracked.pose.speed) > 0.8
    const autoTracked = src.course === 'auto' && src.speed === 'auto'
    if (courseDrifted || speedDrifted) {
      if (autoTracked) {
        tdc.anchorLat = tracked.pose.lat
        tdc.anchorLon = tracked.pose.lon
        tdc.targetCourse = normalize360(tracked.pose.course)
        tdc.targetSpeedKnots = Math.round(tracked.pose.speed * 10) / 10
        tdc.trackedCourseRef = tracked.pose.course
        tdc.trackedSpeedRef = tracked.pose.speed
        tdc.inputTimeMs = store.campaign.worldTimeMs
        stale = false
        staleReason = null
      } else {
        stale = true
        staleReason =
          tracked.ship.state === 'damaged' || tracked.ship.state === 'sinking'
            ? 'Ziel wurde getroffen und ändert Kurs/Fahrt – Zieldaten im TVhRe aktualisieren!'
            : 'Ziel hat Kurs oder Fahrt geändert – Zieldaten im TVhRe aktualisieren!'
      }
    }
  }
  if (!stale && store.campaign.worldTimeMs - tdc.inputTimeMs > 15 * 60 * 1000) {
    stale = true
    staleReason = 'Zieldaten über 15 min alt – Peilung, Kurs und Fahrt neu prüfen.'
  }
  tdc.stale = stale
  tdc.staleReason = staleReason

  const est = tdcTargetEstimate(store)
  const rangeM = distanceNm(u.lat, u.lon, est.lat, est.lon) * METERS_PER_NM
  const brg = bearingDeg(u.lat, u.lon, est.lat, est.lon)
  tdc.targetBearing = brg
  tdc.targetRangeMeters = Math.round(rangeM)
  const spec = TORPEDO_SPECS[tube.type]
  const launchHeading = tube.location === 'stern' ? normalize360(u.heading + 180) : u.heading
  const sol = solveWithTurn({
    own: { lat: u.lat, lon: u.lon },
    target: est,
    launchHeading,
    targetCourse: tdc.targetCourse,
    targetSpeedKnots: tdc.targetSpeedKnots,
    spec,
  })
  if (sol.valid && Math.abs(sol.gyroAngle) > MAX_GYRO) {
    sol.valid = false
    sol.reason = `Schusswinkel ${Math.round(sol.gyroAngle)}° – Boot andrehen`
  }
  const hasDefaults = src.range === 'default' || src.course === 'default' || src.speed === 'default'
  const quality = !sol.valid
    ? 'invalid'
    : stale
      ? 'stale'
      : hasDefaults || src.bearing === 'hydrophone' || !tdc.targetShipId
        ? 'estimated'
        : 'confirmed'
  tdc.solution = {
    valid: sol.valid,
    quality,
    opticLive: isOpticMeasurementActive(store),
    reason: sol.reason,
    aob: sol.aob,
    gyroAngle: sol.gyroAngle ?? 0,
    aimBearing: sol.aimBearing ?? brg,
    runTimeSeconds: sol.runTimeSeconds ?? 0,
    runDistanceMeters: sol.runDistanceMeters ?? 0,
    maxRangeMeters: spec.rangeMeters,
  }
  tdc.calculatedGyroAngle = Math.round((sol.gyroAngle ?? 0) * 10) / 10
}

/** Liefert die berechneten Torpedobahnen (inkl. Fächer) für die Seekarten-Vorschau. */
export function tdcPreviewTracks(store) {
  const u = store.uboat
  const tdc = u.tdc
  const sol = tdc.solution
  const tube = selectedTube(store)
  if (!tdc.hasData || !sol || !tube) return null
  ensureTdcMeta(tdc)
  const spec = TORPEDO_SPECS[tube.type]
  const count = Math.max(1, Math.min(tube.location === 'stern' ? 1 : 4, Math.round(tdc.salvoCount || 1)))
  const spread = Math.max(0.5, Math.min(6, Number(tdc.salvoSpreadDeg) || 2))
  const launchHeading = tube.location === 'stern' ? normalize360(u.heading + 180) : u.heading
  const baseAim = sol.valid ? sol.aimBearing : launchHeading
  const distM = sol.valid ? sol.runDistanceMeters : Math.min(spec.rangeMeters, tdc.targetRangeMeters)
  const tracks = []
  for (let i = 0; i < count; i++) {
    const offset = count === 1 ? 0 : (i - (count - 1) / 2) * spread
    const aimBearing = normalize360(baseAim + offset)
    const end = movePosition(u.lat, u.lon, aimBearing, distM / METERS_PER_NM)
    tracks.push({ aimBearing, endLat: end.lat, endLon: end.lon })
  }
  const est = tdcTargetEstimate(store)
  return {
    valid: sol.valid,
    quality: sol.quality,
    runDistanceMeters: distM,
    maxRangeMeters: spec.rangeMeters,
    targetLat: est?.lat ?? null,
    targetLon: est?.lon ?? null,
    tracks,
  }
}

// ---------------------------------------------------------------------------
// Schießen
// ---------------------------------------------------------------------------

/** @returns {{ ok: boolean, message: string, launched?: number }} */
export function fireTorpedo(store, opts = {}) {
  const u = store.uboat
  ensureTdcMeta(u.tdc)
  const tube = selectedTube(store)
  const name = tubeName(u.tdc.selectedTube)
  const fail = (message) => {
    store.addLog(message, 'warn')
    return { ok: false, message }
  }
  if (store.campaign.gameOver) return fail('Boot verloren.')
  if (subsystemFactor(store, 'tubes') <= 0) return fail('Torpedorohre ausgefallen – Reparatur nötig.')
  if (u.depthMeters > DEPTH.periscopeMax + 1) return fail(`Zu tief zum Schießen (${Math.round(u.depthMeters)} m).`)
  if (!tube) return fail('Kein Rohr gewählt.')
  if (tube.status === 'loaded') return fail(`Rohr ${name} ist nicht bewässert.`)
  if (tube.status === 'flooding') return fail(`Rohr ${name} wird noch bewässert.`)
  if (tube.status !== 'ready') return fail(`Rohr ${name} ist leer.`)

  updateTdc(store)
  const sol = u.tdc.solution
  const stern = tube.location === 'stern'
  const launchHeading = stern ? normalize360(u.heading + 180) : u.heading
  const baseAim = sol?.valid ? sol.aimBearing : launchHeading
  const requestedCount = Math.max(1, Math.min(stern ? 1 : 4, Math.round(opts.count ?? u.tdc.salvoCount ?? 1)))
  const spreadDeg = Math.max(0.5, Math.min(6, Number(opts.spreadDeg ?? u.tdc.salvoSpreadDeg ?? 2)))

  // Klare Rohre derselben Seite sammeln (beginnend mit dem gewählten Rohr)
  const fireTubes = [tube]
  if (requestedCount > 1) {
    for (const t of u.tubes) {
      if (fireTubes.length >= requestedCount) break
      if (t.id !== tube.id && t.location === tube.location && t.status === 'ready') fireTubes.push(t)
    }
  }

  const n = fireTubes.length
  const launchedNames = []
  let lastTorpedo = null
  for (let i = 0; i < n; i++) {
    const t = fireTubes[i]
    const spec = TORPEDO_SPECS[t.type]
    const offset = n === 1 ? 0 : (i - (n - 1) / 2) * spreadDeg
    const aim = normalize360(baseAim + offset)
    const start = { lat: u.lat, lon: u.lon }
    const torpedo = {
      id: store.nextId('t'),
      kind: 'torpedo',
      type: t.type,
      tube: t.id,
      lat: start.lat,
      lon: start.lon,
      startLat: start.lat,
      startLon: start.lon,
      heading: launchHeading,
      targetHeading: aim,
      speed: spec.speedKnots,
      depth: t.depth,
      runMeters: 0,
      maxRange: spec.rangeMeters,
      expectedRunSeconds: sol?.valid ? sol.runTimeSeconds : null,
      launchedMs: store.campaign.worldTimeMs,
      wake: spec.wake,
    }
    store.entities.push(torpedo)
    t.status = 'empty'
    t.loaded = false
    t.reloadAtMs = null
    launchedNames.push(tubeName(t.id))
    lastTorpedo = torpedo
  }
  if (store.campaign.patrolStats) store.campaign.patrolStats.torpedoesFired += n

  const gyro = normalize180(baseAim - launchHeading)
  const runText = sol?.valid ? ` Laufzeit ${Math.round(sol.runTimeSeconds)} s.` : ' Ohne Schusslösung (Geradeauslauf).'
  if (n > 1) {
    store.addLog(
      `Fächerschuss (${n} Torpedos, Rohre ${launchedNames.join(', ')}, ±${spreadDeg.toFixed(1)}°) – los! Schusswinkel ${gyro >= 0 ? '+' : ''}${gyro.toFixed(1)}°.${runText}`,
      'alarm',
    )
  } else {
    store.addLog(
      `Rohr ${name} – los! ${tube.type}, Schusswinkel ${gyro >= 0 ? '+' : ''}${gyro.toFixed(1)}°, Tiefe ${tube.depth} m.${runText}`,
      'alarm',
    )
  }
  emit('torpedoLaunch', { id: lastTorpedo.id, stern, count: n })

  // Nächstes klares Rohr gleicher Seite automatisch wählen
  const next = u.tubes.find((t) => t.status === 'ready' && t.location === tube.location) ?? u.tubes.find((t) => t.status === 'ready')
  if (next) u.tdc.selectedTube = next.id
  updateTdc(store)
  return { ok: true, message: n > 1 ? `Fächer (${n} Torpedos) los` : `Rohr ${name} los`, launched: n }
}

// ---------------------------------------------------------------------------
// Torpedolauf
// ---------------------------------------------------------------------------

function endTorpedo(store, t) {
  t.done = true
}

/** Trifft das Segment p0→p1 (lokale m, Nord/Ost) den Rumpf? Liefert Bruchteil 0..1 oder null. */
function segmentHitsHull(p0, p1, pose, dims, own) {
  const c = toLocalNm(own.lat, own.lon, pose.lat, pose.lon)
  const cx = c.x * METERS_PER_NM
  const cy = c.y * METERS_PER_NM
  const h = pose.course * DEG
  const fx = Math.sin(h) // Bugrichtung
  const fy = Math.cos(h)
  const steps = Math.max(1, Math.ceil(Math.hypot(p1.x - p0.x, p1.y - p0.y) / 4))
  for (let i = 0; i <= steps; i++) {
    const k = i / steps
    const x = p0.x + (p1.x - p0.x) * k - cx
    const y = p0.y + (p1.y - p0.y) * k - cy
    const along = x * fx + y * fy
    const across = x * fy - y * fx
    // Rumpf vorne und achtern verjüngt
    const halfL = dims.length / 2
    if (Math.abs(along) > halfL) continue
    const taper = Math.abs(along) > halfL * 0.6 ? 1 - (Math.abs(along) - halfL * 0.6) / (halfL * 0.4) * 0.8 : 1
    if (Math.abs(across) <= (dims.beam / 2) * taper) return k
  }
  return null
}

export function updateTorpedoes(store, dt) {
  const own = { lat: store.uboat.lat, lon: store.uboat.lon }
  const torpedoes = store.entities.filter((e) => e.kind === 'torpedo' && !e.done)
  for (const t of torpedoes) {
    const turn = t.runMeters >= LAUNCH_OFFSET_M ? angleDiff(t.heading, t.targetHeading) : 0
    const maxTurn = TURN_RATE * dt
    t.heading = normalize360(t.heading + Math.max(-maxTurn, Math.min(maxTurn, turn)))
    const stepM = t.speed * KN_TO_MPS * dt
    const prevLat = t.lat
    const prevLon = t.lon
    const p = movePosition(t.lat, t.lon, t.heading, stepM / METERS_PER_NM)
    if (isLand(p.lat, p.lon)) {
      store.addLog(`Torpedo aus Rohr ${tubeName(t.tube)} an der Küste aufgelaufen.`, 'warn')
      endTorpedo(store, t)
      continue
    }
    t.lat = p.lat
    t.lon = p.lon
    t.runMeters += stepM

    // Treffer prüfen (lokale Koordinaten um das eigene Boot)
    const a = toLocalNm(own.lat, own.lon, prevLat, prevLon)
    const b = toLocalNm(own.lat, own.lon, t.lat, t.lon)
    const p0 = { x: a.x * METERS_PER_NM, y: a.y * METERS_PER_NM }
    const p1 = { x: b.x * METERS_PER_NM, y: b.y * METERS_PER_NM }
    let hit = null
    for (const cand of allShips(store)) {
      if (cand.ship.state === 'sinking') continue
      if (distanceNm(t.lat, t.lon, cand.pose.lat, cand.pose.lon) > 0.5) continue
      const dims = shipDimensions(cand.ship)
      if (t.depth > dims.draft + 0.3) continue // läuft unter dem Kiel durch
      const k = segmentHitsHull(p0, p1, cand.pose, dims, own)
      if (k != null && (!hit || k < hit.k)) hit = { ...cand, k }
    }
    if (hit) {
      const name = hit.ship.name
      const stats = store.campaign.patrolStats
      if (t.runMeters < ARMING_DISTANCE_M) {
        if (stats) stats.torpedoDuds++
        store.addLog(`Aufschlag an ${name} – Torpedo noch nicht scharf!`, 'warn')
        emit('dud', { lat: t.lat, lon: t.lon })
      } else if (Math.random() < DUD_RATE[t.type] * getRealism(store.campaign.realism).dudScale) {
        if (stats) stats.torpedoDuds++
        store.addLog(`Torpedoversager! Aufschlag an ${name} ohne Detonation.`, 'warn')
        emit('dud', { lat: t.lat, lon: t.lon })
      } else {
        if (stats) stats.torpedoHits++
        applyTorpedoHit(store, hit.entity, hit.ship, hit.pose, t)
      }
      endTorpedo(store, t)
      continue
    }
    if (t.runMeters >= t.maxRange) {
      store.addLog(`Torpedo aus Rohr ${tubeName(t.tube)}: Laufstrecke erschöpft – Fehlschuss.`, 'warn')
      endTorpedo(store, t)
    }
  }
  if (torpedoes.some((t) => t.done)) {
    store.entities = store.entities.filter((e) => !(e.kind === 'torpedo' && e.done))
  }
}

/** Ein Simulationsschritt für Rohre, Rechner und laufende Torpedos. */
export function updateWeapons(store, dt) {
  updateTubes(store)
  updateTorpedoes(store, dt)
  updateTdc(store)
}

export function hasRunningTorpedoes(store) {
  return store.entities.some((e) => e.kind === 'torpedo')
}
