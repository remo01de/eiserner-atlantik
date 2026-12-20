<script setup>
import { onBeforeUnmount, reactive, ref } from 'vue'
import { useQuasar } from 'quasar'
import { useGameStore } from '../../stores/gameStore.js'
import { sendStatusReport } from '../../engine/AiDirector.js'
import { formatBrt, formatShortDateTime } from '../../utils/format.js'
import { HAPTIC } from '../../utils/haptics.js'
import GramophonePanel from '../radio/GramophonePanel.vue'

const $q = useQuasar()
const store = useGameStore()
const decoding = reactive({})
const timers = new Set()
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const mobileTab = ref('radio') // 'radio' | 'records' | 'ktb' | 'sunk'

function decrypt(msg) {
  if (msg.decrypted || decoding[msg.id] != null) return
  HAPTIC.detent()
  const plain = msg.plainText
  const total = plain.length
  let shown = 0
  const step = Math.max(2, Math.ceil(total / 45))
  const t = setInterval(() => {
    shown = Math.min(total, shown + step)
    let rest = ''
    for (let i = shown; i < Math.min(total, shown + 24); i++) {
      rest += plain[i] === '\n' || plain[i] === ' ' ? plain[i] : LETTERS[Math.floor(Math.random() * 26)]
    }
    decoding[msg.id] = plain.slice(0, shown) + rest
    if (shown >= total) {
      clearInterval(t)
      timers.delete(t)
      delete decoding[msg.id]
      store.decryptMessage(msg.id)
      if (msg.marker) store.toggleMarker(msg.id, true)
      HAPTIC.action()
    }
  }, 30)
  timers.add(t)
}

onBeforeUnmount(() => timers.forEach(clearInterval))

function showOnMap(msg) {
  store.toggleMarker(msg.id, true)
  store.focusMap(msg.marker.lat, msg.marker.lon)
  HAPTIC.detent()
}

function sendReport() {
  sendStatusReport(store)
  HAPTIC.action()
}

function callRudel() {
  HAPTIC.action()
  const res = store.callWolfpack()
  $q.notify({ message: res.message, color: res.ok ? 'cyan-9' : 'orange-10', icon: res.ok ? 'groups' : 'warning' })
}

const levelIcon = { info: 'notes', warn: 'warning', alarm: 'campaign', contact: 'visibility', radio: 'settings_input_antenna' }
</script>

<template>
  <div class="radio-wrap">
    <!-- Hochformat-/Schmalbild-Umschalter -->
    <div class="portrait-tabs" role="tablist" aria-label="Funkraum-Bereiche">
      <button type="button" role="tab" class="touch-btn" :aria-selected="mobileTab === 'radio'" @click="mobileTab = 'radio'; HAPTIC.tap()">Funk ({{ store.radioLog.length }})</button>
      <button type="button" role="tab" class="touch-btn" :aria-selected="mobileTab === 'records'" @click="mobileTab = 'records'; HAPTIC.tap()">Platten</button>
      <button type="button" role="tab" class="touch-btn" :aria-selected="mobileTab === 'ktb'" @click="mobileTab = 'ktb'; HAPTIC.tap()">KTB</button>
      <button type="button" role="tab" class="touch-btn" :aria-selected="mobileTab === 'sunk'" @click="mobileTab = 'sunk'; HAPTIC.tap()">Versenkt ({{ store.sunkLog.length }})</button>
    </div>

    <div class="radio-station">
      <div class="col-left" :class="{ 'is-active': mobileTab === 'radio' || mobileTab === 'records' }">
        <section class="panel col-radio" :class="{ 'is-active': mobileTab === 'radio' }">
          <div class="panel-title">
            <span>Funkraum · Eingang</span>
            <div class="row q-gutter-xs">
              <button type="button" class="report-btn touch-btn" @click="callRudel">
                <q-icon name="groups" size="16px" />
                <span>Rudel</span>
              </button>
              <button type="button" class="report-btn touch-btn" @click="sendReport">
                <q-icon name="send" size="16px" />
                <span>Standortmeldung</span>
              </button>
            </div>
          </div>
          <div class="list">
            <div v-if="!store.radioLog.length" class="empty text-muted">Noch kein Funkverkehr.</div>
            <article
              v-for="m in store.radioLog"
              :key="m.id"
              class="msg"
              :class="[m.kind, { high: m.priority === 'high' && !m.decrypted }]"
            >
              <header>
                <span class="mono">{{ m.header }}</span>
                <span class="text-muted mono">{{ formatShortDateTime(m.timeMs) }}</span>
              </header>
              <pre v-if="decoding[m.id] != null" class="plain decoding">{{ decoding[m.id] }}</pre>
              <pre v-else-if="m.decrypted" class="plain">{{ m.plainText }}</pre>
              <pre v-else class="cipher">{{ m.cipherText }}</pre>
              <footer>
                <button
                  v-if="!m.decrypted"
                  type="button"
                  class="action-btn amber touch-btn"
                  :disabled="decoding[m.id] != null"
                  @click="decrypt(m)"
                >
                  <q-icon name="key" size="18px" />
                  <span>{{ decoding[m.id] != null ? 'Entschlüsselt …' : 'Entschlüsseln' }}</span>
                </button>
                <template v-if="m.decrypted && m.marker">
                  <q-toggle
                    color="red"
                    :model-value="m.markerVisible"
                    label="Auf Karte"
                    @update:model-value="(v) => { store.toggleMarker(m.id, v); HAPTIC.tap() }"
                  />
                  <button type="button" class="action-btn map touch-btn" @click="showOnMap(m)">
                    <q-icon name="place" size="18px" />
                    <span>{{ m.marker.grid }} zeigen</span>
                  </button>
                </template>
              </footer>
            </article>
          </div>
        </section>

        <GramophonePanel class="col-gramo" :class="{ 'is-active': mobileTab === 'records' }" />
      </div>

      <div class="col-right" :class="{ 'is-active': mobileTab === 'ktb' || mobileTab === 'sunk' }">
        <section class="panel ktb" :class="{ 'is-active': mobileTab === 'ktb' }">
          <div class="panel-title">Kriegstagebuch</div>
          <div class="list">
            <div v-for="l in store.logbook" :key="l.id" class="log" :class="l.level">
              <q-icon :name="levelIcon[l.level] ?? 'notes'" size="15px" />
              <span class="mono time">{{ formatShortDateTime(l.timeMs) }}</span>
              <span>{{ l.text }}</span>
            </div>
          </div>
        </section>

        <section class="panel sunk" :class="{ 'is-active': mobileTab === 'sunk' }">
          <div class="panel-title">
            <span>Versenkungsliste</span>
            <span class="text-amber mono">{{ formatBrt(store.campaign.totalSunkBRT) }}</span>
          </div>
          <div class="list">
            <div v-if="!store.sunkLog.length" class="empty text-muted">Noch keine Erfolge auf dieser Feindfahrt.</div>
            <table v-else>
              <thead><tr><th>Datum</th><th>Schiff</th><th>Typ</th><th>BRT</th><th>Quadrat</th></tr></thead>
              <tbody>
                <tr v-for="s in store.sunkLog" :key="s.id">
                  <td class="mono">{{ formatShortDateTime(s.timestamp) }}</td>
                  <td>{{ s.name }}</td>
                  <td>{{ s.type }}</td>
                  <td class="mono">{{ s.brt.toLocaleString('de-DE') }}</td>
                  <td class="mono">{{ s.grid }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.radio-wrap { display: flex; flex-direction: column; height: 100%; }
.portrait-tabs {
  display: none;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
  padding: 8px 10px 0;
}
.portrait-tabs button {
  min-block-size: 46px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 13.5px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  background: var(--panel);
  color: var(--muted);
  border: 1px solid var(--line-strong);
  border-radius: 5px;
  cursor: pointer;
}
.portrait-tabs button[aria-selected="true"] {
  background: linear-gradient(180deg var(--in-oklab), var(--brass-bright), var(--brass));
  border-color: var(--brass-bright);
  color: #141008;
}

.radio-station {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(380px, 1fr) minmax(360px, 1fr);
  gap: 10px;
  padding: 10px max(10px, var(--safe-right)) 10px max(10px, var(--safe-left));
}
.panel { display: flex; flex-direction: column; min-height: 0; }
.col-left { display: grid; grid-template-rows: minmax(0, 1.15fr) minmax(0, 1fr); gap: 10px; min-height: 0; }
.col-right { display: grid; grid-template-rows: 3fr 2fr; gap: 10px; min-height: 0; }
.list { overflow-y: auto; overscroll-behavior: contain; padding: 10px; flex: 1; }
.empty { padding: 14px; font-size: 13px; }

.report-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-block-size: 40px;
  padding: 0 12px;
  background: var(--bg-deep);
  color: var(--text);
  border: 1px solid var(--line-strong);
  border-radius: 4px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 12.5px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  cursor: pointer;
}
.msg {
  border: 1px solid var(--line);
  border-left: 4px solid var(--brass-dim);
  border-radius: 4px;
  background: linear-gradient(180deg var(--in-oklab), rgba(200, 157, 84, 0.06), var(--panel-2));
  padding: 11px 13px;
  margin-bottom: 10px;
}
.msg.own { border-left-color: var(--cyan); }
.msg.high { border-left-color: var(--red); }
.msg header { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 6px; padding-bottom: 5px; border-bottom: 1px dashed var(--line); color: var(--brass-bright); }
pre { margin: 0; white-space: pre-wrap; word-break: break-word; font-family: var(--font-mono); font-size: 13px; line-height: 1.55; }
.cipher { color: var(--muted); letter-spacing: 0.12em; }
.plain { color: var(--text); }
.decoding { color: var(--amber); }
.msg footer { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-top: 10px; }

.action-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-block-size: 44px;
  padding: 0 14px;
  border-radius: 5px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 13px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  cursor: pointer;
}
.action-btn.amber { background: #4a350d; color: var(--brass-bright); border: 1px solid var(--brass); }
.action-btn.map { background: rgba(224, 82, 70, 0.16); color: #ff9c91; border: 1px solid #8f3028; }

.log { display: grid; grid-template-columns: 18px 90px 1fr; gap: 8px; font-size: 13px; padding: 6px 2px; border-bottom: 1px solid color-mix(in oklab, var(--line), transparent 35%); }
.log .time { color: var(--muted); font-size: 11.5px; }
.log.warn { color: var(--amber); }
.log.alarm { color: var(--red); }
.log.contact { color: var(--brass-bright); }
.log.radio { color: var(--cyan); }

table { width: 100%; border-collapse: collapse; font-size: 13px; }
th { text-align: left; font-family: var(--font-label); text-transform: uppercase; letter-spacing: 0.1em; color: var(--muted); font-weight: 700; padding: 6px 4px; border-bottom: 1px solid var(--line-strong); }
td { padding: 7px 4px; border-bottom: 1px solid var(--line); }

@media (max-width: 840px) {
  .portrait-tabs { display: grid; }
  .radio-station { grid-template-columns: 1fr; }
  .col-left:not(.is-active),
  .col-radio:not(.is-active),
  .col-gramo:not(.is-active),
  .col-right:not(.is-active),
  .ktb:not(.is-active),
  .sunk:not(.is-active) { display: none; }
  .col-left.is-active,
  .col-right.is-active { display: flex; flex-direction: column; }
  .col-radio.is-active, .col-gramo.is-active, .ktb.is-active, .sunk.is-active { flex: 1; }
}
</style>
