<script setup>
import { computed } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import { STATIONS } from '../stations/stations.js'

const store = useGameStore()

const depthText = computed(() => {
  const d = Math.round(store.uboat.depthMeters)
  const t = Math.round(store.uboat.targetDepthMeters)
  return d === t ? `${d} m` : `${d} → ${t} m`
})

const gunActive = computed(() => store.ui.station === 'bridge' && store.optics.gunMode)

const commands = [
  { key: 'T', label: 'Alarmtauchen', sub: '40 m', action: () => store.alarmDive(), danger: true },
  { key: 'P', label: 'Sehrohrtiefe', sub: '12 m', action: () => store.periscopeDepth() },
  { key: 'S', label: 'Auftauchen', sub: '0 m', action: () => store.surface() },
  { key: '␣', label: 'Torpedo los', sub: 'Rohr ' + 1, action: () => (gunActive.value ? store.fireDeckGun() : store.fireTorpedo()), fire: true },
]
</script>

<template>
  <div class="commandbar">
    <div class="tabs">
      <button
        v-for="s in STATIONS"
        :key="s.id"
        class="tab"
        :class="{ active: store.ui.station === s.id }"
        @click="store.setStation(s.id)"
      >
        <span class="fkey">{{ s.fkey }}</span>
        <span class="tab-label">{{ s.label }}</span>
        <span v-if="s.id === 'radio' && store.ui.unreadRadio" class="badge">{{ store.ui.unreadRadio }}</span>
      </button>
    </div>

    <div class="depth">
      <div class="label">Tiefe</div>
      <div class="mono" :class="store.uboat.depthMeters > 160 ? 'text-red' : 'text-cyan'">{{ depthText }}</div>
    </div>

    <div class="commands">
      <button
        v-for="c in commands"
        :key="c.key"
        class="cmd"
        :class="{ danger: c.danger, fire: c.fire }"
        @click="c.action"
      >
        <span class="key">{{ c.key }}</span>
        <span class="cmd-text">
          <span class="cmd-label">{{ c.fire && gunActive ? 'Geschütz Feuer' : c.label }}</span>
          <span class="cmd-sub">{{ c.fire ? (gunActive ? store.uboat.deckGun.ammo + ' Schuss' : 'Rohr ' + store.uboat.tdc.selectedTube) : c.sub }}</span>
        </span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.commandbar {
  display: flex;
  align-items: stretch;
  height: 56px;
  background: var(--bg-deep);
  border-top: 1px solid var(--line);
}
.tabs { display: flex; }
.tab {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 2px;
  padding: 0 18px;
  min-width: 112px;
  background: transparent;
  border: none;
  border-right: 1px solid var(--line);
  color: var(--muted);
  cursor: pointer;
  text-align: left;
}
.tab:hover { color: var(--text); background: var(--panel); }
.tab.active { color: var(--text); background: var(--panel); box-shadow: inset 0 2px 0 var(--cyan); }
.fkey { font-family: var(--font-mono); font-size: 10px; color: var(--cyan-dim); }
.tab.active .fkey { color: var(--cyan); }
.tab-label { font-family: var(--font-label); font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; font-size: 13px; }
.badge {
  position: absolute;
  top: 8px;
  right: 10px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 8px;
  background: var(--red);
  color: #fff;
  font-size: 10px;
  line-height: 16px;
  text-align: center;
}
.depth {
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 0 18px;
  margin-left: auto;
  border-left: 1px solid var(--line);
  min-width: 110px;
}
.depth .label { font-size: 10px; }
.commands { display: flex; gap: 6px; align-items: center; padding: 0 10px; border-left: 1px solid var(--line); }
.cmd {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 12px 0 6px;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 3px;
  color: var(--text);
  cursor: pointer;
}
.cmd:hover { border-color: var(--line-strong); background: var(--panel-2); }
.key {
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 600;
  width: 24px;
  height: 24px;
  border: 1px solid var(--line-strong);
  border-radius: 2px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--cyan);
}
.cmd-text { display: flex; flex-direction: column; align-items: flex-start; line-height: 1.1; }
.cmd-label { font-family: var(--font-label); font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; font-size: 12px; }
.cmd-sub { font-size: 10px; color: var(--muted); }
.cmd.danger .key { color: var(--red); border-color: #6b2424; }
.cmd.fire { border-color: #6b2424; }
.cmd.fire .key { color: #fff; background: #8c1d1d; border-color: #b52a2a; }
</style>
