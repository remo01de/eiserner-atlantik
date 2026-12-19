// Gemeinsame Logik für Brücke, UZO und Sehrohr: Blickrichtung, Zielerfassung.
import { angleDiff, bearingDeg, distanceNm, METERS_PER_NM, normalize360 } from '../utils/geo.js'
import { shipDimensions } from '../data/ships.js'
import { DEPTH } from './uboatSpecs.js'
import { allShips } from './shipPositions.js'

/** Welche Optik ist gerade nutzbar? 'bridge' | 'periscope' | null */
export function activeOptic(store) {
  const u = store.uboat
  if (u.depthMeters <= DEPTH.surfaceMax) return 'bridge'
  if (u.periscopeRaised && u.depthMeters <= DEPTH.periscopeMax) return 'periscope'
  return null
}

/** Rechtweisende Peilung der aktuellen Blickrichtung. */
export function opticTrueBearing(store, optic = activeOptic(store)) {
  const yaw = optic === 'periscope' ? store.optics.periscopeYaw : store.optics.bridgeYaw
  return normalize360(store.uboat.heading + yaw)
}

/** Aktuelles Gesichtsfeld (horizontal, Grad). */
export function opticFov(store, optic = activeOptic(store)) {
  const o = store.optics
  if (optic === 'periscope') return o.periscopeZoom === 'high' ? 8 : 32
  return o.binoculars ? 7.5 : 60
}

/**
 * Schiff nahe der Blickrichtung finden.
 * @param {number} toleranceDeg halbe Breite des Suchfensters
 */
export function findTargetAtBearing(store, trueBearing, toleranceDeg = 1.5) {
  const u = store.uboat
  const maxNm = store.environment.ownVisualRangeNm * 1.15
  let best = null
  for (const { entity, ship, pose } of allShips(store)) {
    const dist = distanceNm(u.lat, u.lon, pose.lat, pose.lon)
    if (dist > maxNm || dist < 0.02) continue
    const brg = bearingDeg(u.lat, u.lon, pose.lat, pose.lon)
    const dims = shipDimensions(ship)
    // Angular half-width of the hull grows the hit window for close targets
    const halfWidthDeg = (Math.atan2(dims.length / 2, dist * METERS_PER_NM) * 180) / Math.PI
    const diff = Math.abs(angleDiff(trueBearing, brg))
    if (diff > toleranceDeg + halfWidthDeg) continue
    const score = diff - halfWidthDeg * 0.5 + dist * 0.01
    if (!best || score < best.score) {
      best = { entity, ship, pose, bearing: brg, rangeMeters: dist * METERS_PER_NM, dims, score }
    }
  }
  return best
}

/** Grobe Ansprache wie aus dem Erkennungsbuch: Typ und gerundete Tonnage. */
export function identify(target) {
  if (!target) return null
  const s = target.ship
  const tons = Math.round((s.brt ?? 0) / 500) * 500
  return {
    type: s.type,
    tonsText: s.maxSpeed ? `${tons.toLocaleString('de-DE')} t` : `ca. ${tons.toLocaleString('de-DE')} BRT`,
    mastHeight: target.dims.mastHeight,
    state: s.state,
  }
}
