<script setup>
import { computed, nextTick, onBeforeUnmount, ref, useId } from 'vue'

const props = defineProps({
  modelValue: { type: Number, required: true },
  min: { type: Number, default: 0 },
  max: { type: Number, default: 360 },
  step: { type: Number, default: 1 },
  wrap: { type: Boolean, default: false },
  /** Wert pro voller Umdrehung */
  perTurn: { type: Number, default: 360 },
  label: String,
  unit: String,
  format: { type: Function, default: (v) => String(Math.round(v)) },
})
const emit = defineEmits(['update:modelValue'])
const uid = useId()
const brassId = `dialBrass-${uid}`
const knobId = `knobGrad-${uid}`
const knob = ref(null)
const editing = ref(false)
const editInput = ref(null)
const editText = ref('')
let drag = null
let holdTimer = null
let holdInterval = null
let holdTicks = 0

// Zeigerstellung: Skala über 300° (Umlauf bei wrap)
const angle = computed(() => {
  const v = props.modelValue
  if (props.wrap) return ((v - props.min) / (props.max - props.min)) * 360
  return -150 + ((v - props.min) / (props.max - props.min)) * 300
})

function clampValue(v) {
  const s = props.step
  let x = Math.round(v / s) * s
  if (props.wrap) {
    const r = props.max - props.min
    x = ((((x - props.min) % r) + r) % r) + props.min
  } else {
    x = Math.min(props.max, Math.max(props.min, x))
  }
  return Math.round(x * 1000) / 1000
}

function pointerAngle(ev) {
  const r = knob.value.getBoundingClientRect()
  return (Math.atan2(ev.clientX - (r.left + r.width / 2), -(ev.clientY - (r.top + r.height / 2))) * 180) / Math.PI
}

function down(ev) {
  knob.value.setPointerCapture(ev.pointerId)
  drag = { a: pointerAngle(ev), v: props.modelValue }
  ev.stopPropagation()
}
function move(ev) {
  if (!drag) return
  const a = pointerAngle(ev)
  let d = a - drag.a
  if (d > 180) d -= 360
  if (d < -180) d += 360
  drag.a = a
  drag.v += (d / 360) * props.perTurn
  emit('update:modelValue', clampValue(drag.v))
}
function up() {
  drag = null
}
function wheel(ev) {
  emit('update:modelValue', clampValue(props.modelValue - Math.sign(ev.deltaY) * props.step))
}
function nudge(d) {
  emit('update:modelValue', clampValue(props.modelValue + d * props.step))
}
function stopHold() {
  clearTimeout(holdTimer)
  clearInterval(holdInterval)
  holdTimer = null
  holdInterval = null
  holdTicks = 0
}
function startHold(dir) {
  nudge(dir)
  stopHold()
  holdTimer = setTimeout(() => {
    holdInterval = setInterval(() => {
      holdTicks++
      const mult = holdTicks >= 10 ? 5 : 1
      nudge(dir * mult)
    }, 80)
  }, 280)
}
onBeforeUnmount(stopHold)

async function beginEdit() {
  editText.value = String(props.modelValue)
  editing.value = true
  await nextTick()
  editInput.value?.focus()
  editInput.value?.select()
}
function commitEdit() {
  if (!editing.value) return
  editing.value = false
  const raw = String(editText.value ?? '').trim()
  if (!raw) return
  const parsed = Number(raw.replace(',', '.'))
  if (Number.isFinite(parsed)) emit('update:modelValue', clampValue(parsed))
}
function cancelEdit() {
  editing.value = false
}

const ticks = computed(() => {
  const n = props.wrap ? 36 : 31
  return Array.from({ length: n }, (_, i) => {
    const a = props.wrap ? i * 10 : -150 + i * 10
    return { a, major: i % (props.wrap ? 3 : 5) === 0 }
  })
})
</script>

<template>
  <div class="dial">
    <div class="label">{{ label }}</div>
    <svg ref="knob" viewBox="-50 -50 100 100" @pointerdown="down" @pointermove="move" @pointerup="up" @wheel.prevent="wheel">
      <defs>
        <linearGradient :id="brassId" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#d8b26a" />
          <stop offset="55%" stop-color="#7c5d29" />
          <stop offset="100%" stop-color="#3e2d12" />
        </linearGradient>
        <radialGradient :id="knobId" cx="0.38" cy="0.32">
          <stop offset="0%" stop-color="#343a38" />
          <stop offset="100%" stop-color="#141817" />
        </radialGradient>
      </defs>
      <circle r="46" fill="#0b0e0e" :stroke="`url(#${brassId})`" stroke-width="2.5" />
      <line
        v-for="t in ticks" :key="t.a"
        :x1="Math.sin((t.a * Math.PI) / 180) * 43" :y1="-Math.cos((t.a * Math.PI) / 180) * 43"
        :x2="Math.sin((t.a * Math.PI) / 180) * (t.major ? 36 : 39)" :y2="-Math.cos((t.a * Math.PI) / 180) * (t.major ? 36 : 39)"
        :stroke="t.major ? '#cfc6b0' : '#555d57'"
      />
      <circle r="30" :fill="`url(#${knobId})`" stroke="#6e5628" stroke-width="1.2" />
      <g :transform="`rotate(${angle})`">
        <line x1="0" y1="-8" x2="0" y2="-34" stroke="var(--amber)" stroke-width="3" stroke-linecap="round" />
      </g>
      <circle r="4.5" :fill="`url(#${brassId})`" />
    </svg>
    <div class="value">
      <button
        type="button"
        :aria-label="`${label} verringern`"
        @pointerdown.prevent="startHold(-1)"
        @pointerup="stopHold"
        @pointerleave="stopHold"
        @pointercancel="stopHold"
        @keydown.enter.stop.prevent="nudge(-1)"
      >−</button>
      <input
        v-if="editing"
        ref="editInput"
        v-model="editText"
        type="text"
        inputmode="decimal"
        class="edit-input mono"
        :aria-label="`${label} direkt eingeben`"
        @keydown.stop
        @keydown.enter.prevent="commitEdit"
        @keydown.escape.prevent="cancelEdit"
        @blur="commitEdit"
      />
      <button
        v-else
        type="button"
        class="val-btn mono"
        :aria-label="`${label} direkt eingeben`"
        :title="`${label} direkt eingeben`"
        @click="beginEdit"
      >{{ format(modelValue) }}<small v-if="unit"> {{ unit }}</small></button>
      <button
        type="button"
        :aria-label="`${label} erhöhen`"
        @pointerdown.prevent="startHold(1)"
        @pointerup="stopHold"
        @pointerleave="stopHold"
        @pointercancel="stopHold"
        @keydown.enter.stop.prevent="nudge(1)"
      >+</button>
    </div>
  </div>
</template>

<style scoped>
.dial { display: flex; flex-direction: column; align-items: center; gap: 4px; }
.label { font-size: 10px; }
svg { width: 84px; height: 84px; cursor: grab; touch-action: none; }
.value { display: flex; align-items: center; gap: 4px; font-size: 13px; color: var(--amber); }
.value small { color: var(--muted); font-size: 10px; }
.val-btn {
  width: auto !important;
  padding: 0 4px !important;
  color: var(--amber) !important;
  border-color: transparent !important;
  background: transparent !important;
  font-size: 12.5px !important;
}
.val-btn:hover { border-color: var(--brass-dim) !important; background: var(--bg-deep) !important; }
.edit-input {
  width: 56px;
  height: 20px;
  padding: 0 3px;
  font-size: 12px;
  text-align: center;
  color: var(--amber);
  background: var(--bg-deep);
  border: 1px solid var(--brass-bright);
  border-radius: 2px;
}
.value button {
  width: 18px; height: 18px; line-height: 14px; padding: 0; font-size: 13px;
  background: var(--panel-2); color: var(--muted); border: 1px solid var(--line); border-radius: 2px; cursor: pointer;
}
.value button:hover { color: var(--text); }
</style>
