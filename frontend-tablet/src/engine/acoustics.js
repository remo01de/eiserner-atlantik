// Akustisches Lagebild für den Horchraum (Gruppenhorchgerät, GHG).
import { bearingDeg, DEG, distanceNm, normalize180 } from '../utils/geo.js'
import { isEscortType } from '../data/ships.js'
import { allShips } from './shipPositions.js'
import { HYDROPHONE } from './uboatSpecs.js'
import { on } from './events.js'


/** Zuletzt gehörte ASDIC-Pings (Echtzeit), für Anzeige und Ton. */
export const recentPings = []
on('asdicPing', (p) => {
  recentPings.push({ ...p, at: performance.now() })
  if (recentPings.length > 40) recentPings.shift()
})

/**
 * Hörbare Quellen.
 * @returns {Array<{ id, kind, bearing, distanceNm, level, rpmHz, rangeRate, label }>}
 *   level: 0…1 (Pegel am Gerät), rangeRate: kn (negativ = kommt näher)
 */
export function acousticSources(store) {
  const u = store.uboat
  const out = []
  const ownVx = u.speedKnots * Math.sin(u.heading * DEG)
  const ownVy = u.speedKnots * Math.cos(u.heading * DEG)
  const push = (id, kind, lat, lon, course, speed, strength, rpmHz, label) => {
    const d = distanceNm(u.lat, u.lon, lat, lon)
    if (d > HYDROPHONE.rangeNm) return
    const b = bearingDeg(u.lat, u.lon, lat, lon)
    const level = strength / (1 + Math.pow(d / 3, 1.7))
    const vx = speed * Math.sin(course * DEG) - ownVx
    const vy = speed * Math.cos(course * DEG) - ownVy
    const rangeRate = vx * Math.sin(b * DEG) + vy * Math.cos(b * DEG)
    out.push({ id, kind, bearing: b, distanceNm: d, level, rpmHz, rangeRate, label })
  }
  for (const { ship, pose } of allShips(store)) {
    if (ship.state === 'sinking') {
      push(ship.id, 'sinking', pose.lat, pose.lon, 0, 0, 0.5, 0.4, 'Sinkgeräusche – Schotten brechen')
      continue
    }
    const v = Math.max(0, pose.speed)
    if (ship.state === 'damaged' && v < 0.2) continue // gestopptes, beschädigtes Schiff ohne Schraubengeräusch
    if (isEscortType(ship.type)) {
      push(ship.id, 'escort', pose.lat, pose.lon, pose.course, v, 0.15 + 0.035 * v, 2.5 + v * 0.25, 'Schnelle Schrauben – Kriegsschiff')
    } else {
      push(ship.id, 'merchant', pose.lat, pose.lon, pose.course, v, 0.3 + 0.04 * v, 1.1 + v * 0.08, 'Langsame Kolbenmaschine – Handelsschiff')
    }
  }
  for (const t of store.entities) {
    if (t.kind !== 'torpedo') continue
    push(t.id, 'torpedo', t.lat, t.lon, t.heading, t.speed, 0.6, 30, 'Hochtouriges Surren – Torpedo')
  }
  return out
}

/** Eigengeräusch: über 5 kn überdecken die eigenen Schrauben alles. */
export function ownNoise(store) {
  const v = Math.abs(store.uboat.speedKnots)
  return 0.04 + Math.max(0, v - HYDROPHONE.maxOwnSpeed) * 0.25
}

/**
 * Pegel im Hörstrahl des GHG (Halbwertsbreite ± 8°).
 * @returns {{ level: number, source: object|null, count: number }}
 */
export function beamReading(sources, trueBearing, beamHalf = 8) {
  let level = 0
  let best = null
  let bestPart = 0
  let count = 0
  for (const s of sources) {
    const off = Math.abs(normalize180(s.bearing - trueBearing))
    const part = s.level * Math.exp(-((off / beamHalf) ** 2))
    level += part
    if (part > 0.005) count++
    if (part > bestPart) {
      bestPart = part
      best = s
    }
  }
  return { level, source: best && (bestPart > 0.008 || level > 0.02) ? best : null, count }
}
