<script setup>
import { computed, inject, onBeforeUnmount, onMounted, ref } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import { SHELLAC_RECORDS } from '../../data/records.js'

const store = useGameStore()
const audio = inject('audio')

const rec = ref(audio.getRecordState())
let unsub = null
let ticker = 0

onMounted(() => {
  unsub = audio.onRecordState((s) => {
    rec.value = s
  })
  ticker = setInterval(() => {
    if (rec.value.playing) rec.value = audio.getRecordState()
  }, 250)
})

onBeforeUnmount(() => {
  unsub?.()
  clearInterval(ticker)
})

const currentTrack = computed(
  () => SHELLAC_RECORDS.find((r) => r.id === rec.value.trackId) ?? SHELLAC_RECORDS[0],
)

const statusBadge = computed(() => {
  if (rec.value.loading) return { text: 'Legt auf …', cls: 'text-amber' }
  if (rec.value.error) return { text: 'Störung', cls: 'text-red' }
  if (rec.value.pausedByAlarm) return { text: 'Alarm-Pause', cls: 'text-red' }
  if (rec.value.playing && rec.value.duckedForHydrophone) return { text: 'Horchruhe', cls: 'text-amber' }
  if (rec.value.playing) return { text: '78 U/min', cls: 'text-cyan' }
  return { text: 'Bereit', cls: 'text-muted' }
})

function ensureAudioOn() {
  if (!store.ui.audioEnabled) {
    store.ui.audioEnabled = true
    audio.setEnabled(true)
  }
}

function togglePlay(id = rec.value.trackId) {
  if (!(id === rec.value.trackId && rec.value.playing)) ensureAudioOn()
  audio.toggleRecord(id)
}

function selectTrack(id) {
  togglePlay(id)
}

function prev() {
  ensureAudioOn()
  audio.prevRecord()
}

function next() {
  ensureAudioOn()
  audio.nextRecord()
}

function stop() {
  audio.stopRecord()
}

function onSeek(ev) {
  audio.seekRecord(Number(ev.target.value))
}

function onVolume(ev) {
  audio.setRecordVolume(Number(ev.target.value))
}

function fmtSec(sec) {
  const s = Math.max(0, Math.floor(sec || 0))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
</script>

<template>
  <section class="panel gramophone" aria-label="Bordgrammophon">
    <div class="panel-title">
      <span>Bordgrammophon · Schellack 1938–1941</span>
      <span class="mono status" :class="statusBadge.cls">{{ statusBadge.text }}</span>
    </div>

    <div class="deck">
      <div class="turntable" aria-hidden="true">
        <div class="platter" :class="{ spinning: rec.playing }">
          <div class="disc">
            <div class="grooves" />
            <div class="center-label" :style="{ background: currentTrack.labelColor }">
              <span class="lbl-year">{{ currentTrack.year }}</span>
              <span class="lbl-cat">{{ currentTrack.catalogNo }}</span>
            </div>
            <div class="spindle" />
          </div>
        </div>
        <div class="tonearm" :class="{ engaged: rec.playing || rec.loading }" />
      </div>

      <div class="controls-col">
        <div class="now-playing">
          <div class="track-title">{{ currentTrack.title }}</div>
          <div class="track-meta">
            <span class="year-tag mono">{{ currentTrack.year }}</span>
            <span>{{ currentTrack.artist }}</span>
            <span class="text-muted">· {{ currentTrack.genre }}</span>
          </div>
        </div>

        <div class="progress-row">
          <span class="mono time">{{ fmtSec(rec.positionSec) }}</span>
          <input
            type="range"
            class="seek"
            min="0"
            :max="Math.max(1, Math.round(rec.durationSec))"
            step="1"
            :value="Math.round(rec.positionSec)"
            aria-label="Wiedergabeposition"
            @input="onSeek"
          />
          <span class="mono time">{{ fmtSec(rec.durationSec) }}</span>
        </div>

        <div class="transport">
          <div class="btns" role="group" aria-label="Plattenspieler-Steuerung">
            <button type="button" class="tbtn" aria-label="Vorherige Schallplatte" title="Vorherige Platte" @click="prev">
              <q-icon name="skip_previous" size="16px" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="tbtn play"
              :aria-pressed="rec.playing"
              :aria-label="rec.playing ? 'Pause' : 'Abspielen'"
              :title="rec.playing ? 'Nadel anhalten' : 'Platte auflegen'"
              @click="togglePlay()"
            >
              <q-icon :name="rec.loading ? 'hourglass_top' : rec.playing ? 'pause' : 'play_arrow'" size="18px" aria-hidden="true" />
            </button>
            <button type="button" class="tbtn" aria-label="Stopp" title="Nadel abheben" @click="stop">
              <q-icon name="stop" size="16px" aria-hidden="true" />
            </button>
            <button type="button" class="tbtn" aria-label="Nächste Schallplatte" title="Nächste Platte" @click="next">
              <q-icon name="skip_next" size="16px" aria-hidden="true" />
            </button>
          </div>

          <label class="vol" aria-label="Grammophon-Lautstärke">
            <q-icon :name="rec.volume > 0 ? 'volume_up' : 'volume_off'" size="14px" class="text-muted" aria-hidden="true" />
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              :value="rec.volume"
              aria-label="Lautstärke"
              @input="onVolume"
            />
          </label>
        </div>

        <div v-if="rec.error" class="hint text-red">{{ rec.error }}</div>
        <div v-else-if="rec.pausedByAlarm" class="hint text-amber">Bei Gefechtsalarm automatisch angehalten.</div>
      </div>
    </div>

    <div class="rack" role="listbox" aria-label="Schallplatten-Koffer (1938–1941)">
      <button
        v-for="r in SHELLAC_RECORDS"
        :key="r.id"
        type="button"
        role="option"
        class="rack-item"
        :aria-selected="r.id === rec.trackId"
        :class="{ active: r.id === rec.trackId, playing: r.id === rec.trackId && rec.playing }"
        @click="selectTrack(r.id)"
      >
        <span class="r-dot" :style="{ background: r.labelColor }" aria-hidden="true" />
        <span class="mono r-year">{{ r.year }}</span>
        <span class="r-main">
          <span class="r-title">{{ r.title }}</span>
          <span class="r-sub">{{ r.artist }} · {{ r.genre }}</span>
        </span>
        <q-icon
          :name="r.id === rec.trackId && rec.playing ? 'graphic_eq' : 'album'"
          size="15px"
          class="r-ico"
          aria-hidden="true"
        />
      </button>
    </div>
  </section>
</template>

<style scoped>
.gramophone { display: flex; flex-direction: column; min-height: 0; }
.status { font-size: 10.5px; letter-spacing: 0.08em; }
.deck {
  display: flex;
  gap: 12px;
  padding: 10px 12px 8px;
  align-items: center;
  border-bottom: 1px solid var(--line);
  background: linear-gradient(180deg var(--in-oklab), rgba(200, 157, 84, 0.05), transparent);
}
.turntable {
  position: relative;
  width: 82px;
  height: 82px;
  flex-shrink: 0;
  border-radius: 4px;
  background: var(--bg-deep);
  border: 1px solid var(--brass-dim);
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.8);
}
.platter {
  width: 70px;
  height: 70px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
}
@media (prefers-reduced-motion: no-preference) {
  .platter.spinning { animation: spin78 1.9s linear infinite; }
}
@keyframes spin78 {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
.disc {
  position: relative;
  width: 68px;
  height: 68px;
  border-radius: 50%;
  background:
    radial-gradient(circle at 30% 25%, rgba(255, 255, 255, 0.14), transparent 45%),
    repeating-radial-gradient(circle, #141414 0 2px, #1d1d1c 2px 3.5px);
  border: 1px solid #30302e;
  display: flex;
  align-items: center;
  justify-content: center;
}
.center-label {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: 1px solid rgba(230, 190, 114, 0.7);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: #f4e6c4;
  line-height: 1;
}
.lbl-year { font-family: var(--font-mono); font-size: 7px; font-weight: 700; }
.lbl-cat { font-family: var(--font-mono); font-size: 4.5px; opacity: 0.8; margin-top: 1px; }
.spindle {
  position: absolute;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--brass-bright);
}
.tonearm {
  position: absolute;
  top: 7px;
  right: 7px;
  width: 3px;
  height: 44px;
  background: linear-gradient(180deg, var(--brass-bright), var(--brass-dim));
  border-radius: 2px;
  transform-origin: top center;
  transform: rotate(-8deg);
  transition: transform 0.35s ease;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.7);
}
.tonearm::before {
  content: '';
  position: absolute;
  top: -3px;
  left: -3px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--brass);
  border: 1px solid #1b160c;
}
.tonearm.engaged { transform: rotate(22deg); }

.controls-col { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.track-title {
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 15px;
  letter-spacing: 0.05em;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.track-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.year-tag {
  font-size: 10px;
  padding: 0 5px;
  border-radius: 2px;
  background: var(--bg-deep);
  border: 1px solid var(--brass-dim);
  color: var(--brass-bright);
}
.progress-row { display: flex; align-items: center; gap: 7px; }
.time { font-size: 10px; color: var(--muted); min-width: 30px; }
.seek, .vol input {
  accent-color: var(--brass-bright);
  cursor: pointer;
}
.seek { flex: 1; height: 4px; }
.transport { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.btns { display: flex; gap: 4px; }
.tbtn {
  min-inline-size: 30px;
  min-block-size: 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(180deg var(--in-oklab), var(--panel-2), var(--panel));
  color: var(--text);
  border: 1px solid var(--line-strong);
  border-radius: 2px;
  cursor: pointer;
}
.tbtn:hover { border-color: var(--brass); color: var(--brass-bright); }
.tbtn.play[aria-pressed="true"] {
  background: linear-gradient(180deg var(--in-oklab), var(--brass-bright), var(--brass));
  color: #141008;
  border-color: var(--brass-bright);
}
.vol { display: inline-flex; align-items: center; gap: 5px; }
.vol input { width: 72px; height: 4px; }
.hint { font-size: 10.5px; }

.rack { overflow-y: auto; padding: 6px 8px; flex: 1; display: flex; flex-direction: column; gap: 4px; }
.rack-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  text-align: left;
  padding: 5px 8px;
  background: var(--bg-deep);
  border: 1px solid var(--line);
  border-radius: 2px;
  color: var(--text);
  cursor: pointer;
}
.rack-item:hover { border-color: var(--brass-dim); }
.rack-item.active {
  border-color: var(--brass);
  background: linear-gradient(90deg var(--in-oklab), rgba(200, 157, 84, 0.14), var(--bg-deep));
}
.r-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 1px solid rgba(230, 190, 114, 0.65);
  flex-shrink: 0;
}
.r-year { font-size: 10.5px; color: var(--brass-bright); flex-shrink: 0; }
.r-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.r-title { font-size: 12px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.r-sub { font-size: 10px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.r-ico { color: var(--muted); flex-shrink: 0; }
.rack-item.playing .r-ico { color: var(--cyan); }
</style>
