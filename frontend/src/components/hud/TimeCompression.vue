<script setup>
import { useGameStore, TIME_SCALES } from '../../stores/gameStore.js'

const store = useGameStore()
</script>

<template>
  <div class="tc">
    <button
      v-for="s in TIME_SCALES"
      :key="s"
      :class="{ active: store.campaign.timeScale === s, pause: s === 0 }"
      :title="s === 0 ? 'Pause' : `Zeitraffer ${s}x`"
      @click="store.setTimeScale(s)"
    >
      <q-icon v-if="s === 0" name="pause" size="14px" />
      <template v-else>{{ s }}x</template>
    </button>
  </div>
</template>

<style scoped>
.tc { display: flex; gap: 2px; }
button {
  font-family: var(--font-mono);
  font-size: 11px;
  min-width: 38px;
  height: 20px;
  background: var(--panel-2);
  color: var(--muted);
  border: 1px solid var(--line);
  border-radius: 2px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
button:hover { color: var(--text); border-color: var(--line-strong); }
button.active { color: var(--bg); background: var(--cyan); border-color: var(--cyan); }
button.pause.active { background: var(--amber); border-color: var(--amber); }
</style>
