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
.tdc-station { display: flex; height: 100%; min-height: 0; overflow: hidden; }
.view { position: relative; flex: 1; min-width: 0; min-height: 0; }
.panel-side { width: 380px; flex-shrink: 0; }
@media (max-width: 1120px) {
  .panel-side { width: 364px; }
}
@media (max-width: 900px) {
  .tdc-station { flex-direction: column; }
  .view { flex: 0 0 38%; }
  .panel-side { width: 100%; flex: 1 1 62%; border-left: none; border-top: 2px solid var(--line-strong); }
}
</style>
