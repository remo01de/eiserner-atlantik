<script setup>
import { computed, onBeforeUnmount, ref, useId } from 'vue'
import { HAPTIC } from '../../utils/haptics.js'

const props = defineProps({
  modelValue: { type: Number, required: true },
  min: { type: Number, default: 0 },
  max: { type: Number, default: 360 },
  step: { type: Number, default: 1 },
  wrap: { type: Boolean, default: false },
  perTurn: { type: Number, default: 360 },
  label: String,
  unit: String,
  format: { type: Function, default: (v) => String(Math.round(v)) },
})
const emit = defineEmits(['update:modelValue'])
const uid = useId()
const brassId = `dialBrassV2-${uid}`
const knobId = `knobGradV2-${uid}`
const knob = ref(null)
let drag = null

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
  HAPTIC.tap()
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

let holdTimer = null
let holdInterval = null
function stopHold() {
  clearTimeout(holdTimer)
  clearInterval(holdInterval)
  holdTimer = null
  holdInterval = null
}
function nudge(d) {
  emit('update:modelValue', clampValue(props.modelValue + d * props.step))
  HAPTIC.tap()
}
function startHold(d) {
  nudge(d)
  stopHold()
  holdTimer = setTimeout(() => {
    holdInterval = setInterval(() => nudge(d), 85)
  }, 320)
}
onBeforeUnmount(stopHold)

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
    <svg
      ref="knob"
      viewBox="-50 -50 100 100"
      @pointerdown="down"
      @pointermove="move"
      @pointerup="up"
      @pointercancel="up"
    >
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
        v-for="t in ticks"
        :key="t.a"
        :x1="Math.sin((t.a * Math.PI) / 180) * 43"
        :y1="-Math.cos((t.a * Math.PI) / 180) * 43"
        :x2="Math.sin((t.a * Math.PI) / 180) * (t.major ? 35 : 39)"
        :y2="-Math.cos((t.a * Math.PI) / 180) * (t.major ? 35 : 39)"
        :stroke="t.major ? '#cfc6b0' : '#555d57'"
      />
      <circle r="30" :fill="`url(#${knobId})`" stroke="#6e5628" stroke-width="1.3" />
      <g :transform="`rotate(${angle})`">
        <line x1="0" y1="-8" x2="0" y2="-35" stroke="var(--amber)" stroke-width="3.5" stroke-linecap="round" />
      </g>
      <circle r="5" :fill="`url(#${brassId})`" />
    </svg>
    <div class="val-display mono">{{ format(modelValue) }}<small v-if="unit"> {{ unit }}</small></div>
    <div class="step-row">
      <button
        type="button"
        class="touch-btn"
        :aria-label="`${label} verringern`"
        @pointerdown.prevent="startHold(-1)"
        @pointerup="stopHold"
        @pointerleave="stopHold"
        @pointercancel="stopHold"
      >−</button>
      <button
        type="button"
        class="touch-btn"
        :aria-label="`${label} erhöhen`"
        @pointerdown.prevent="startHold(1)"
        @pointerup="stopHold"
        @pointerleave="stopHold"
        @pointercancel="stopHold"
      >+</button>
    </div>
  </div>
</template>

<style scoped>
.dial { display: flex; flex-direction: column; align-items: center; gap: 5px; flex: 1; min-width: 0; }
.label { font-size: 11px; }
svg { width: 102px; height: 102px; cursor: grab; touch-action: none; }
.val-display { font-size: 15px; font-weight: 600; color: var(--amber); }
.val-display small { color: var(--muted); font-size: 11px; }
.step-row { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; width: 100%; max-width: 116px; }
.step-row button {
  min-block-size: 42px;
  font-size: 20px;
  font-weight: 700;
  background: linear-gradient(180deg var(--in-oklab), var(--panel-2), var(--panel));
  color: var(--text);
  border: 1px solid var(--line-strong);
  border-radius: 5px;
  cursor: pointer;
}
</style>
