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
import Compass from '../hud/Compass.vue'
import DepthGauge from '../hud/DepthGauge.vue'
import EngineTelegraph from '../hud/EngineTelegraph.vue'
import ResourcePanel from '../hud/ResourcePanel.vue'

const store = useGameStore()
const wrap = ref(null)
const canvas = ref(null)
const follow = ref(true)
const cursor = ref(null) // { lat, lon }
const ruler = ref(null) // { from, to, fromBoat }
const intercept = ref(null) // { type: 'contact'|'marker', id }
const interceptOrderKey = ref(null)

watch(intercept, () => {
  interceptOrderKey.value = null
})

const view = new MapView()
if (import.meta.env.DEV) window.__mapView = view // Debug-Zugriff im Dev-Server
let renderer = null
let raf = 0
let resizeObs = null
let drag = null
let active = true

// Station liegt im KeepAlive-Cache: Zeichnen pausieren, solange sie nicht sichtbar ist
onDeactivated(() => { active = false })
onActivated(() => { active = true; resize() })

// ---------------------------------------------------------------------------
// Ziel-Auflösung für Abfangkurs
// ---------------------------------------------------------------------------

function resolveTarget(ref) {
  if (!ref) return null
  if (ref.type === 'contact') {
    const c = store.contacts.find((x) => x.entityId === ref.id)
    if (!c || c.lat == null) return null
    return { label: c.label, lat: c.lat, lon: c.lon, course: c.course, speed: c.speed, source: c.lost ? 'letzte Sichtung' : 'Sichtkontakt' }
  }
  const m = store.radioLog.find((x) => x.id === ref.id)?.marker
  if (!m) return null
  const est = estimateMarkerPosition(m, store.campaign.worldTimeMs)
  return { label: m.label, lat: est.lat, lon: est.lon, course: m.course, speed: m.speed, source: `BdU-Meldung ${formatShortDateTime(m.timeMs)}` }
}

const interceptInfo = computed(() => {
  const target = resolveTarget(intercept.value)
  if (!target) return null
  // Abhängigkeit auf die Zeit, damit sich die Lösung laufend aktualisiert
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
  view.scale = wrap.value.clientWidth / (24 * (Math.PI / 180))
  resizeObs = new ResizeObserver(resize)
  resizeObs.observe(wrap.value)
  window.addEventListener('keydown', onKey)
  frame()
  if (store.ui.mapFocus) applyFocus(store.ui.mapFocus)
})

onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  resizeObs?.disconnect()
  window.removeEventListener('keydown', onKey)
})

function applyFocus(f) {
  follow.value = false
  view.centerLat = f.lat
  view.centerLon = f.lon
  view.clamp()
}
watch(() => store.ui.mapFocus, (f) => f && applyFocus(f))

// ---------------------------------------------------------------------------
// Eingabe
// ---------------------------------------------------------------------------

function localPoint(ev) {
  const rect = canvas.value.getBoundingClientRect()
  return { x: ev.clientX - rect.left, y: ev.clientY - rect.top }
}

function hitWaypoint(pt) {
  return store.uboat.waypoints.findIndex((wp) => {
    const p = view.project(wp.lat, wp.lon)
    return Math.hypot(p.x - pt.x, p.y - pt.y) < 9
  })
}

function hitTarget(pt) {
  let best = null
  let bestD = 16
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

function onPointerDown(ev) {
  const pt = localPoint(ev)
  canvas.value.setPointerCapture(ev.pointerId)
  drag = { button: ev.button, start: pt, last: pt, moved: false }
  if (ev.button === 2) {
    const from = view.unproject(pt.x, pt.y)
    ruler.value = null
    drag.from = from
  }
}

function onPointerMove(ev) {
  const pt = localPoint(ev)
  cursor.value = view.unproject(pt.x, pt.y)
  if (!drag) return
  if (Math.hypot(pt.x - drag.start.x, pt.y - drag.start.y) > 4) drag.moved = true
  if (!drag.moved) return
  if (drag.button === 0) {
    follow.value = false
    view.panBy(pt.x - drag.last.x, pt.y - drag.last.y)
  } else if (drag.button === 2) {
    ruler.value = { from: drag.from, to: view.unproject(pt.x, pt.y) }
  }
  drag.last = pt
}

function onPointerUp(ev) {
  if (!drag) return
  const pt = localPoint(ev)
  const d = drag
  drag = null
  if (d.moved) return
  if (d.button === 0) {
    const idx = hitWaypoint(pt)
    if (idx >= 0) {
      store.uboat.waypoints.splice(idx, 1)
      return
    }
    const p = view.unproject(pt.x, pt.y)
    if (isLand(p.lat, p.lon)) {
      store.addLog('Wegpunkt liegt an Land – Kurs ins offene Wasser setzen.', 'warn')
      return
    }
    store.addWaypoint(p.lat, p.lon)
  } else if (d.button === 2) {
    const target = hitTarget(pt)
    if (target) {
      intercept.value = target
      ruler.value = null
    } else {
      intercept.value = null
      ruler.value = { from: { lat: store.uboat.lat, lon: store.uboat.lon }, to: view.unproject(pt.x, pt.y), fromBoat: true }
    }
  }
}

function onWheel(ev) {
  const pt = localPoint(ev)
  const factor = Math.exp(-ev.deltaY * 0.0015)
  if (follow.value) {
    view.zoomAt(factor, view.width / 2, view.height / 2)
  } else {
    view.zoomAt(factor, pt.x, pt.y)
  }
}

function onKey(ev) {
  if (ev.key === 'Escape') {
    ruler.value = null
    intercept.value = null
  }
}

function zoom(f) {
  view.zoomAt(f, view.width / 2, view.height / 2)
}

function centerOnBoat() {
  follow.value = true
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
  intercept.value = null
  interceptOrderKey.value = null
}

function contactLine(c) {
  return formatContactLine(c, store.uboat)
}

function focusContact(c) {
  if (c.lat == null) return
  applyFocus({ lat: c.lat, lon: c.lon })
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
      grid: gridLabel(wp.lat, wp.lon),
      distNm: cumNm,
      etaClock: hours != null ? formatEta(store.campaign.worldTimeMs + hours * 3600000, store.campaign.worldTimeMs) : null,
      etaDur: hours != null ? formatDuration(hours) : null,
    }
  })
})

const arrivalModes = [
  { id: 'pause', label: 'Pause' },
  { id: 'stop', label: 'Stopp' },
  { id: 'continue', label: 'Weiter' },
]
</script>

<template>
  <div class="map-station">
    <div ref="wrap" class="map-wrap">
      <canvas
        ref="canvas"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointerleave="cursor = null"
        @wheel.prevent="onWheel"
        @contextmenu.prevent
      />

      <div class="toolbar" role="toolbar" aria-orientation="vertical" aria-label="Kartensteuerung">
        <button type="button" :aria-pressed="follow" aria-label="Boot folgen" title="Boot folgen" @click="centerOnBoat">
          <q-icon name="my_location" size="16px" aria-hidden="true" />
        </button>
        <button type="button" aria-label="Hineinzoomen" title="Hineinzoomen" @click="zoom(1.4)">
          <q-icon name="add" size="16px" aria-hidden="true" />
        </button>
        <button type="button" aria-label="Herauszoomen" title="Herauszoomen" @click="zoom(1 / 1.4)">
          <q-icon name="remove" size="16px" aria-hidden="true" />
        </button>
      </div>

      <div class="hint label">
        Linksklick: Wegpunkt · Ziehen: Karte · Rechtsklick: Lineal / Ziel: Abfangkurs · Rad: Zoom · Esc
      </div>

      <div v-if="cursor" class="cursor-readout mono">
        <span class="text-amber">{{ gridLabel(cursor.lat, cursor.lon) }}</span>
        <span>{{ formatLatLon(cursor.lat, cursor.lon) }}</span>
      </div>

      <div v-if="interceptInfo" class="intercept panel">
        <div class="panel-title">
          <span>Koppel-Vektor · {{ interceptInfo.target.label }}</span>
          <q-btn flat dense round size="xs" icon="close" aria-label="Abfangkurs schließen" @click="intercept = null" />
        </div>
        <div class="ic-body">
          <div class="text-muted small">{{ interceptInfo.target.source }}</div>
          <div class="small">
            Peilung <span class="mono text-cyan">{{ formatCourse(interceptInfo.bearing) }}</span>,
            {{ interceptInfo.distance.toFixed(1) }} sm · Ziel {{ formatCourse(interceptInfo.target.course) }} / {{ interceptInfo.target.speed }} kn
          </div>
          <table>
            <tr
              v-for="o in interceptInfo.options"
              :key="o.order.key"
              :class="{ pickable: !!o.sol, selected: o.order.key === interceptInfo.selectedKey }"
              @click="o.sol && (interceptOrderKey = o.order.key)"
            >
              <td>{{ o.order.label }}</td>
              <td class="mono">{{ o.order.knots }} kn</td>
              <template v-if="o.sol">
                <td class="mono text-amber">{{ formatCourse(o.sol.course) }}</td>
                <td class="mono">{{ formatDuration(o.sol.timeHours) }}</td>
              </template>
              <td v-else colspan="2" class="text-muted">kein Abfangen</td>
            </tr>
          </table>
          <q-btn
            v-if="interceptInfo.solution"
            unelevated dense color="amber-9" text-color="black" size="sm" class="full-width q-mt-sm"
            :label="`Treffpunkt als Wegpunkt${interceptInfo.selectedOrder ? ` (${interceptInfo.selectedOrder.label})` : ''}`"
            @click="applyIntercept"
          />
        </div>
      </div>
    </div>

    <aside class="side" aria-label="Zentrale-Instrumente">
      <section class="panel">
        <div class="panel-title">Kreiselkompass</div>
        <div class="pad"><Compass /></div>
      </section>
      <section class="panel">
        <div class="panel-title">Maschinentelegraf</div>
        <div class="pad"><EngineTelegraph /></div>
      </section>
      <section class="panel">
        <div class="panel-title">Tiefenmesser</div>
        <div class="pad"><DepthGauge /></div>
      </section>
      <section class="panel">
        <div class="panel-title">Boot & Vorräte</div>
        <div class="pad"><ResourcePanel /></div>
      </section>
      <section class="panel">
        <div class="panel-title">
          <span>Koppelwegpunkte ({{ store.uboat.waypoints.length }})</span>
          <span>
            <q-btn flat dense size="xs" icon="home" color="cyan-4" aria-label="Heimkurs zur Basis" @click="store.plotCourseHome()"><q-tooltip>Heimkurs nach {{ store.campaign.homePort.name }}</q-tooltip></q-btn>
            <q-btn flat dense size="xs" icon="undo" aria-label="Letzten Wegpunkt löschen" :disable="!store.uboat.waypoints.length" @click="store.removeLastWaypoint()"><q-tooltip>Letzten löschen</q-tooltip></q-btn>
            <q-btn flat dense size="xs" icon="delete_sweep" aria-label="Alle Wegpunkte löschen" :disable="!store.uboat.waypoints.length" @click="store.clearWaypoints()"><q-tooltip>Alle löschen</q-tooltip></q-btn>
          </span>
        </div>
        <div class="pad small">
          <div class="arrival-row" role="group" aria-label="Verhalten am letzten Wegpunkt">
            <span class="label">Ankunft</span>
            <div class="arrival-btns">
              <button
                v-for="m in arrivalModes"
                :key="m.id"
                type="button"
                :aria-pressed="(store.uboat.waypointArrival ?? 'pause') === m.id"
                @click="store.setWaypointArrival(m.id)"
              >{{ m.label }}</button>
            </div>
          </div>
          <div v-if="!waypointRows.length" class="text-muted">Keine Wegpunkte – Steuerung per Kreiselkompass.</div>
          <div v-for="wp in waypointRows" :key="wp.index" class="wp-row">
            <span class="text-amber">{{ wp.index }}</span>
            <span>{{ wp.grid }}</span>
            <span class="text-muted mono">
              {{ wp.distNm.toFixed(0) }} sm<template v-if="wp.etaClock"> · {{ wp.etaClock }}</template>
            </span>
          </div>
          <div v-if="store.hydrophoneBearings.length" class="hb-row">
            <span class="text-muted">{{ store.hydrophoneBearings.length }} Horchpeilung(en) auf Karte</span>
            <q-btn flat dense size="xs" icon="clear" color="cyan-4" label="Löschen" @click="store.clearHydrophoneBearings()" />
          </div>
        </div>
      </section>
      <section class="panel">
        <div class="panel-title">Gefechtskontakte ({{ store.activeContacts.length }})</div>
        <div class="pad small">
          <div v-if="!store.contacts.length" class="text-muted">
            Keine Kontakte.
            <template v-if="submergedHint"> Horchgerät erst bei ≤ 5 kn.</template>
          </div>
          <div v-for="c in store.contacts" :key="c.entityId" class="contact-row" :class="{ lost: c.lost }" @click="focusContact(c)">
            <div>
              <q-icon :name="contactIcon(c)" size="13px" />
              <strong>{{ c.label }}</strong>
              <span v-if="c.lost" class="text-muted"> · verloren</span>
            </div>
            <div class="text-muted mono">{{ contactLine(c) }}</div>
          </div>
        </div>
      </section>
    </aside>
  </div>
</template>

<style scoped>
.map-station { display: flex; height: 100%; min-height: 0; overflow: hidden; }
.map-wrap { position: relative; flex: 1; min-width: 0; min-height: 0; overflow: hidden; background: var(--bg-deep); }
canvas { display: block; cursor: crosshair; touch-action: none; }
.toolbar { position: absolute; top: 12px; left: 12px; display: flex; flex-direction: column; gap: 4px; }
.toolbar button {
  min-inline-size: 30px; min-block-size: 30px; display: flex; align-items: center; justify-content: center;
  background: rgba(21, 26, 27, 0.94); color: var(--muted); border: 1px solid var(--brass-dim); border-radius: 3px; cursor: pointer;
}
@media (hover: hover) {
  .toolbar button:hover { color: var(--text); border-color: var(--brass); }
}
.toolbar button:focus-visible { outline: 2px solid var(--brass-bright); outline-offset: 2px; }
.toolbar button[aria-pressed="true"] { color: var(--brass-bright); border-color: var(--brass); }
.hint {
  position: absolute; bottom: 10px; left: 50%; transform: translateX(-50%);
  max-width: calc(100% - 380px); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  font-size: 10px; padding: 3px 10px; background: rgba(14, 18, 19, 0.86);
  border: 1px solid var(--line-strong); border-radius: 2px; pointer-events: none;
}
.cursor-readout {
  position: absolute; bottom: 10px; right: 12px; display: flex; gap: 12px; font-size: 11px;
  background: rgba(14, 18, 19, 0.88); padding: 4px 10px; border: 1px solid var(--brass-dim); border-radius: 2px; pointer-events: none;
}
.intercept { position: absolute; top: 40px; right: 12px; width: 340px; background: rgba(21, 26, 27, 0.97); }
.ic-body { padding: 8px 12px 12px; }
.ic-body table { width: 100%; margin-top: 8px; font-size: 12px; border-collapse: collapse; }
.ic-body td { padding: 4px 4px; border-bottom: 1px solid var(--line); }
.ic-body tr.pickable { cursor: pointer; }
@media (hover: hover) {
  .ic-body tr.pickable:hover { background: rgba(200, 157, 84, 0.1); }
}
.ic-body tr.selected { background: rgba(200, 157, 84, 0.18); box-shadow: inset 2px 0 0 var(--brass-bright); }
.small { font-size: 12px; }
.side {
  width: 302px; flex-shrink: 0; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
  padding: 6px; display: flex; flex-direction: column; gap: 6px;
  background: linear-gradient(180deg var(--in-oklab), var(--bg), var(--bg-deep));
  border-left: 2px solid var(--line-strong);
}
.side > .panel { flex-shrink: 0; }
.pad { padding: 8px 10px; }
.wp-row { display: grid; grid-template-columns: 18px 1fr auto; gap: 6px; padding: 2px 0; }
.arrival-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; padding-bottom: 6px; border-bottom: 1px solid var(--line); }
.arrival-btns { display: flex; gap: 3px; }
.arrival-btns button {
  font-family: var(--font-label); font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em;
  padding: 2px 7px; background: var(--bg-deep); color: var(--muted); border: 1px solid var(--line); border-radius: 2px; cursor: pointer;
}
.arrival-btns button[aria-pressed="true"] {
  background: linear-gradient(180deg var(--in-oklab), var(--brass-bright), var(--brass));
  color: #141008; border-color: var(--brass-bright);
}
.hb-row { display: flex; align-items: center; justify-content: space-between; margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--line); font-size: 11px; }
.contact-row { padding: 4px 0; border-bottom: 1px solid var(--line); cursor: pointer; }
.contact-row:last-child { border-bottom: none; }
.contact-row:hover strong { color: var(--amber); }
.contact-row.lost { opacity: 0.55; }
.contact-row .mono { font-size: 10px; margin-top: 2px; }
</style>
