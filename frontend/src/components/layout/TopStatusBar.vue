<script setup>
import { computed, inject } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import { formatDate, formatTime, formatBrt } from '../../utils/format.js'
import TimeCompression from '../hud/TimeCompression.vue'

const store = useGameStore()
const audio = inject('audio')
const emit = defineEmits(['menu', 'endPatrol'])

const phaseLabel = { day: 'Tag', dusk: 'Dämmerung', night: 'Nacht' }
const phaseIcon = { day: 'wb_sunny', dusk: 'wb_twilight', night: 'dark_mode' }

const alarm = computed(() => {
  if (store.campaign.gameOver) return { text: 'Boot verloren', cls: 'alarm' }
  if (store.ui.alarm === 'alarm') return { text: 'Alarm', cls: 'alarm' }
  if (store.ui.alarm === 'contact') return { text: 'Feindberührung', cls: 'contact' }
  return { text: 'Klar Schiff', cls: 'calm' }
})

function toggleAudio() {
  store.ui.audioEnabled = !store.ui.audioEnabled
  audio.init()
  audio.setEnabled(store.ui.audioEnabled)
}
</script>

<template>
  <div class="statusbar">
    <div class="cell brand">
      <div class="title">Eiserner Atlantik</div>
      <div class="label">{{ store.campaign.boatName }} · {{ store.campaign.patrolNumber }}. Feindfahrt</div>
    </div>

    <div class="cell">
      <div class="label">Datum / Uhrzeit</div>
      <div class="value">
        {{ formatDate(store.campaign.worldTimeMs) }}
        <span class="text-cyan">{{ formatTime(store.campaign.worldTimeMs, true) }}</span>
      </div>
    </div>

    <div class="cell">
      <div class="label">Marinequadrat</div>
      <div class="value text-amber">{{ store.gridLabel }}</div>
    </div>

    <div class="cell">
      <div class="label">Lage</div>
      <div class="value">
        <q-icon :name="phaseIcon[store.environment.dayPhase] ?? 'schedule'" size="14px" class="q-mr-xs" />
        {{ phaseLabel[store.environment.dayPhase] ?? "–" }}
        <span class="text-muted">· Sicht {{ store.environment.ownVisualRangeNm.toFixed(1) }} sm</span>
      </div>
    </div>

    <div class="cell">
      <div class="label">Zeitraffer</div>
      <TimeCompression />
    </div>

    <div class="spacer" />

    <div v-if="store.nearbyBase" class="cell">
      <q-btn unelevated dense color="amber-8" text-color="black" size="sm" icon="anchor" :label="`Einlaufen: ${store.nearbyBase.name}`" @click="emit('endPatrol')" />
    </div>

    <div class="cell">
      <div class="label">Versenkt</div>
      <div class="value text-amber">{{ formatBrt(store.campaign.totalSunkBRT) }}</div>
    </div>

    <div class="cell">
      <div class="label">Status</div>
      <div class="alarm-chip" :class="alarm.cls">{{ alarm.text }}</div>
    </div>

    <div class="cell actions">
      <q-btn flat dense round size="sm" :icon="store.ui.audioEnabled ? 'volume_up' : 'volume_off'" @click="toggleAudio">
        <q-tooltip>Ton an/aus</q-tooltip>
      </q-btn>
      <q-btn flat dense round size="sm" icon="menu" @click="emit('menu')">
        <q-tooltip>Spielstand</q-tooltip>
      </q-btn>
      <span class="backend" :class="store.ui.backend" :title="`Backend: ${store.ui.backend === 'online' ? 'verbunden' : store.ui.backend === 'offline' ? 'nicht erreichbar – nur lokal' : 'unbekannt'}`" />
    </div>
  </div>
</template>

<style scoped>
.statusbar {
  display: flex;
  align-items: stretch;
  height: 52px;
  background: var(--bg-deep);
  border-bottom: 1px solid var(--line);
}
.cell {
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 0 16px;
  border-right: 1px solid var(--line);
  white-space: nowrap;
}
.cell .label { font-size: 10px; margin-bottom: 2px; }
.value { font-size: 13px; display: flex; align-items: center; gap: 6px; }
.brand .title {
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 17px;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: var(--text);
}
.spacer { flex: 1; border-right: 1px solid var(--line); }
.actions { flex-direction: row; align-items: center; gap: 4px; border-right: none; }
.backend { width: 8px; height: 8px; border-radius: 50%; background: #475569; margin-left: 4px; }
.backend.online { background: var(--green); box-shadow: 0 0 6px var(--green); }
.backend.offline { background: #7f1d1d; }
.alarm-chip {
  font-family: var(--font-label);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.14em;
  font-size: 12px;
  padding: 1px 8px;
  border-radius: 2px;
  border: 1px solid;
}
.alarm-chip.calm { color: var(--green); border-color: #1f5a37; }
.alarm-chip.contact { color: var(--amber); border-color: var(--amber-dim); animation: blink 1.2s steps(2) infinite; }
.alarm-chip.alarm { color: #fff; background: var(--red); border-color: var(--red); animation: blink 0.6s steps(2) infinite; }
@keyframes blink { 50% { opacity: 0.45; } }
</style>
