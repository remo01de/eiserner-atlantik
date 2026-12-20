// Besatzungsmanagement, Komponenten-Schadensmodell, Reparaturaufträge & dynamische Kampagne.
import { DEPTH, getRealism } from './uboatSpecs.js'

export const CREW_DEPTS = [
  { id: 'bruecke', name: 'Brücke & Ausguck', maxCrew: 10, role: 'Sichtweite & Zielansprache' },
  { id: 'maschine', name: 'Maschinenraum', maxCrew: 14, role: 'Fahrt, Verbrauch & Antriebsreparatur' },
  { id: 'torpedo', name: 'Torpedomannschaft', maxCrew: 10, role: 'Bewässern & Nachladen der Rohre' },
  { id: 'zentrale', name: 'Zentrale & Horchdienst', maxCrew: 12, role: 'Horchreichweite, Tiefenruder & Leckwehr' },
]

export const WATCH_MODES = [
  { id: 'rest', label: 'Ruhe' },
  { id: 'normal', label: 'Regel' },
  { id: 'battle', label: 'Gefecht' },
]

export const SUBSYSTEM_DEFS = [
  { id: 'diesel', name: 'Dieselmotoren', dept: 'maschine', desc: 'Überwasserfahrt & Batterieladung' },
  { id: 'emotor', name: 'E-Maschinen', dept: 'maschine', desc: 'Unterwasserfahrt' },
  { id: 'planes', name: 'Tiefenruder & Trimm', dept: 'zentrale', desc: 'Tauch- und Auftauchgeschwindigkeit' },
  { id: 'tubes', name: 'Torpedorohre', dept: 'torpedo', desc: 'Ausstoß, Bewässerung & Nachladen' },
  { id: 'periscope', name: 'Angriffssehrohr', dept: 'bruecke', desc: 'Unterwasser-Optik & Mastantrieb' },
  { id: 'hydrophone', name: 'GHG-Horchanlage', dept: 'zentrale', desc: 'Akustische Ortung & Peilung' },
]

export const RANKS = [
  { id: 'oltzs', title: 'Oberleutnant zur See', short: 'Oblt.z.S.', minBrt: 0 },
  { id: 'kptlt', title: 'Kapitänleutnant', short: 'KptLt.', minBrt: 10000 },
  { id: 'kkpt', title: 'Korvettenkapitän', short: 'KrvKpt.', minBrt: 35000 },
  { id: 'fkpt', title: 'Fregattenkapitän', short: 'FrgKpt.', minBrt: 75000 },
  { id: 'kzs', title: 'Kapitän zur See', short: 'Kpt.z.S.', minBrt: 140000 },
]

export const DECORATIONS = [
  { id: 'ukabz', name: 'U-Boot-Kriegsabzeichen', req: 'Erste Versenkung oder 2. Feindfahrt', check: (s) => s.sunkLog.length >= 1 || s.campaign.patrolNumber >= 2 },
  { id: 'ek2', name: 'Eisernes Kreuz II. Klasse', req: '10.000 BRT versenkt', check: (s) => s.campaign.totalSunkBRT >= 10000 },
  { id: 'ek1', name: 'Eisernes Kreuz I. Klasse', req: '25.000 BRT versenkt', check: (s) => s.campaign.totalSunkBRT >= 25000 },
  { id: 'rk', name: 'Ritterkreuz', req: '60.000 BRT versenkt', check: (s) => s.campaign.totalSunkBRT >= 60000 },
  { id: 'el', name: 'Eichenlaub zum Ritterkreuz', req: '120.000 BRT versenkt', check: (s) => s.campaign.totalSunkBRT >= 120000 },
]

export function freshCrew() {
  const out = {}
  for (const d of CREW_DEPTS) {
    out[d.id] = {
      id: d.id,
      name: d.name,
      maxCrew: d.maxCrew,
      injured: 0,
      experience: 25,
      fatigue: 8,
      morale: 82,
      watchMode: 'normal',
    }
  }
  return out
}

export function freshSubsystems() {
  const out = {}
  for (const s of SUBSYSTEM_DEFS) {
    out[s.id] = { id: s.id, name: s.name, health: 100, status: 'ok' }
  }
  return out
}

export function subsystemStatus(health) {
  if (health < 20) return 'offline'
  if (health < 75) return 'degraded'
  return 'ok'
}

/** Wirkungsgrad einer Abteilung (ca. 0,4 … 1,28) aus Besatzungsstärke, Ermüdung, Moral, Erfahrung & Wache. */
export function deptEfficiency(dept) {
  if (!dept) return 1
  const healthy = Math.max(1, dept.maxCrew - (dept.injured ?? 0))
  const staffing = healthy / dept.maxCrew
  const fatigueMod = 1 - Math.max(0, (dept.fatigue ?? 0) - 20) / 160 // bis −50 % bei 100 % Müdigkeit
  const moraleMod = 0.8 + ((dept.morale ?? 75) / 100) * 0.3 // 0.8 … 1.1
  const expMod = 0.92 + ((dept.experience ?? 25) / 100) * 0.28 // 0.92 … 1.2
  const watchMod = dept.watchMode === 'battle' ? 1.15 : dept.watchMode === 'rest' ? 0.72 : 1.0
  return Math.max(0.35, Math.min(1.3, staffing * fatigueMod * moraleMod * expMod * watchMod))
}

/** Wirkungsgrad einer Schiffskomponente (0 = Ausfall, 0,45..0,88 = beschädigt, 1 = klar). */
export function subsystemFactor(store, id) {
  const sub = store.uboat?.subsystems?.[id]
  if (!sub) return 1
  if (sub.health < 20) return 0
  if (sub.health < 75) return 0.45 + ((sub.health - 20) / 55) * 0.43
  return 1
}

export function damagedSubsystemCount(store) {
  const subs = store.uboat?.subsystems
  if (!subs) return 0
  return Object.values(subs).filter((s) => s.health < 99.5).length
}

export function rankForBrt(totalBrt = 0) {
  let current = RANKS[0]
  for (const r of RANKS) {
    if (totalBrt >= r.minBrt) current = r
  }
  return current
}

/**
 * Wendet gezielten Komponentenschaden und mögliche Verwundungen bei Gefechtstreffern an.
 */
export function applyCombatSubsystemDamage(store, severity, source = 'Wasserbombe') {
  const u = store.uboat
  if (!u.subsystems) u.subsystems = freshSubsystems()
  if (!u.crew) u.crew = freshCrew()
  const realism = getRealism(store.campaign.realism)
  const scaled = Math.min(1.4, severity * realism.damageScale)
  if (scaled <= 0.08) return

  const ids = SUBSYSTEM_DEFS.map((d) => d.id)
  const hits = scaled > 0.55 ? 2 : 1
  const damagedNames = []
  for (let i = 0; i < hits; i++) {
    const id = ids[Math.floor(Math.random() * ids.length)]
    const sub = u.subsystems[id]
    const loss = Math.round((15 + Math.random() * 42) * scaled)
    sub.health = Math.max(0, sub.health - loss)
    sub.status = subsystemStatus(sub.health)
    damagedNames.push(`${sub.name} (${Math.round(sub.health)} %)`)
    if (!u.repairTarget) u.repairTarget = id
  }
  if (damagedNames.length) {
    if (store.campaign.patrolStats) store.campaign.patrolStats.subsystemHits += damagedNames.length
    store.addLog(`${source}: Anlagenschaden an ${damagedNames.join(', ')}.`, 'alarm')
  }

  // Verwundungen bei schweren Erschütterungen
  if (scaled > 0.35 && Math.random() < Math.min(0.85, scaled * 0.65)) {
    const deptIds = CREW_DEPTS.map((d) => d.id)
    const d = u.crew[deptIds[Math.floor(Math.random() * deptIds.length)]]
    if (d && d.injured < d.maxCrew - 2) {
      d.injured += 1
      d.morale = Math.max(10, d.morale - 10)
      store.addLog(`Sanitäter! 1 Verwundeter in Abteilung ${d.name}.`, 'warn')
    }
  }
  // Moral sinkt leicht unter schwerem Beschuss
  for (const d of Object.values(u.crew)) {
    d.morale = Math.max(10, d.morale - scaled * 6)
  }
}

/** Moral- & Erfahrungsschub bei Versenkungserfolg. */
export function rewardSinking(store, brt = 3000) {
  const crew = store.uboat?.crew
  if (!crew) return
  const expGain = Math.min(8, 2 + brt / 2500)
  for (const d of Object.values(crew)) {
    d.morale = Math.min(100, d.morale + 10)
    d.experience = Math.min(100, d.experience + expGain)
  }
  evaluateCampaignProgress(store)
}

/** Prüft Beförderungen und Auszeichnungen anhand von Tonnage & Feindfahrten. */
export function evaluateCampaignProgress(store) {
  const c = store.campaign
  if (!c) return
  c.decorations ??= []
  const newRank = rankForBrt(c.totalSunkBRT)
  if (c.rankId && c.rankId !== newRank.id) {
    const prevIdx = RANKS.findIndex((r) => r.id === c.rankId)
    const nextIdx = RANKS.findIndex((r) => r.id === newRank.id)
    if (nextIdx > prevIdx) {
      c.rankId = newRank.id
      c.rankTitle = newRank.title
      store.addLog(`Beförderung durch BdU: Herzlichen Glückwunsch, ${newRank.title}!`, 'contact')
    }
  } else if (!c.rankId) {
    c.rankId = newRank.id
    c.rankTitle = newRank.title
  }

  for (const dec of DECORATIONS) {
    if (!c.decorations.includes(dec.id) && dec.check(store)) {
      c.decorations.push(dec.id)
      store.addLog(`Auszeichnung verliehen: ${dec.name}!`, 'contact')
    }
  }
}

/**
 * Fortschreibung von Besatzung (Müdigkeit, Moral, Erfahrung, Sanität) und Reparaturaufträgen.
 */
export function updateCrewAndRepairs(store, dt) {
  const u = store.uboat
  if (!u.crew) u.crew = freshCrew()
  if (!u.subsystems) u.subsystems = freshSubsystems()

  const hours = dt / 3600
  const realism = getRealism(store.campaign.realism)
  const submerged = u.depthMeters > DEPTH.surfaceMax
  const inAlarm = store.ui.alarm === 'alarm' || store.director.combat
  const highSpeed = Math.abs(u.speedKnots) >= (submerged ? 5 : 13)
  const roughSea = (store.weather?.waveHeightMeters ?? 1.5) > 3.2
  const musicOn = !!store.ui.recordPlaying

  // --- Besatzung: Müdigkeit, Moral, Erfahrung, Verwundete -----------------
  for (const d of Object.values(u.crew)) {
    const mode = d.watchMode ?? 'normal'
    let fatigueDelta = 0
    if (mode === 'rest' && !inAlarm) {
      fatigueDelta = submerged ? -6.5 : -11.0
    } else if (mode === 'battle' || inAlarm) {
      fatigueDelta = (inAlarm ? 6.5 : 4.2) * realism.fatigueScale
    } else {
      // Regelwache: leichte Ermüdung bei hoher Fahrt, Tauchfahrt oder schwerer See, sonst leichte Erholung
      const load = (submerged ? 1.4 : 0.3) + (highSpeed ? 1.1 : 0) + (roughSea && d.id === 'bruecke' ? 1.2 : 0)
      const raw = load - 0.9
      fatigueDelta = raw > 0 ? raw * realism.fatigueScale : raw / realism.fatigueScale
    }
    d.fatigue = Math.max(0, Math.min(100, d.fatigue + fatigueDelta * hours))

    // Moral
    let moraleDelta = 0
    if (inAlarm) moraleDelta -= 3.2
    if (u.hullIntegrity < 65) moraleDelta -= 2.2
    if (d.fatigue > 75) moraleDelta -= 2.0
    if (d.injured > 0) moraleDelta -= 0.8 * d.injured
    if (!inAlarm && !submerged && !roughSea) moraleDelta += 1.4
    if (musicOn && !inAlarm) moraleDelta += 3.5
    if (mode === 'rest' && !inAlarm) moraleDelta += 1.8
    d.morale = Math.max(10, Math.min(100, d.morale + moraleDelta * hours))

    // Langsamer Erfahrungsgewinn auf See (schneller im Gefecht)
    const expRate = inAlarm ? 0.8 : 0.14
    d.experience = Math.min(100, d.experience + expRate * hours)

    // Sanitätsdienst: Verwundete erholen sich langsam in Ruhewache außerhalb des Gefechts
    if (d.injured > 0 && !inAlarm && (mode === 'rest' || !submerged)) {
      d._healProgress = (d._healProgress ?? 0) + (mode === 'rest' ? 0.18 : 0.06) * hours
      if (d._healProgress >= 1) {
        d._healProgress = 0
        d.injured = Math.max(0, d.injured - 1)
        store.addLog(`Sanitätsdienst: 1 Mann der Abteilung ${d.name} wieder dienstfähig.`)
      }
    }
  }

  // --- Reparaturaufträge (Leckwehr & Maschinenpersonal) --------------------
  // Automatisch nächstschwerste Beschädigung wählen, falls kein Ziel gewählt
  let targetId = u.repairTarget
  if (targetId === 'hull' && u.hullIntegrity >= 85 && u.floodingRate <= 0.1) targetId = null
  if (targetId && targetId !== 'hull' && (u.subsystems[targetId]?.health ?? 100) >= 99.5) targetId = null
  if (!targetId) {
    if (u.floodingRate > 0.5) {
      targetId = 'hull'
    } else {
      const worst = Object.values(u.subsystems)
        .filter((s) => s.health < 99.5)
        .sort((a, b) => a.health - b.health)[0]
      targetId = worst?.id ?? null
    }
    u.repairTarget = targetId
  }

  if (targetId) {
    const zEff = deptEfficiency(u.crew.zentrale)
    const mEff = deptEfficiency(u.crew.maschine)
    const teamEff = (zEff + mEff) * 0.5
    const surfaceBoost = submerged ? 1.0 : 1.75
    const alarmPenalty = inAlarm ? 0.6 : 1.0

    if (targetId === 'hull') {
      if (u.floodingRate > 0) {
        u.floodingRate = Math.max(0, u.floodingRate - 12 * teamEff * surfaceBoost * hours)
      }
      // Auf See lässt sich der Druckkörper provisorisch bis max. 85 % abstützen
      if (u.hullIntegrity < 85) {
        u.hullIntegrity = Math.min(85, u.hullIntegrity + 4.5 * teamEff * surfaceBoost * alarmPenalty * hours)
      }
    } else {
      const sub = u.subsystems[targetId]
      if (sub && sub.health < 100) {
        const prevStatus = sub.status
        const def = SUBSYSTEM_DEFS.find((x) => x.id === targetId)
        const ownDeptEff = def ? deptEfficiency(u.crew[def.dept]) : 1
        const repairPerHour = 28 * ((teamEff + ownDeptEff) * 0.5) * surfaceBoost * alarmPenalty
        sub.health = Math.min(100, sub.health + repairPerHour * hours)
        sub.status = subsystemStatus(sub.health)
        if (prevStatus === 'offline' && sub.status !== 'offline') {
          store.addLog(`Reparaturtrupp: ${sub.name} wieder notdürftig betriebsbereit!`, 'contact')
        } else if (sub.health >= 100) {
          store.addLog(`Reparatur abgeschlossen: ${sub.name} voll einsatzklar.`)
          u.repairTarget = null
        }
      }
    }
  }
}
