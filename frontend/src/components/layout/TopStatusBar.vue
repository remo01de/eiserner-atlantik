<script setup>
import { computed, inject } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import { formatDate, formatTime, formatBrt } from '../../utils/format.js'
import { getBoatSpec } from '../../engine/uboatSpecs.js'
import { damagedSubsystemCount } from '../../engine/CrewSystem.js'
import TimeCompression from '../hud/TimeCompression.vue'

const store = useGameStore()
const audio = inject('audio')
const emit = defineEmits(['menu', 'endPatrol', 'command'])

const boatLabel = computed(() => getBoatSpec(store.campaign.boatType).label)
const damagedSubs = computed(() => damagedSubsystemCount(store))

const phaseLabel = { day: 'Tag', dusk: 'Dämmerung', night: 'Nacht' }
const phaseIcon = { day: 'wb_sunny', dusk: 'wb_twilight', night: 'dark_mode' }

const alarm = computed(() => {
  if (store.campaign.gameOver) return { text: 'Boot verloren', cls: 'alarm' }
  if (store.ui.alarm === 'alarm') return { text: 'Alarm', cls: 'alarm' }
  if (store.ui.alarm === 'contact') return { text: 'Feindberührung', cls: 'contact' }
  return { text: 'Klar Schiff', cls: 'calm' }
})

const boatAlert = computed(() => {
  const u = store.uboat
  const items = []
  if (u.hullIntegrity < 99.5) {
    items.push({ text: `Rumpf ${Math.round(u.hullIntegrity)}%`, cls: u.hullIntegrity < 50 ? 'text-red' : 'text-amber' })
  }
  if (u.floodingRate > 0.1) {
    items.push({ text: `Leck ${u.floodingRate.toFixed(0)} t/h`, cls: 'text-red' })
  }
  if (store.isSubmerged && u.batteryPercent < 30) {
    items.push({ text: `Batt ${Math.round(u.batteryPercent)}%`, cls: u.batteryPercent < 15 ? 'text-red' : 'text-amber' })
  }
  if (store.environment.shallowWarning === 'danger') {
    items.push({ text: `Grundnähe ${Math.round(store.environment.underKeelMeters)} m`, cls: 'text-red' })
  } else if (store.environment.shallowWarning === 'warn') {
    items.push({ text: `Flachwasser ${Math.round(store.environment.underKeelMeters)} m`, cls: 'text-amber' })
  }
  return items
})

const alertLabel = computed(() => {
  const u = store.uboat
  if (u.hullIntegrity < 99.5 || u.floodingRate > 0.1) return 'Schadensmeldung'
  if (store.environment.shallowWarning && store.environment.shallowWarning !== 'none') return 'Atlas-Echolot'
  return 'Warnung'
})

function toggleAudio() {
  store.ui.audioEnabled = !store.ui.audioEnabled
  audio.init()
  audio.setEnabled(store.ui.audioEnabled)
}

const alarmRedForced = computed(() => store.ui.alarm === 'alarm')

function toggleRedLight() {
  if (alarmRedForced.value) return
  store.ui.redLight = !store.ui.redLight
}
</script>

<template>
  <header class="statusbar" aria-label="Zentrale-Statusleiste">
    <!-- Graviertes Messing-Typenschild -->
    <div class="cell plaque">
      <div class="plaque-inner">
        <span class="boat-id">{{ store.campaign.boatName }}</span>
        <span class="boat-sub">{{ boatLabel }} · {{ store.campaign.patrolNumber }}. Fahrt · {{ store.gridLabel }}</span>
      </div>
    </div>

    <div class="cell time-cell">
      <div class="label">Bordzeit</div>
      <div class="value mono dial-box">
        <span class="date-part">{{ formatDate(store.campaign.worldTimeMs) }}</span>
        <span class="text-cyan">{{ formatTime(store.campaign.worldTimeMs, true) }}</span>
      </div>
    </div>

    <div class="cell grid-cell">
      <div class="label">Quadrat</div>
      <div class="value mono text-brass">{{ store.gridLabel }}</div>
    </div>

    <div class="cell weather-cell" :title="`${store.weather.frontLabel ?? 'Nordatlantik'} · Wind ${Math.round(store.weather.windSpeedKnots)} kn · See ${store.weather.waveHeightMeters.toFixed(1)} m`">
      <div class="label">Wetter / Sicht</div>
      <div class="value">
        <q-icon :name="phaseIcon[store.environment.dayPhase] ?? 'schedule'" size="14px" class="phase-ico" aria-hidden="true" />
        <span class="phase-text">{{ phaseLabel[store.environment.dayPhase] ?? '–' }}</span>
        <span class="vis-sep text-muted">·</span>
        <span class="text-muted mono vis-range">{{ store.environment.ownVisualRangeNm.toFixed(1) }} sm</span>
      </div>
    </div>

    <div class="cell tc-cell">
      <div class="label">Zeitraffer</div>
      <TimeCompression />
    </div>

    <div class="spacer" />

    <div v-if="boatAlert.length" class="cell alert-cell" role="status" aria-label="Bootszustand">
      <div class="label">{{ alertLabel }}</div>
      <div class="value mono">
        <span v-for="(item, idx) in boatAlert" :key="idx" :class="item.cls">{{ item.text }}</span>
      </div>
    </div>

    <div v-if="store.nearbyBase" class="cell">
      <q-btn unelevated dense color="amber-9" text-color="black" size="sm" icon="anchor" :label="`Einlaufen: ${store.nearbyBase.name}`" @click="emit('endPatrol')" />
    </div>

    <div class="cell brt-cell">
      <div class="label">Versenkt</div>
      <div class="value mono text-amber">{{ formatBrt(store.campaign.totalSunkBRT) }}</div>
    </div>

    <div class="cell status-cell">
      <div class="label">Gefechtsstatus</div>
      <div class="alarm-chip" :class="alarm.cls">
        <i class="lamp" aria-hidden="true" />
        <span>{{ alarm.text }}</span>
      </div>
    </div>

    <div class="cell actions" role="group" aria-label="Zentrale-Schalter">
      <button
        type="button"
        class="lamp-switch"
        :class="{ warn: damagedSubs > 0 }"
        aria-label="Bootsführung öffnen (Besatzung, Schäden, Kampagne, Taste C)"
        title="Bootsführung: Besatzung, Schäden, Kampagne & Rudel (C)"
        @click="emit('command')"
      >
        <q-icon name="engineering" size="14px" aria-hidden="true" />
        <span class="sw-text">Zentrale{{ damagedSubs > 0 ? ` (${damagedSubs})` : '' }}</span>
      </button>
      <button
        type="button"
        class="lamp-switch"
        :disabled="alarmRedForced"
        :aria-pressed="store.ui.redLight || alarmRedForced"
        aria-label="Rotlicht-Beleuchtung umschalten (Taste L)"
        :title="alarmRedForced ? 'Rotlicht durch Gefechtsalarm aktiv' : 'Gefechtsbeleuchtung / Rotlicht (L)'"
        @click="toggleRedLight"
      >
        <i class="red-bulb" aria-hidden="true" />
        <span class="sw-text">Rot</span>
      </button>
      <q-btn
        flat dense round size="sm"
        :icon="store.ui.audioEnabled ? 'volume_up' : 'volume_off'"
        :aria-label="store.ui.audioEnabled ? 'Ton ausschalten' : 'Ton einschalten'"
        :aria-pressed="store.ui.audioEnabled"
        @click="toggleAudio"
      >
        <q-tooltip>Ton an/aus</q-tooltip>
      </q-btn>
      <q-btn flat dense round size="sm" icon="menu" aria-label="Spielstand-Menü öffnen" @click="emit('menu')">
        <q-tooltip>Spielstand</q-tooltip>
      </q-btn>
      <span
        class="backend"
        :class="store.ui.backend"
        role="img"
        :aria-label="`Backend ${store.ui.backend === 'online' ? 'verbunden' : store.ui.backend === 'offline' ? 'nicht erreichbar' : 'unbekannt'}`"
        :title="`BdU-Funk / Server: ${store.ui.backend === 'online' ? 'verbunden' : store.ui.backend === 'offline' ? 'nicht erreichbar – nur lokal' : 'unbekannt'}`"
      />
    </div>
  </header>
</template>

<style scoped>
.statusbar {
  container-type: inline-size;
  container-name: statusbar;
  display: flex;
  align-items: stretch;
  min-height: 54px;
  background:
    linear-gradient(180deg var(--in-oklab), var(--panel-2) 0%, var(--panel) 55%, var(--bg-deep) 100%);
  border-bottom: 2px solid var(--line-strong);
  box-shadow: inset 0 1px 0 var(--bevel-light), 0 2px 8px rgba(0, 0, 0, 0.55);
  z-index: 50;
}
.cell {
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 0 12px;
  border-right: 1px solid var(--line);
  white-space: nowrap;
  flex-shrink: 0;
}
.cell .label { font-size: 9.5px; letter-spacing: 0.14em; margin-bottom: 2px; }
.value { font-size: 12.5px; display: flex; align-items: center; gap: 5px; }
.grid-cell { width: 80px; }
.weather-cell { width: 178px; }
.phase-ico { color: var(--brass); flex-shrink: 0; }
.phase-text { display: inline-block; min-width: 72px; }
.vis-range { font-size: 11.5px; }

/* Messing-Typenschild */
.plaque { padding: 5px 10px; background: rgba(0, 0, 0, 0.25); }
.plaque-inner {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 3px 12px;
  background: linear-gradient(180deg var(--in-oklab), rgba(200, 157, 84, 0.22), rgba(112, 85, 40, 0.16));
  border: 1px solid var(--brass-dim);
  border-radius: 2px;
  box-shadow: inset 0 1px 0 rgba(230, 190, 114, 0.25), 0 1px 3px rgba(0, 0, 0, 0.6);
}
.plaque-inner::before,
.plaque-inner::after {
  content: '';
  position: absolute;
  top: 50%;
  width: 3px;
  height: 3px;
  border-radius: 50%;
  transform: translateY(-50%);
  background: var(--brass-bright);
  opacity: 0.75;
}
.plaque-inner::before { left: 4px; }
.plaque-inner::after { right: 4px; }
.boat-id {
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 16px;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  line-height: 1.05;
  color: var(--brass-bright);
}
.boat-sub {
  font-family: var(--font-label);
  font-size: 9.5px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--muted);
}

.dial-box {
  padding: 1px 7px;
  background: var(--bg-deep);
  border: 1px solid var(--line);
  border-radius: 2px;
  box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.65);
}

.spacer { flex: 1 1 0; min-width: 0; border-right: 1px solid var(--line); }
.alert-cell { background: rgba(160, 30, 22, 0.24); }
.alert-cell .value { font-size: 11px; gap: 8px; }

.alarm-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-family: var(--font-label);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.12em;
  font-size: 11.5px;
  padding: 2px 8px;
  border-radius: 2px;
  border: 1px solid;
  background: var(--bg-deep);
}
.alarm-chip .lamp {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: currentColor;
  box-shadow: 0 0 6px currentColor;
}
.alarm-chip.calm { color: var(--green); border-color: color-mix(in oklab, var(--green), black 45%); }
.alarm-chip.contact { color: var(--amber); border-color: var(--amber-dim); }
.alarm-chip.alarm { color: #fff; background: #9c1f19; border-color: #f06e62; }
.alarm-chip.alarm .lamp { background: #fff; box-shadow: 0 0 8px #fff; }
@media (prefers-reduced-motion: no-preference) {
  .alarm-chip.contact { animation: blink 1.2s steps(2) infinite; }
  .alarm-chip.alarm { animation: blink 0.6s steps(2) infinite; }
}
@keyframes blink { 50% { opacity: 0.52; } }

.actions { flex-direction: row; align-items: center; gap: 4px; border-right: none; padding: 0 8px; }
.lamp-switch {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-block-size: 26px;
  min-inline-size: 46px;
  padding: 0 7px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 10.5px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--muted);
  background: var(--bg-deep);
  border: 1px solid var(--line-strong);
  border-radius: 2px;
  cursor: pointer;
}
.lamp-switch .red-bulb {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #5a2220;
  border: 1px solid #8a3832;
}
.lamp-switch[aria-pressed="true"] {
  color: #ffd5ce;
  background: #5c1412;
  border-color: #e05246;
}
.lamp-switch[aria-pressed="true"] .red-bulb {
  background: #ff5c4d;
  box-shadow: 0 0 8px #ff5c4d;
}
.lamp-switch.warn {
  color: var(--amber);
  border-color: var(--amber-dim);
  background: rgba(180, 90, 20, 0.2);
}
@media (hover: hover) {
  .lamp-switch:hover { color: var(--text); border-color: var(--brass-dim); }
}
.lamp-switch:focus-visible { outline: 2px solid var(--brass-bright); outline-offset: 2px; }

.backend { width: 8px; height: 8px; border-radius: 50%; background: #526063; margin-left: 2px; }
.backend.online { background: var(--green); box-shadow: 0 0 6px var(--green); }
.backend.offline { background: #7f1d1d; }

@container statusbar (max-width: 1320px) {
  .cell { padding: 0 8px; }
  .grid-cell { width: 64px; }
  .weather-cell { width: 152px; }
  .phase-text { min-width: 58px; }
  .plaque { padding: 4px 6px; }
  .plaque-inner { padding: 2px 9px; }
  .boat-id { font-size: 14px; letter-spacing: 0.14em; }
  .value { font-size: 11.5px; }
  .vis-range { font-size: 10.5px; }
  .alarm-chip { font-size: 10.5px; padding: 2px 6px; }
}
@container statusbar (max-width: 1160px) {
  .phase-text,
  .vis-sep,
  .grid-cell,
  .sw-text { display: none; }
  .weather-cell { width: auto; }
  .vis-range { color: var(--text); font-size: 11.5px; }
  .lamp-switch { min-inline-size: 28px; justify-content: center; padding: 0 6px; }
  .cell { padding: 0 6px; }
}
@container statusbar (max-width: 1040px) {
  .boat-sub { display: none; }
  .plaque-inner { padding: 4px 8px; }
  .actions { gap: 2px; padding: 0 6px; }
}
@container statusbar (max-width: 860px) {
  .date-part,
  .brt-cell,
  .cell .label { display: none; }
  .alarm-chip { font-size: 10px; padding: 2px 5px; letter-spacing: 0.06em; }
  .cell { padding: 0 5px; }
}
@media (max-width: 860px) {
  .statusbar { min-height: 46px; }
}
</style>
