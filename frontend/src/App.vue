<script setup>
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useGameStore } from './stores/gameStore.js'
import { GameLoop } from './engine/GameLoop.js'
import { STATIONS } from './components/stations/stations.js'
import TopStatusBar from './components/layout/TopStatusBar.vue'
import BottomCommandBar from './components/layout/BottomCommandBar.vue'
import MapStation from './components/stations/MapStation.vue'
import BridgeStation from './components/stations/BridgeStation.vue'
import PeriscopeStation from './components/stations/PeriscopeStation.vue'
import TdcStation from './components/stations/TdcStation.vue'
import HydrophoneStation from './components/stations/HydrophoneStation.vue'
import RadioLogStation from './components/stations/RadioLogStation.vue'
import { formatBrt, formatDateTime } from './utils/format.js'
import LeaderboardDialog from './components/layout/LeaderboardDialog.vue'

const $q = useQuasar()
const store = useGameStore()
const audio = inject('audio')
if (import.meta.env.DEV) window.__store = store // Debug-Zugriff im Dev-Server

const started = ref(false)
const shaking = ref(false)
let shakeTimer = 0
watch(
  () => store.ui.shake?.at,
  () => {
    const s = store.ui.shake
    if (!s) return
    document.documentElement.style.setProperty('--shake', `${Math.round(2 + s.strength * 10)}px`)
    shaking.value = false
    requestAnimationFrame(() => (shaking.value = true))
    clearTimeout(shakeTimer)
    shakeTimer = setTimeout(() => (shaking.value = false), 700)
  },
)
const menuOpen = ref(false)
const hasSave = ref(store.hasSave())
const leaderboardOpen = ref(false)
const patrolSummary = ref(null)
const captainInput = ref(store.campaign.captainName)
const remoteLoading = ref(false)

const stationComponents = {
  map: MapStation,
  bridge: BridgeStation,
  periscope: PeriscopeStation,
  tdc: TdcStation,
  hydrophone: HydrophoneStation,
  radio: RadioLogStation,
}
const current = computed(() => stationComponents[store.ui.station] ?? MapStation)

// --- Spielschleife ----------------------------------------------------------
const loop = new GameLoop(store, {
  onFrame() {
    audio.update({
      speedKnots: store.uboat.speedKnots,
      submerged: store.isSubmerged,
      depth: store.uboat.depthMeters,
      timeScale: store.campaign.timeScale,
    })
  },
})

function begin(load = false) {
  audio.init()
  audio.setEnabled(store.ui.audioEnabled)
  if (load) {
    store.loadGame()
  } else {
    store.newGame()
    if (captainInput.value.trim()) store.campaign.captainName = captainInput.value.trim().slice(0, 64)
  }
  store.campaign.timeScale = 1
  started.value = true
}

async function beginRemote() {
  const name = captainInput.value.trim()
  if (!name) return
  remoteLoading.value = true
  try {
    audio.init()
    audio.setEnabled(store.ui.audioEnabled)
    await store.loadRemoteGame(name)
    started.value = true
  } catch (err) {
    $q.notify({ message: `Kein Spielstand auf dem Server: ${err.message}`, color: 'red-9', icon: 'cloud_off' })
  } finally {
    remoteLoading.value = false
  }
}

async function endPatrol() {
  store.campaign.timeScale = 0
  patrolSummary.value = await store.endPatrol()
  store.campaign.timeScale = 0
}
function closeSummary() {
  patrolSummary.value = null
  store.campaign.timeScale = 1
}

onMounted(() => {
  store.campaign.timeScale = 0
  store.checkBackend()
  loop.start()
  window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  loop.stop()
  window.removeEventListener('keydown', onKey)
})

// --- Tastatur ---------------------------------------------------------------
function onKey(ev) {
  if (!started.value) return
  if (ev.target instanceof HTMLInputElement || ev.target instanceof HTMLTextAreaElement) return
  const fIndex = /^F([1-6])$/.exec(ev.key)
  if (fIndex) {
    ev.preventDefault()
    store.setStation(STATIONS[Number(fIndex[1]) - 1].id)
    return
  }
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return
  switch (ev.key.toLowerCase()) {
    case 't': store.alarmDive(); break
    case 'p': store.periscopeDepth(); break
    case 's': store.surface(); break
    case ' ':
      ev.preventDefault()
      if (store.ui.station === 'bridge' && store.optics.gunMode) store.fireDeckGun()
      else store.fireTorpedo()
      break
    default: return
  }
}

// --- Meldungen --------------------------------------------------------------
const NOTIFY = {
  contact: { color: 'amber-9', textColor: 'black', icon: 'visibility' },
  alarm: { color: 'red-9', icon: 'campaign' },
  radio: { color: 'blue-grey-9', icon: 'settings_input_antenna' },
  warn: { color: 'orange-10', icon: 'warning' },
}
watch(
  () => store.logbook[0]?.id,
  () => {
    const entry = store.logbook[0]
    if (!started.value || !entry || !NOTIFY[entry.level]) return
    $q.notify({ message: entry.text, ...NOTIFY[entry.level] })
  },
)

// --- Spielstand -------------------------------------------------------------
async function save() {
  menuOpen.value = false
  const { remote } = await store.saveGame()
  hasSave.value = true
  $q.notify({ message: remote ? 'Spielstand auf dem Server und lokal gesichert.' : 'Spielstand lokal gesichert (Server nicht erreichbar).', color: 'blue-grey-9', icon: remote ? 'cloud_done' : 'save' })
}
async function loadRemote() {
  menuOpen.value = false
  try {
    await store.loadRemoteGame(store.campaign.captainName)
  } catch (err) {
    $q.notify({ message: `Laden vom Server fehlgeschlagen: ${err.message}`, color: 'red-9', icon: 'cloud_off' })
  }
}
function load() {
  store.loadGame()
  menuOpen.value = false
}
function restart() {
  menuOpen.value = false
  store.newGame()
  store.campaign.timeScale = 1
}

const gameOver = computed(() => !!store.campaign.gameOver)
const patrolDays = computed(() => Math.floor((store.campaign.worldTimeMs - store.campaign.startTimeMs) / 86400000))
</script>

<template>
  <div class="app" :class="{ shaking }">
    <TopStatusBar @menu="menuOpen = true" @end-patrol="endPatrol" />
    <main class="station">
      <KeepAlive include="MapStation">
        <component :is="current" />
      </KeepAlive>
    </main>
    <BottomCommandBar />

    <!-- Startbildschirm -->
    <div v-if="!started" class="start">
      <div class="start-card">
        <div class="label">Typ VII C · Nordatlantik · 1941</div>
        <h1>Eiserner Atlantik</h1>
        <p class="lead">
          {{ store.campaign.captainName }}, Kommandant {{ store.campaign.boatName }}.
          Auslaufen aus {{ store.campaign.homePort.name }}, Operationsgebiet westlich der Britischen Inseln.
          Fangen Sie alliierte Geleitzüge ab, haushalten Sie mit Diesel und Batterie, und bringen Sie das Boot zurück.
        </p>
        <div class="keys">
          <div><kbd>F1</kbd>–<kbd>F6</kbd> Stationen</div>
          <div><kbd>T</kbd> Alarmtauchen</div>
          <div><kbd>P</kbd> Sehrohrtiefe</div>
          <div><kbd>S</kbd> Auftauchen</div>
          <div><kbd>Leertaste</kbd> Torpedo</div>
        </div>
        <q-input v-model="captainInput" dark dense outlined maxlength="64" label="Kommandant" class="captain" color="amber" />
        <div class="actions">
          <q-btn unelevated color="amber-8" text-color="black" label="Neue Feindfahrt" @click="begin(false)" />
          <q-btn v-if="hasSave" outline color="blue-grey-4" label="Spielstand laden" @click="begin(true)" />
          <q-btn
            v-if="store.ui.backend === 'online'" outline color="cyan-4" icon="cloud_download" label="Vom Server laden"
            :loading="remoteLoading" @click="beginRemote"
          />
          <q-btn flat color="blue-grey-4" icon="military_tech" label="Bestenliste" @click="leaderboardOpen = true" />
        </div>
        <div class="backend-hint label">
          Backend: {{ store.ui.backend === 'online' ? 'verbunden – Spielstände und Bestenliste auf dem Server' : store.ui.backend === 'offline' ? 'nicht erreichbar – Spielstände nur im Browser' : 'prüfe …' }}
        </div>
      </div>
    </div>

    <!-- Menü -->
    <q-dialog v-model="menuOpen">
      <q-card style="min-width: 320px">
        <q-card-section class="label">Spielstand</q-card-section>
        <q-card-section class="column q-gutter-sm">
          <q-btn outline color="cyan-4" icon="save" label="Speichern" @click="save" />
          <q-btn outline color="blue-grey-4" icon="folder_open" label="Laden (lokal)" :disable="!hasSave" @click="load" />
          <q-btn outline color="cyan-4" icon="cloud_download" label="Laden (Server)" :disable="store.ui.backend !== 'online'" @click="loadRemote" />
          <q-btn outline color="amber-5" icon="military_tech" label="Bestenliste" @click="menuOpen = false; leaderboardOpen = true" />
          <q-btn outline color="red-4" icon="restart_alt" label="Neue Feindfahrt" @click="restart" />
        </q-card-section>
        <q-card-section class="text-muted" style="font-size: 11px">
          Kommandant: {{ store.campaign.captainName }} · Backend {{ store.ui.backend === 'online' ? 'verbunden' : 'nicht erreichbar – Speichern nur lokal' }}.
          Einlaufen in einen Stützpunkt beendet die Feindfahrt und verbucht die Erfolge.
        </q-card-section>
      </q-card>
    </q-dialog>

    <LeaderboardDialog v-model="leaderboardOpen" :highlight="store.campaign.captainName" />

    <!-- Feindfahrt beendet -->
    <q-dialog :model-value="!!patrolSummary" persistent>
      <q-card v-if="patrolSummary" style="min-width: 460px">
        <q-card-section>
          <div class="label">Eingelaufen in {{ patrolSummary.base }}</div>
          <div class="go-title">{{ patrolSummary.patrol }}. Feindfahrt beendet</div>
        </q-card-section>
        <q-card-section>
          <div v-if="!patrolSummary.ships.length" class="text-muted">Keine Versenkungen auf dieser Fahrt.</div>
          <table v-else class="sum">
            <tr v-for="(s, i) in patrolSummary.ships" :key="i"><td>{{ s.name }}</td><td class="text-muted">{{ s.type }}</td><td class="mono">{{ s.grid }}</td><td class="mono r">{{ s.brt.toLocaleString('de-DE') }}</td></tr>
          </table>
          <div class="mono q-mt-sm text-amber">Summe: {{ formatBrt(patrolSummary.brt) }}</div>
          <div class="q-mt-md" style="font-size: 12px">
            <template v-if="patrolSummary.remote">
              Beim BdU verbucht. Gesamt: <span class="mono">{{ formatBrt(patrolSummary.result.totalBrt) }}</span> in {{ patrolSummary.result.patrolsCompleted }} {{ patrolSummary.result.patrolsCompleted === 1 ? 'Feindfahrt' : 'Feindfahrten' }}.
            </template>
            <span v-else class="text-red">Backend nicht erreichbar ({{ patrolSummary.error }}) – Erfolge nur lokal gezählt.</span>
          </div>
          <div class="text-muted q-mt-sm" style="font-size: 12px">Nach drei Wochen Werftliegezeit ist das Boot überholt, betankt und neu ausgerüstet.</div>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat color="amber-5" icon="military_tech" label="Bestenliste" @click="leaderboardOpen = true" />
          <q-btn unelevated color="amber-8" text-color="black" label="Wieder auslaufen" @click="closeSummary" />
        </q-card-actions>
      </q-card>
    </q-dialog>

    <!-- Boot verloren -->
    <q-dialog :model-value="gameOver" persistent>
      <q-card style="min-width: 380px">
        <q-card-section>
          <div class="label text-red">Boot verloren</div>
          <div class="go-title">{{ store.campaign.gameOver?.reason }}</div>
        </q-card-section>
        <q-card-section class="mono" style="font-size: 12px">
          <div>{{ formatDateTime(store.campaign.worldTimeMs) }} · {{ store.gridLabel }}</div>
          <div>{{ patrolDays }} Tage in See · {{ formatBrt(store.campaign.totalSunkBRT) }} versenkt</div>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn v-if="hasSave" flat color="blue-grey-4" label="Spielstand laden" @click="load" />
          <q-btn unelevated color="amber-8" text-color="black" label="Neue Feindfahrt" @click="restart" />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </div>
</template>

<style scoped>
.app { display: flex; flex-direction: column; height: 100vh; }
.app.shaking { animation: shake 0.65s cubic-bezier(0.36, 0.07, 0.19, 0.97) both; }
@keyframes shake {
  10%, 90% { transform: translate(calc(var(--shake) * -0.3), calc(var(--shake) * 0.2)); }
  20%, 80% { transform: translate(calc(var(--shake) * 0.6), calc(var(--shake) * -0.4)); }
  30%, 50%, 70% { transform: translate(calc(var(--shake) * -1), var(--shake)); }
  40%, 60% { transform: translate(var(--shake), calc(var(--shake) * -0.8)); }
}
.station { flex: 1; min-height: 0; position: relative; }
.start {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: flex;
  align-items: center;
  justify-content: center;
  background:
    radial-gradient(ellipse at 30% 20%, rgba(56, 189, 248, 0.08), transparent 60%),
    radial-gradient(ellipse at 80% 90%, rgba(245, 158, 11, 0.06), transparent 50%),
    rgba(8, 16, 23, 0.97);
}
.start-card { width: min(620px, 90vw); }
h1 {
  font-family: var(--font-label);
  font-weight: 700;
  font-size: clamp(42px, 7vw, 76px);
  letter-spacing: 0.14em;
  text-transform: uppercase;
  line-height: 1;
  margin: 10px 0 18px;
  color: #e2e8f0;
}
.lead { font-size: 14px; line-height: 1.7; color: var(--text); max-width: 56ch; }
.keys { display: flex; flex-wrap: wrap; gap: 8px 18px; margin: 22px 0 28px; font-size: 12px; color: var(--muted); }
kbd {
  font-family: var(--font-mono);
  font-size: 11px;
  padding: 1px 6px;
  border: 1px solid var(--line-strong);
  border-radius: 2px;
  color: var(--cyan);
}
.actions { display: flex; gap: 12px; }
.go-title { font-family: var(--font-label); font-size: 22px; font-weight: 700; margin-top: 4px; }
.captain { max-width: 320px; margin-bottom: 18px; }
.backend-hint { margin-top: 14px; font-size: 10px; }
.sum { width: 100%; border-collapse: collapse; font-size: 12px; }
.sum td { padding: 3px 4px; border-bottom: 1px solid var(--line); }
.sum .r { text-align: right; }
</style>
