<script setup>
import { computed, onBeforeUnmount } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import { formatCourse } from '../../utils/format.js'
import { HAPTIC } from '../../utils/haptics.js'

const store = useGameStore()
const R = 82
const C = 100

const ticks = computed(() => {
  const out = []
  for (let a = 0; a < 360; a += 5) {
    const major = a % 30 === 0
    const len = major ? 11 : a % 10 === 0 ? 6 : 3.5
    const rad = ((a - 90) * Math.PI) / 180
    out.push({
      a,
      major,
      x1: C + Math.cos(rad) * R,
      y1: C + Math.sin(rad) * R,
      x2: C + Math.cos(rad) * (R - len),
      y2: C + Math.sin(rad) * (R - len),
      tx: C + Math.cos(rad) * (R - 22),
      ty: C + Math.sin(rad) * (R - 22),
    })
  }
  return out
})

const labels = { 0: 'N', 90: 'O', 180: 'S', 270: 'W' }

// Ziehen auf dem Kompassring zum stufenlosen Steuern per Finger
let dragging = false
let lastHeading = null

function updateFromPointer(ev) {
  const rect = ev.currentTarget.getBoundingClientRect()
  const x = ((ev.clientX - rect.left) / rect.width) * 200 - C
  const y = ((ev.clientY - rect.top) / rect.height) * 200 - C
  if (Math.hypot(x, y) < 12) return
  const deg = (Math.atan2(x, -y) * 180) / Math.PI
  const rounded = Math.round(deg)
  if (rounded !== lastHeading) {
    lastHeading = rounded
    store.setHeading(rounded)
  }
}

function onPointerDown(ev) {
  dragging = true
  lastHeading = null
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

// Gedrückthalten auf den Kurs-Tasten für schnelles Nachregeln
let holdTimer = null
let holdInterval = null
function stopHold() {
  clearTimeout(holdTimer)
  clearInterval(holdInterval)
  holdTimer = null
  holdInterval = null
}
function nudge(d) {
  store.setHeading(Math.round(store.uboat.targetHeading + d))
  HAPTIC.tap()
}
function startHold(d) {
  nudge(d)
  stopHold()
  holdTimer = setTimeout(() => {
    holdInterval = setInterval(() => nudge(d), 90)
  }, 360)
}
onBeforeUnmount(stopHold)
</script>

<template>
  <div class="compass">
    <svg
      viewBox="0 0 200 200"
      role="img"
      :aria-label="`Kreiselkompass: Kurs ${formatCourse(store.uboat.heading)}, Soll ${formatCourse(store.uboat.targetHeading)}`"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
    >
      <defs>
        <linearGradient id="compassBrassV2" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#e0ba70" />
          <stop offset="45%" stop-color="#8a682e" />
          <stop offset="100%" stop-color="#473415" />
        </linearGradient>
        <radialGradient id="compassFaceV2" cx="50%" cy="46%" r="54%">
          <stop offset="0%" stop-color="#191e1c" />
          <stop offset="100%" stop-color="#090c0c" />
        </radialGradient>
      </defs>
      <circle :cx="C" :cy="C" :r="R + 13" fill="#111516" stroke="url(#compassBrassV2)" stroke-width="5.5" />
      <circle :cx="C" :cy="C" :r="R + 4" fill="url(#compassFaceV2)" stroke="#504124" stroke-width="1.2" />
      <circle :cx="C" :cy="C" :r="R - 31" fill="none" stroke="rgba(200,157,84,0.18)" stroke-width="1" />
      <line
        v-for="t in ticks"
        :key="t.a"
        :x1="t.x1" :y1="t.y1" :x2="t.x2" :y2="t.y2"
        :stroke="t.major ? '#cfc6b0' : '#586058'"
        :stroke-width="t.major ? 1.6 : 1"
      />
      <template v-for="t in ticks" :key="'l' + t.a">
        <text
          v-if="t.major"
          :x="t.tx"
          :y="t.ty + 4"
          text-anchor="middle"
          class="dial-text"
          :class="{ cardinal: labels[t.a], north: t.a === 0 }"
        >{{ labels[t.a] ?? t.a / 10 }}</text>
      </template>
      <!-- Sollkurs-Marke (großer Finger-Griff) -->
      <g :transform="`rotate(${store.uboat.targetHeading} ${C} ${C})`">
        <polygon :points="`${C},${C - R - 1} ${C - 8},${C - R - 13} ${C + 8},${C - R - 13}`" fill="var(--amber)" stroke="#1b1408" stroke-width="1" />
      </g>
      <!-- Istkurs-Nadel -->
      <g :transform="`rotate(${store.uboat.heading} ${C} ${C})`" class="needle">
        <line :x1="C" :y1="C + 20" :x2="C" :y2="C - R + 14" stroke="var(--cyan)" stroke-width="2.6" />
        <polygon :points="`${C},${C - R + 5} ${C - 6},${C - R + 19} ${C + 6},${C - R + 19}`" fill="var(--cyan)" />
        <polygon :points="`${C},${C + 25} ${C - 3.5},${C + 15} ${C + 3.5},${C + 15}`" fill="#6e5a33" />
      </g>
      <circle :cx="C" :cy="C" r="6" fill="url(#compassBrassV2)" stroke="#1a1409" stroke-width="1" />
    </svg>

    <div class="vals">
      <div><span class="label">Ist</span> <span class="mono text-cyan">{{ formatCourse(store.uboat.heading) }}</span></div>
      <div><span class="label">Soll</span> <span class="mono text-amber">{{ formatCourse(store.uboat.targetHeading) }}</span></div>
    </div>

    <div class="nudge-grid" role="group" aria-label="Kurs fein steuern">
      <button type="button" class="touch-btn" @pointerdown.prevent="startHold(-30)" @pointerup="stopHold" @pointerleave="stopHold" @pointercancel="stopHold">−30°</button>
      <button type="button" class="touch-btn" @pointerdown.prevent="startHold(-10)" @pointerup="stopHold" @pointerleave="stopHold" @pointercancel="stopHold">−10°</button>
      <button type="button" class="touch-btn" @pointerdown.prevent="startHold(-1)" @pointerup="stopHold" @pointerleave="stopHold" @pointercancel="stopHold">−1°</button>
      <button type="button" class="touch-btn" @pointerdown.prevent="startHold(1)" @pointerup="stopHold" @pointerleave="stopHold" @pointercancel="stopHold">+1°</button>
      <button type="button" class="touch-btn" @pointerdown.prevent="startHold(10)" @pointerup="stopHold" @pointerleave="stopHold" @pointercancel="stopHold">+10°</button>
      <button type="button" class="touch-btn" @pointerdown.prevent="startHold(30)" @pointerup="stopHold" @pointerleave="stopHold" @pointercancel="stopHold">+30°</button>
    </div>
  </div>
</template>

<style scoped>
.compass { display: flex; flex-direction: column; align-items: center; gap: 8px; }
svg {
  width: 192px;
  height: 192px;
  cursor: pointer;
  touch-action: none;
  filter: drop-shadow(0 4px 10px rgba(0, 0, 0, 0.65));
}
.dial-text { font-family: var(--font-mono); font-size: 10px; fill: #9c9a8b; pointer-events: none; }
.dial-text.cardinal { font-family: var(--font-label); font-weight: 700; font-size: 14px; fill: #ebe3cf; }
.dial-text.north { fill: var(--red); }
.needle { transition: transform 0.12s linear; pointer-events: none; }
.vals {
  width: 100%;
  display: flex;
  justify-content: space-around;
  padding: 6px 10px;
  background: var(--bg-deep);
  border: 1px solid var(--line);
  border-radius: 4px;
  font-size: 15px;
}
.vals .label { margin-right: 4px; }
.nudge-grid {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 4px;
}
.nudge-grid button {
  min-block-size: 44px;
  padding: 0 2px;
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
  background: linear-gradient(180deg var(--in-oklab), var(--panel-2), var(--panel));
  border: 1px solid var(--line-strong);
  border-radius: 4px;
  cursor: pointer;
}
</style>
