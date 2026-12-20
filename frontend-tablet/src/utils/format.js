import { bearingDeg, distanceNm } from './geo.js'

const pad = (n, l = 2) => String(n).padStart(l, '0')

export function formatDate(ms) {
  const d = new Date(ms)
  return `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`
}

export function formatTime(ms, seconds = false) {
  const d = new Date(ms)
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}${seconds ? ':' + pad(d.getUTCSeconds()) : ''}`
}

export function formatDateTime(ms) {
  return `${formatDate(ms)} ${formatTime(ms)}`
}

export function formatShortDateTime(ms) {
  const d = new Date(ms)
  return `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}. ${formatTime(ms)}`
}

/** Ankunftszeit: am selben Tag nur Uhrzeit (HH:MM), bei mehrtägigen Fahrten inkl. Datum (TT.MM. HH:MM). */
export function formatEta(etaMs, nowMs) {
  if (!Number.isFinite(etaMs)) return '–'
  if (Number.isFinite(nowMs)) {
    const a = new Date(etaMs)
    const b = new Date(nowMs)
    const sameDay =
      a.getUTCFullYear() === b.getUTCFullYear() &&
      a.getUTCMonth() === b.getUTCMonth() &&
      a.getUTCDate() === b.getUTCDate()
    if (sameDay) return formatTime(etaMs)
  }
  return formatShortDateTime(etaMs)
}

export function formatDuration(hours) {
  if (!Number.isFinite(hours)) return '–'
  const totalMin = Math.round(hours * 60)
  const d = Math.floor(totalMin / 1440)
  const h = Math.floor((totalMin % 1440) / 60)
  const m = totalMin % 60
  if (d > 0) return `${d} d ${h} h`
  if (h > 0) return `${h} h ${pad(m)} min`
  return `${m} min`
}

export function formatCourse(deg) {
  if (!Number.isFinite(deg)) return '–'
  return `${pad(Math.round(((deg % 360) + 360) % 360) % 360, 3)}°`
}

function dms(value, pos, neg) {
  const hemi = value >= 0 ? pos : neg
  const v = Math.abs(value)
  const deg = Math.floor(v)
  const min = Math.floor((v - deg) * 60)
  return `${deg}°${pad(min)}′ ${hemi}`
}

export function formatLatLon(lat, lon) {
  return `${dms(lat, 'N', 'S')}  ${dms(lon, 'O', 'W')}`
}

export function formatBrt(brt) {
  return `${Math.round(brt).toLocaleString('de-DE')} BRT`
}

export function contactIcon(c) {
  return c.source === 'hydrophone' || c.lat == null || c.lon == null ? 'hearing' : 'visibility'
}

export function formatContactLine(c, uboat) {
  if (c.source === 'hydrophone' && !c.lost) return `Horchpeilung ${formatCourse(c.bearing)}`
  if (c.lat == null || c.lon == null || !Number.isFinite(c.lat) || !Number.isFinite(c.lon)) {
    return Number.isFinite(c.bearing) ? `Letzte Horchpeilung ${formatCourse(c.bearing)}` : 'Letzte Peilung unbekannt'
  }
  const d = distanceNm(uboat.lat, uboat.lon, c.lat, c.lon)
  const b = bearingDeg(uboat.lat, uboat.lon, c.lat, c.lon)
  const motion = !Number.isFinite(c.speed)
    ? 'Kurs/Fahrt unbekannt'
    : c.speed < 0.2
      ? 'gestoppt'
      : `Kurs ${formatCourse(c.course)} · ${Number(c.speed).toFixed(1).replace(/\.0$/, '')} kn`
  const state = c.state === 'sinking' ? ' · sinkt' : c.state === 'damaged' ? ' · beschädigt' : ''
  return `${formatCourse(b)} · ${d.toFixed(1)} sm · ${motion}${state}`
}
