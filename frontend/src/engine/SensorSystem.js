// Ausguck, Sehrohr und Horchgerät (4.3 Sichtweiten- & Ortungsmodell).
import { sunElevationDeg } from '../utils/astro.js'
import { bearingDeg, distanceNm, normalize360 } from '../utils/geo.js'
import { dayPhase, OBSERVER_FACTOR, PROFILE_FACTOR, visibilityState, visualRangeNm } from '../utils/ballistics.js'
import { DEPTH, HYDROPHONE } from './uboatSpecs.js'
import { deptEfficiency, subsystemFactor } from './CrewSystem.js'

const HOUR = 3600 * 1000
const CONTACT_LOST_AFTER = 0.5 * HOUR // ohne erneute Ortung gilt Kontakt als verloren
const CONTACT_FORGET_AFTER = 12 * HOUR
const NEW_CONTACT_GAP = 1 * HOUR // so lange darf ein Kontakt weg sein, ohne erneut Alarm auszulösen

/** Rauchfahnen und Masten eines Geleitzugs sind weiter zu sehen als ein einzelnes Schiff. */
const TARGET_SIZE = { convoy: 1.3, independent: 1.0, straggler: 1.0 }

const PHASE_TEXT = { day: 'Tag', dusk: 'Dämmerung', night: 'Nacht' }

function cardinal(deg) {
  return String(Math.round(normalize360(deg))).padStart(3, '0')
}

/**
 * Erfasst alle aktuellen Ortungsziele (Konvois, Einzelfahrer und zurückgefallene Konvoi-Nachzügler).
 */
function buildSensorTargets(store) {
  const targets = []
  for (const e of store.entities) {
    if (e.kind !== 'convoy' && e.kind !== 'independent') continue
    if (!e.ships.length && !e.escorts.length) continue
    if (e.kind === 'independent') {
      const s = e.ships[0]
      if (!s) continue
      const detached = s.state && s.state !== 'formation' && s.lat != null
      const lat = detached ? s.lat : e.lat
      const lon = detached ? s.lon : e.lon
      const course = detached ? s.course : e.course
      const speed = detached ? s.speed : e.speed
      targets.push({
        entityId: e.id,
        kind: 'independent',
        label: 'Einzelfahrer',
        lat,
        lon,
        course,
        speed,
        ships: 1,
        escorts: 0,
        state: s.state ?? 'formation',
        noisy: speed >= 0.2 || s.state === 'sinking',
      })
      continue
    }
    // Geleitzug-Verband
    const formationShips = e.ships.filter((s) => !s.state || s.state === 'formation')
    if (formationShips.length || e.escorts.length) {
      targets.push({
        entityId: e.id,
        kind: 'convoy',
        label: e.name,
        lat: e.lat,
        lon: e.lon,
        course: e.course,
        speed: e.speed,
        ships: formationShips.length,
        escorts: e.escorts.length,
        state: 'formation',
        noisy: e.speed >= 0.2 || e.escorts.length > 0 || e.ships.some((s) => s.state === 'sinking'),
      })
    }
    // Zurückgefallene / schwer beschädigte Einzelschiffe eines Geleitzugs separat orten
    for (const s of e.ships) {
      if (!s.state || s.state === 'formation' || s.lat == null) continue
      targets.push({
        entityId: s.id,
        kind: 'straggler',
        label: s.name,
        lat: s.lat,
        lon: s.lon,
        course: s.course,
        speed: s.speed,
        ships: 1,
        escorts: 0,
        state: s.state,
        noisy: s.speed >= 0.2 || s.state === 'sinking',
      })
    }
  }
  return targets
}

/**
 * @param {ReturnType<import('../stores/gameStore.js').useGameStore>} store
 * @returns {{ newContact: boolean }}
 */
export function updateSensors(store) {
  const u = store.uboat
  const env = store.environment
  const now = store.campaign.worldTimeMs

  const sun = sunElevationDeg(now, u.lat, u.lon)
  const phase = dayPhase(sun)
  if (env.dayPhase && env.dayPhase !== phase) {
    store.addLog(`${PHASE_TEXT[phase]} bricht an.`)
  }
  env.sunElevation = sun
  env.dayPhase = phase

  const vis = visibilityState(u.depthMeters, u.periscopeRaised)
  const lookoutMod = 0.86 + Math.min(0.28, Math.max(0, (deptEfficiency(u.crew?.bruecke) - 0.5) * 0.36))
  const periscopeMod = vis === 'periscope' ? subsystemFactor(store, 'periscope') : 1
  const hydroMod = subsystemFactor(store, 'hydrophone')
  const hydroCrewMod = 0.85 + Math.min(0.3, Math.max(0, (deptEfficiency(u.crew?.zentrale) - 0.5) * 0.38))
  env.ownVisualRangeNm = visualRangeNm(sun, store.weather.fogDensity, OBSERVER_FACTOR[vis]) * lookoutMod * periscopeMod
  env.exposureRangeNm = visualRangeNm(sun, store.weather.fogDensity, PROFILE_FACTOR[vis])
  env.hydrophoneActive = u.depthMeters > DEPTH.surfaceMax && Math.abs(u.speedKnots) <= HYDROPHONE.maxOwnSpeed && hydroMod > 0
  const effectiveHydroRangeNm = HYDROPHONE.rangeNm * hydroMod * hydroCrewMod

  const targets = buildSensorTargets(store)
  const validIds = new Set(targets.map((t) => t.entityId))
  let newContact = false

  for (const t of targets) {
    const dist = distanceNm(u.lat, u.lon, t.lat, t.lon)
    const bearing = bearingDeg(u.lat, u.lon, t.lat, t.lon)
    const seen = dist <= env.ownVisualRangeNm * (TARGET_SIZE[t.kind] ?? 1)
    const heard = env.hydrophoneActive && t.noisy && dist <= effectiveHydroRangeNm

    if (!seen && !heard) continue

    let c = store.contacts.find((x) => x.entityId === t.entityId)
    const isNew = !c || now - c.lastMs > NEW_CONTACT_GAP
    const newlyVisual = seen && (!c || c.visualMs == null || now - c.visualMs > NEW_CONTACT_GAP)
    if (!c) {
      c = { entityId: t.entityId, kind: t.kind, label: t.label, firstMs: now }
      store.contacts.push(c)
    }
    c.lastMs = now
    c.lost = false
    if (seen) {
      // Sichtkontakt: Position, Kurs und Fahrt lassen sich gut schätzen.
      c.source = 'visual'
      c.lat = t.lat
      c.lon = t.lon
      c.course = t.course
      c.speed = t.speed
      c.bearing = bearing
      c.distanceNm = dist
      c.ships = t.ships
      c.escorts = t.escorts
      c.state = t.state
    } else {
      // Horchpeilung: nur Richtung (± 3°), keine Entfernung.
      if (c.source !== 'visual' || now - (c.visualMs ?? 0) > CONTACT_LOST_AFTER) c.source = 'hydrophone'
      c.bearing = normalize360(bearing + (Math.random() * 2 - 1) * HYDROPHONE.bearingError)
      c.distanceNm = null
    }
    if (seen) c.visualMs = now

    if (isNew || newlyVisual) {
      newContact = true
      if (seen) {
        const what =
          t.kind === 'convoy'
            ? 'Rauchfahnen! Mehrere Schiffe'
            : t.kind === 'straggler'
              ? `Nachzügler (${t.label})`
              : 'Mastspitzen eines Einzelfahrers'
        store.addLog(`${what} in Peilung ${cardinal(bearing)}°, ca. ${dist.toFixed(1)} sm.`, 'contact')
        store.$audio?.voice?.('contact_visual', { priority: 1 })
      } else {
        store.addLog(`Horchraum: Schraubengeräusche in Peilung ${cardinal(c.bearing)}°.`, 'contact')
        store.$audio?.voice?.('contact_hydrophone', { priority: 1 })
      }
    }
  }

  // Kontakte altern lassen und versenkte Ziele entfernen
  for (const c of store.contacts) {
    if (!c.lost && now - c.lastMs > CONTACT_LOST_AFTER) {
      c.lost = true
      store.addLog(`Fühlung an ${c.label} verloren.`, 'warn')
    }
  }
  store.contacts = store.contacts.filter((c) => validIds.has(c.entityId) && now - c.lastMs < CONTACT_FORGET_AFTER)

  return { newContact }
}
