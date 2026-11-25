// Trefferwirkung, Nachzügler, Untergang und Erfolgsmeldung.
import { angleDiff, bearingDeg, movePosition } from '../utils/geo.js'
import { gridLabel } from '../utils/marineGrid.js'
import { sinkThreshold, isEscortType } from '../data/ships.js'
import { emit } from './events.js'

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

/**
 * Torpedotreffer auf ein Schiff.
 * @returns {'sinking'|'damaged'}
 */
export function applyTorpedoHit(store, entity, ship, pose, torpedo) {
  detach(ship, pose)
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

  alertEntity(store, entity)
  return ship.state
}

/** Angegriffene Einheit reagiert: Geleitzug zackt weg, Einzelfahrer läuft vom Boot ab. */
function alertEntity(store, entity) {
  if (entity.alerted) return
  entity.alerted = true
  entity.speed = Math.round((entity.speed + 1.5) * 2) / 2
  entity.nextZigzagMs = store.campaign.worldTimeMs + rand(20, 40) * MIN
  if (entity.kind === 'convoy') {
    entity.zigzagOffset = Math.random() < 0.5 ? -40 : 40
    store.addLog(`${entity.name} zackt weg und läuft mehr Fahrt.`, 'warn')
  } else {
    // möglichst direkt vom Boot weg
    const away = bearingDeg(store.uboat.lat, store.uboat.lon, entity.lat, entity.lon)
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
  alertEntity(store, entity)
  return ship.state
}

function creditSinking(store, entity, ship) {
  const escort = isEscortType(ship.type)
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
  store.addLog(
    `Versenkt: ${ship.name}, ${ship.type}, ${entry.brt.toLocaleString('de-DE')} ${escort ? 't' : 'BRT'} in ${entry.grid}.`,
    'contact',
  )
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
          const p = movePosition(s.lat, s.lon, s.course, s.speed * (dt / 3600))
          s.lat = p.lat
          s.lon = p.lon
        }
      }
    }
    if (!e.ships.length && (e.kind === 'independent' || !e.escorts.length)) emptied.push(e.id)
  }
  if (emptied.length) {
    store.entities = store.entities.filter((x) => !emptied.includes(x.id))
    store.contacts = store.contacts.filter((c) => !emptied.includes(c.entityId))
  }
}
