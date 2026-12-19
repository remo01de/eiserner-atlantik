<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import { HAPTIC } from '../../utils/haptics.js'
import Compass from '../hud/Compass.vue'
import EngineTelegraph from '../hud/EngineTelegraph.vue'
import DepthGauge from '../hud/DepthGauge.vue'
import ResourcePanel from '../hud/ResourcePanel.vue'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue'])

const store = useGameStore()
const drawerEl = ref(null)
const scrollerEl = ref(null)
const sheetEl = ref(null)
const activeTab = ref('helm') // 'helm' | 'boat'

let observer = null
let removeScrollFallback = null
let isOpen = false

async function openDrawer() {
  const drawer = drawerEl.value
  const scroller = scrollerEl.value
  if (!drawer || !scroller) return
  if (drawer.open) {
    // Schließ-Animation läuft noch – sofort wieder vollständig öffnen
    isOpen = true
    scroller.scrollTo({ left: 0, behavior: 'auto' })
    return
  }
  isOpen = true
  drawer.showModal()

  if (!CSS.supports('scroll-initial-target', 'nearest')) {
    scroller.scrollTo({ left: scroller.offsetWidth, behavior: 'instant' })
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  }

  if (!props.modelValue || !drawer.open) return
  scroller.scrollTo({ left: 0, behavior: 'auto' })
}

function closeDrawer() {
  const drawer = drawerEl.value
  const scroller = scrollerEl.value
  if (!drawer || !scroller || (!isOpen && !drawer.open)) return
  scroller.scrollTo({ left: scroller.offsetWidth, behavior: 'auto' })
}

function onDrawerClosed() {
  const drawer = drawerEl.value
  if (!drawer) return
  isOpen = false
  if (drawer.open) drawer.close()
  if (props.modelValue) emit('update:modelValue', false)
}

function onDialogClick(ev) {
  if (sheetEl.value && !sheetEl.value.contains(ev.target)) {
    closeDrawer()
  }
}

function onDialogCancel(ev) {
  if (ev.cancelable) {
    ev.preventDefault()
    closeDrawer()
  }
}

watch(
  () => props.modelValue,
  (val) => {
    if (val) openDrawer()
    else closeDrawer()
  },
)

onMounted(() => {
  const drawer = drawerEl.value
  const scroller = scrollerEl.value
  const sheet = sheetEl.value
  if (!drawer || !scroller || !sheet) return

  const visibleThreshold = 1 / Math.max(320, window.innerWidth)
  observer = new IntersectionObserver(
    (entries) => {
      const entry = entries.at(-1)
      if (!entry) return
      if (entry.intersectionRatio < visibleThreshold && isOpen) {
        onDrawerClosed()
      }
    },
    { root: drawer, threshold: [visibleThreshold, 1] },
  )
  observer.observe(sheet)

  if (!CSS.supports('animation-timeline: scroll()')) {
    const onScroll = () => {
      const w = sheet.offsetWidth || 1
      const ratio = Math.max(0, Math.min(1, 1 - scroller.scrollLeft / w))
      drawer.style.setProperty('--drawer-backdrop', String(ratio))
    }
    scroller.addEventListener('scroll', onScroll, { passive: true })
    removeScrollFallback = () => scroller.removeEventListener('scroll', onScroll)
  }

  if (props.modelValue) openDrawer()
})

onBeforeUnmount(() => {
  observer?.disconnect()
  removeScrollFallback?.()
})
</script>

<template>
  <dialog
    id="helm-drawer"
    ref="drawerEl"
    class="helm-drawer"
    aria-label="Fahrstand-Steuerdock"
    @click="onDialogClick"
    @cancel="onDialogCancel"
    @close="onDrawerClosed"
  >
    <div ref="scrollerEl" class="drawer-scroller">
      <section ref="sheetEl" class="drawer-sheet">
        <header class="sheet-head">
          <div class="head-left">
            <q-icon name="tune" size="22px" class="text-brass" aria-hidden="true" />
            <div>
              <div class="sheet-title">Zentrale · Fahrstand</div>
              <div class="sheet-sub">Nach links wischen oder tippen zum Schließen</div>
            </div>
          </div>
          <button
            type="button"
            class="close-btn touch-btn"
            aria-label="Fahrstand schließen"
            autofocus
            @click="HAPTIC.tap(); closeDrawer()"
          >
            <q-icon name="close" size="22px" aria-hidden="true" />
          </button>
        </header>

        <div class="sheet-tabs" role="tablist" aria-label="Fahrstand-Bereiche">
          <button
            type="button"
            role="tab"
            class="touch-btn"
            :aria-selected="activeTab === 'helm'"
            @click="activeTab = 'helm'; HAPTIC.tap()"
          >Ruder, Maschine & Tiefe</button>
          <button
            type="button"
            role="tab"
            class="touch-btn"
            :aria-selected="activeTab === 'boat'"
            @click="activeTab = 'boat'; HAPTIC.tap()"
          >Boot, Vorräte & Rohre</button>
        </div>

        <div class="sheet-body">
          <template v-if="activeTab === 'helm'">
            <div class="helm-grid">
              <div class="panel">
                <div class="panel-title">Kreiselkompass</div>
                <div class="pad"><Compass /></div>
              </div>
              <div class="panel">
                <div class="panel-title">Tiefenmesser</div>
                <div class="pad"><DepthGauge /></div>
              </div>
              <div class="panel full-span">
                <div class="panel-title">Maschinentelegraf</div>
                <div class="pad"><EngineTelegraph /></div>
              </div>
            </div>
          </template>

          <template v-else>
            <div class="panel">
              <div class="panel-title">Boot & Vorräte · {{ store.campaign.boatName }}</div>
              <div class="pad"><ResourcePanel /></div>
            </div>
          </template>
        </div>
      </section>
    </div>
  </dialog>
</template>

<style scoped>
.helm-drawer {
  --drawer-width: min(560px, 88dvw);
  --drawer-backdrop: 0;
  inset: 0;
  width: auto;
  height: auto;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 0;
  background: transparent;
  border: 0;
  overflow: visible;
  color: var(--text);
}

.helm-drawer::backdrop {
  background: #000;
  opacity: calc(var(--drawer-backdrop) * 0.62);
}

.drawer-scroller {
  position: relative;
  display: grid;
  grid-template-columns: var(--drawer-width) 100%;
  overflow-x: scroll;
  overscroll-behavior: none;
  scrollbar-width: none;
  scroll-snap-type: x mandatory;
}
.drawer-scroller::-webkit-scrollbar { display: none; }

@media (prefers-reduced-motion: no-preference) {
  .drawer-scroller {
    scroll-behavior: smooth;
  }
}

.drawer-scroller::after {
  content: '';
  scroll-snap-align: end;
  scroll-initial-target: nearest;
}

.drawer-sheet {
  display: flex;
  flex-direction: column;
  height: 100svh;
  padding-top: var(--safe-top);
  padding-bottom: var(--safe-bottom);
  padding-left: var(--safe-left);
  background: linear-gradient(180deg var(--in-oklab), var(--bg), var(--bg-deep));
  border-right: 2px solid var(--brass-dim);
  box-shadow: 12px 0 36px rgba(0, 0, 0, 0.8);
  scroll-snap-align: start;
  overflow: hidden;
}

@supports (animation-timeline: scroll()) {
  .helm-drawer {
    timeline-scope: --helm-drawer-fade;
    animation: fade-helm-backdrop linear both;
    animation-timeline: --helm-drawer-fade;
  }
  .drawer-scroller {
    scroll-timeline: --helm-drawer-fade x;
  }
  @keyframes fade-helm-backdrop {
    0% { --drawer-backdrop: 1; }
    100% { --drawer-backdrop: 0; }
  }
}

.sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  background: linear-gradient(180deg var(--in-oklab), var(--panel-2), var(--panel));
  border-bottom: 1px solid var(--line-strong);
  flex-shrink: 0;
}
.head-left { display: flex; align-items: center; gap: 10px; }
.sheet-title {
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 18px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--brass-bright);
}
.sheet-sub { font-size: 11px; color: var(--muted); }
.close-btn {
  min-inline-size: 48px;
  min-block-size: 48px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-deep);
  color: var(--text);
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  cursor: pointer;
}

.sheet-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  padding: 8px 12px;
  background: var(--bg-deep);
  border-bottom: 1px solid var(--line);
  flex-shrink: 0;
}
.sheet-tabs button {
  min-block-size: 46px;
  font-family: var(--font-label);
  font-weight: 700;
  font-size: 13.5px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  background: var(--panel);
  color: var(--muted);
  border: 1px solid var(--line);
  border-radius: 5px;
  cursor: pointer;
}
.sheet-tabs button[aria-selected="true"] {
  color: #141008;
  background: linear-gradient(180deg var(--in-oklab), var(--brass-bright), var(--brass));
  border-color: var(--brass-bright);
}

.sheet-body {
  flex: 1;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 10px 12px 18px;
}
.helm-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.full-span { grid-column: 1 / -1; }
.pad { padding: 10px 12px; }

@media (max-width: 540px) {
  .helm-grid { grid-template-columns: 1fr; }
}
</style>
