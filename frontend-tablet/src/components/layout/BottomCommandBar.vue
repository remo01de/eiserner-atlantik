<script setup>
import { computed } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import { STATIONS } from '../stations/stations.js'
import { crushDepth } from '../../engine/uboatSpecs.js'
import { formatCourse } from '../../utils/format.js'
import { HAPTIC } from '../../utils/haptics.js'

defineProps({
  helmOpen: { type: Boolean, default: false },
})
const emit = defineEmits(['toggle-helm'])

const store = useGameStore()

const depthText = computed(() => {
  const d = Math.round(store.uboat.depthMeters)
  const t = Math.round(store.uboat.targetDepthMeters)
  return d === t ? `${d}m` : `${d}→${t}m`
})

const crush = computed(() => crushDepth(store.uboat.hullIntegrity))
const gunActive = computed(() => store.ui.station === 'bridge' && store.optics.gunMode)

function selectStation(id) {
  store.setStation(id)
  HAPTIC.tap()
}

function doAlarmDive() {
  store.alarmDive()
  HAPTIC.alarm()
}

function doPeriscope() {
  store.periscopeDepth()
  HAPTIC.detent()
}

function doSurface() {
  store.surface()
  HAPTIC.detent()
}

function doFire() {
  if (gunActive.value) store.fireDeckGun()
  else store.fireTorpedo()
  HAPTIC.fire()
}
</script>

<template>
  <footer class="commandbar" aria-label="Tablet-Kommandopult">
    <!-- Gefechtsstationen (große Touch-Schalter) -->
    <nav class="tabs" aria-label="Gefechtsstationen">
      <button
        v-for="s in STATIONS"
        :key="s.id"
        type="button"
        class="tab touch-btn"
        :aria-pressed="store.ui.station === s.id"
        @click="selectStation(s.id)"
      >
        <span class="lamp-bar" aria-hidden="true" />
        <q-icon :name="s.icon" size="21px" class="tab-ico" aria-hidden="true" />
        <span class="tab-label">{{ s.label }}</span>
        <span v-if="s.id === 'radio' && store.ui.unreadRadio" class="badge">{{ store.ui.unreadRadio }}</span>
      </button>
    </nav>

    <!-- Interaktiver Fahrstand-Schalter: öffnet die permanente Steuer-Schublade auf jeder Station -->
    <button
      type="button"
      class="fahrstand-btn touch-btn"
      :aria-expanded="helmOpen"
      aria-controls="helm-drawer"
      aria-label="Fahrstand öffnen (Kurs, Maschine, Tiefe)"
      @click="HAPTIC.detent(); emit('toggle-helm')"
    >
      <div class="fs-head">
        <q-icon name="tune" size="18px" class="fs-ico" aria-hidden="true" />
        <span class="fs-title">Fahrstand</span>
      </div>
      <div class="fs-vals mono">
        <span class="text-brass">{{ formatCourse(store.uboat.heading) }}</span>
        <span class="text-cyan">{{ store.uboat.speedKnots.toFixed(1) }}kn</span>
        <span :class="store.uboat.depthMeters > crush ? 'text-red' : 'text-cyan'">{{ depthText }}</span>
      </div>
    </button>

    <!-- Sofortbefehle & Feuer -->
    <div class="commands" role="group" aria-label="Sofortbefehle">
      <button type="button" class="cmd danger touch-btn" @click="doAlarmDive">
        <q-icon name="arrow_downward" size="18px" aria-hidden="true" />
        <span class="cmd-text">
          <span class="cmd-label">Alarm</span>
          <span class="cmd-sub">40 m</span>
        </span>
      </button>
      <button type="button" class="cmd touch-btn" @click="doPeriscope">
        <q-icon name="radar" size="18px" aria-hidden="true" />
        <span class="cmd-text">
          <span class="cmd-label">Sehrohr</span>
          <span class="cmd-sub">12 m</span>
        </span>
      </button>
      <button type="button" class="cmd touch-btn" @click="doSurface">
        <q-icon name="arrow_upward" size="18px" aria-hidden="true" />
        <span class="cmd-text">
          <span class="cmd-label">Auf</span>
          <span class="cmd-sub">0 m</span>
        </span>
      </button>
      <button type="button" class="cmd fire touch-btn" @click="doFire">
        <q-icon name="local_fire_department" size="20px" aria-hidden="true" />
        <span class="cmd-text">
          <span class="cmd-label">{{ gunActive ? 'Feuer!' : 'Los!' }}</span>
          <span class="cmd-sub">{{ gunActive ? store.uboat.deckGun.ammo + ' Sch.' : 'Rohr ' + store.uboat.tdc.selectedTube }}</span>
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
  gap: 6px;
  min-height: calc(68px + var(--safe-bottom));
  padding: 5px max(8px, var(--safe-right)) max(6px, var(--safe-bottom)) max(8px, var(--safe-left));
  background: linear-gradient(180deg var(--in-oklab), var(--panel-2) 0%, var(--panel) 45%, var(--bg-deep) 100%);
  border-top: 2px solid var(--line-strong);
  box-shadow: inset 0 1px 0 var(--bevel-light), 0 -4px 14px rgba(0, 0, 0, 0.6);
  z-index: 50;
}

.tabs {
  display: flex;
  gap: 4px;
  min-width: 0;
  flex: 1 1 auto;
}
.tab {
  position: relative;
  flex: 1 1 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-inline-size: 56px;
  min-block-size: 54px;
  padding: 6px 4px 4px;
  background: linear-gradient(180deg var(--in-oklab), rgba(0, 0, 0, 0.16), rgba(0, 0, 0, 0.36));
  border: 1px solid var(--line);
  border-radius: 5px;
  color: var(--muted);
  cursor: pointer;
  white-space: nowrap;
}
.lamp-bar {
  position: absolute;
  top: 4px;
  left: 10px;
  right: 10px;
  height: 3px;
  border-radius: 2px;
  background: #232b2d;
}
.tab[aria-pressed="true"] {
  color: var(--brass-bright);
  border-color: var(--brass-dim);
  background: linear-gradient(180deg var(--in-oklab), rgba(200, 157, 84, 0.2), var(--panel));
  box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.4);
}
.tab[aria-pressed="true"] .lamp-bar {
  background: var(--brass-bright);
  box-shadow: 0 0 8px var(--brass);
}
.tab-label {
  font-family: var(--font-label);
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  font-size: 12px;
}
.badge {
  position: absolute;
  top: 6px;
  right: 6px;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 9px;
  background: var(--red);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  line-height: 18px;
  text-align: center;
  box-shadow: 0 0 8px rgba(224, 82, 70, 0.65);
}

/* Permanenter Fahrstand-Auslöser */
.fahrstand-btn {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 2px;
  min-inline-size: 176px;
  min-block-size: 54px;
  padding: 4px 12px;
  background: linear-gradient(180deg var(--in-oklab), #1e2729, #101618);
  border: 1.5px solid var(--brass-dim);
  border-radius: 6px;
  color: var(--text);
  cursor: pointer;
  flex-shrink: 0;
  box-shadow: inset 0 1px 0 rgba(230, 190, 114, 0.16);
}
.fahrstand-btn[aria-expanded="true"] {
  border-color: var(--brass-bright);
  background: linear-gradient(180deg var(--in-oklab), rgba(200, 157, 84, 0.26), #151b1d);
  box-shadow: 0 0 14px rgba(200, 157, 84, 0.3);
}
.fs-head {
  display: flex;
  align-items: center;
  gap: 5px;
  color: var(--brass-bright);
}
.fs-title {
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 12.5px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}
.fs-vals {
  display: flex;
  gap: 8px;
  font-size: 12px;
  font-weight: 600;
}

/* Sofortbefehle */
.commands {
  display: flex;
  gap: 5px;
  align-items: stretch;
  flex-shrink: 0;
}
.cmd {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-inline-size: 64px;
  min-block-size: 54px;
  padding: 0 10px;
  background: linear-gradient(180deg var(--in-oklab), var(--panel-2), var(--panel));
  border: 1px solid var(--line-strong);
  border-radius: 5px;
  color: var(--text);
  cursor: pointer;
  white-space: nowrap;
}
.cmd-text { display: flex; flex-direction: column; align-items: flex-start; line-height: 1.1; }
.cmd-label { font-family: var(--font-label); font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; font-size: 13px; }
.cmd-sub { font-size: 10px; color: var(--muted); }
.cmd.danger { border-color: #8f3028; color: #ffb4ab; background: linear-gradient(180deg var(--in-oklab), #2f1412, #1b0b0a); }
.cmd.fire {
  min-inline-size: 88px;
  border-color: #d14236;
  background:
    repeating-linear-gradient(-45deg, rgba(224, 82, 70, 0.16) 0 6px, transparent 6px 12px),
    linear-gradient(180deg var(--in-oklab), #6b1d19, #3c0f0d);
  color: #fff;
  box-shadow: 0 0 12px rgba(224, 82, 70, 0.3);
}
.cmd.fire .cmd-sub { color: #ffd4ce; }

@container commandbar (max-width: 1080px) {
  .fahrstand-btn { min-inline-size: 146px; padding: 4px 8px; }
  .cmd { min-inline-size: 54px; padding: 0 8px; }
  .cmd-sub { display: none; }
}
@media (max-width: 960px) {
  .commandbar {
    flex-wrap: wrap;
    gap: 6px;
  }
  .tabs {
    flex: 1 0 100%;
    order: 2;
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
  .tab {
    min-inline-size: 0;
    min-block-size: 50px;
    padding: 6px 2px 4px;
  }
  .tab-label {
    font-size: 11px;
    letter-spacing: 0.04em;
  }
  .fahrstand-btn {
    flex: 1 1 auto;
    min-inline-size: 0;
    min-block-size: 48px;
    order: 1;
  }
  .commands {
    flex: 0 1 auto;
    order: 1;
    justify-content: flex-end;
  }
  .cmd {
    min-inline-size: 52px;
    min-block-size: 48px;
    padding: 0 8px;
  }
  .cmd.fire {
    min-inline-size: 74px;
  }
  .cmd-sub { display: none; }
}
</style>
