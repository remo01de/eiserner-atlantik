<script setup>
import { computed } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import { crushDepth, DEPTH } from '../../engine/uboatSpecs.js'

const store = useGameStore()
const crush = computed(() => crushDepth(store.uboat.hullIntegrity))
const waterDepth = computed(() => store.environment.waterDepthMeters ?? 2000)
const underKeel = computed(() => Math.round(store.environment.underKeelMeters ?? 1995))
const shallowLevel = computed(() => store.environment.shallowWarning ?? 'none')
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
    <svg :viewBox="`-8 -6 72 ${H + 12}`" role="img" :aria-label="`Tiefenmesser: ${Math.round(store.uboat.depthMeters)} Meter`" @click="onClick">
      <rect x="19" y="-1" width="18" :height="H + 2" fill="#090c0c" stroke="var(--brass-dim)" stroke-width="1.5" rx="1" />
      <!-- Zonen: Sehrohrtiefe, Zerstörtiefe & Meeresgrund (Atlas-Echolot) -->
      <rect x="20" :y="y(DEPTH.periscopeMin)" width="16" :height="y(DEPTH.periscopeMax) - y(DEPTH.periscopeMin)" fill="rgba(116,196,118,0.38)" />
      <rect x="20" :y="y(crush)" width="16" :height="H - y(crush)" fill="rgba(224,82,70,0.34)" />
      <template v-if="waterDepth <= MAX">
        <rect x="20" :y="y(waterDepth)" width="16" :height="H - y(waterDepth)" fill="rgba(176,128,58,0.42)" />
        <line x1="18" :y1="y(waterDepth)" x2="38" :y2="y(waterDepth)" :stroke="shallowLevel === 'danger' ? '#e05246' : '#d8a956'" stroke-width="2" />
      </template>
      <rect x="20" y="0" width="16" :height="y(store.uboat.depthMeters)" fill="rgba(158,199,166,0.18)" />
      <template v-for="s in scale" :key="s.m">
        <line :x1="s.major ? 11 : 15" :y1="y(s.m)" x2="19" :y2="y(s.m)" :stroke="s.major ? '#a8a290' : '#525b56'" />
        <text v-if="s.major" x="9" :y="y(s.m) + 3" text-anchor="end" class="t">{{ s.m }}</text>
      </template>
      <!-- Soll -->
      <polygon :points="`39,${y(store.uboat.targetDepthMeters)} 47,${y(store.uboat.targetDepthMeters) - 4} 47,${y(store.uboat.targetDepthMeters) + 4}`" fill="var(--amber)" />
      <!-- Ist -->
      <line x1="17" :y1="y(store.uboat.depthMeters)" x2="39" :y2="y(store.uboat.depthMeters)" stroke="var(--cyan)" stroke-width="2.5" />
    </svg>
    <div class="side">
      <div class="dial-readout">
        <div class="label">Tiefe</div>
        <div class="big mono" :class="store.uboat.depthMeters > crush ? 'text-red' : 'text-cyan'">
          {{ Math.round(store.uboat.depthMeters) }}<small> m</small>
        </div>
        <div class="label">Soll <span class="mono text-amber">{{ Math.round(store.uboat.targetDepthMeters) }} m</span></div>
        <div
          class="label echolot"
          :class="shallowLevel === 'danger' ? 'text-red' : shallowLevel === 'warn' ? 'text-amber' : ''"
          :title="waterDepth >= 500 ? 'Atlas-Echolot: Tiefsee (> 500 m)' : `Atlas-Echolot: Wassertiefe ${waterDepth} m, Wasser unter dem Kiel ${underKeel} m`"
        >
          Lot
          <span class="mono">{{ waterDepth >= 500 ? '>500 m' : `${waterDepth} m` }}</span>
          <template v-if="waterDepth < 500"> · Kiel <span class="mono">{{ underKeel }} m</span></template>
        </div>
      </div>
      <div class="presets" role="group" aria-label="Tiefen-Vorwahl">
        <button
          v-for="p in presets"
          :key="p.m"
          type="button"
          :aria-label="`Tiefe ${p.m} Meter`"
          :aria-pressed="store.uboat.targetDepthMeters === p.m"
          @click="store.orderDepth(p.m)"
        >{{ p.label }}</button>
      </div>
      <button
        type="button"
        class="scope"
        :aria-pressed="store.uboat.periscopeRaised"
        @click="store.togglePeriscope()"
      >Sehrohr {{ store.uboat.periscopeRaised ? 'ausgefahren' : 'eingefahren' }}</button>
    </div>
  </div>
</template>

<style scoped>
.depth { display: flex; gap: 8px; }
svg { width: 72px; height: 212px; cursor: ns-resize; flex-shrink: 0; }
.t { font-family: var(--font-mono); font-size: 8px; fill: var(--muted); }
.side { display: flex; flex-direction: column; gap: 5px; flex: 1; }
.dial-readout {
  padding: 6px 8px;
  background: var(--bg-deep);
  border: 1px solid var(--line);
  border-radius: 2px;
  box-shadow: inset 0 1px 4px rgba(0, 0, 0, 0.7);
}
.big { font-size: 26px; line-height: 1.05; margin: 2px 0; }
.big small { font-size: 12px; color: var(--muted); }
.echolot { margin-top: 3px; padding-top: 3px; border-top: 1px solid var(--line); font-size: 9.5px; }
.presets { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3px; margin-top: 4px; }
button {
  font-family: var(--font-mono);
  font-size: 11px;
  min-block-size: 24px;
  background: linear-gradient(180deg var(--in-oklab), var(--panel-2), var(--panel));
  color: var(--muted);
  border: 1px solid var(--line);
  border-radius: 2px;
  cursor: pointer;
}
@media (hover: hover) {
  button:hover { color: var(--text); border-color: var(--brass-dim); }
}
button:focus-visible { outline: 2px solid var(--brass-bright); outline-offset: 1px; }
button[aria-pressed="true"] {
  color: #141008;
  font-weight: 700;
  background: linear-gradient(180deg var(--in-oklab), var(--brass-bright), var(--brass));
  border-color: var(--brass-bright);
}
.scope {
  margin-top: 4px;
  min-block-size: 28px;
  font-family: var(--font-label);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  font-size: 11px;
}
.scope[aria-pressed="true"] {
  color: #0b140d;
  background: linear-gradient(180deg var(--in-oklab), var(--cyan), var(--cyan-dim));
  border-color: var(--cyan);
}
</style>
