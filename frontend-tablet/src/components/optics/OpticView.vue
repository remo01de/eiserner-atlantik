<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import ThreeViewport from '../three/ThreeViewport.vue'
import { activeOptic, findTargetAtBearing, identify, opticFov } from '../../engine/optics.js'
import { tdcAutoFill, tdcTakeOptics } from '../../engine/TorpedoSystem.js'
import { stadimeterRange } from '../../utils/ballistics.js'
import { normalize180, normalize360 } from '../../utils/geo.js'
import { formatCourse } from '../../utils/format.js'
import { DEPTH, getRealism } from '../../engine/uboatSpecs.js'
import { estimateRange, GUN } from '../../engine/DeckGun.js'
import { HAPTIC } from '../../utils/haptics.js'

const props = defineProps({
  /** 'bridge' | 'periscope' | 'gun' | 'auto' (TVhRe: Sehrohr getaucht, UZO aufgetaucht) */
  mode: { type: String, default: 'bridge' },
  compact: { type: Boolean, default: false },
})

const store = useGameStore()
const root = ref(null)
const size = ref({ w: 800, h: 600 })
const pitch = ref(0)
const washed = ref(false)
const washLevel = ref(0)
const wetness = ref(0.28)
const wavePhase = ref(0)
const rainPhase = ref(0)
let lastInfoTs = 0
const controlsOpen = ref(!props.compact)

const LENS_DROPLETS = [
  { x: -0.58, y: -0.26, r: 0.026, slide: 0.14, minWet: 0.15 },
  { x: -0.42, y: 0.34, r: 0.032, slide: 0.18, minWet: 0.12 },
  { x: -0.22, y: -0.55, r: 0.019, slide: 0.1, minWet: 0.25 },
  { x: -0.68, y: 0.12, r: 0.022, slide: 0.15, minWet: 0.2 },
  { x: -0.14, y: 0.52, r: 0.028, slide: 0.16, minWet: 0.18 },
  { x: 0.18, y: -0.62, r: 0.021, slide: 0.11, minWet: 0.22 },
  { x: 0.36, y: -0.35, r: 0.029, slide: 0.17, minWet: 0.14 },
  { x: 0.56, y: -0.14, r: 0.024, slide: 0.13, minWet: 0.2 },
  { x: 0.48, y: 0.38, r: 0.034, slide: 0.2, minWet: 0.1 },
  { x: 0.24, y: 0.58, r: 0.022, slide: 0.14, minWet: 0.28 },
  { x: 0.67, y: 0.16, r: 0.025, slide: 0.16, minWet: 0.16 },
  { x: -0.34, y: -0.08, r: 0.016, slide: 0.09, minWet: 0.45 },
  { x: 0.31, y: 0.08, r: 0.018, slide: 0.11, minWet: 0.42 },
  { x: -0.05, y: 0.7, r: 0.024, slide: 0.12, minWet: 0.24 },
]

const RAIN_STREAKS = Array.from({ length: 24 }, (_, i) => ({
  x: ((i * 37) % 100) / 100,
  y: ((i * 53) % 100) / 100,
  len: 18 + (i % 4) * 9,
}))

const optic = computed(() => {
  if (props.mode !== 'auto') return props.mode
  return store.uboat.depthMeters <= DEPTH.surfaceMax ? 'bridge' : 'periscope'
})
const uzo = computed(() => props.mode === 'auto' && optic.value === 'bridge')
const available = computed(() =>
  optic.value === 'gun'
    ? store.uboat.depthMeters <= DEPTH.surfaceMax && !!store.uboat.deckGun?.manned
    : activeOptic(store) === optic.value,
)
const circular = computed(() => optic.value === 'periscope' || optic.value === 'gun')
const yawKey = computed(() => ({ periscope: 'periscopeYaw', gun: 'gunYaw' })[optic.value] ?? 'bridgeYaw')
const yaw = computed(() => store.optics[yawKey.value])
const binocular = computed(() => optic.value === 'bridge' && (store.optics.binoculars || uzo.value))
const fov = computed(() => {
  if (optic.value === 'gun') return GUN.sightFov
  if (uzo.value) return 7.5
  return opticFov(store, optic.value)
})
const trueBearing = computed(() => normalize360(store.uboat.heading + yaw.value))

// Geometrie der Okular-Ausschnitte
const cx = computed(() => size.value.w / 2)
const cy = computed(() => size.value.h / 2)
const radius = computed(() => {
  if (circular.value) return Math.min(size.value.w, size.value.h) * 0.44
  return Math.min(size.value.h * 0.42, size.value.w * 0.27)
})
const span = computed(() => {
  if (circular.value) return radius.value * 2
  if (binocular.value) return radius.value * 3.2
  return size.value.w
})
const pxPerDeg = (deg) => (span.value / 2) * (Math.tan((deg * Math.PI) / 180) / Math.tan((fov.value * Math.PI) / 360))

const headHeight = computed(() => 13 + 1.5 * store.optics.periscopeExtension - store.uboat.depthMeters)

function getView() {
  return {
    optic: optic.value,
    yaw: trueBearing.value,
    yawRel: yaw.value,
    pitch: optic.value === 'bridge' ? pitch.value : 0,
    fov: fov.value,
    span: span.value,
    height: optic.value === 'bridge' ? 5.65 : optic.value === 'gun' ? GUN.height : headHeight.value,
    bob: optic.value === 'bridge' || optic.value === 'gun',
    visibilityMeters: Math.max(600, store.environment.ownVisualRangeNm * 1852 * 1.3),
    stadimeterAngle: optic.value === 'periscope' && store.optics.stadimeter ? store.optics.stadimeterAngle : 0,
  }
}

function onInfo(info) {
  const now = performance.now()
  const dt = lastInfoTs ? Math.min(0.1, (now - lastInfoTs) / 1000) : 0.016
  lastInfoTs = now
  wavePhase.value += dt * 2.4
  rainPhase.value = (rainPhase.value + dt * 0.55) % 1

  if (optic.value === 'periscope') {
    const immersion = info.waterLevel - (info.cameraHeight - 0.55)
    const lvl = Math.max(0, Math.min(1, immersion / 0.85))
    washLevel.value = lvl
    washed.value = info.waterLevel > info.cameraHeight - 0.18
    const rain = store.weather.rainIntensity ?? 0
    const sprayFloor = Math.min(0.65, rain * 0.6 + Math.max(0, (store.weather.waveHeightMeters - 2.2) * 0.12))
    if (lvl > 0.25) {
      wetness.value = Math.min(1, wetness.value + dt * (1.2 + lvl * 2.2))
    } else {
      wetness.value = Math.max(sprayFloor, wetness.value - dt * 0.055)
    }
  } else {
    washLevel.value = 0
    washed.value = false
    wetness.value = 0
  }
}

const washPath = computed(() => {
  if (optic.value !== 'periscope' || washLevel.value <= 0.01) return ''
  const r = radius.value
  const left = cx.value - r
  const right = cx.value + r
  const bottom = cy.value + r
  const baseY = bottom - washLevel.value * (r * 2.15)
  const amp = Math.min(16, r * 0.05) * (1 - Math.abs(washLevel.value - 0.5))
  const ph = wavePhase.value
  const y1 = baseY + Math.sin(ph) * amp
  const y2 = baseY + Math.cos(ph * 1.3 + 1.1) * amp
  const y3 = baseY + Math.sin(ph * 0.9 + 2.4) * amp
  return `M ${left} ${bottom} L ${left} ${y1} Q ${cx.value - r * 0.35} ${y2} ${cx.value} ${baseY} Q ${cx.value + r * 0.35} ${y3} ${right} ${y1} L ${right} ${bottom} Z`
})

const rainOpacity = computed(() => {
  const r = store.weather.rainIntensity ?? 0
  if (r <= 0.15) return 0
  return Math.min(0.55, (r - 0.15) * 0.65)
})

// Zielerfassung
const target = computed(() => {
  void store.campaign.worldTimeMs
  if (!available.value) return null
  return findTargetAtBearing(store, trueBearing.value, Math.max(0.35, fov.value / 14))
})
const ident = computed(() => identify(target.value))
const relativeText = computed(() => {
  const r = normalize180(yaw.value)
  if (Math.abs(r) < 0.5) return 'recht voraus'
  if (Math.abs(r) > 179.5) return 'recht achteraus'
  return `${r > 0 ? 'Stb' : 'Bb'} ${String(Math.round(Math.abs(r))).padStart(3, '0')}°`
})

// Stadimeter
const mastHeight = computed(() => ident.value?.mastHeight ?? store.optics.stadimeterMast)
const stadiRange = computed(() => stadimeterRange(mastHeight.value, store.optics.stadimeterAngle))
const stadiSlider = computed({
  get: () => Math.log(store.optics.stadimeterAngle / 0.05) / Math.log(120),
  set: (v) => (store.optics.stadimeterAngle = 0.05 * Math.pow(120, Math.min(1, Math.max(0, v)))),
})
function nudgeStadi(delta) {
  stadiSlider.value = Math.min(1, Math.max(0, stadiSlider.value + delta))
  HAPTIC.tap()
}

// Gradskala oben
const tapeTicks = computed(() => {
  const half = fov.value / 2
  const step = fov.value > 30 ? 5 : fov.value > 10 ? 1 : 0.5
  const labelEvery = fov.value > 30 ? 10 : fov.value > 10 ? 5 : 1
  const ticks = []
  const start = Math.ceil((yaw.value - half) / step) * step
  for (let a = start; a <= yaw.value + half; a += step) {
    const off = a - yaw.value
    const x = cx.value + pxPerDeg(off)
    const rel = normalize360(Math.round(a * 10) / 10)
    const isLabel = Math.abs(rel / labelEvery - Math.round(rel / labelEvery)) < 1e-6
    ticks.push({ x, major: isLabel, label: isLabel ? String(Math.round(rel) % 360).padStart(3, '0') : null })
  }
  return ticks
})
const tapeY = computed(() => (circular.value ? cy.value - radius.value + 26 : binocular.value ? cy.value - radius.value - 4 : 34))
const tapeClip = computed(() => {
  if (circular.value) return { x: cx.value - radius.value * 0.8, w: radius.value * 1.6 }
  if (binocular.value) return { x: cx.value - span.value / 2, w: span.value }
  const left = 185
  const right = controlsOpen.value ? 275 : 75
  return { x: left, w: Math.max(0, size.value.w - left - right) }
})

// Geschütz
const gunState = computed(() => store.uboat.deckGun)
const aftBlocked = computed(() => optic.value === 'gun' && Math.abs(normalize180(yaw.value)) > 180 - GUN.blockedAftArc)
const gunReady = computed(() => {
  const g = gunState.value
  return !!g?.manned && g.ammo > 0 && store.campaign.worldTimeMs >= g.nextShotMs && !aftBlocked.value
})
const gunStatus = computed(() => {
  const g = gunState.value
  if (!g?.manned) return 'nicht besetzt'
  if (g.ammo <= 0) return 'keine Munition'
  if (aftBlocked.value) return 'Turm im Schussfeld'
  if (store.campaign.worldTimeMs < g.nextShotMs) return 'lädt …'
  return 'FEUER!'
})
const manningLeft = computed(() => {
  const g = gunState.value
  return g?.manningUntilMs ? Math.max(0, Math.ceil((g.manningUntilMs - store.campaign.worldTimeMs) / 1000)) : null
})
function adjustRange(d) {
  store.setGunRange(gunState.value.rangeSetting + d)
  HAPTIC.tap()
}
function estimate() {
  if (!target.value) return
  store.setGunRange(estimateRange(target.value))
  store.addLog(`Entfernung geschätzt: ${gunState.value.rangeSetting.toLocaleString('de-DE')} m.`)
  HAPTIC.detent()
}

const milTicks = computed(() => Array.from({ length: 9 }, (_, i) => (i - 4) * (radius.value / 8)))

// --- Touch-Steuerung: 1-Finger-Drehen + 2-Finger-Pinch für Zoom ---------
const pointers = new Map()
let dragId = null
let dragLast = null
let pinchStartDist = null
let pinchHandled = false

function onPointerDown(ev) {
  if (!available.value || ev.target.closest('.controls, .controls-toggle, .nudge-dock, .unavailable, button, a, input, .q-slider')) return
  root.value.setPointerCapture(ev.pointerId)
  pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY })

  if (pointers.size === 2) {
    dragId = null
    const pts = Array.from(pointers.values())
    pinchStartDist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y))
    pinchHandled = false
    return
  }
  if (pointers.size === 1) {
    dragId = ev.pointerId
    dragLast = { x: ev.clientX, y: ev.clientY }
  }
}

function onPointerMove(ev) {
  if (!pointers.has(ev.pointerId)) return
  pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY })

  if (pointers.size === 2 && pinchStartDist && !pinchHandled) {
    const pts = Array.from(pointers.values())
    const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)
    const ratio = dist / pinchStartDist
    if (ratio > 1.28) {
      setZoom(true)
      pinchHandled = true
    } else if (ratio < 0.78) {
      setZoom(false)
      pinchHandled = true
    }
    return
  }

  if (pointers.size === 1 && dragId === ev.pointerId && dragLast) {
    const dpp = fov.value / Math.max(120, span.value)
    const dx = ev.clientX - dragLast.x
    const dy = ev.clientY - dragLast.y
    dragLast = { x: ev.clientX, y: ev.clientY }
    turn(-dx * dpp)
    if (optic.value === 'bridge') pitch.value = Math.max(-20, Math.min(25, pitch.value + dy * dpp))
  }
}

function onPointerUp(ev) {
  pointers.delete(ev.pointerId)
  if (pointers.size < 2) {
    pinchStartDist = null
    pinchHandled = false
  }
  if (dragId === ev.pointerId) {
    dragId = null
    dragLast = null
  }
}

function turn(deg) {
  store.optics[yawKey.value] = normalize180(yaw.value + deg)
}

function setZoom(high) {
  if (optic.value === 'periscope') {
    store.optics.periscopeZoom = high ? 'high' : 'low'
    HAPTIC.detent()
  } else if (optic.value === 'bridge' && !uzo.value) {
    store.optics.binoculars = !!high
    HAPTIC.detent()
  }
}

function toggleZoom() {
  if (optic.value === 'periscope') setZoom(store.optics.periscopeZoom !== 'high')
  else if (!uzo.value) setZoom(!store.optics.binoculars)
}

function sendToTdc() {
  if (!available.value || optic.value === 'gun') return
  const useStadi = optic.value === 'periscope' && store.optics.stadimeter
  const shipId = target.value?.ship?.id ?? null
  tdcTakeOptics(store, trueBearing.value, useStadi ? stadiRange.value : undefined, {
    source: 'optic',
    rangeSource: 'stadimeter',
    targetShipId: shipId,
    targetName: target.value?.ship?.name && ident.value?.type ? `${target.value.ship.name} (${ident.value.type})` : (ident.value?.type ?? null),
  })
  const tdc = store.uboat.tdc
  const reused = []
  if (!useStadi) reused.push(`Entf. ${Math.round(tdc.targetRangeMeters)} m`)
  reused.push(`Kurs ${formatCourse(tdc.targetCourse)}`, `Fahrt ${tdc.targetSpeedKnots.toFixed(1)} kn`)
  if (!shipId) {
    store.addLog(`TVhRe: Freie Peilung ${formatCourse(trueBearing.value)} (kein Ziel im Fadenkreuz) – nutzt Vorgaben (${reused.join(', ')}).`, 'warn')
  } else {
    store.addLog(`TVhRe: Peilung ${formatCourse(trueBearing.value)}${useStadi ? `, Entfernung ${Math.round(stadiRange.value)} m` : ''} übernommen (${reused.join(', ')} aus Rechner).`)
  }
  HAPTIC.action()
}

const autoFillAllowed = computed(() => getRealism(store.campaign.realism).tdcAutoFill)

function autoFill() {
  if (!target.value) return
  if (tdcAutoFill(store, target.value)) {
    store.addLog(`TVhRe: Zieldaten für ${ident.value.type} eingestellt (Hilfe).`)
    HAPTIC.action()
  }
}

// Press-and-hold für Daumen-Feinsteuerung
let holdTimer = null
let holdInterval = null
function stopHold() {
  clearTimeout(holdTimer)
  clearInterval(holdInterval)
  holdTimer = null
  holdInterval = null
}
function startTurnHold(stepDeg) {
  turn(stepDeg)
  HAPTIC.tap()
  stopHold()
  holdTimer = setTimeout(() => {
    holdInterval = setInterval(() => turn(stepDeg), 65)
  }, 300)
}
function resetAhead() {
  store.optics[yawKey.value] = 0
  pitch.value = 0
  HAPTIC.detent()
}

watch(available, (ok) => {
  if (!ok) {
    stopHold()
    pointers.clear()
    dragId = null
    dragLast = null
    pinchStartDist = null
    pinchHandled = false
  }
})

let ro = null
onMounted(() => {
  ro = new ResizeObserver(() => {
    if (root.value) size.value = { w: root.value.clientWidth, h: root.value.clientHeight }
  })
  ro.observe(root.value)
})
onBeforeUnmount(() => {
  stopHold()
  ro?.disconnect()
})

const unavailableText = computed(() => {
  if (optic.value === 'gun') {
    if (store.uboat.depthMeters > DEPTH.surfaceMax) return { title: 'Boot getaucht', text: 'Das Deckgeschütz ist nur aufgetaucht bedienbar.' }
    if (manningLeft.value != null) return { title: 'Bedienung geht an Deck', text: `Munition wird gemannt – klar in ${manningLeft.value} s.` }
    return {
      title: 'Geschütz nicht besetzt',
      text: `8,8 cm SK C/35 · ${gunState.value?.ammo ?? 0} Schuss. Bis ${GUN.maxWaveHeight} m Seegang bedienbar. Vorsicht: Mündungsfeuer und Knall verraten das Boot.`,
    }
  }
  if (optic.value === 'bridge') return { title: 'Brücke geräumt', text: 'Das Boot ist getaucht. Die Brückenwache ist eingestiegen.' }
  if (store.uboat.depthMeters > DEPTH.periscopeMax) {
    return { title: 'Sehrohr unter Wasser', text: `Boot steht auf ${Math.round(store.uboat.depthMeters)} m. Für das Angriffssehrohr auf 9–14 m gehen.` }
  }
  if (store.uboat.depthMeters <= DEPTH.surfaceMax) return { title: 'Boot ist aufgetaucht', text: 'Über Wasser wird von der Brücke aus beobachtet und mit der UZO im TVhRe angegriffen.' }
  return { title: 'Sehrohr eingefahren', text: 'Das Angriffssehrohr ist eingefahren.' }
})
</script>

<template>
  <div
    ref="root"
    class="optic"
    :class="[optic, { binocular }]"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
  >
    <template v-if="available">
      <ThreeViewport :get-view="getView" :on-info="onInfo" />
      <div v-if="washed" class="wash" />

      <svg class="overlay" :width="size.w" :height="size.h">
        <defs>
          <mask id="eyepieceV2">
            <rect x="0" y="0" :width="size.w" :height="size.h" fill="white" />
            <circle v-if="circular" :cx="cx" :cy="cy" :r="radius" fill="black" />
            <template v-else-if="binocular">
              <circle :cx="cx - radius * 0.6" :cy="cy" :r="radius" fill="black" />
              <circle :cx="cx + radius * 0.6" :cy="cy" :r="radius" fill="black" />
            </template>
          </mask>
          <radialGradient id="vignetteV2">
            <stop offset="0.72" stop-color="black" stop-opacity="0" />
            <stop offset="0.9" stop-color="#041013" stop-opacity="0.32" />
            <stop offset="1" stop-color="black" stop-opacity="0.82" />
          </radialGradient>
          <radialGradient id="lensTintV2" cx="46%" cy="42%" r="60%">
            <stop offset="0" stop-color="#a5d8dd" stop-opacity="0.04" />
            <stop offset="0.75" stop-color="#193b40" stop-opacity="0.03" />
            <stop offset="0.95" stop-color="#0b2830" stop-opacity="0.16" />
            <stop offset="1" stop-color="#021014" stop-opacity="0.42" />
          </radialGradient>
          <linearGradient id="waveWashGradV2" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#87b7b5" stop-opacity="0.62" />
            <stop offset="0.14" stop-color="#2c6360" stop-opacity="0.82" />
            <stop offset="1" stop-color="#061d1e" stop-opacity="0.96" />
          </linearGradient>
          <clipPath id="lensClipV2"><circle :cx="cx" :cy="cy" :r="radius" /></clipPath>
          <clipPath id="tapeclipV2"><rect :x="tapeClip.x" :y="0" :width="tapeClip.w" :height="size.h" /></clipPath>
        </defs>

        <!-- Regenstreifen bei Wetterfronten -->
        <g v-if="rainOpacity > 0.01" :opacity="rainOpacity" stroke="#c8d8e6" stroke-width="1" stroke-linecap="round">
          <line
            v-for="(s, i) in RAIN_STREAKS"
            :key="'r' + i"
            :x1="s.x * size.w"
            :y1="((s.y + rainPhase) % 1) * size.h"
            :x2="s.x * size.w - 4"
            :y2="((s.y + rainPhase) % 1) * size.h + s.len"
          />
        </g>

        <!-- Sehrohr: leichte Linsenoptik, Wellenschlag und Wassertropfen -->
        <g v-if="optic === 'periscope'" clip-path="url(#lensClipV2)">
          <circle :cx="cx" :cy="cy" :r="radius" fill="url(#lensTintV2)" />
          <circle :cx="cx" :cy="cy" :r="radius - 2.5" fill="none" stroke="#62b6c2" stroke-opacity="0.12" stroke-width="3" />
          <circle :cx="cx" :cy="cy" :r="radius - 5" fill="none" stroke="#d99a5b" stroke-opacity="0.08" stroke-width="1.5" />
          <path
            :d="`M ${cx - radius * 0.62} ${cy - radius * 0.56} A ${radius * 0.85} ${radius * 0.85} 0 0 1 ${cx + radius * 0.42} ${cy - radius * 0.72}`"
            fill="none" stroke="#dff2f5" stroke-opacity="0.09" stroke-width="2.5" stroke-linecap="round"
          />
          <g v-if="wetness > 0.08" class="droplets">
            <template v-for="(d, i) in LENS_DROPLETS" :key="'d' + i">
              <g v-if="wetness >= d.minWet" :opacity="Math.min(0.85, (wetness - d.minWet + 0.15) * 1.15)">
                <ellipse
                  :cx="cx + d.x * radius"
                  :cy="cy + (d.y + (1 - wetness) * d.slide) * radius"
                  :rx="d.r * radius * 0.88"
                  :ry="d.r * radius * 1.12"
                  fill="rgba(180, 224, 232, 0.16)"
                  stroke="rgba(10, 32, 36, 0.42)"
                  stroke-width="1"
                />
                <circle
                  :cx="cx + (d.x - d.r * 0.25) * radius"
                  :cy="cy + (d.y + (1 - wetness) * d.slide - d.r * 0.3) * radius"
                  :r="Math.max(1.2, d.r * radius * 0.24)"
                  fill="rgba(235, 250, 255, 0.62)"
                />
              </g>
            </template>
          </g>
          <path v-if="washPath" :d="washPath" fill="url(#waveWashGradV2)" />
        </g>

        <rect v-if="circular || binocular" x="0" y="0" :width="size.w" :height="size.h" fill="#020405" mask="url(#eyepieceV2)" />
        <circle v-if="circular" :cx="cx" :cy="cy" :r="radius" fill="url(#vignetteV2)" />
        <circle v-if="circular" :cx="cx" :cy="cy" :r="radius" fill="none" stroke="#1b2228" stroke-width="3" />

        <!-- Gradskala -->
        <g clip-path="url(#tapeclipV2)" class="tape">
          <line :x1="tapeClip.x" :y1="tapeY" :x2="tapeClip.x + tapeClip.w" :y2="tapeY" stroke="#e5e7eb" stroke-opacity="0.35" />
          <g v-for="(t, i) in tapeTicks" :key="i">
            <line :x1="t.x" :y1="tapeY" :x2="t.x" :y2="tapeY + (t.major ? 10 : 5)" stroke="#e5e7eb" stroke-opacity="0.8" />
            <text v-if="t.label" :x="t.x" :y="tapeY - 5" text-anchor="middle">{{ t.label }}</text>
          </g>
          <polygon :points="`${cx},${tapeY + 13} ${cx - 5},${tapeY + 21} ${cx + 5},${tapeY + 21}`" fill="#f59e0b" />
        </g>

        <!-- Fadenkreuz -->
        <g v-if="optic === 'gun'" class="reticle gun">
          <line :x1="cx - radius" :y1="cy" :x2="cx - 10" :y2="cy" stroke-width="1.5" />
          <line :x1="cx + 10" :y1="cy" :x2="cx + radius" :y2="cy" stroke-width="1.5" />
          <line :x1="cx" :y1="cy + 10" :x2="cx" :y2="cy + radius" stroke-width="1.5" />
          <line :x1="cx" :y1="cy - radius + 40" :x2="cx" :y2="cy - 10" stroke-width="1" />
          <polygon
            v-for="(o, i) in [-2, -1, 1, 2]"
            :key="'g' + i"
            :points="`${cx + o * radius * 0.18},${cy - 4} ${cx + o * radius * 0.18 - 5},${cy - 14} ${cx + o * radius * 0.18 + 5},${cy - 14}`"
          />
        </g>
        <g v-else-if="optic === 'periscope'" class="reticle">
          <line :x1="cx - radius" :y1="cy" :x2="cx - 18" :y2="cy" stroke-width="2.2" />
          <line :x1="cx + 18" :y1="cy" :x2="cx + radius" :y2="cy" stroke-width="2.2" />
          <line :x1="cx" :y1="cy + 18" :x2="cx" :y2="cy + radius" stroke-width="2.2" />
          <line :x1="cx" :y1="cy - radius + 40" :x2="cx" :y2="cy - 18" stroke-width="1" />
          <line v-for="(o, i) in milTicks" :key="'m' + i" :x1="cx + o" :y1="cy - 5" :x2="cx + o" :y2="cy + 5" stroke-width="1.2" />
        </g>
        <g v-else-if="binocular" class="reticle">
          <line :x1="cx - span / 2" :y1="cy" :x2="cx - 10" :y2="cy" stroke-width="1" />
          <line :x1="cx + 10" :y1="cy" :x2="cx + span / 2" :y2="cy" stroke-width="1" />
          <line :x1="cx" :y1="cy + 10" :x2="cx" :y2="cy + radius * 0.6" stroke-width="1" />
          <line v-for="(o, i) in milTicks" :key="'b' + i" :x1="cx + o * 1.3" :y1="cy - 4" :x2="cx + o * 1.3" :y2="cy + 4" stroke-width="1" />
        </g>
        <g v-else class="reticle">
          <line :x1="cx - 14" :y1="cy" :x2="cx - 4" :y2="cy" stroke-width="1.5" />
          <line :x1="cx + 4" :y1="cy" :x2="cx + 14" :y2="cy" stroke-width="1.5" />
          <line :x1="cx" :y1="cy - 14" :x2="cx" :y2="cy - 4" stroke-width="1.5" />
        </g>
      </svg>

      <!-- Kopfzeile links oben -->
      <div class="readout top-left">
        <div class="label">{{ uzo ? 'UZO · Überwasseroptik' : optic === 'gun' ? '8,8-cm-Geschütz' : optic === 'periscope' ? 'Angriffssehrohr' : binocular ? 'Brücke · Fernglas 8x' : 'Brücke' }}</div>
        <div class="mono big">{{ formatCourse(trueBearing) }} <small>rw</small></div>
        <div class="mono small">{{ relativeText }}</div>
      </div>

      <!-- Zielansprache links unten -->
      <div v-if="ident" class="readout bottom-left">
        <div class="label">Ziel im Fadenkreuz</div>
        <div class="target-type">{{ ident.type }}</div>
        <div class="mono small">{{ ident.tonsText }} · Mast {{ ident.mastHeight.toFixed(0) }} m</div>
        <div v-if="ident.state === 'sinking' || ident.state === 'damaged'" class="mono small text-amber">
          {{ ident.state === 'sinking' ? 'sinkt' : 'beschädigt' }}
        </div>
      </div>

      <!-- Daumen-Feinsteuerung unten mittig (ersetzt Pfeiltasten & Pos1) -->
      <div class="nudge-dock" role="group" aria-label="Optik drehen">
        <button type="button" class="touch-btn" aria-label="Schnell nach links drehen" @pointerdown.prevent="startTurnHold(-5)" @pointerup="stopHold" @pointerleave="stopHold" @pointercancel="stopHold">
          <q-icon name="keyboard_double_arrow_left" size="22px" />
        </button>
        <button type="button" class="touch-btn" aria-label="Fein nach links drehen" @pointerdown.prevent="startTurnHold(-0.5)" @pointerup="stopHold" @pointerleave="stopHold" @pointercancel="stopHold">
          <q-icon name="chevron_left" size="24px" />
        </button>
        <button type="button" class="touch-btn center-btn" aria-label="Recht voraus ausrichten" @click="resetAhead">
          Voraus
        </button>
        <button type="button" class="touch-btn" aria-label="Fein nach rechts drehen" @pointerdown.prevent="startTurnHold(0.5)" @pointerup="stopHold" @pointerleave="stopHold" @pointercancel="stopHold">
          <q-icon name="chevron_right" size="24px" />
        </button>
        <button type="button" class="touch-btn" aria-label="Schnell nach rechts drehen" @pointerdown.prevent="startTurnHold(5)" @pointerup="stopHold" @pointerleave="stopHold" @pointercancel="stopHold">
          <q-icon name="keyboard_double_arrow_right" size="22px" />
        </button>
      </div>

      <!-- Einklapp-Schalter für Optik-Bedienelemente -->
      <button
        type="button"
        class="controls-toggle touch-btn"
        :aria-expanded="controlsOpen"
        aria-label="Optik-Steuerung ein- oder ausblenden"
        @click="controlsOpen = !controlsOpen; HAPTIC.tap()"
      >
        <q-icon :name="controlsOpen ? 'close' : 'tune'" size="22px" />
      </button>

      <!-- Touch-Bedienelemente rechts -->
      <div v-show="controlsOpen" class="controls" :class="{ compact }">
        <template v-if="optic === 'gun'">
          <div class="label">Visier · Entfernung</div>
          <div class="mono range">{{ gunState.rangeSetting.toLocaleString('de-DE') }} m</div>
          <q-slider
            :model-value="gunState.rangeSetting"
            :min="GUN.minRange"
            :max="GUN.maxRange"
            :step="25"
            color="amber"
            track-size="8px"
            thumb-size="24px"
            @update:model-value="(v) => store.setGunRange(v)"
          />
          <div class="seg-4">
            <button type="button" class="touch-btn" @click="adjustRange(-200)">−200</button>
            <button type="button" class="touch-btn" @click="adjustRange(-50)">−50</button>
            <button type="button" class="touch-btn" @click="adjustRange(50)">+50</button>
            <button type="button" class="touch-btn" @click="adjustRange(200)">+200</button>
          </div>
          <button type="button" class="wide touch-btn" :disabled="!target" @click="estimate">Entfernung schätzen</button>
          <button
            type="button"
            class="wide fire touch-btn"
            :class="{ ready: gunReady }"
            :disabled="!gunReady"
            @click="store.fireDeckGun(); HAPTIC.fire()"
          >{{ gunStatus }}</button>
          <div class="mono small">Munition {{ gunState.ammo }} / {{ GUN.rounds }}</div>
          <button type="button" class="wide touch-btn" @click="store.unmanDeckGun(); HAPTIC.detent()">Bedienung einsteigen</button>
        </template>

        <template v-else-if="optic === 'periscope'">
          <div class="label">Vergrößerung (oder 2-Finger-Zoom)</div>
          <div class="seg">
            <button type="button" class="touch-btn" :class="{ on: store.optics.periscopeZoom === 'low' }" @click="setZoom(false)">1,5x</button>
            <button type="button" class="touch-btn" :class="{ on: store.optics.periscopeZoom === 'high' }" @click="setZoom(true)">6x</button>
          </div>
          <div class="label q-mt-xs">Sehrohrhöhe <span class="mono">{{ headHeight.toFixed(1) }} m</span></div>
          <q-slider v-model="store.optics.periscopeExtension" :min="0" :max="1" :step="0.05" color="cyan-4" track-size="8px" thumb-size="24px" />

          <button
            type="button"
            class="wide touch-btn"
            :class="{ on: store.optics.stadimeter }"
            @click="store.optics.stadimeter = !store.optics.stadimeter; HAPTIC.detent()"
          >
            Stadimeter {{ store.optics.stadimeter ? 'AN' : 'AUS' }}
          </button>

          <template v-if="store.optics.stadimeter">
            <q-slider v-model="stadiSlider" :min="0" :max="1" :step="0.001" color="amber" track-size="8px" thumb-size="24px" />
            <div class="seg">
              <button type="button" class="touch-btn" @click="nudgeStadi(-0.015)">Fein −</button>
              <button type="button" class="touch-btn" @click="nudgeStadi(0.015)">Fein +</button>
            </div>
            <div class="stadi-info">
              <span class="mono range">{{ Math.round(stadiRange).toLocaleString('de-DE') }} m</span>
              <span class="mono small text-muted">Mast {{ mastHeight.toFixed(0) }} m</span>
            </div>
            <div class="hint">Doppelbild anheben, bis seine Wasserlinie die Mastspitze berührt.</div>
          </template>
        </template>

        <template v-else-if="!uzo">
          <button type="button" class="wide touch-btn" :class="{ on: store.optics.binoculars }" @click="toggleZoom">
            Fernglas 8x {{ store.optics.binoculars ? 'AN' : 'AUS' }}
          </button>
        </template>

        <template v-if="optic !== 'gun'">
          <button type="button" class="wide accent touch-btn" @click="sendToTdc">
            {{ optic === 'periscope' && store.optics.stadimeter ? 'Peilung + Entf.' : 'Peilung' }} → TVhRe
          </button>
          <button type="button" class="wide touch-btn" :disabled="!target || !autoFillAllowed" @click="autoFill">
            {{ autoFillAllowed ? 'Zieldaten übernehmen (Hilfe)' : 'Automatik gesperrt (Realistisch)' }}
          </button>
        </template>
      </div>
    </template>

    <!-- Nicht verfügbar -->
    <div v-else class="unavailable">
      <div class="panel card">
        <div class="label">{{ optic === 'gun' ? 'Deckgeschütz' : optic === 'bridge' ? 'Brücke' : 'Angriffssehrohr' }}</div>
        <h3>{{ unavailableText.title }}</h3>
        <p class="text-muted">{{ unavailableText.text }}</p>
        <div class="row-actions">
          <template v-if="optic === 'gun'">
            <q-btn
              v-if="store.uboat.depthMeters <= DEPTH.surfaceMax && manningLeft == null"
              unelevated size="lg" color="amber-8" text-color="black" label="Bedienung an Deck (45 s)" @click="store.manDeckGun(); HAPTIC.action()"
            />
            <q-btn v-else-if="store.uboat.depthMeters > DEPTH.surfaceMax" outline size="lg" color="cyan-4" label="Auftauchen" @click="store.surface(); HAPTIC.detent()" />
          </template>
          <q-btn v-else-if="optic === 'bridge'" outline size="lg" color="cyan-4" label="Auftauchen" @click="store.surface(); HAPTIC.detent()" />
          <template v-else>
            <q-btn v-if="Math.abs(store.uboat.targetDepthMeters - 12) > 0.5" outline size="lg" color="cyan-4" label="Auf Sehrohrtiefe (12 m)" @click="store.periscopeDepth(); HAPTIC.detent()" />
            <q-btn
              v-if="store.uboat.depthMeters >= 9 && store.uboat.depthMeters <= 14 && !store.uboat.periscopeRaised"
              unelevated size="lg" color="amber-8" text-color="black" label="Sehrohr ausfahren" @click="store.togglePeriscope(); HAPTIC.action()"
            />
            <div v-if="store.uboat.depthMeters > 14 && store.uboat.targetDepthMeters <= 14" class="mono small text-muted">
              Boot kommt hoch … {{ Math.round(store.uboat.depthMeters) }} m
            </div>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.optic {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: #000;
  user-select: none;
  touch-action: none;
}
.overlay { position: absolute; inset: 0; pointer-events: none; }
.tape text { font-family: var(--font-mono); font-size: 12px; fill: #e5e7eb; fill-opacity: 0.9; }
.reticle line { stroke: #0b0b0b; stroke-opacity: 0.9; }
.bridge .reticle line { stroke: #f8fafc; stroke-opacity: 0.65; }
.binocular .reticle line { stroke: #0b0b0b; stroke-opacity: 0.85; }
.wash {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: radial-gradient(ellipse at 50% 60%, rgba(40, 90, 80, 0.85), rgba(6, 25, 25, 0.97));
  backdrop-filter: blur(6px);
}
.readout {
  position: absolute;
  padding: 9px 14px;
  background: rgba(14, 18, 19, 0.86);
  border: 1px solid var(--brass-dim);
  border-radius: 5px;
  pointer-events: none;
  box-shadow: 0 3px 12px rgba(0, 0, 0, 0.65);
}
.top-left { top: 12px; left: max(12px, var(--safe-left)); }
.bottom-left { bottom: 72px; left: max(12px, var(--safe-left)); }
.big { font-size: 24px; color: var(--brass-bright); line-height: 1.1; }
.big small { font-size: 12px; color: var(--muted); }
.small { font-size: 12px; }
.target-type { font-family: var(--font-label); font-weight: 700; font-size: 18px; letter-spacing: 0.06em; text-transform: uppercase; color: var(--amber); }

/* Daumen-Feinsteuerung unten mittig */
.nudge-dock {
  position: absolute;
  bottom: 12px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  gap: 5px;
  padding: 4px;
  background: rgba(15, 20, 21, 0.9);
  border: 1px solid var(--brass-dim);
  border-radius: 7px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.7);
}
.nudge-dock button {
  min-inline-size: 48px;
  min-block-size: 46px;
  padding: 0 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(180deg var(--in-oklab), var(--panel-2), var(--panel));
  color: var(--text);
  border: 1px solid var(--line-strong);
  border-radius: 5px;
  cursor: pointer;
}
.nudge-dock .center-btn {
  min-inline-size: 74px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 13px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--brass-bright);
}

.controls-toggle {
  position: absolute;
  top: 12px;
  right: max(12px, var(--safe-right));
  z-index: 15;
  min-inline-size: 48px;
  min-block-size: 48px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(18, 23, 24, 0.92);
  color: var(--brass-bright);
  border: 1px solid var(--brass-dim);
  border-radius: 6px;
  cursor: pointer;
}

.controls {
  position: absolute;
  top: 68px;
  right: max(12px, var(--safe-right));
  width: min(264px, calc(100% - 24px));
  max-height: calc(100% - 144px);
  overflow-y: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: rgba(18, 23, 24, 0.94);
  border: 1px solid var(--brass-dim);
  border-radius: 6px;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.72);
}
.controls .label { font-size: 11px; display: flex; justify-content: space-between; align-items: center; }
.seg { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.seg-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
.controls button {
  min-block-size: 44px;
  padding: 0 8px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 13px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  background: linear-gradient(180deg var(--in-oklab), var(--panel-2), var(--panel));
  color: var(--text);
  border: 1px solid var(--line-strong);
  border-radius: 5px;
  cursor: pointer;
}
.controls button.on { background: var(--cyan); border-color: var(--cyan); color: #0a140d; }
.controls button.accent { background: #4a350d; border-color: var(--brass); color: var(--brass-bright); }
.controls button:disabled { opacity: 0.4; cursor: default; }
.controls .wide { width: 100%; }
.controls button.fire { min-block-size: 54px; font-size: 17px; background: #2a1416; color: #6b4a4c; border-color: #2a1416; }
.controls button.fire.ready { background: radial-gradient(ellipse at 50% 30%, #c83329, #7a1216); color: #fff; border-color: #ef6c5d; }
.gun polygon { fill: #0b0b0b; fill-opacity: 0.85; }
.stadi-info { display: flex; justify-content: space-between; align-items: baseline; }
.range { font-size: 22px; color: var(--amber); }
.hint { font-size: 11px; color: var(--muted); line-height: 1.45; }

.unavailable {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: var(--bg-deep);
}
.card { padding: 24px 28px; width: min(480px, 100%); }
.card h3 { font-family: var(--font-label); font-weight: 700; text-transform: uppercase; letter-spacing: 0.14em; font-size: 24px; margin: 6px 0; }
.card p { font-size: 14px; line-height: 1.55; }
.row-actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-top: 16px; }
</style>
