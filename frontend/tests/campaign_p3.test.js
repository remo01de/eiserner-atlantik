import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useGameStore } from '../src/stores/gameStore.js'
import { BOAT_TYPES, crushDepth } from '../src/engine/uboatSpecs.js'
import {
  applyCombatSubsystemDamage,
  deptEfficiency,
  evaluateCampaignProgress,
  rewardSinking,
  updateCrewAndRepairs,
} from '../src/engine/CrewSystem.js'
import { updateWolfpack } from '../src/engine/WolfpackSystem.js'
import { fireTorpedo, tdcAutoFill, tubeName } from '../src/engine/TorpedoSystem.js'
import { updateDirector } from '../src/engine/AiDirector.js'

describe('P3 Langzeitmotivation: Besatzung, Schäden, Kampagne, Wolfspack & Realismus', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('konfiguriert Bootstypen (VII B, VII C, IX B) mit passenden Rohren, Reserven und Zerstörtiefe', () => {
    const store = useGameStore()
    store.newGame({ boatType: 'IXB', realism: 'standard' })
    expect(store.campaign.boatType).toBe('IXB')
    expect(store.uboat.tubes).toHaveLength(6)
    expect(store.uboat.tubes.filter((t) => t.location === 'stern')).toHaveLength(2)
    expect(tubeName(6)).toBe('VI')
    expect(store.uboat.reserveTorpedoes).toBe(BOAT_TYPES.IXB.reserveTorpedoes)
    expect(crushDepth(100, 'IXB')).toBeGreaterThan(crushDepth(100, 'VIIB'))
  })

  it('sperrt Zieldaten-Automatik im Realismusgrad „Realistisch“ und erlaubt sie in „Standard“', () => {
    const store = useGameStore()
    const target = {
      ship: { type: 'Stückgutfrachter' },
      pose: { lat: 51.2, lon: -14.6, course: 90, speed: 9 },
    }
    store.setRealism('realistisch')
    expect(tdcAutoFill(store, target)).toBe(false)
    expect(store.uboat.tdc.hasData).toBe(false)

    store.setRealism('standard')
    expect(tdcAutoFill(store, target)).toBe(true)
    expect(store.uboat.tdc.hasData).toBe(true)
  })

  it('simuliert Besatzungsmüdigkeit, Moral (inkl. Schallplatten-Bonus) und Reparaturaufträge', () => {
    const store = useGameStore()
    store.newGame()
    store.setWatchMode('maschine', 'battle')
    const fatBefore = store.uboat.crew.maschine.fatigue
    updateCrewAndRepairs(store, 3600) // 1 Spielstunde Gefechtswache
    expect(store.uboat.crew.maschine.fatigue).toBeGreaterThan(fatBefore)

    // Ruhewache + Bordgrammophon erholt Müdigkeit und hebt Moral
    store.uboat.crew.maschine.morale = 60
    store.ui.recordPlaying = true
    store.setWatchMode('maschine', 'rest')
    const fatPeak = store.uboat.crew.maschine.fatigue
    updateCrewAndRepairs(store, 3600)
    expect(store.uboat.crew.maschine.fatigue).toBeLessThan(fatPeak)
    expect(store.uboat.crew.maschine.morale).toBeGreaterThan(60)

    // Verwundung reduziert Wirkungsgrad
    const effHealthy = deptEfficiency(store.uboat.crew.torpedo)
    store.uboat.crew.torpedo.injured = 4
    expect(deptEfficiency(store.uboat.crew.torpedo)).toBeLessThan(effHealthy)

    // Komponentenschaden + Reparaturauftrag
    store.uboat.subsystems.tubes.health = 10
    store.uboat.subsystems.tubes.status = 'offline'
    store.uboat.tubes[0].status = 'ready'
    expect(fireTorpedo(store).ok).toBe(false)

    store.setRepairTarget('tubes')
    updateCrewAndRepairs(store, 7200) // 2 Stunden Reparatur aufgetaucht
    expect(store.uboat.subsystems.tubes.health).toBeGreaterThan(50)
    expect(store.uboat.subsystems.tubes.status).not.toBe('offline')
  })

  it('vergibt Beförderungen und Auszeichnungen automatisch bei Tonnage-Meilensteinen', () => {
    const store = useGameStore()
    store.newGame()
    store.sunkLog.push({ id: 's1', name: 'SS Test', type: 'Tanker', brt: 12000, timestamp: 0, grid: 'AM 38' })
    store.campaign.totalSunkBRT = 26000
    rewardSinking(store, 12000)
    evaluateCampaignProgress(store)

    expect(store.campaign.rankId).toBe('kptlt')
    expect(store.campaign.decorations).toContain('ukabz')
    expect(store.campaign.decorations).toContain('ek2')
    expect(store.campaign.decorations).toContain('ek1')
  })

  it('ruft ein verbündetes U-Boot-Rudel auf einen aktiven Geleitzug und führt es heran', () => {
    const store = useGameStore()
    store.newGame()
    updateDirector(store, 10)
    const convoy = store.entities.find((e) => e.kind === 'convoy')
    expect(convoy).toBeTruthy()
    // Boot in Fühlungshalte-Reichweite setzen
    store.uboat.lat = convoy.lat + 0.1
    store.uboat.lon = convoy.lon + 0.1

    const res = store.callWolfpack(convoy.id)
    expect(res.ok).toBe(true)
    const pack = store.entities.filter((e) => e.kind === 'wolfpack')
    expect(pack.length).toBeGreaterThanOrEqual(2)

    const startLat = pack[0].lat
    const startLon = pack[0].lon
    updateWolfpack(store, 600)
    expect(pack[0].lat !== startLat || pack[0].lon !== startLon).toBe(true)
  })

  it('beschädigt Subsysteme gezielt bei schwerer Wasserbomben-Erschütterung', () => {
    const store = useGameStore()
    store.newGame()
    applyCombatSubsystemDamage(store, 0.85, 'Wasserbombe')
    const anyDamaged = Object.values(store.uboat.subsystems).some((s) => s.health < 100)
    expect(anyDamaged).toBe(true)
    expect(store.uboat.repairTarget).toBeTruthy()
  })
})
