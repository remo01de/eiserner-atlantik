// 8,8-cm-Deckgeschütz (SK C/35) – PRD 4.2: „aufgetaucht: Brücke & Deckgeschütz aktiv“.
//
// Ablauf: Geschützbedienung an Deck (45 s) → Visierentfernung einstellen → Schuss.
// Die Granate fliegt (≈ 600 m/s im Mittel); beim Aufschlag wird gegen die Silhouette
// der Schiffe geprüft. Fehlschüsse werden beobachtet („kurz“, „weit“, „links/rechts“),
// damit der Richtschütze korrigieren kann.
import { DEG, distanceNm, METERS_PER_NM, movePosition, normalize180, normalize360, toLocalNm } from '../utils/geo.js'
import { shipDimensions } from '../data/ships.js'
import { allShips } from './shipPositions.js'
import { applyShellHit } from './DamageSystem.js'
import { emit } from './events.js'
import { DEPTH } from './uboatSpecs.js'

export const GUN = {
  rounds: 220,
  manningMs: 45 * 1000,
  diveDelayMs: 15 * 1000, // Bedienung muss erst einsteigen
  intervalMs: 5 * 1000, // praktische Feuergeschwindigkeit
  muzzleVelocity: 760, // m/s
  meanVelocity: 600, // m/s über die Flugbahn (Luftwiderstand)
  minRange: 300,
  maxRange: 8000,
  maxWaveHeight: 3.0, // darüber spült die See die Bedienung vom Deck
  blockedAftArc: 30, // ± Grad achteraus: Turm verdeckt
  sightFov: 12,
  height: 3.0, // Augenhöhe am Geschützvisier (m über Wasser)
}

const G = 9.81
const NEVER = Number.MIN_SAFE_INTEGER
const gauss = () => (Math.random() + Math.random() + Math.random() + Math.random() - 2) * 0.866

export function freshDeckGun() {
  return { manned: false, manningUntilMs: null, ammo: GUN.rounds, nextShotMs: NEVER, rangeSetting: 2000 }
}

function gun(store) {
  store.uboat.deckGun ??= freshDeckGun()
  return store.uboat.deckGun
}

const surfaced = (store) => store.uboat.depthMeters <= DEPTH.surfaceMax

// ---------------------------------------------------------------------------
// Bedienung
// ---------------------------------------------------------------------------

/** Geschützbedienung an Deck schicken. @returns {{ ok: boolean, message: string }} */
export function manGun(store) {
  const g = gun(store)
  const fail = (message) => {
    store.addLog(message, 'warn')
    return { ok: false, message }
  }
  if (!surfaced(store) || store.uboat.targetDepthMeters > 0) return fail('Geschütz nur aufgetaucht besetzbar.')
  if (store.weather.waveHeightMeters > GUN.maxWaveHeight) return fail(`Seegang ${store.weather.waveHeightMeters.toFixed(1)} m – Geschütz nicht besetzbar.`)
  if (g.manned || g.manningUntilMs) return { ok: true, message: 'bereits besetzt' }
  g.manningUntilMs = store.campaign.worldTimeMs + GUN.manningMs
  store.addLog('Geschützbedienung an Deck! Munition mannen.')
  store.$audio?.voice?.('gun_manning', { priority: 0 })
  return { ok: true, message: 'Bedienung geht an Deck' }
}

/** Bedienung einsteigen lassen. */
export function unmanGun(store, reason) {
  const g = gun(store)
  if (!g.manned && !g.manningUntilMs) return
  g.manned = false
  g.manningUntilMs = null
  if (reason) store.addLog(reason)
}

/** Vor dem Tauchen: Bedienung muss erst unter Deck. @returns Verzögerung in ms */
export function diveDelayForGun(store) {
  const g = gun(store)
  if (!g.manned && !g.manningUntilMs) return 0
  unmanGun(store, 'Geschützbedienung einsteigen! Verschlüsse dicht.')
  return GUN.diveDelayMs
}

// ---------------------------------------------------------------------------
// Ballistik
// ---------------------------------------------------------------------------

/** Fallwinkel (rad) – flache Flugbahn mit Aufschlag für den Luftwiderstand. */
export function fallAngle(rangeM) {
  return Math.atan((1.6 * G * rangeM) / (2 * GUN.muzzleVelocity ** 2))
}

/** Streuung (1σ) für Entfernung (m) und Seitenrichtung (°). */
export function dispersion(store, rangeM) {
  const sea = 1 + Math.max(0, store.weather.waveHeightMeters - 1) * 0.35
  const night = store.environment.dayPhase === 'night' ? 1.4 : store.environment.dayPhase === 'dusk' ? 1.15 : 1
  const moving = Math.abs(store.uboat.speedKnots) > 8 ? 1.3 : 1
  const k = sea * night * moving
  return { range: (0.012 * rangeM + 15) * k, bearing: 0.25 * k }
}

/**
 * Wo trifft eine Granate? Liefert das erste Schiff entlang der Flugbahn oder die
 * Beobachtung relativ zum nächstgelegenen Schiff.
 * @param {{ lat, lon }} from Abschussort
 * @param {number} bearing rechtweisend (°)
 * @param {number} rangeM Aufschlagentfernung (m)
 * @param {Iterable<{ entity, ship, pose }>} ships
 */
export function resolveImpact(from, bearing, rangeM, ships) {
  const ux = Math.sin(bearing * DEG)
  const uy = Math.cos(bearing * DEG)
  const tanFall = Math.tan(fallAngle(rangeM))
  let hit = null
  let nearest = null
  for (const cand of ships) {
    if (cand.ship.state === 'sinking') continue
    const l = toLocalNm(from.lat, from.lon, cand.pose.lat, cand.pose.lon)
    const tx = l.x * METERS_PER_NM
    const ty = l.y * METERS_PER_NM
    const along = tx * ux + ty * uy // Entfernung des Schiffsmittelpunkts entlang der Schusslinie
    if (along < 0) continue
    const lateral = tx * uy - ty * ux // > 0: Ziel rechts der Schusslinie
    const dims = shipDimensions(cand.ship)
    const fx = Math.sin(cand.pose.course * DEG)
    const fy = Math.cos(cand.pose.course * DEG)
    const cosRel = Math.abs(fx * ux + fy * uy)
    const sinRel = Math.abs(fx * uy - fy * ux)
    const halfDepth = (dims.length / 2) * cosRel + (dims.beam / 2) * sinRel // Ausdehnung längs der Schusslinie
    const halfWidth = (dims.length / 2) * sinRel + (dims.beam / 2) * cosRel // Ausdehnung quer dazu
    const near = along - halfDepth
    const far = along + halfDepth
    const height = dims.freeboard + 6 // Rumpf + Aufbauten
    const onLine = Math.abs(lateral) <= halfWidth + 1.5
    // Die fallende Granate trifft, wenn sie auf Höhe des Schiffs noch unter dessen Oberkante ist
    const rangeOk = rangeM >= near - 3 && (rangeM <= far || (rangeM - far) * tanFall <= height)
    if (onLine && rangeOk) {
      if (!hit || near < hit.near) hit = { ...cand, near }
    }
    const score = Math.abs(lateral) + Math.abs(rangeM - along) * 0.25
    if (!nearest || score < nearest.score) {
      nearest = { ...cand, score, lateral, halfWidth, near, far, window: far + height / tanFall }
    }
  }
  if (hit) return { hit }
  if (!nearest || nearest.score > 1500) return { hit: null, spot: null }
  // Beobachtung
  const parts = []
  if (rangeM < nearest.near) parts.push(`kurz, ca. ${Math.max(25, Math.round((nearest.near - rangeM) / 25) * 25)} m`)
  else if (rangeM > nearest.window) parts.push(`weit, ca. ${Math.max(25, Math.round((rangeM - nearest.window) / 25) * 25)} m`)
  if (Math.abs(nearest.lateral) > nearest.halfWidth) parts.push(nearest.lateral > 0 ? 'links vorbei' : 'rechts vorbei')
  return { hit: null, spot: { text: parts.join(', ') || 'knapp daneben', ship: nearest.ship } }
}

// ---------------------------------------------------------------------------
// Feuern
// ---------------------------------------------------------------------------

export function gunBearing(store) {
  return normalize360(store.uboat.heading + store.optics.gunYaw)
}

/** @returns {{ ok: boolean, message: string }} */
export function fireDeckGun(store) {
  const g = gun(store)
  const now = store.campaign.worldTimeMs
  const fail = (message, log = true) => {
    if (log) store.addLog(message, 'warn')
    return { ok: false, message }
  }
  if (store.campaign.gameOver) return fail('Boot verloren.', false)
  if (!surfaced(store)) return fail('Geschütz nur aufgetaucht.')
  if (!g.manned) return fail(g.manningUntilMs ? 'Bedienung ist noch nicht klar.' : 'Geschütz ist nicht besetzt.')
  if (g.ammo <= 0) return fail('Keine Munition mehr für das Geschütz.')
  if (now < g.nextShotMs) return fail('Geschütz lädt noch.', false)
  if (Math.abs(normalize180(store.optics.gunYaw)) > 180 - GUN.blockedAftArc) return fail('Turm im Schussfeld – Boot andrehen.')

  const range = Math.min(GUN.maxRange, Math.max(GUN.minRange, g.rangeSetting))
  const disp = dispersion(store, range)
  const bearing = normalize360(gunBearing(store) + gauss() * disp.bearing)
  const impactRange = Math.max(50, range + gauss() * disp.range)
  const flight = impactRange / GUN.meanVelocity
  store.entities.push({
    id: store.nextId('g'),
    kind: 'shell',
    fromLat: store.uboat.lat,
    fromLon: store.uboat.lon,
    bearing,
    range: impactRange,
    impactAtMs: now + flight * 1000,
  })
  g.ammo--
  if (store.campaign.patrolStats) store.campaign.patrolStats.shellsFired++
  g.nextShotMs = now + GUN.intervalMs
  emit('deckGunFire', { lat: store.uboat.lat, lon: store.uboat.lon, bearing })
  alertByGunfire(store)
  if (g.ammo === 20) store.addLog('Nur noch 20 Schuss für das Geschütz.', 'warn')
  return { ok: true, message: 'Schuss' }
}

/** Mündungsfeuer und Knall verraten das Boot. */
function alertByGunfire(store) {
  const u = store.uboat
  const now = store.campaign.worldTimeMs
  const night = store.environment.dayPhase === 'night'
  for (const e of store.entities) {
    if (e.kind !== 'convoy') continue
    const d = distanceNm(u.lat, u.lon, e.lat, e.lon)
    if (d > (night ? 8 : 12)) continue
    if (!e.lastAttack || now - e.lastAttack.timeMs > 2 * 60 * 1000) {
      e.lastAttack = { lat: u.lat, lon: u.lon, timeMs: now, wake: true, gunfire: true }
    }
    for (const esc of e.escorts) {
      if (esc.ai) esc.ai.seenMs = now // Mündungsfeuer gesehen
    }
  }
}

function resolveShell(store, shell) {
  const result = resolveImpact({ lat: shell.fromLat, lon: shell.fromLon }, shell.bearing, shell.range, allShips(store))
  const impact = movePosition(shell.fromLat, shell.fromLon, shell.bearing, shell.range / METERS_PER_NM)
  if (result.hit) {
    const { entity, ship, pose } = result.hit
    if (store.campaign.patrolStats) store.campaign.patrolStats.shellHits++
    applyShellHit(store, entity, ship, pose)
    emit('shellImpact', { lat: pose.lat, lon: pose.lon, hit: true, shipId: ship.id })
  } else {
    emit('shellImpact', { lat: impact.lat, lon: impact.lon, hit: false })
    if (result.spot) store.addLog(`Aufschlag ${result.spot.text}.`)
  }
}

/** Ein Simulationsschritt: Bedienung klar melden, Granaten aufschlagen lassen. */
export function updateDeckGun(store) {
  const g = gun(store)
  const now = store.campaign.worldTimeMs
  if (g.manningUntilMs && now >= g.manningUntilMs) {
    g.manningUntilMs = null
    g.manned = true
    store.addLog(`Geschütz klar! ${g.ammo} Schuss an Bord.`)
    store.$audio?.voice?.('gun_ready', { priority: 1 })
  }
  if ((g.manned || g.manningUntilMs) && !surfaced(store)) unmanGun(store)
  if ((g.manned || g.manningUntilMs) && store.weather.waveHeightMeters > GUN.maxWaveHeight) {
    unmanGun(store, 'Seegang zu hoch – Geschützbedienung unter Deck.')
  }
  let done = false
  for (const s of store.entities) {
    if (s.kind !== 'shell' || now < s.impactAtMs) continue
    resolveShell(store, s)
    s.done = true
    done = true
  }
  if (done) store.entities = store.entities.filter((e) => !(e.kind === 'shell' && e.done))
}

export function hasShellsInFlight(store) {
  return store.entities.some((e) => e.kind === 'shell')
}

/** Hilfe für den Richtschützen: Entfernung schätzen (± 8 %). */
export function estimateRange(target) {
  return Math.round((target.rangeMeters * (1 + gauss() * 0.08)) / 50) * 50
}

