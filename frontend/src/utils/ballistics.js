// Sichtweiten- und Torpedo-Mathematik.
import { DEG, normalize180, normalize360 } from './geo.js'

// ---------------------------------------------------------------------------
// 4.3 Sichtweiten-Modell
// ---------------------------------------------------------------------------

/** Basissichtweite in sm je Tagesphase. */
export const BASE_VISIBILITY_NM = { day: 14, dusk: 6, night: 2.5 }

/** Profilfaktor: wie gut ist das eigene Boot zu sehen? */
export const PROFILE_FACTOR = { surfaced: 1.0, periscope: 0.22, hidden: 0.0 }

/** Wie gut sieht der eigene Ausguck? (Brücke ~5 m Augenhöhe, Sehrohr knapp über Wasser) */
export const OBSERVER_FACTOR = { surfaced: 1.0, periscope: 0.75, hidden: 0.0 }

/** Nebeldämpfung: bei F = 1 bleiben 15 % der Sichtweite übrig. */
export const FOG_ATTENUATION = 0.85

/**
 * Tagesphase aus Sonnenhöhe (Grad).
 * Tag: Sonne über dem Horizont; Dämmerung: bis −12° (nautische Dämmerung); sonst Nacht.
 */
export function dayPhase(sunElevationDeg) {
  if (sunElevationDeg > 0) return 'day'
  if (sunElevationDeg > -12) return 'dusk'
  return 'night'
}

/**
 * Basissichtweite D_base, stetig zwischen den Phasenwerten interpoliert,
 * damit die Sichtweite in der Dämmerung nicht sprunghaft wechselt.
 */
export function baseVisibilityNm(sunElevationDeg) {
  const { day, dusk, night } = BASE_VISIBILITY_NM
  const e = sunElevationDeg
  if (e >= 6) return day
  if (e >= 0) return dusk + ((day - dusk) * e) / 6
  if (e >= -12) return night + ((dusk - night) * (e + 12)) / 12
  return night
}

/**
 * D_vis = D_base · (1 − 0,85 · F) · M
 * @param {number} sunElevationDeg Sonnenhöhe
 * @param {number} fog Nebeldichte F ∈ [0, 1]
 * @param {number} factor Profil- bzw. Beobachterfaktor M
 */
export function visualRangeNm(sunElevationDeg, fog, factor) {
  const f = Math.min(1, Math.max(0, fog))
  return baseVisibilityNm(sunElevationDeg) * (1 - FOG_ATTENUATION * f) * factor
}

/** Sichtzustand des Bootes aus Tiefe und Sehrohrstellung. */
export function visibilityState(depthMeters, periscopeRaised) {
  if (depthMeters < 2) return 'surfaced'
  if (depthMeters <= 14 && periscopeRaised) return 'periscope'
  return 'hidden'
}

// ---------------------------------------------------------------------------
// 4.4 Torpedo-Vorhaltrechner
// ---------------------------------------------------------------------------

export const TORPEDO_SPECS = {
  G7a: { speedKnots: 44, rangeMeters: 5000, wake: true, label: 'G7a (Dampf)' },
  G7e: { speedKnots: 30, rangeMeters: 5000, wake: false, label: 'G7e (Elektro)' },
}

const MPS_PER_KNOT = 1852 / 3600

/**
 * Lagewinkel α (Angle on Bow): Winkel zwischen Zielkurs und der Sichtlinie vom Ziel zu uns.
 * α = normalize180(Peilung(Ziel → eigenes Boot) − ψ_T)
 * negativ = wir sehen die Backbordseite, positiv = Steuerbordseite, 0 = Bug auf uns.
 */
export function angleOnBow(trueBearingToTarget, targetCourse) {
  const bearingTargetToOwn = normalize360(trueBearingToTarget + 180)
  return normalize180(bearingTargetToOwn - targetCourse)
}

/**
 * Schusslösung über den Sinussatz.
 * Im Dreieck eigenes Boot (O) – Ziel (T) – Treffpunkt (I) gilt
 *   sin(δ) / v_T = sin(|α|) / v_P   →   δ = asin(v_T · sin|α| / v_P)
 * δ ist der Vorhaltwinkel an O zwischen Sichtlinie und Torpedobahn.
 * Der Gyro-Winkel γ ist die Torpedolaufrichtung relativ zum eigenen Kurs.
 *
 * @param {object} p
 * @param {number} p.ownHeading       eigener Kurs (°)
 * @param {number} p.trueBearing      rechtweisende Peilung β zum Ziel (°)
 * @param {number} p.rangeMeters      Entfernung R (m)
 * @param {number} p.targetCourse     Zielkurs ψ_T (°)
 * @param {number} p.targetSpeedKnots Zielfahrt v_T (kn)
 * @param {number} p.torpedoSpeedKnots Torpedofahrt v_P (kn)
 * @param {number} [p.torpedoRangeMeters] maximale Laufstrecke
 */
export function firingSolution(p) {
  const { ownHeading, trueBearing, rangeMeters, targetCourse, targetSpeedKnots, torpedoSpeedKnots } = p
  const aob = angleOnBow(trueBearing, targetCourse)
  const vT = targetSpeedKnots
  const vP = torpedoSpeedKnots
  const sinDelta = (vT * Math.sin(Math.abs(aob) * DEG)) / vP
  if (Math.abs(sinDelta) > 1) {
    return { valid: false, reason: 'Ziel zu schnell – keine Lösung', aob }
  }
  const delta = Math.asin(sinDelta) / DEG

  // Vorhalt in Bewegungsrichtung des Ziels quer zur Sichtlinie.
  const ux = Math.sin(trueBearing * DEG)
  const uy = Math.cos(trueBearing * DEG)
  const vx = Math.sin(targetCourse * DEG)
  const vy = Math.cos(targetCourse * DEG)
  const sideways = vx * uy - vy * ux // > 0: Ziel läuft nach rechts aus der Sichtlinie
  const sign = sideways >= 0 ? 1 : -1
  const aimBearing = normalize360(trueBearing + sign * delta)

  // Laufstrecke über den Sinussatz: OI / sin(|α|) = R / sin(Winkel bei I), Winkel bei I = 180 − |α| − δ
  const absAob = Math.abs(aob)
  let runDistanceMeters
  if (absAob < 0.01) {
    // Ziel läuft genau auf uns zu: Treffpunkt auf der Sichtlinie
    runDistanceMeters = (rangeMeters * vP) / (vP + vT)
  } else if (absAob > 179.99) {
    // Ziel läuft genau ab: Torpedo muss aufholen
    if (vP <= vT) return { valid: false, reason: 'Ziel läuft ab – Torpedo holt nicht auf', aob }
    runDistanceMeters = (rangeMeters * vP) / (vP - vT)
  } else {
    const angleAtImpact = 180 - absAob - delta
    if (angleAtImpact <= 0.01) {
      return { valid: false, reason: 'Ziel läuft ab – Torpedo holt nicht auf', aob }
    }
    runDistanceMeters = (rangeMeters * Math.sin(absAob * DEG)) / Math.sin(angleAtImpact * DEG)
  }
  const runTimeSeconds = runDistanceMeters / (vP * MPS_PER_KNOT)
  const gyroAngle = normalize180(aimBearing - ownHeading)
  const maxRange = p.torpedoRangeMeters ?? Infinity

  return {
    valid: runDistanceMeters <= maxRange,
    reason: runDistanceMeters <= maxRange ? null : 'Außerhalb der Laufstrecke',
    aob,
    leadAngle: sign * delta,
    aimBearing,
    gyroAngle,
    runDistanceMeters,
    runTimeSeconds,
  }
}

/**
 * Stadimeter: Entfernung aus bekannter Masthöhe und gemessener Winkelhöhe.
 * R = H / tan(θ)
 */
export function stadimeterRange(mastHeightMeters, angularHeightDeg) {
  return mastHeightMeters / Math.tan(angularHeightDeg * DEG)
}
