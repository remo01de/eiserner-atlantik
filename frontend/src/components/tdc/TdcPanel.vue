<script setup>
import { computed } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import RotaryDial from './RotaryDial.vue'
import { tdcClear, tdcSetValue, tubeName } from '../../engine/TorpedoSystem.js'
import { TORPEDO_SPECS } from '../../utils/ballistics.js'
import { normalize180 } from '../../utils/geo.js'
import { formatCourse } from '../../utils/format.js'

const store = useGameStore()
const tdc = computed(() => store.uboat.tdc)
const sol = computed(() => tdc.value.solution)
const tube = computed(() => store.uboat.tubes.find((t) => t.id === tdc.value.selectedTube))

const course = computed({ get: () => tdc.value.targetCourse, set: (v) => tdcSetValue(store, 'targetCourse', v) })
const speed = computed({ get: () => tdc.value.targetSpeedKnots, set: (v) => tdcSetValue(store, 'targetSpeedKnots', v) })
const range = computed({ get: () => tdc.value.targetRangeMeters, set: (v) => tdcSetValue(store, 'targetRangeMeters', v) })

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
  if (t.status === 'empty') return store.uboat.reserveTorpedoes ? 'leer' : 'leer – keine Reserve'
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
</script>

<template>
  <div class="tdc">
    <div class="panel-title">
      <span>TVhRe · Vorhaltrechner</span>
      <span class="sol-lamp" :class="{ ok: sol?.valid, bad: sol && !sol.valid }">{{ !tdc.hasData ? 'keine Daten' : sol?.valid ? 'Lösung' : 'keine Lösung' }}</span>
    </div>

    <div class="section readouts">
      <div><span class="label">Peilung</span><span class="mono">{{ tdc.hasData ? formatCourse(tdc.targetBearing) : '–' }}</span></div>
      <div><span class="label">Seite</span><span class="mono">{{ sideText }}</span></div>
      <div><span class="label">Lage</span><span class="mono">{{ aobText }}</span></div>
      <div><span class="label">Schusswinkel</span><span class="mono text-amber">{{ sol ? (sol.gyroAngle >= 0 ? '+' : '') + sol.gyroAngle.toFixed(1) + '°' : '–' }}</span></div>
      <div><span class="label">Laufzeit</span><span class="mono">{{ sol?.valid ? Math.round(sol.runTimeSeconds) + ' s' : '–' }}</span></div>
      <div><span class="label">Laufstrecke</span><span class="mono">{{ sol?.valid ? Math.round(sol.runDistanceMeters).toLocaleString('de-DE') + ' m' : '–' }}</span></div>
      <div v-if="sol && !sol.valid" class="reason text-red">{{ sol.reason }}</div>
    </div>

    <div class="section dials">
      <RotaryDial v-model="course" label="Zielkurs" :min="0" :max="360" wrap :step="1" unit="°" :format="(v) => String(Math.round(v) % 360).padStart(3, '0')" />
      <RotaryDial v-model="speed" label="Zielfahrt" :min="0" :max="25" :step="0.5" :per-turn="20" unit="kn" :format="(v) => v.toFixed(1)" />
      <RotaryDial v-model="range" label="Entfernung" :min="200" :max="8000" :step="50" :per-turn="4000" unit="m" :format="(v) => Math.round(v).toLocaleString('de-DE')" />
    </div>
    <div class="section hint-row">
      <span class="hint">Peilung kommt von Sehrohr/UZO (Enter). Kurs, Fahrt und Entfernung einstellen oder schätzen.</span>
      <q-btn flat dense size="sm" color="blue-grey-4" icon="backspace" @click="tdcClear(store)"><q-tooltip>Daten löschen</q-tooltip></q-btn>
    </div>

    <div class="section tubes">
      <div class="tubes-head">
        <span class="label">Rohre · {{ store.uboat.reserveTorpedoes }} Reserve</span>
        <q-btn flat dense size="sm" color="cyan-4" label="Alle bewässern" @click="store.floodAllTubes()" />
      </div>
      <div
        v-for="t in store.uboat.tubes" :key="t.id"
        class="tube" :class="{ selected: t.id === tdc.selectedTube }"
        @click="store.selectTube(t.id)"
      >
        <span class="tname">{{ tubeName(t.id) }}</span>
        <span class="tinfo">
          <span>{{ t.location === 'bow' ? 'Bug' : 'Heck' }} · {{ t.type }}</span>
          <span class="text-muted">{{ TORPEDO_SPECS[t.type].speedKnots }} kn · {{ reloadText(t) }}</span>
        </span>
        <span class="lamps">
          <i :class="{ on: lamp(t).ready }" class="green" title="Bereit" />
          <i :class="{ on: lamp(t).flooding }" class="amber" title="Flutet" />
          <i :class="{ on: lamp(t).empty }" class="red" title="Leer" />
        </span>
        <span class="depth" @click.stop>
          <button @click="store.setTubeDepth(t.id, t.depth - 1)">−</button>
          <span class="mono">{{ t.depth }} m</span>
          <button @click="store.setTubeDepth(t.id, t.depth + 1)">+</button>
        </span>
        <button v-if="t.status === 'loaded'" class="flood" @click.stop="store.floodTube(t.id)">Fluten</button>
        <span v-else class="flood-spacer" />
      </div>
      <div class="lamp-legend"><i class="green on" /> Bereit <i class="amber on" /> Flutet <i class="red on" /> Leer</div>
    </div>

    <div class="section fire">
      <button class="fire-btn" :disabled="!canFire" @click="store.fireTorpedo()">
        <span>Rohr {{ tubeName(tdc.selectedTube) }} – los!</span>
        <small>Leertaste</small>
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
  display: flex; flex-direction: column; height: 100%; overflow-y: auto;
  background: linear-gradient(180deg var(--in-oklab), var(--panel-2) 0%, var(--panel) 40%, var(--bg-deep) 100%);
  border-left: 2px solid var(--line-strong);
}
.section { padding: 10px 12px; border-bottom: 1px solid var(--line); }
.sol-lamp { font-size: 10px; padding: 1px 6px; border-radius: 2px; border: 1px solid var(--line-strong); color: var(--muted); background: var(--bg-deep); }
.sol-lamp.ok { color: var(--green); border-color: color-mix(in oklab, var(--green), black 45%); }
.sol-lamp.bad { color: var(--red); border-color: #7c2b26; }
.readouts { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 12px; background: rgba(9, 12, 13, 0.35); }
.readouts > div { display: flex; justify-content: space-between; align-items: baseline; font-size: 13px; }
.readouts .label { font-size: 10px; }
.reason { grid-column: 1 / -1; font-size: 11px; }
.dials { display: flex; justify-content: space-between; }
.hint-row { display: flex; align-items: center; gap: 6px; padding-top: 4px; }
.hint { font-size: 10px; color: var(--muted); line-height: 1.4; }
.tubes-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; }
.tube {
  display: grid; grid-template-columns: 30px 1fr auto auto 52px; gap: 8px; align-items: center;
  padding: 5px 6px; margin-bottom: 3px; border: 1px solid var(--line); border-radius: 2px; cursor: pointer;
  background: linear-gradient(180deg var(--in-oklab), var(--panel-2), var(--panel));
}
.tube.selected { border-color: var(--brass); box-shadow: inset 3px 0 0 var(--brass-bright); }
.tname { font-family: var(--font-label); font-weight: 700; font-size: 16px; text-align: center; color: var(--brass-bright); }
.tinfo { display: flex; flex-direction: column; font-size: 11px; line-height: 1.3; }
.lamps { display: flex; gap: 4px; }
i { display: inline-block; width: 10px; height: 10px; border-radius: 50%; border: 1px solid #000; opacity: 0.25; }
i.on { opacity: 1; box-shadow: 0 0 6px currentColor; }
i.green { background: #74c476; color: #74c476; }
i.amber { background: #e5a93c; color: #e5a93c; }
i.red { background: #e05246; color: #e05246; }
.depth { display: flex; align-items: center; gap: 3px; font-size: 11px; }
.depth button, .flood {
  height: 22px; font-size: 11px; background: var(--bg-deep); color: var(--muted); border: 1px solid var(--line-strong); border-radius: 2px; cursor: pointer;
}
.depth button { width: 20px; padding: 0; }
.flood { font-family: var(--font-label); font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--brass-bright); border-color: var(--brass-dim); }
.lamp-legend { display: flex; gap: 6px; align-items: center; font-size: 10px; color: var(--muted); margin-top: 4px; }
.fire-btn {
  width: 100%; height: 56px; display: flex; flex-direction: column; align-items: center; justify-content: center;
  background:
    repeating-linear-gradient(-45deg, rgba(255, 220, 180, 0.08) 0 6px, transparent 6px 12px),
    radial-gradient(ellipse at 50% 30%, #c83329, #7d1510);
  color: #fff; border: 2px solid #52100d; border-radius: 3px;
  font-family: var(--font-label); font-weight: 700; font-size: 18px; letter-spacing: 0.16em; text-transform: uppercase; cursor: pointer;
  box-shadow: 0 3px 0 #2a0605, inset 0 1px 0 rgba(255, 230, 210, 0.25);
}
.fire-btn small { font-size: 10px; letter-spacing: 0.12em; opacity: 0.8; }
.fire-btn:active:not(:disabled) { transform: translateY(1px); }
.fire-btn:disabled { background: #261616; color: #7a5c5a; border-color: #382020; cursor: not-allowed; box-shadow: none; }
.run-row { display: flex; justify-content: space-between; font-size: 12px; padding: 2px 0; }
</style>
