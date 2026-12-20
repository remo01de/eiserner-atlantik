// Gemeinsames Wellenfeld für Ozean-Shader und JS (Schiffsbewegung, Sehrohr-Überspülung).
//
// Alle Wellenvektoren liegen auf einem Gitter mit Periode PERIOD (m). Dadurch kann der
// Weltversatz modulo PERIOD in den Shader gegeben werden, ohne Sprung im Muster –
// wichtig für Float32-Genauigkeit bei Positionen von Hunderten Kilometern.

export const PERIOD = 2000
export const WAVE_COUNT = 24
const G = 9.81

// [nx, nNorth, Band] – λ = PERIOD / |n|
// Nicht-kollineare, teilerfremde Gittervektoren je Band vermeiden stehende Schachbrett-Muster.
const LATTICE = [
  // Band 0: Dünung λ ≈ 115–155 m
  [13, 3, 0], [9, 12, 0], [-2, 16, 0], [-11, 10, 0], [-17, -4, 0], [-8, -13, 0], [3, -15, 0], [12, -9, 0],
  // Band 1: Windsee λ ≈ 53–63 m
  [31, 7, 1], [19, 29, 1], [-8, 37, 1], [-27, 21, 1], [-34, -11, 1], [-16, -28, 1], [11, -35, 1], [29, -18, 1],
  // Band 2: kurze See λ ≈ 29–35 m
  [57, 19, 2], [29, 53, 2], [-17, 63, 2], [-49, 37, 2], [-61, -23, 2], [-25, -58, 2], [19, -67, 2], [53, -31, 2],
]
const BAND_SHARE = [0.54, 0.32, 0.14]
const PHASES = LATTICE.map((_, i) => (i * 2.399963 + ((i * 7) % 5) * 0.41) % (Math.PI * 2)) // goldener Winkel + Versatz
const IRREGULAR = LATTICE.map((_, i) => 0.78 + 0.44 * ((Math.sin(i * 12.9898 + 4.1414) * 43758.5453) % 1 + 1) * 0.5)

/**
 * Wellenparameter für Windrichtung und Höhe.
 * @param {number} windFromDeg meteorologische Windrichtung (woher)
 * @param {number} waveHeight Höhe Wellental–Kamm (m)
 * @returns {Float32Array} je Welle [kEast, kNorth, Amplitude, ω] (vec4-gepackt)
 */
export function waveParams(windFromDeg, waveHeight) {
  const toward = ((windFromDeg + 180) * Math.PI) / 180
  const dir = [Math.sin(toward), Math.cos(toward)]
  // Sekundäre Dünungsrichtung (~38° versetzt) für unregelmäßige Kreuzsee im Nordatlantik
  const crossAngle = toward + 0.66
  const crossDir = [Math.sin(crossAngle), Math.cos(crossAngle)]
  const weights = LATTICE.map(([nx, ny, b], i) => {
    const len = Math.hypot(nx, ny)
    const c = (nx * dir[0] + ny * dir[1]) / len
    const cc = (nx * crossDir[0] + ny * crossDir[1]) / len
    const main = Math.max(0, c) ** 1.8
    const cross = b === 0 ? Math.max(0, cc) ** 2.2 * 0.32 : Math.max(0, cc) ** 2.0 * 0.16
    return (main + cross + 0.055) * IRREGULAR[i]
  })
  const bandSum = [0, 0, 0]
  LATTICE.forEach(([, , b], i) => (bandSum[b] += weights[i]))
  const totalAmp = Math.max(0.05, waveHeight) * 0.5 * 0.75
  const out = new Float32Array(WAVE_COUNT * 4)
  LATTICE.forEach(([nx, ny, b], i) => {
    const kx = (2 * Math.PI * nx) / PERIOD
    const ky = (2 * Math.PI * ny) / PERIOD
    const k = Math.hypot(kx, ky)
    const lambda = (2 * Math.PI) / k
    const amp = Math.min(totalAmp * BAND_SHARE[b] * (weights[i] / bandSum[b]), 0.07 * lambda)
    out.set([kx, ky, amp, Math.sqrt(G * k)], i * 4)
  })
  return out
}

/** Phasenversatz je Welle (für Shader-Uniform). */
export const WAVE_PHASES = new Float32Array(PHASES)

/**
 * Wasserstand (m) an einer Stelle.
 * @param {Float32Array} params aus waveParams
 * @param {number} east  Weltposition Ost (m, modulo PERIOD erlaubt)
 * @param {number} north Weltposition Nord (m)
 * @param {number} t     Zeit (s)
 */
export function waveHeightAt(params, east, north, t) {
  let h = 0
  for (let i = 0; i < WAVE_COUNT; i++) {
    const o = i * 4
    h += params[o + 2] * Math.sin(params[o] * east + params[o + 1] * north - params[o + 3] * t + PHASES[i])
  }
  return h
}

/** Neigung (dh/dEast, dh/dNorth) für Stampfen und Rollen. */
export function waveSlopeAt(params, east, north, t) {
  let sx = 0
  let sy = 0
  for (let i = 0; i < WAVE_COUNT; i++) {
    const o = i * 4
    const c = params[o + 2] * Math.cos(params[o] * east + params[o + 1] * north - params[o + 3] * t + PHASES[i])
    sx += c * params[o]
    sy += c * params[o + 1]
  }
  return { sx, sy }
}
