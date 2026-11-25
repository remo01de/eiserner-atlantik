<script setup>
import { onActivated, onBeforeUnmount, onDeactivated, onMounted, ref } from 'vue'
import { useGameStore } from '../../stores/gameStore.js'
import { sceneManager } from '../../engine/ThreeSceneManager.js'

const props = defineProps({
  getView: { type: Function, required: true },
  onInfo: { type: Function, default: null },
})
const el = ref(null)
const store = useGameStore()

function attach() {
  if (el.value) sceneManager.attach(el.value, store, props.getView, props.onInfo)
}
function detach() {
  if (el.value) sceneManager.detach(el.value)
}
onMounted(attach)
onActivated(attach)
onDeactivated(detach)
onBeforeUnmount(detach)
</script>

<template>
  <div ref="el" class="viewport" />
</template>

<style scoped>
.viewport { position: absolute; inset: 0; overflow: hidden; background: #000; }
</style>
