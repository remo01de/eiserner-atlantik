// BdU-Funkverkehr: Nachrichtenaufbau & Schlüssel-Gruppen (optische Enigma-Nachbildung).
import { gridLabel } from '../utils/marineGrid.js'

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

function hashString(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function mulberry32(seed) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Erzeugt 4er-Buchstabengruppen in passender Länge zum Klartext. */
export function cipherGroups(plainText) {
  const rnd = mulberry32(hashString(plainText))
  const letters = plainText.replace(/[^A-Za-zÄÖÜäöü0-9]/g, '').length
  const groupCount = Math.max(8, Math.ceil(letters / 4))
  const groups = []
  for (let g = 0; g < groupCount; g++) {
    let s = ''
    for (let i = 0; i < 4; i++) s += ALPHABET[Math.floor(rnd() * 26)]
    groups.push(s)
  }
  return groups.join(' ')
}

const pad = (n, l = 2) => String(n).padStart(l, '0')

/** Funkspruch-Kopf wie "FT 0412/12/9". */
export function ftNumber(timeMs) {
  const d = new Date(timeMs)
  return `FT ${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}/${d.getUTCDate()}/${d.getUTCMonth() + 1}`
}

export function formatDayTime(timeMs) {
  const d = new Date(timeMs)
  return `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}. ${pad(d.getUTCHours())}${pad(d.getUTCMinutes())} Uhr`
}

function course3(deg) {
  return pad(Math.round(deg / 10) * 10 % 360, 3)
}

function buildMessage({ timeMs, from, to, lines, marker = null, kind = 'bdu', priority = 'normal' }) {
  const plainText = lines.join('\n')
  return {
    kind,
    priority,
    header: `${ftNumber(timeMs)} · ${from} → ${to}`,
    from,
    to,
    plainText,
    cipherText: cipherGroups(plainText),
    marker,
  }
}

/** Geleitzug-Meldung (B-Dienst / Fühlungshalter). */
export function convoyReport({ timeMs, boatName, convoy, observedLat, observedLon, observedMs, errorNm }) {
  const grid = gridLabel(observedLat, observedLon)
  const what = convoy.kind === 'convoy' ? `Geleitzug ${convoy.name}` : `Einzelfahrer (${convoy.ships[0]?.type ?? 'Dampfer'})`
  const strength = convoy.kind === 'convoy'
    ? `Stärke etwa ${convoy.ships.length} Dampfer, ${convoy.escorts.length} Bewacher.`
    : 'Ohne Geleit.'
  const lines = [
    `An alle Boote im Nordatlantik.`,
    `${what} am ${formatDayTime(observedMs)} in Quadrat ${grid}.`,
    `Kurs ${course3(convoy.baseCourse ?? convoy.course)}, Fahrt ${Math.round(convoy.speed)} sm.`,
    strength,
    convoy.kind === 'convoy' ? 'Boote in der Nähe operieren auf Geleitzug. Fühlung halten und melden. Ran!' : 'Nahestehende Boote angreifen.',
    'BdU.',
  ]
  return buildMessage({
    timeMs,
    from: 'BdU',
    to: convoy.kind === 'convoy' ? 'alle Boote' : boatName,
    lines,
    priority: convoy.kind === 'convoy' ? 'high' : 'normal',
    marker: {
      entityId: convoy.id,
      label: convoy.kind === 'convoy' ? convoy.name : 'Einzelfahrer',
      lat: observedLat,
      lon: observedLon,
      course: convoy.baseCourse ?? convoy.course,
      speed: convoy.speed,
      timeMs: observedMs,
      errorNm,
      grid,
    },
  })
}

/** Operationsbefehl: Angriffsraum besetzen. */
export function patrolOrder({ timeMs, boatName, lat, lon, reason }) {
  const grid = gridLabel(lat, lon)
  return buildMessage({
    timeMs,
    from: 'BdU',
    to: boatName,
    lines: [
      `${boatName} marschiert in Quadrat ${grid} und besetzt Angriffsraum.`,
      reason,
      'Funkstille wahren bis Feindberührung. BdU.',
    ],
    priority: 'high',
    marker: { entityId: null, label: `Angriffsraum ${grid}`, lat, lon, course: null, speed: 0, timeMs, errorNm: 0, grid, area: true },
  })
}

/** Eigene Standortmeldung (Klartext für den Spieler sichtbar, verschlüsselt gesendet). */
export function ownStatusReport({ timeMs, boatName, lat, lon, diesel, torpedoes, sunkBrt }) {
  const msg = buildMessage({
    timeMs,
    from: boatName,
    to: 'BdU',
    kind: 'own',
    lines: [
      `Standort Quadrat ${gridLabel(lat, lon)}.`,
      `Brennstoff ${Math.round(diesel)} %, ${torpedoes} Aale an Bord.`,
      sunkBrt > 0 ? `Bisher versenkt: ${sunkBrt.toLocaleString('de-DE')} BRT.` : 'Bisher keine Erfolge.',
      boatName + '.',
    ],
  })
  msg.decrypted = true
  return msg
}

export function bduAcknowledge({ timeMs, boatName, text }) {
  return buildMessage({ timeMs, from: 'BdU', to: boatName, lines: [text, 'BdU.'] })
}
