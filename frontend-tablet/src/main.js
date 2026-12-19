import { createApp, markRaw } from 'vue'
import { createPinia } from 'pinia'
import { Quasar, Notify, Dialog } from 'quasar'
import '@quasar/extras/material-icons/material-icons.css'
import 'quasar/dist/quasar.css'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/600.css'
import '@fontsource/barlow-condensed/500.css'
import '@fontsource/barlow-condensed/700.css'
import './styles/theme.css'
import App from './App.vue'
import { AudioEngine } from './engine/AudioEngine.js'
import { on } from './engine/events.js'
import { distanceNm } from './utils/geo.js'
import { useGameStore } from './stores/gameStore.js'
import { HAPTIC } from './utils/haptics.js'

const audio = new AudioEngine()
const pinia = createPinia()
pinia.use(({ store }) => {
  store.$audio = markRaw(audio)
})

const app = createApp(App).use(pinia)

// Geräusche & Haptik zu Simulationsereignissen
const store = useGameStore(pinia)
const dist = (p) => distanceNm(store.uboat.lat, store.uboat.lon, p.lat, p.lon) * 1852
on('torpedoLaunch', () => {
  audio.torpedoLaunch()
  audio.voice('torpedo_launch', { priority: 1 })
  HAPTIC.fire()
})
on('explosion', (p) => {
  const d = dist(p)
  audio.explosion(d, store.isSubmerged)
  audio.voice('torpedo_hit', { priority: 1, delayMs: Math.min(1800, (d / (store.isSubmerged ? 1500 : 340)) * 1000 + 350) })
  HAPTIC.action()
})
on('dud', (p) => {
  const d = dist(p)
  audio.dud(d, store.isSubmerged)
  audio.voice('torpedo_dud', { priority: 1, delayMs: Math.min(1800, (d / (store.isSubmerged ? 1500 : 340)) * 1000 + 350) })
})
on('shipSunk', () => {
  audio.voice('ship_sunk', { priority: 2, delayMs: 600 })
})
on('asdicPing', (p) => {
  const d = dist(p)
  if (store.isSubmerged && d < 4.5 * 1852) audio.asdicPing(Math.max(0.25, 1 - d / (4.5 * 1852)), p.contact)
})
on('depthCharge', (p) => {
  audio.depthCharge(p.distance)
  if (p.distance < 120) HAPTIC.alarm()
})
on('shellSplash', () => audio.shell(false))
on('shellHit', () => {
  audio.shell(true)
  HAPTIC.alarm()
})
on('deckGunFire', () => {
  audio.deckGunFire()
  audio.voice('gun_fire', { priority: 0 })
  HAPTIC.fire()
})
on('shellImpact', (p) => audio.shellImpact(dist(p), p.hit))

// Verhindert unbeabsichtigtes iPadOS-Safari-Pinch-Zoomen außerhalb von Canvas-Elementen
if (typeof document !== 'undefined') {
  document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false })
  document.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false })
}

app
  .use(Quasar, {
    plugins: { Notify, Dialog },
    config: { dark: true, notify: { position: 'top', timeout: 3200 } },
  })
  .provide('audio', audio)
  .mount('#app')
