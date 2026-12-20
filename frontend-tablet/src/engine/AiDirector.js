// Konvoi-Spawning, Zickzack-Kurse, BdU-Meldungen und Wetter.
// (Zerstörer-Zustandsautomat PATROL/INVESTIGATE/ATTACK folgt in Meilenstein 4.)
import { angleDiff, bearingDeg, distanceNm, movePosition, normalize360 } from '../utils/geo.js'
import { nearestSeaPoint } from '../data/coastline.js'
import { isInsideGrid } from '../utils/marineGrid.js'
import { CONVOY_ROUTES, INDEPENDENT_ROUTES } from '../data/routes.js'
import { ESCORT_TYPES, MERCHANT_TYPES, pickWeighted, randomEscortName, randomMerchantName } from '../data/ships.js'
import { moveEntity } from './PhysicsEngine.js'
import { bduAcknowledge, convoyReport, ownStatusReport, patrolOrder } from './Radio.js'

const HOUR = 3600 * 1000
const NEVER = Number.MAX_SAFE_INTEGER // JSON-sicher (Infinity würde beim Speichern zu null)
const rand = (a, b) => a + Math.random() * (b - a)
const randInt = (a, b) => Math.floor(rand(a, b + 1))
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)]

const ZIGZAG_OFFSETS = [-25, -15, 0, 0, 15, 25]
const WAYPOINT_REACHED_NM = 3

// ---------------------------------------------------------------------------
// Routen-Geometrie
// ---------------------------------------------------------------------------

function routeLength(wps) {
  let total = 0
  for (let i = 1; i < wps.length; i++) total += distanceNm(wps[i - 1][0], wps[i - 1][1], wps[i][0], wps[i][1])
  return total
}

/** Punkt in `dist` sm entlang der Route. */
function pointAlongRoute(wps, dist) {
  let remaining = dist
  for (let i = 1; i < wps.length; i++) {
    const [la1, lo1] = wps[i - 1]
    const [la2, lo2] = wps[i]
    const seg = distanceNm(la1, lo1, la2, lo2)
    if (remaining <= seg) {
      const p = movePosition(la1, lo1, bearingDeg(la1, lo1, la2, lo2), remaining)
      return { lat: p.lat, lon: p.lon, nextIndex: i }
    }
    remaining -= seg
  }
  const last = wps[wps.length - 1]
  return { lat: last[0], lon: last[1], nextIndex: wps.length - 1 }
}

/** Erste Strecke entlang der Route, die im Kartenbereich liegt. */
function entryDistance(wps) {
  const total = routeLength(wps)
  for (let d = 0; d < total; d += 5) {
    const p = pointAlongRoute(wps, d)
    if (isInsideGrid(p.lat, p.lon)) return d
  }
  return 0
}

/** Letzter Punkt der Route im Kartenbereich. */
function exitDistance(wps) {
  const total = routeLength(wps)
  for (let d = total; d > 0; d -= 5) {
    const p = pointAlongRoute(wps, d)
    if (isInsideGrid(p.lat, p.lon)) return d
  }
  return total
}

// ---------------------------------------------------------------------------
// Spawning
// ---------------------------------------------------------------------------

function buildMerchants(store, count, used) {
  const ships = []
  for (let i = 0; i < count; i++) {
    const t = pickWeighted(MERCHANT_TYPES)
    ships.push({
      id: store.nextId('s'),
      name: randomMerchantName(used),
      type: t.type,
      brt: Math.round(rand(t.brt[0], t.brt[1]) / 10) * 10,
      mastHeight: t.mastHeight,
      sunk: false,
      state: 'formation', // formation | damaged | sinking
      damage: 0,
    })
  }
  return ships
}

/** Formation: Kolonnen im Abstand von 800 m, Schiffe 600 m hintereinander. */
function arrangeConvoy(ships, escorts) {
  const columns = ships.length >= 12 ? 4 : 3
  const rows = Math.ceil(ships.length / columns)
  ships.forEach((s, i) => {
    const col = i % columns
    const row = Math.floor(i / columns)
    s.offsetX = (col - (columns - 1) / 2) * 800 // m quer zur Fahrtrichtung (+ = Steuerbord)
    s.offsetY = -row * 600 // m längs (+ = voraus)
  })
  const halfWidth = ((columns - 1) / 2) * 800
  const length = (rows - 1) * 600
  const stations = [
    { x: 0, y: 2500 },
    { x: -halfWidth - 2200, y: -length * 0.3 },
    { x: halfWidth + 2200, y: -length * 0.3 },
    { x: 0, y: -length - 2500 },
    { x: -halfWidth - 2000, y: 1500 },
  ]
  escorts.forEach((e, i) => {
    const st = stations[i % stations.length]
    e.offsetX = st.x
    e.offsetY = st.y
    e.aiState = 'PATROL'
  })
}

function spawnConvoy(store, { initial = false } = {}) {
  const route = pick(CONVOY_ROUTES)
  const wps = route.waypoints
  const entry = entryDistance(wps)
  const exit = exitDistance(wps)
  // Neue Geleitzüge laufen gerade ins Gebiet ein; beim Spielstart irgendwo im ersten Drittel.
  const start = initial ? entry + rand(0.1, 0.35) * (exit - entry) : entry + rand(0, 0.05) * (exit - entry)
  const rawPos = pointAlongRoute(wps, start)
  const seaPos = nearestSeaPoint(rawPos.lat, rawPos.lon)
  const pos = { ...rawPos, lat: seaPos.lat, lon: seaPos.lon }

  const number = ++store.director.convoyNumbers[route.prefix]
  const used = new Set()
  const ships = buildMerchants(store, randInt(route.merchants[0], route.merchants[1]), used)
  const escortNames = new Set()
  const escorts = Array.from({ length: randInt(route.escorts[0], route.escorts[1]) }, () => {
    const t = pickWeighted(ESCORT_TYPES)
    return { id: store.nextId('s'), name: randomEscortName(escortNames), type: t.type, maxSpeed: t.speed, brt: t.tons, mastHeight: t.mastHeight, sunk: false, state: 'formation', damage: 0 }
  })
  arrangeConvoy(ships, escorts)

  const now = store.campaign.worldTimeMs
  const baseCourse = bearingDeg(pos.lat, pos.lon, wps[pos.nextIndex][0], wps[pos.nextIndex][1])
  const convoy = {
    id: store.nextId('c'),
    kind: 'convoy',
    name: `${route.prefix} ${number}`,
    from: route.from,
    to: route.to,
    waypoints: wps,
    wpIndex: pos.nextIndex,
    lat: pos.lat,
    lon: pos.lon,
    baseCourse,
    formationHeading: baseCourse,
    course: baseCourse,
    speed: Math.round(rand(route.speed[0], route.speed[1]) * 2) / 2,
    zigzagOffset: 0,
    nextZigzagMs: now + rand(0.6, 1.5) * HOUR,
    nextReportMs: now + (initial ? rand(0.3, 1.0) : rand(2, 8)) * HOUR,
    ships,
    escorts,
    spawnedMs: now,
  }
  store.entities.push(convoy)
  return convoy
}

function spawnIndependent(store) {
  const wps = pick(INDEPENDENT_ROUTES)
  const entry = entryDistance(wps)
  const rawPos = pointAlongRoute(wps, entry + rand(0, 40))
  const seaPos = nearestSeaPoint(rawPos.lat, rawPos.lon)
  const pos = { ...rawPos, lat: seaPos.lat, lon: seaPos.lon }
  const now = store.campaign.worldTimeMs
  const ship = buildMerchants(store, 1, new Set())[0]
  ship.offsetX = 0
  ship.offsetY = 0
  const baseCourse = bearingDeg(pos.lat, pos.lon, wps[pos.nextIndex][0], wps[pos.nextIndex][1])
  const entity = {
    id: store.nextId('i'),
    kind: 'independent',
    name: ship.name,
    waypoints: wps,
    wpIndex: pos.nextIndex,
    lat: pos.lat,
    lon: pos.lon,
    baseCourse,
    course: baseCourse,
    speed: Math.round(rand(9.5, 13)),
    zigzagOffset: 0,
    nextZigzagMs: now + rand(0.5, 1.2) * HOUR,
    nextReportMs: Math.random() < 0.35 ? now + rand(1, 6) * HOUR : NEVER,
    ships: [ship],
    escorts: [],
    spawnedMs: now,
  }
  store.entities.push(entity)
  return entity
}

// ---------------------------------------------------------------------------
// Meldungen
// ---------------------------------------------------------------------------

function sendReport(store, entity) {
  const now = store.campaign.worldTimeMs
  // Meldung beruht auf einer 1–3 h alten Beobachtung mit Ortungsfehler.
  const ageH = rand(1, 3)
  const back = movePosition(entity.lat, entity.lon, normalize360(entity.baseCourse + 180), entity.speed * ageH)
  const errorNm = rand(8, 25)
  const rawErr = movePosition(back.lat, back.lon, rand(0, 360), rand(0, errorNm))
  const err = nearestSeaPoint(rawErr.lat, rawErr.lon)
  if (!isInsideGrid(err.lat, err.lon)) return
  store.receiveRadio(
    convoyReport({
      timeMs: now,
      boatName: store.campaign.boatName,
      convoy: entity,
      observedLat: err.lat,
      observedLon: err.lon,
      observedMs: now - ageH * HOUR,
      errorNm,
    }),
  )
  store.addLog(`Funkspruch vom BdU eingegangen (${entity.kind === 'convoy' ? 'Geleitzugmeldung' : 'Feindmeldung'}).`, 'radio')
}

/** Spieler sendet Standortmeldung; BdU antwortet nach etwa einer Stunde. */
export function sendStatusReport(store) {
  const u = store.uboat
  const now = store.campaign.worldTimeMs
  const torpedoes = u.tubes.filter((t) => t.loaded).length + u.reserveTorpedoes
  const msg = ownStatusReport({
    timeMs: now,
    boatName: store.campaign.boatName,
    lat: u.lat,
    lon: u.lon,
    diesel: u.dieselPercent,
    torpedoes,
    sunkBrt: store.campaign.totalSunkBRT,
  })
  store.radioLog.unshift({ id: store.nextId('r'), timeMs: now, markerVisible: false, ...msg })
  store.addLog('Standortmeldung an BdU abgesetzt.', 'radio')
  // Gegner peilen jeden Funkspruch an (HF/DF)
  store.director.lastTransmission = { lat: u.lat, lon: u.lon, timeMs: now }
  store.director.pendingRadio.push({ atMs: now + rand(0.6, 1.4) * HOUR, type: 'ack' })
}

function deliverPending(store) {
  const now = store.campaign.worldTimeMs
  const due = store.director.pendingRadio.filter((p) => p.atMs <= now)
  if (!due.length) return
  store.director.pendingRadio = store.director.pendingRadio.filter((p) => p.atMs > now)
  for (const p of due) {
    if (p.type === 'ack') {
      const u = store.uboat
      let text = 'Standortmeldung erhalten. Weiter operieren nach eigenem Ermessen.'
      if (u.dieselPercent < 25) {
        const hp = store.campaign.homePort
        text = `Standortmeldung erhalten. Brennstofflage beachten – Rückmarsch nach ${hp.name} freigestellt.`
      }
      store.receiveRadio(bduAcknowledge({ timeMs: now, boatName: store.campaign.boatName, text }))
      // Mit der Antwort kommt die aktuellste Lagemeldung zum nächsten Geleitzug.
      const nearest = store.entities
        .filter((e) => e.kind === 'convoy')
        .sort((a, b) => distanceNm(u.lat, u.lon, a.lat, a.lon) - distanceNm(u.lat, u.lon, b.lat, b.lon))[0]
      if (nearest) sendReport(store, nearest)
    }
  }
}

// ---------------------------------------------------------------------------
// Wetterfronten
// ---------------------------------------------------------------------------

const WEATHER_FRONTS = [
  { phase: 'clear', label: 'Aufgelockert', cloud: 0.22, fog: 0.06, rain: 0, wind: [6, 14] },
  { phase: 'overcast', label: 'Bedeckt', cloud: 0.62, fog: 0.18, rain: 0.08, wind: [12, 22] },
  { phase: 'squall', label: 'Regenböen', cloud: 0.9, fog: 0.34, rain: 0.72, wind: [22, 38] },
  { phase: 'fog', label: 'Seenebel', cloud: 0.75, fog: 0.72, rain: 0.15, wind: [4, 12] },
]

function updateWeather(store) {
  const w = store.weather
  // Gelegentlicher Wechsel der Wetterfront im Nordatlantik
  if (!w.frontPhase || Math.random() < 0.14) {
    const next = pick(WEATHER_FRONTS)
    w.frontPhase = next.phase
    w.frontLabel = next.label
  }
  const target = WEATHER_FRONTS.find((f) => f.phase === w.frontPhase) ?? WEATHER_FRONTS[1]
  w.windDirection = normalize360(w.windDirection + rand(-14, 14))
  const targetWind = (target.wind[0] + target.wind[1]) / 2
  w.windSpeedKnots = Math.min(42, Math.max(2, w.windSpeedKnots + (targetWind - w.windSpeedKnots) * 0.25 + rand(-3, 3)))
  w.cloudCover = Math.min(1, Math.max(0.05, (w.cloudCover ?? 0.45) + (target.cloud - (w.cloudCover ?? 0.45)) * 0.3 + rand(-0.08, 0.08)))
  w.fogDensity = Math.min(0.9, Math.max(0, w.fogDensity + (target.fog - w.fogDensity) * 0.25 + rand(-0.06, 0.06)))
  w.rainIntensity = Math.min(1, Math.max(0, (w.rainIntensity ?? 0) + (target.rain - (w.rainIntensity ?? 0)) * 0.35 + rand(-0.05, 0.05)))
  w.waveHeightMeters = Math.round((0.2 + 0.11 * w.windSpeedKnots) * 10) / 10
}

// ---------------------------------------------------------------------------
// Haupt-Update
// ---------------------------------------------------------------------------

function initialize(store) {
  const d = store.director
  d.initialized = true
  const now = store.campaign.worldTimeMs
  d.nextConvoyMs = now + rand(30, 55) * HOUR
  d.nextIndependentMs = now + rand(4, 10) * HOUR
  d.nextWeatherMs = now + HOUR

  const convoy = spawnConvoy(store, { initial: true })
  spawnIndependent(store)
  spawnIndependent(store)

  // Angriffsraum: Ein Punkt auf der Route ca. 30–40 h vor dem Geleitzug.
  const ahead = pointAlongRoute(
    convoy.waypoints,
    Math.min(exitDistance(convoy.waypoints), routeDistanceOf(convoy) + convoy.speed * rand(30, 40)),
  )
  store.receiveRadio(
    patrolOrder({
      timeMs: now,
      boatName: store.campaign.boatName,
      lat: ahead.lat,
      lon: ahead.lon,
      reason: `Mit Geleitzugverkehr ${convoy.from} – ${convoy.to} ist zu rechnen.`,
    }),
  )
  store.addLog(`${store.campaign.boatName} in See. ${store.campaign.patrolNumber}. Feindfahrt.`)
}

/** Ungefähr zurückgelegte Strecke einer Einheit auf ihrer Route. */
function routeDistanceOf(entity) {
  const wps = entity.waypoints
  let d = 0
  for (let i = 1; i < entity.wpIndex; i++) d += distanceNm(wps[i - 1][0], wps[i - 1][1], wps[i][0], wps[i][1])
  const prev = wps[entity.wpIndex - 1]
  if (prev) d += distanceNm(prev[0], prev[1], entity.lat, entity.lon)
  return d
}

function steerEntity(store, e, dt) {
  // Beschädigte/sinkende Einzelfahrer (oder aufgelöste Konvois) werden ausschließlich von DamageSystem bewegt.
  if (e.kind === 'independent' && e.ships[0]?.state && e.ships[0].state !== 'formation') return true
  if (e.kind === 'convoy' && (!e.escorts || e.escorts.length === 0) && e.ships.length > 0 && e.ships.every((s) => s.state && s.state !== 'formation')) return true
  const now = store.campaign.worldTimeMs
  const target = e.waypoints[e.wpIndex]
  if (!target) return false
  if (distanceNm(e.lat, e.lon, target[0], target[1]) < WAYPOINT_REACHED_NM) {
    e.wpIndex++
    if (e.wpIndex >= e.waypoints.length) return false
  }
  const wp = e.waypoints[e.wpIndex]
  e.baseCourse = bearingDeg(e.lat, e.lon, wp[0], wp[1])
  if (now >= e.nextZigzagMs) {
    e.zigzagOffset = pick(ZIGZAG_OFFSETS)
    e.nextZigzagMs = now + rand(0.6, 1.5) * HOUR
  }
  e.course = normalize360(e.baseCourse + e.zigzagOffset)
  // Formation dreht langsam auf den neuen Generalkurs (0,05°/s) – kein Springen der Kolonnen
  if (e.formationHeading == null) e.formationHeading = e.baseCourse
  const turn = angleDiff(e.formationHeading, e.baseCourse)
  e.formationHeading = normalize360(e.formationHeading + Math.max(-0.05 * dt, Math.min(0.05 * dt, turn)))
  moveEntity(e, dt)
  return true
}

/**
 * @param {ReturnType<import('../stores/gameStore.js').useGameStore>} store
 * @param {number} dt Simulationssekunden
 */
export function updateDirector(store, dt) {
  const d = store.director
  if (!d.initialized) initialize(store)
  const now = store.campaign.worldTimeMs

  if (now >= d.nextConvoyMs) {
    spawnConvoy(store)
    d.nextConvoyMs = now + rand(30, 60) * HOUR
  }
  if (now >= d.nextIndependentMs) {
    spawnIndependent(store)
    d.nextIndependentMs = now + rand(8, 16) * HOUR
  }
  if (now >= d.nextWeatherMs) {
    updateWeather(store)
    d.nextWeatherMs = now + HOUR
  }

  // Bewegung & Lebensende
  const finished = []
  for (const e of store.entities) {
    if (e.kind !== 'convoy' && e.kind !== 'independent') continue
    const alive = steerEntity(store, e, dt)
    if (!alive || (!isInsideGrid(e.lat, e.lon) && e.wpIndex > 1 && now - e.spawnedMs > 12 * HOUR)) finished.push(e.id)
    else if (now >= e.nextReportMs) {
      if (!(e.kind === 'independent' && e.ships[0]?.state && e.ships[0].state !== 'formation')) sendReport(store, e)
      e.nextReportMs = e.kind === 'convoy' && Math.random() < 0.7 ? now + rand(6, 12) * HOUR : NEVER
    }
  }
  if (finished.length) {
    store.entities = store.entities.filter((e) => !finished.includes(e.id))
    store.contacts = store.contacts.filter((c) => !finished.includes(c.entityId))
  }

  deliverPending(store)
}
