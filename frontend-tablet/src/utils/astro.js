// Sonnenstand (NOAA-Näherung, Genauigkeit ~1° – genügt für Tag/Nacht-Modell).
import { DEG } from './geo.js'

/**
 * Sonnenhöhe über dem Horizont in Grad.
 * @param {number} timeMs UTC-Zeitstempel
 * @param {number} lat Breite (°)
 * @param {number} lon Länge (°, Ost positiv)
 */
export function sunElevationDeg(timeMs, lat, lon) {
  return sunPosition(timeMs, lat, lon).elevation
}

/**
 * Sonnenstand: Höhe und Azimut (0 = Nord, im Uhrzeigersinn) in Grad.
 */
export function sunPosition(timeMs, lat, lon) {
  const date = new Date(timeMs)
  const start = Date.UTC(date.getUTCFullYear(), 0, 1)
  const dayOfYear = Math.floor((timeMs - start) / 86400000) + 1
  const hours = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600

  const gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (hours - 12) / 24)
  const eqTime =
    229.18 *
    (0.000075 + 0.001868 * Math.cos(gamma) - 0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) - 0.040849 * Math.sin(2 * gamma))
  const decl =
    0.006918 - 0.399912 * Math.cos(gamma) + 0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) + 0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) + 0.00148 * Math.sin(3 * gamma)

  const trueSolarMinutes = hours * 60 + eqTime + 4 * lon
  const hourAngle = (trueSolarMinutes / 4 - 180) * DEG
  const phi = lat * DEG
  const cosZenith = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(hourAngle)
  const elevation = 90 - Math.acos(Math.min(1, Math.max(-1, cosZenith))) / DEG
  const az = Math.atan2(Math.sin(hourAngle), Math.cos(hourAngle) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) / DEG + 180
  return { elevation, azimuth: ((az % 360) + 360) % 360 }
}

/**
 * Vereinfachter Mondstand (Höhe, Azimut, Phase 0…1) für Nachtlicht und Mondpfad auf dem Meer.
 * Synodische Periode ≈ 29,53 Tage; Referenz-Vollmond: 1941-09-05T17:36Z.
 */
export function moonPosition(timeMs, lat, lon) {
  const SYNODIC_MS = 29.530588 * 86400000
  const REF_FULL_MOON = Date.UTC(1941, 8, 5, 17, 36, 0)
  const cycle = (((timeMs - REF_FULL_MOON) / SYNODIC_MS) % 1 + 1) % 1
  // Beleuchtung: 1 bei Vollmond (cycle ≈ 0), 0.15 bei Neumond (Mindest-Sternenlicht)
  const illumination = 0.5 * (1 + Math.cos(cycle * Math.PI * 2))

  const sp = sunPosition(timeMs, lat, lon)
  // Der Mond eilt der Sonne im synodischen Zyklus um cycle * 360° nach (bei Vollmond ~180° versetzt)
  const hours = ((timeMs / 3600000) % 24 + 24) % 24
  const moonHourDeg = (hours * 15 + lon - 180 - (cycle + 0.5) * 360)
  const ha = moonHourDeg * DEG
  const decl = 18 * Math.sin((cycle * 2 + 0.35) * Math.PI) * DEG
  const phi = lat * DEG
  const cosZ = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(ha)
  const rawElevation = 90 - Math.acos(Math.min(1, Math.max(-1, cosZ))) / DEG
  // Stetige, weiche Mindesthöhe für Mondlicht-Atmosphäre bei Nacht (kein harter Sprung)
  const nightT = Math.max(0, Math.min(1, (-sp.elevation - 2) / 8))
  const smoothNight = nightT * nightT * (3 - 2 * nightT)
  const illumT = Math.max(0, Math.min(1, (illumination - 0.15) / 0.35))
  const smoothIllum = illumT * illumT * (3 - 2 * illumT)
  const minNightElev = (12 + illumination * 16) * smoothNight * smoothIllum
  const elevation = Math.max(rawElevation, minNightElev)
  const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) / DEG + 180
  return {
    elevation,
    azimuth: ((az % 360) + 360) % 360,
    illumination,
  }
}
