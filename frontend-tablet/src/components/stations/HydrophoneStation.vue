<script setup>
import { computed, inject, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import { acousticSources, beamReading, groupAcousticSources, ownNoise, recentPings } from '../../engine/acoustics.js'
import { tdcTakeOptics } from '../../engine/TorpedoSystem.js'
import { HYDROPHONE, DEPTH } from '../../engine/uboatSpecs.js'
import { normalize180, normalize360 } from '../../utils/geo.js'
import { formatCourse } from '../../utils/format.js'
import { HAPTIC } from '../../utils/haptics.js'

const store = useGameStore()
const audio = inject('audio')
const listenRel = computed({
  get: () => store.optics.hydrophoneYaw ?? 0,
  set: (v) => { store.optics.hydrophoneYaw = normalize180(v) },
})
const waterfall = ref(null)
const reading = ref({ level: 0, source: null, count: 0 })
const sources = ref([])
const groupedSources = ref([])
const pingAlert = ref(null)

const R = 144
const C = 170
const ROW_INTERVAL_MS = 4000
const W = 720
const H = 300

const submerged = computed(() => store.uboat.depthMeters > DEPTH.surfaceMax)
const tooFast = computed(() => Math.abs(store.uboat.speedKnots) > HYDROPHONE.maxOwnSpeed)
const active = computed(() => submerged.value && !tooFast.value)
const listenTrue = computed(() => normalize360(store.uboat.heading + listenRel.value))

function point(rel, r) {
  const a = ((rel - 90) * Math.PI) / 180
  return { x: C + Math.cos(a) * r, y: C + Math.sin(a) * r }
}
const ticks = Array.from({ length: 36 }, (_, i) => i * 10)

const classification = computed(() => {
  const s = reading.value.source
  if (!s) return null
  const trend = s.rangeRate < -2 ? 'kommt näher' : s.rangeRate > 2 ? 'entfernt sich' : 'gleichbleibend'
  const strength = s.level > 0.25 ? 'laut' : s.level > 0.08 ? 'deutlich' : 'schwach'
  const rpm = s.kind === 'torpedo' || s.kind === 'sinking' ? null : Math.round(s.rpmHz * 60)
  return { label: s.label, trend, strength, rpm, kind: s.kind, bearing: s.bearing, count: reading.value.count ?? 1 }
})

let ctx = null
let lastRowMs = null
const colorLut = (() => {
  const lut = new Uint8ClampedArray(256 * 3)
  for (let i = 0; i < 256; i++) {
    const v = i / 255
    lut[i * 3] = Math.min(255, 11 + v * v * 280 + v * 65)
    lut[i * 3 + 1] = Math.min(255, 16 + v * 225)
    lut[i * 3 + 2] = Math.min(255, 14 + v * 105)
  }
  return lut
})()

function drawRow(srcs, pings) {
  if (!ctx) return
  ctx.drawImage(waterfall.value, 0, 0, W, H - 1, 0, 1, W, H - 1)
  const row = ctx.createImageData(W, 1)
  const noise = active.value ? 0.05 : 0.015
  const self = !submerged.value || active.value ? 0 : Math.min(0.28, ownNoise(store) * 0.22)
  for (let x = 0; x < W; x++) {
    const b = x / 2
    let v = noise * Math.random() + self * (0.6 + Math.random() * 0.4)
    if (active.value) {
      for (const s of srcs) {
        const off = normalize180(s.bearing - b) / 2.5
        v += s.level * 1.6 * Math.exp(-off * off) * (0.75 + Math.random() * 0.5)
      }
      for (const p of pings) {
        const off = normalize180(p.bearing - b) / 1.2
        v += 0.9 * Math.exp(-off * off)
      }
    }
    const i = Math.max(0, Math.min(255, Math.round(Math.sqrt(Math.min(1, v)) * 255)))
    row.data.set([colorLut[i * 3], colorLut[i * 3 + 1], colorLut[i * 3 + 2], 255], x * 4)
  }
  ctx.putImageData(row, 0, 0)
}

let raf = 0
let lastUi = 0
let pingSeen = 0
let stationActive = false

function clearWaterfall() {
  if (!ctx) return
  ctx.fillStyle = '#0b100e'
  ctx.fillRect(0, 0, W, H)
  lastRowMs = null
}

watch(
  () => [store.campaign.patrolNumber, store.campaign.startTimeMs],
  () => clearWaterfall(),
)

function frame(ts) {
  if (!stationActive) return
  raf = requestAnimationFrame(frame)
  const srcs = active.value ? acousticSources(store) : []
  const now = store.campaign.worldTimeMs
  const fresh = recentPings.filter((p) => p.at > pingSeen)
  if (fresh.length) pingSeen = fresh[fresh.length - 1].at
  const pingBearings = fresh.map((p) => ({ bearing: bearingTo(p), contact: p.contact, at: p.at }))
  if (pingBearings.length) pingAlert.value = { ...pingBearings[pingBearings.length - 1], until: ts + 4000 }
  if (pingAlert.value && ts > pingAlert.value.until) pingAlert.value = null

  if (lastRowMs == null || Math.abs(now - lastRowMs) >= ROW_INTERVAL_MS) {
    const rows = lastRowMs == null ? 1 : Math.min(6, Math.floor(Math.abs(now - lastRowMs) / ROW_INTERVAL_MS))
    for (let i = 0; i < rows; i++) drawRow(srcs, i === 0 ? pingBearings : [])
    lastRowMs = now
  }
  const beam = beamReading(srcs, listenTrue.value)
  audio.setHydrophone({
    active: active.value && store.ui.audioEnabled,
    level: beam.level,
    rpmHz: beam.source?.rpmHz ?? 1,
    kind: beam.source?.kind ?? null,
  })
  if (ts - lastUi > 120) {
    lastUi = ts
    reading.value = beam
    const audible = srcs.filter((s) => s.level > 0.015).sort((a, b) => b.level - a.level)
    sources.value = audible.slice(0, 12)
    groupedSources.value = groupAcousticSources(audible.slice(0, 16), store.hydrophoneIds)
  }
}

function bearingTo(p) {
  const u = store.uboat
  const dLon = (p.lon - u.lon) * Math.cos((u.lat * Math.PI) / 180)
  return normalize360((Math.atan2(dLon, p.lat - u.lat) * 180) / Math.PI)
}

// --- Touch-Bedienung: GHG-Rad + Wasserfall-Scrubbing + Feinsteuerung -----
let dialDrag = false
function dialDown(ev) {
  dialDrag = true
  ev.currentTarget.setPointerCapture(ev.pointerId)
  dialMove(ev)
  HAPTIC.tap()
}
function dialMove(ev) {
  if (!dialDrag) return
  const r = ev.currentTarget.getBoundingClientRect()
  const x = ev.clientX - (r.left + r.width / 2)
  const y = ev.clientY - (r.top + r.height / 2)
  listenRel.value = normalize180((Math.atan2(x, -y) * 180) / Math.PI)
}
function dialUp() {
  dialDrag = false
}

let wfDrag = false
function wfDown(ev) {
  wfDrag = true
  ev.currentTarget.setPointerCapture(ev.pointerId)
  wfMove(ev)
  HAPTIC.tap()
}
function wfMove(ev) {
  if (!wfDrag) return
  const r = ev.currentTarget.getBoundingClientRect()
  const ratio = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width))
  const b = ratio * 360
  listenRel.value = normalize180(b - store.uboat.heading)
}
function wfUp() {
  wfDrag = false
}

let holdTimer = null
let holdInterval = null
function stopHold() {
  clearTimeout(holdTimer)
  clearInterval(holdInterval)
  holdTimer = null
  holdInterval = null
}
function stepBearing(deg) {
  listenRel.value = normalize180(listenRel.value + deg)
  HAPTIC.tap()
}
function startHold(deg) {
  stepBearing(deg)
  stopHold()
  holdTimer = setTimeout(() => {
    holdInterval = setInterval(() => stepBearing(deg), 85)
  }, 300)
}

function sendToTdc() {
  const label = classification.value?.label ?? 'Horchziel'
  tdcTakeOptics(store, listenTrue.value, undefined, { source: 'hydrophone', targetName: label })
  store.addHydrophoneBearing(listenTrue.value, label)
  store.addLog(`TVhRe: Horchpeilung ${formatCourse(listenTrue.value)} übernommen (Entfernung geschätzt) & auf Karte eingetragen.`)
  HAPTIC.action()
}
function plotBearing() {
  const label = classification.value?.label ?? 'Horchpeilung'
  store.addHydrophoneBearing(listenTrue.value, label)
  store.addLog(`Horchpeilung ${formatCourse(listenTrue.value)} mit Zeitstempel auf Seekarte eingetragen.`)
  HAPTIC.detent()
}
function steerTo() {
  store.setHeading(Math.round(listenTrue.value))
  HAPTIC.detent()
}
function aimAt(bearing) {
  listenRel.value = normalize180(bearing - store.uboat.heading)
  HAPTIC.tap()
}
function orderListen() {
  store.orderListeningMode()
  HAPTIC.action()
}

function activate() {
  if (stationActive) return
  stationActive = true
  pingSeen = performance.now()
  raf = requestAnimationFrame(frame)
}
function deactivate() {
  stationActive = false
  stopHold()
  cancelAnimationFrame(raf)
  audio.setHydrophone({ active: false })
}

onMounted(() => {
  ctx = waterfall.value.getContext('2d')
  clearWaterfall()
  activate()
})
onActivated(activate)
onDeactivated(deactivate)
onBeforeUnmount(deactivate)

const statusText = computed(() => {
  if (!submerged.value) return 'Boot aufgetaucht – GHG nicht klar'
  if (tooFast.value) return `Eigengeräusch zu hoch – unter ${HYDROPHONE.maxOwnSpeed} kn`
  return 'Horchbereit'
})
const levelPct = computed(() => Math.min(100, Math.sqrt(reading.value.level) * 120))
</script>

<template>
  <div class="hydro">
    <section class="panel dial-panel">
      <div class="panel-title">
        <span>Gruppenhorchgerät (GHG)</span>
        <span :class="active ? 'text-cyan' : 'text-red'">{{ statusText }}</span>
      </div>
      <div class="dial-scroll">
        <svg
          viewBox="0 0 340 340"
          class="dial"
          @pointerdown="dialDown"
          @pointermove="dialMove"
          @pointerup="dialUp"
          @pointercancel="dialUp"
        >
          <defs>
            <linearGradient id="ghgBrassV2" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#dbb56c" />
              <stop offset="50%" stop-color="#87662c" />
              <stop offset="100%" stop-color="#443213" />
            </linearGradient>
          </defs>
          <circle :cx="C" :cy="C" :r="R + 7" fill="#101414" stroke="url(#ghgBrassV2)" stroke-width="4" />
          <circle :cx="C" :cy="C" :r="R" fill="#090d0c" stroke="#534222" />
          <circle :cx="C" :cy="C" :r="R * 0.66" fill="none" stroke="#222c28" />
          <g v-for="t in ticks" :key="t">
            <line
              :x1="point(t, R).x" :y1="point(t, R).y"
              :x2="point(t, R - (t % 30 ? 5 : 11)).x" :y2="point(t, R - (t % 30 ? 5 : 11)).y"
              :stroke="t % 30 === 0 ? '#a8a290' : '#4a544e'"
            />
            <text v-if="t % 30 === 0" :x="point(t, R + 17).x" :y="point(t, R + 17).y + 3" text-anchor="middle" class="t">{{ t }}</text>
          </g>
          <g v-if="active">
            <line
              v-for="s in sources"
              :key="s.id"
              :x1="point(s.bearing - store.uboat.heading, R * 0.66).x"
              :y1="point(s.bearing - store.uboat.heading, R * 0.66).y"
              :x2="point(s.bearing - store.uboat.heading, R * (0.66 + Math.min(0.32, s.level * 0.9))).x"
              :y2="point(s.bearing - store.uboat.heading, R * (0.66 + Math.min(0.32, s.level * 0.9))).y"
              :stroke="s.kind === 'escort' ? '#e5a93c' : s.kind === 'torpedo' ? '#e05246' : '#9ec7a6'"
              stroke-width="3.5"
              stroke-linecap="round"
            />
          </g>
          <g :transform="`rotate(${listenRel} ${C} ${C})`">
            <path :d="`M ${C} ${C} L ${C - 22} ${C - R + 8} A ${R} ${R} 0 0 1 ${C + 22} ${C - R + 8} Z`" fill="rgba(158,199,166,0.16)" />
            <line :x1="C" :y1="C" :x2="C" :y2="C - R + 6" stroke="var(--cyan)" stroke-width="2.5" />
          </g>
          <polygon :points="`${C},${C - 14} ${C + 6},${C + 10} ${C - 6},${C + 10}`" fill="var(--brass)" />
          <text :x="C" :y="C + 32" text-anchor="middle" class="bow">Bug</text>
        </svg>

        <div class="readout">
          <div class="bearing-row">
            <span class="label">Horchrichtung</span>
            <span class="mono text-cyan big">{{ formatCourse(listenTrue) }}</span>
            <span class="mono text-muted">{{ listenRel >= 0 ? 'Stb' : 'Bb' }} {{ Math.abs(Math.round(listenRel)) }}°</span>
          </div>

          <div class="nudge-row">
            <button type="button" class="touch-btn" @pointerdown.prevent="startHold(-15)" @pointerup="stopHold" @pointerleave="stopHold" @pointercancel="stopHold">−15°</button>
            <button type="button" class="touch-btn" @pointerdown.prevent="startHold(-2)" @pointerup="stopHold" @pointerleave="stopHold" @pointercancel="stopHold">−2°</button>
            <button type="button" class="touch-btn" @pointerdown.prevent="startHold(2)" @pointerup="stopHold" @pointerleave="stopHold" @pointercancel="stopHold">+2°</button>
            <button type="button" class="touch-btn" @pointerdown.prevent="startHold(15)" @pointerup="stopHold" @pointerleave="stopHold" @pointercancel="stopHold">+15°</button>
          </div>

          <div class="meter"><div :style="{ width: levelPct + '%' }" /></div>

          <div v-if="active && classification" class="class">
            <div class="text-amber">
              {{ classification.label }}
              <span v-if="classification.count > 1" class="text-muted small">({{ classification.count }} Schiffe)</span>
            </div>
            <div class="mono small">
              {{ classification.strength }}, {{ classification.trend }}<template v-if="classification.rpm"> · ca. {{ classification.rpm }} U/min</template>
            </div>
          </div>
          <div v-else class="text-muted small">{{ active ? 'Nichts im Hörstrahl.' : '' }}</div>

          <div class="actions">
            <button type="button" class="touch-btn accent" @click="sendToTdc">Peilung → TVhRe</button>
            <button type="button" class="touch-btn" @click="plotBearing">Peilung → Karte</button>
            <button type="button" class="touch-btn" @click="steerTo">Boot auf Peilung</button>
          </div>
          <button v-if="!active" type="button" class="touch-btn listen-btn" @click="orderListen">
            Horchfahrt befehlen (30 m · 2,5 kn)
          </button>
        </div>
      </div>
    </section>

    <section class="panel recorder">
      <div class="panel-title">
        <span>Peilschreiber · rechtweisend</span>
        <span v-if="pingAlert" class="ping" :class="{ contact: pingAlert.contact }">
          ASDIC aus {{ formatCourse(pingAlert.bearing) }}{{ pingAlert.contact ? ' – Ortung!' : '' }}
        </span>
      </div>
      <div class="wf-wrap">
        <div class="axis">
          <span v-for="b in [0, 45, 90, 135, 180, 225, 270, 315, 360]" :key="b" :style="{ left: (b / 360) * 100 + '%' }">{{ String(b % 360).padStart(3, '0') }}</span>
        </div>
        <div class="wf-box">
          <canvas
            ref="waterfall"
            :width="W"
            :height="H"
            @pointerdown="wfDown"
            @pointermove="wfMove"
            @pointerup="wfUp"
            @pointercancel="wfUp"
          />
          <div class="marker heading" :style="{ left: (store.uboat.heading / 360) * 100 + '%' }" />
          <div class="marker listen" :style="{ left: (listenTrue / 360) * 100 + '%' }" />
          <div v-if="!active" class="wf-off">
            <div>{{ statusText }}</div>
            <button type="button" class="touch-btn listen-btn compact" @click="orderListen">Horchfahrt (30 m · 2,5 kn)</button>
          </div>
        </div>
        <div class="time-hint label">Finger im Peilschreiber ziehen zum Peilen · eine Zeile = {{ ROW_INTERVAL_MS / 1000 }} s · Verlauf bleibt erhalten</div>
      </div>
      <div class="list">
        <div class="list-head label"><span>ID</span><span>Peilung</span><span>Geräusch</span><span>Trend</span><span>Pegel</span></div>
        <div v-if="!active || !groupedSources.length" class="text-muted small pad">{{ active ? 'Keine Schraubengeräusche.' : '–' }}</div>
        <template v-for="g in active ? groupedSources : []" :key="g.id">
          <template v-if="g.type === 'convoy'">
            <button type="button" class="group-head touch-btn" @click="aimAt(g.meanBearing)">
              <span class="mono text-amber">{{ g.count }}×</span>
              <span class="mono text-cyan">{{ formatCourse(g.minBearing) }}–{{ formatCourse(g.maxBearing) }}</span>
              <span class="src-label text-amber">
                <strong>{{ g.label }}</strong> ({{ g.merchantCount }} H · {{ g.escortCount }} G)
              </span>
              <span class="mono small text-muted">Ø {{ formatCourse(g.meanBearing) }}</span>
              <span class="bar"><i :style="{ width: Math.min(100, Math.sqrt(g.maxLevel) * 110) + '%' }" /></span>
            </button>
            <button
              v-for="s in g.items"
              :key="s.id"
              type="button"
              class="list-row grouped touch-btn"
              @click="aimAt(s.bearing)"
            >
              <span class="mono code">{{ s.code }}</span>
              <span class="mono text-cyan">{{ formatCourse(s.bearing) }}</span>
              <span class="src-label" :class="s.kind === 'escort' ? 'text-amber' : s.kind === 'torpedo' ? 'text-red' : 'text-green'">{{ s.label }}</span>
              <span class="mono small">{{ s.rangeRate < -2 ? 'näher' : s.rangeRate > 2 ? 'weiter' : '–' }}</span>
              <span class="bar"><i :style="{ width: Math.min(100, Math.sqrt(s.level) * 110) + '%' }" /></span>
            </button>
          </template>
          <button v-else type="button" class="list-row touch-btn" @click="aimAt(g.item.bearing)">
            <span class="mono code">{{ g.item.code }}</span>
            <span class="mono text-cyan">{{ formatCourse(g.item.bearing) }}</span>
            <span class="src-label" :class="g.item.kind === 'escort' ? 'text-amber' : g.item.kind === 'torpedo' ? 'text-red' : 'text-green'">{{ g.item.label }}</span>
            <span class="mono small">{{ g.item.rangeRate < -2 ? 'näher' : g.item.rangeRate > 2 ? 'weiter' : '–' }}</span>
            <span class="bar"><i :style="{ width: Math.min(100, Math.sqrt(g.item.level) * 110) + '%' }" /></span>
          </button>
        </template>
      </div>
    </section>
  </div>
</template>

<style scoped>
.hydro {
  display: grid;
  grid-template-columns: minmax(340px, 430px) 1fr;
  gap: 10px;
  padding: 10px max(10px, var(--safe-right)) 10px max(10px, var(--safe-left));
  height: 100%;
  overflow-y: auto;
}
.panel { display: flex; flex-direction: column; min-height: 0; }
.dial-scroll { flex: 1; overflow-y: auto; overscroll-behavior: contain; }
.dial { display: block; width: 100%; max-width: 310px; aspect-ratio: 1; margin-inline: auto; padding: 8px; cursor: grab; touch-action: none; }
.t { font-family: var(--font-mono); font-size: 9.5px; fill: #6b7f92; pointer-events: none; }
.bow { font-family: var(--font-label); font-size: 11px; fill: #64748b; letter-spacing: 0.1em; text-transform: uppercase; pointer-events: none; }
.readout { padding: 6px 14px 14px; display: flex; flex-direction: column; gap: 10px; }
.bearing-row { display: flex; align-items: baseline; gap: 8px; }
.big { font-size: 22px; }
.nudge-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.nudge-row button {
  min-block-size: 44px;
  font-family: var(--font-mono);
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
  background: linear-gradient(180deg var(--in-oklab), var(--panel-2), var(--panel));
  border: 1px solid var(--line-strong);
  border-radius: 5px;
  cursor: pointer;
}
.meter { height: 10px; background: var(--bg-deep); border: 1px solid var(--line-strong); border-radius: 2px; overflow: hidden; }
.meter > div { height: 100%; background: linear-gradient(90deg var(--in-oklab), var(--cyan-dim), var(--cyan), var(--amber)); transition: width 0.15s; }
.class { font-size: 14px; }
.small { font-size: 12px; }
.actions { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.listen-btn {
  width: 100%; min-block-size: 46px; font-family: var(--font-label); font-weight: 700; font-size: 13.5px; letter-spacing: 0.08em; text-transform: uppercase;
  background: linear-gradient(180deg var(--in-oklab), var(--brass-bright), var(--brass));
  color: #141008; border: 1px solid var(--brass-bright); border-radius: 5px; cursor: pointer;
}
.listen-btn.compact { width: auto; padding: 0 18px; margin-top: 10px; }
.actions button {
  min-block-size: 48px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 13.5px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  background: linear-gradient(180deg var(--in-oklab), var(--panel-2), var(--panel));
  color: var(--text);
  border: 1px solid var(--line-strong);
  border-radius: 5px;
  cursor: pointer;
}
.actions button.accent {
  background: #4a350d;
  border-color: var(--brass);
  color: var(--brass-bright);
}

.recorder { min-width: 0; }
.wf-wrap { padding: 10px 12px 6px; }
.axis { position: relative; height: 16px; font-family: var(--font-mono); font-size: 10.5px; color: var(--muted); }
.axis span { position: absolute; transform: translateX(-50%); }
.wf-box { position: relative; border: 1px solid var(--line-strong); border-radius: 3px; overflow: hidden; }
canvas { display: block; width: 100%; height: 260px; image-rendering: pixelated; touch-action: none; cursor: crosshair; }
.marker { position: absolute; top: 0; bottom: 0; width: 0; pointer-events: none; }
.marker.heading { border-left: 1px dashed rgba(148, 163, 184, 0.7); }
.marker.listen { border-left: 2.5px solid rgba(56, 189, 248, 0.9); }
.wf-off {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 12px;
  text-align: center;
  font-family: var(--font-label);
  font-size: 17px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: #f87171;
  background: rgba(8, 16, 23, 0.84);
}
.time-hint { font-size: 10px; margin-top: 5px; }
.ping { font-size: 12px; color: var(--amber); animation: blink 0.8s steps(2) infinite; }
.ping.contact { color: #fff; background: var(--red); padding: 2px 8px; border-radius: 3px; }
@keyframes blink { 50% { opacity: 0.4; } }

.list { flex: 1; overflow-y: auto; overscroll-behavior: contain; padding: 0 12px 12px; }
.list-head, .list-row, .group-head { display: grid; grid-template-columns: 44px 86px 1fr 56px 96px; gap: 8px; align-items: center; }
.list-head { font-size: 10.5px; padding: 8px 0 5px; border-bottom: 1px solid var(--line-strong); }
.group-head {
  width: 100%;
  min-block-size: 48px;
  text-align: left;
  font-size: 13px;
  padding: 6px 8px;
  margin-top: 6px;
  background: rgba(200, 157, 84, 0.14);
  color: var(--text);
  border: 1px solid var(--brass-dim);
  border-radius: 5px;
  cursor: pointer;
}
.list-row {
  width: 100%;
  min-block-size: 48px;
  text-align: left;
  font-size: 13px;
  padding: 6px 4px;
  background: transparent;
  color: var(--text);
  border: none;
  border-bottom: 1px solid var(--line);
  cursor: pointer;
}
.list-row.grouped { padding-left: 12px; background: rgba(9, 12, 13, 0.35); }
.code { font-size: 12px; color: var(--brass-bright); }
.src-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bar { height: 8px; background: #0a1118; border: 1px solid var(--line); border-radius: 2px; }
.bar i { display: block; height: 100%; background: var(--cyan); }
.pad { padding: 10px 0; }

@media (max-width: 860px) {
  .hydro { grid-template-columns: 1fr; }
  canvas { height: 210px; }
}
</style>
