<script setup>
import { computed, watch } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import { syncTutorialProgress, TUTORIAL_STEPS } from '../../engine/tutorial.js'
import { HAPTIC } from '../../utils/haptics.js'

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
  HAPTIC.detent()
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
    <button
      v-if="minimized"
      type="button"
      class="pill touch-btn"
      aria-expanded="false"
      @click="minimized = false; HAPTIC.tap()"
    >
      <q-icon name="school" size="18px" class="text-amber" aria-hidden="true" />
      <span>Ausbildung {{ finished ? 'fertig' : `${stepIndex + 1}/${totalSteps}` }}</span>
      <q-icon name="expand_less" size="18px" aria-hidden="true" />
    </button>

    <div v-else class="card">
      <div class="head">
        <div class="title-wrap">
          <q-icon name="school" size="16px" class="text-amber" aria-hidden="true" />
          <span class="label">Ausbildungsfahrt</span>
          <span class="mono step-count">{{ finished ? `${totalSteps}/${totalSteps}` : `${stepIndex + 1}/${totalSteps}` }}</span>
        </div>
        <div class="head-btns">
          <button type="button" class="icon-btn touch-btn" aria-label="Ausbildung minimieren" @click="minimized = true; HAPTIC.tap()">
            <q-icon name="expand_more" size="20px" />
          </button>
          <button type="button" class="icon-btn touch-btn" aria-label="Ausbildung schließen" @click="store.dismissTutorial(); HAPTIC.tap()">
            <q-icon name="close" size="18px" />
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
              Alle Gefechtsstationen sind durchlaufen. Sie können die Feindfahrt frei fortsetzen oder eine reguläre Feindfahrt starten.
            </p>
          </div>
          <div class="actions">
            <button type="button" class="btn primary touch-btn" @click="store.dismissTutorial(); HAPTIC.tap()">Leitfaden schließen</button>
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
              class="btn primary touch-btn"
              @click="goToStepStation"
            >
              → {{ currentStep.stationLabel }}
            </button>
            <button type="button" class="btn ghost touch-btn" @click="store.skipTutorialStep(); HAPTIC.tap()">Überspringen</button>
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
  padding: 5px max(10px, var(--safe-right)) 5px max(10px, var(--safe-left));
  background: var(--bg-deep);
  border-bottom: 1px solid var(--brass-dim);
  pointer-events: auto;
}
.tutorial-guide.minimized {
  padding: 4px max(10px, var(--safe-right)) 4px max(10px, var(--safe-left));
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
    padding: 5px max(8px, var(--safe-right)) 5px max(8px, var(--safe-left));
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
  gap: 7px;
  min-block-size: 44px;
  padding: 6px 14px;
  background: rgba(16, 21, 22, 0.95);
  border: 1px solid var(--brass);
  border-radius: 999px;
  color: var(--brass-bright);
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 13px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  cursor: pointer;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.72);
}
.pill:focus-visible,
.icon-btn:focus-visible,
.btn:focus-visible {
  outline: 2px solid var(--brass-bright);
  outline-offset: 2px;
}
.card {
  background: rgba(15, 20, 22, 0.95);
  border: 1px solid var(--brass);
  border-radius: 6px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.78), inset 0 1px 0 rgba(230, 190, 114, 0.14);
  overflow: hidden;
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 6px 4px 12px;
  background: rgba(200, 157, 84, 0.12);
  border-bottom: 1px solid var(--line);
}
.title-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
}
.step-count {
  font-size: 12px;
  color: var(--brass-bright);
}
.head-btns {
  display: flex;
  gap: 4px;
}
.icon-btn {
  min-inline-size: 40px;
  min-block-size: 40px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 4px;
  color: var(--muted);
  cursor: pointer;
}
.progress-track {
  height: 4px;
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
  padding: 10px 12px 12px;
}
.step-title {
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 15px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--brass-bright);
  margin-bottom: 4px;
}
.step-text {
  margin: 0 0 5px;
  font-size: 13px;
  line-height: 1.45;
  color: var(--text);
}
.step-hint {
  margin: 0 0 10px;
  font-size: 11.5px;
  line-height: 1.4;
  color: var(--muted);
}
.actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.btn {
  min-block-size: 42px;
  padding: 4px 12px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 12px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  border-radius: 5px;
  cursor: pointer;
}
.btn.primary {
  background: #3d2c0b;
  border: 1px solid var(--brass);
  color: var(--brass-bright);
}
.btn.ghost {
  background: var(--panel-2);
  border: 1px solid var(--line);
  color: var(--muted);
}
</style>
