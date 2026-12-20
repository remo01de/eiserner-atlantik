<script setup>
import { computed, watch } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import { syncTutorialProgress, TUTORIAL_STEPS } from '../../engine/tutorial.js'

const store = useGameStore()

const active = computed(() => !!store.tutorial?.active)
const finished = computed(() => !!store.tutorial?.finished)
const minimized = computed({
  get: () => !!store.tutorial?.minimized,
  set: (v) => {
    if (store.tutorial) store.tutorial.minimized = v
  },
})

const totalSteps = TUTORIAL_STEPS.length
const stepIndex = computed(() => Math.min(store.tutorial?.stepIndex ?? 0, totalSteps - 1))
const currentStep = computed(() => (finished.value ? null : TUTORIAL_STEPS[stepIndex.value]))
const progressPct = computed(() =>
  finished.value ? 100 : Math.round(((store.tutorial?.completed?.length ?? 0) / totalSteps) * 100),
)

// Fortschritt auch während der Pause sofort erkennen
watch(
  () => [
    store.tutorial?.active,
    store.ui.station,
    store.ui.unreadRadio,
    store.uboat.waypoints.length,
    store.uboat.targetDepthMeters,
    Math.round(store.uboat.depthMeters),
    store.uboat.periscopeRaised,
    store.hydrophoneBearings.length,
    store.contacts.length,
    store.uboat.tdc.hasData,
    store.uboat.tdc.sources?.bearing,
    store.uboat.tdc.solution?.valid,
    store.entities.length,
    store.sunkLog.length,
    store.uboat.tubes.map((t) => t.status).join(','),
  ],
  () => {
    if (store.tutorial?.active && !store.tutorial.finished) {
      syncTutorialProgress(store)
    }
  },
)

const targetStation = computed(() => {
  const step = currentStep.value
  if (!step?.station) return null
  if (step.station === 'periscope' && store.uboat.depthMeters <= 2) return 'bridge'
  return step.station
})

function goToStepStation() {
  if (!targetStation.value) return
  store.setStation(targetStation.value)
}
</script>

<template>
  <aside
    v-if="active"
    class="tutorial-guide"
    :class="{ minimized }"
    role="region"
    aria-label="Interaktive Ausbildung"
  >
    <!-- Kompakte eingeklappte Pille -->
    <button
      v-if="minimized"
      type="button"
      class="pill"
      aria-expanded="false"
      @click="minimized = false"
    >
      <q-icon name="school" size="16px" class="text-amber" aria-hidden="true" />
      <span>Ausbildung {{ finished ? 'fertig' : `${stepIndex + 1}/${totalSteps}` }}</span>
      <q-icon name="expand_less" size="16px" aria-hidden="true" />
    </button>

    <!-- Nicht-blockierende Leitfaden-Karte -->
    <div v-else class="card">
      <div class="head">
        <div class="title-wrap">
          <q-icon name="school" size="15px" class="text-amber" aria-hidden="true" />
          <span class="label">Ausbildungsfahrt</span>
          <span class="mono step-count">{{ finished ? `${totalSteps}/${totalSteps}` : `${stepIndex + 1}/${totalSteps}` }}</span>
        </div>
        <div class="head-btns">
          <button type="button" class="icon-btn" title="Minimieren" aria-label="Ausbildung minimieren" @click="minimized = true">
            <q-icon name="expand_more" size="16px" />
          </button>
          <button type="button" class="icon-btn" title="Ausbildung ausblenden" aria-label="Ausbildung schließen" @click="store.dismissTutorial()">
            <q-icon name="close" size="15px" />
          </button>
        </div>
      </div>

      <div class="progress-track" aria-hidden="true">
        <div class="progress-fill" :style="{ width: `${progressPct}%` }" />
      </div>

      <div class="body" aria-live="polite">
        <template v-if="finished">
          <div class="step-copy">
            <div class="step-title text-green">Ausbildung abgeschlossen!</div>
            <p class="step-text">
              Alle Gefechtsstationen sind durchlaufen. Sie können die Feindfahrt frei fortsetzen oder eine neue reguläre Feindfahrt starten.
            </p>
          </div>
          <div class="actions">
            <button type="button" class="btn primary" @click="store.dismissTutorial()">Leitfaden schließen</button>
          </div>
        </template>
        <template v-else-if="currentStep">
          <div class="step-copy">
            <div class="step-title">{{ currentStep.title }}</div>
            <p class="step-text">{{ currentStep.instruction }}</p>
            <p class="step-hint">{{ currentStep.hint }}</p>
          </div>
          <div class="actions">
            <button
              v-if="targetStation && store.ui.station !== targetStation"
              type="button"
              class="btn primary"
              @click="goToStepStation"
            >
              → {{ currentStep.stationLabel }}
            </button>
            <button type="button" class="btn ghost" @click="store.skipTutorialStep()">Überspringen</button>
          </div>
        </template>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.tutorial-guide {
  position: static;
  width: 100%;
  flex-shrink: 0;
  z-index: 45;
  padding: 5px 10px;
  background: var(--bg-deep);
  border-bottom: 1px solid var(--brass-dim);
  pointer-events: auto;
}
.tutorial-guide.minimized {
  padding: 4px 10px;
}
.card {
  box-shadow: none;
}
.body {
  padding: 6px 10px 7px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.step-copy {
  min-width: 0;
  flex: 1;
}
@media (max-width: 900px) {
  .tutorial-guide {
    padding: 5px 8px;
  }
  .body {
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
  }
  .step-hint {
    display: none;
  }
}
.pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-block-size: 32px;
  padding: 4px 11px;
  background: rgba(16, 21, 22, 0.94);
  border: 1px solid var(--brass);
  border-radius: 999px;
  color: var(--brass-bright);
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 12px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  cursor: pointer;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.7);
}
.pill:focus-visible,
.icon-btn:focus-visible,
.btn:focus-visible {
  outline: 2px solid var(--brass-bright);
  outline-offset: 2px;
}
.card {
  background: rgba(15, 20, 22, 0.94);
  border: 1px solid var(--brass);
  border-radius: 4px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.78), inset 0 1px 0 rgba(230, 190, 114, 0.14);
  overflow: hidden;
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 8px 5px 10px;
  background: rgba(200, 157, 84, 0.1);
  border-bottom: 1px solid var(--line);
}
.title-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
}
.step-count {
  font-size: 11px;
  color: var(--brass-bright);
}
.head-btns {
  display: flex;
  gap: 2px;
}
.icon-btn {
  width: 24px;
  height: 24px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 3px;
  color: var(--muted);
  cursor: pointer;
}
.icon-btn:hover {
  color: var(--text);
  border-color: var(--line-strong);
}
.progress-track {
  height: 3px;
  background: var(--bg-deep);
}
.progress-fill {
  height: 100%;
  background: linear-gradient(90deg, var(--brass-dim), var(--amber));
  transition: width 0.25s ease;
}
@media (prefers-reduced-motion: reduce) {
  .progress-fill { transition: none; }
}
.body {
  padding: 8px 10px 9px;
}
.step-title {
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 14px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--brass-bright);
  margin-bottom: 4px;
}
.step-text {
  margin: 0 0 4px;
  font-size: 12px;
  line-height: 1.45;
  color: var(--text);
}
.step-hint {
  margin: 0 0 8px;
  font-size: 11px;
  line-height: 1.38;
  color: var(--muted);
}
.actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.btn {
  min-block-size: 26px;
  padding: 2px 9px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 11px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  border-radius: 3px;
  cursor: pointer;
}
.btn.primary {
  background: #3d2c0b;
  border: 1px solid var(--brass);
  color: var(--brass-bright);
}
.btn.primary:hover {
  background: #4e380e;
}
.btn.ghost {
  background: var(--panel-2);
  border: 1px solid var(--line);
  color: var(--muted);
}
.btn.ghost:hover {
  color: var(--text);
  border-color: var(--line-strong);
}
</style>
