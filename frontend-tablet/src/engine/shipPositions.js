// Position und Kurs jedes einzelnen Schiffs. Schiffe in Formation stehen auf ihrem
// Formationsplatz relativ zum Geleitzug-Mittelpunkt; beschädigte oder sinkende
// Schiffe haben eine eigene Position.
import { DEG, NM_PER_DEG_LAT, METERS_PER_NM } from '../utils/geo.js'
import { isLand } from '../data/coastline.js'

/** Seitliches Pendeln der Bewacher (m), rein zeitabhängig → ruckelfrei. */
function escortWeave(ship, nowMs) {
  if (!ship.maxSpeed) return 0
  let phase = 0
  for (let i = 0; i < ship.id.length; i++) phase += ship.id.charCodeAt(i) * 0.37
  return 450 * Math.sin(nowMs / 1000 / 520 + phase)
}

/**
 * @returns {{ lat: number, lon: number, course: number, speed: number }}
 */
export function shipPose(entity, ship, nowMs = 0) {
  if (ship.state && ship.state !== 'formation' && ship.lat != null) {
    return { lat: ship.lat, lon: ship.lon, course: ship.course, speed: ship.speed }
  }
  const h = (entity.formationHeading ?? entity.baseCourse ?? entity.course) * DEG
  const ox = (ship.offsetX ?? 0) + escortWeave(ship, nowMs)
  const oy = ship.offsetY ?? 0
  const east = oy * Math.sin(h) + ox * Math.cos(h)
  const north = oy * Math.cos(h) - ox * Math.sin(h)
  const cosLat = Math.max(0.15, Math.cos(entity.lat * DEG))
  const dLat = north / METERS_PER_NM / NM_PER_DEG_LAT
  const dLon = east / METERS_PER_NM / (NM_PER_DEG_LAT * cosLat)
  let lat = entity.lat + dLat
  let lon = entity.lon + dLon
  // Formations-Offsets an engen Küsten/Inseln ins freie Wasser zurückziehen
  if (isLand(lat, lon) && !isLand(entity.lat, entity.lon)) {
    for (const f of [0.65, 0.35, 0]) {
      const la = entity.lat + dLat * f
      const lo = entity.lon + dLon * f
      if (!isLand(la, lo)) {
        lat = la
        lon = lo
        break
      }
    }
  }
  return { lat, lon, course: entity.course, speed: entity.speed }
}

/** Alle schwimmenden Schiffe (Handelsschiffe und Bewacher) mit Pose. */
export function* allShips(store) {
  const now = store.campaign.worldTimeMs
  for (const e of store.entities) {
    if (e.kind !== 'convoy' && e.kind !== 'independent') continue
    for (const s of e.ships) yield { entity: e, ship: s, pose: shipPose(e, s, now) }
    for (const s of e.escorts) yield { entity: e, ship: s, pose: shipPose(e, s, now) }
  }
}
