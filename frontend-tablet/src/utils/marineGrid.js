// Marinequadrat-System (vereinfachte Nachbildung des Kriegsmarine-Gradnetzes).
//
// Der Kartenbereich 42°N–68°N / 40°W–12°E wird in 8 × 8 Großquadrate geteilt
// (je 3,25° Breite × 6,5° Länge). Jedes Großquadrat besitzt ein Buchstabenpaar;
// die historisch wichtigen Quadrate (AE, AF, AK, AL, AM, AN, BC, BD, BE, BF)
// liegen ungefähr an ihrer historischen Position. Jedes Großquadrat ist in
// 9 × 9 Unterquadrate geteilt: erste Ziffer = Zeile (1 = Nord … 9 = Süd),
// zweite Ziffer = Spalte (1 = West … 9 = Ost). Beispiel: "BF 54".

export const GRID_BOUNDS = { latMin: 42, latMax: 68, lonMin: -40, lonMax: 12 }
export const GRID_ROWS = 8
export const GRID_COLS = 8
export const SUB_DIVISIONS = 9

export const CELL_LAT = (GRID_BOUNDS.latMax - GRID_BOUNDS.latMin) / GRID_ROWS // 3.25°
export const CELL_LON = (GRID_BOUNDS.lonMax - GRID_BOUNDS.lonMin) / GRID_COLS // 6.5°

// Zeile 0 = nördlichste Reihe, Spalte 0 = westlichste Spalte.
export const SQUARE_CODES = [
  ['AD', 'AB', 'AC', 'AA', 'AV', 'AW', 'AX', 'AG'],
  ['AH', 'AJ', 'AE', 'AU', 'AT', 'AY', 'AF', 'AQ'],
  ['BO', 'AK', 'AL', 'AS', 'AZ', 'AP', 'AN', 'AR'],
  ['BH', 'BI', 'BJ', 'AM', 'BK', 'BL', 'AO', 'BN'],
  ['BP', 'BQ', 'BR', 'BS', 'BT', 'BU', 'BV', 'BW'],
  ['BX', 'BC', 'BD', 'BE', 'BY', 'BZ', 'CA', 'CB'],
  ['CC', 'CD', 'CE', 'CF', 'BG', 'BF', 'CH', 'CJ'],
  ['CK', 'CL', 'CM', 'CN', 'CO', 'CP', 'CQ', 'CR'],
]

const CODE_INDEX = new Map()
SQUARE_CODES.forEach((row, r) => row.forEach((code, c) => CODE_INDEX.set(code, { row: r, col: c })))

export function isInsideGrid(lat, lon) {
  return (
    lat >= GRID_BOUNDS.latMin && lat <= GRID_BOUNDS.latMax &&
    lon >= GRID_BOUNDS.lonMin && lon <= GRID_BOUNDS.lonMax
  )
}

/**
 * Position -> Marinequadrat.
 * @returns {{ square: string, sub: string, label: string, row: number, col: number, subRow: number, subCol: number } | null}
 */
export function latLonToGrid(lat, lon) {
  if (!isInsideGrid(lat, lon)) return null
  const fromTop = GRID_BOUNDS.latMax - lat
  const fromLeft = lon - GRID_BOUNDS.lonMin
  const row = Math.min(GRID_ROWS - 1, Math.floor(fromTop / CELL_LAT))
  const col = Math.min(GRID_COLS - 1, Math.floor(fromLeft / CELL_LON))
  const inRowLat = fromTop - row * CELL_LAT
  const inColLon = fromLeft - col * CELL_LON
  const subRow = Math.min(SUB_DIVISIONS - 1, Math.floor((inRowLat / CELL_LAT) * SUB_DIVISIONS))
  const subCol = Math.min(SUB_DIVISIONS - 1, Math.floor((inColLon / CELL_LON) * SUB_DIVISIONS))
  const square = SQUARE_CODES[row][col]
  const sub = `${subRow + 1}${subCol + 1}`
  return { square, sub, label: `${square} ${sub}`, row, col, subRow, subCol }
}

/** Kurzform, z. B. "BF 54" oder "außerhalb". */
export function gridLabel(lat, lon) {
  return latLonToGrid(lat, lon)?.label ?? 'außerhalb'
}

/**
 * Marinequadrat -> Mittelpunkt (lat/lon). Akzeptiert "BF 54", "BF54" oder nur "BF".
 * @returns {{ lat: number, lon: number, bounds: {latMin,latMax,lonMin,lonMax} } | null}
 */
export function gridToLatLon(label) {
  const m = /^\s*([A-Z]{2})\s*([1-9])?([1-9])?\s*$/.exec(String(label).toUpperCase())
  if (!m) return null
  const idx = CODE_INDEX.get(m[1])
  if (!idx) return null
  let latMax = GRID_BOUNDS.latMax - idx.row * CELL_LAT
  let lonMin = GRID_BOUNDS.lonMin + idx.col * CELL_LON
  let dLat = CELL_LAT
  let dLon = CELL_LON
  if (m[2] && m[3]) {
    dLat = CELL_LAT / SUB_DIVISIONS
    dLon = CELL_LON / SUB_DIVISIONS
    latMax -= (Number(m[2]) - 1) * dLat
    lonMin += (Number(m[3]) - 1) * dLon
  }
  const bounds = { latMin: latMax - dLat, latMax, lonMin, lonMax: lonMin + dLon }
  return { lat: latMax - dLat / 2, lon: lonMin + dLon / 2, bounds }
}
