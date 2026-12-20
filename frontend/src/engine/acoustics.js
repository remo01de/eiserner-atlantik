// Akustisches Lagebild für den Horchraum (Gruppenhorchgerät, GHG).
import { bearingDeg, DEG, distanceNm, normalize180, normalize360 } from '../utils/geo.js'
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

/**
 * Vergibt stabile Horch-Kontaktkennungen (H01, H02, …) und gruppiert
 * nahe beieinander liegende Handelsschiff-/Geleitgeräusche zu einem vermuteten Geleitzug.
 * @param {Array<object>} sources
 * @param {{ next: number, byId: Record<string, string> }} idRegistry
 */
export function groupAcousticSources(sources, idRegistry) {
  const reg = idRegistry ?? { next: 1, byId: {} }
  const tagged = sources.map((s) => {
    let code = reg.byId[s.id]
    if (!code) {
      code = `H${String(reg.next++).padStart(2, '0')}`
      reg.byId[s.id] = code
    }
    return { ...s, code }
  })

  // Torpedos und sinkende Schiffe immer einzeln hervorheben
  const solos = tagged.filter((s) => s.kind === 'torpedo' || s.kind === 'sinking')
  const ships = tagged.filter((s) => s.kind === 'merchant' || s.kind === 'escort')

  // Nach Peilung sortieren und zusammenhängende Cluster (<= 14° Lücke) bilden
  const sorted = [...ships].sort((a, b) => a.bearing - b.bearing)
  const clusters = []
  for (const s of sorted) {
    const last = clusters[clusters.length - 1]
    if (last && Math.abs(normalize180(s.bearing - last[last.length - 1].bearing)) <= 14) {
      last.push(s)
    } else {
      clusters.push([s])
    }
  }
  // Wrap-around über 360°/0° zusammenführen
  if (clusters.length > 1) {
    const first = clusters[0]
    const last = clusters[clusters.length - 1]
    if (Math.abs(normalize180(first[0].bearing - last[last.length - 1].bearing)) <= 14) {
      clusters[0] = [...last, ...first]
      clusters.pop()
    }
  }

  const groups = []
  for (const c of clusters) {
    if (c.length >= 3) {
      let sx = 0
      let sy = 0
      let maxLevel = 0
      let merchantCount = 0
      let escortCount = 0
      for (const item of c) {
        sx += Math.sin(item.bearing * DEG)
        sy += Math.cos(item.bearing * DEG)
        if (item.level > maxLevel) maxLevel = item.level
        if (item.kind === 'merchant') merchantCount++
        else if (item.kind === 'escort') escortCount++
      }
      const meanBearing = normalize360((Math.atan2(sx, sy) * 180) / Math.PI)
      const rels = c.map((item) => normalize180(item.bearing - meanBearing))
      const minBearing = normalize360(meanBearing + Math.min(...rels))
      const maxBearing = normalize360(meanBearing + Math.max(...rels))
      const items = [...c].sort((a, b) => b.level - a.level)
      groups.push({
        type: 'convoy',
        id: `grp-${items[0].code}`,
        label: 'Vermuteter Geleitzug',
        count: c.length,
        merchantCount,
        escortCount,
        meanBearing,
        minBearing,
        maxBearing,
        maxLevel,
        items,
      })
    } else {
      for (const item of c) {
        groups.push({ type: 'single', id: item.id, maxLevel: item.level, item })
      }
    }
  }
  for (const item of solos) {
    groups.push({ type: 'single', id: item.id, maxLevel: item.level + 0.5, item })
  }
  return groups.sort((a, b) => b.maxLevel - a.maxLevel)
}
