<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import ThreeViewport from '../three/ThreeViewport.vue'
import { activeOptic, findTargetAtBearing, identify, opticFov } from '../../engine/optics.js'
import { tdcAutoFill, tdcTakeOptics } from '../../engine/TorpedoSystem.js'
import { stadimeterRange } from '../../utils/ballistics.js'
import { normalize180, normalize360 } from '../../utils/geo.js'
import { formatCourse } from '../../utils/format.js'
import { DEPTH } from '../../engine/uboatSpecs.js'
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
  washed.value = optic.value === 'periscope' && info.waterLevel > info.cameraHeight - 0.2
}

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
  // Ohne Stadimeter bleibt die am Rechner eingestellte Entfernung erhalten
  tdcTakeOptics(store, trueBearing.value, useStadi ? stadiRange.value : undefined, {
    source: 'optic',
    rangeSource: 'stadimeter',
    targetName: ident.value?.type ?? null,
  })
  store.addLog(`TVhRe: Peilung ${formatCourse(trueBearing.value)}${useStadi ? `, Entfernung ${Math.round(stadiRange.value)} m` : ''} übernommen.`)
}

function autoFill() {
  if (!target.value) return
  tdcAutoFill(store, target.value)
  store.addLog(`TVhRe: Zieldaten für ${ident.value.type} eingestellt (Hilfe).`)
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
            <stop offset="0.78" stop-color="black" stop-opacity="0" />
            <stop offset="1" stop-color="black" stop-opacity="0.75" />
          </radialGradient>
          <clipPath id="tapeclip"><rect :x="tapeClip.x" :y="0" :width="tapeClip.w" :height="size.h" /></clipPath>
        </defs>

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
        <button class="wide" :disabled="!target" @click="autoFill">Zieldaten automatisch (A)</button>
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
