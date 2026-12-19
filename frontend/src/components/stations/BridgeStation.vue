<script setup>
import { onBeforeUnmount, onMounted } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import OpticView from '../optics/OpticView.vue'

// F2: Brücke mit Fernglas – oder das Visier des 8,8-cm-Deckgeschützes (Taste G)
const store = useGameStore()

function onKey(ev) {
  if (ev.target instanceof HTMLInputElement) return
  if (ev.key === 'g' || ev.key === 'G') store.optics.gunMode = !store.optics.gunMode
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="station-3d">
    <OpticView :key="store.optics.gunMode ? 'gun' : 'bridge'" :mode="store.optics.gunMode ? 'gun' : 'bridge'" />
    <div class="mode-switch">
      <button :class="{ on: !store.optics.gunMode }" @click="store.optics.gunMode = false">Brücke</button>
      <button :class="{ on: store.optics.gunMode }" @click="store.optics.gunMode = true">Geschütz (G)</button>
    </div>
  </div>
</template>

<style scoped>
.station-3d { position: relative; height: 100%; }
.mode-switch {
  position: absolute; bottom: 12px; left: 50%; transform: translateX(-50%); display: flex; gap: 2px;
  padding: 3px; background: rgba(18, 23, 24, 0.92); border: 1px solid var(--brass-dim); border-radius: 3px;
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.65);
}
.mode-switch button {
  height: 26px; padding: 0 14px; font-family: var(--font-label); font-weight: 700; font-size: 12px; letter-spacing: 0.1em;
  text-transform: uppercase; background: transparent; color: var(--muted); border: none; border-radius: 2px; cursor: pointer;
}
.mode-switch button:hover { color: var(--text); }
.mode-switch button.on { background: linear-gradient(180deg var(--in-oklab), var(--brass-bright), var(--brass)); color: #141008; }
</style>
