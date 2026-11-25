<script setup>
import { ref, watch } from 'vue'
import { api } from '../../services/api.js'
import { formatBrt } from '../../utils/format.js'

const props = defineProps({ modelValue: Boolean, highlight: String })
const emit = defineEmits(['update:modelValue'])
const rows = ref([])
const loading = ref(false)
const error = ref(null)

async function load() {
  loading.value = true
  error.value = null
  try {
    rows.value = await api.leaderboard()
  } catch (err) {
    error.value = err.message
    rows.value = []
  } finally {
    loading.value = false
  }
}
watch(() => props.modelValue, (open) => open && load(), { immediate: true })
</script>

<template>
  <q-dialog :model-value="modelValue" @update:model-value="(v) => emit('update:modelValue', v)">
    <q-card class="lb">
      <q-card-section class="head">
        <div class="label">BdU · Erfolgsliste</div>
        <div class="title">Bestenliste der Kommandanten</div>
      </q-card-section>
      <q-card-section>
        <div v-if="loading" class="text-muted">Lade …</div>
        <div v-else-if="error" class="text-red">
          {{ error }}. Die Bestenliste braucht das Backend (<span class="mono">docker compose up</span>).
        </div>
        <div v-else-if="!rows.length" class="text-muted">Noch keine verbuchten Feindfahrten.</div>
        <table v-else>
          <thead><tr><th>#</th><th>Kommandant</th><th>Fahrten</th><th>Schiffe</th><th class="r">Tonnage</th></tr></thead>
          <tbody>
            <tr v-for="r in rows" :key="r.captainName" :class="{ me: r.captainName === highlight }">
              <td class="mono">{{ r.rank }}</td>
              <td>{{ r.captainName }}</td>
              <td class="mono">{{ r.patrolsCompleted }}</td>
              <td class="mono">{{ r.shipsSunk }}</td>
              <td class="mono r text-amber">{{ formatBrt(r.totalBrt) }}</td>
            </tr>
          </tbody>
        </table>
      </q-card-section>
      <q-card-actions align="right">
        <q-btn flat color="blue-grey-4" label="Schließen" @click="emit('update:modelValue', false)" />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<style scoped>
.lb { min-width: 520px; }
.title { font-family: var(--font-label); font-weight: 700; font-size: 22px; letter-spacing: 0.1em; text-transform: uppercase; }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
th { text-align: left; font-family: var(--font-label); font-weight: 500; text-transform: uppercase; letter-spacing: 0.1em; color: var(--muted); padding: 4px 6px; border-bottom: 1px solid var(--line-strong); }
td { padding: 5px 6px; border-bottom: 1px solid var(--line); }
.r { text-align: right; }
tr.me td { background: rgba(245, 158, 11, 0.08); }
</style>
