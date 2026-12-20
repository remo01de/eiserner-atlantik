// Geleitschutz-KI (PRD 4.5): PATROL → INVESTIGATE → ATTACK → RETURN.
//
// Wahrnehmung: Ausguck (aufgetaucht / Sehrohr), Horchgerät (laute U-Boot-Fahrt),
// aktives ASDIC (Kegel ±20°, 3,5 sm), Funkpeilung eigener Funksprüche (HF/DF),
// Blasenbahn eines G7a und Torpedotreffer im eigenen Geleitzug.
import { angleDiff, bearingDeg, distanceNm, DEG, METERS_PER_NM, movePosition, normalize180, normalize360 } from '../utils/geo.js'
import { sunElevationDeg } from '../utils/astro.js'
import { PROFILE_FACTOR, visibilityState, visualRangeNm } from '../utils/ballistics.js'
import { shipPose } from './shipPositions.js'
import { emit } from './events.js'
import { DEPTH, getRealism } from './uboatSpecs.js'
import { applyCombatSubsystemDamage } from './CrewSystem.js'
import { isLand, nearestSeaPoint } from '../data/coastline.js'

export const ASDIC = { rangeNm: 3.5, halfConeDeg: 20, pingIntervalS: 4, deadZoneM: 180 }
export const DEPTH_CHARGE = { sinkRate: 3, lethalM: 7, damageRadiusM: 60, interval: 4, perEscort: 40 }
const MIN = 60 * 1000
const NEVER = Number.MIN_SAFE_INTEGER
const LOOK_INTERVAL_MS = 5000
const HUNT_DURATION_MS = 50 * MIN
const BREAK_OFF_COOLDOWN_MS = 5 * MIN
const MAX_CHASE_NM = 22 // weiter entfernen sich Bewacher nicht vom Geleitzug
/** U-Boote haben ein niedriges Profil: Ausguck erkennt sie auf 60 % der Schiffssichtweite. */
const UBOAT_SILHOUETTE = 0.6

const rand = (a, b) => a + Math.random() * (b - a)
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) * 1.15

function offsetPoint(lat, lon, errNm) {
  return movePosition(lat, lon, rand(0, 360), Math.abs(gauss()) * errNm)
}

function ensureAi(esc) {
  esc.aiState ??= 'PATROL'
  esc.charges ??= DEPTH_CHARGE.perEscort
  esc.ai ??= {
    lastKnown: null, // { lat, lon, timeMs }
    fix: null, // ASDIC-Ortung { lat, lon, timeMs, depth, vLat, vLon }
    phase: null,
    // Achtung: Spielzeit 1941 ist negativ (vor 1970). „Nie“ = MIN_SAFE_INTEGER, nicht 0.
    huntUntilMs: NEVER,
    breakOffUntilMs: NEVER,
    nextPingMs: NEVER,
    nextLookMs: NEVER,
    nextShotMs: NEVER,
    sonarRel: 0,
    sweepDir: 1,
    pattern: null,
  }
  return esc.ai
}

function maxSpeed(esc) {
  return esc.maxSpeed ?? 16
}

// ---------------------------------------------------------------------------
// Zustandswechsel
// ---------------------------------------------------------------------------

function detach(esc, pose) {
  if (esc.state === 'formation' || !esc.state) {
    esc.state = 'maneuver'
    esc.lat = pose.lat
    esc.lon = pose.lon
    esc.course = pose.course
    esc.speed = pose.speed
  }
}

function investigate(store, esc, pose, point, reason) {
  const ai = ensureAi(esc)
  const now = store.campaign.worldTimeMs
  if (esc.aiState === 'ATTACK') return
  detach(esc, pose)
  if (esc.aiState !== 'INVESTIGATE') {
    esc.aiState = 'INVESTIGATE'
    ai.phase = 'transit'
    ai.huntUntilMs = now + HUNT_DURATION_MS
    if (reason) esc.lastReason = reason
  }
  ai.lastKnown = { lat: point.lat, lon: point.lon, timeMs: now }
}

function startAttack(store, esc, fix) {
  const ai = ensureAi(esc)
  const firstContact = esc.aiState !== 'ATTACK'
  esc.aiState = 'ATTACK'
  ai.phase = 'run'
  ai.fix = fix
  ai.pattern = null
  ai.huntUntilMs = store.campaign.worldTimeMs + HUNT_DURATION_MS
  if (firstContact && store.uboat.depthMeters > DEPTH.surfaceMax) {
    store.addLog(`ASDIC-Ortung! ${esc.name} hat uns gefasst und läuft an.`, 'alarm')
    store.$audio?.voice?.('asdic_ping', { priority: 2 })
    store.ui.alarm = 'alarm'
    if (store.campaign.timeScale > 1) store.campaign.timeScale = 1
  }
}

function returnToConvoy(esc, now = NEVER) {
  esc.aiState = 'RETURN'
  esc.ai.phase = null
  esc.ai.fix = null
  esc.ai.pattern = null
  if (now > NEVER) esc.ai.breakOffUntilMs = now + BREAK_OFF_COOLDOWN_MS
}

function canEngageBoat(store, convoy, esc, pose) {
  const submerged = store.uboat.depthMeters > DEPTH.surfaceMax
  if (submerged && esc.charges <= 0) return false
  if (distanceNm(pose.lat, pose.lon, convoy.lat, convoy.lon) > MAX_CHASE_NM - 1) return false
  if (esc.aiState === 'RETURN' && store.campaign.worldTimeMs < (esc.ai.breakOffUntilMs ?? NEVER)) return false
  return true
}

// ---------------------------------------------------------------------------
// Bewegung
// ---------------------------------------------------------------------------

function steer(esc, target, speed, dt) {
  const desired = bearingDeg(esc.lat, esc.lon, target.lat, target.lon)
  const maxTurn = 3 * dt
  esc.course = normalize360(esc.course + Math.max(-maxTurn, Math.min(maxTurn, angleDiff(esc.course, desired))))
  const dv = speed - esc.speed
  esc.speed += Math.max(-0.4 * dt, Math.min(0.25 * dt, dv))
}

function move(esc, dt) {
  if (isLand(esc.lat, esc.lon)) {
    const sea = nearestSeaPoint(esc.lat, esc.lon)
    esc.lat = sea.lat
    esc.lon = sea.lon
  }
  const dist = esc.speed * (dt / 3600)
  if (dist <= 0) return
  const p = movePosition(esc.lat, esc.lon, esc.course, dist)
  if (!isLand(p.lat, p.lon)) {
    esc.lat = p.lat
    esc.lon = p.lon
    return
  }
  // An der Küste ablenken statt festzuhängen oder über Land zu fahren
  for (const off of [30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180]) {
    const crs = normalize360(esc.course + off)
    const alt = movePosition(esc.lat, esc.lon, crs, dist)
    if (!isLand(alt.lat, alt.lon)) {
      esc.course = crs
      esc.lat = alt.lat
      esc.lon = alt.lon
      return
    }
  }
}

// ---------------------------------------------------------------------------
// Wahrnehmung
// ---------------------------------------------------------------------------

/** Wahrscheinlichkeit, das Boot je Ausguck-Prüfung zu sichten. */
function sightChance(store, distNm) {
  const u = store.uboat
  const vis = visibilityState(u.depthMeters, u.periscopeRaised)
  if (vis === 'hidden') return 0
  const sun = store.environment.sunElevation ?? sunElevationDeg(store.campaign.worldTimeMs, u.lat, u.lon)
  let range = visualRangeNm(sun, store.weather.fogDensity, PROFILE_FACTOR[vis]) * UBOAT_SILHOUETTE
  if (vis === 'periscope') {
    // Sehrohr-Schaumstreifen bei Fahrt, Seegang verdeckt
    range *= (1 + Math.abs(u.speedKnots) / 4) * (0.5 + store.optics.periscopeExtension)
    if (store.weather.waveHeightMeters > 1.5) range *= 0.55
  }
  range *= getRealism(store.campaign.realism).detectionScale
  if (distNm >= range) return 0
  return Math.min(1, 1.3 * (1 - distNm / range)) * (vis === 'periscope' ? 0.2 : 0.35)
}

/** ASDIC-Ortung bei einem Ping. */
function asdicDetects(store, esc, distNm, bearingToBoat) {
  const u = store.uboat
  if (u.depthMeters <= DEPTH.surfaceMax) return false
  if (distNm > ASDIC.rangeNm * getRealism(store.campaign.realism).detectionScale) return false
  const deadZone = Math.max(ASDIC.deadZoneM, u.depthMeters * 1.2)
  if (distNm * METERS_PER_NM < deadZone) return false
  const sonarBearing = normalize360(esc.course + esc.ai.sonarRel)
  if (Math.abs(angleDiff(sonarBearing, bearingToBoat)) > ASDIC.halfConeDeg) return false
  // Lage des Bootes: von vorn/achtern kleinere Echofläche
  const aspect = Math.abs(Math.sin((bearingToBoat - u.heading) * DEG))
  let p = 0.65 * (1 - (distNm / ASDIC.rangeNm) ** 2) * (0.55 + 0.45 * aspect)
  if (store.weather.waveHeightMeters > 3) p *= 0.6
  if (u.depthMeters > 120) p *= 0.75
  return Math.random() < p
}

function perceive(store, convoy, esc, pose, dist) {
  const ai = esc.ai
  const now = store.campaign.worldTimeMs
  const u = store.uboat
  if (now < ai.nextLookMs) return
  ai.nextLookMs = now + LOOK_INTERVAL_MS

  // Ausguck
  if (Math.random() < sightChance(store, dist)) {
    ai.seenMs = now
    if ((esc.aiState === 'PATROL' || esc.aiState === 'RETURN') && canEngageBoat(store, convoy, esc, pose)) {
      investigate(store, esc, pose, offsetPoint(u.lat, u.lon, 0.15), 'Sichtung')
      store.addLog(`Wir sind gesichtet! ${esc.type} dreht auf uns zu.`, 'alarm')
      store.$audio?.voice?.('spotted', { priority: 2 })
      if (store.campaign.timeScale > 1) store.campaign.timeScale = 1
      convoy.alerted = true
    } else if (esc.aiState === 'INVESTIGATE') {
      ai.lastKnown = { lat: u.lat, lon: u.lon, timeMs: now }
    }
  }
  // Horchgerät: schnelle Unterwasserfahrt ist laut
  if (
    u.depthMeters > DEPTH.surfaceMax &&
    Math.abs(u.speedKnots) > 4 &&
    dist < 1.5 &&
    esc.aiState !== 'ATTACK' &&
    canEngageBoat(store, convoy, esc, pose)
  ) {
    if (Math.random() < 0.2 * (Math.abs(u.speedKnots) - 3)) investigate(store, esc, pose, offsetPoint(u.lat, u.lon, 0.3), 'Horchgerät')
  }
  // Blasenbahn eines Dampftorpedos
  if (esc.aiState === 'PATROL') {
    const daylight = (store.environment.sunElevation ?? 0) > -6
    for (const t of store.entities) {
      if (t.kind !== 'torpedo' || !t.wake || !daylight) continue
      if (distanceNm(pose.lat, pose.lon, t.lat, t.lon) < 1.2 && Math.random() < 0.3) {
        investigate(store, esc, pose, offsetPoint(t.startLat, t.startLon, 0.4), 'Torpedolaufbahn')
        store.addLog(`${esc.type} hat die Laufbahn gesehen und dreht ab.`, 'warn')
        break
      }
    }
  }
}

/** Ereignisse, die den ganzen Geleitzug betreffen: Treffer und Funkpeilung. */
function convoyTriggers(store, convoy) {
  const now = store.campaign.worldTimeMs
  const escorts = convoy.escorts.filter((s) => s.state !== 'damaged' && s.state !== 'sinking')
  if (!escorts.length) return

  const attack = convoy.lastAttack
  if (attack && attack.timeMs > (convoy.handledAttackMs ?? NEVER)) {
    convoy.handledAttackMs = attack.timeMs
    const err = attack.wake ? 0.4 : 1.5 // E-Torpedo hinterlässt keine Blasenbahn
    const near = escorts
      .map((s) => ({ s, pose: shipPose(convoy, s, now) }))
      .filter(
        (x) =>
          x.s.aiState === 'PATROL' &&
          (x.s.charges > 0 || store.uboat.depthMeters <= DEPTH.surfaceMax) &&
          distanceNm(x.pose.lat, x.pose.lon, attack.lat, attack.lon) < 9,
      )
      .sort((a, b) => distanceNm(a.pose.lat, a.pose.lon, attack.lat, attack.lon) - distanceNm(b.pose.lat, b.pose.lon, attack.lat, attack.lon))
      .slice(0, 3)
    near.forEach(({ s, pose }) => investigate(store, s, pose, offsetPoint(attack.lat, attack.lon, err), 'Torpedotreffer'))
    if (near.length) store.addLog(`Geleitboote laufen mit hoher Fahrt aus dem Geleitzug.`, 'warn')
  }

  const tx = store.director.lastTransmission
  if (tx && tx.timeMs > (convoy.handledTransmissionMs ?? NEVER)) {
    convoy.handledTransmissionMs = tx.timeMs
    if (distanceNm(convoy.lat, convoy.lon, tx.lat, tx.lon) < 60) {
      const chosen = escorts
        .filter((s) => s.aiState === 'PATROL')
        .map((s) => ({ s, pose: shipPose(convoy, s, now) }))
        .sort((a, b) => distanceNm(a.pose.lat, a.pose.lon, tx.lat, tx.lon) - distanceNm(b.pose.lat, b.pose.lon, tx.lat, tx.lon))
        .slice(0, 2)
      chosen.forEach(({ s, pose }) => investigate(store, s, pose, offsetPoint(tx.lat, tx.lon, 2), 'Funkpeilung'))
    }
  }
}

// ---------------------------------------------------------------------------
// Verhalten
// ---------------------------------------------------------------------------

function ping(store, esc, dist, brg) {
  const ai = esc.ai
  const now = store.campaign.worldTimeMs
  if (now < ai.nextPingMs) return null
  ai.nextPingMs = now + ASDIC.pingIntervalS * 1000
  const u = store.uboat
  if (esc.aiState === 'ATTACK' && ai.fix) {
    ai.sonarRel = normalize180(bearingDeg(esc.lat, esc.lon, ai.fix.lat, ai.fix.lon) - esc.course)
  } else {
    // Suchschwenk ±50° um den Bug
    ai.sonarRel += ai.sweepDir * 10
    if (Math.abs(ai.sonarRel) > 50) ai.sweepDir *= -1
  }
  const hit = asdicDetects(store, esc, dist, brg)
  emit('asdicPing', { lat: esc.lat, lon: esc.lon, contact: hit, escortId: esc.id })
  if (!hit) return null
  // Ortung mit Fehler (Peilung ±2°, Entfernung ±5 %); Tiefe nur grob geschätzt
  const errBrg = brg + gauss() * 2
  const errDist = dist * (1 + gauss() * 0.05)
  const p = movePosition(esc.lat, esc.lon, errBrg, errDist)
  return { lat: p.lat, lon: p.lon, timeMs: now, depth: Math.max(15, Math.min(180, u.depthMeters + gauss() * 20)) }
}

function updateFix(ai, fix) {
  const prev = ai.fix
  if (prev && fix.timeMs - prev.timeMs > 15000) {
    const h = (fix.timeMs - prev.timeMs) / 3600000
    // Geglättete Geschwindigkeitsschätzung (Grad pro Stunde)
    const vLat = (fix.lat - prev.lat) / h
    const vLon = (fix.lon - prev.lon) / h
    fix.vLat = prev.vLat != null ? prev.vLat * 0.5 + vLat * 0.5 : vLat
    fix.vLon = prev.vLon != null ? prev.vLon * 0.5 + vLon * 0.5 : vLon
  } else if (prev) {
    fix.vLat = prev.vLat
    fix.vLon = prev.vLon
  }
  ai.fix = fix
}

function predicted(fix, nowMs, leadS = 0) {
  const h = (nowMs - fix.timeMs) / 3600000 + leadS / 3600
  return { lat: fix.lat + (fix.vLat ?? 0) * h, lon: fix.lon + (fix.vLon ?? 0) * h }
}

function dropCharge(store, esc) {
  const ai = esc.ai
  if (esc.charges <= 0) return
  esc.charges--
  ai.pattern.remaining--
  store.entities.push({
    id: store.nextId('w'),
    kind: 'depthCharge',
    lat: esc.lat,
    lon: esc.lon,
    depth: 0,
    setDepth: ai.pattern.setDepth,
    escortId: esc.id,
  })
  if (!ai.pattern.announced) {
    ai.pattern.announced = true
    if (store.uboat.depthMeters > DEPTH.surfaceMax) {
      store.addLog(`Wasserbomben! ${esc.name} läuft über uns weg.`, 'alarm')
      store.$audio?.voice?.('depth_charges', { priority: 2 })
    }
  }
}

function behave(store, convoy, esc, dt, dist, brg) {
  const ai = esc.ai
  const now = store.campaign.worldTimeMs
  const u = store.uboat

  if (esc.aiState === 'PATROL') return

  const convoyDist = distanceNm(esc.lat, esc.lon, convoy.lat, convoy.lon)
  const noSubWeapons = esc.charges <= 0 && u.depthMeters > DEPTH.surfaceMax
  if (esc.aiState !== 'RETURN' && (now > ai.huntUntilMs || convoyDist > MAX_CHASE_NM || noSubWeapons)) {
    returnToConvoy(esc, now)
  }

  if (esc.aiState === 'RETURN') {
    const station = shipPose(convoy, { ...esc, state: 'formation' }, now)
    steer(esc, station, maxSpeed(esc), dt)
    move(esc, dt)
    if (distanceNm(esc.lat, esc.lon, station.lat, station.lon) * METERS_PER_NM < 150) {
      esc.state = 'formation'
      esc.aiState = 'PATROL'
    }
    return
  }

  // INVESTIGATE und ATTACK pingen
  const fix = ping(store, esc, dist, brg)
  if (fix) {
    updateFix(ai, fix)
    if (esc.aiState !== 'ATTACK') startAttack(store, esc, ai.fix)
    else if (ai.phase === 'reattack' || ai.phase === 'opening') ai.phase = 'run'
  }

  if (esc.aiState === 'INVESTIGATE') {
    const lk = ai.lastKnown
    const d = distanceNm(esc.lat, esc.lon, lk.lat, lk.lon)
    if (ai.phase === 'transit') {
      steer(esc, lk, Math.min(24, maxSpeed(esc)), dt)
      if (d < 0.4) {
        ai.phase = 'search'
        ai.searchStartMs = now
      }
    } else {
      // Spiralsuche um den letzten bekannten Ort, langsamer für bessere ASDIC-Bedingungen
      const t = (now - ai.searchStartMs) / 1000
      const radius = Math.min(1.6, 0.4 + t / 1500)
      const target = movePosition(lk.lat, lk.lon, (t * 0.6) % 360, radius)
      steer(esc, target, Math.min(12, maxSpeed(esc)), dt)
    }
    move(esc, dt)
    return
  }

  // ATTACK
  if (!ai.fix) {
    esc.aiState = 'INVESTIGATE'
    ai.phase = 'search'
    ai.searchStartMs = now
    return
  }
  const attackSpeed = Math.min(15, maxSpeed(esc))
  const vMps = esc.speed * (METERS_PER_NM / 3600)

  if (ai.phase === 'run') {
    const distToAim = distanceNm(esc.lat, esc.lon, ai.fix.lat, ai.fix.lon) * METERS_PER_NM
    const timeToGo = distToAim / Math.max(1, vMps)
    const aim = predicted(ai.fix, now, timeToGo)
    steer(esc, aim, attackSpeed, dt)
    const aimDist = distanceNm(esc.lat, esc.lon, aim.lat, aim.lon) * METERS_PER_NM
    const n = Math.min(esc.charges, 6 + Math.floor(Math.random() * 5))
    const startDist = ((n - 1) / 2) * DEPTH_CHARGE.interval * vMps
    if (aimDist < Math.max(60, startDist)) {
      ai.phase = 'drop'
      ai.pattern = { remaining: n, nextDropMs: now, setDepth: Math.round(ai.fix.depth / 5) * 5 }
    }
  } else if (ai.phase === 'drop') {
    if (now >= ai.pattern.nextDropMs && ai.pattern.remaining > 0) {
      dropCharge(store, esc)
      ai.pattern.nextDropMs = now + DEPTH_CHARGE.interval * 1000
    }
    if (ai.pattern.remaining <= 0 || esc.charges <= 0) {
      ai.phase = 'opening'
      ai.openFrom = { lat: esc.lat, lon: esc.lon }
      ai.attacks = (ai.attacks ?? 0) + 1
    }
  } else if (ai.phase === 'opening') {
    // Abstand gewinnen, dann zum Wiederangriff wenden
    const ahead = movePosition(esc.lat, esc.lon, esc.course, 1)
    steer(esc, ahead, attackSpeed, dt)
    if (distanceNm(esc.lat, esc.lon, ai.openFrom.lat, ai.openFrom.lon) * METERS_PER_NM > 1100) {
      ai.phase = 'reattack'
      ai.reattackSinceMs = now
    }
  } else if (ai.phase === 'reattack') {
    steer(esc, predicted(ai.fix, now), attackSpeed, dt)
    if (now - ai.reattackSinceMs > 12 * MIN) {
      // Fühlung verloren → Suche um die letzte Ortung
      esc.aiState = 'INVESTIGATE'
      ai.phase = 'search'
      ai.searchStartMs = now
      ai.lastKnown = { ...predicted(ai.fix, now), timeMs: now }
      ai.fix = null
      if (u.depthMeters > DEPTH.surfaceMax) store.addLog('Horchraum: Zerstörer sucht – Schrauben entfernen sich.', 'info')
    }
  }
  move(esc, dt)
}

/** Geschützfeuer auf ein aufgetauchtes Boot. */
function gunfire(store, esc, dist) {
  const u = store.uboat
  const ai = esc.ai
  const now = store.campaign.worldTimeMs
  if (u.depthMeters > DEPTH.surfaceMax || esc.aiState === 'PATROL' || esc.aiState === 'RETURN') return
  if (dist > 4 || !ai.seenMs || now - ai.seenMs > 2 * MIN) return
  if (now < ai.nextShotMs) return
  ai.nextShotMs = now + rand(12, 18) * 1000
  if (!ai.announcedFire) {
    ai.announcedFire = true
    store.addLog(`${esc.type} eröffnet das Feuer!`, 'alarm')
    store.ui.alarm = 'alarm'
    if (store.campaign.timeScale > 1) store.campaign.timeScale = 1
  }
  const pHit = 0.05 + 0.3 * Math.pow(Math.max(0, 1 - dist / 4), 1.3)
  if (Math.random() < pHit) {
    const dmgScale = getRealism(store.campaign.realism).damageScale
    const hullLoss = rand(3, 9) * dmgScale
    u.hullIntegrity = Math.max(0, u.hullIntegrity - hullLoss)
    if (store.campaign.patrolStats) store.campaign.patrolStats.hullDamageTaken += hullLoss
    u.floodingRate += rand(2, 6) * dmgScale
    store.addLog('Granattreffer! Schäden am Turm und Druckkörper.', 'alarm')
    store.$audio?.voice?.('flooding', { priority: 2 })
    applyCombatSubsystemDamage(store, 0.35, 'Granattreffer')
    emit('shellHit', { lat: u.lat, lon: u.lon })
    if (u.hullIntegrity <= 0 && !store.campaign.gameOver) {
      store.campaign.gameOver = { reason: `${store.campaign.boatName} wurde von Geschützfeuer versenkt.` }
      store.campaign.timeScale = 0
    }
  } else {
    const miss = movePosition(u.lat, u.lon, rand(0, 360), rand(30, 280) / METERS_PER_NM)
    emit('shellSplash', { lat: miss.lat, lon: miss.lon })
  }
}

// ---------------------------------------------------------------------------
// Wasserbomben
// ---------------------------------------------------------------------------

function detonate(store, dc) {
  const u = store.uboat
  const horiz = distanceNm(u.lat, u.lon, dc.lat, dc.lon) * METERS_PER_NM
  const d = Math.hypot(horiz, dc.depth - u.depthMeters)
  emit('depthCharge', { lat: dc.lat, lon: dc.lon, depth: dc.depth, distance: d })
  const now = store.campaign.worldTimeMs
  const dmgScale = getRealism(store.campaign.realism).damageScale
  let severity = 0
  let hullLoss = 0
  if (d < DEPTH_CHARGE.lethalM) {
    severity = 1
    hullLoss = rand(45, 70) * dmgScale
    u.hullIntegrity = Math.max(0, u.hullIntegrity - hullLoss)
    u.floodingRate += rand(30, 60) * dmgScale
  } else if (d < DEPTH_CHARGE.damageRadiusM) {
    const f = Math.pow(1 - (d - DEPTH_CHARGE.lethalM) / (DEPTH_CHARGE.damageRadiusM - DEPTH_CHARGE.lethalM), 2)
    severity = f
    hullLoss = 30 * f * rand(0.7, 1.3) * dmgScale
    u.hullIntegrity = Math.max(0, u.hullIntegrity - hullLoss)
    u.floodingRate += 25 * f * rand(0.5, 1.5) * dmgScale
    u.batteryPercent = Math.max(0, u.batteryPercent - 8 * f * Math.random() * dmgScale)
  }
  const stats = store.campaign.patrolStats
  if (stats) {
    if (hullLoss > 0) stats.hullDamageTaken += hullLoss
    if (d < 400 && u.hullIntegrity > 0) stats.depthChargesSurvived++
  }
  if (severity > 0.12) {
    applyCombatSubsystemDamage(store, severity, 'Wasserbombe')
  }
  if (d < 400) {
    store.ui.shake = { at: Date.now(), strength: Math.max(0.15, Math.min(1, 60 / Math.max(10, d))) }
  }
  const last = store.director.lastDcLogMs ?? NEVER
  if (severity > 0.35) {
    store.addLog(`Wasserbombe dicht am Boot! Wassereinbruch, Druckkörper ${Math.round(u.hullIntegrity)} %.`, 'alarm')
    store.$audio?.voice?.('flooding', { priority: 2 })
    store.director.lastDcLogMs = now
  } else if (severity > 0) {
    store.addLog('Wasserbombe nahe – Lampen platzen, Ventile undicht.', 'warn')
    store.$audio?.voice?.('depth_charges', { priority: 2 })
    store.director.lastDcLogMs = now
  } else if (d < 500 && now - last > 20000) {
    store.addLog(`Wasserbomben – Detonationen in etwa ${Math.round(d / 50) * 50} m.`, 'warn')
    store.director.lastDcLogMs = now
  }
  if (u.hullIntegrity <= 0 && !store.campaign.gameOver) {
    store.campaign.gameOver = { reason: `${store.campaign.boatName} wurde durch Wasserbomben vernichtet.` }
    store.campaign.timeScale = 0
    store.addLog('Druckkörper aufgerissen. Das Boot ist verloren.', 'alarm')
  }
}

function updateDepthCharges(store, dt) {
  let done = false
  for (const dc of store.entities) {
    if (dc.kind !== 'depthCharge') continue
    dc.depth += DEPTH_CHARGE.sinkRate * dt
    if (dc.depth >= dc.setDepth) {
      dc.depth = dc.setDepth
      detonate(store, dc)
      dc.done = true
      done = true
    }
  }
  if (done) store.entities = store.entities.filter((e) => !(e.kind === 'depthCharge' && e.done))
}

// ---------------------------------------------------------------------------

/** @returns {boolean} läuft gerade ein Gefecht (feinere Zeitschritte nötig)? */
export function updateEscorts(store, dt) {
  const u = store.uboat
  const now = store.campaign.worldTimeMs
  let combat = false
  for (const convoy of store.entities) {
    if (convoy.kind !== 'convoy') continue
    for (const esc of convoy.escorts) ensureAi(esc)
    convoyTriggers(store, convoy)
    for (const esc of convoy.escorts) {
      if (esc.state === 'damaged' || esc.state === 'sinking') continue
      const pose = shipPose(convoy, esc, now)
      const dist = distanceNm(pose.lat, pose.lon, u.lat, u.lon)
      const brg = bearingDeg(pose.lat, pose.lon, u.lat, u.lon)
      if (dist < 25) perceive(store, convoy, esc, pose, dist)
      if (esc.aiState !== 'PATROL') {
        behave(store, convoy, esc, dt, dist, brg)
        gunfire(store, esc, dist)
        if (esc.aiState === 'ATTACK' || dist < 3) combat = true
      }
    }
  }
  updateDepthCharges(store, dt)
  return combat || store.entities.some((e) => e.kind === 'depthCharge')
}
