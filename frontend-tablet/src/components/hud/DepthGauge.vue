<script setup>
import { computed } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import { crushDepth, DEPTH } from '../../engine/uboatSpecs.js'
import { HAPTIC } from '../../utils/haptics.js'

const store = useGameStore()
const crush = computed(() => crushDepth(store.uboat.hullIntegrity))
const waterDepth = computed(() => store.environment.waterDepthMeters ?? 2000)
const underKeel = computed(() => Math.round(store.environment.underKeelMeters ?? 1995))
const shallowLevel = computed(() => store.environment.shallowWarning ?? 'none')
const MAX = DEPTH.max
const H = 220
const y = (m) => (Math.min(MAX, Math.max(0, m)) / MAX) * H

const presets = [
  { label: '0 m', sub: 'Auf', m: 0 },
  { label: '12 m', sub: 'Sehrohr', m: 12 },
  { label: '40 m', sub: 'Alarm', m: 40 },
  { label: '80 m', sub: 'Tief', m: 80 },
  { label: '120 m', sub: 'Tief', m: 120 },
  { label: '150 m', sub: 'Max', m: 150 },
]

const scale = computed(() => {
  const out = []
  for (let m = 0; m <= MAX; m += 10) out.push({ m, major: m % 50 === 0 })
  return out
})

let dragging = false
let lastDepth = null

function updateFromPointer(ev) {
  const rect = ev.currentTarget.getBoundingClientRect()
  const svgY = ((ev.clientY - rect.top) / rect.height) * (H + 14) - 7
  const m = Math.max(0, Math.min(MAX, Math.round(((svgY / H) * MAX) / 5) * 5))
  if (m !== lastDepth) {
    lastDepth = m
    store.orderDepth(m)
  }
}

function onPointerDown(ev) {
  dragging = true
  lastDepth = null
  ev.currentTarget.setPointerCapture(ev.pointerId)
  updateFromPointer(ev)
  HAPTIC.tap()
}
function onPointerMove(ev) {
  if (!dragging) return
  updateFromPointer(ev)
}
function onPointerUp() {
  dragging = false
}

function pickDepth(m) {
  store.orderDepth(m)
  HAPTIC.detent()
}
function toggleScope() {
  store.togglePeriscope()
  HAPTIC.detent()
}
</script>

<template>
  <div class="depth">
    <svg
      :viewBox="`-8 -7 76 ${H + 14}`"
      role="img"
      :aria-label="`Tiefenmesser: ${Math.round(store.uboat.depthMeters)} Meter`"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
    >
      <rect x="19" y="-1" width="22" :height="H + 2" fill="#090c0c" stroke="var(--brass-dim)" stroke-width="1.5" rx="2" />
      <rect x="20" :y="y(DEPTH.periscopeMin)" width="20" :height="y(DEPTH.periscopeMax) - y(DEPTH.periscopeMin)" fill="rgba(116,196,118,0.4)" />
      <rect x="20" :y="y(crush)" width="20" :height="H - y(crush)" fill="rgba(224,82,70,0.35)" />
      <template v-if="waterDepth <= MAX">
        <rect x="20" :y="y(waterDepth)" width="20" :height="H - y(waterDepth)" fill="rgba(176,128,58,0.45)" />
        <line x1="18" :y1="y(waterDepth)" x2="42" :y2="y(waterDepth)" :stroke="shallowLevel === 'danger' ? '#e05246' : '#d8a956'" stroke-width="2.5" />
      </template>
      <rect x="20" y="0" width="20" :height="y(store.uboat.depthMeters)" fill="rgba(158,199,166,0.22)" />
      <template v-for="s in scale" :key="s.m">
        <line :x1="s.major ? 10 : 15" :y1="y(s.m)" x2="19" :y2="y(s.m)" :stroke="s.major ? '#a8a290' : '#525b56'" />
        <text v-if="s.major" x="8" :y="y(s.m) + 3.5" text-anchor="end" class="t">{{ s.m }}</text>
      </template>
      <!-- Soll-Griff -->
      <polygon :points="`42,${y(store.uboat.targetDepthMeters)} 55,${y(store.uboat.targetDepthMeters) - 7} 55,${y(store.uboat.targetDepthMeters) + 7}`" fill="var(--amber)" />
      <!-- Ist-Linie -->
      <line x1="17" :y1="y(store.uboat.depthMeters)" x2="43" :y2="y(store.uboat.depthMeters)" stroke="var(--cyan)" stroke-width="3" />
    </svg>

    <div class="side">
      <div class="dial-readout">
        <div class="readout-row">
          <div>
            <div class="label">Tiefe</div>
            <div class="big mono" :class="store.uboat.depthMeters > crush ? 'text-red' : 'text-cyan'">
              {{ Math.round(store.uboat.depthMeters) }}<small> m</small>
            </div>
          </div>
          <div class="soll-box">
            <div class="label">Soll</div>
            <div class="mono text-amber soll-val">{{ Math.round(store.uboat.targetDepthMeters) }} m</div>
          </div>
        </div>
        <div
          class="label echolot"
          :class="shallowLevel === 'danger' ? 'text-red' : shallowLevel === 'warn' ? 'text-amber' : ''"
        >
          Echolot <span class="mono">{{ waterDepth >= 500 ? '>500 m' : `${waterDepth} m` }}</span>
          <template v-if="waterDepth < 500"> · Kiel <span class="mono">{{ underKeel }} m</span></template>
        </div>
      </div>

      <div class="presets" role="group" aria-label="Tiefen-Vorwahl">
        <button
          v-for="p in presets"
          :key="p.m"
          type="button"
          class="touch-btn"
          :aria-pressed="store.uboat.targetDepthMeters === p.m"
          @click="pickDepth(p.m)"
        >
          <span class="p-val">{{ p.label }}</span>
          <span class="p-sub">{{ p.sub }}</span>
        </button>
      </div>

      <button
        type="button"
        class="scope touch-btn"
        :aria-pressed="store.uboat.periscopeRaised"
        @click="toggleScope"
      >
        <q-icon :name="store.uboat.periscopeRaised ? 'visibility' : 'visibility_off'" size="18px" />
        <span>Sehrohr {{ store.uboat.periscopeRaised ? 'ausgefahren' : 'eingefahren' }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.depth { display: flex; gap: 10px; align-items: stretch; }
svg {
  width: 82px;
  height: 244px;
  cursor: ns-resize;
  touch-action: none;
  flex-shrink: 0;
}
.t { font-family: var(--font-mono); font-size: 9px; fill: var(--muted); pointer-events: none; }
.side { display: flex; flex-direction: column; gap: 8px; flex: 1; min-width: 0; }
.dial-readout {
  padding: 8px 10px;
  background: var(--bg-deep);
  border: 1px solid var(--line);
  border-radius: 4px;
  box-shadow: inset 0 1px 4px rgba(0, 0, 0, 0.7);
}
.readout-row { display: flex; justify-content: space-between; align-items: baseline; }
.big { font-size: 28px; line-height: 1.05; }
.big small { font-size: 13px; color: var(--muted); }
.soll-box { text-align: right; }
.soll-val { font-size: 18px; }
.echolot { margin-top: 5px; padding-top: 5px; border-top: 1px solid var(--line); font-size: 10.5px; }
.presets { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.presets button {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-block-size: 48px;
  padding: 4px 2px;
  background: linear-gradient(180deg var(--in-oklab), var(--panel-2), var(--panel));
  color: var(--text);
  border: 1px solid var(--line-strong);
  border-radius: 4px;
  cursor: pointer;
}
.p-val { font-family: var(--font-mono); font-size: 13px; font-weight: 600; }
.p-sub { font-family: var(--font-label); font-size: 10px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
.presets button[aria-pressed="true"] {
  color: #141008;
  background: linear-gradient(180deg var(--in-oklab), var(--brass-bright), var(--brass));
  border-color: var(--brass-bright);
}
.presets button[aria-pressed="true"] .p-sub { color: #2b210e; }

.scope {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-block-size: 48px;
  padding: 0 10px;
  font-family: var(--font-label);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  font-size: 13px;
  background: linear-gradient(180deg var(--in-oklab), var(--panel-2), var(--panel));
  color: var(--text);
  border: 1px solid var(--line-strong);
  border-radius: 4px;
  cursor: pointer;
}
.scope[aria-pressed="true"] {
  color: #0b140d;
  background: linear-gradient(180deg var(--in-oklab), var(--cyan), var(--cyan-dim));
  border-color: var(--cyan);
}
</style>
