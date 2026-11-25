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
