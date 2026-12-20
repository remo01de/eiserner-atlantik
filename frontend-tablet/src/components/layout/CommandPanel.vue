<script setup>
import { computed, ref } from 'vue'
import { useQuasar } from 'quasar'
import { useGameStore } from '../../stores/gameStore.js'
import { BOAT_TYPES, getBoatSpec, getRealism, REALISM_PRESETS } from '../../engine/uboatSpecs.js'
import {
  CREW_DEPTS,
  DECORATIONS,
  deptEfficiency,
  RANKS,
  SUBSYSTEM_DEFS,
  WATCH_MODES,
} from '../../engine/CrewSystem.js'
import { findWolfpackTarget } from '../../engine/WolfpackSystem.js'
import { distanceNm } from '../../utils/geo.js'
import { formatBrt } from '../../utils/format.js'
import { HAPTIC } from '../../utils/haptics.js'

const props = defineProps({ modelValue: { type: Boolean, default: false } })
const emit = defineEmits(['update:modelValue'])

const $q = useQuasar()
const store = useGameStore()
const tab = ref('crew')

const open = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
})

const departments = computed(() =>
  CREW_DEPTS.map((def) => {
    const state = store.uboat.crew?.[def.id] ?? {
      ...def,
      injured: 0,
      experience: 25,
      fatigue: 0,
      morale: 80,
      watchMode: 'normal',
    }
    return {
      ...def,
      ...state,
      healthy: Math.max(0, state.maxCrew - (state.injured ?? 0)),
      efficiencyPct: Math.round(deptEfficiency(state) * 100),
    }
  }),
)

const subsystems = computed(() =>
  SUBSYSTEM_DEFS.map((def) => {
    const state = store.uboat.subsystems?.[def.id] ?? { id: def.id, name: def.name, health: 100, status: 'ok' }
    return { ...def, ...state }
  }),
)

const damagedCount = computed(() => subsystems.value.filter((s) => s.health < 99.5).length)
const currentBoat = computed(() => getBoatSpec(store.campaign.boatType))
const currentRealism = computed(() => getRealism(store.campaign.realism))

const nextRank = computed(() => {
  const idx = RANKS.findIndex((r) => r.id === store.campaign.rankId)
  return idx >= 0 && idx < RANKS.length - 1 ? RANKS[idx + 1] : null
})

const wolfpackBoats = computed(() =>
  store.entities
    .filter((e) => e.kind === 'wolfpack')
    .map((b) => ({
      ...b,
      distNm: distanceNm(store.uboat.lat, store.uboat.lon, b.lat, b.lon),
    })),
)
const wolfpackTarget = computed(() => {
  void store.campaign.worldTimeMs
  return findWolfpackTarget(store)
})
const wolfStateLabel = {
  APPROACH: 'Läuft an',
  SHADOW: 'Fühlunghalter',
  ATTACK: 'Greift an',
  DISENGAGE: 'Löst sich',
}

function triggerWolfpack() {
  HAPTIC.action()
  const res = store.callWolfpack()
  $q.notify({
    message: res.message,
    color: res.ok ? 'cyan-9' : 'orange-10',
    icon: res.ok ? 'groups' : 'warning',
  })
}

function statusMeta(status) {
  if (status === 'offline') return { text: 'Ausfall', cls: 'text-red' }
  if (status === 'degraded') return { text: 'Beschädigt', cls: 'text-amber' }
  return { text: 'Klar', cls: 'text-green' }
}
</script>

<template>
  <q-dialog v-model="open">
    <q-card class="cmd-card">
      <div class="cmd-head">
        <div>
          <div class="label">Zentrale · Bootsführung</div>
          <div class="cmd-title">{{ store.campaign.boatName }} · {{ currentBoat.label }} · {{ store.campaign.rankTitle }}</div>
        </div>
        <q-btn flat dense round icon="close" aria-label="Schließen" @click="open = false" />
      </div>

      <q-tabs v-model="tab" dense active-color="amber-4" indicator-color="amber-5" align="justify" class="cmd-tabs">
        <q-tab name="crew" icon="groups" label="Besatzung" />
        <q-tab name="damage" icon="build" :label="damagedCount ? `Schäden (${damagedCount})` : 'Schäden & Reparatur'" />
        <q-tab name="campaign" icon="military_tech" label="Kampagne & Rudel" />
      </q-tabs>

      <q-tab-panels v-model="tab" animated class="cmd-panels">
        <!-- Tab 1: Besatzungsmanagement -->
        <q-tab-panel name="crew" class="q-pa-md">
          <div class="section-hint">
            Wachmodus steuert Belastung gegen Wirkungsgrad. <strong>Ruhe</strong> regeneriert Müdigkeit und Verwundete;
            <strong>Gefecht</strong> hebt die Leistung (+15 %) bei schnellerer Ermüdung.
          </div>
          <div class="dept-grid">
            <article v-for="d in departments" :key="d.id" class="dept-box">
              <div class="dept-head">
                <div>
                  <div class="dept-name">{{ d.name }}</div>
                  <div class="dept-role">{{ d.role }}</div>
                </div>
                <div class="dept-badges mono">
                  <span :class="d.efficiencyPct >= 95 ? 'text-green' : d.efficiencyPct >= 75 ? 'text-amber' : 'text-red'">
                    {{ d.efficiencyPct }}%
                  </span>
                  <span class="manpower">{{ d.healthy }}/{{ d.maxCrew }} Mann</span>
                  <span v-if="d.injured > 0" class="text-red">· {{ d.injured }} verw.</span>
                </div>
              </div>

              <div class="bars">
                <div class="bar-row">
                  <span>Erfahrung</span>
                  <div class="track"><div class="fill cyan" :style="{ width: `${Math.round(d.experience)}%` }" /></div>
                  <span class="mono">{{ Math.round(d.experience) }}%</span>
                </div>
                <div class="bar-row">
                  <span>Müdigkeit</span>
                  <div class="track"><div class="fill" :class="d.fatigue > 70 ? 'red' : d.fatigue > 45 ? 'amber' : 'green'" :style="{ width: `${Math.round(d.fatigue)}%` }" /></div>
                  <span class="mono">{{ Math.round(d.fatigue) }}%</span>
                </div>
                <div class="bar-row">
                  <span>Moral</span>
                  <div class="track"><div class="fill" :class="d.morale < 40 ? 'red' : d.morale < 65 ? 'amber' : 'green'" :style="{ width: `${Math.round(d.morale)}%` }" /></div>
                  <span class="mono">{{ Math.round(d.morale) }}%</span>
                </div>
              </div>

              <div class="watch-row" role="group" :aria-label="`Wachmodus ${d.name}`">
                <button
                  v-for="m in WATCH_MODES"
                  :key="m.id"
                  type="button"
                  class="watch-btn touch-btn"
                  :class="{ on: d.watchMode === m.id, battle: m.id === 'battle' && d.watchMode === m.id }"
                  @click="store.setWatchMode(d.id, m.id); HAPTIC.tap()"
                >
                  {{ m.label }}
                </button>
              </div>
            </article>
          </div>
        </q-tab-panel>

        <!-- Tab 2: Schadensmanagement & Reparaturen -->
        <q-tab-panel name="damage" class="q-pa-md">
          <div class="hull-bar">
            <div>
              <div class="dept-name">Druckkörper & Leckwehr</div>
              <div class="mono small">
                Rumpf <strong :class="store.uboat.hullIntegrity < 50 ? 'text-red' : 'text-amber'">{{ Math.round(store.uboat.hullIntegrity) }} %</strong>
                · Wassereinbruch <strong :class="store.uboat.floodingRate > 0.5 ? 'text-red' : 'text-green'">{{ store.uboat.floodingRate.toFixed(1) }} t/h</strong>
              </div>
            </div>
            <button
              type="button"
              class="rep-btn touch-btn"
              :class="{ active: store.uboat.repairTarget === 'hull' }"
              :disabled="store.uboat.hullIntegrity >= 85 && store.uboat.floodingRate <= 0.1"
              @click="store.setRepairTarget('hull'); HAPTIC.detent()"
            >
              {{ store.uboat.repairTarget === 'hull' ? 'Leckwehr aktiv' : 'Leckwehr priorisieren' }}
            </button>
          </div>

          <div class="sub-list">
            <div v-for="s in subsystems" :key="s.id" class="sub-row" :class="{ repairing: store.uboat.repairTarget === s.id }">
              <div class="sub-info">
                <div class="sub-top">
                  <span class="dept-name">{{ s.name }}</span>
                  <span class="mono small" :class="statusMeta(s.status).cls">{{ statusMeta(s.status).text }} · {{ Math.round(s.health) }}%</span>
                </div>
                <div class="dept-role">{{ s.desc }}</div>
                <div class="track"><div class="fill" :class="s.status === 'offline' ? 'red' : s.status === 'degraded' ? 'amber' : 'green'" :style="{ width: `${Math.round(s.health)}%` }" /></div>
              </div>
              <button
                type="button"
                class="rep-btn touch-btn"
                :class="{ active: store.uboat.repairTarget === s.id }"
                :disabled="s.health >= 99.5"
                @click="store.setRepairTarget(s.id); HAPTIC.detent()"
              >
                {{ store.uboat.repairTarget === s.id ? 'In Arbeit …' : s.health >= 99.5 ? 'Klar' : 'Reparieren' }}
              </button>
            </div>
          </div>
          <div class="section-hint q-mt-sm">
            Reparaturen laufen aufgetaucht deutlich schneller. Vollständige Werft-Instandsetzung erfolgt beim Einlaufen in einen Stützpunkt.
          </div>
        </q-tab-panel>

        <!-- Tab 3: Dynamische Kampagne, Realismusgrad & Wolfspack -->
        <q-tab-panel name="campaign" class="q-pa-md">
          <div class="camp-grid">
            <section class="camp-box">
              <div class="label">Dienstgrad & Karriere</div>
              <div class="rank-title">{{ store.campaign.rankTitle }} {{ store.campaign.captainName }}</div>
              <div class="mono small text-amber">
                Gesamt versenkt: {{ formatBrt(store.campaign.totalSunkBRT) }} · {{ store.campaign.patrolNumber }}. Feindfahrt
              </div>
              <div v-if="nextRank" class="small text-muted q-mt-xs">
                Nächste Beförderung ({{ nextRank.title }}): ab {{ nextRank.minBrt.toLocaleString('de-DE') }} BRT
              </div>
              <div class="dec-list q-mt-sm">
                <div v-for="dec in DECORATIONS" :key="dec.id" class="dec-item" :class="{ earned: store.campaign.decorations?.includes(dec.id) }">
                  <q-icon :name="store.campaign.decorations?.includes(dec.id) ? 'military_tech' : 'radio_button_unchecked'" size="15px" />
                  <span>{{ dec.name }}</span>
                  <span class="dec-req">{{ dec.req }}</span>
                </div>
              </div>
            </section>

            <section class="camp-box">
              <div class="label">Wolfspacktaktik (Rudeltaktik)</div>
              <p class="small text-muted q-my-xs">
                Setzen Sie eine Fühlungshalter-Meldung ab, um verbündete U-Boote an den nächsten Geleitzug heranzuführen. Rudelboote halten Fühlung, lenken Bewacher ab und fahren eigene Angriffe.
              </p>
              <q-btn
                unelevated dense color="cyan-8" text-color="black" icon="groups"
                :label="wolfpackTarget ? `Rudel auf ${wolfpackTarget.name} rufen` : 'Kein Geleitzug in Reichweite'"
                :disable="!wolfpackTarget || wolfpackBoats.filter((b) => b.state !== 'DISENGAGE').length >= 3"
                class="full-width q-mb-sm"
                @click="triggerWolfpack"
              />
              <div v-if="!wolfpackBoats.length" class="small text-muted">Keine verbündeten Rudelboote im Gebiet.</div>
              <div v-else class="wolf-list">
                <div v-for="b in wolfpackBoats" :key="b.id" class="wolf-row mono">
                  <span class="text-cyan">{{ b.name }}</span>
                  <span>{{ b.targetConvoyName }}</span>
                  <span>{{ wolfStateLabel[b.state] ?? b.state }}</span>
                  <span>{{ b.distNm.toFixed(0) }} sm · {{ b.torpedoes }} Aale</span>
                </div>
              </div>
            </section>
          </div>

          <section class="camp-box q-mt-sm">
            <div class="label">Gefechtsauswertung ({{ store.campaign.patrolNumber }}. Feindfahrt)</div>
            <div class="stats-grid mono q-mt-xs">
              <div><span class="text-muted">Torpedos</span><span>{{ store.campaign.patrolStats?.torpedoesFired ?? 0 }} los · {{ store.campaign.patrolStats?.torpedoHits ?? 0 }} Tr. · {{ store.campaign.patrolStats?.torpedoDuds ?? 0 }} Vers.</span></div>
              <div><span class="text-muted">Deckgeschütz</span><span>{{ store.campaign.patrolStats?.shellsFired ?? 0 }} Sch. · {{ store.campaign.patrolStats?.shellHits ?? 0 }} Tr.</span></div>
              <div><span class="text-muted">Wasserbomben</span><span>{{ store.campaign.patrolStats?.depthChargesSurvived ?? 0 }} überstanden</span></div>
              <div><span class="text-muted">Schäden</span><span>−{{ Math.round(store.campaign.patrolStats?.hullDamageTaken ?? 0) }} % Rumpf · {{ store.campaign.patrolStats?.subsystemHits ?? 0 }} Anlagen</span></div>
            </div>
          </section>

          <section class="camp-box q-mt-sm">
            <div class="label">Realismusgrad</div>
            <div class="realism-row">
              <button
                v-for="r in Object.values(REALISM_PRESETS)"
                :key="r.id"
                type="button"
                class="watch-btn touch-btn"
                :class="{ on: store.campaign.realism === r.id }"
                @click="store.setRealism(r.id); HAPTIC.detent()"
              >
                {{ r.label }}
              </button>
            </div>
            <div class="small text-muted q-mt-xs">{{ currentRealism.desc }}</div>
          </section>

          <section class="camp-box q-mt-sm">
            <div class="label">Aktiver Bootstyp · {{ currentBoat.label }}</div>
            <div class="small text-muted">{{ currentBoat.era }} — {{ currentBoat.summary }}</div>
            <div class="mono small q-mt-xs text-brass">
              Rohre: {{ currentBoat.bowTubes }} Bug / {{ currentBoat.sternTubes }} Heck · Torpedos: {{ currentBoat.bowTubes + currentBoat.sternTubes + currentBoat.reserveTorpedoes }} · Zerstörtiefe: {{ currentBoat.crushDepth }} m
            </div>
            <div class="small text-muted q-mt-xs">
              Verfügbare Bootstypen für neue Feindfahrten: {{ Object.values(BOAT_TYPES).map((b) => b.label).join(' · ') }}.
            </div>
          </section>
        </q-tab-panel>
      </q-tab-panels>
    </q-card>
  </q-dialog>
</template>

<style scoped>
.cmd-card {
  width: min(760px, 95vw);
  max-height: 88vh;
  display: flex;
  flex-direction: column;
  background: var(--panel);
  border: 1px solid var(--brass-dim);
}
.cmd-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 14px 8px;
  border-bottom: 1px solid var(--line);
  background: rgba(200, 157, 84, 0.08);
}
.cmd-title {
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 18px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--brass-bright);
}
.cmd-tabs {
  background: var(--bg-deep);
  border-bottom: 1px solid var(--line);
}
.cmd-panels {
  background: transparent;
  overflow-y: auto;
  flex: 1;
}
.section-hint {
  font-size: 11.5px;
  color: var(--muted);
  margin-bottom: 10px;
  line-height: 1.45;
}
.dept-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(290px, 1fr));
  gap: 10px;
}
.dept-box,
.camp-box {
  padding: 10px 12px;
  background: var(--bg-deep);
  border: 1px solid var(--line);
  border-radius: 3px;
}
.dept-head {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}
.dept-name {
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 13.5px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text);
}
.dept-role {
  font-size: 11px;
  color: var(--muted);
}
.dept-badges {
  font-size: 11.5px;
  display: flex;
  gap: 5px;
  align-items: baseline;
  white-space: nowrap;
}
.manpower { color: var(--muted); }
.bars { display: flex; flex-direction: column; gap: 5px; margin-bottom: 8px; }
.bar-row {
  display: grid;
  grid-template-columns: 68px 1fr 34px;
  align-items: center;
  gap: 7px;
  font-size: 11px;
  color: var(--muted);
}
.track {
  height: 6px;
  background: rgba(255, 255, 255, 0.07);
  border-radius: 2px;
  overflow: hidden;
}
.fill { height: 100%; transition: width 0.2s ease; }
.fill.cyan { background: var(--cyan); }
.fill.green { background: var(--green); }
.fill.amber { background: var(--amber); }
.fill.red { background: #dc2626; }
.watch-row,
.realism-row {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  margin-top: 4px;
}
.watch-btn {
  min-block-size: 42px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 12px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  background: var(--panel-2);
  color: var(--muted);
  border: 1px solid var(--line);
  border-radius: 5px;
  cursor: pointer;
}
.watch-btn.on { background: #3d2c0b; border-color: var(--brass); color: var(--brass-bright); }
.watch-btn.battle { background: #5a1614; border-color: #e05246; color: #ffd5ce; }

.hull-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  margin-bottom: 10px;
  background: rgba(160, 30, 22, 0.14);
  border: 1px solid var(--line-strong);
  border-radius: 3px;
}
.sub-list { display: flex; flex-direction: column; gap: 7px; }
.sub-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 10px;
  background: var(--bg-deep);
  border: 1px solid var(--line);
  border-radius: 3px;
}
.sub-row.repairing { border-color: var(--amber); }
.sub-info { flex: 1; display: flex; flex-direction: column; gap: 3px; }
.sub-top { display: flex; justify-content: space-between; align-items: baseline; }
.rep-btn {
  min-block-size: 42px;
  min-inline-size: 124px;
  padding: 4px 12px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 12px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  background: var(--panel-2);
  color: var(--text);
  border: 1px solid var(--line-strong);
  border-radius: 5px;
  cursor: pointer;
}
.rep-btn.active { background: #4a350d; border-color: var(--amber); color: var(--amber); }
.rep-btn:disabled { opacity: 0.45; cursor: default; }

.camp-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(290px, 1fr));
  gap: 10px;
}
.rank-title {
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 17px;
  color: var(--brass-bright);
  margin: 2px 0 4px;
}
.small { font-size: 11.5px; }
.dec-list { display: flex; flex-direction: column; gap: 4px; }
.dec-item {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--muted);
}
.dec-item.earned { color: var(--brass-bright); }
.dec-req { margin-left: auto; font-size: 10.5px; color: var(--muted); }
.wolf-list { display: flex; flex-direction: column; gap: 4px; }
.wolf-row {
  display: flex;
  justify-content: space-between;
  gap: 6px;
  font-size: 11px;
  padding: 4px 6px;
  background: rgba(34, 211, 238, 0.08);
  border: 1px solid rgba(34, 211, 238, 0.25);
  border-radius: 2px;
}
.stats-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
  gap: 5px 14px;
  font-size: 12px;
}
.stats-grid > div {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
</style>
