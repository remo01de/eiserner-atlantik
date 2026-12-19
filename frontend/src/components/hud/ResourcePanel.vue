<script setup>
import { computed } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import { batteryPerHour, crushDepth, dieselPerHour, orderKnots } from '../../engine/uboatSpecs.js'
import { formatDuration } from '../../utils/format.js'

const store = useGameStore()
const u = computed(() => store.uboat)

const dieselEndurance = computed(() => {
  const rate = dieselPerHour(Math.max(u.value.speedKnots, 0.1), u.value.batteryPercent < 100)
  return u.value.dieselPercent / rate
})
const dieselRange = computed(() => dieselEndurance.value * Math.abs(u.value.speedKnots))
const effectiveElectricSpeed = computed(() => {
  const maxElectric = orderKnots('ak', true)
  const speed = Math.abs(u.value.speedKnots)
  const target = Math.min(maxElectric, Math.abs(u.value.targetSpeedKnots))
  return Math.min(maxElectric, speed > target ? target : speed)
})
const batteryEndurance = computed(() => u.value.batteryPercent / batteryPerHour(effectiveElectricSpeed.value))

const torpedoes = computed(() => u.value.tubes.filter((t) => t.loaded).length)

function barClass(v) {
  if (v < 15) return 'crit'
  if (v < 35) return 'low'
  return ''
}
</script>

<template>
  <div class="res">
    <div class="res-row">
      <div class="top"><span class="label">Diesel</span><span class="mono">{{ u.dieselPercent.toFixed(1) }} %</span></div>
      <div class="bar"><div :class="barClass(u.dieselPercent)" :style="{ width: u.dieselPercent + '%' }" /></div>
      <div class="hint">
        <template v-if="!store.isSubmerged && Math.abs(u.speedKnots) > 0.5">≈ {{ Math.round(dieselRange).toLocaleString('de-DE') }} sm bei {{ u.speedKnots.toFixed(0) }} kn</template>
        <template v-else>Diesel steht</template>
      </div>
    </div>
    <div class="res-row">
      <div class="top"><span class="label">Batterie</span><span class="mono">{{ u.batteryPercent.toFixed(1) }} %</span></div>
      <div class="bar battery"><div :class="barClass(u.batteryPercent)" :style="{ width: u.batteryPercent + '%' }" /></div>
      <div class="hint">
        <template v-if="store.isSubmerged">≈ {{ formatDuration(batteryEndurance) }} bei {{ effectiveElectricSpeed.toFixed(1) }} kn</template>
        <template v-else-if="u.batteryPercent < 100">Wird geladen</template>
        <template v-else>Voll geladen</template>
      </div>
    </div>
    <div class="res-row">
      <div class="top"><span class="label">Druckkörper</span><span class="mono">{{ u.hullIntegrity.toFixed(0) }} %</span></div>
      <div class="bar hull"><div :class="barClass(u.hullIntegrity)" :style="{ width: u.hullIntegrity + '%' }" /></div>
      <div class="hint">Zerstörtiefe ≈ {{ Math.round(crushDepth(u.hullIntegrity)) }} m</div>
    </div>
    <div v-if="u.floodingRate > 0.05" class="res-row flood">
      <div class="top"><span class="label">Wassereinbruch</span><span class="mono text-red">{{ u.floodingRate.toFixed(1) }} t/h</span></div>
      <div class="hint">Leckwehr dichtet ab · bei wenig Fahrt sackt das Boot durch</div>
    </div>
    <div class="tubes">
      <div class="label">Rohre</div>
      <div class="tube-row">
        <span v-for="t in u.tubes" :key="t.id" class="tube" :class="{ loaded: t.loaded }" :title="`Rohr ${t.id} (${t.location === 'bow' ? 'Bug' : 'Heck'}): ${t.loaded ? t.type : 'leer'}`">
          {{ ['I', 'II', 'III', 'IV', 'V'][t.id - 1] }}
        </span>
        <span class="reserve mono">{{ torpedoes }} + {{ u.reserveTorpedoes }} Reserve</span>
      </div>
    </div>
    <div v-if="u.deckGun" class="gun-row">
      <span class="label">8,8 cm</span>
      <span class="mono">{{ u.deckGun.ammo }} Schuss</span>
      <span class="mono" :class="u.deckGun.manned ? 'text-green' : 'text-muted'">{{ u.deckGun.manned ? 'besetzt' : u.deckGun.manningUntilMs ? 'wird besetzt' : 'unbesetzt' }}</span>
    </div>
  </div>
</template>

<style scoped>
.res { display: flex; flex-direction: column; gap: 10px; }
.top { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 3px; }
.bar {
  height: 7px;
  background: var(--bg-deep);
  border: 1px solid var(--line-strong);
  border-radius: 1px;
  overflow: hidden;
  box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.75);
}
.bar > div { height: 100%; background: linear-gradient(90deg var(--in-oklab), var(--brass-dim), var(--amber)); transition: width 0.3s; }
.bar.battery > div { background: linear-gradient(90deg var(--in-oklab), var(--cyan-dim), var(--cyan)); }
.bar.hull > div { background: linear-gradient(90deg var(--in-oklab), #67706a, #c7c4b4); }
.bar > div.low { background: #d9822b; }
.bar > div.crit { background: var(--red); }
.hint { font-size: 10px; color: var(--muted); margin-top: 3px; }
.flood .label { color: var(--red); }
.gun-row {
  display: flex; gap: 10px; align-items: baseline; font-size: 11px;
  padding-top: 6px; border-top: 1px solid var(--line);
}
.text-green { color: var(--green); }
.tube-row { display: flex; gap: 4px; align-items: center; margin-top: 4px; }
.tube {
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 11px;
  width: 26px;
  height: 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-deep);
  border: 1px solid var(--line);
  color: var(--muted);
  border-radius: 2px;
}
.tube.loaded { border-color: var(--brass-dim); color: var(--green); box-shadow: inset 0 0 6px rgba(116, 196, 118, 0.16); }
.reserve { font-size: 10px; color: var(--muted); margin-left: 6px; }
</style>
