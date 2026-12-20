<script setup>
import { onBeforeUnmount, reactive } from 'vue'
import { useQuasar } from 'quasar'
import { useGameStore } from '../../stores/gameStore.js'
import { sendStatusReport } from '../../engine/AiDirector.js'
import { formatBrt, formatShortDateTime } from '../../utils/format.js'
import GramophonePanel from '../radio/GramophonePanel.vue'

const $q = useQuasar()
const store = useGameStore()

function callRudel() {
  const res = store.callWolfpack()
  $q.notify({ message: res.message, color: res.ok ? 'cyan-9' : 'orange-10', icon: res.ok ? 'groups' : 'warning' })
}
const decoding = reactive({}) // id -> angezeigter Text während der Entschlüsselung
const timers = new Set()
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

function decrypt(msg) {
  if (msg.decrypted || decoding[msg.id] != null) return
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
    }
  }, 30)
  timers.add(t)
}

onBeforeUnmount(() => timers.forEach(clearInterval))

function showOnMap(msg) {
  store.toggleMarker(msg.id, true)
  store.focusMap(msg.marker.lat, msg.marker.lon)
}

const levelIcon = { info: 'notes', warn: 'warning', alarm: 'campaign', contact: 'visibility', radio: 'settings_input_antenna' }
</script>

<template>
  <div class="radio-station">
    <div class="col-left">
      <section class="panel col-radio">
        <div class="panel-title">
          <span>Funkraum · Eingang</span>
          <div class="row q-gutter-xs">
            <q-btn
              dense unelevated size="sm" color="cyan-9" icon="groups" label="Rudel rufen"
              @click="callRudel"
            />
            <q-btn
              dense unelevated size="sm" color="blue-grey-9" icon="send" label="Standortmeldung senden"
              @click="sendStatusReport(store)"
            />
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
              <q-btn
                v-if="!m.decrypted" dense flat size="sm" color="amber" icon="key" label="Entschlüsseln"
                :loading="decoding[m.id] != null" @click="decrypt(m)"
              />
              <template v-if="m.decrypted && m.marker">
                <q-toggle
                  dense size="xs" color="red" :model-value="m.markerVisible" label="Auf Karte markieren"
                  @update:model-value="(v) => store.toggleMarker(m.id, v)"
                />
                <q-btn dense flat size="sm" color="red-4" icon="place" :label="m.marker.grid" @click="showOnMap(m)" />
              </template>
            </footer>
          </article>
        </div>
      </section>

      <GramophonePanel />
    </div>

    <div class="col-right">
      <section class="panel ktb">
        <div class="panel-title">Kriegstagebuch</div>
        <div class="list">
          <div v-for="l in store.logbook" :key="l.id" class="log" :class="l.level">
            <q-icon :name="levelIcon[l.level] ?? 'notes'" size="13px" />
            <span class="mono time">{{ formatShortDateTime(l.timeMs) }}</span>
            <span>{{ l.text }}</span>
          </div>
        </div>
      </section>

      <section class="panel sunk">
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
</template>

<style scoped>
.radio-station { display: grid; grid-template-columns: minmax(420px, 1fr) minmax(380px, 1fr); gap: 8px; padding: 8px; height: 100%; }
.panel { display: flex; flex-direction: column; min-height: 0; }
.col-left { display: grid; grid-template-rows: minmax(0, 1.15fr) minmax(0, 1fr); gap: 8px; min-height: 0; }
.col-right { display: grid; grid-template-rows: 3fr 2fr; gap: 8px; min-height: 0; }
.list { overflow-y: auto; padding: 8px; flex: 1; }
.empty { padding: 12px; font-size: 12px; }
.msg {
  border: 1px solid var(--line);
  border-left: 3px solid var(--brass-dim);
  border-radius: 2px;
  background: linear-gradient(180deg var(--in-oklab), rgba(200, 157, 84, 0.05), var(--panel-2));
  padding: 9px 11px;
  margin-bottom: 8px;
  box-shadow: inset 0 1px 0 var(--bevel-light);
}
.msg.own { border-left-color: var(--cyan); }
.msg.high { border-left-color: var(--red); }
.msg header { display: flex; justify-content: space-between; font-size: 11px; margin-bottom: 6px; padding-bottom: 4px; border-bottom: 1px dashed var(--line); color: var(--brass-bright); }
pre { margin: 0; white-space: pre-wrap; word-break: break-word; font-family: var(--font-mono); font-size: 12px; line-height: 1.55; }
.cipher { color: var(--muted); letter-spacing: 0.12em; }
.plain { color: var(--text); }
.decoding { color: var(--amber); }
.msg footer { display: flex; gap: 10px; align-items: center; margin-top: 6px; min-height: 0; }
.log { display: grid; grid-template-columns: 16px 86px 1fr; gap: 6px; font-size: 12px; padding: 4px 2px; border-bottom: 1px solid color-mix(in oklab, var(--line), transparent 35%); }
.log .time { color: var(--muted); font-size: 11px; }
.log.warn { color: var(--amber); }
.log.alarm { color: var(--red); }
.log.contact { color: var(--brass-bright); }
.log.radio { color: var(--cyan); }
table { width: 100%; border-collapse: collapse; font-size: 12px; }
th { text-align: left; font-family: var(--font-label); text-transform: uppercase; letter-spacing: 0.1em; color: var(--muted); font-weight: 500; padding: 4px; border-bottom: 1px solid var(--line-strong); }
td { padding: 4px; border-bottom: 1px solid var(--line); }
</style>
