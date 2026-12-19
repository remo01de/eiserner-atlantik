import { describe, expect, it } from 'vitest'
import { AudioEngine } from '../src/engine/AudioEngine.js'

function makeParam(initial = 0) {
  let lastTime = -Infinity
  return {
    value: initial,
    setValueAtTime(v, t) {
      expect(Number.isFinite(v)).toBe(true)
      expect(Number.isFinite(t)).toBe(true)
      lastTime = t
    },
    linearRampToValueAtTime(v, t) {
      expect(Number.isFinite(v)).toBe(true)
      expect(t).toBeGreaterThanOrEqual(lastTime)
      lastTime = t
    },
    exponentialRampToValueAtTime(v, t) {
      // Web Audio wirft RangeError bei v <= 0
      expect(v).toBeGreaterThan(0)
      expect(t).toBeGreaterThanOrEqual(lastTime)
      lastTime = t
    },
    setTargetAtTime(v, t, tc) {
      expect(Number.isFinite(v)).toBe(true)
      expect(Number.isFinite(t)).toBe(true)
      expect(tc).toBeGreaterThan(0)
    },
  }
}

function makeMockAudioContext() {
  const connect = function (dest) {
    return dest
  }
  return {
    sampleRate: 44100,
    currentTime: 1.0,
    state: 'running',
    destination: { connect },
    resume() {},
    createBuffer(channels, length) {
      const data = Array.from({ length: channels }, () => new Float32Array(length))
      return { getChannelData: (c) => data[c] }
    },
    createGain: () => ({ gain: makeParam(1), connect }),
    createBiquadFilter: () => ({ type: 'lowpass', frequency: makeParam(440), Q: makeParam(1), gain: makeParam(0), connect }),
    createDynamicsCompressor: () => ({
      threshold: makeParam(-24),
      knee: makeParam(30),
      ratio: makeParam(12),
      attack: makeParam(0.003),
      release: makeParam(0.25),
      connect,
    }),
    createWaveShaper: () => ({ curve: null, oversample: 'none', connect }),
    createConvolver: () => ({ buffer: null, normalize: true, connect }),
    createDelay: () => ({ delayTime: makeParam(0), connect }),
    createOscillator: () => {
      let started = null
      return {
        type: 'sine',
        frequency: makeParam(440),
        connect,
        start(t = 0) { started = t },
        stop(t) { expect(t).toBeGreaterThan(started ?? 0) },
      }
    },
    createBufferSource: () => {
      let started = null
      return {
        buffer: null,
        loop: false,
        connect,
        start(t = 0) { started = t },
        stop(t) { expect(t).toBeGreaterThan(started ?? 0) },
      }
    },
  }
}

describe('AudioEngine SFX & Mastering', () => {
  it('initialisiert Limiter, SFX-Bus, Hall und spielt alle Schuss- & Treffertöne fehlerfrei', () => {
    const prevWin = globalThis.window
    globalThis.window = { AudioContext: function () { return makeMockAudioContext() } }
    try {
      const audio = new AudioEngine()
      audio.init()
      expect(audio.limiter).toBeTruthy()
      expect(audio.sfxBus).toBeTruthy()
      expect(audio.reverbSend).toBeTruthy()
      expect(audio.voiceBus).toBeTruthy()

      // Alle Gefechts-, Schuss-, Treffer- und Detonationseffekte ohne RangeError/InvalidStateError
      audio.deckGunFire()
      audio.shellImpact(1500, true)
      audio.shellImpact(1500, false)
      audio.shell(true)
      audio.shell(false)
      audio.explosion(1200, true)
      audio.explosion(1200, false)
      audio.torpedoLaunch()
      audio.depthCharge(65)
      audio.depthCharge(350)
      audio.dud(1200, true)
      audio.asdicPing(0.8, true)
      audio.alarm()
      audio.morse()
      audio.echolot(true)
      audio.contact()
    } finally {
      globalThis.window = prevWin
    }
  })
})
