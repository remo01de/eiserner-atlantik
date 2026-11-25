<script setup>
// F4: Vorhaltrechner als Overlay über dem Sehrohr (getaucht) bzw. der UZO (aufgetaucht).
import OpticView from '../optics/OpticView.vue'
import TdcPanel from '../tdc/TdcPanel.vue'
</script>

<template>
  <div class="tdc-station">
    <div class="view"><OpticView mode="auto" compact /></div>
    <TdcPanel class="panel-side" />
  </div>
</template>

<style scoped>
.tdc-station { display: flex; height: 100%; }
.view { position: relative; flex: 1; min-width: 0; }
.panel-side { width: 380px; flex-shrink: 0; }
</style>
