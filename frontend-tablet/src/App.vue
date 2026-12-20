<script setup>
import { computed, inject, onBeforeUnmount, onMounted, ref, watch, watchEffect } from 'vue'
import { useQuasar } from 'quasar'
import { useGameStore } from './stores/gameStore.js'
import { GameLoop } from './engine/GameLoop.js'
import TopStatusBar from './components/layout/TopStatusBar.vue'
import BottomCommandBar from './components/layout/BottomCommandBar.vue'
import HelmDrawer from './components/layout/HelmDrawer.vue'
import MapStation from './components/stations/MapStation.vue'
import BridgeStation from './components/stations/BridgeStation.vue'
import PeriscopeStation from './components/stations/PeriscopeStation.vue'
import TdcStation from './components/stations/TdcStation.vue'
import HydrophoneStation from './components/stations/HydrophoneStation.vue'
import RadioLogStation from './components/stations/RadioLogStation.vue'
import { formatBrt, formatDateTime } from './utils/format.js'
import { HAPTIC } from './utils/haptics.js'
import LeaderboardDialog from './components/layout/LeaderboardDialog.vue'
import ManualDialog from './components/layout/ManualDialog.vue'
import TutorialGuide from './components/layout/TutorialGuide.vue'
import CommandPanel from './components/layout/CommandPanel.vue'
import { BOAT_TYPES, REALISM_PRESETS } from './engine/uboatSpecs.js'

const $q = useQuasar()
const store = useGameStore()
const audio = inject('audio')
if (import.meta.env.DEV) window.__store = store

const started = ref(false)
const helmOpen = ref(false)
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
const voiceEnabled = ref(true)
function toggleVoice(val) {
  voiceEnabled.value = val
  audio.setVoiceEnabled(val)
  HAPTIC.tap()
}
const hasSave = ref(store.hasSave())
const leaderboardOpen = ref(false)
const manualOpen = ref(false)
const commandOpen = ref(false)
const patrolSummary = ref(null)
const captainInput = ref(store.campaign.captainName)
const selectedBoatType = ref(store.campaign.boatType ?? 'VIIC')
const selectedRealism = ref(store.campaign.realism ?? 'standard')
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
  HAPTIC.action()
  if (load) {
    store.loadGame()
  } else {
    store.newGame({ boatType: selectedBoatType.value, realism: selectedRealism.value })
    if (captainInput.value.trim()) store.campaign.captainName = captainInput.value.trim().slice(0, 64)
    audio.voice('new_patrol', { priority: 0, delayMs: 250 })
  }
  store.campaign.timeScale = 1
  started.value = true
}

function beginTutorial() {
  audio.init()
  audio.setEnabled(store.ui.audioEnabled)
  HAPTIC.action()
  store.startTutorial()
  if (captainInput.value.trim()) store.campaign.captainName = captainInput.value.trim().slice(0, 64)
  audio.voice('new_patrol', { priority: 0, delayMs: 250 })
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

let unsubRecord = null
onMounted(() => {
  store.campaign.timeScale = 0
  store.checkBackend()
  loop.start()
  unsubRecord = audio.onRecordState((s) => {
    store.ui.recordPlaying = !!s.playing && !s.pausedByAlarm
  })
})
onBeforeUnmount(() => {
  unsubRecord?.()
  loop.stop()
  delete document.documentElement.dataset.lighting
})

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

async function save() {
  menuOpen.value = false
  const { remote } = await store.saveGame()
  hasSave.value = true
  HAPTIC.detent()
  $q.notify({
    message: remote ? 'Spielstand auf dem Server und lokal gesichert.' : 'Spielstand lokal gesichert (Server nicht erreichbar).',
    color: 'blue-grey-9',
    icon: remote ? 'cloud_done' : 'save',
  })
}
async function loadRemote() {
  const prevScale = scaleBeforeModal
  scaleBeforeModal = null
  menuOpen.value = false
  helmOpen.value = false
  try {
    await store.loadRemoteGame(store.campaign.captainName)
  } catch (err) {
    if (prevScale != null && store.campaign.timeScale === 0 && !gameOver.value && !patrolSummary.value) {
      store.campaign.timeScale = prevScale
    }
    $q.notify({ message: `Laden vom Server fehlgeschlagen: ${err.message}`, color: 'red-9', icon: 'cloud_off' })
  }
}
function load() {
  scaleBeforeModal = null
  store.loadGame()
  menuOpen.value = false
  helmOpen.value = false
}
function restart() {
  scaleBeforeModal = null
  menuOpen.value = false
  helmOpen.value = false
  store.newGame()
  store.campaign.timeScale = 1
}
function startGuidedTutorial() {
  scaleBeforeModal = null
  menuOpen.value = false
  helmOpen.value = false
  store.startTutorial()
}

const previewCaptain = computed(() => captainInput.value.trim() || store.campaign.captainName)
const previewBoatSpec = computed(() => BOAT_TYPES[selectedBoatType.value] ?? BOAT_TYPES.VIIC)
const previewBoatName = computed(() =>
  selectedBoatType.value === store.campaign.boatType ? store.campaign.boatName : previewBoatSpec.value.defaultNames[0],
)

const gameOver = computed(() => !!store.campaign.gameOver)
const patrolDays = computed(() => Math.floor((store.campaign.worldTimeMs - store.campaign.startTimeMs) / 86400000))
const redLightActive = computed(() => store.ui.redLight || store.ui.alarm === 'alarm')

const pauseForModal = computed(() => started.value && (menuOpen.value || manualOpen.value || leaderboardOpen.value))
let scaleBeforeModal = null
watch(pauseForModal, (paused) => {
  if (paused) {
    if (scaleBeforeModal === null) scaleBeforeModal = store.campaign.timeScale
    if (store.campaign.timeScale > 0) store.campaign.timeScale = 0
  } else if (scaleBeforeModal !== null) {
    const prev = scaleBeforeModal
    scaleBeforeModal = null
    if (store.campaign.timeScale === 0 && !gameOver.value && !patrolSummary.value) {
      store.campaign.timeScale = prev
    }
  }
})

watchEffect(() => {
  document.documentElement.dataset.lighting = redLightActive.value ? 'red' : 'normal'
})
watchEffect(() => {
  audio.setHydrophoneListening(store.ui.station === 'hydrophone')
})

// Native Top-Layer-Schublade schließen, sobald ein modaler Spiel-Dialog öffnet
watch([gameOver, patrolSummary, menuOpen, leaderboardOpen, manualOpen, commandOpen], ([over, summary, menu, lb, manual, cmd]) => {
  if (over || summary || menu || lb || manual || cmd) helmOpen.value = false
})
</script>

<template>
  <div class="app" :class="{ shaking }">
    <TopStatusBar @menu="menuOpen = true" @end-patrol="endPatrol" @command="commandOpen = true" />
    <TutorialGuide v-if="started" />
    <main class="station">
      <KeepAlive :include="['MapStation', 'HydrophoneStation']">
        <component :is="current" @open-helm="helmOpen = true" />
      </KeepAlive>
      <div class="zentrale-frame" :class="{ redlight: redLightActive }" aria-hidden="true" />
    </main>
    <BottomCommandBar :helm-open="helmOpen" @toggle-helm="helmOpen = !helmOpen" />

    <!-- Permanentes Touch-Steuerdock (auf jeder Station per Tippen oder Wischen) -->
    <HelmDrawer v-model="helmOpen" />

    <!-- Startbildschirm: Tablet-Kommandopult v2 -->
    <div v-if="!started" class="start">
      <div class="start-card">
        <div class="dossier-head">
          <span class="stamp">Tablet-Edition · Version 2</span>
          <span class="label">{{ previewBoatSpec.label }} · Nordatlantik · 1941</span>
        </div>
        <svg class="uboat-emblem" viewBox="0 0 320 46" role="img" :aria-label="`Silhouette ${previewBoatSpec.label} U-Boot`">
          <path d="M18 33 L46 27 L116 26 L124 14 L152 14 L156 19 L166 19 L168 15 L176 15 L178 26 L262 27 L300 32 L292 36 L24 36 Z" fill="currentColor" />
          <rect x="139" y="5" width="2.2" height="10" fill="currentColor" />
          <rect x="145" y="7" width="1.8" height="8" fill="currentColor" />
          <line x1="8" y1="37.5" x2="312" y2="37.5" stroke="currentColor" stroke-opacity="0.45" stroke-width="1" />
        </svg>
        <h1>Eiserner Atlantik</h1>
        <p class="lead">
          {{ previewCaptain }}, Kommandant <strong class="text-brass">{{ previewBoatName }}</strong> ({{ previewBoatSpec.label }}).
          Ausgelaufen aus {{ store.campaign.homePort.name }} – Anmarsch ins Operationsgebiet ({{ store.gridLabel }}).
          Vollständige Fingersteuerung ohne Maus und Tastatur – optimiert für Tablets im Quer- und Hochformat.
        </p>

        <div class="touch-guide">
          <div class="tg-item"><q-icon name="zoom_out_map" size="20px" class="text-brass" /><span><strong>Seekarte:</strong> 2-Finger-Zoom, 1-Finger-Ziehen & Werkzeug-Modi</span></div>
          <div class="tg-item"><q-icon name="tune" size="20px" class="text-brass" /><span><strong>Fahrstand-Schublade:</strong> Kurs, Tiefe & Maschine jederzeit griffbereit</span></div>
          <div class="tg-item"><q-icon name="touch_app" size="20px" class="text-brass" /><span><strong>Optik & TVhRe:</strong> Ziehen, 2-Finger-Zoom & Daumen-Feinsteuerung</span></div>
          <div class="tg-item"><q-icon name="fullscreen" size="20px" class="text-brass" /><span><strong>Vollbild / PWA:</strong> Zum Home-Bildschirm hinzufügen für Vollbild</span></div>
        </div>

        <div class="start-config">
          <q-input v-model="captainInput" dark outlined maxlength="64" label="Kommandant" class="captain" color="amber" />
          <div class="cfg-block">
            <div class="label">Bootstyp</div>
            <div class="cfg-seg">
              <button
                v-for="b in Object.values(BOAT_TYPES)"
                :key="b.id"
                type="button"
                class="cfg-btn touch-btn"
                :class="{ on: selectedBoatType === b.id }"
                @click="selectedBoatType = b.id; HAPTIC.tap()"
              >{{ b.label }}</button>
            </div>
          </div>
          <div class="cfg-block">
            <div class="label">Realismusgrad</div>
            <div class="cfg-seg">
              <button
                v-for="r in Object.values(REALISM_PRESETS)"
                :key="r.id"
                type="button"
                class="cfg-btn touch-btn"
                :class="{ on: selectedRealism === r.id }"
                @click="selectedRealism = r.id; HAPTIC.tap()"
              >{{ r.label }}</button>
            </div>
          </div>
        </div>
        <div class="cfg-desc">{{ BOAT_TYPES[selectedBoatType].summary }} · {{ REALISM_PRESETS[selectedRealism].desc }}</div>

        <div class="actions">
          <q-btn unelevated size="lg" color="amber-9" text-color="black" icon="anchor" label="Auslaufen · Neue Feindfahrt" @click="begin(false)" />
          <q-btn outline size="lg" color="cyan-4" icon="school" label="Ausbildungsfahrt (Tutorial)" @click="beginTutorial" />
          <q-btn v-if="hasSave" outline size="lg" color="amber-4" icon="folder_open" label="Spielstand laden" @click="begin(true)" />
          <q-btn
            v-if="store.ui.backend === 'online'" outline size="lg" color="light-green-4" icon="cloud_download" label="Vom Server laden"
            :loading="remoteLoading" @click="beginRemote"
          />
          <q-btn flat size="lg" color="amber-3" icon="military_tech" label="Bestenliste" @click="leaderboardOpen = true" />
          <q-btn flat size="lg" color="amber-3" icon="menu_book" label="Tablet-Handbuch" @click="manualOpen = true" />
        </div>
        <div class="backend-hint label">
          Funkverbindung BdU: {{ store.ui.backend === 'online' ? 'hergestellt – Spielstände & Bestenliste auf dem Server' : store.ui.backend === 'offline' ? 'unterbrochen – Spielstände nur lokal im Browser' : 'prüfe …' }}
        </div>
      </div>
    </div>

    <!-- Menü -->
    <q-dialog v-model="menuOpen">
      <q-card class="menu-card">
        <q-card-section class="label">Kommandanten-Menü</q-card-section>
        <q-card-section class="column q-gutter-sm">
          <q-toggle :model-value="voiceEnabled" color="amber" label="Besatzungs-Sprachausgabe" @update:model-value="toggleVoice" />
          <q-btn outline size="md" color="cyan-4" icon="save" label="Spielstand speichern" @click="save" />
          <q-btn outline size="md" color="blue-grey-4" icon="folder_open" label="Laden (lokal)" :disable="!hasSave" @click="load" />
          <q-btn outline size="md" color="cyan-4" icon="cloud_download" label="Laden (Server)" :disable="store.ui.backend !== 'online'" @click="loadRemote" />
          <q-btn outline size="md" color="amber-5" icon="engineering" label="Zentrale · Crew, Schäden & Rudel" @click="menuOpen = false; commandOpen = true" />
          <q-btn outline size="md" color="amber-5" icon="military_tech" label="Bestenliste" @click="menuOpen = false; leaderboardOpen = true" />
          <q-btn outline size="md" color="amber-4" icon="menu_book" label="Tablet-Handbuch" @click="menuOpen = false; manualOpen = true" />
          <q-btn outline size="md" color="cyan-4" icon="school" :label="store.tutorial.active ? 'Ausbildungs-Leitfaden ausblenden' : 'Ausbildungs-Leitfaden einblenden'" @click="menuOpen = false; store.toggleTutorialGuide()" />
          <q-btn outline size="md" color="light-green-4" icon="directions_boat" label="Ausbildungsfahrt neu starten" @click="startGuidedTutorial" />
          <q-btn outline size="md" color="red-4" icon="restart_alt" label="Neue Feindfahrt" @click="restart" />
        </q-card-section>
        <q-card-section class="text-muted" style="font-size: 12px">
          Kommandant: {{ store.campaign.captainName }} · Backend {{ store.ui.backend === 'online' ? 'verbunden' : 'nicht erreichbar – Speichern nur lokal' }}.
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat color="blue-grey-4" label="Schließen" @click="menuOpen = false" />
        </q-card-actions>
      </q-card>
    </q-dialog>

    <LeaderboardDialog v-model="leaderboardOpen" :highlight="store.campaign.captainName" />
    <ManualDialog v-model="manualOpen" />
    <CommandPanel v-model="commandOpen" />

    <!-- Feindfahrt beendet -->
    <q-dialog :model-value="!!patrolSummary" persistent>
      <q-card v-if="patrolSummary" class="summary-card">
        <q-card-section>
          <div class="label">Eingelaufen in {{ patrolSummary.base }}</div>
          <div class="go-title">{{ patrolSummary.patrol }}. Feindfahrt beendet</div>
        </q-card-section>
        <q-card-section>
          <div v-if="!patrolSummary.ships.length" class="text-muted">Keine Versenkungen auf dieser Fahrt.</div>
          <table v-else class="sum">
            <tr v-for="(s, i) in patrolSummary.ships" :key="i">
              <td>{{ s.name }}</td>
              <td class="text-muted">{{ s.type }}</td>
              <td class="mono">{{ s.grid }}</td>
              <td class="mono r">{{ s.brt.toLocaleString('de-DE') }}</td>
            </tr>
          </table>
          <div class="mono q-mt-sm text-amber">Summe: {{ formatBrt(patrolSummary.brt) }}</div>
          <div v-if="patrolSummary.stats" class="combat-stats q-mt-md">
            <div class="label q-mb-xs">Gefechtsauswertung dieser Feindfahrt</div>
            <div class="stat-grid mono">
              <div><span class="text-muted">Torpedos verschossen</span><span>{{ patrolSummary.stats.torpedoesFired }}</span></div>
              <div><span class="text-muted">Treffer / Versager</span><span>{{ patrolSummary.stats.torpedoHits }} / {{ patrolSummary.stats.torpedoDuds }}</span></div>
              <div><span class="text-muted">Trefferquote</span><span>{{ patrolSummary.stats.torpedoesFired ? Math.round(((patrolSummary.stats.torpedoHits + patrolSummary.stats.torpedoDuds) / patrolSummary.stats.torpedoesFired) * 100) + ' %' : '–' }}</span></div>
              <div><span class="text-muted">Geschütz (Schuss / Treffer)</span><span>{{ patrolSummary.stats.shellsFired }} / {{ patrolSummary.stats.shellHits }}</span></div>
              <div><span class="text-muted">Wasserbomben überstanden</span><span>{{ patrolSummary.stats.depthChargesSurvived }}</span></div>
              <div><span class="text-muted">Erhaltener Schaden / Rest</span><span>−{{ Math.round(patrolSummary.stats.hullDamageTaken) }} % / {{ patrolSummary.hullRemaining }} %</span></div>
            </div>
          </div>
          <div class="q-mt-md" style="font-size: 13px">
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
      <q-card class="gameover-card">
        <q-card-section>
          <div class="label text-red">Boot verloren</div>
          <div class="go-title">{{ store.campaign.gameOver?.reason }}</div>
        </q-card-section>
        <q-card-section class="mono" style="font-size: 13px">
          <div>{{ formatDateTime(store.campaign.worldTimeMs) }} · {{ store.gridLabel }}</div>
          <div>{{ patrolDays }} Tage in See · {{ formatBrt(store.campaign.totalSunkBRT) }} versenkt</div>
          <div v-if="store.campaign.patrolStats" class="q-mt-xs text-muted">
            Torpedos: {{ store.campaign.patrolStats.torpedoesFired }} ({{ store.campaign.patrolStats.torpedoHits }} Treffer, {{ store.campaign.patrolStats.torpedoDuds }} Versager) · Wasserbomben: {{ store.campaign.patrolStats.depthChargesSurvived }}
          </div>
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
.app { display: flex; flex-direction: column; height: 100vh; height: 100dvh; }
@media (prefers-reduced-motion: no-preference) {
  .app.shaking { animation: shake 0.65s cubic-bezier(0.36, 0.07, 0.19, 0.97) both; }
}
@keyframes shake {
  10%, 90% { transform: translate(calc(var(--shake) * -0.3), calc(var(--shake) * 0.2)); }
  20%, 80% { transform: translate(calc(var(--shake) * 0.6), calc(var(--shake) * -0.4)); }
  30%, 50%, 70% { transform: translate(calc(var(--shake) * -1), var(--shake)); }
  40%, 60% { transform: translate(var(--shake), calc(var(--shake) * -0.8)); }
}
.station { flex: 1; min-height: 0; position: relative; isolation: isolate; overflow: hidden; }
.zentrale-frame {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 40;
  box-shadow: inset 0 0 42px rgba(0, 0, 0, 0.42);
  transition: background 0.35s ease, box-shadow 0.35s ease;
}
.zentrale-frame.redlight {
  background: radial-gradient(ellipse at 50% 45%, rgba(160, 22, 18, 0.06), rgba(110, 10, 10, 0.24));
  box-shadow: inset 0 0 70px rgba(155, 18, 14, 0.36);
}
.start {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: max(16px, var(--safe-top)) max(16px, var(--safe-right)) max(16px, var(--safe-bottom)) max(16px, var(--safe-left));
  overflow-y: auto;
  background:
    radial-gradient(ellipse at 50% 20%, rgba(200, 157, 84, 0.1), transparent 58%),
    radial-gradient(ellipse at 50% 95%, rgba(120, 24, 18, 0.14), transparent 55%),
    rgba(9, 12, 13, 0.98);
}
.start-card {
  width: min(740px, 100%);
  padding: 26px 30px;
  background: linear-gradient(180deg var(--in-oklab), #1b2123 0%, #131819 100%);
  border: 2px solid var(--brass-dim);
  border-radius: 6px;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.85), inset 0 0 0 1px rgba(230, 190, 114, 0.14);
}
.dossier-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--line);
}
.stamp {
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 12px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--brass-bright);
  border: 1px solid var(--brass-dim);
  background: rgba(200, 157, 84, 0.14);
  padding: 3px 10px;
  border-radius: 3px;
}
.uboat-emblem {
  display: block;
  width: 220px;
  height: 34px;
  margin: 12px 0 4px;
  color: var(--brass);
}
h1 {
  font-family: var(--font-label);
  font-weight: 700;
  font-size: clamp(34px, 5.5vw, 58px);
  letter-spacing: 0.14em;
  text-transform: uppercase;
  line-height: 1;
  margin: 4px 0 14px;
  color: var(--text);
}
.lead { font-size: 14px; line-height: 1.65; color: var(--text); margin: 0 0 16px; }
.touch-guide {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 8px 14px;
  margin: 0 0 18px;
  padding: 12px 14px;
  background: rgba(9, 12, 13, 0.58);
  border: 1px solid var(--line);
  border-radius: 5px;
  font-size: 12.5px;
  color: var(--muted);
}
.tg-item { display: flex; align-items: center; gap: 9px; }
.tg-item strong { color: var(--text); }
.start-config { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 10px 14px; margin-bottom: 8px; }
.captain { grid-column: 1 / -1; max-width: 360px; margin-bottom: 2px; }
.cfg-block { display: flex; flex-direction: column; gap: 4px; }
.cfg-seg { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.cfg-btn {
  min-block-size: 42px; padding: 4px 8px; font-family: var(--font-label); font-weight: 700; font-size: 12px;
  letter-spacing: 0.06em; text-transform: uppercase; background: var(--panel-2); color: var(--muted);
  border: 1px solid var(--line); border-radius: 5px; cursor: pointer;
}
.cfg-btn.on { background: #3d2c0b; border-color: var(--brass); color: var(--brass-bright); }
.cfg-desc { font-size: 12px; color: var(--muted); line-height: 1.45; margin-bottom: 14px; }
.actions { display: flex; flex-wrap: wrap; gap: 10px; }
.backend-hint { margin-top: 14px; font-size: 10.5px; }
.menu-card { width: min(380px, 92vw); }
.summary-card { width: min(500px, 94vw); }
.gameover-card { width: min(420px, 92vw); }
.go-title { font-family: var(--font-label); font-size: 24px; font-weight: 700; margin-top: 4px; }
.sum { width: 100%; border-collapse: collapse; font-size: 13px; }
.sum td { padding: 5px 4px; border-bottom: 1px solid var(--line); }
.sum .r { text-align: right; }
.combat-stats { padding: 10px 12px; background: var(--bg-deep); border: 1px solid var(--line); border-radius: 5px; }
.stat-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 5px 14px; font-size: 12px; }
.stat-grid > div { display: flex; justify-content: space-between; gap: 8px; }
</style>
