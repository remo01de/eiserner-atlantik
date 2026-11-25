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
