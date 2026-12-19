<script setup>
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
.view { position: relative; flex: 1; min-width: 0; min-height: 0; }
.panel-side { width: min(440px, 46vw); flex-shrink: 0; }

@media (max-width: 860px) and (orientation: portrait) {
  .tdc-station { flex-direction: column; }
  .view { flex: 0 0 44%; }
  .panel-side { width: 100%; flex: 1 1 56%; border-left: none; border-top: 2px solid var(--line-strong); }
}
</style>
