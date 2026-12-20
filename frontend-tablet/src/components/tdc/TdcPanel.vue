<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import RotaryDial from './RotaryDial.vue'
import { isOpticMeasurementActive, tdcClear, tdcSetValue, tubeName } from '../../engine/TorpedoSystem.js'
import { TORPEDO_SPECS } from '../../utils/ballistics.js'
import { normalize180 } from '../../utils/geo.js'
import { formatCourse } from '../../utils/format.js'
import { HAPTIC } from '../../utils/haptics.js'

const store = useGameStore()
const tdc = computed(() => store.uboat.tdc)
const sol = computed(() => tdc.value.solution)
const tube = computed(() => store.uboat.tubes.find((t) => t.id === tdc.value.selectedTube))
const tubeSpec = computed(() => (tube.value ? TORPEDO_SPECS[tube.value.type] : null))

const course = computed({ get: () => tdc.value.targetCourse, set: (v) => tdcSetValue(store, 'targetCourse', v) })
const speed = computed({ get: () => tdc.value.targetSpeedKnots, set: (v) => tdcSetValue(store, 'targetSpeedKnots', v) })
const range = computed({ get: () => tdc.value.targetRangeMeters, set: (v) => tdcSetValue(store, 'targetRangeMeters', v) })

const SOURCE_LABELS = {
  none: '–',
  default: 'Vorgabe',
  optic: 'Gemessen (Optik)',
  hydrophone: 'Horchpeilung',
  stadimeter: 'Stadimeter',
  auto: 'Ermittelt',
  manual: 'Manuell',
}
const sourceText = (k) => SOURCE_LABELS[k] ?? '–'
const sourceCls = (k) => (k === 'default' || k === 'none' ? 'src-warn' : k === 'hydrophone' ? 'src-hydro' : 'src-ok')

const opticLive = computed(() => isOpticMeasurementActive(store))
const targetSourceInfo = computed(() => {
  if (tdc.value.sources?.bearing === 'hydrophone') return { text: 'Horchkontakt', cls: 'src-hydro' }
  if (!tdc.value.targetName) return { text: 'Offen', cls: 'src-warn' }
  return opticLive.value ? { text: 'Optisch', cls: 'src-ok' } : { text: 'Letzte Sichtung', cls: 'src-warn' }
})
const bearingSourceInfo = computed(() => {
  const src = tdc.value.sources?.bearing
  if (src === 'optic' && !opticLive.value) return { text: 'Fortgeschrieben (Optik)', cls: 'src-warn' }
  return { text: sourceText(src), cls: sourceCls(src) }
})
const rangeSourceInfo = computed(() => {
  const src = tdc.value.sources?.range
  if ((src === 'auto' || src === 'stadimeter') && tdc.value.sources?.bearing === 'optic' && !opticLive.value) {
    return { text: 'Fortgeschrieben', cls: 'src-warn' }
  }
  return { text: sourceText(src), cls: sourceCls(src) }
})

const readySameSide = computed(() => {
  if (!tube.value) return 0
  return store.uboat.tubes.filter((t) => t.status === 'ready' && t.location === tube.value.location).length
})
const effectiveSalvo = computed(() => {
  if (!tube.value || tube.value.location === 'stern') return 1
  return Math.max(1, Math.min(tdc.value.salvoCount ?? 1, readySameSide.value || 1))
})

const solStatus = computed(() => {
  if (!tdc.value.hasData || !sol.value) return { text: 'keine Daten', cls: '' }
  if (!sol.value.valid) return { text: sol.value.reason?.includes('Reichweite') ? 'Außer Reichweite' : 'keine Lösung', cls: 'bad' }
  if (sol.value.quality === 'stale') return { text: 'Veraltet', cls: 'warn' }
  if (sol.value.quality === 'estimated') return { text: 'Schätzlösung', cls: 'warn' }
  return { text: 'Lösung klar', cls: 'ok' }
})

const estimatedNotice = computed(() => {
  const s = tdc.value.sources
  if (!s) return ''
  const parts = []
  if (!tdc.value.targetShipId) parts.push('kein Schiff erfasst')
  if (s.bearing === 'hydrophone') parts.push('Horchpeilung')
  if (s.range === 'default') parts.push(`Entfernung (${Math.round(tdc.value.targetRangeMeters).toLocaleString('de-DE')} m)`)
  if (s.course === 'default') parts.push(`Kurs (${formatCourse(tdc.value.targetCourse)})`)
  if (s.speed === 'default') parts.push(`Fahrt (${tdc.value.targetSpeedKnots.toFixed(1)} kn)`)
  return parts.length
    ? `Schätzlösung – Vorgaben/unbestätigt: ${parts.join(', ')}.`
    : 'Achtung: Mindestens ein Zielwert beruht auf Vorgabe/Horchpeilung – Daten prüfen.'
})

const confirmBlind = ref(false)
let confirmTimer = null
function resetConfirm() {
  confirmBlind.value = false
  clearTimeout(confirmTimer)
  confirmTimer = null
}
watch(() => [sol.value?.valid, tdc.value.selectedTube], resetConfirm)
onBeforeUnmount(resetConfirm)

const aobText = computed(() => {
  if (!sol.value) return '–'
  const a = sol.value.aob
  return `${a < 0 ? 'Bb' : 'Stb'} ${Math.round(Math.abs(a))}°`
})
const sideText = computed(() => {
  if (!tdc.value.hasData) return '–'
  const r = normalize180(tdc.value.targetBearing - store.uboat.heading)
  return `${r < 0 ? 'Bb' : 'Stb'} ${Math.round(Math.abs(r))}°`
})

const lamp = (t) => ({
  ready: t.status === 'ready',
  flooding: t.status === 'flooding',
  empty: t.status === 'empty' || t.status === 'reloading',
})

function reloadText(t) {
  if (t.status === 'reloading') {
    const min = Math.max(0, Math.ceil((t.reloadAtMs - store.campaign.worldTimeMs) / 60000))
    return `lädt ${min} min`
  }
  if (t.status === 'flooding') return `${Math.max(0, Math.ceil((t.readyAtMs - store.campaign.worldTimeMs) / 1000))} s`
  if (t.status === 'empty') return store.uboat.reserveTorpedoes ? 'leer' : 'keine Reserve'
  if (t.status === 'loaded') return 'geladen'
  return 'klar'
}

const running = computed(() =>
  store.entities
    .filter((e) => e.kind === 'torpedo')
    .map((t) => {
      const elapsed = (store.campaign.worldTimeMs - t.launchedMs) / 1000
      return { id: t.id, tube: tubeName(t.tube), type: t.type, elapsed, expected: t.expectedRunSeconds }
    }),
)

const canFire = computed(() => tube.value?.status === 'ready' && store.uboat.depthMeters <= 15)

function fire() {
  if (!canFire.value) return
  if (!sol.value?.valid && !confirmBlind.value) {
    confirmBlind.value = true
    HAPTIC.alarm()
    clearTimeout(confirmTimer)
    confirmTimer = setTimeout(resetConfirm, 4500)
    return
  }
  resetConfirm()
  HAPTIC.tap()
  store.fireTorpedo()
}
</script>

<template>
  <div class="tdc">
    <div class="panel-title">
      <span>TVhRe · Vorhaltrechner</span>
      <span class="sol-lamp" :class="solStatus.cls">{{ solStatus.text }}</span>
    </div>

    <div class="section readouts">
      <div><span class="label">Peilung</span><span class="mono">{{ tdc.hasData ? formatCourse(tdc.targetBearing) : '–' }}</span></div>
      <div><span class="label">Seite</span><span class="mono">{{ sideText }}</span></div>
      <div><span class="label">Lage</span><span class="mono">{{ aobText }}</span></div>
      <div><span class="label">Schusswinkel</span><span class="mono text-amber">{{ sol ? (sol.gyroAngle >= 0 ? '+' : '') + sol.gyroAngle.toFixed(1) + '°' : '–' }}</span></div>
      <div><span class="label">Laufzeit</span><span class="mono">{{ sol?.valid ? Math.round(sol.runTimeSeconds) + ' s' : '–' }}</span></div>
      <div>
        <span class="label">Laufstrecke</span>
        <span class="mono" :class="sol && !sol.valid && sol.reason?.includes('Reichweite') ? 'text-red' : ''">
          {{ sol?.valid ? Math.round(sol.runDistanceMeters).toLocaleString('de-DE') : '–' }}
          <small class="text-muted"> / {{ tubeSpec ? tubeSpec.rangeMeters.toLocaleString('de-DE') : '–' }} m</small>
        </span>
      </div>
      <div v-if="sol && !sol.valid" class="reason text-red">{{ sol.reason }}</div>
      <div v-else-if="sol?.quality === 'stale'" class="reason text-amber">
        {{ tdc.staleReason ?? 'Zieldaten veraltet – Peilung, Kurs und Fahrt neu prüfen.' }}
      </div>
      <div v-else-if="sol?.quality === 'estimated'" class="reason text-amber">
        {{ estimatedNotice }}
      </div>
    </div>

    <div v-if="tdc.hasData" class="section sources">
      <table class="src-table" aria-label="Datenqualität und Herkunft">
        <tbody>
          <tr>
            <td class="label">Ziel</td>
            <td class="mono">{{ tdc.targetName ?? 'Unbekannt' }}</td>
            <td :class="targetSourceInfo.cls">{{ targetSourceInfo.text }}</td>
          </tr>
          <tr>
            <td class="label">Peilung</td>
            <td class="mono">{{ formatCourse(tdc.targetBearing) }}</td>
            <td :class="bearingSourceInfo.cls">{{ bearingSourceInfo.text }}</td>
          </tr>
          <tr>
            <td class="label">Entfernung</td>
            <td class="mono">{{ Math.round(tdc.targetRangeMeters).toLocaleString('de-DE') }} m</td>
            <td :class="rangeSourceInfo.cls">{{ rangeSourceInfo.text }}</td>
          </tr>
          <tr>
            <td class="label">Fahrt / Kurs</td>
            <td class="mono">{{ tdc.targetSpeedKnots.toFixed(1) }} kn · {{ formatCourse(tdc.targetCourse) }}</td>
            <td :class="sourceCls(tdc.sources?.speed === 'default' || tdc.sources?.course === 'default' ? 'default' : tdc.sources?.speed)">
              {{ tdc.sources?.speed === tdc.sources?.course ? sourceText(tdc.sources?.speed) : `${sourceText(tdc.sources?.speed)} / ${sourceText(tdc.sources?.course)}` }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="section dials">
      <RotaryDial v-model="course" label="Zielkurs" :min="0" :max="360" wrap :step="1" unit="°" :format="(v) => String(Math.round(v) % 360).padStart(3, '0')" />
      <RotaryDial v-model="speed" label="Zielfahrt" :min="0" :max="25" :step="0.5" :per-turn="20" unit="kn" :format="(v) => v.toFixed(1)" />
      <RotaryDial v-model="range" label="Entfernung" :min="200" :max="8000" :step="50" :per-turn="4000" unit="m" :format="(v) => Math.round(v).toLocaleString('de-DE')" />
    </div>

    <div class="section hint-row">
      <span class="hint">Regler mit dem Finger drehen oder +/− gedrückt halten.</span>
      <button type="button" class="clear-tdc touch-btn" @click="tdcClear(store); HAPTIC.tap()">
        <q-icon name="backspace" size="18px" />
        <span>Löschen</span>
      </button>
    </div>

    <div class="section tubes">
      <div class="tubes-head">
        <span class="label">Rohre · {{ store.uboat.reserveTorpedoes }} Reserve</span>
        <button type="button" class="flood-all touch-btn" @click="store.floodAllTubes(); HAPTIC.detent()">
          Alle fluten
        </button>
      </div>
      <div class="tubes-list">
        <div
          v-for="t in store.uboat.tubes"
          :key="t.id"
          class="tube"
          :class="{ selected: t.id === tdc.selectedTube }"
          @click="store.selectTube(t.id); HAPTIC.tap()"
        >
          <span class="tname">{{ tubeName(t.id) }}</span>
          <span class="tinfo">
            <span>{{ t.location === 'bow' ? 'Bug' : 'Heck' }} · {{ t.type }}</span>
            <span class="text-muted">{{ TORPEDO_SPECS[t.type].speedKnots }} kn · {{ reloadText(t) }}</span>
          </span>
          <span class="lamps">
            <i :class="{ on: lamp(t).ready }" class="green" />
            <i :class="{ on: lamp(t).flooding }" class="amber" />
            <i :class="{ on: lamp(t).empty }" class="red" />
          </span>
          <span class="depth" @click.stop>
            <button type="button" class="touch-btn" :aria-label="`Rohr ${tubeName(t.id)} Torpedotiefe verringern`" @click="store.setTubeDepth(t.id, t.depth - 1); HAPTIC.tap()">−</button>
            <span class="mono d-val">{{ t.depth }}m</span>
            <button type="button" class="touch-btn" :aria-label="`Rohr ${tubeName(t.id)} Torpedotiefe erhöhen`" @click="store.setTubeDepth(t.id, t.depth + 1); HAPTIC.tap()">+</button>
          </span>
          <button v-if="t.status === 'loaded'" type="button" class="flood touch-btn" @click.stop="store.floodTube(t.id); HAPTIC.detent()">Fluten</button>
          <span v-else class="flood-spacer" />
        </div>
      </div>
      <div class="lamp-legend"><i class="green on" /> Bereit <i class="amber on" /> Flutet <i class="red on" /> Leer</div>
    </div>

    <div class="section salvo">
      <div class="salvo-row">
        <span class="label">Fächer</span>
        <div class="salvo-btns" role="group" aria-label="Torpedoanzahl">
          <button
            v-for="n in [1, 2, 3, 4]"
            :key="n"
            type="button"
            class="touch-btn"
            :disabled="tube?.location === 'stern' && n > 1"
            :aria-pressed="(tdc.salvoCount ?? 1) === n"
            :aria-label="`Fächer mit ${n} ${n === 1 ? 'Torpedo' : 'Torpedos'}`"
            @click="store.setSalvo(n, null); HAPTIC.tap()"
          >{{ n }}×</button>
        </div>
        <template v-if="(tdc.salvoCount ?? 1) > 1 && tube?.location !== 'stern'">
          <span class="label">Streuung</span>
          <div class="salvo-btns" role="group" aria-label="Streuwinkel">
            <button
              v-for="sp in [1, 2, 3, 4]"
              :key="sp"
              type="button"
              class="touch-btn"
              :aria-pressed="(tdc.salvoSpreadDeg ?? 2) === sp"
              :aria-label="`Streuwinkel ${sp} Grad`"
              @click="store.setSalvo(null, sp); HAPTIC.tap()"
            >{{ sp }}°</button>
          </div>
        </template>
      </div>
    </div>

    <div class="section fire">
      <div v-if="canFire && !sol?.valid" class="blind-warn">
        Keine gültige Schusslösung – Torpedo läuft geradeaus!
      </div>
      <button
        type="button"
        class="fire-btn touch-btn"
        :class="{ warn: canFire && !sol?.valid, armed: confirmBlind }"
        :disabled="!canFire"
        @click="fire"
      >
        <span v-if="confirmBlind">Wirklich ohne Lösung feuern? Erneut tippen!</span>
        <span v-else-if="effectiveSalvo > 1">Fächer ({{ effectiveSalvo }} Torpedos) – los!</span>
        <span v-else>Rohr {{ tubeName(tdc.selectedTube) }} – Torpedo los!</span>
      </button>
    </div>

    <div v-if="running.length" class="section running">
      <div class="label">Laufende Torpedos</div>
      <div v-for="r in running" :key="r.id" class="run-row mono">
        <span>Rohr {{ r.tube }} · {{ r.type }}</span>
        <span :class="r.expected && r.elapsed > r.expected ? 'text-red' : 'text-amber'">
          {{ Math.floor(r.elapsed) }} s{{ r.expected ? ` / ${Math.round(r.expected)} s` : '' }}
        </span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.tdc {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  background: linear-gradient(180deg var(--in-oklab), var(--panel-2) 0%, var(--panel) 40%, var(--bg-deep) 100%);
  border-left: 2px solid var(--line-strong);
}
.section { flex-shrink: 0; padding: 10px 12px; border-bottom: 1px solid var(--line); }
.sol-lamp { font-size: 11px; padding: 3px 8px; border-radius: 3px; border: 1px solid var(--line-strong); color: var(--muted); background: var(--bg-deep); }
.sol-lamp.ok { color: var(--green); border-color: color-mix(in oklab, var(--green), black 45%); }
.sol-lamp.warn { color: var(--amber); border-color: var(--brass-dim); }
.sol-lamp.bad { color: var(--red); border-color: #7c2b26; }
.sources { padding: 8px 12px; background: rgba(9, 12, 13, 0.45); }
.src-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.src-table td { padding: 3px 4px; border-bottom: 1px solid color-mix(in oklab, var(--line), transparent 40%); }
.src-table tr:last-child td { border-bottom: none; }
.src-table td:last-child { text-align: right; font-size: 11px; }
.src-ok { color: var(--green); }
.src-hydro { color: var(--cyan); }
.src-warn { color: var(--amber); }
.salvo { padding: 8px 12px; }
.salvo-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.salvo-btns { display: flex; gap: 4px; }
.salvo-btns button {
  min-inline-size: 40px; min-block-size: 38px; font-family: var(--font-mono); font-size: 13px;
  background: var(--bg-deep); color: var(--muted); border: 1px solid var(--line-strong); border-radius: 4px; cursor: pointer;
}
.salvo-btns button[aria-pressed="true"] {
  background: linear-gradient(180deg var(--in-oklab), var(--brass-bright), var(--brass));
  color: #141008; border-color: var(--brass-bright); font-weight: 700;
}
.salvo-btns button:disabled { opacity: 0.35; cursor: default; }
.blind-warn {
  font-size: 12px; color: var(--amber); text-align: center; margin-bottom: 8px;
  padding: 5px 8px; background: rgba(229, 169, 60, 0.14); border: 1px solid var(--brass-dim); border-radius: 4px;
}
.fire-btn.warn {
  background: repeating-linear-gradient(-45deg, rgba(255, 220, 120, 0.14) 0 8px, transparent 8px 16px), linear-gradient(180deg, #9a6016, #5e3809);
  border-color: var(--amber);
}
.fire-btn.armed {
  background: linear-gradient(180deg, #d94c40, #8a1810);
  border-color: #ff9c91;
}
.readouts { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 14px; background: rgba(9, 12, 13, 0.35); }
.readouts > div { display: flex; justify-content: space-between; align-items: baseline; font-size: 13.5px; }
.readouts .label { font-size: 10.5px; }
.reason { grid-column: 1 / -1; font-size: 12px; }
.dials { display: flex; justify-content: space-between; gap: 8px; }
.hint-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-top: 8px; }
.hint { font-size: 11px; color: var(--muted); line-height: 1.4; }
.clear-tdc {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-block-size: 40px;
  padding: 0 10px;
  background: var(--bg-deep);
  color: var(--muted);
  border: 1px solid var(--line-strong);
  border-radius: 4px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 12px;
  text-transform: uppercase;
  cursor: pointer;
  flex-shrink: 0;
}
.tubes-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; }
.flood-all {
  min-block-size: 40px;
  padding: 0 12px;
  background: rgba(158, 199, 166, 0.12);
  color: var(--cyan);
  border: 1px solid var(--cyan-dim);
  border-radius: 4px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 12.5px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  cursor: pointer;
}
.tube {
  display: grid;
  grid-template-columns: 30px 1fr auto auto 66px;
  gap: 8px;
  align-items: center;
  min-block-size: 56px;
  padding: 6px 8px;
  margin-bottom: 5px;
  border: 1px solid var(--line);
  border-radius: 5px;
  cursor: pointer;
  background: linear-gradient(180deg var(--in-oklab), var(--panel-2), var(--panel));
}
.tube.selected { border-color: var(--brass); box-shadow: inset 4px 0 0 var(--brass-bright); }
.tname { font-family: var(--font-label); font-weight: 700; font-size: 18px; text-align: center; color: var(--brass-bright); }
.tinfo { display: flex; flex-direction: column; font-size: 12px; line-height: 1.3; }
.lamps { display: flex; gap: 4px; }
.lamps i,
.lamp-legend i { display: inline-block; width: 11px; height: 11px; border-radius: 50%; border: 1px solid #000; opacity: 0.25; }
.lamps i.on,
.lamp-legend i.on { opacity: 1; box-shadow: 0 0 6px currentColor; }
.lamps i.green,
.lamp-legend i.green { background: #74c476; color: #74c476; }
.lamps i.amber,
.lamp-legend i.amber { background: #e5a93c; color: #e5a93c; }
.lamps i.red,
.lamp-legend i.red { background: #e05246; color: #e05246; }
.depth { display: flex; align-items: center; gap: 4px; font-size: 12px; }
.d-val { min-width: 28px; text-align: center; }
.depth button, .flood {
  min-block-size: 40px;
  background: var(--bg-deep);
  color: var(--text);
  border: 1px solid var(--line-strong);
  border-radius: 4px;
  cursor: pointer;
}
.depth button { min-inline-size: 38px; font-size: 18px; font-weight: 700; padding: 0; }
.flood {
  min-inline-size: 64px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 12.5px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--brass-bright);
  border-color: var(--brass-dim);
}
.lamp-legend { display: flex; gap: 8px; align-items: center; font-size: 11px; color: var(--muted); margin-top: 6px; }
.fire-btn {
  width: 100%;
  min-block-size: 60px;
  display: flex;
  align-items: center;
  justify-content: center;
  background:
    repeating-linear-gradient(-45deg, rgba(255, 220, 180, 0.08) 0 6px, transparent 6px 12px),
    radial-gradient(ellipse at 50% 30%, #c83329, #7d1510);
  color: #fff;
  border: 2px solid #ef6c5d;
  border-radius: 6px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 20px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  cursor: pointer;
  box-shadow: 0 4px 12px rgba(224, 82, 70, 0.35);
}
.fire-btn:disabled { background: #261616; color: #7a5c5a; border-color: #382020; cursor: not-allowed; box-shadow: none; }
.run-row { display: flex; justify-content: space-between; font-size: 13px; padding: 3px 0; }

@media (max-height: 860px), (max-width: 900px) {
  .section { padding: 6px 10px; }
  .hint-row { padding: 3px 10px; }
  .hint { display: none; }
  .tubes-list {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 5px;
  }
  .tube {
    grid-template-columns: 24px 1fr auto;
    grid-template-rows: auto auto;
    gap: 3px 5px;
    padding: 5px 6px;
    margin-bottom: 0;
  }
  .tinfo { font-size: 11px; line-height: 1.15; min-width: 0; }
  .tinfo span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .depth { grid-column: 1 / 3; }
  .depth button { min-inline-size: 32px; min-block-size: 32px; font-size: 16px; }
  .flood { grid-column: 3; min-inline-size: 54px; min-block-size: 32px; font-size: 11px; }
  .flood-spacer { display: none; }
  .lamp-legend { display: none; }
  .fire-btn { min-block-size: 48px; font-size: 17px; }
}
</style>
