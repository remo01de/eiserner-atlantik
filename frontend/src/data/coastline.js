// Küstenlinien aus Natural Earth (world-atlas, 1:50 Mio.), auf den Nordatlantik beschnitten.
import { feature } from 'topojson-client'
import land from 'world-atlas/land-50m.json'
import { movePosition } from '../utils/geo.js'

const VIEW = { latMin: 30, latMax: 78, lonMin: -75, lonMax: 40 }

function ringBounds(ring) {
  let latMin = 90, latMax = -90, lonMin = 180, lonMax = -180
  for (const [lon, lat] of ring) {
    if (lat < latMin) latMin = lat
    if (lat > latMax) latMax = lat
    if (lon < lonMin) lonMin = lon
    if (lon > lonMax) lonMax = lon
  }
  return { latMin, latMax, lonMin, lonMax }
}

function intersects(b) {
  return !(b.latMax < VIEW.latMin || b.latMin > VIEW.latMax || b.lonMax < VIEW.lonMin || b.lonMin > VIEW.lonMax)
}

/** Liste von Landpolygonen: { rings: [[[lon, lat], ...], ...], bounds } */
export const LAND_POLYGONS = (() => {
  const geo = feature(land, land.objects.land)
  const out = []
  for (const f of geo.features) {
    const g = f.geometry
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
    for (const rings of polys) {
      const bounds = ringBounds(rings[0])
      if (intersects(bounds)) out.push({ rings, bounds })
    }
  }
  return out
})()

// ---------------------------------------------------------------------------
// Exakter, O(1)-beschleunigter Punkt-in-Land-Test (deckungsgleich mit der Seekarte)
// ---------------------------------------------------------------------------
// 1. Alle Polygonkanten werden in 0,5°-Breitenbändern abgelegt (Ray-Casting prüft nur das Band von `lat`).
// 2. Ein 1°×1°-Raster markiert reine Wasser- (0) und reine Landzellen (1) ohne Kanten für O(1)-Abfragen;
//    nur Küstenzellen (2) führen das exakte Ray-Casting über das 0,5°-Breitenband aus.

const BAND_STEP = 0.5
const BAND_MIN = -90
const BAND_COUNT = Math.ceil(180 / BAND_STEP)
const GRID_LAT_MIN = VIEW.latMin
const GRID_LAT_SPAN = VIEW.latMax - VIEW.latMin
const GRID_LON_MIN = VIEW.lonMin
const GRID_LON_SPAN = VIEW.lonMax - VIEW.lonMin

const { EDGE_BANDS, CELL_TYPE, CELL_EDGES } = (() => {
  const rawBands = Array.from({ length: BAND_COUNT }, () => [])
  const cellType = new Uint8Array(GRID_LAT_SPAN * GRID_LON_SPAN) // 0=Wasser, 1=Land, 2=Küste
  const rawCellEdges = Array.from({ length: GRID_LAT_SPAN * GRID_LON_SPAN }, () => null)

  for (const poly of LAND_POLYGONS) {
    for (const ring of poly.rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const xi = ring[i][0]
        const yi = ring[i][1]
        const xj = ring[j][0]
        const yj = ring[j][1]

        const yLo = yi < yj ? yi : yj
        const yHi = yi < yj ? yj : yi
        const xLo = xi < xj ? xi : xj
        const xHi = xi < xj ? xj : xi

        if (yi !== yj) {
          const b0 = Math.max(0, Math.floor((yLo - BAND_MIN) / BAND_STEP))
          const b1 = Math.min(BAND_COUNT - 1, Math.floor((yHi - BAND_MIN) / BAND_STEP))
          for (let b = b0; b <= b1; b++) {
            rawBands[b].push(xi, yi, xj, yj, xHi)
          }
        }

        // Alle 1°×1°-Zellen, die diese Kante berührt, als Küstenzelle (2) markieren und Kante speichern
        const cLa0 = Math.max(0, Math.floor(yLo) - GRID_LAT_MIN)
        const cLa1 = Math.min(GRID_LAT_SPAN - 1, Math.floor(yHi) - GRID_LAT_MIN)
        const cLo0 = Math.max(0, Math.floor(xLo) - GRID_LON_MIN)
        const cLo1 = Math.min(GRID_LON_SPAN - 1, Math.floor(xHi) - GRID_LON_MIN)
        for (let la = cLa0; la <= cLa1; la++) {
          const row = la * GRID_LON_SPAN
          for (let lo = cLo0; lo <= cLo1; lo++) {
            const idx = row + lo
            cellType[idx] = 2
            let bucket = rawCellEdges[idx]
            if (!bucket) bucket = rawCellEdges[idx] = []
            bucket.push(xi, yi, xj, yj)
          }
        }
      }
    }
  }

  const edgeBands = rawBands.map((arr) => (arr.length ? new Float32Array(arr) : null))
  const cellEdges = rawCellEdges.map((arr) => (arr ? new Float32Array(arr) : null))

  const rayCast = (lat, lon) => {
    const b = Math.floor((lat - BAND_MIN) / BAND_STEP)
    if (b < 0 || b >= BAND_COUNT) return false
    const edges = edgeBands[b]
    if (!edges) return false
    let inside = false
    for (let k = 0; k < edges.length; k += 5) {
      if (lon >= edges[k + 4]) continue // Kante liegt komplett westlich von lon
      const yi = edges[k + 1]
      const yj = edges[k + 3]
      if ((yi > lat) !== (yj > lat)) {
        const xi = edges[k]
        const xj = edges[k + 2]
        if (lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside
      }
    }
    return inside
  }

  // Jede kantenfreie 1°×1°-Zelle einmalig als reines Wasser (0) oder reines Land (1) klassifizieren
  for (let la = 0; la < GRID_LAT_SPAN; la++) {
    const row = la * GRID_LON_SPAN
    const latMid = GRID_LAT_MIN + la + 0.5
    for (let lo = 0; lo < GRID_LON_SPAN; lo++) {
      if (cellType[row + lo] === 0 && rayCast(latMid, GRID_LON_MIN + lo + 0.5)) {
        cellType[row + lo] = 1
      }
    }
  }

  return { EDGE_BANDS: edgeBands, CELL_TYPE: cellType, CELL_EDGES: cellEdges }
})()

function rayCastBand(lat, lon) {
  const b = Math.floor((lat - BAND_MIN) / BAND_STEP)
  if (b < 0 || b >= BAND_COUNT) return false
  const edges = EDGE_BANDS[b]
  if (!edges) return false
  let inside = false
  for (let k = 0; k < edges.length; k += 5) {
    if (lon >= edges[k + 4]) continue
    const yi = edges[k + 1]
    const yj = edges[k + 3]
    if ((yi > lat) !== (yj > lat)) {
      const xi = edges[k]
      const xj = edges[k + 2]
      if (lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside
    }
  }
  return inside
}

/** Liegt die Koordinate (lat, lon) auf Land (exakt deckungsgleich mit der Seekarte)? */
export function isLand(lat, lon) {
  const la = Math.floor(lat) - GRID_LAT_MIN
  const lo = Math.floor(lon) - GRID_LON_MIN
  if (la >= 0 && la < GRID_LAT_SPAN && lo >= 0 && lo < GRID_LON_SPAN) {
    const cell = CELL_TYPE[la * GRID_LON_SPAN + lo]
    if (cell === 0) return false
    if (cell === 1) return true
  }
  return rayCastBand(lat, lon)
}

/** Findet den nächstgelegenen Punkt im freien Wasser (z. B. Auslaufpunkt vor einem Stützpunkt). */
export function nearestSeaPoint(lat, lon, maxNm = 45) {
  if (!isLand(lat, lon)) return { lat, lon }
  for (let r = 1; r <= maxNm; r += r < 10 ? 1 : 2) {
    for (let deg = 0; deg < 360; deg += 15) {
      const p = movePosition(lat, lon, deg, r)
      if (!isLand(p.lat, p.lon)) return p
    }
  }
  return { lat, lon }
}

// ---------------------------------------------------------------------------
// Küstendistanz & Kontinentalschelf-Bathymetrie (Atlas-Echolot, Typ VII C)
// ---------------------------------------------------------------------------
export const KEEL_DRAFT_M = 5 // Typ VII C Tiefgang ~4,74 m
export const SHALLOW_WARN_M = 20 // Gelbe Warnung: < 20 m Wasser unter dem Kiel
export const SHALLOW_DANGER_M = 8 // Roter Alarm: < 8 m Wasser unter dem Kiel
export const DEEP_WATER_M = 2000 // Tiefsee jenseits der Echolot-Flachwasserskala

/**
 * Kürzeste Entfernung (sm) zur nächsten Küstenlinie innerhalb `maxNm`, sonst Infinity.
 * Liegt der Punkt auf Land, wird 0 zurückgegeben.
 */
export function distanceToCoastNm(lat, lon, maxNm = 30) {
  if (isLand(lat, lon)) return 0
  const cosLat = Math.max(0.15, Math.cos((lat * Math.PI) / 180))
  const sx = 60 * cosLat
  const sy = 60
  const dLat = Math.ceil(maxNm / 60)
  const dLon = Math.ceil(maxNm / (60 * cosLat))
  const la0 = Math.floor(lat) - GRID_LAT_MIN
  const lo0 = Math.floor(lon) - GRID_LON_MIN
  const laMin = Math.max(0, la0 - dLat)
  const laMax = Math.min(GRID_LAT_SPAN - 1, la0 + dLat)
  const loMin = Math.max(0, lo0 - dLon)
  const loMax = Math.min(GRID_LON_SPAN - 1, lo0 + dLon)

  const maxSq = maxNm * maxNm
  let bestSq = maxSq + 1
  for (let la = laMin; la <= laMax; la++) {
    const row = la * GRID_LON_SPAN
    for (let lo = loMin; lo <= loMax; lo++) {
      const edges = CELL_EDGES[row + lo]
      if (!edges) continue
      for (let k = 0; k < edges.length; k += 4) {
        const ax = (edges[k] - lon) * sx
        const ay = (edges[k + 1] - lat) * sy
        const bx = (edges[k + 2] - lon) * sx
        const by = (edges[k + 3] - lat) * sy
        const vx = bx - ax
        const vy = by - ay
        const lenSq = vx * vx + vy * vy
        const t = lenSq > 1e-12 ? Math.max(0, Math.min(1, -(ax * vx + ay * vy) / lenSq)) : 0
        const px = ax + t * vx
        const py = ay + t * vy
        const dSq = px * px + py * py
        if (dSq < bestSq) bestSq = dSq
      }
    }
  }
  return bestSq <= maxSq ? Math.sqrt(bestSq) : Infinity
}

/**
 * Geschätzte Wassertiefe (m) aus dem Küstenabstand (Kontinentalschelf → Tiefsee).
 */
export function waterDepthMeters(lat, lon) {
  const d = distanceToCoastNm(lat, lon, 30)
  if (d <= 0) return 0
  if (!Number.isFinite(d)) return DEEP_WATER_M
  if (d <= 2) return Math.round(6 + d * 8) // 6..22 m (unmittelbares Flachwasser)
  if (d <= 8) return Math.round(22 + (d - 2) * 8) // 22..70 m (Küstenbereich)
  if (d <= 20) return Math.round(70 + (d - 8) * 10) // 70..190 m (Schelf, Stützpunkt-Ansteuerung)
  return Math.round(190 + (d - 20) * 30) // 190..490 m (Schelfkante)
}

/**
 * Berechnet Wassertiefe, Wasser unter dem Kiel und Warnstufe für das Atlas-Echolot.
 */
export function underKeelClearance(lat, lon, depthMeters) {
  const waterDepth = waterDepthMeters(lat, lon)
  const underKeel = Math.max(0, waterDepth - (depthMeters + KEEL_DRAFT_M))
  const level =
    waterDepth >= 500
      ? 'none'
      : underKeel < SHALLOW_DANGER_M
        ? 'danger'
        : underKeel < SHALLOW_WARN_M
          ? 'warn'
          : 'none'
  return { waterDepth, underKeel, level }
}
