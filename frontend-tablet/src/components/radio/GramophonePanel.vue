<script setup>
import { computed, inject, onBeforeUnmount, onMounted, ref } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import { SHELLAC_RECORDS } from '../../data/records.js'
import { HAPTIC } from '../../utils/haptics.js'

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
  HAPTIC.detent()
  if (!(id === rec.value.trackId && rec.value.playing)) ensureAudioOn()
  audio.toggleRecord(id)
}

function selectTrack(id) {
  HAPTIC.tap()
  if (!(id === rec.value.trackId && rec.value.playing)) ensureAudioOn()
  audio.toggleRecord(id)
}

function prev() {
  HAPTIC.tap()
  ensureAudioOn()
  audio.prevRecord()
}

function next() {
  HAPTIC.tap()
  ensureAudioOn()
  audio.nextRecord()
}

function stop() {
  HAPTIC.tap()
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
      <span>Bordgrammophon · 1938–1941</span>
      <span class="mono status" :class="statusBadge.cls">{{ statusBadge.text }}</span>
    </div>

    <div class="deck">
      <div class="turntable" aria-hidden="true">
        <div class="platter" :class="{ spinning: rec.playing }">
          <div class="disc">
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
            <button type="button" class="tbtn touch-btn" aria-label="Vorherige Schallplatte" @click="prev">
              <q-icon name="skip_previous" size="22px" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="tbtn play touch-btn"
              :aria-pressed="rec.playing"
              :aria-label="rec.playing ? 'Pause' : 'Abspielen'"
              @click="togglePlay()"
            >
              <q-icon :name="rec.loading ? 'hourglass_top' : rec.playing ? 'pause' : 'play_arrow'" size="24px" aria-hidden="true" />
            </button>
            <button type="button" class="tbtn touch-btn" aria-label="Stopp" @click="stop">
              <q-icon name="stop" size="22px" aria-hidden="true" />
            </button>
            <button type="button" class="tbtn touch-btn" aria-label="Nächste Schallplatte" @click="next">
              <q-icon name="skip_next" size="22px" aria-hidden="true" />
            </button>
          </div>

          <label class="vol" aria-label="Grammophon-Lautstärke">
            <q-icon :name="rec.volume > 0 ? 'volume_up' : 'volume_off'" size="18px" class="text-muted" aria-hidden="true" />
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
        class="rack-item touch-btn"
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
          size="20px"
          class="r-ico"
          aria-hidden="true"
        />
      </button>
    </div>
  </section>
</template>

<style scoped>
.gramophone { display: flex; flex-direction: column; min-height: 0; }
.status { font-size: 11px; letter-spacing: 0.08em; }
.deck {
  display: flex;
  gap: 12px;
  padding: 12px;
  align-items: center;
  border-bottom: 1px solid var(--line);
  background: linear-gradient(180deg var(--in-oklab), rgba(200, 157, 84, 0.06), transparent);
}
.turntable {
  position: relative;
  width: 88px;
  height: 88px;
  flex-shrink: 0;
  border-radius: 6px;
  background: var(--bg-deep);
  border: 1px solid var(--brass-dim);
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.8);
}
.platter {
  width: 74px;
  height: 74px;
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
  width: 72px;
  height: 72px;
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
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: 1px solid rgba(230, 190, 114, 0.7);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: #f4e6c4;
  line-height: 1;
}
.lbl-year { font-family: var(--font-mono); font-size: 7.5px; font-weight: 700; }
.lbl-cat { font-family: var(--font-mono); font-size: 5px; opacity: 0.8; margin-top: 1px; }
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
  height: 48px;
  background: linear-gradient(180deg, var(--brass-bright), var(--brass-dim));
  border-radius: 2px;
  transform-origin: top center;
  transform: rotate(-8deg);
  transition: transform 0.35s ease;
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

.controls-col { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8px; }
.track-title {
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 16px;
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
  font-size: 12px;
  color: var(--muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.year-tag {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 3px;
  background: var(--bg-deep);
  border: 1px solid var(--brass-dim);
  color: var(--brass-bright);
}
.progress-row { display: flex; align-items: center; gap: 8px; }
.time { font-size: 11px; color: var(--muted); min-width: 34px; }
.seek, .vol input { accent-color: var(--brass-bright); cursor: pointer; }
.seek { flex: 1; height: 22px; }
.transport { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.btns { display: flex; gap: 6px; }
.tbtn {
  min-inline-size: 46px;
  min-block-size: 44px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(180deg var(--in-oklab), var(--panel-2), var(--panel));
  color: var(--text);
  border: 1px solid var(--line-strong);
  border-radius: 5px;
  cursor: pointer;
}
.tbtn.play[aria-pressed="true"] {
  background: linear-gradient(180deg var(--in-oklab), var(--brass-bright), var(--brass));
  color: #141008;
  border-color: var(--brass-bright);
}
.vol { display: inline-flex; align-items: center; gap: 6px; }
.vol input { width: 96px; height: 22px; }
.hint { font-size: 11.5px; }

.rack { overflow-y: auto; overscroll-behavior: contain; padding: 8px; flex: 1; display: flex; flex-direction: column; gap: 6px; }
.rack-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-block-size: 50px;
  text-align: left;
  padding: 8px 10px;
  background: var(--bg-deep);
  border: 1px solid var(--line);
  border-radius: 5px;
  color: var(--text);
  cursor: pointer;
}
.rack-item.active {
  border-color: var(--brass);
  background: linear-gradient(90deg var(--in-oklab), rgba(200, 157, 84, 0.16), var(--bg-deep));
}
.r-dot {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 1px solid rgba(230, 190, 114, 0.65);
  flex-shrink: 0;
}
.r-year { font-size: 12px; color: var(--brass-bright); flex-shrink: 0; }
.r-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.r-title { font-size: 13.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.r-sub { font-size: 11px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.r-ico { color: var(--muted); flex-shrink: 0; }
.rack-item.playing .r-ico { color: var(--cyan); }
</style>
