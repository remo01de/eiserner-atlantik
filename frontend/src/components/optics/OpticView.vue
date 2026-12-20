<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import ThreeViewport from '../three/ThreeViewport.vue'
import { activeOptic, findTargetAtBearing, identify, opticFov } from '../../engine/optics.js'
import { tdcAutoFill, tdcTakeOptics } from '../../engine/TorpedoSystem.js'
import { stadimeterRange } from '../../utils/ballistics.js'
import { normalize180, normalize360 } from '../../utils/geo.js'
import { formatCourse } from '../../utils/format.js'
import { DEPTH, getRealism } from '../../engine/uboatSpecs.js'
import { estimateRange, GUN } from '../../engine/DeckGun.js'

const props = defineProps({
  /** 'bridge' | 'periscope' | 'auto' (TVhRe: Sehrohr getaucht, UZO aufgetaucht) */
  mode: { type: String, default: 'bridge' },
  compact: { type: Boolean, default: false },
})

const store = useGameStore()
const root = ref(null)
const size = ref({ w: 800, h: 600 })
const pitch = ref(0)
const washed = ref(false)
const washLevel = ref(0) // 0…1 sanfter Wellenschlag an der Sehrohrlinse
const wetness = ref(0.28) // 0…1 Wassertropfen auf dem Okular (trocknen langsam ab)
const wavePhase = ref(0)
const rainPhase = ref(0)
let lastInfoTs = 0

// Feste prozedurale Tropfenpositionen in normierten Okular-Koordinaten (-1…1)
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
/** Sehrohr und Geschützvisier haben ein rundes Okular. */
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
  if (circular.value) return Math.min(size.value.w, size.value.h) * 0.46
  return Math.min(size.value.h * 0.44, size.value.w * 0.27)
})
const span = computed(() => {
  if (circular.value) return radius.value * 2
  if (binocular.value) return radius.value * 3.2
  return size.value.w
})
const pxPerDeg = (deg) => (span.value / 2) * (Math.tan((deg * Math.PI) / 180) / Math.tan((fov.value * Math.PI) / 360))

// Sehrohrkopf über Wasser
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
  set: (v) => (store.optics.stadimeterAngle = 0.05 * Math.pow(120, v)),
})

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
  // Auf der Brücke Platz für die Kopfzeile links und die Bedienelemente rechts freihalten
  const left = 185
  const right = 255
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
  return 'Feuer!'
})
const manningLeft = computed(() => {
  const g = gunState.value
  return g?.manningUntilMs ? Math.max(0, Math.ceil((g.manningUntilMs - store.campaign.worldTimeMs) / 1000)) : null
})
function adjustRange(d) {
  store.setGunRange(gunState.value.rangeSetting + d)
}
function estimate() {
  if (!target.value) return
  store.setGunRange(estimateRange(target.value))
  store.addLog(`Entfernung geschätzt: ${gunState.value.rangeSetting.toLocaleString('de-DE')} m.`)
}

// Fadenkreuz-Teilung (Strichplatte, 1 Strich = 1/16 der halben Okularbreite)
const milTicks = computed(() => Array.from({ length: 9 }, (_, i) => (i - 4) * (radius.value / 8)))

// --- Steuerung ---------------------------------------------------------
let drag = null
function onPointerDown(ev) {
  if (!available.value || ev.button !== 0 || ev.target.closest('.controls, .unavailable, button, a, input')) return
  drag = { x: ev.clientX, y: ev.clientY }
  root.value.setPointerCapture(ev.pointerId)
}
function onPointerMove(ev) {
  if (!drag) return
  const dpp = fov.value / span.value
  const dx = ev.clientX - drag.x
  const dy = ev.clientY - drag.y
  drag = { x: ev.clientX, y: ev.clientY }
  turn(-dx * dpp)
  if (optic.value === 'bridge') pitch.value = Math.max(-20, Math.min(25, pitch.value + dy * dpp))
}
function onPointerUp() {
  drag = null
}
function onWheel(ev) {
  if (optic.value === 'gun') {
    adjustRange(-Math.sign(ev.deltaY) * (ev.shiftKey ? 200 : 50))
    return
  }
  if (optic.value === 'periscope' && store.optics.stadimeter) {
    stadiSlider.value = Math.min(1, Math.max(0, stadiSlider.value - ev.deltaY * 0.0006))
  }
}
function turn(deg) {
  store.optics[yawKey.value] = normalize180(yaw.value + deg)
}

function toggleZoom() {
  if (optic.value === 'periscope') store.optics.periscopeZoom = store.optics.periscopeZoom === 'high' ? 'low' : 'high'
  else if (!uzo.value) store.optics.binoculars = !store.optics.binoculars
}

function sendToTdc() {
  if (!available.value || optic.value === 'gun') return
  const useStadi = optic.value === 'periscope' && store.optics.stadimeter
  const shipId = target.value?.ship?.id ?? null
  // Ohne Stadimeter bleibt die am Rechner eingestellte Entfernung erhalten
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
}

const autoFillAllowed = computed(() => getRealism(store.campaign.realism).tdcAutoFill)

function autoFill() {
  if (!target.value) return
  if (tdcAutoFill(store, target.value)) {
    store.addLog(`TVhRe: Zieldaten für ${ident.value.type} eingestellt (Hilfe).`)
  }
}

function onKey(ev) {
  const el = ev.target
  if (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement ||
    el instanceof HTMLButtonElement ||
    el?.isContentEditable ||
    el?.closest?.('.tdc, [role="slider"], button, input, textarea, select')
  ) {
    return
  }
  const fast = ev.shiftKey ? 5 : 1
  switch (ev.key) {
    case 'ArrowLeft': turn(-0.5 * fast * (fov.value / 10)); ev.preventDefault(); break
    case 'ArrowRight': turn(0.5 * fast * (fov.value / 10)); ev.preventDefault(); break
    case 'ArrowUp': if (optic.value === 'gun') { adjustRange(ev.shiftKey ? 200 : 50); ev.preventDefault(); break }
      if (optic.value === 'bridge') pitch.value = Math.min(25, pitch.value + 1); ev.preventDefault(); break
    case 'ArrowDown': if (optic.value === 'gun') { adjustRange(ev.shiftKey ? -200 : -50); ev.preventDefault(); break }
      if (optic.value === 'bridge') pitch.value = Math.max(-20, pitch.value - 1); ev.preventDefault(); break
    case 'b': case 'B': if (optic.value === 'bridge') toggleZoom(); break
    case 'z': case 'Z': toggleZoom(); break
    case 'r': case 'R': if (optic.value === 'periscope') store.optics.stadimeter = !store.optics.stadimeter; break
    case 'Enter': if (optic.value !== 'gun') sendToTdc(); break
    case 'a': case 'A': if (optic.value !== 'gun') autoFill(); break
    case 'e': case 'E': if (optic.value === 'gun') estimate(); break
    case 'Home': store.optics[yawKey.value] = 0; break
    default: return
  }
}

let ro = null
onMounted(() => {
  ro = new ResizeObserver(() => {
    if (root.value) size.value = { w: root.value.clientWidth, h: root.value.clientHeight }
  })
  ro.observe(root.value)
  window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  ro?.disconnect()
  window.removeEventListener('keydown', onKey)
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
  if (store.uboat.depthMeters <= DEPTH.surfaceMax) return { title: 'Boot ist aufgetaucht', text: 'Über Wasser wird von der Brücke aus beobachtet (F2), angegriffen mit der UZO (F4).' }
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
    @wheel.prevent="onWheel"
  >
    <template v-if="available">
      <ThreeViewport :get-view="getView" :on-info="onInfo" />
      <div v-if="washed" class="wash" />

      <svg class="overlay" :width="size.w" :height="size.h">
        <defs>
          <mask id="eyepiece">
            <rect x="0" y="0" :width="size.w" :height="size.h" fill="white" />
            <circle v-if="circular" :cx="cx" :cy="cy" :r="radius" fill="black" />
            <template v-else-if="binocular">
              <circle :cx="cx - radius * 0.6" :cy="cy" :r="radius" fill="black" />
              <circle :cx="cx + radius * 0.6" :cy="cy" :r="radius" fill="black" />
            </template>
          </mask>
          <radialGradient id="vignette">
            <stop offset="0.72" stop-color="black" stop-opacity="0" />
            <stop offset="0.9" stop-color="#041013" stop-opacity="0.32" />
            <stop offset="1" stop-color="black" stop-opacity="0.82" />
          </radialGradient>
          <radialGradient id="lensTint" cx="46%" cy="42%" r="60%">
            <stop offset="0" stop-color="#a5d8dd" stop-opacity="0.04" />
            <stop offset="0.75" stop-color="#193b40" stop-opacity="0.03" />
            <stop offset="0.95" stop-color="#0b2830" stop-opacity="0.16" />
            <stop offset="1" stop-color="#021014" stop-opacity="0.42" />
          </radialGradient>
          <linearGradient id="waveWashGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#87b7b5" stop-opacity="0.62" />
            <stop offset="0.14" stop-color="#2c6360" stop-opacity="0.82" />
            <stop offset="1" stop-color="#061d1e" stop-opacity="0.96" />
          </linearGradient>
          <clipPath id="lensClip"><circle :cx="cx" :cy="cy" :r="radius" /></clipPath>
          <clipPath id="tapeclip"><rect :x="tapeClip.x" :y="0" :width="tapeClip.w" :height="size.h" /></clipPath>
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
        <g v-if="optic === 'periscope'" clip-path="url(#lensClip)">
          <circle :cx="cx" :cy="cy" :r="radius" fill="url(#lensTint)" />
          <!-- Subtiler Glasreflex & chromatischer Linsenrand -->
          <circle :cx="cx" :cy="cy" :r="radius - 2.5" fill="none" stroke="#62b6c2" stroke-opacity="0.12" stroke-width="3" />
          <circle :cx="cx" :cy="cy" :r="radius - 5" fill="none" stroke="#d99a5b" stroke-opacity="0.08" stroke-width="1.5" />
          <path
            :d="`M ${cx - radius * 0.62} ${cy - radius * 0.56} A ${radius * 0.85} ${radius * 0.85} 0 0 1 ${cx + radius * 0.42} ${cy - radius * 0.72}`"
            fill="none" stroke="#dff2f5" stroke-opacity="0.09" stroke-width="2.5" stroke-linecap="round"
          />
          <!-- Wassertropfen auf der Sehrohrlinse -->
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
          <!-- Dynamischer Wellenschlag von unten über die Linse -->
          <path v-if="washPath" :d="washPath" fill="url(#waveWashGrad)" />
        </g>

        <!-- Okularmaske -->
        <rect v-if="circular || binocular" x="0" y="0" :width="size.w" :height="size.h" fill="#020405" mask="url(#eyepiece)" />
        <circle v-if="circular" :cx="cx" :cy="cy" :r="radius" fill="url(#vignette)" />
        <circle v-if="circular" :cx="cx" :cy="cy" :r="radius" fill="none" stroke="#1b2228" stroke-width="3" />


        <!-- Gradskala -->
        <g clip-path="url(#tapeclip)" class="tape">
          <line :x1="tapeClip.x" :y1="tapeY" :x2="tapeClip.x + tapeClip.w" :y2="tapeY" stroke="#e5e7eb" stroke-opacity="0.35" />
          <g v-for="(t, i) in tapeTicks" :key="i">
            <line :x1="t.x" :y1="tapeY" :x2="t.x" :y2="tapeY + (t.major ? 10 : 5)" stroke="#e5e7eb" stroke-opacity="0.8" />
            <text v-if="t.label" :x="t.x" :y="tapeY - 5" text-anchor="middle">{{ t.label }}</text>
          </g>
          <polygon :points="`${cx},${tapeY + 13} ${cx - 5},${tapeY + 21} ${cx + 5},${tapeY + 21}`" fill="#f59e0b" />
        </g>

        <!-- Fadenkreuz -->
        <!-- Geschützvisier: Fadenkreuz mit Vorhaltmarken -->
        <g v-if="optic === 'gun'" class="reticle gun">
          <line :x1="cx - radius" :y1="cy" :x2="cx - 10" :y2="cy" stroke-width="1.5" />
          <line :x1="cx + 10" :y1="cy" :x2="cx + radius" :y2="cy" stroke-width="1.5" />
          <line :x1="cx" :y1="cy + 10" :x2="cx" :y2="cy + radius" stroke-width="1.5" />
          <line :x1="cx" :y1="cy - radius + 40" :x2="cx" :y2="cy - 10" stroke-width="1" />
          <polygon v-for="(o, i) in [-2, -1, 1, 2]" :key="'g' + i"
            :points="`${cx + o * radius * 0.18},${cy - 4} ${cx + o * radius * 0.18 - 5},${cy - 14} ${cx + o * radius * 0.18 + 5},${cy - 14}`" />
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

      <!-- Kopfzeile -->
      <div class="readout top-left">
        <div class="label">{{ uzo ? 'UZO · Überwasserzieloptik' : optic === 'gun' ? '8,8-cm-Geschütz · Visier' : optic === 'periscope' ? 'Angriffssehrohr' : binocular ? 'Brücke · Fernglas 8x' : 'Brücke' }}</div>
        <div class="mono big">{{ formatCourse(trueBearing) }} <small>rw</small></div>
        <div class="mono small">{{ relativeText }}</div>
      </div>

      <!-- Zielansprache -->
      <div v-if="ident" class="readout bottom-left">
        <div class="label">Ziel im Fadenkreuz</div>
        <div class="target-type">{{ ident.type }}</div>
        <div class="mono small">{{ ident.tonsText }} · Masthöhe {{ ident.mastHeight.toFixed(0) }} m</div>
        <div v-if="ident.state === 'sinking' || ident.state === 'damaged'" class="mono small text-amber">
          {{ ident.state === 'sinking' ? 'sinkt' : 'beschädigt' }}
        </div>
      </div>

      <!-- Bedienelemente -->
      <div class="controls" :class="{ compact }">
        <template v-if="optic === 'gun'">
          <div class="label">Visier · Entfernung</div>
          <div class="mono range">{{ gunState.rangeSetting.toLocaleString('de-DE') }} m</div>
          <q-slider
            :model-value="gunState.rangeSetting" :min="GUN.minRange" :max="GUN.maxRange" :step="25" color="amber" dense
            @update:model-value="(v) => store.setGunRange(v)"
          />
          <div class="seg">
            <button @click="adjustRange(-100)">− 100 m</button>
            <button @click="adjustRange(100)">+ 100 m</button>
          </div>
          <button class="wide" :disabled="!target" @click="estimate">Entfernung schätzen (E)</button>
          <button class="wide fire" :class="{ ready: gunReady }" :disabled="!gunReady" @click="store.fireDeckGun()">{{ gunStatus }} ␣</button>
          <div class="mono small">Munition {{ gunState.ammo }} / {{ GUN.rounds }}</div>
          <button class="wide" @click="store.unmanDeckGun()">Bedienung einsteigen</button>
          <div class="hint">↑↓ / Rad: Visier · ←→ drehen · E schätzen · Leertaste Feuer · G Brücke</div>
        </template>
        <template v-else-if="optic === 'periscope'">
          <div class="label">Vergrößerung</div>
          <div class="seg">
            <button :class="{ on: store.optics.periscopeZoom === 'low' }" @click="store.optics.periscopeZoom = 'low'">1,5x</button>
            <button :class="{ on: store.optics.periscopeZoom === 'high' }" @click="store.optics.periscopeZoom = 'high'">6x</button>
          </div>
          <div class="label q-mt-sm">Sehrohrhöhe <span class="mono">{{ headHeight.toFixed(1) }} m</span></div>
          <q-slider v-model="store.optics.periscopeExtension" :min="0" :max="1" :step="0.05" color="cyan-4" dense />
          <div class="label q-mt-sm">
            <q-toggle v-model="store.optics.stadimeter" dense size="xs" color="amber" label="Stadimeter (R)" />
          </div>
          <template v-if="store.optics.stadimeter">
            <q-slider v-model="stadiSlider" :min="0" :max="1" :step="0.001" color="amber" dense />
            <div class="mono small">θ = {{ store.optics.stadimeterAngle.toFixed(2) }}°</div>
            <div class="mono small">
              Mast {{ mastHeight.toFixed(0) }} m
              <span v-if="!ident" class="text-muted">(angenommen)</span>
            </div>
            <div class="mono range">{{ Math.round(stadiRange).toLocaleString('de-DE') }} m</div>
            <div class="hint">Doppelbild anheben (Regler oder Mausrad), bis seine Wasserlinie die Mastspitze des Ziels berührt.</div>
          </template>
        </template>
        <template v-else-if="!uzo">
          <button class="wide" :class="{ on: store.optics.binoculars }" @click="toggleZoom">Fernglas (B)</button>
        </template>
        <template v-if="optic !== 'gun'">
        <button class="wide accent" title="Enter" @click="sendToTdc">{{ optic === 'periscope' && store.optics.stadimeter ? 'Peilung + Entf.' : 'Peilung' }} → TVhRe ⏎</button>
        <button class="wide" :disabled="!target || !autoFillAllowed" :title="autoFillAllowed ? 'Taste A' : 'Im Realismusgrad Realistisch deaktiviert'" @click="autoFill">
          {{ autoFillAllowed ? 'Zieldaten automatisch (A)' : 'Automatik gesperrt (Realistisch)' }}
        </button>
        <div class="hint">Ziehen / ←→ drehen{{ optic === 'periscope' ? ' · Z Zoom · Rad: Stadimeter' : ' · ↑↓ neigen' }} · Pos1: voraus</div>
        </template>
      </div>
    </template>

    <div v-else class="unavailable">
      <div class="panel card">
        <div class="label">{{ optic === 'gun' ? 'F2 · Deckgeschütz' : optic === 'bridge' ? 'F2 · Brücke' : 'F3 · Angriffssehrohr' }}</div>
        <h3>{{ unavailableText.title }}</h3>
        <p class="text-muted">{{ unavailableText.text }}</p>
        <div class="row-actions">
          <template v-if="optic === 'gun'">
            <q-btn
              v-if="store.uboat.depthMeters <= DEPTH.surfaceMax && manningLeft == null"
              unelevated color="amber-8" text-color="black" label="Geschützbedienung an Deck (45 s)" @click="store.manDeckGun()"
            />
            <q-btn v-else-if="store.uboat.depthMeters > DEPTH.surfaceMax" outline color="cyan-4" label="Auftauchen (S)" @click="store.surface()" />
          </template>
          <q-btn v-else-if="optic === 'bridge'" outline color="cyan-4" label="Auftauchen (S)" @click="store.surface()" />
          <template v-else>
            <q-btn v-if="Math.abs(store.uboat.targetDepthMeters - 12) > 0.5" outline color="cyan-4" label="Sehrohrtiefe (P)" @click="store.periscopeDepth()" />
            <q-btn
              v-if="store.uboat.depthMeters >= 9 && store.uboat.depthMeters <= 14 && !store.uboat.periscopeRaised"
              unelevated color="amber-8" text-color="black" label="Sehrohr ausfahren" @click="store.togglePeriscope()"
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
.optic { position: absolute; inset: 0; overflow: hidden; background: #000; user-select: none; cursor: grab; }
.optic:active { cursor: grabbing; }
.overlay { position: absolute; inset: 0; pointer-events: none; }
.tape text { font-family: var(--font-mono); font-size: 11px; fill: #e5e7eb; fill-opacity: 0.85; }
.reticle line { stroke: #0b0b0b; stroke-opacity: 0.9; }
.bridge .reticle line { stroke: #f8fafc; stroke-opacity: 0.6; }
.binocular .reticle line { stroke: #0b0b0b; stroke-opacity: 0.85; }
.wash {
  position: absolute; inset: 0; pointer-events: none;
  background: radial-gradient(ellipse at 50% 60%, rgba(40, 90, 80, 0.85), rgba(6, 25, 25, 0.97));
  backdrop-filter: blur(6px);
}
.readout {
  position: absolute; padding: 8px 12px; background: rgba(14, 18, 19, 0.84); border: 1px solid var(--brass-dim);
  border-radius: 3px; pointer-events: none; box-shadow: 0 3px 10px rgba(0, 0, 0, 0.6);
}
.top-left { top: 12px; left: 12px; }
.bottom-left { bottom: 12px; left: 12px; }
.big { font-size: 22px; color: var(--brass-bright); line-height: 1.1; }
.big small { font-size: 11px; color: var(--muted); }
.small { font-size: 11px; }
.target-type { font-family: var(--font-label); font-weight: 700; font-size: 16px; letter-spacing: 0.06em; text-transform: uppercase; color: var(--amber); }
.controls {
  position: absolute; top: 12px; right: 12px; width: 230px; padding: 10px 12px; display: flex; flex-direction: column; gap: 6px;
  background: rgba(18, 23, 24, 0.9); border: 1px solid var(--brass-dim); border-radius: 3px; cursor: default;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.65);
}
.controls .label { font-size: 10px; display: flex; justify-content: space-between; align-items: center; }
.seg { display: grid; grid-template-columns: 1fr 1fr; gap: 3px; }
.controls button {
  height: 26px; font-family: var(--font-label); font-weight: 700; font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase;
  background: var(--panel-2); color: var(--muted); border: 1px solid var(--line); border-radius: 2px; cursor: pointer;
}
.controls button:hover:not(:disabled) { color: var(--text); border-color: var(--line-strong); }
.controls button.on { background: var(--cyan); border-color: var(--cyan); color: var(--bg); }
.controls button.accent { background: #3b2a0a; border-color: var(--amber-dim); color: var(--amber); }
.controls button:disabled { opacity: 0.4; cursor: default; }
.controls .wide { width: 100%; }
.controls button.fire { height: 38px; font-size: 14px; background: #2a1416; color: #6b4a4c; border-color: #2a1416; }
.controls button.fire.ready { background: radial-gradient(ellipse at 50% 30%, #c0262d, #7a1216); color: #fff; border-color: #3d0a0c; }
.gun polygon { fill: #0b0b0b; fill-opacity: 0.85; }
.range { font-size: 20px; color: var(--amber); }
.hint { font-size: 10px; color: var(--muted); line-height: 1.4; }
.unavailable { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: var(--bg-deep); cursor: default; }
.card { padding: 22px 26px; width: min(460px, 90%); }
.card h3 { font-family: var(--font-label); font-weight: 700; text-transform: uppercase; letter-spacing: 0.14em; font-size: 22px; margin: 6px 0; }
.card p { font-size: 13px; }
.row-actions { display: flex; gap: 8px; align-items: center; margin-top: 12px; }
</style>
