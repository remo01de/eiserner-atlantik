import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AudioEngine } from '../src/engine/AudioEngine.js'
import { SHELLAC_RECORDS } from '../src/data/records.js'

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
      return { getChannelData: (c) => data[c], duration: length / 44100 }
    },
    decodeAudioData: async () => ({ duration: 75 }),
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
        disconnect() {},
        start(t = 0) { started = t },
        stop(t) { if (t !== undefined) expect(t).toBeGreaterThan(started ?? 0) },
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

  it('enthält 1938–1941 Schellackplatten als MP3-Dateien und steuert das Bordgrammophon korrekt', async () => {
    expect(SHELLAC_RECORDS.length).toBeGreaterThanOrEqual(5)
    for (const r of SHELLAC_RECORDS) {
      expect(r.year).toBeGreaterThanOrEqual(1938)
      expect(r.year).toBeLessThanOrEqual(1941)
      const filePath = resolve(process.cwd(), 'public', r.file.replace(/^\//, ''))
      expect(existsSync(filePath)).toBe(true)
      expect(statSync(filePath).size).toBeGreaterThan(50_000)
    }

    const prevWin = globalThis.window
    const prevFetch = globalThis.fetch
    globalThis.window = { AudioContext: function () { return makeMockAudioContext() } }
    globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(16) })
    try {
      const audio = new AudioEngine()
      audio.init()
      expect(audio.gramophoneBus).toBeTruthy()

      const ok = await audio.playRecord(SHELLAC_RECORDS[0].id)
      expect(ok).toBe(true)
      expect(audio.getRecordState().playing).toBe(true)

      // Horchruhe dämpft das Grammophon auf 0, ohne es zu stoppen
      audio.setHydrophoneListening(true)
      expect(audio.getRecordState().duckedForHydrophone).toBe(true)
      expect(audio._targetGramophoneGain()).toBe(0)
      audio.setHydrophoneListening(false)
      expect(audio._targetGramophoneGain()).toBeGreaterThan(0)

      // Gefechtsalarm unterbricht laufende Schallplatte automatisch
      audio.alarm()
      expect(audio.getRecordState().playing).toBe(false)
      expect(audio.getRecordState().pausedByAlarm).toBe(true)

      // Nächste Platte und Lautstärkebegrenzung
      await audio.nextRecord()
      expect(audio.getRecordState().trackId).toBe(SHELLAC_RECORDS[1].id)
      expect(audio.getRecordState().playing).toBe(true)
      audio.setRecordVolume(1.5)
      expect(audio.getRecordState().volume).toBe(1)
      audio.stopRecord()
      expect(audio.getRecordState().playing).toBe(false)
      expect(audio.getRecordState().positionSec).toBe(0)
    } finally {
      globalThis.window = prevWin
      globalThis.fetch = prevFetch
    }
  })
})
