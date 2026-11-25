// Ausguck, Sehrohr und Horchgerät (4.3 Sichtweiten- & Ortungsmodell).
import { sunElevationDeg } from '../utils/astro.js'
import { bearingDeg, distanceNm, normalize360 } from '../utils/geo.js'
import { dayPhase, OBSERVER_FACTOR, PROFILE_FACTOR, visibilityState, visualRangeNm } from '../utils/ballistics.js'
import { DEPTH, HYDROPHONE } from './uboatSpecs.js'

const HOUR = 3600 * 1000
const CONTACT_LOST_AFTER = 0.5 * HOUR // ohne erneute Ortung gilt Kontakt als verloren
const CONTACT_FORGET_AFTER = 12 * HOUR
const NEW_CONTACT_GAP = 1 * HOUR // so lange darf ein Kontakt weg sein, ohne erneut Alarm auszulösen

/** Rauchfahnen und Masten eines Geleitzugs sind weiter zu sehen als ein einzelnes Schiff. */
const TARGET_SIZE = { convoy: 1.3, independent: 1.0 }

const PHASE_TEXT = { day: 'Tag', dusk: 'Dämmerung', night: 'Nacht' }

function cardinal(deg) {
  return String(Math.round(normalize360(deg))).padStart(3, '0')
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
  env.ownVisualRangeNm = visualRangeNm(sun, store.weather.fogDensity, OBSERVER_FACTOR[vis])
  env.exposureRangeNm = visualRangeNm(sun, store.weather.fogDensity, PROFILE_FACTOR[vis])
  env.hydrophoneActive = u.depthMeters > DEPTH.surfaceMax && Math.abs(u.speedKnots) <= HYDROPHONE.maxOwnSpeed

  let newContact = false

  for (const e of store.entities) {
    if (e.kind !== 'convoy' && e.kind !== 'independent') continue
    const dist = distanceNm(u.lat, u.lon, e.lat, e.lon)
    const bearing = bearingDeg(u.lat, u.lon, e.lat, e.lon)
    const seen = dist <= env.ownVisualRangeNm * (TARGET_SIZE[e.kind] ?? 1)
    const heard = env.hydrophoneActive && dist <= HYDROPHONE.rangeNm

    if (!seen && !heard) continue

    let c = store.contacts.find((x) => x.entityId === e.id)
    const isNew = !c || now - c.lastMs > NEW_CONTACT_GAP
    if (!c) {
      c = { entityId: e.id, kind: e.kind, label: e.kind === 'convoy' ? e.name : 'Einzelfahrer', firstMs: now }
      store.contacts.push(c)
    }
    c.lastMs = now
    c.lost = false
    if (seen) {
      // Sichtkontakt: Position, Kurs und Fahrt lassen sich gut schätzen.
      c.source = 'visual'
      c.lat = e.lat
      c.lon = e.lon
      c.course = e.course
      c.speed = e.speed
      c.bearing = bearing
      c.distanceNm = dist
      c.ships = e.ships.length
      c.escorts = e.escorts.length
    } else {
      // Horchpeilung: nur Richtung (± 3°), keine Entfernung.
      if (c.source !== 'visual' || now - (c.visualMs ?? 0) > CONTACT_LOST_AFTER) c.source = 'hydrophone'
      c.bearing = normalize360(bearing + (Math.random() * 2 - 1) * HYDROPHONE.bearingError)
      c.distanceNm = null
    }
    if (seen) c.visualMs = now

    if (isNew) {
      newContact = true
      if (seen) {
        const what = e.kind === 'convoy' ? `Rauchfahnen! Mehrere Schiffe` : 'Mastspitzen eines Einzelfahrers'
        store.addLog(`${what} in Peilung ${cardinal(bearing)}°, ca. ${dist.toFixed(1)} sm.`, 'contact')
      } else {
        store.addLog(`Horchraum: Schraubengeräusche in Peilung ${cardinal(c.bearing)}°.`, 'contact')
      }
    }
  }

  // Kontakte altern lassen
  for (const c of store.contacts) {
    if (!c.lost && now - c.lastMs > CONTACT_LOST_AFTER) {
      c.lost = true
      store.addLog(`Fühlung an ${c.label} verloren.`, 'warn')
    }
  }
  store.contacts = store.contacts.filter((c) => now - c.lastMs < CONTACT_FORGET_AFTER)

  return { newContact }
}
