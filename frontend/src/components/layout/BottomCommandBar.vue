<script setup>
import { computed } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import { STATIONS } from '../stations/stations.js'
import { crushDepth } from '../../engine/uboatSpecs.js'
import { formatCourse } from '../../utils/format.js'

const store = useGameStore()

const depthText = computed(() => {
  const d = Math.round(store.uboat.depthMeters)
  const t = Math.round(store.uboat.targetDepthMeters)
  return d === t ? `${d} m` : `${d}→${t} m`
})

const crush = computed(() => crushDepth(store.uboat.hullIntegrity))
const gunActive = computed(() => store.ui.station === 'bridge' && store.optics.gunMode)
const lotText = computed(() => {
  const w = store.environment.waterDepthMeters ?? 2000
  return w >= 500 ? '>500 m' : `${Math.round(w)} m`
})
const lotTitle = computed(() => {
  const w = store.environment.waterDepthMeters ?? 2000
  const uk = store.environment.underKeelMeters ?? 1995
  return w >= 500
    ? 'Atlas-Echolot: Tiefsee (> 500 m)'
    : `Atlas-Echolot: Wassertiefe ${Math.round(w)} m · Wasser unter dem Kiel ${Math.round(uk)} m`
})
const lotClass = computed(() => {
  const lvl = store.environment.shallowWarning
  if (lvl === 'danger') return 'text-red'
  if (lvl === 'warn') return 'text-amber'
  return 'text-muted'
})

const stationLabels = {
  map: 'Kartentisch',
  bridge: 'Brücke',
  periscope: 'Sehrohr',
  tdc: 'TVhRe',
  hydrophone: 'Horchraum',
  radio: 'Funk/KTB',
}

const commands = [
  { key: 'T', label: 'Alarmtauchen', sub: '40 m', action: () => store.alarmDive(), danger: true },
  { key: 'P', label: 'Sehrohrtiefe', sub: '12 m', action: () => store.periscopeDepth() },
  { key: 'S', label: 'Auftauchen', sub: '0 m', action: () => store.surface() },
  { key: '␣', label: 'Torpedo los', sub: '', action: () => (gunActive.value ? store.fireDeckGun() : store.fireTorpedo()), fire: true },
]
</script>

<template>
  <footer class="commandbar" aria-label="Kommandanten-Pult">
    <!-- Gefechtsstationen (Schott-Schalter) -->
    <nav class="tabs" aria-label="Gefechtsstationen">
      <button
        v-for="s in STATIONS"
        :key="s.id"
        type="button"
        class="tab"
        :aria-pressed="store.ui.station === s.id"
        @click="store.setStation(s.id)"
      >
        <span class="lamp-bar" aria-hidden="true" />
        <span class="fkey">{{ s.fkey }}</span>
        <span class="tab-label">{{ stationLabels[s.id] ?? s.label }}</span>
        <span v-if="s.id === 'radio' && store.ui.unreadRadio" class="badge">{{ store.ui.unreadRadio }}</span>
      </button>
    </nav>

    <!-- Ständiger Mini-Fahrstand auf allen Stationen -->
    <div class="fahrstand" role="status" aria-label="Fahrstand-Anzeigen">
      <div class="gauge">
        <span class="label">Kurs</span>
        <span class="mono text-brass">{{ formatCourse(store.uboat.heading) }}</span>
      </div>
      <div class="gauge">
        <span class="label">{{ store.isSubmerged ? 'E-Masch.' : 'Diesel' }}</span>
        <span class="mono text-cyan">{{ store.uboat.speedKnots.toFixed(1) }} kn</span>
      </div>
      <div class="gauge">
        <span class="label">Tiefe</span>
        <span class="mono" :class="store.uboat.depthMeters > crush ? 'text-red' : 'text-cyan'">{{ depthText }}</span>
      </div>
      <div class="gauge lot-gauge" :title="lotTitle">
        <span class="label">Echolot</span>
        <span class="mono" :class="lotClass">{{ lotText }}</span>
      </div>
    </div>

    <!-- Gefechtsbefehle & Abfeuerung -->
    <div class="commands" role="group" aria-label="Sofortbefehle">
      <button
        v-for="c in commands"
        :key="c.key"
        type="button"
        class="cmd"
        :class="{ danger: c.danger, fire: c.fire }"
        @click="c.action"
      >
        <span class="key" aria-hidden="true">{{ c.key }}</span>
        <span class="cmd-text">
          <span class="cmd-label">{{ c.fire && gunActive ? 'Geschütz Feuer' : c.label }}</span>
          <span class="cmd-sub">{{ c.fire ? (gunActive ? store.uboat.deckGun.ammo + ' Schuss' : 'Rohr ' + store.uboat.tdc.selectedTube) : c.sub }}</span>
        </span>
      </button>
    </div>
  </footer>
</template>

<style scoped>
.commandbar {
  container-type: inline-size;
  container-name: commandbar;
  display: flex;
  align-items: stretch;
  min-height: 60px;
  background:
    linear-gradient(180deg var(--in-oklab), var(--panel-2) 0%, var(--panel) 45%, var(--bg-deep) 100%);
  border-top: 2px solid var(--line-strong);
  box-shadow: inset 0 1px 0 var(--bevel-light), 0 -3px 10px rgba(0, 0, 0, 0.55);
  z-index: 50;
}

.tabs { display: flex; min-width: 0; }
.tab {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 2px;
  padding: 4px 12px 2px;
  min-inline-size: 84px;
  min-block-size: 48px;
  background: linear-gradient(180deg var(--in-oklab), rgba(0, 0, 0, 0.14), rgba(0, 0, 0, 0.34));
  border: none;
  border-right: 1px solid var(--line);
  color: var(--muted);
  cursor: pointer;
  text-align: left;
  white-space: nowrap;
}
.lamp-bar {
  position: absolute;
  top: 4px;
  left: 10px;
  right: 10px;
  height: 3px;
  border-radius: 1px;
  background: #232b2d;
  border: 1px solid rgba(0, 0, 0, 0.5);
}
@media (hover: hover) {
  .tab:hover { color: var(--text); background: var(--panel-2); }
}
.tab:focus-visible { outline: 2px solid var(--brass-bright); outline-offset: -2px; }
.tab[aria-pressed="true"] {
  color: var(--brass-bright);
  background: linear-gradient(180deg var(--in-oklab), rgba(200, 157, 84, 0.16), var(--panel));
  box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.45);
}
.tab[aria-pressed="true"] .lamp-bar {
  background: var(--brass-bright);
  box-shadow: 0 0 8px var(--brass);
}
.fkey { font-family: var(--font-mono); font-size: 9.5px; color: var(--muted); margin-top: 3px; }
.tab[aria-pressed="true"] .fkey { color: var(--brass); }
.tab-label { font-family: var(--font-label); font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; font-size: 12.5px; }
.badge {
  position: absolute;
  top: 9px;
  right: 7px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 8px;
  background: var(--red);
  color: #fff;
  font-size: 10px;
  font-weight: 700;
  line-height: 16px;
  text-align: center;
  box-shadow: 0 0 6px rgba(224, 82, 70, 0.6);
}

/* Permanenter Mini-Fahrstand */
.fahrstand {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-left: auto;
  padding: 4px 12px;
  background: var(--bg-deep);
  border-left: 1px solid var(--brass-dim);
  border-right: 1px solid var(--brass-dim);
  box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.65);
  white-space: nowrap;
}
.gauge {
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-inline-size: 56px;
}
.gauge .label { font-size: 9px; letter-spacing: 0.14em; }
.gauge .mono { font-size: 12.5px; font-weight: 600; }

/* Gefechtsbefehle */
.commands { display: flex; gap: 5px; align-items: center; padding: 0 8px; flex-shrink: 0; }
.cmd {
  display: flex;
  align-items: center;
  gap: 7px;
  min-block-size: 42px;
  padding: 0 10px 0 6px;
  background: linear-gradient(180deg var(--in-oklab), var(--panel-2), var(--panel));
  border: 1px solid var(--line-strong);
  border-radius: 3px;
  color: var(--text);
  cursor: pointer;
  white-space: nowrap;
  box-shadow: inset 0 1px 0 var(--bevel-light), 0 1px 2px rgba(0, 0, 0, 0.55);
}
@media (hover: hover) {
  .cmd:hover { border-color: var(--brass); background: color-mix(in oklab, var(--panel-2), var(--brass) 8%); }
}
.cmd:focus-visible { outline: 2px solid var(--brass-bright); outline-offset: 2px; }
.key {
  font-family: var(--font-mono);
  font-size: 11.5px;
  font-weight: 700;
  min-inline-size: 24px;
  min-block-size: 24px;
  background: var(--bg-deep);
  border: 1px solid var(--brass-dim);
  border-radius: 2px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--brass-bright);
}
.cmd-text { display: flex; flex-direction: column; align-items: flex-start; line-height: 1.1; }
.cmd-label { font-family: var(--font-label); font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; font-size: 12px; }
.cmd-sub { font-size: 9.5px; color: var(--muted); }

.cmd.danger { border-color: #7c2b26; }
.cmd.danger .key { color: #ff8a7e; border-color: #8f3028; background: #2c100e; }

/* Roter Gefechts-Abfeuerungsschalter mit Warnstreifen */
.cmd.fire {
  border-color: #b5382e;
  background:
    repeating-linear-gradient(-45deg, rgba(224, 82, 70, 0.14) 0 5px, transparent 5px 10px),
    linear-gradient(180deg var(--in-oklab), #4d1715, #2f0d0c);
}
.cmd.fire .key { color: #fff; background: #a82019; border-color: #ef6c5d; box-shadow: 0 0 6px rgba(224, 82, 70, 0.45); }
.cmd.fire .cmd-label { color: #ffdeda; }

@container commandbar (max-width: 1260px) {
  .tab { min-inline-size: 0; padding: 4px 9px 2px; }
  .tab-label { font-size: 11.5px; letter-spacing: 0.06em; }
  .fahrstand { gap: 8px; padding: 4px 8px; }
  .gauge { min-inline-size: 48px; }
  .gauge .mono { font-size: 11.5px; }
  .commands { gap: 4px; padding: 0 6px; }
  .cmd { padding: 0 7px 0 5px; gap: 5px; }
  .cmd-label { font-size: 11px; letter-spacing: 0.04em; }
}
@container commandbar (max-width: 1140px) {
  .tab { padding: 4px 7px 2px; }
  .lot-gauge,
  .cmd-sub { display: none; }
  .gauge { min-inline-size: 44px; }
  .key { min-inline-size: 20px; min-block-size: 20px; font-size: 10.5px; }
}
@media (max-width: 960px) {
  .commandbar {
    flex-wrap: wrap;
    min-height: 0;
  }
  .tabs {
    flex: 1 0 100%;
    order: 2;
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    border-top: 1px solid var(--line);
  }
  .tab {
    min-inline-size: 0;
    min-block-size: 44px;
    align-items: center;
    text-align: center;
    padding: 4px 3px 3px;
  }
  .tab:last-child { border-right: none; }
  .fkey { display: none; }
  .tab-label {
    font-size: 11px;
    letter-spacing: 0.04em;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .fahrstand {
    flex: 1 1 auto;
    order: 1;
    margin-left: 0;
    border-left: none;
    justify-content: flex-start;
    gap: 10px;
    padding: 4px 10px;
  }
  .commands {
    flex: 0 1 auto;
    order: 1;
    padding: 4px 6px;
  }
  .cmd {
    min-block-size: 36px;
    padding: 0 7px 0 5px;
  }
}
</style>
