<script setup>
import { computed, inject, onBeforeUnmount, onMounted, ref } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import { formatDate, formatTime, formatBrt } from '../../utils/format.js'
import { getBoatSpec } from '../../engine/uboatSpecs.js'
import { damagedSubsystemCount } from '../../engine/CrewSystem.js'
import { HAPTIC } from '../../utils/haptics.js'
import TimeCompression from '../hud/TimeCompression.vue'

const store = useGameStore()
const audio = inject('audio')
const emit = defineEmits(['menu', 'endPatrol', 'command'])

const boatLabel = computed(() => getBoatSpec(store.campaign.boatType).label)
const damagedSubs = computed(() => damagedSubsystemCount(store))

const phaseLabel = { day: 'Tag', dusk: 'Dämm.', night: 'Nacht' }
const phaseIcon = { day: 'wb_sunny', dusk: 'wb_twilight', night: 'dark_mode' }

const canFullscreen = ref(false)
const isFullscreen = ref(false)

function updateFs() {
  isFullscreen.value = !!(document.fullscreenElement || document.webkitFullscreenElement)
}

async function toggleFullscreen() {
  HAPTIC.tap()
  try {
    if (isFullscreen.value) {
      await (document.exitFullscreen?.() ?? document.webkitExitFullscreen?.())
    } else {
      const el = document.documentElement
      await (el.requestFullscreen?.() ?? el.webkitRequestFullscreen?.())
    }
  } catch {
    // ignorieren (z. B. iOS Safari im Standalone-Modus)
  }
}

onMounted(() => {
  const el = document.documentElement
  canFullscreen.value = !!(el.requestFullscreen || el.webkitRequestFullscreen)
  updateFs()
  document.addEventListener('fullscreenchange', updateFs)
  document.addEventListener('webkitfullscreenchange', updateFs)
})
onBeforeUnmount(() => {
  document.removeEventListener('fullscreenchange', updateFs)
  document.removeEventListener('webkitfullscreenchange', updateFs)
})

const alarm = computed(() => {
  if (store.campaign.gameOver) return { text: 'Verloren', cls: 'alarm' }
  if (store.ui.alarm === 'alarm') return { text: 'Alarm', cls: 'alarm' }
  if (store.ui.alarm === 'contact') return { text: 'Kontakt', cls: 'contact' }
  return { text: 'Klar', cls: 'calm' }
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
    items.push({ text: `Grund ${Math.round(store.environment.underKeelMeters)} m`, cls: 'text-red' })
  } else if (store.environment.shallowWarning === 'warn') {
    items.push({ text: `Flach ${Math.round(store.environment.underKeelMeters)} m`, cls: 'text-amber' })
  }
  return items
})

function toggleAudio() {
  store.ui.audioEnabled = !store.ui.audioEnabled
  audio.init()
  audio.setEnabled(store.ui.audioEnabled)
  HAPTIC.tap()
}

const alarmRedForced = computed(() => store.ui.alarm === 'alarm')

function toggleRedLight() {
  if (alarmRedForced.value) return
  store.ui.redLight = !store.ui.redLight
  HAPTIC.tap()
}
</script>

<template>
  <header class="statusbar" aria-label="Zentrale-Statusleiste">
    <div class="cell plaque">
      <div class="plaque-inner">
        <span class="boat-id">{{ store.campaign.boatName }}</span>
        <span class="boat-sub">{{ boatLabel }} · {{ store.gridLabel }}</span>
      </div>
    </div>

    <div class="cell time-cell">
      <div class="label">Bordzeit</div>
      <div class="value mono dial-box">
        <span class="date-part">{{ formatDate(store.campaign.worldTimeMs) }}</span>
        <span class="text-cyan">{{ formatTime(store.campaign.worldTimeMs, true) }}</span>
      </div>
    </div>

    <div class="cell weather-cell" :title="`${store.weather.frontLabel ?? 'Nordatlantik'} · Wind ${Math.round(store.weather.windSpeedKnots)} kn · See ${store.weather.waveHeightMeters.toFixed(1)} m`">
      <div class="label">Sicht</div>
      <div class="value">
        <q-icon :name="phaseIcon[store.environment.dayPhase] ?? 'schedule'" size="16px" class="phase-ico" aria-hidden="true" />
        <span class="phase-text">{{ phaseLabel[store.environment.dayPhase] ?? '–' }}</span>
        <span class="text-muted mono vis-range">{{ store.environment.ownVisualRangeNm.toFixed(1) }} sm</span>
      </div>
    </div>

    <div class="cell tc-cell">
      <TimeCompression />
    </div>

    <div class="spacer" />

    <div v-if="boatAlert.length" class="cell alert-cell" role="status" aria-label="Bootszustand">
      <div class="value mono">
        <span v-for="(item, idx) in boatAlert" :key="idx" :class="item.cls">{{ item.text }}</span>
      </div>
    </div>

    <div v-if="store.nearbyBase" class="cell">
      <button type="button" class="dock-btn touch-btn" @click="emit('endPatrol')">
        <q-icon name="anchor" size="18px" />
        <span>Einlaufen: {{ store.nearbyBase.name }}</span>
      </button>
    </div>

    <div class="cell brt-cell">
      <div class="label">Versenkt</div>
      <div class="value mono text-amber">{{ formatBrt(store.campaign.totalSunkBRT) }}</div>
    </div>

    <div class="cell status-cell">
      <div class="alarm-chip" :class="alarm.cls">
        <i class="lamp" aria-hidden="true" />
        <span>{{ alarm.text }}</span>
      </div>
    </div>

    <div class="cell actions" role="group" aria-label="Zentrale-Schalter">
      <button
        type="button"
        class="icon-pill touch-btn"
        :class="{ warn: damagedSubs > 0 }"
        aria-label="Zentrale öffnen (Besatzung, Schäden, Kampagne)"
        @click="emit('command'); HAPTIC.tap()"
      >
        <q-icon name="engineering" size="18px" aria-hidden="true" />
        <span class="pill-lbl">{{ damagedSubs > 0 ? `(${damagedSubs})` : 'Crew' }}</span>
      </button>

      <button
        type="button"
        class="icon-pill touch-btn"
        :class="{ red: store.ui.redLight || alarmRedForced }"
        :disabled="alarmRedForced"
        :aria-pressed="store.ui.redLight || alarmRedForced"
        aria-label="Rotlicht umschalten"
        :title="alarmRedForced ? 'Rotlicht durch Gefechtsalarm aktiv' : 'Rotlicht umschalten'"
        @click="toggleRedLight"
      >
        <i class="red-bulb" aria-hidden="true" />
        <span class="pill-lbl">Rot</span>
      </button>

      <button
        type="button"
        class="icon-pill touch-btn"
        :aria-pressed="store.ui.audioEnabled"
        :aria-label="store.ui.audioEnabled ? 'Ton ausschalten' : 'Ton einschalten'"
        @click="toggleAudio"
      >
        <q-icon :name="store.ui.audioEnabled ? 'volume_up' : 'volume_off'" size="20px" aria-hidden="true" />
      </button>

      <button
        v-if="canFullscreen"
        type="button"
        class="icon-pill touch-btn fs-btn"
        :aria-pressed="isFullscreen"
        :aria-label="isFullscreen ? 'Vollbild beenden' : 'Vollbild aktivieren'"
        @click="toggleFullscreen"
      >
        <q-icon :name="isFullscreen ? 'fullscreen_exit' : 'fullscreen'" size="20px" aria-hidden="true" />
      </button>

      <button
        type="button"
        class="icon-pill touch-btn"
        aria-label="Menü öffnen"
        @click="HAPTIC.tap(); emit('menu')"
      >
        <q-icon name="menu" size="22px" aria-hidden="true" />
        <span class="backend-dot" :class="store.ui.backend" aria-hidden="true" />
      </button>
    </div>
  </header>
</template>

<style scoped>
.statusbar {
  container-type: inline-size;
  container-name: statusbar;
  display: flex;
  align-items: stretch;
  min-height: calc(58px + var(--safe-top));
  padding-top: var(--safe-top);
  padding-left: var(--safe-left);
  padding-right: var(--safe-right);
  background: linear-gradient(180deg var(--in-oklab), var(--panel-2) 0%, var(--panel) 55%, var(--bg-deep) 100%);
  border-bottom: 2px solid var(--line-strong);
  box-shadow: inset 0 1px 0 var(--bevel-light), 0 2px 10px rgba(0, 0, 0, 0.55);
  z-index: 50;
}
.cell {
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 4px 10px;
  border-right: 1px solid var(--line);
  white-space: nowrap;
  flex-shrink: 0;
}
.cell .label { font-size: 9.5px; letter-spacing: 0.14em; margin-bottom: 1px; }
.value { font-size: 13px; display: flex; align-items: center; gap: 5px; }
.phase-ico { color: var(--brass); flex-shrink: 0; }
.vis-range { font-size: 11.5px; }

.plaque { padding: 4px 8px; background: rgba(0, 0, 0, 0.24); }
.plaque-inner {
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 3px 10px;
  background: linear-gradient(180deg var(--in-oklab), rgba(200, 157, 84, 0.22), rgba(112, 85, 40, 0.16));
  border: 1px solid var(--brass-dim);
  border-radius: 3px;
}
.boat-id {
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 16px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  line-height: 1.05;
  color: var(--brass-bright);
}
.boat-sub {
  font-family: var(--font-label);
  font-size: 10.5px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--muted);
}

.dial-box {
  padding: 2px 7px;
  background: var(--bg-deep);
  border: 1px solid var(--line);
  border-radius: 3px;
}
.tc-cell { padding: 4px 8px; }

.spacer { flex: 1 1 0; min-width: 0; }
.alert-cell { background: rgba(160, 30, 22, 0.28); border-left: 1px solid var(--line); }
.alert-cell .value { font-size: 12px; gap: 8px; }

.dock-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-block-size: 44px;
  padding: 0 12px;
  background: linear-gradient(180deg var(--in-oklab), var(--brass-bright), var(--brass));
  color: #141008;
  border: 1px solid var(--brass-bright);
  border-radius: 4px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 13px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  cursor: pointer;
}

.alarm-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-family: var(--font-label);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.12em;
  font-size: 12px;
  padding: 4px 10px;
  border-radius: 4px;
  border: 1px solid;
  background: var(--bg-deep);
}
.alarm-chip .lamp {
  width: 8px;
  height: 8px;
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
@keyframes blink { 50% { opacity: 0.55; } }

.actions { flex-direction: row; align-items: center; gap: 6px; border-right: none; padding: 4px 8px; }
.icon-pill {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-inline-size: 44px;
  min-block-size: 44px;
  padding: 0 10px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 12px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text);
  background: var(--bg-deep);
  border: 1px solid var(--line-strong);
  border-radius: 5px;
  cursor: pointer;
}
.icon-pill .red-bulb {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #5a2220;
  border: 1px solid #8a3832;
}
.icon-pill.red {
  color: #ffd5ce;
  background: #5c1412;
  border-color: #e05246;
}
.icon-pill.red .red-bulb {
  background: #ff5c4d;
  box-shadow: 0 0 8px #ff5c4d;
}
.icon-pill.warn {
  color: var(--amber);
  border-color: var(--amber-dim);
  background: rgba(180, 90, 20, 0.22);
}
.backend-dot {
  position: absolute;
  top: 5px;
  right: 5px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #526063;
}
.backend-dot.online { background: var(--green); box-shadow: 0 0 5px var(--green); }
.backend-dot.offline { background: #7f1d1d; }

/* Container-Queries für schmalere Tablets & Hochformat */
@container statusbar (max-width: 1180px) {
  .date-part, .phase-text, .pill-lbl { display: none; }
  .vis-range { color: var(--text); }
  .cell { padding: 4px 7px; }
}
@container statusbar (max-width: 1040px) {
  .fs-btn { display: none; }
  .cell { padding: 4px 5px; }
}
@container statusbar (max-width: 820px) {
  .brt-cell, .cell .label { display: none; }
}
@container statusbar (max-width: 680px) {
  .time-cell, .status-cell { display: none; }
}
</style>
