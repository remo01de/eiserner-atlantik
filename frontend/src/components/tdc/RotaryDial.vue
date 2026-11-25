<script setup>
import { computed, ref } from 'vue'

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
const knob = ref(null)
let drag = null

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
      <circle r="46" fill="#0a1118" stroke="var(--line-strong)" />
      <line
        v-for="t in ticks" :key="t.a"
        :x1="Math.sin((t.a * Math.PI) / 180) * 44" :y1="-Math.cos((t.a * Math.PI) / 180) * 44"
        :x2="Math.sin((t.a * Math.PI) / 180) * (t.major ? 37 : 40)" :y2="-Math.cos((t.a * Math.PI) / 180) * (t.major ? 37 : 40)"
        :stroke="t.major ? '#8fa3b6' : '#3c5062'"
      />
      <circle r="30" fill="url(#knobGrad)" stroke="#2c3b49" />
      <defs>
        <radialGradient id="knobGrad" cx="0.4" cy="0.35">
          <stop offset="0" stop-color="#2a3846" />
          <stop offset="1" stop-color="#121a22" />
        </radialGradient>
      </defs>
      <g :transform="`rotate(${angle})`">
        <line x1="0" y1="-8" x2="0" y2="-34" stroke="var(--amber)" stroke-width="3" stroke-linecap="round" />
      </g>
      <circle r="4" fill="#0a1118" />
    </svg>
    <div class="value">
      <button @click="nudge(-1)">−</button>
      <span class="mono">{{ format(modelValue) }}<small v-if="unit"> {{ unit }}</small></span>
      <button @click="nudge(1)">+</button>
    </div>
  </div>
</template>

<style scoped>
.dial { display: flex; flex-direction: column; align-items: center; gap: 4px; }
.label { font-size: 10px; }
svg { width: 84px; height: 84px; cursor: grab; touch-action: none; }
.value { display: flex; align-items: center; gap: 4px; font-size: 13px; color: var(--amber); }
.value small { color: var(--muted); font-size: 10px; }
.value button {
  width: 18px; height: 18px; line-height: 14px; padding: 0; font-size: 13px;
  background: var(--panel-2); color: var(--muted); border: 1px solid var(--line); border-radius: 2px; cursor: pointer;
}
.value button:hover { color: var(--text); }
</style>
