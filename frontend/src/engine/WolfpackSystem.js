// Wolfspacktaktik (Rudeltaktik): verbündete U-Boote herbeirufen, Fühlunghaltung und koordinierte Angriffe.
import { angleDiff, bearingDeg, distanceNm, movePosition, normalize360 } from '../utils/geo.js'
import { isLand, nearestSeaPoint } from '../data/coastline.js'
import { gridLabel } from '../utils/marineGrid.js'
import { shipPose } from './shipPositions.js'
import { applyTorpedoHit } from './DamageSystem.js'
import { bduAcknowledge } from './Radio.js'

const HOUR = 3600 * 1000
const MIN = 60 * 1000
const ALLIED_NAMES = ['U-96', 'U-552', 'U-47', 'U-124', 'U-564', 'U-751', 'U-556', 'U-201']

function pickAlliedName(store) {
  const used = new Set([
    store.campaign.boatName,
    ...store.entities.filter((e) => e.kind === 'wolfpack').map((e) => e.name),
  ])
  return ALLIED_NAMES.find((n) => !used.has(n)) ?? `U-${310 + Math.floor(Math.random() * 400)}`
}

/**
 * Findet einen geeigneten Geleitzug für eine Rudeloperation (bevorzugt aktueller Kontakt).
 */
export function findWolfpackTarget(store, preferredConvoyId = null) {
  const u = store.uboat
  if (preferredConvoyId) {
    const direct = store.entities.find((e) => e.id === preferredConvoyId && e.kind === 'convoy' && e.ships.length > 0)
    if (direct && distanceNm(u.lat, u.lon, direct.lat, direct.lon) <= 150) return direct
    return null
  }
  // Erst aktive Konvoi-Kontakte prüfen, dann bekannten Konvoi innerhalb 140 sm
  const contactedIds = new Set(store.contacts.filter((c) => !c.lost).map((c) => c.entityId))
  const convoys = store.entities
    .filter((e) => e.kind === 'convoy' && e.ships.length > 0)
    .sort((a, b) => {
      const aHit = contactedIds.has(a.id) ? 0 : 1
      const bHit = contactedIds.has(b.id) ? 0 : 1
      if (aHit !== bHit) return aHit - bHit
      return distanceNm(u.lat, u.lon, a.lat, a.lon) - distanceNm(u.lat, u.lon, b.lat, b.lon)
    })
  const best = convoys[0]
  if (!best) return null
  if (distanceNm(u.lat, u.lon, best.lat, best.lon) > 150) return null
  return best
}

/**
 * Fühlungshalter-Meldung absetzen und ein U-Boot-Rudel (2–3 Boote) auf den Geleitzug ansetzen.
 * @returns {{ ok: boolean, message: string, count?: number, convoy?: string }}
 */
export function callWolfpack(store, preferredConvoyId = null) {
  const now = store.campaign.worldTimeMs
  const existing = store.entities.filter((e) => e.kind === 'wolfpack' && e.state !== 'DISENGAGE')
  if (existing.length >= 3) {
    return { ok: false, message: 'Rudel ist bereits vollständig im Operationsgebiet.' }
  }
  const convoy = findWolfpackTarget(store, preferredConvoyId)
  if (!convoy) {
    return { ok: false, message: 'Kein Geleitzug in Fühlungshalte-Reichweite (max. 150 sm).' }
  }

  const u = store.uboat
  // Funkpeilung (HF/DF) durch gegnerische Bewacher möglich
  store.director.lastTransmission = { lat: u.lat, lon: u.lon, timeMs: now }

  const toSpawn = Math.min(3 - existing.length, 2)
  const spawned = []
  for (let i = 0; i < toSpawn; i++) {
    const flankAngle = normalize360((convoy.baseCourse ?? convoy.course) + (i === 0 ? -55 : 55) + (Math.random() - 0.5) * 20)
    const startDist = 18 + Math.random() * 14
    const raw = movePosition(convoy.lat, convoy.lon, flankAngle, startDist)
    const pos = nearestSeaPoint(raw.lat, raw.lon)
    const name = pickAlliedName(store)
    const boat = {
      id: store.nextId('w'),
      kind: 'wolfpack',
      name,
      targetConvoyId: convoy.id,
      targetConvoyName: convoy.name,
      lat: pos.lat,
      lon: pos.lon,
      course: bearingDeg(pos.lat, pos.lon, convoy.lat, convoy.lon),
      speed: 14,
      state: 'APPROACH', // APPROACH | SHADOW | ATTACK | DISENGAGE
      torpedoes: 4,
      nextActionMs: now + (20 + Math.random() * 25) * MIN,
      nextReportMs: now + 35 * MIN,
      spawnedMs: now,
    }
    store.entities.push(boat)
    spawned.push(name)
  }

  const grid = gridLabel(convoy.lat, convoy.lon)
  store.receiveRadio(
    bduAcknowledge({
      timeMs: now,
      boatName: store.campaign.boatName,
      text: `Fühlungshalter-Meldung zu ${convoy.name} (${grid}) bestätigt. Rudelboote ${spawned.join(' und ')} laufen heran. Fühlung halten und angreifen!`,
    }),
  )
  store.addLog(`Rudeltaktik: ${spawned.join(' & ')} auf Geleitzug ${convoy.name} angesetzt.`, 'radio')
  return { ok: true, message: `Rudel (${spawned.join(', ')}) auf ${convoy.name} angesetzt.`, count: spawned.length, convoy: convoy.name }
}

/** Fortschreibung verbündeter Rudel-U-Boote. */
export function updateWolfpack(store, dt) {
  const now = store.campaign.worldTimeMs
  const boats = store.entities.filter((e) => e.kind === 'wolfpack')
  if (!boats.length) return

  const remove = new Set()
  for (const b of boats) {
    const convoy = store.entities.find((e) => e.id === b.targetConvoyId && e.kind === 'convoy' && e.ships.length > 0)
    if (!convoy || now - b.spawnedMs > 36 * HOUR) {
      b.state = 'DISENGAGE'
    }

    if (b.state === 'DISENGAGE') {
      b.speed = 11
      const p = movePosition(b.lat, b.lon, b.course, b.speed * (dt / 3600))
      if (!isLand(p.lat, p.lon)) {
        b.lat = p.lat
        b.lon = p.lon
      }
      if (distanceNm(b.lat, b.lon, store.uboat.lat, store.uboat.lon) > 120 || now - b.spawnedMs > 42 * HOUR) {
        remove.add(b.id)
      }
      continue
    }

    const dist = distanceNm(b.lat, b.lon, convoy.lat, convoy.lon)
    const brg = bearingDeg(b.lat, b.lon, convoy.lat, convoy.lon)

    if (dist > 8) {
      b.state = 'APPROACH'
      b.speed = 15
      // Vorhaltepunkt leicht vor dem Geleitzug ansteuern
      const lead = movePosition(convoy.lat, convoy.lon, convoy.baseCourse ?? convoy.course, Math.min(8, dist * 0.4))
      const want = bearingDeg(b.lat, b.lon, lead.lat, lead.lon)
      const diff = angleDiff(b.course, want)
      b.course = normalize360(b.course + Math.max(-2 * dt, Math.min(2 * dt, diff)))
    } else if (b.torpedoes > 0) {
      b.state = dist < 3.5 ? 'ATTACK' : 'SHADOW'
      b.speed = b.state === 'ATTACK' ? 8.5 : Math.min(13, convoy.speed + 2)
      const want = dist < 2.2 ? normalize360(brg + 90) : brg
      const diff = angleDiff(b.course, want)
      b.course = normalize360(b.course + Math.max(-2.5 * dt, Math.min(2.5 * dt, diff)))

      // Fühlungshalter-Aktualisierung auf Karte (hält den Kontakt frisch)
      if (now >= b.nextReportMs) {
        b.nextReportMs = now + 45 * MIN
        let c = store.contacts.find((x) => x.entityId === convoy.id)
        if (!c) {
          c = { entityId: convoy.id, kind: 'convoy', label: convoy.name, firstMs: now }
          store.contacts.push(c)
        }
        c.lastMs = now
        c.lost = false
        c.source = 'visual'
        c.lat = convoy.lat
        c.lon = convoy.lon
        c.course = convoy.course
        c.speed = convoy.speed
        c.bearing = bearingDeg(store.uboat.lat, store.uboat.lon, convoy.lat, convoy.lon)
        c.distanceNm = distanceNm(store.uboat.lat, store.uboat.lon, convoy.lat, convoy.lon)
        c.ships = convoy.ships.filter((s) => !s.state || s.state === 'formation').length
        c.escorts = convoy.escorts.length
        store.addLog(`Rudel ${b.name}: Halte Fühlung an ${convoy.name} in ${gridLabel(convoy.lat, convoy.lon)}.`, 'radio')
      }

      // Koordinierter Torpedoangriff des Rudelboots + Ablenkung eines Bewachers
      if (b.state === 'ATTACK' && now >= b.nextActionMs) {
        b.nextActionMs = now + (28 + Math.random() * 24) * MIN
        b.torpedoes--
        // Lenkt einen patrouillierenden Bewacher zum Rudelboot ab (entlastet den Spieler!)
        const freeEscort = convoy.escorts.find((esc) => esc.aiState === 'PATROL' && esc.state !== 'sinking')
        if (freeEscort) {
          if (freeEscort.state === 'formation' || !freeEscort.state) {
            const escPose = shipPose(convoy, freeEscort, now)
            freeEscort.state = 'maneuver'
            freeEscort.lat = escPose.lat
            freeEscort.lon = escPose.lon
            freeEscort.course = escPose.course
            freeEscort.speed = escPose.speed
          }
          freeEscort.aiState = 'INVESTIGATE'
          freeEscort.ai ??= {}
          freeEscort.ai.phase = 'transit'
          freeEscort.ai.lastKnown = { lat: b.lat, lon: b.lon, timeMs: now }
          freeEscort.ai.huntUntilMs = now + 25 * MIN
        }
        const targetShip = convoy.ships.find((s) => !s.state || s.state === 'formation')
        if (targetShip && Math.random() < 0.55) {
          const pose = shipPose(convoy, targetShip, now)
          targetShip.alliedHitBy = b.name
          const res = applyTorpedoHit(store, convoy, targetShip, pose, null)
          store.addLog(`Rudel ${b.name} meldet Torpedotreffer auf ${targetShip.name} (${res === 'sinking' ? 'sinkt' : 'beschädigt'})!`, 'contact')
        } else {
          store.addLog(`Rudel ${b.name} hat Fächer auf ${convoy.name} geschossen (Fehlschuss / abgedrängt).`, 'radio')
        }
        if (b.torpedoes <= 0) {
          b.state = 'DISENGAGE'
          b.course = normalize360(brg + 160)
          store.addLog(`Rudel ${b.name} hat Torpedos verschossen und löst sich vom Geleitzug.`, 'radio')
        }
      }
    } else {
      b.state = 'DISENGAGE'
    }

    const p = movePosition(b.lat, b.lon, b.course, b.speed * (dt / 3600))
    if (!isLand(p.lat, p.lon)) {
      b.lat = p.lat
      b.lon = p.lon
    } else {
      b.course = normalize360(b.course + 45)
    }
  }

  if (remove.size) {
    store.entities = store.entities.filter((e) => !remove.has(e.id))
  }
}
