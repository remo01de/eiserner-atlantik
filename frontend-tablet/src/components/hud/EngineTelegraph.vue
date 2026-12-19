<script setup>
import { useGameStore } from '../../stores/gameStore.js'
import { HAPTIC } from '../../utils/haptics.js'

const store = useGameStore()

function order(key) {
  store.setTelegraph(key)
  HAPTIC.detent()
}
</script>

<template>
  <div class="telegraph">
    <div class="head">
      <span class="engine-plate">{{ store.isSubmerged || store.uboat.targetDepthMeters > 0 ? 'E-Maschine' : 'Dieselmaschine' }}</span>
      <span class="mono speed">
        <span class="text-cyan">{{ store.uboat.speedKnots.toFixed(1) }}</span>
        <small> / {{ store.uboat.targetSpeedKnots.toFixed(1) }} kn</small>
      </span>
    </div>
    <div class="orders" role="group" aria-label="Maschinentelegraf">
      <button
        v-for="o in store.telegraphOptions"
        :key="o.key"
        type="button"
        class="touch-btn"
        :class="{ reverse: o.knots < 0, stop: o.knots === 0 }"
        :aria-pressed="store.uboat.telegraph === o.key"
        @click="order(o.key)"
      >
        <span class="ord-name">
          <span class="ptr" aria-hidden="true">{{ store.uboat.telegraph === o.key ? '▸' : '' }}</span>
          {{ o.label }}
        </span>
        <span class="kn">{{ o.knots }} kn</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
  padding: 6px 10px;
  background: var(--bg-deep);
  border: 1px solid var(--line);
  border-radius: 4px;
}
.engine-plate {
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 13px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--brass-bright);
}
.speed { font-size: 15px; }
.speed small { color: var(--muted); font-size: 11.5px; }
.orders {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 5px;
  background: var(--bg-deep);
  border: 1px solid var(--brass-dim);
  border-radius: 5px;
  box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.7);
}
button {
  display: flex;
  justify-content: space-between;
  align-items: center;
  min-block-size: 46px;
  padding: 0 12px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 14px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  background: linear-gradient(180deg var(--in-oklab), var(--panel-2), var(--panel));
  color: var(--text);
  border: 1px solid var(--line);
  border-left: 4px solid var(--line-strong);
  border-radius: 4px;
  cursor: pointer;
}
.ord-name { display: inline-flex; align-items: center; gap: 6px; }
.ptr { width: 11px; display: inline-block; }
button:focus-visible { outline: 2px solid var(--brass-bright); outline-offset: 1px; }
.kn { font-family: var(--font-mono); font-size: 12px; opacity: 0.85; }
button.stop { border-left-color: #7c8582; }
button.reverse { border-left-color: #9e3d35; }
button[aria-pressed="true"] {
  color: #141008;
  background: linear-gradient(180deg var(--in-oklab), var(--brass-bright), var(--brass));
  border-color: var(--brass-bright);
  border-left-color: #fff3d1;
  box-shadow: 0 0 12px rgba(200, 157, 84, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.35);
}
button[aria-pressed="true"] .kn { color: #241b0c; font-weight: 700; }
button.reverse[aria-pressed="true"] {
  color: #fff;
  background: linear-gradient(180deg var(--in-oklab), #d94c40, #99261d);
  border-color: #f07b70;
  border-left-color: #ffd9d4;
}
button.reverse[aria-pressed="true"] .kn { color: #ffdeda; }
</style>
