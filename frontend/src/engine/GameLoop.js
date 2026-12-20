// Tick-System mit Zeitraffer-Multiplikator.
import { updateUboat } from './PhysicsEngine.js'
import { updateDirector } from './AiDirector.js'
import { updateSensors } from './SensorSystem.js'
import { updateShips } from './DamageSystem.js'
import { hasRunningTorpedoes, updateWeapons } from './TorpedoSystem.js'
import { updateEscorts } from './EscortAI.js'
import { hasShellsInFlight, updateDeckGun } from './DeckGun.js'
import { updateCrewAndRepairs } from './CrewSystem.js'
import { updateWolfpack } from './WolfpackSystem.js'
import { syncTutorialProgress } from './tutorial.js'

const MAX_REAL_DT = 0.1 // s – größere Lücken (Tab im Hintergrund) werden gekappt
const MAX_SUBSTEP = 5 // s Simulationszeit pro Teilschritt
const TORPEDO_SUBSTEP = 1 // feinere Schritte, solange Torpedos laufen
const SENSOR_INTERVAL = 10 // s Simulationszeit zwischen Sensor-Abfragen

export class GameLoop {
  /** @param {ReturnType<import('../stores/gameStore.js').useGameStore>} store */
  constructor(store, { onFrame } = {}) {
    this.store = store
    this.onFrame = onFrame
    this.running = false
    this.lastTs = 0
    this.sensorAccumulator = SENSOR_INTERVAL // sofort beim ersten Tick prüfen
    this._frame = this._frame.bind(this)
  }

  start() {
    if (this.running) return
    this.running = true
    this.lastTs = performance.now()
    requestAnimationFrame(this._frame)
  }

  stop() {
    this.running = false
  }

  _frame(ts) {
    if (!this.running) return
    const realDt = Math.min(MAX_REAL_DT, (ts - this.lastTs) / 1000)
    this.lastTs = ts
    const scale = this.store.campaign.gameOver ? 0 : this.store.campaign.timeScale
    if (scale > 0) this.advance(realDt * scale)
    this.onFrame?.(realDt)
    requestAnimationFrame(this._frame)
  }

  /** Simulation um `simSeconds` weiterrechnen (auch für Tests nutzbar). */
  advance(simSeconds) {
    const store = this.store
    let remaining = simSeconds
    while (remaining > 0 && !store.campaign.gameOver) {
      const fine = hasRunningTorpedoes(store) || hasShellsInFlight(store) || store.director.combat
      const dt = Math.min(fine ? TORPEDO_SUBSTEP : MAX_SUBSTEP, remaining)
      remaining -= dt
      store.campaign.worldTimeMs += dt * 1000
      updateUboat(store, dt)
      updateDirector(store, dt)
      updateShips(store, dt)
      updateWeapons(store, dt)
      updateDeckGun(store)
      store.director.combat = updateEscorts(store, dt)
      updateCrewAndRepairs(store, dt)
      updateWolfpack(store, dt)
      if (store.tutorial?.active) syncTutorialProgress(store)
      this.sensorAccumulator += dt
      if (this.sensorAccumulator >= SENSOR_INTERVAL) {
        this.sensorAccumulator = 0
        const { newContact } = updateSensors(store)
        const activeThreat =
          store.director.combat ||
          store.uboat.diveMode === 'alarm' ||
          store.entities.some(
            (e) => e.kind === 'convoy' && e.escorts.some((esc) => esc.aiState === 'ATTACK' || esc.aiState === 'INVESTIGATE'),
          )
        if (newContact) {
          // Automatische Rückstufung des Zeitraffers bei Feindberührung
          if (store.campaign.timeScale > 1) store.campaign.timeScale = 1
          if (store.ui.alarm === 'none') store.ui.alarm = 'contact'
          store.$audio?.contact()
          remaining = Math.min(remaining, 0) // Rest dieses Frames verwerfen
        } else if (store.ui.alarm === 'alarm' && !activeThreat && !store.campaign.gameOver) {
          store.ui.alarm = store.contacts.some((c) => !c.lost) ? 'contact' : 'none'
        } else if (store.ui.alarm === 'contact' && !store.contacts.some((c) => !c.lost)) {
          store.ui.alarm = 'none'
        }
      }
    }
  }
}
