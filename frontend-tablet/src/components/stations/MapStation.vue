<script setup>
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import { MapRenderer, MapView, estimateMarkerPosition } from '../../engine/MapRenderer.js'
import { isLand } from '../../data/coastline.js'
import { bearingDeg, distanceNm, interceptSolution } from '../../utils/geo.js'
import { gridLabel } from '../../utils/marineGrid.js'
import { contactIcon, formatContactLine, formatCourse, formatDuration, formatEta, formatLatLon, formatShortDateTime, formatTime } from '../../utils/format.js'
import { tdcPreviewTracks } from '../../engine/TorpedoSystem.js'
import { DEPTH, getRealism, ordersFor } from '../../engine/uboatSpecs.js'
import { HAPTIC } from '../../utils/haptics.js'

const emit = defineEmits(['open-helm'])

const store = useGameStore()
const wrap = ref(null)
const canvas = ref(null)
const follow = ref(true)
const tool = ref('pan') // 'pan' | 'waypoint' | 'ruler' | 'intercept'
const sideOpen = ref(typeof window !== 'undefined' ? window.innerWidth >= 1060 : true)
const lastTouchPos = ref(null) // { lat, lon }
const ruler = ref(null) // { from, to, fromBoat }
const intercept = ref(null) // { type: 'contact'|'marker', id }
const interceptOrderKey = ref(null)

watch(intercept, () => {
  interceptOrderKey.value = null
})

const view = new MapView()
if (import.meta.env.DEV) window.__mapView = view
let renderer = null
let raf = 0
let resizeObs = null
let active = true

onDeactivated(() => { active = false })
onActivated(() => { active = true; resize() })

// ---------------------------------------------------------------------------
// Ziel-Auflösung für Abfangkurs
// ---------------------------------------------------------------------------

function resolveTarget(targetRef) {
  if (!targetRef) return null
  if (targetRef.type === 'contact') {
    const c = store.contacts.find((x) => x.entityId === targetRef.id)
    if (!c || c.lat == null) return null
    return { label: c.label, lat: c.lat, lon: c.lon, course: c.course, speed: c.speed, source: c.lost ? 'letzte Sichtung' : 'Sichtkontakt' }
  }
  const m = store.radioLog.find((x) => x.id === targetRef.id)?.marker
  if (!m) return null
  const est = estimateMarkerPosition(m, store.campaign.worldTimeMs)
  return { label: m.label, lat: est.lat, lon: est.lon, course: m.course, speed: m.speed, source: `BdU-Meldung ${formatShortDateTime(m.timeMs)}` }
}

const interceptInfo = computed(() => {
  const target = resolveTarget(intercept.value)
  if (!target) return null
  void store.campaign.worldTimeMs
  const own = { lat: store.uboat.lat, lon: store.uboat.lon }
  const submerged = store.isSubmerged
  const speeds = ordersFor(submerged, store.campaign.boatType).filter((o) => o.knots > 0)
  const options = speeds.map((o) => ({ order: o, sol: interceptSolution(own, target, o.knots) }))
  const selected =
    options.find((o) => o.order.key === interceptOrderKey.value && o.sol) ??
    options.find((o) => o.sol) ??
    null
  return {
    target,
    options,
    selectedKey: selected?.order.key ?? null,
    selectedOrder: selected?.order ?? null,
    solution: selected?.sol ?? null,
    distance: distanceNm(own.lat, own.lon, target.lat, target.lon),
    bearing: bearingDeg(own.lat, own.lon, target.lat, target.lon),
  }
})

const rulerInfo = computed(() => {
  const r = ruler.value
  if (!r) return null
  const d = distanceNm(r.from.lat, r.from.lon, r.to.lat, r.to.lon)
  const b = bearingDeg(r.from.lat, r.from.lon, r.to.lat, r.to.lon)
  const v = Math.abs(store.uboat.speedKnots)
  const lines = [`${d.toFixed(1)} sm · rw ${formatCourse(b)}`]
  if (v > 0.5) lines.push(`${formatDuration(d / v)} bei ${v.toFixed(1)} kn`)
  lines.push(gridLabel(r.to.lat, r.to.lon))
  return { ...r, lines }
})

// ---------------------------------------------------------------------------
// Zeichnen
// ---------------------------------------------------------------------------

function frame() {
  raf = requestAnimationFrame(frame)
  if (!renderer || !active || view.width < 1 || view.height < 1) return
  if (follow.value) {
    view.centerLat = store.uboat.lat
    view.centerLon = store.uboat.lon
  }
  renderer.render({
    uboat: store.uboat,
    env: store.environment,
    contacts: store.contacts,
    liveConvoys: getRealism(store.campaign.realism).mapLiveConvoys
      ? store.entities.filter((e) => e.kind === 'convoy')
      : null,
    wolfpack: store.entities.filter((e) => e.kind === 'wolfpack'),
    hydrophoneBearings: store.hydrophoneBearings,
    tdcPreview: tdcPreviewTracks(store),
    torpedoes: store.entities.filter((e) => e.kind === 'torpedo'),
    markers: store.visibleMarkers,
    now: store.campaign.worldTimeMs,
    ruler: rulerInfo.value,
    intercept: interceptInfo.value,
  })
}

function resize() {
  const el = wrap.value
  if (!el || !renderer || el.clientWidth < 1 || el.clientHeight < 1) return
  renderer.resize(el.clientWidth, el.clientHeight, window.devicePixelRatio || 1)
}

onMounted(() => {
  renderer = new MapRenderer(canvas.value, view)
  view.centerLat = store.uboat.lat
  view.centerLon = store.uboat.lon
  resize()
  view.scale = wrap.value.clientWidth / (22 * (Math.PI / 180))
  resizeObs = new ResizeObserver(resize)
  resizeObs.observe(wrap.value)
  frame()
  if (store.ui.mapFocus) applyFocus(store.ui.mapFocus)
})

onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  resizeObs?.disconnect()
})

function applyFocus(f) {
  follow.value = false
  view.centerLat = f.lat
  view.centerLon = f.lon
  view.clamp()
}
watch(() => store.ui.mapFocus, (f) => f && applyFocus(f))

// ---------------------------------------------------------------------------
// Multi-Touch & Finger-Gesten (1-Finger-Ziehen, 2-Finger-Pinch-Zoom, Modi)
// ---------------------------------------------------------------------------

const pointers = new Map() // pointerId -> { x, y }
let single = null // { id, start, last, moved, fromGeo }
let pinch = null // { dist, mid }

function localPoint(ev) {
  const rect = canvas.value.getBoundingClientRect()
  return { x: ev.clientX - rect.left, y: ev.clientY - rect.top }
}

function hitWaypoint(pt, radius = 26) {
  return store.uboat.waypoints.findIndex((wp) => {
    const p = view.project(wp.lat, wp.lon)
    return Math.hypot(p.x - pt.x, p.y - pt.y) < radius
  })
}

function hitTarget(pt, radius = 34) {
  let best = null
  let bestD = radius
  for (const c of store.contacts) {
    if (c.lat == null) continue
    const p = view.project(c.lat, c.lon)
    const d = Math.hypot(p.x - pt.x, p.y - pt.y)
    if (d < bestD) { bestD = d; best = { type: 'contact', id: c.entityId } }
  }
  for (const m of store.visibleMarkers) {
    if (m.marker.area) continue
    for (const pos of [estimateMarkerPosition(m.marker, store.campaign.worldTimeMs), m.marker]) {
      const p = view.project(pos.lat, pos.lon)
      const d = Math.hypot(p.x - pt.x, p.y - pt.y)
      if (d < bestD) { bestD = d; best = { type: 'marker', id: m.id } }
    }
  }
  return best
}

function twoPointerState() {
  const pts = Array.from(pointers.values())
  const a = pts[0]
  const b = pts[1]
  return {
    dist: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)),
    mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
  }
}

function onPointerDown(ev) {
  const pt = localPoint(ev)
  canvas.value.setPointerCapture(ev.pointerId)
  pointers.set(ev.pointerId, pt)
  lastTouchPos.value = view.unproject(pt.x, pt.y)

  if (pointers.size === 2) {
    // Übergang in 2-Finger-Pinch-Zoom + Pan
    single = null
    pinch = twoPointerState()
    return
  }
  if (pointers.size === 1) {
    single = {
      id: ev.pointerId,
      start: pt,
      last: pt,
      moved: false,
      fromGeo: view.unproject(pt.x, pt.y),
    }
  }
}

function onPointerMove(ev) {
  const pt = localPoint(ev)
  if (!pointers.has(ev.pointerId)) return
  pointers.set(ev.pointerId, pt)
  lastTouchPos.value = view.unproject(pt.x, pt.y)

  if (pointers.size === 2 && pinch) {
    const next = twoPointerState()
    const factor = next.dist / pinch.dist
    const dx = next.mid.x - pinch.mid.x
    const dy = next.mid.y - pinch.mid.y
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
      follow.value = false
      view.panBy(dx, dy)
    }
    if (Math.abs(factor - 1) > 0.002) {
      if (follow.value) view.zoomAt(factor, view.width / 2, view.height / 2)
      else view.zoomAt(factor, next.mid.x, next.mid.y)
    }
    pinch = next
    return
  }

  if (pointers.size === 1 && single && single.id === ev.pointerId) {
    if (Math.hypot(pt.x - single.start.x, pt.y - single.start.y) > 8) single.moved = true
    if (!single.moved) return
    if (tool.value === 'ruler') {
      ruler.value = { from: single.fromGeo, to: view.unproject(pt.x, pt.y) }
    } else {
      follow.value = false
      view.panBy(pt.x - single.last.x, pt.y - single.last.y)
    }
    single.last = pt
  }
}

function onPointerUp(ev) {
  const pt = localPoint(ev)
  pointers.delete(ev.pointerId)

  if (pointers.size < 2) pinch = null
  if (!single || single.id !== ev.pointerId) {
    if (pointers.size === 0) single = null
    return
  }

  const s = single
  single = null
  if (s.moved) return

  // Einzeltippen je nach aktivem Karten-Werkzeug
  if (tool.value === 'waypoint') {
    const idx = hitWaypoint(pt)
    if (idx >= 0) {
      store.uboat.waypoints.splice(idx, 1)
      HAPTIC.tap()
      return
    }
    const p = view.unproject(pt.x, pt.y)
    if (isLand(p.lat, p.lon)) {
      store.addLog('Wegpunkt liegt an Land – Kurs ins offene Wasser setzen.', 'warn')
      HAPTIC.alarm()
      return
    }
    store.addWaypoint(p.lat, p.lon)
    HAPTIC.detent()
    return
  }

  if (tool.value === 'ruler') {
    intercept.value = null
    ruler.value = {
      from: { lat: store.uboat.lat, lon: store.uboat.lon },
      to: view.unproject(pt.x, pt.y),
      fromBoat: true,
    }
    HAPTIC.tap()
    return
  }

  if (tool.value === 'intercept') {
    const target = hitTarget(pt, 42)
    if (target) {
      intercept.value = target
      ruler.value = null
      HAPTIC.detent()
    } else {
      store.addLog('Kein Kontakt oder BdU-Zeichen an dieser Stelle – direkt auf ein Ziel tippen.', 'info')
    }
    return
  }

  // Standard-Modus 'pan': Tippen auf Ziel öffnet Koppel-Vektor, Tippen auf Wegpunkt entfernt ihn
  const target = hitTarget(pt, 32)
  if (target) {
    intercept.value = target
    ruler.value = null
    HAPTIC.detent()
    return
  }
  const wpIdx = hitWaypoint(pt, 24)
  if (wpIdx >= 0) {
    store.uboat.waypoints.splice(wpIdx, 1)
    HAPTIC.tap()
  }
}

function onPointerCancel(ev) {
  pointers.delete(ev.pointerId)
  if (pointers.size < 2) pinch = null
  if (single?.id === ev.pointerId) single = null
}

function zoom(f) {
  view.zoomAt(f, view.width / 2, view.height / 2)
  HAPTIC.tap()
}

function centerOnBoat() {
  follow.value = true
  HAPTIC.tap()
}

function selectTool(t) {
  tool.value = t
  HAPTIC.tap()
}

function clearOverlays() {
  ruler.value = null
  intercept.value = null
  HAPTIC.tap()
}

function applyIntercept() {
  const info = interceptInfo.value
  if (!info?.solution) return
  store.clearWaypoints()
  store.addWaypoint(info.solution.lat, info.solution.lon)
  if (info.selectedOrder) store.setTelegraph(info.selectedOrder.key)
  store.addLog(
    `Abfangkurs auf ${info.target.label} angelegt: ${formatCourse(info.solution.course)}${info.selectedOrder ? ` (${info.selectedOrder.label})` : ''}.`,
  )
  HAPTIC.action()
  intercept.value = null
  interceptOrderKey.value = null
}

function openContactIntercept(c) {
  if (c.lat == null) return
  if (window.innerWidth <= 900) sideOpen.value = false
  applyFocus({ lat: c.lat, lon: c.lon })
  intercept.value = { type: 'contact', id: c.entityId }
  ruler.value = null
  HAPTIC.detent()
}

function contactLine(c) {
  return formatContactLine(c, store.uboat)
}

function focusContact(c) {
  if (c.lat == null) return
  if (window.innerWidth <= 900) sideOpen.value = false
  applyFocus({ lat: c.lat, lon: c.lon })
  HAPTIC.tap()
}

const submergedHint = computed(() => store.uboat.depthMeters > DEPTH.periscopeMax && !store.environment.hydrophoneActive)

const waypointRows = computed(() => {
  const u = store.uboat
  const spd = Math.abs(u.speedKnots) > 0.3 ? Math.abs(u.speedKnots) : Math.abs(u.targetSpeedKnots)
  let prev = { lat: u.lat, lon: u.lon }
  let cumNm = 0
  return u.waypoints.map((wp, i) => {
    cumNm += distanceNm(prev.lat, prev.lon, wp.lat, wp.lon)
    prev = wp
    const hours = spd > 0.3 ? cumNm / spd : null
    return {
      index: i + 1,
      idx: i,
      grid: gridLabel(wp.lat, wp.lon),
      distNm: cumNm,
      etaClock: hours != null ? formatEta(store.campaign.worldTimeMs + hours * 3600000, store.campaign.worldTimeMs) : null,
    }
  })
})

const arrivalModes = [
  { id: 'pause', label: 'Pause' },
  { id: 'stop', label: 'Stopp' },
  { id: 'continue', label: 'Weiter' },
]

const toolDefs = [
  { id: 'pan', icon: 'pan_tool', label: 'Karte' },
  { id: 'waypoint', icon: 'add_location_alt', label: 'Wegpunkt' },
  { id: 'ruler', icon: 'straighten', label: 'Lineal' },
  { id: 'intercept', icon: 'near_me', label: 'Abfangen' },
]

const toolHint = computed(() => {
  switch (tool.value) {
    case 'waypoint': return 'Ins Wasser tippen: Wegpunkt setzen · Auf Wegpunkt tippen: löschen · 2 Finger: Zoom'
    case 'ruler': return 'Ziehen: Abstand messen · Tippen: Abstand ab eigenem Boot'
    case 'intercept': return 'Auf Kontakt oder BdU-Marke tippen: Abfangkurs berechnen'
    default: return '1 Finger: Ziehen · 2 Finger: Zoomen · Auf Ziel tippen: Abfangkurs'
  }
})
</script>

<template>
  <div class="map-station">
    <div ref="wrap" class="map-wrap">
      <canvas
        ref="canvas"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerCancel"
        @contextmenu.prevent
      />

      <!-- Karten-Werkzeugleiste (ersetzt Rechtsklick / Tastatur) -->
      <div class="tool-bar" role="toolbar" aria-label="Karten-Werkzeuge">
        <button
          v-for="t in toolDefs"
          :key="t.id"
          type="button"
          class="tool-btn touch-btn"
          :aria-pressed="tool === t.id"
          @click="selectTool(t.id)"
        >
          <q-icon :name="t.icon" size="20px" aria-hidden="true" />
          <span>{{ t.label }}</span>
        </button>
      </div>

      <!-- Zoom & Boot-Folgen links unten -->
      <div class="zoom-bar" role="toolbar" aria-orientation="vertical" aria-label="Karten-Zoom">
        <button type="button" class="touch-btn" :aria-pressed="follow" aria-label="Boot folgen" @click="centerOnBoat">
          <q-icon name="my_location" size="22px" aria-hidden="true" />
        </button>
        <button type="button" class="touch-btn" aria-label="Hineinzoomen" @click="zoom(1.45)">
          <q-icon name="add" size="24px" aria-hidden="true" />
        </button>
        <button type="button" class="touch-btn" aria-label="Herauszoomen" @click="zoom(1 / 1.45)">
          <q-icon name="remove" size="24px" aria-hidden="true" />
        </button>
        <button
          v-if="ruler || intercept"
          type="button"
          class="touch-btn clear-btn"
          aria-label="Lineal und Abfangkurs ausblenden"
          @click="clearOverlays"
        >
          <q-icon name="layers_clear" size="20px" aria-hidden="true" />
        </button>
      </div>

      <!-- Seitenleiste ein-/ausblenden -->
      <button
        type="button"
        class="side-toggle touch-btn"
        :aria-expanded="sideOpen"
        aria-label="Kontakte und Wegpunkte umschalten"
        @click="sideOpen = !sideOpen; HAPTIC.tap()"
      >
        <q-icon :name="sideOpen ? 'chevron_right' : 'list_alt'" size="22px" aria-hidden="true" />
        <span v-if="!sideOpen && store.activeContacts.length" class="side-badge">{{ store.activeContacts.length }}</span>
      </button>

      <!-- Touch-Hinweis -->
      <div class="hint label">{{ toolHint }}</div>

      <!-- Position des letzten Fingertipps -->
      <div v-if="lastTouchPos" class="cursor-readout mono">
        <span class="text-amber">{{ gridLabel(lastTouchPos.lat, lastTouchPos.lon) }}</span>
        <span>{{ formatLatLon(lastTouchPos.lat, lastTouchPos.lon) }}</span>
      </div>

      <!-- Koppel-Vektor / Abfangkurs-Overlay -->
      <div v-if="interceptInfo" class="intercept panel">
        <div class="panel-title">
          <span>Abfangkurs · {{ interceptInfo.target.label }}</span>
          <button type="button" class="ic-close touch-btn" aria-label="Schließen" @click="intercept = null; HAPTIC.tap()">
            <q-icon name="close" size="18px" />
          </button>
        </div>
        <div class="ic-body">
          <div class="text-muted small">{{ interceptInfo.target.source }}</div>
          <div class="small q-mt-xs">
            Peilung <span class="mono text-cyan">{{ formatCourse(interceptInfo.bearing) }}</span>,
            {{ interceptInfo.distance.toFixed(1) }} sm · Ziel {{ formatCourse(interceptInfo.target.course) }} / {{ interceptInfo.target.speed }} kn
          </div>
          <div class="ic-options">
            <button
              v-for="o in interceptInfo.options"
              :key="o.order.key"
              type="button"
              class="ic-row touch-btn"
              :class="{ selected: o.order.key === interceptInfo.selectedKey }"
              :disabled="!o.sol"
              @click="o.sol && (interceptOrderKey = o.order.key); HAPTIC.tap()"
            >
              <span class="ic-name">{{ o.order.label }} <small class="mono text-muted">({{ o.order.knots }} kn)</small></span>
              <span v-if="o.sol" class="mono text-amber">{{ formatCourse(o.sol.course) }} · {{ formatDuration(o.sol.timeHours) }}</span>
              <span v-else class="text-muted">kein Abfangen</span>
            </button>
          </div>
          <button
            v-if="interceptInfo.solution"
            type="button"
            class="apply-btn touch-btn"
            @click="applyIntercept"
          >
            Treffpunkt als Wegpunkt{{ interceptInfo.selectedOrder ? ` (${interceptInfo.selectedOrder.label})` : '' }}
          </button>
        </div>
      </div>
    </div>

    <!-- Backdrop zum Schließen der Seitenleiste auf schmalen Viewports -->
    <div v-show="sideOpen" class="side-backdrop" aria-hidden="true" @click="sideOpen = false; HAPTIC.tap()" />

    <!-- Klappbare rechte Taktik-Tafel (Kontakte, Wegpunkte, Schnellzugriff Fahrstand) -->
    <aside v-show="sideOpen" class="side" aria-label="Taktik-Übersicht">
      <div class="side-head">
        <span class="label text-brass">Taktik-Übersicht</span>
        <button
          type="button"
          class="side-close touch-btn"
          aria-label="Seitenleiste schließen"
          @click="sideOpen = false; HAPTIC.tap()"
        >
          <q-icon name="close" size="20px" aria-hidden="true" />
        </button>
      </div>
      <button type="button" class="helm-shortcut touch-btn" @click="HAPTIC.detent(); emit('open-helm')">
        <q-icon name="tune" size="22px" class="text-brass" />
        <div class="hs-text">
          <span class="hs-title">Fahrstand öffnen</span>
          <span class="hs-sub mono">Kurs {{ formatCourse(store.uboat.heading) }} · {{ store.uboat.speedKnots.toFixed(1) }} kn · {{ Math.round(store.uboat.depthMeters) }} m</span>
        </div>
        <q-icon name="chevron_right" size="20px" class="text-muted" />
      </button>

      <section class="panel">
        <div class="panel-title">
          <span>Wegpunkte ({{ store.uboat.waypoints.length }})</span>
          <div class="wp-actions">
            <button
              type="button"
              class="mini-btn touch-btn"
              aria-label="Heimkurs zur Basis absetzen"
              :title="`Heimkurs nach ${store.campaign.homePort.name}`"
              @click="store.plotCourseHome(); HAPTIC.action()"
            >
              <q-icon name="home" size="18px" />
            </button>
            <button
              type="button"
              class="mini-btn touch-btn"
              aria-label="Letzten Wegpunkt löschen"
              :disabled="!store.uboat.waypoints.length"
              @click="store.removeLastWaypoint(); HAPTIC.tap()"
            >
              <q-icon name="undo" size="18px" />
            </button>
            <button
              type="button"
              class="mini-btn touch-btn"
              aria-label="Alle Wegpunkte löschen"
              :disabled="!store.uboat.waypoints.length"
              @click="store.clearWaypoints(); HAPTIC.tap()"
            >
              <q-icon name="delete_sweep" size="18px" />
            </button>
          </div>
        </div>
        <div class="pad small">
          <div class="arrival-row" role="group" aria-label="Verhalten am letzten Wegpunkt">
            <span class="label">Ankunft</span>
            <div class="arrival-btns">
              <button
                v-for="m in arrivalModes"
                :key="m.id"
                type="button"
                class="touch-btn"
                :aria-pressed="(store.uboat.waypointArrival ?? 'pause') === m.id"
                @click="store.setWaypointArrival(m.id); HAPTIC.tap()"
              >{{ m.label }}</button>
            </div>
          </div>
          <div v-if="!waypointRows.length" class="text-muted">
            Keine Wegpunkte. Werkzeug <strong>Wegpunkt</strong> wählen und auf die Karte tippen.
          </div>
          <div v-for="wp in waypointRows" :key="wp.idx" class="wp-row">
            <span class="text-amber mono">{{ wp.index }}</span>
            <span>{{ wp.grid }}</span>
            <span class="text-muted mono">
              {{ wp.distNm.toFixed(0) }} sm<template v-if="wp.etaClock"> · {{ wp.etaClock }}</template>
            </span>
            <button type="button" class="wp-del touch-btn" aria-label="Wegpunkt entfernen" @click="store.uboat.waypoints.splice(wp.idx, 1); HAPTIC.tap()">
              <q-icon name="close" size="16px" />
            </button>
          </div>
          <div v-if="store.hydrophoneBearings.length" class="hb-row">
            <span class="text-muted">{{ store.hydrophoneBearings.length }} Horchpeilung(en)</span>
            <button type="button" class="hb-clear touch-btn" @click="store.clearHydrophoneBearings(); HAPTIC.tap()">Löschen</button>
          </div>
        </div>
      </section>

      <section class="panel contacts-panel">
        <div class="panel-title">Gefechtskontakte ({{ store.activeContacts.length }})</div>
        <div class="pad small contacts-scroll">
          <div v-if="!store.contacts.length" class="text-muted">
            Keine Kontakte.
            <template v-if="submergedHint"> Horchgerät erst bei ≤ 5 kn.</template>
          </div>
          <div v-for="c in store.contacts" :key="c.entityId" class="contact-card" :class="{ lost: c.lost }">
            <button type="button" class="contact-main touch-btn" @click="focusContact(c)">
              <div class="c-head">
                <q-icon :name="contactIcon(c)" size="16px" class="text-brass" />
                <strong>{{ c.label }}</strong>
                <span v-if="c.lost" class="text-muted"> · verloren</span>
              </div>
              <div class="text-muted mono c-line">{{ contactLine(c) }}</div>
            </button>
            <button
              v-if="c.lat != null"
              type="button"
              class="c-intercept touch-btn"
              aria-label="Abfangkurs berechnen"
              @click="openContactIntercept(c)"
            >
              <q-icon name="near_me" size="18px" />
            </button>
          </div>
        </div>
      </section>
    </aside>
  </div>
</template>

<style scoped>
.map-station { display: flex; height: 100%; position: relative; }
.map-wrap { position: relative; flex: 1; min-width: 0; overflow: hidden; background: var(--bg-deep); }
canvas { display: block; touch-action: none; }

/* Werkzeugleiste oben links */
.tool-bar {
  position: absolute;
  top: 12px;
  left: max(12px, var(--safe-left));
  display: flex;
  gap: 6px;
  padding: 4px;
  background: rgba(15, 20, 21, 0.92);
  border: 1px solid var(--brass-dim);
  border-radius: 7px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.65);
}
.tool-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-inline-size: 48px;
  min-block-size: 46px;
  padding: 0 12px;
  background: transparent;
  color: var(--muted);
  border: 1px solid transparent;
  border-radius: 5px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 13px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  cursor: pointer;
}
.tool-btn[aria-pressed="true"] {
  color: #141008;
  background: linear-gradient(180deg var(--in-oklab), var(--brass-bright), var(--brass));
  border-color: var(--brass-bright);
  box-shadow: 0 0 10px rgba(200, 157, 84, 0.35);
}

/* Zoom-Leiste unten links */
.zoom-bar {
  position: absolute;
  bottom: 44px;
  left: max(12px, var(--safe-left));
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.zoom-bar button {
  min-inline-size: 50px;
  min-block-size: 50px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(21, 26, 27, 0.94);
  color: var(--text);
  border: 1px solid var(--brass-dim);
  border-radius: 6px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.6);
  cursor: pointer;
}
.zoom-bar button[aria-pressed="true"] {
  color: #141008;
  background: var(--brass-bright);
  border-color: var(--brass-bright);
}
.zoom-bar .clear-btn {
  border-color: #8f3028;
  color: #ff9c91;
  background: rgba(58, 20, 18, 0.94);
}

/* Seitenleiste-Schalter oben rechts in der Karte */
.side-toggle {
  position: absolute;
  top: 12px;
  right: 12px;
  min-inline-size: 50px;
  min-block-size: 50px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(21, 26, 27, 0.94);
  color: var(--brass-bright);
  border: 1px solid var(--brass-dim);
  border-radius: 6px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.6);
  cursor: pointer;
}
.side-badge {
  position: absolute;
  top: -5px;
  right: -5px;
  min-width: 20px;
  height: 20px;
  border-radius: 10px;
  background: var(--amber);
  color: #141008;
  font-size: 11px;
  font-weight: 700;
  line-height: 20px;
  text-align: center;
}

.hint {
  position: absolute;
  bottom: 10px;
  left: max(12px, var(--safe-left));
  max-width: calc(100% - 240px);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 11px;
  padding: 5px 12px;
  background: rgba(14, 18, 19, 0.9);
  border: 1px solid var(--line-strong);
  border-radius: 4px;
  pointer-events: none;
}
.cursor-readout {
  position: absolute;
  bottom: 10px;
  right: 12px;
  display: flex;
  gap: 10px;
  font-size: 11.5px;
  background: rgba(14, 18, 19, 0.9);
  padding: 5px 10px;
  border: 1px solid var(--brass-dim);
  border-radius: 4px;
  pointer-events: none;
}

/* Abfangkurs-Fenster */
.intercept {
  position: absolute;
  top: 72px;
  right: 12px;
  width: min(370px, calc(100% - 24px));
  background: rgba(21, 26, 27, 0.97);
  z-index: 20;
}
.ic-close {
  min-inline-size: 38px;
  min-block-size: 38px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-deep);
  color: var(--text);
  border: 1px solid var(--line-strong);
  border-radius: 4px;
  cursor: pointer;
}
.ic-body { padding: 10px 12px 12px; }
.ic-options { display: flex; flex-direction: column; gap: 5px; margin-top: 10px; }
.ic-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  min-block-size: 44px;
  padding: 6px 10px;
  background: var(--bg-deep);
  border: 1px solid var(--line);
  border-radius: 4px;
  color: var(--text);
  font-size: 12.5px;
  cursor: pointer;
}
.ic-row:disabled { opacity: 0.45; cursor: default; }
.ic-row.selected {
  border-color: var(--brass-bright);
  background: rgba(200, 157, 84, 0.18);
}
.apply-btn {
  width: 100%;
  min-block-size: 48px;
  margin-top: 10px;
  background: linear-gradient(180deg var(--in-oklab), var(--brass-bright), var(--brass));
  color: #141008;
  border: 1px solid var(--brass-bright);
  border-radius: 5px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 14px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  cursor: pointer;
}

/* Rechte Taktik-Seitenleiste */
.side-backdrop { display: none; }
.side {
  width: 310px;
  flex-shrink: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 10px;
  padding-right: max(10px, var(--safe-right));
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: linear-gradient(180deg var(--in-oklab), var(--bg), var(--bg-deep));
  border-left: 2px solid var(--line-strong);
}
.side-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.side-close {
  min-inline-size: 44px;
  min-block-size: 44px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-deep);
  color: var(--text);
  border: 1px solid var(--brass-dim);
  border-radius: 5px;
  cursor: pointer;
}
.helm-shortcut {
  display: flex;
  align-items: center;
  gap: 10px;
  min-block-size: 56px;
  padding: 8px 12px;
  background: linear-gradient(180deg var(--in-oklab), #1f282a, #121819);
  border: 1.5px solid var(--brass-dim);
  border-radius: 6px;
  color: var(--text);
  text-align: left;
  cursor: pointer;
}
.hs-text { flex: 1; display: flex; flex-direction: column; min-width: 0; }
.hs-title { font-family: var(--font-label); font-weight: 700; font-size: 14px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--brass-bright); }
.hs-sub { font-size: 11px; color: var(--cyan); }

.pad { padding: 10px 12px; }
.small { font-size: 12.5px; }
.wp-actions { display: flex; gap: 6px; }
.mini-btn {
  min-inline-size: 38px;
  min-block-size: 38px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-deep);
  color: var(--text);
  border: 1px solid var(--line-strong);
  border-radius: 4px;
  cursor: pointer;
}
.mini-btn:disabled { opacity: 0.35; }
.wp-row {
  display: grid;
  grid-template-columns: 20px 1fr auto 36px;
  gap: 6px;
  align-items: center;
  padding: 4px 0;
  border-bottom: 1px solid color-mix(in oklab, var(--line), transparent 40%);
}
.wp-row:last-child { border-bottom: none; }
.arrival-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 8px; padding-bottom: 8px; border-bottom: 1px solid var(--line); }
.arrival-btns { display: flex; gap: 4px; }
.arrival-btns button {
  min-block-size: 34px; padding: 0 9px; font-family: var(--font-label); font-size: 12px; font-weight: 700; text-transform: uppercase;
  background: var(--bg-deep); color: var(--muted); border: 1px solid var(--line-strong); border-radius: 4px; cursor: pointer;
}
.arrival-btns button[aria-pressed="true"] {
  background: linear-gradient(180deg var(--in-oklab), var(--brass-bright), var(--brass));
  color: #141008; border-color: var(--brass-bright);
}
.hb-row { display: flex; align-items: center; justify-content: space-between; margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--line); }
.hb-clear {
  min-block-size: 34px; padding: 0 10px; font-size: 11.5px; background: var(--bg-deep); color: var(--cyan); border: 1px solid var(--cyan-dim); border-radius: 4px; cursor: pointer;
}
.wp-del {
  min-inline-size: 36px;
  min-block-size: 36px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  color: var(--muted);
  border: 1px solid var(--line);
  border-radius: 4px;
  cursor: pointer;
}

.contacts-panel { flex: 1; display: flex; flex-direction: column; min-height: 160px; }
.contacts-scroll { overflow-y: auto; flex: 1; }
.contact-card {
  display: flex;
  gap: 6px;
  align-items: stretch;
  padding: 6px 0;
  border-bottom: 1px solid var(--line);
}
.contact-card:last-child { border-bottom: none; }
.contact-card.lost { opacity: 0.55; }
.contact-main {
  flex: 1;
  min-width: 0;
  text-align: left;
  background: transparent;
  border: none;
  color: var(--text);
  padding: 4px 2px;
  cursor: pointer;
}
.c-head { display: flex; align-items: center; gap: 6px; font-size: 13px; }
.c-line { font-size: 11px; margin-top: 3px; }
.c-intercept {
  min-inline-size: 44px;
  min-block-size: 44px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-deep);
  color: var(--amber);
  border: 1px solid var(--brass-dim);
  border-radius: 5px;
  cursor: pointer;
}

@media (max-width: 900px) {
  .side-backdrop {
    display: block;
    position: absolute;
    inset: 0;
    z-index: 24;
    background: rgba(0, 0, 0, 0.45);
  }
  .side {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    z-index: 25;
    width: min(320px, 84vw);
    box-shadow: -8px 0 28px rgba(0, 0, 0, 0.75);
  }
  .tool-btn span { display: none; }
  .hint { display: none; }
}
</style>
