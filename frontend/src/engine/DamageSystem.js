// Trefferwirkung, Nachzügler, Untergang und Erfolgsmeldung.
import { angleDiff, bearingDeg, distanceNm, movePosition, normalize360 } from '../utils/geo.js'
import { isLand, nearestSeaPoint } from '../data/coastline.js'
import { gridLabel } from '../utils/marineGrid.js'
import { sinkThreshold, isEscortType } from '../data/ships.js'
import { emit } from './events.js'
import { rewardSinking } from './CrewSystem.js'

const MIN = 60 * 1000
const rand = (a, b) => a + Math.random() * (b - a)

function detach(ship, pose) {
  if (ship.state === 'formation' || !ship.state) {
    ship.lat = pose.lat
    ship.lon = pose.lon
    ship.course = pose.course
    ship.speed = pose.speed
  }
}

/** Hält die Container-Position eines Einzelfahrers (oder vollständig bewacherlosen Geleitzugs) synchron zum echten Schiff. */
function syncEntityWithShips(entity) {
  if (entity.kind === 'independent' && entity.ships.length === 1) {
    const s = entity.ships[0]
    if (s.state && s.state !== 'formation' && s.lat != null) {
      entity.lat = s.lat
      entity.lon = s.lon
      entity.course = s.course
      entity.speed = s.speed
    }
  } else if (
    entity.kind === 'convoy' &&
    (!entity.escorts || entity.escorts.length === 0) &&
    entity.ships.length > 0 &&
    entity.ships.every((s) => s.state && s.state !== 'formation' && s.lat != null)
  ) {
    const s = entity.ships[0]
    entity.lat = s.lat
    entity.lon = s.lon
    entity.course = s.course
    entity.speed = s.speed
  }
}

/**
 * Torpedotreffer auf ein Schiff.
 * @returns {'sinking'|'damaged'}
 */
export function applyTorpedoHit(store, entity, ship, pose, torpedo) {
  detach(ship, pose)
  if (torpedo) ship.alliedHitBy = null
  const warhead = rand(0.55, 1.1)
  ship.damage = (ship.damage ?? 0) + warhead
  const threshold = sinkThreshold(ship)
  const tanker = ship.type === 'Tanker'
  const name = isEscortType(ship.type) ? ship.name : `${ship.name} (${ship.type})`

  emit('explosion', { lat: pose.lat, lon: pose.lon, shipId: ship.id, big: tanker, torpedoId: torpedo?.id })
  if (torpedo) {
    // Bewacher suchen am Abschussort (Blasenbahn zurückverfolgt) – nur ungefähr bekannt
    entity.lastAttack = { lat: torpedo.startLat, lon: torpedo.startLon, timeMs: store.campaign.worldTimeMs, wake: torpedo.wake }
  }

  if (ship.damage >= threshold) {
    ship.state = 'sinking'
    ship.sinkProgress = 0
    // Große Schiffe sinken langsamer; Tanker brennen lange.
    const base = isEscortType(ship.type) ? rand(1.5, 5) : rand(4, 14) * Math.sqrt((ship.brt ?? 5000) / 5000)
    ship.sinkDurationMs = (tanker ? base * 1.6 : base) * MIN
    ship.fire = tanker || Math.random() < 0.4
    store.addLog(`Treffer! ${name} sinkt.`, 'contact')
  } else {
    ship.state = 'damaged'
    ship.fire = Math.random() < 0.3
    ship.floodPerHour = ship.damage > threshold * 0.6 ? rand(0.05, 0.25) : 0
    store.addLog(`Treffer! ${name} beschädigt, fällt zurück.`, 'contact')
  }

  syncEntityWithShips(entity)
  alertEntity(store, entity)
  return ship.state
}

/** Angegriffene Einheit reagiert: Geleitzug zackt weg, fahrtfähiger Einzelfahrer dreht ab. */
function alertEntity(store, entity) {
  if (entity.alerted) return
  entity.alerted = true
  entity.nextZigzagMs = store.campaign.worldTimeMs + rand(20, 40) * MIN
  if (entity.kind === 'convoy') {
    entity.speed = Math.round((entity.speed + 1.5) * 2) / 2
    entity.zigzagOffset = Math.random() < 0.5 ? -40 : 40
    store.addLog(`${entity.name} zackt weg und läuft mehr Fahrt.`, 'warn')
  } else {
    const s = entity.ships[0]
    if (!s || s.state === 'sinking' || s.damage > 0.8) return
    const away = bearingDeg(store.uboat.lat, store.uboat.lon, s.lat ?? entity.lat, s.lon ?? entity.lon)
    if (s.state === 'damaged') {
      // Beschädigter Einzelfahrer dreht ab, beschleunigt aber nicht auf AK
      if (s.speed > 0.2) {
        s.course = normalize360(s.course + Math.max(-70, Math.min(70, angleDiff(s.course, away))))
        entity.course = s.course
      }
      return
    }
    entity.speed = Math.round((entity.speed + 1.5) * 2) / 2
    entity.zigzagOffset = Math.max(-70, Math.min(70, angleDiff(entity.baseCourse ?? entity.course, away)))
    store.addLog(`${entity.name} dreht ab und läuft äußerste Kraft.`, 'warn')
  }
}

/**
 * Granattreffer des Deckgeschützes: wenig Wirkung pro Schuss, aber Feuer frisst weiter.
 * Kleine Frachter brauchen etwa 8–12 Treffer, große deutlich mehr.
 */
export function applyShellHit(store, entity, ship, pose) {
  detach(ship, pose)
  ship.alliedHitBy = null
  ship.damage = (ship.damage ?? 0) + rand(0.05, 0.1)
  ship.shellHits = (ship.shellHits ?? 0) + 1
  if (!ship.fire && Math.random() < 0.12) {
    ship.fire = true
    store.addLog(`${ship.name} brennt!`, 'contact')
  }
  ship.floodPerHour = Math.max(ship.floodPerHour ?? 0, ship.fire ? 0.08 : 0) + 0.01
  const threshold = sinkThreshold(ship)
  if (ship.state === 'sinking') return ship.state
  if (ship.damage >= threshold) {
    ship.state = 'sinking'
    ship.sinkProgress = 0
    ship.sinkDurationMs = rand(5, 15) * MIN
    store.addLog(`${ship.name} sinkt nach ${ship.shellHits} Granattreffern.`, 'contact')
  } else {
    if (ship.state !== 'damaged') ship.state = 'damaged'
    // Jeder Schuss braucht eine Beobachtung; nur der erste Treffer wird als Meldung eingeblendet
    if (ship.shellHits === 1) store.addLog(`Treffer! Granate sitzt in ${ship.name}.`, 'contact')
    else store.addLog(`Treffer – ${ship.shellHits}. Granate in ${ship.name}.`)
  }
  syncEntityWithShips(entity)
  alertEntity(store, entity)
  return ship.state
}

function clearTdcIfSunkTarget(store, ship) {
  const tdc = store.uboat?.tdc
  if (!tdc?.hasData) return
  const sameId = tdc.targetShipId && tdc.targetShipId === ship.id
  const sameName = !tdc.targetShipId && !!(tdc.targetName && ship.name && tdc.targetName.includes(ship.name))
  const nearAnchor =
    !tdc.targetShipId &&
    ship.lat != null &&
    tdc.anchorLat != null &&
    distanceNm(ship.lat, ship.lon, tdc.anchorLat, tdc.anchorLon) < 1.5
  if (!sameId && !sameName && !nearAnchor) return
  tdc.hasData = false
  tdc.targetShipId = null
  tdc.targetName = null
  tdc.targetCourse = 90
  tdc.targetSpeedKnots = 8
  tdc.targetRangeMeters = 1800
  tdc.sources = { bearing: 'none', range: 'default', course: 'default', speed: 'default' }
  tdc.stale = false
  tdc.staleReason = null
  tdc.trackedCourseRef = null
  tdc.trackedSpeedRef = null
  tdc.solution = null
  tdc.calculatedGyroAngle = 0
  store.addLog(`TVhRe: Ziel ${ship.name} gesunken – Zielverfolgung beendet.`)
}

function creditSinking(store, entity, ship) {
  const escort = isEscortType(ship.type)
  clearTdcIfSunkTarget(store, ship)
  if (ship.alliedHitBy) {
    store.contacts = store.contacts.filter((c) => c.entityId !== ship.id)
    store.addLog(
      `Rudel-Versenkung (${ship.alliedHitBy}): ${ship.name}, ${ship.type}, ${(ship.brt ?? 0).toLocaleString('de-DE')} ${escort ? 't' : 'BRT'}.`,
      'radio',
    )
    emit('shipSunk', { shipId: ship.id, lat: ship.lat, lon: ship.lon })
    return
  }
  const entry = {
    id: ship.id,
    name: ship.name,
    type: ship.type,
    brt: ship.brt ?? 0,
    timestamp: store.campaign.worldTimeMs,
    grid: gridLabel(ship.lat, ship.lon),
    convoy: entity.kind === 'convoy' ? entity.name : null,
    patrol: store.campaign.patrolNumber,
    warship: escort,
  }
  store.sunkLog.unshift(entry)
  // Kriegsschiffe zählen als Tonnage (t Wasserverdrängung) mit in die Erfolgsbilanz.
  store.campaign.totalSunkBRT += entry.brt
  store.contacts = store.contacts.filter((c) => c.entityId !== ship.id)
  store.addLog(
    `Versenkt: ${ship.name}, ${ship.type}, ${entry.brt.toLocaleString('de-DE')} ${escort ? 't' : 'BRT'} in ${entry.grid}.`,
    'contact',
  )
  rewardSinking(store, entry.brt)
  emit('shipSunk', { shipId: ship.id, lat: ship.lat, lon: ship.lon })
}

/** Nachzügler und sinkende Schiffe fortschreiben. */
export function updateShips(store, dt) {
  const emptied = []
  for (const e of store.entities) {
    if (e.kind !== 'convoy' && e.kind !== 'independent') continue
    for (const list of [e.ships, e.escorts]) {
      for (let i = list.length - 1; i >= 0; i--) {
        const s = list[i]
        if (s.state === 'damaged') {
          // Beschädigte Schiffe fallen auf höchstens 3 kn ab (schwer beschädigte bleiben liegen) – nie schneller werden
          const target = s.damage > 0.8 ? 0 : 3
          if (s.speed > target) s.speed = Math.max(target, s.speed - 0.01 * dt)
          if (s.floodPerHour) {
            s.damage += s.floodPerHour * (dt / 3600)
            if (s.damage >= sinkThreshold(s)) {
              s.state = 'sinking'
              s.sinkProgress = 0
              s.sinkDurationMs = rand(3, 8) * MIN
              store.addLog(`${s.name} hat zu viel Wasser genommen und sinkt.`, 'contact')
            }
          }
        } else if (s.state === 'sinking') {
          s.speed = Math.max(0, s.speed - 0.05 * dt)
          s.sinkProgress = Math.min(1, s.sinkProgress + (dt * 1000) / s.sinkDurationMs)
          if (s.sinkProgress >= 1) {
            creditSinking(store, e, s)
            list.splice(i, 1)
            continue
          }
        } else {
          continue
        }
        if (s.speed > 0) {
          if (isLand(s.lat, s.lon)) {
            const sea = nearestSeaPoint(s.lat, s.lon)
            s.lat = sea.lat
            s.lon = sea.lon
          }
          const p = movePosition(s.lat, s.lon, s.course, s.speed * (dt / 3600))
          if (!isLand(p.lat, p.lon)) {
            s.lat = p.lat
            s.lon = p.lon
          } else {
            s.speed = 0
          }
        }
      }
    }
    syncEntityWithShips(e)
    if (!e.ships.length && (e.kind === 'independent' || !e.escorts.length)) emptied.push(e.id)
  }
  if (emptied.length) {
    store.entities = store.entities.filter((x) => !emptied.includes(x.id))
    store.contacts = store.contacts.filter((c) => !emptied.includes(c.entityId))
  }
}
