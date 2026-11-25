// Geodätische Hilfsfunktionen. Einheiten: Grad, Seemeilen (sm), Knoten (kn), Stunden.

export const DEG = Math.PI / 180
export const NM_PER_DEG_LAT = 60
export const METERS_PER_NM = 1852

/** Winkel auf [0, 360) normieren. */
export function normalize360(deg) {
  const d = deg % 360
  return d < 0 ? d + 360 : d
}

/** Winkel auf (-180, 180] normieren. */
export function normalize180(deg) {
  let d = normalize360(deg)
  if (d > 180) d -= 360
  return d
}

/** Kürzeste vorzeichenbehaftete Differenz von `from` nach `to` in Grad. */
export function angleDiff(from, to) {
  return normalize180(to - from)
}

/** Großkreisdistanz in Seemeilen (Haversine). */
export function distanceNm(lat1, lon1, lat2, lon2) {
  const p1 = lat1 * DEG
  const p2 = lat2 * DEG
  const dp = (lat2 - lat1) * DEG
  const dl = (lon2 - lon1) * DEG
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2
  return 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * (180 / Math.PI) * NM_PER_DEG_LAT
}

/** Rechtweisende Anfangspeilung von Punkt 1 nach Punkt 2 (0 = Nord, im Uhrzeigersinn). */
export function bearingDeg(lat1, lon1, lat2, lon2) {
  const p1 = lat1 * DEG
  const p2 = lat2 * DEG
  const dl = (lon2 - lon1) * DEG
  const y = Math.sin(dl) * Math.cos(p2)
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)
  return normalize360(Math.atan2(y, x) / DEG)
}

/**
 * Koppelort: verschiebt eine Position um `distNm` in Richtung `headingDeg`.
 * Flache Erde lokal (für Schritte im sm-Bereich mehr als ausreichend genau).
 */
export function movePosition(lat, lon, headingDeg, distNm) {
  const h = headingDeg * DEG
  const dLat = (distNm * Math.cos(h)) / NM_PER_DEG_LAT
  const cosLat = Math.max(0.01, Math.cos(lat * DEG))
  const dLon = (distNm * Math.sin(h)) / (NM_PER_DEG_LAT * cosLat)
  return { lat: lat + dLat, lon: lon + dLon }
}

/**
 * Lokale ebene Koordinaten (sm, x = Ost, y = Nord) eines Punktes relativ zu einem Ursprung.
 */
export function toLocalNm(originLat, originLon, lat, lon) {
  const cosLat = Math.cos(originLat * DEG)
  return {
    x: (lon - originLon) * NM_PER_DEG_LAT * cosLat,
    y: (lat - originLat) * NM_PER_DEG_LAT,
  }
}

/**
 * Abfangkurs: Welcher Kurs bringt uns (Fahrt `ownSpeed`) mit einem Ziel zusammen,
 * das sich mit `targetCourse`/`targetSpeed` bewegt?
 * Liefert { course, timeHours, lat, lon } oder null, falls kein Abfangen möglich.
 */
export function interceptSolution(own, target, ownSpeed) {
  const rel = toLocalNm(own.lat, own.lon, target.lat, target.lon)
  const tc = target.course * DEG
  const vx = target.speed * Math.sin(tc)
  const vy = target.speed * Math.cos(tc)
  // |rel + v t| = ownSpeed * t  ->  (v·v - s²) t² + 2 (rel·v) t + rel·rel = 0
  const a = vx * vx + vy * vy - ownSpeed * ownSpeed
  const b = 2 * (rel.x * vx + rel.y * vy)
  const c = rel.x * rel.x + rel.y * rel.y
  const t = smallestPositiveRoot(a, b, c)
  if (t === null) return null
  const ix = rel.x + vx * t
  const iy = rel.y + vy * t
  const course = normalize360(Math.atan2(ix, iy) / DEG)
  const cosLat = Math.cos(own.lat * DEG)
  return {
    course,
    timeHours: t,
    lat: own.lat + iy / NM_PER_DEG_LAT,
    lon: own.lon + ix / (NM_PER_DEG_LAT * cosLat),
  }
}

/** Kleinste positive Lösung von a t² + b t + c = 0 (oder null). */
export function smallestPositiveRoot(a, b, c) {
  const EPS = 1e-9
  if (Math.abs(a) < EPS) {
    if (Math.abs(b) < EPS) return null
    const t = -c / b
    return t > 0 ? t : null
  }
  const disc = b * b - 4 * a * c
  if (disc < 0) return null
  const sq = Math.sqrt(disc)
  const roots = [(-b - sq) / (2 * a), (-b + sq) / (2 * a)].filter((t) => t > EPS).sort((x, y) => x - y)
  return roots.length ? roots[0] : null
}
