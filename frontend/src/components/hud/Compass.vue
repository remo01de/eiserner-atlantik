<script setup>
import { computed } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import { formatCourse } from '../../utils/format.js'

const store = useGameStore()
const R = 70
const C = 80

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
  const x = ((ev.clientX - rect.left) / rect.width) * 160 - C
  const y = ((ev.clientY - rect.top) / rect.height) * 160 - C
  const deg = (Math.atan2(x, -y) * 180) / Math.PI
  store.setHeading(Math.round(deg))
}

function nudge(d) {
  store.setHeading(Math.round(store.uboat.targetHeading + d))
}
</script>

<template>
  <div class="compass">
    <svg viewBox="0 0 160 160" @click="onClick">
      <circle :cx="C" :cy="C" :r="R + 4" fill="#0a1118" stroke="var(--line-strong)" />
      <line
        v-for="t in ticks" :key="t.a"
        :x1="t.x1" :y1="t.y1" :x2="t.x2" :y2="t.y2"
        :stroke="t.major ? '#8fa3b6' : '#3c5062'" :stroke-width="t.major ? 1.4 : 1"
      />
      <template v-for="t in ticks" :key="'l' + t.a">
        <text
          v-if="t.major" :x="t.tx" :y="t.ty + 3.5"
          text-anchor="middle" class="dial-text" :class="{ cardinal: labels[t.a] }"
        >{{ labels[t.a] ?? t.a / 10 }}</text>
      </template>
      <!-- Sollkurs -->
      <g :transform="`rotate(${store.uboat.targetHeading} ${C} ${C})`">
        <polygon :points="`${C},${C - R - 3} ${C - 5},${C - R - 11} ${C + 5},${C - R - 11}`" fill="var(--amber)" />
      </g>
      <!-- Istkurs -->
      <g :transform="`rotate(${store.uboat.heading} ${C} ${C})`" class="needle">
        <line :x1="C" :y1="C + 14" :x2="C" :y2="C - R + 12" stroke="var(--cyan)" stroke-width="2" />
        <polygon :points="`${C},${C - R + 6} ${C - 5},${C - R + 16} ${C + 5},${C - R + 16}`" fill="var(--cyan)" />
      </g>
      <circle :cx="C" :cy="C" r="3.5" fill="var(--cyan)" />
    </svg>
    <div class="readout">
      <q-btn flat dense size="sm" icon="chevron_left" @click="nudge(-10)"><q-tooltip>−10°</q-tooltip></q-btn>
      <div class="vals">
        <div><span class="label">Kurs</span> <span class="mono text-cyan">{{ formatCourse(store.uboat.heading) }}</span></div>
        <div><span class="label">Soll</span> <span class="mono text-amber">{{ formatCourse(store.uboat.targetHeading) }}</span></div>
      </div>
      <q-btn flat dense size="sm" icon="chevron_right" @click="nudge(10)"><q-tooltip>+10°</q-tooltip></q-btn>
    </div>
  </div>
</template>

<style scoped>
.compass { display: flex; flex-direction: column; align-items: center; }
svg { width: 150px; height: 150px; cursor: crosshair; }
.dial-text { font-family: var(--font-mono); font-size: 9px; fill: #6b7f92; }
.dial-text.cardinal { font-family: var(--font-label); font-weight: 700; font-size: 12px; fill: var(--text); }
.needle { transition: transform 0.15s linear; }
.readout { display: flex; align-items: center; gap: 4px; margin-top: 2px; }
.vals { display: flex; gap: 12px; font-size: 13px; }
.vals .label { font-size: 10px; }
</style>
