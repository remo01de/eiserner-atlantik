import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useGameStore } from '../src/stores/gameStore.js'
import { syncTutorialProgress, TUTORIAL_STEPS } from '../src/engine/tutorial.js'
import { tdcAutoFill } from '../src/engine/TorpedoSystem.js'

describe('Interaktives Tutorial (Ausbildungsfahrt)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('initialisiert ein Übungsszenario mit Zielschiff, ruhigem Wetter und aktivem Leitfaden', () => {
    const store = useGameStore()
    store.startTutorial()

    expect(store.tutorial.active).toBe(true)
    expect(store.tutorial.stepIndex).toBe(0)
    expect(store.tutorial.finished).toBe(false)
    expect(store.entities).toHaveLength(1)
    expect(store.entities[0].name).toBe('SS Aldebaran')
    expect(store.entities[0].escorts).toHaveLength(0)
    expect(store.radioLog).toHaveLength(1)
    expect(store.radioLog[0].decrypted).toBe(true)
    expect(store.ui.unreadRadio).toBe(1)
  })

  it('durchläuft alle 8 Ausbildungsschritte automatisch bis zum Abschluss', () => {
    const store = useGameStore()
    store.startTutorial()

    // 1. Funkspruch lesen
    store.setStation('radio')
    expect(syncTutorialProgress(store)).toBe(true)
    expect(store.tutorial.stepIndex).toBe(1)

    // 2. Wegpunkt auf Karte setzen
    store.setStation('map')
    store.addWaypoint(51.1, -14.8)
    syncTutorialProgress(store)
    expect(store.tutorial.stepIndex).toBe(2)

    // 3. Auf Horchfahrt gehen
    store.setStation('hydrophone')
    store.orderListeningMode()
    syncTutorialProgress(store)
    expect(store.tutorial.stepIndex).toBe(3)

    // 4. Horchpeilung auf Karte übernehmen
    store.addHydrophoneBearing(265, 'H01')
    syncTutorialProgress(store)
    expect(store.tutorial.stepIndex).toBe(4)

    // 5 + 6. Sichtkontakt & Zieldaten an TVhRe übergeben
    const entity = store.entities[0]
    store.contacts.push({
      entityId: entity.id,
      source: 'visual',
      lat: entity.lat,
      lon: entity.lon,
      course: entity.course,
      speed: entity.speed,
      bearing: 265,
      firstMs: store.campaign.worldTimeMs,
      lastMs: store.campaign.worldTimeMs,
      lost: false,
    })
    tdcAutoFill(store, {
      entity,
      ship: entity.ships[0],
      pose: { lat: entity.lat, lon: entity.lon, course: entity.course, speed: entity.speed },
      bearing: 265,
      rangeMeters: 1800,
    })
    syncTutorialProgress(store)
    expect(store.tutorial.stepIndex).toBe(6)

    // 7. Schusslösung im TVhRe prüfen
    store.setStation('tdc')
    store.uboat.tdc.solution = { valid: true, quality: 'confirmed', aimBearing: 265, gyroAngle: 0, runTimeSeconds: 90, runDistanceMeters: 1800, maxRangeMeters: 6000 }
    syncTutorialProgress(store)
    expect(store.tutorial.stepIndex).toBe(7)

    // 8. Torpedo los!
    store.uboat.tubes[0].status = 'ready'
    store.fireTorpedo()
    syncTutorialProgress(store)
    expect(store.tutorial.stepIndex).toBe(TUTORIAL_STEPS.length)
    expect(store.tutorial.finished).toBe(true)
  })

  it('unterstützt Überspringen, Ausblenden und erneutes Einblenden', () => {
    const store = useGameStore()
    store.startTutorial()
    store.skipTutorialStep()
    expect(store.tutorial.stepIndex).toBe(1)

    store.dismissTutorial()
    expect(store.tutorial.active).toBe(false)

    store.toggleTutorialGuide(true)
    expect(store.tutorial.active).toBe(true)
  })
})
