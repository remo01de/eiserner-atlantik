<script setup>
import { computed } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import { formatCourse } from '../../utils/format.js'

const store = useGameStore()
const R = 68
const C = 84

const ticks = computed(() => {
  const out = []
  for (let a = 0; a < 360; a += 5) {
    const major = a % 30 === 0
    const len = major ? 9 : a % 10 === 0 ? 5 : 3
    const rad = ((a - 90) * Math.PI) / 180
    out.push({
      a,
      major,
      x1: C + Math.cos(rad) * R,
      y1: C + Math.sin(rad) * R,
      x2: C + Math.cos(rad) * (R - len),
      y2: C + Math.sin(rad) * (R - len),
      tx: C + Math.cos(rad) * (R - 19),
      ty: C + Math.sin(rad) * (R - 19),
    })
  }
  return out
})

const labels = { 0: 'N', 90: 'O', 180: 'S', 270: 'W' }

function onClick(ev) {
  const rect = ev.currentTarget.getBoundingClientRect()
  const x = ((ev.clientX - rect.left) / rect.width) * 168 - C
  const y = ((ev.clientY - rect.top) / rect.height) * 168 - C
  const deg = (Math.atan2(x, -y) * 180) / Math.PI
  store.setHeading(Math.round(deg))
}

function nudge(d) {
  store.setHeading(Math.round(store.uboat.targetHeading + d))
}
</script>

<template>
  <div class="compass">
    <svg viewBox="0 0 168 168" role="img" :aria-label="`Kreiselkompass: Kurs ${formatCourse(store.uboat.heading)}, Soll ${formatCourse(store.uboat.targetHeading)}`" @click="onClick">
      <defs>
        <linearGradient id="compassBrass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#e0ba70" />
          <stop offset="45%" stop-color="#8a682e" />
          <stop offset="100%" stop-color="#473415" />
        </linearGradient>
        <radialGradient id="compassFace" cx="50%" cy="46%" r="54%">
          <stop offset="0%" stop-color="#191e1c" />
          <stop offset="100%" stop-color="#090c0c" />
        </radialGradient>
      </defs>
      <!-- Messing-Gehäusering -->
      <circle :cx="C" :cy="C" :r="R + 11" fill="#111516" stroke="url(#compassBrass)" stroke-width="5" />
      <circle :cx="C" :cy="C" :r="R + 4" fill="url(#compassFace)" stroke="#504124" stroke-width="1.2" />
      <circle :cx="C" :cy="C" :r="R - 27" fill="none" stroke="rgba(200,157,84,0.16)" stroke-width="1" />
      <line
        v-for="t in ticks" :key="t.a"
        :x1="t.x1" :y1="t.y1" :x2="t.x2" :y2="t.y2"
        :stroke="t.major ? '#cfc6b0' : '#586058'" :stroke-width="t.major ? 1.5 : 1"
      />
      <template v-for="t in ticks" :key="'l' + t.a">
        <text
          v-if="t.major" :x="t.tx" :y="t.ty + 3.5"
          text-anchor="middle" class="dial-text" :class="{ cardinal: labels[t.a], north: t.a === 0 }"
        >{{ labels[t.a] ?? t.a / 10 }}</text>
      </template>
      <!-- Sollkurs-Marke (Messing) -->
      <g :transform="`rotate(${store.uboat.targetHeading} ${C} ${C})`">
        <polygon :points="`${C},${C - R - 2} ${C - 5.5},${C - R - 10.5} ${C + 5.5},${C - R - 10.5}`" fill="var(--amber)" stroke="#1b1408" stroke-width="0.8" />
      </g>
      <!-- Istkurs-Nadel (Radium/Messing) -->
      <g :transform="`rotate(${store.uboat.heading} ${C} ${C})`" class="needle">
        <line :x1="C" :y1="C + 18" :x2="C" :y2="C - R + 12" stroke="var(--cyan)" stroke-width="2.2" />
        <polygon :points="`${C},${C - R + 5} ${C - 5},${C - R + 17} ${C + 5},${C - R + 17}`" fill="var(--cyan)" />
        <polygon :points="`${C},${C + 22} ${C - 3},${C + 14} ${C + 3},${C + 14}`" fill="#6e5a33" />
      </g>
      <!-- Messing-Mittelkappe & Glasreflex -->
      <circle :cx="C" :cy="C" r="5" fill="url(#compassBrass)" stroke="#1a1409" stroke-width="1" />
      <path :d="`M ${C - R + 10} ${C - 18} A ${R - 4} ${R - 4} 0 0 1 ${C + R - 10} ${C - 18}`" fill="none" stroke="rgba(255,245,220,0.08)" stroke-width="6" stroke-linecap="round" />
    </svg>
    <div class="readout">
      <q-btn flat dense size="sm" icon="chevron_left" aria-label="Kurs 10 Grad Backbord" @click="nudge(-10)"><q-tooltip>−10° Bb</q-tooltip></q-btn>
      <div class="vals">
        <div><span class="label">Kurs</span> <span class="mono text-cyan">{{ formatCourse(store.uboat.heading) }}</span></div>
        <div><span class="label">Soll</span> <span class="mono text-amber">{{ formatCourse(store.uboat.targetHeading) }}</span></div>
      </div>
      <q-btn flat dense size="sm" icon="chevron_right" aria-label="Kurs 10 Grad Steuerbord" @click="nudge(10)"><q-tooltip>+10° Stb</q-tooltip></q-btn>
    </div>
  </div>
</template>

<style scoped>
.compass { display: flex; flex-direction: column; align-items: center; }
svg { width: 158px; height: 158px; cursor: crosshair; filter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.65)); }
.dial-text { font-family: var(--font-mono); font-size: 9px; fill: #9c9a8b; }
.dial-text.cardinal { font-family: var(--font-label); font-weight: 700; font-size: 12.5px; fill: #ebe3cf; }
.dial-text.north { fill: var(--red); }
.needle { transition: transform 0.15s linear; }
.readout {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 4px;
  padding: 2px 6px;
  background: var(--bg-deep);
  border: 1px solid var(--line);
  border-radius: 2px;
}
.vals { display: flex; gap: 12px; font-size: 12.5px; }
.vals .label { font-size: 9.5px; }
</style>
