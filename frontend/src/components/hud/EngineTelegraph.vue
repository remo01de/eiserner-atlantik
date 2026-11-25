<script setup>
import { useGameStore } from '../../stores/gameStore.js'

const store = useGameStore()
</script>

<template>
  <div class="telegraph">
    <div class="head">
      <span class="label">{{ store.isSubmerged || store.uboat.targetDepthMeters > 0 ? 'E-Maschine' : 'Diesel' }}</span>
      <span class="mono speed">
        <span class="text-cyan">{{ store.uboat.speedKnots.toFixed(1) }}</span>
        <small> / {{ store.uboat.targetSpeedKnots.toFixed(1) }} kn</small>
      </span>
    </div>
    <div class="orders">
      <button
        v-for="o in store.telegraphOptions"
        :key="o.key"
        :class="{ active: store.uboat.telegraph === o.key, reverse: o.knots < 0, stop: o.knots === 0 }"
        @click="store.setTelegraph(o.key)"
      >
        <span>{{ o.label }}</span>
        <span class="kn">{{ o.knots }} kn</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.head { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 6px; }
.speed { font-size: 15px; }
.speed small { color: var(--muted); font-size: 11px; }
.orders { display: flex; flex-direction: column; gap: 3px; }
button {
  display: flex;
  justify-content: space-between;
  align-items: center;
  height: 24px;
  padding: 0 10px;
  font-family: var(--font-label);
  font-weight: 500;
  font-size: 13px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  background: var(--panel-2);
  color: var(--muted);
  border: 1px solid var(--line);
  border-left: 3px solid var(--line);
  border-radius: 2px;
  cursor: pointer;
}
button:hover { color: var(--text); }
.kn { font-family: var(--font-mono); font-size: 10px; }
button.stop { border-left-color: #4b5d6e; }
button.reverse { border-left-color: var(--amber-dim); }
button.active { color: var(--text); background: #12354a; border-color: var(--cyan-dim); border-left-color: var(--cyan); }
</style>
