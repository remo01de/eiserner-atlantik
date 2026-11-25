<script setup>
import { computed } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import { crushDepth, DEPTH } from '../../engine/uboatSpecs.js'

const store = useGameStore()
const crush = computed(() => crushDepth(store.uboat.hullIntegrity))
const MAX = DEPTH.max
const H = 200
const y = (m) => (Math.min(MAX, Math.max(0, m)) / MAX) * H

const presets = [
  { label: '0', m: 0 },
  { label: '12', m: 12 },
  { label: '40', m: 40 },
  { label: '80', m: 80 },
  { label: '120', m: 120 },
  { label: '150', m: 150 },
]

const scale = computed(() => {
  const out = []
  for (let m = 0; m <= MAX; m += 10) out.push({ m, major: m % 50 === 0 })
  return out
})

function onClick(ev) {
  const rect = ev.currentTarget.getBoundingClientRect()
  const svgY = ((ev.clientY - rect.top) / rect.height) * (H + 12) - 6
  const m = Math.round(((svgY / H) * MAX) / 5) * 5
  store.orderDepth(m)
}
</script>

<template>
  <div class="depth">
    <svg :viewBox="`-8 -6 72 ${H + 12}`" @click="onClick">
      <rect x="20" y="0" width="16" :height="H" fill="#0a1118" stroke="var(--line-strong)" />
      <!-- Zonen -->
      <rect x="20" :y="y(DEPTH.periscopeMin)" width="16" :height="y(DEPTH.periscopeMax) - y(DEPTH.periscopeMin)" fill="#1e6f9355" />
      <rect x="20" :y="y(crush)" width="16" :height="H - y(crush)" fill="#ef444433" />
      <rect x="20" y="0" width="16" :height="y(store.uboat.depthMeters)" fill="#38bdf822" />
      <template v-for="s in scale" :key="s.m">
        <line :x1="s.major ? 12 : 15" :y1="y(s.m)" x2="20" :y2="y(s.m)" stroke="#3c5062" />
        <text v-if="s.major" x="10" :y="y(s.m) + 3" text-anchor="end" class="t">{{ s.m }}</text>
      </template>
      <!-- Soll -->
      <polygon :points="`38,${y(store.uboat.targetDepthMeters)} 46,${y(store.uboat.targetDepthMeters) - 4} 46,${y(store.uboat.targetDepthMeters) + 4}`" fill="var(--amber)" />
      <!-- Ist -->
      <line x1="18" :y1="y(store.uboat.depthMeters)" x2="38" :y2="y(store.uboat.depthMeters)" stroke="var(--cyan)" stroke-width="2" />
    </svg>
    <div class="side">
      <div class="label">Tiefe</div>
      <div class="big mono" :class="store.uboat.depthMeters > crush ? 'text-red' : 'text-cyan'">
        {{ Math.round(store.uboat.depthMeters) }}<small> m</small>
      </div>
      <div class="label">Soll <span class="mono text-amber">{{ Math.round(store.uboat.targetDepthMeters) }} m</span></div>
      <div class="presets">
        <button v-for="p in presets" :key="p.m" :class="{ active: store.uboat.targetDepthMeters === p.m }" @click="store.orderDepth(p.m)">{{ p.label }}</button>
      </div>
      <button
        class="scope"
        :class="{ active: store.uboat.periscopeRaised }"
        @click="store.togglePeriscope()"
      >Sehrohr {{ store.uboat.periscopeRaised ? 'ausgefahren' : 'eingefahren' }}</button>
    </div>
  </div>
</template>

<style scoped>
.depth { display: flex; gap: 6px; }
svg { width: 72px; height: 212px; cursor: ns-resize; flex-shrink: 0; }
.t { font-family: var(--font-mono); font-size: 8px; fill: #6b7f92; }
.side { display: flex; flex-direction: column; gap: 4px; flex: 1; }
.big { font-size: 26px; line-height: 1; }
.big small { font-size: 12px; color: var(--muted); }
.presets { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3px; margin-top: 6px; }
button {
  font-family: var(--font-mono);
  font-size: 11px;
  height: 22px;
  background: var(--panel-2);
  color: var(--muted);
  border: 1px solid var(--line);
  border-radius: 2px;
  cursor: pointer;
}
button:hover { color: var(--text); border-color: var(--line-strong); }
button.active { color: var(--bg); background: var(--amber); border-color: var(--amber); }
.scope { margin-top: 4px; font-family: var(--font-label); text-transform: uppercase; letter-spacing: 0.08em; font-size: 11px; }
.scope.active { background: var(--cyan); border-color: var(--cyan); }
</style>
