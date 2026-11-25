<script setup>
defineProps({
  fkey: String,
  title: String,
  milestone: String,
  features: { type: Array, default: () => [] },
})
</script>

<template>
  <div class="placeholder">
    <div class="card panel">
      <div class="label">{{ fkey }} · {{ milestone }}</div>
      <h2>{{ title }}</h2>
      <p class="text-muted">Diese Station wird in {{ milestone }} gebaut. Geplant:</p>
      <ul>
        <li v-for="f in features" :key="f">{{ f }}</li>
      </ul>
      <slot />
    </div>
  </div>
</template>

<style scoped>
.placeholder {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  background:
    repeating-linear-gradient(0deg, transparent 0 39px, rgba(56, 189, 248, 0.04) 39px 40px),
    repeating-linear-gradient(90deg, transparent 0 39px, rgba(56, 189, 248, 0.04) 39px 40px),
    var(--bg-deep);
}
.card { width: min(560px, 90%); padding: 24px 28px; }
h2 {
  font-family: var(--font-label);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.16em;
  font-size: 26px;
  margin: 6px 0 10px;
  line-height: 1.1;
}
p { font-size: 13px; }
ul { margin: 0; padding-left: 18px; font-size: 13px; line-height: 1.8; }
</style>
