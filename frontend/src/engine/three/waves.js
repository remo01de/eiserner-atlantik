// Gemeinsames Wellenfeld für Ozean-Shader und JS (Schiffsbewegung, Sehrohr-Überspülung).
//
// Alle Wellenvektoren liegen auf einem Gitter mit Periode PERIOD (m). Dadurch kann der
// Weltversatz modulo PERIOD in den Shader gegeben werden, ohne Sprung im Muster –
// wichtig für Float32-Genauigkeit bei Positionen von Hunderten Kilometern.

export const PERIOD = 2000
export const WAVE_COUNT = 24
const G = 9.81

// [nx, nNorth, Band] – λ = PERIOD / |n|
const LATTICE = [
  // Band 0: Dünung λ ≈ 140 m
  [14, 0, 0], [10, 10, 0], [0, 14, 0], [-10, 10, 0], [-14, 0, 0], [-10, -10, 0], [0, -14, 0], [10, -10, 0],
  // Band 1: Windsee λ ≈ 60 m
  [33, 0, 1], [23, 23, 1], [0, 33, 1], [-23, 23, 1], [-33, 0, 1], [-23, -23, 1], [0, -33, 1], [23, -23, 1],
  // Band 2: kurze See λ ≈ 33 m (um 22,5° versetzt)
  [55, 23, 2], [23, 55, 2], [-23, 55, 2], [-55, 23, 2], [-55, -23, 2], [-23, -55, 2], [23, -55, 2], [55, -23, 2],
]
const BAND_SHARE = [0.6, 0.3, 0.1]
const PHASES = LATTICE.map((_, i) => (i * 2.39996) % (Math.PI * 2)) // goldener Winkel

/**
 * Wellenparameter für Windrichtung und Höhe.
 * @param {number} windFromDeg meteorologische Windrichtung (woher)
 * @param {number} waveHeight Höhe Wellental–Kamm (m)
 * @returns {Float32Array} je Welle [kEast, kNorth, Amplitude, ω] (vec4-gepackt)
 */
export function waveParams(windFromDeg, waveHeight) {
  const toward = ((windFromDeg + 180) * Math.PI) / 180
  const dir = [Math.sin(toward), Math.cos(toward)]
  const weights = LATTICE.map(([nx, ny]) => {
    const len = Math.hypot(nx, ny)
    const c = (nx * dir[0] + ny * dir[1]) / len
    return Math.max(0, c) ** 2 + 0.04 // etwas Kreuzsee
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
