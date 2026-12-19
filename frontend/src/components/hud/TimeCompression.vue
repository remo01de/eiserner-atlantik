<script setup>
import { useGameStore, TIME_SCALES } from '../../stores/gameStore.js'

const store = useGameStore()
</script>

<template>
  <div class="tc" role="group" aria-label="Zeitraffer">
    <button
      v-for="s in TIME_SCALES"
      :key="s"
      type="button"
      :class="{ pause: s === 0 }"
      :aria-pressed="store.campaign.timeScale === s"
      :aria-label="s === 0 ? 'Pause' : `Zeitraffer ${s}-fach`"
      :title="s === 0 ? 'Pause' : `Zeitraffer ${s}x`"
      @click="store.setTimeScale(s)"
    >
      <q-icon v-if="s === 0" name="pause" size="13px" aria-hidden="true" />
      <template v-else>{{ s }}x</template>
    </button>
  </div>
</template>

<style scoped>
.tc {
  display: flex;
  gap: 2px;
  padding: 2px;
  background: var(--bg-deep);
  border: 1px solid var(--line);
  border-radius: 2px;
  box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.7);
}
button {
  font-family: var(--font-mono);
  font-size: 10.5px;
  min-inline-size: 30px;
  min-block-size: 24px;
  padding: 0 4px;
  background: linear-gradient(180deg var(--in-oklab), var(--panel-2), var(--panel));
  color: var(--muted);
  border: 1px solid var(--line);
  border-radius: 1px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-shadow: inset 0 1px 0 var(--bevel-light);
}
@media (hover: hover) {
  button:hover { color: var(--text); border-color: var(--brass-dim); }
}
button:focus-visible { outline: 2px solid var(--brass-bright); outline-offset: 2px; }
button[aria-pressed="true"] {
  color: #111;
  background: linear-gradient(180deg var(--in-oklab), var(--brass-bright), var(--brass));
  border-color: var(--brass-bright);
  font-weight: 700;
  box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.35), 0 0 8px rgba(200, 157, 84, 0.3);
}
button.pause[aria-pressed="true"] {
  background: linear-gradient(180deg var(--in-oklab), #ef6c5d, var(--red));
  border-color: #f3887b;
  color: #fff;
}
</style>
