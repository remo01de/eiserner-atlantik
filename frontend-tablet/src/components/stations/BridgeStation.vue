<script setup>
import { useGameStore } from '../../stores/gameStore.js'
import { HAPTIC } from '../../utils/haptics.js'
import OpticView from '../optics/OpticView.vue'

const store = useGameStore()

function setGun(val) {
  store.optics.gunMode = val
  HAPTIC.detent()
}
</script>

<template>
  <div class="station-3d">
    <OpticView :key="store.optics.gunMode ? 'gun' : 'bridge'" :mode="store.optics.gunMode ? 'gun' : 'bridge'" />
    <div class="mode-switch" role="group" aria-label="Brücke oder Geschütz wählen">
      <button type="button" class="touch-btn" :aria-pressed="!store.optics.gunMode" @click="setGun(false)">
        <q-icon name="explore" size="18px" />
        <span>Brücke</span>
      </button>
      <button type="button" class="touch-btn" :aria-pressed="store.optics.gunMode" @click="setGun(true)">
        <q-icon name="my_location" size="18px" />
        <span>8,8-cm-Geschütz</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.station-3d { position: relative; height: 100%; }
.mode-switch {
  position: absolute;
  top: 108px;
  left: max(12px, var(--safe-left));
  display: flex;
  gap: 4px;
  padding: 4px;
  background: rgba(15, 20, 21, 0.92);
  border: 1px solid var(--brass-dim);
  border-radius: 7px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.65);
  z-index: 12;
}
.mode-switch button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-block-size: 44px;
  padding: 0 16px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 13.5px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  background: transparent;
  color: var(--muted);
  border: none;
  border-radius: 5px;
  cursor: pointer;
  white-space: nowrap;
}
.mode-switch button[aria-pressed="true"] {
  background: linear-gradient(180deg var(--in-oklab), var(--brass-bright), var(--brass));
  color: #141008;
}
</style>
