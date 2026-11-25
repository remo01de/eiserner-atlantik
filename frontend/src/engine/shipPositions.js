// Position und Kurs jedes einzelnen Schiffs. Schiffe in Formation stehen auf ihrem
// Formationsplatz relativ zum Geleitzug-Mittelpunkt; beschädigte oder sinkende
// Schiffe haben eine eigene Position.
import { DEG, NM_PER_DEG_LAT, METERS_PER_NM } from '../utils/geo.js'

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
  const lat = entity.lat + north / METERS_PER_NM / NM_PER_DEG_LAT
  const lon = entity.lon + east / METERS_PER_NM / (NM_PER_DEG_LAT * Math.cos(entity.lat * DEG))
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
