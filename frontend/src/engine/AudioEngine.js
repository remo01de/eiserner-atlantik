// Prozedurale Soundkulisse & Besatzungs-Sprachausgabe über die Web Audio API.
// Mastering-Kette mit Soft-Saturation, Dynamik-Limiter, Tiefbass-Warmth und Ozean-/Rumpf-Hall.
import { SHELLAC_RECORDS } from '../data/records.js'

function noiseBuffer(ctx, seconds = 3, brown = true) {
  const len = Math.floor(ctx.sampleRate * seconds)
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const data = buf.getChannelData(0)
  let last = 0
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1
    if (brown) {
      last = (last + 0.02 * white) / 1.02
      data[i] = last * 3.5
    } else {
      data[i] = white
    }
  }
  return buf
}

/** Erzeugt eine weiche analoge Sättigungskurve (WaveShaper) für druckvolle Schüsse & Detonationen. */
function makeDriveCurve(drive = 2.0) {
  const n = 2048
  const curve = new Float32Array(n)
  const norm = Math.tanh(drive)
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1
    curve[i] = Math.tanh(x * drive) / norm
  }
  return curve
}

/** Prozedurale Impulsantwort für weiten See-Donner und metallischen Rumpf-Nachhall. */
function reverbImpulse(ctx, seconds = 2.6, decay = 2.8) {
  const len = Math.floor(ctx.sampleRate * seconds)
  const buf = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch)
    let lp = 0
    for (let i = 0; i < len; i++) {
      const t = i / len
      const env = Math.pow(1 - t, decay)
      // Tieffrequenter werdender Hall (wie Donner über Wasser)
      const alpha = 0.22 * (1 - t * 0.7) + 0.03
      lp += alpha * ((Math.random() * 2 - 1) - lp)
      data[i] = lp * env * 2.2
    }
  }
  return buf
}

/** Dezentes Schellack-Rauschen & feines Nadelknistern (78 U/min). */
function crackleBuffer(ctx, seconds = 5) {
  const len = Math.floor(ctx.sampleRate * seconds)
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const data = buf.getChannelData(0)
  let lp = 0
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1
    lp = lp * 0.86 + white * 0.14
    let sample = lp * 0.045
    const r = Math.random()
    if (r < 0.00055) sample += (Math.random() * 2 - 1) * 0.42
    else if (r < 0.0022) sample += (Math.random() * 2 - 1) * 0.14
    data[i] = sample
  }
  return buf
}

const VOICE_COOLDOWNS = {
  alarm_dive: 3000,
  periscope_depth: 3000,
  surface: 3000,
  submerged: 8000,
  surfaced: 8000,
  periscope_up: 3000,
  new_patrol: 5000,
  contact_visual: 15000,
  contact_hydrophone: 15000,
  radio_incoming: 12000,
  spotted: 25000,
  asdic_ping: 35000,
  tube_flood: 4000,
  tube_ready: 6000,
  torpedo_launch: 2000,
  torpedo_hit: 4000,
  torpedo_dud: 5000,
  ship_sunk: 5000,
  gun_manning: 5000,
  gun_ready: 5000,
  gun_fire: 4500,
  depth_charges: 22000,
  flooding: 25000,
  leak_sealed: 10000,
  shallow_water: 25000,
  hull_crack: 25000,
  battery_low: 45000,
}

export class AudioEngine {
  constructor() {
    this.ctx = null
    this.enabled = true
    this.voiceEnabled = true
    this.voiceBuffers = new Map()
    this.voiceLoading = new Map()
    this.voiceQueue = []
    this.voiceCurrent = null
    this.voiceCooldowns = new Map()
    this.voiceTimers = new Set()

    // Bordgrammophon (78-U/min-Schellackplatten 1938–1941 im Funkraum)
    this.recordBuffers = new Map()
    this.recordLoading = new Map()
    this.recordVolume = 0.65
    this.recordState = {
      trackId: SHELLAC_RECORDS[0].id,
      playing: false,
      loading: false,
      pausedByAlarm: false,
      duckedForHydrophone: false,
      offsetSec: 0,
      durationSec: 75,
      startedAtCtx: 0,
      error: null,
    }
    this.recordSource = null
    this.recordCrackle = null
    this.recordListeners = new Set()
    this._recordToken = 0
  }

  /** Muss nach einer Nutzerinteraktion aufgerufen werden (Autoplay-Regeln). */
  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume()
      return
    }
    const Ctx = window.AudioContext || window.webkitAudioContext
    if (!Ctx) return
    const ctx = (this.ctx = new Ctx())

    // Master-Limiter verhindert digitales Übersteuern bei lauten Einschlägen & Salven
    this.limiter = ctx.createDynamicsCompressor()
    this.limiter.threshold.value = -5
    this.limiter.knee.value = 10
    this.limiter.ratio.value = 8
    this.limiter.attack.value = 0.002
    this.limiter.release.value = 0.16

    this.master = ctx.createGain()
    this.master.gain.value = this.enabled ? 0.95 : 0
    this.limiter.connect(this.master).connect(ctx.destination)

    // Druckvoller Effekt-Bus für Waffen, Einschläge und Detonationen (Tiefbass-Anhebung + analoge Sättigung)
    this.sfxBus = ctx.createGain()
    this.sfxBus.gain.value = 1.15
    const lowShelf = ctx.createBiquadFilter()
    lowShelf.type = 'lowshelf'
    lowShelf.frequency.value = 115
    lowShelf.gain.value = 5.5
    const shaper = ctx.createWaveShaper()
    shaper.curve = makeDriveCurve(2.2)
    shaper.oversample = '2x'
    this.sfxBus.connect(lowShelf).connect(shaper).connect(this.limiter)

    // Ozean- & Rumpf-Hall (Convolver) für realistischen Nachhall von Schüssen & Explosionen
    this.reverbSend = ctx.createGain()
    this.reverbSend.gain.value = 0.45
    const convolver = ctx.createConvolver()
    convolver.buffer = reverbImpulse(ctx, 2.8, 2.7)
    const revLowpass = ctx.createBiquadFilter()
    revLowpass.type = 'lowpass'
    revLowpass.frequency.value = 1100
    this.reverbSend.connect(convolver).connect(revLowpass).connect(this.limiter)

    // Separater Ambience-Bus zum sanften Absenken während Besatzungs-Durchsagen
    this.ambienceBus = ctx.createGain()
    this.ambienceBus.gain.value = 1
    this.ambienceBus.connect(this.limiter)

    // Separater Sprachbus für Besatzungs- & Kommandostimmen
    this.voiceBus = ctx.createGain()
    this.voiceBus.gain.value = this.voiceEnabled ? 1.1 : 0
    this.voiceBus.connect(this.limiter)

    // Bordgrammophon-Bus (Schellack-Trichter / Bakelit-Lautsprecher: warmes Bandpass-EQ)
    this.gramophoneBus = ctx.createGain()
    this.gramophoneBus.gain.value = this._targetGramophoneGain()
    const gHp = ctx.createBiquadFilter()
    gHp.type = 'highpass'
    gHp.frequency.value = 210
    const gLp = ctx.createBiquadFilter()
    gLp.type = 'lowpass'
    gLp.frequency.value = 3600
    const gPresence = ctx.createBiquadFilter()
    gPresence.type = 'peaking'
    gPresence.frequency.value = 1150
    gPresence.Q.value = 1.1
    gPresence.gain.value = 3.0
    this.gramophoneBus.connect(gHp).connect(gLp).connect(gPresence).connect(this.limiter)
    this._crackleBuf = crackleBuffer(ctx, 5)

    // Häufigste Start-/Notfall-Durchsagen direkt im Hintergrund vorladen
    for (const id of ['new_patrol', 'alarm_dive', 'periscope_depth', 'surface', 'contact_visual', 'radio_incoming']) {
      this._loadVoice(id)
    }

    // Meer / Rumpfgeräusch
    const sea = ctx.createBufferSource()
    sea.buffer = noiseBuffer(ctx, 4, true)
    sea.loop = true
    this.seaFilter = ctx.createBiquadFilter()
    this.seaFilter.type = 'lowpass'
    this.seaFilter.frequency.value = 600
    this.seaGain = ctx.createGain()
    this.seaGain.gain.value = 0.14
    sea.connect(this.seaFilter).connect(this.seaGain).connect(this.ambienceBus)
    sea.start()

    // Diesel: zwei Sägezähne + pulsierendes Rauschen
    this.dieselGain = ctx.createGain()
    this.dieselGain.gain.value = 0
    const dieselFilter = ctx.createBiquadFilter()
    dieselFilter.type = 'lowpass'
    dieselFilter.frequency.value = 260
    dieselFilter.connect(this.dieselGain).connect(this.ambienceBus)
    this.dieselOsc = [38, 76.5].map((f) => {
      const o = ctx.createOscillator()
      o.type = 'sawtooth'
      o.frequency.value = f
      o.connect(dieselFilter)
      o.start()
      return o
    })
    const chug = ctx.createBufferSource()
    chug.buffer = noiseBuffer(ctx, 2, false)
    chug.loop = true
    const chugBand = ctx.createBiquadFilter()
    chugBand.type = 'bandpass'
    chugBand.frequency.value = 140
    chugBand.Q.value = 1.2
    this.chugAm = ctx.createGain()
    this.chugAm.gain.value = 0.3
    this.chugLfo = ctx.createOscillator()
    this.chugLfo.frequency.value = 7
    const lfoDepth = ctx.createGain()
    lfoDepth.gain.value = 0.3
    this.chugLfo.connect(lfoDepth).connect(this.chugAm.gain)
    chug.connect(chugBand).connect(this.chugAm).connect(dieselFilter)
    chug.start()
    this.chugLfo.start()

    // E-Maschine: leises Singen
    this.motorGain = ctx.createGain()
    this.motorGain.gain.value = 0
    this.motorOsc = ctx.createOscillator()
    this.motorOsc.type = 'sine'
    this.motorOsc.frequency.value = 180
    const motorHarm = ctx.createOscillator()
    motorHarm.type = 'triangle'
    motorHarm.frequency.value = 360
    const harmGain = ctx.createGain()
    harmGain.gain.value = 0.25
    this.motorHarm = motorHarm
    this.motorOsc.connect(this.motorGain)
    motorHarm.connect(harmGain).connect(this.motorGain)
    this.motorGain.connect(this.ambienceBus)
    this.motorOsc.start()
    motorHarm.start()
  }

  setEnabled(on) {
    this.enabled = on
    if (this.master) this.master.gain.setTargetAtTime(on ? 0.95 : 0, this.ctx.currentTime, 0.1)
    if (!on) this.stopVoices()
  }

  setVoiceEnabled(on) {
    this.voiceEnabled = on
    if (this.voiceBus) this.voiceBus.gain.setTargetAtTime(on ? 1.1 : 0, this.ctx.currentTime, 0.08)
    if (!on) this.stopVoices()
  }

  stopVoices() {
    this.voiceQueue.length = 0
    for (const t of this.voiceTimers) clearTimeout(t)
    this.voiceTimers.clear()
    if (this.voiceCurrent) {
      try {
        this.voiceCurrent.src.stop()
      } catch {
        // bereits gestoppt
      }
      this.voiceCurrent = null
    }
    if (this.ambienceBus && this.ctx) {
      this.ambienceBus.gain.setTargetAtTime(1, this.ctx.currentTime, 0.15)
    }
    this._syncGramophoneGain(0.18)
  }

  _loadVoice(id) {
    if (!this.ctx || typeof fetch !== 'function') return Promise.resolve(null)
    if (this.voiceBuffers.has(id)) return Promise.resolve(this.voiceBuffers.get(id))
    if (this.voiceLoading.has(id)) return this.voiceLoading.get(id)
    const promise = fetch(`/audio/voices/${id}.mp3`)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((arr) => (arr && this.ctx ? this.ctx.decodeAudioData(arr) : null))
      .then((buf) => {
        if (buf) this.voiceBuffers.set(id, buf)
        this.voiceLoading.delete(id)
        return buf
      })
      .catch(() => {
        this.voiceLoading.delete(id)
        return null
      })
    this.voiceLoading.set(id, promise)
    return promise
  }

  /**
   * Spielt eine deutsche Besatzungs-/Kommandodurchsage mit Prioritäts-Warteschlange und Cooldown.
   * @param {string} id Dateiname unter /audio/voices/<id>.mp3
   * @param {{ priority?: 0|1|2, cooldownMs?: number, delayMs?: number }} [opts]
   */
  voice(id, { priority = 0, cooldownMs, delayMs = 0 } = {}) {
    if (!this.enabled || !this.voiceEnabled || !this.ctx) return
    const now = performance.now()
    const cd = cooldownMs ?? VOICE_COOLDOWNS[id] ?? 5000
    const last = this.voiceCooldowns.get(id) ?? -Infinity
    if (now - last < cd) return
    this.voiceCooldowns.set(id, now)

    const enqueue = () => {
      if (!this.enabled || !this.voiceEnabled || !this.ctx) return
      if (this.voiceCurrent?.id === id || this.voiceQueue.some((q) => q.id === id)) return

      if (priority >= 2 && this.voiceCurrent && this.voiceCurrent.priority < 2) {
        const cur = this.voiceCurrent
        this.voiceCurrent = null
        try {
          cur.gain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.03)
          cur.src.stop(this.ctx.currentTime + 0.09)
        } catch {
          // ignorieren
        }
        this.voiceQueue.unshift({ id, priority })
      } else {
        this.voiceQueue.push({ id, priority })
        this.voiceQueue.sort((a, b) => b.priority - a.priority)
        if (this.voiceQueue.length > 2) this.voiceQueue.length = 2
      }
      if (!this.voiceCurrent) this._playNextVoice()
    }

    if (delayMs > 0) {
      this._loadVoice(id)
      const timer = setTimeout(() => {
        this.voiceTimers.delete(timer)
        enqueue()
      }, delayMs)
      this.voiceTimers.add(timer)
    } else {
      enqueue()
    }
  }

  async _playNextVoice() {
    if (this.voiceCurrent || !this.voiceQueue.length || !this.ctx || !this.enabled || !this.voiceEnabled) {
      if (!this.voiceCurrent && this.ambienceBus && this.ctx) {
        this.ambienceBus.gain.setTargetAtTime(1, this.ctx.currentTime, 0.25)
      }
      if (!this.voiceCurrent) this._syncGramophoneGain(0.25)
      return
    }
    const next = this.voiceQueue.shift()
    const sentinel = { id: next.id, priority: next.priority, src: null, gain: null }
    this.voiceCurrent = sentinel
    const buf = await this._loadVoice(next.id)
    if (this.voiceCurrent !== sentinel) return
    if (!buf || !this.ctx || !this.enabled || !this.voiceEnabled) {
      this.voiceCurrent = null
      this._playNextVoice()
      return
    }
    if (this.ctx.state === 'suspended') this.ctx.resume()
    const src = this.ctx.createBufferSource()
    src.buffer = buf
    const gain = this.ctx.createGain()
    gain.gain.value = 1
    src.connect(gain).connect(this.voiceBus)
    sentinel.src = src
    sentinel.gain = gain
    if (this.ambienceBus) {
      this.ambienceBus.gain.setTargetAtTime(0.62, this.ctx.currentTime, 0.08)
    }
    this._syncGramophoneGain(0.08)
    src.onended = () => {
      if (this.voiceCurrent === sentinel) {
        this.voiceCurrent = null
        this._playNextVoice()
      }
    }
    src.start()
  }

  /** Pro Frame mit dem Bootszustand aufrufen. */
  update({ speedKnots, submerged, depth, timeScale }) {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    const v = Math.abs(speedKnots)
    const quiet = timeScale === 0 ? 0.3 : 1
    const dieselOn = !submerged && v > 0.1
    this.dieselGain.gain.setTargetAtTime(dieselOn ? (0.07 + (v / 17.7) * 0.12) * quiet : 0, t, 0.4)
    const rpm = 0.6 + v / 17.7
    this.dieselOsc[0].frequency.setTargetAtTime(30 * rpm, t, 0.5)
    this.dieselOsc[1].frequency.setTargetAtTime(60.5 * rpm, t, 0.5)
    this.chugLfo.frequency.setTargetAtTime(4 + 6 * rpm, t, 0.5)

    const motorOn = submerged && v > 0.1
    this.motorGain.gain.setTargetAtTime(motorOn ? (0.015 + (v / 7.6) * 0.038) * quiet : 0, t, 0.4)
    this.motorOsc.frequency.setTargetAtTime(140 + v * 32, t, 0.5)
    this.motorHarm.frequency.setTargetAtTime(280 + v * 64, t, 0.5)

    this.seaFilter.frequency.setTargetAtTime(submerged ? 160 + Math.max(0, 80 - depth) : 650, t, 0.6)
    this.seaGain.gain.setTargetAtTime((submerged ? 0.2 : 0.13) * quiet, t, 0.6)
  }

  // --- Synthese-Grundbausteine ----------------------------------------------

  _beep(freq, start, dur, gain = 0.12, type = 'sine') {
    const ctx = this.ctx
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.type = type
    o.frequency.value = freq
    g.gain.setValueAtTime(0, start)
    g.gain.linearRampToValueAtTime(gain, start + 0.008)
    g.gain.setValueAtTime(gain, start + dur - 0.01)
    g.gain.linearRampToValueAtTime(0, start + dur)
    o.connect(g).connect(this.limiter)
    o.start(start)
    o.stop(start + dur + 0.02)
  }

  /** Tieffrequenter Druckwellen-Schlag (Sub-Bass-Pitch-Drop). */
  _subPunch(start, { fStart = 110, fEnd = 24, fDur = 0.45, dur = 0.85, gain = 1.2, attack = 0.004, type = 'sine' } = {}) {
    const ctx = this.ctx
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.type = type
    o.frequency.setValueAtTime(fStart, start)
    o.frequency.exponentialRampToValueAtTime(Math.max(16, fEnd), start + fDur)
    g.gain.setValueAtTime(0.0001, start)
    g.gain.exponentialRampToValueAtTime(gain, start + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur)
    o.connect(g).connect(this.sfxBus)
    o.start(start)
    o.stop(start + dur + 0.06)
  }

  /** Rausch-Impuls mit dynamischem Filter-Sweep und optionalem Ozean-Hall. */
  _noiseSweep(
    start,
    dur,
    { fStart = 1200, fEnd = 100, q = 0.8, gain = 0.9, type = 'lowpass', attack = 0.004, brown = false, reverb = 0 } = {},
  ) {
    const ctx = this.ctx
    const src = ctx.createBufferSource()
    src.buffer = brown
      ? (this._brownBurst ??= noiseBuffer(ctx, 6, true))
      : (this._whiteBurst ??= noiseBuffer(ctx, 5, false))
    const f = ctx.createBiquadFilter()
    f.type = type
    f.Q.value = q
    f.frequency.setValueAtTime(Math.max(25, fStart), start)
    if (fEnd && fEnd !== fStart) {
      f.frequency.exponentialRampToValueAtTime(Math.max(25, fEnd), start + dur * 0.85)
    }
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, start)
    g.gain.exponentialRampToValueAtTime(Math.max(0.001, gain), start + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur)
    src.connect(f).connect(g)
    g.connect(this.sfxBus)
    if (reverb > 0 && this.reverbSend) {
      const rv = ctx.createGain()
      rv.gain.value = reverb
      g.connect(rv).connect(this.reverbSend)
    }
    src.start(start)
    src.stop(start + dur + 0.08)
    return f
  }

  /** Metallisches Stahl-Dröhnen (Granateinschlag im Rumpf, Verschlussklirren, Versager). */
  _metalClang(start, freqs, dur = 0.45, gain = 0.45, reverb = 0.25) {
    const ctx = this.ctx
    freqs.forEach((freq, idx) => {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.type = idx % 2 === 0 ? 'triangle' : 'sawtooth'
      o.frequency.setValueAtTime(freq, start)
      o.frequency.exponentialRampToValueAtTime(freq * 0.94, start + dur)
      const partGain = (gain / freqs.length) * (idx === 0 ? 1.5 : 1)
      const partDur = Math.max(0.025, dur * (1 - idx * 0.12))
      g.gain.setValueAtTime(0.0001, start)
      g.gain.exponentialRampToValueAtTime(Math.max(0.001, partGain), start + 0.003)
      g.gain.exponentialRampToValueAtTime(0.0001, start + partDur)
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = freq * 2.4
      o.connect(lp).connect(g)
      g.connect(this.sfxBus)
      if (reverb > 0 && this.reverbSend) {
        const rv = ctx.createGain()
        rv.gain.value = reverb
        g.connect(rv).connect(this.reverbSend)
      }
      o.start(start)
      o.stop(start + dur + 0.05)
    })
  }

  // --- Waffen, Schüsse, Treffer & Detonationen -----------------------------

  /** Torpedoausstoß: tiefer Druckluft-Stoß, Rohrmündungsklappe und Blasen-Grollen. */
  torpedoLaunch() {
    if (!this.ctx) return
    const t = this.ctx.currentTime + 0.015
    // Druckluft-Impuls im Stahlrohr
    this._subPunch(t, { fStart: 105, fEnd: 26, fDur: 0.38, dur: 0.65, gain: 1.25, attack: 0.006, type: 'triangle' })
    this._metalClang(t, [195, 315, 490], 0.28, 0.4, 0.15)
    // Zischender Druckluftstoß & auslaufendes Wasser/Blasen
    this._noiseSweep(t, 1.15, { fStart: 1200, fEnd: 220, q: 0.8, gain: 0.85, type: 'bandpass', attack: 0.015, reverb: 0.25 })
    this._noiseSweep(t + 0.18, 2.0, { fStart: 280, fEnd: 85, gain: 0.75, attack: 0.08, brown: true, reverb: 0.2 })
  }

  /**
   * Torpedo-Detonation (300-kg-Gefechtskopf): wuchtiger Tiefbass-Schlag, Stahlreißen, Wasserfontäne und Donner.
   */
  explosion(distanceMeters, submerged) {
    if (!this.ctx) return
    // Akustische Laufzeit spürbar, aber auf 3,2 s begrenzt für unmittelbares Treffer-Feedback
    const delay = Math.min(3.2, distanceMeters / (submerged ? 1500 : 550))
    const loud = Math.max(0.55, Math.min(1.45, 2800 / Math.max(450, distanceMeters)))
    const t = this.ctx.currentTime + delay

    // 1. Scharfer Druckwellen-Auftakt (Knall / Unterwasser-Peitsche)
    this._noiseSweep(t, 0.32, {
      fStart: submerged ? 750 : 2200,
      fEnd: submerged ? 110 : 220,
      gain: 1.45 * loud,
      attack: 0.002,
      reverb: 0.35,
    })

    // 2. Massiver Doppel-Tiefbass (Kielbruch / Schockwelle)
    this._subPunch(t, { fStart: 98, fEnd: 22, fDur: 0.9, dur: 2.2, gain: 1.75 * loud, attack: 0.004, type: 'triangle' })
    this._subPunch(t + 0.015, { fStart: 56, fEnd: 18, fDur: 1.4, dur: 2.8, gain: 1.55 * loud, attack: 0.01, type: 'sine' })

    // 3. Berstender Schiffsrumpf (tiefe Stahl-Resonanz)
    this._metalClang(t + 0.03, [112, 184, 295, 465], 1.25, 0.65 * loud, 0.45)

    // 4. Langes tiefes Detonations-Donnern & nachstürzende Wassersäule
    this._noiseSweep(t + 0.04, 4.6, {
      fStart: submerged ? 220 : 520,
      fEnd: 52,
      gain: 1.4 * loud,
      attack: 0.018,
      brown: true,
      reverb: 0.7,
    })
    this._noiseSweep(t + 0.55, 3.2, {
      fStart: submerged ? 140 : 950,
      fEnd: 95,
      gain: 0.72 * loud,
      attack: 0.18,
      reverb: 0.4,
    })
  }

  /** Versager: schwerer metallischer Schlag gegen den feindlichen Stahlrumpf ohne Detonation. */
  dud(distanceMeters, submerged) {
    if (!this.ctx) return
    const delay = Math.min(3.2, distanceMeters / (submerged ? 1500 : 550))
    const loud = Math.max(0.4, Math.min(1.1, 2200 / Math.max(500, distanceMeters)))
    const t = this.ctx.currentTime + delay
    this._subPunch(t, { fStart: 85, fEnd: 34, fDur: 0.18, dur: 0.32, gain: 0.75 * loud, type: 'triangle' })
    this._metalClang(t, [142, 236, 388, 610], 0.65, 0.75 * loud, 0.35)
    this._noiseSweep(t, 0.35, { fStart: 700, fEnd: 180, q: 1.8, gain: 0.35 * loud, type: 'bandpass' })
  }

  /** Horchkanal: gefiltertes Rauschen, moduliert mit der Schraubendrehzahl der Quelle im Hörstrahl. */
  setHydrophone({ active, level = 0, rpmHz = 1, kind = null } = {}) {
    if (!this.ctx) return
    const ctx = this.ctx
    if (!this.hydro) {
      const src = ctx.createBufferSource()
      src.buffer = noiseBuffer(ctx, 4, false)
      src.loop = true
      const band = ctx.createBiquadFilter()
      band.type = 'bandpass'
      band.frequency.value = 700
      band.Q.value = 0.8
      const am = ctx.createGain()
      am.gain.value = 0.5
      const lfo = ctx.createOscillator()
      lfo.type = 'sawtooth'
      lfo.frequency.value = 1.5
      const depth = ctx.createGain()
      depth.gain.value = 0.45
      lfo.connect(depth).connect(am.gain)
      const out = ctx.createGain()
      out.gain.value = 0
      src.connect(band).connect(am).connect(out).connect(this.limiter)
      src.start()
      lfo.start()
      this.hydro = { band, lfo, out }
    }
    const t = ctx.currentTime
    const h = this.hydro
    const target = active ? Math.min(0.5, 0.04 + Math.sqrt(level) * 0.55) : 0
    h.out.gain.setTargetAtTime(target, t, 0.12)
    h.lfo.frequency.setTargetAtTime(Math.min(40, Math.max(0.5, rpmHz)), t, 0.2)
    h.band.frequency.setTargetAtTime(kind === 'torpedo' ? 2400 : kind === 'escort' ? 1100 : 600, t, 0.3)
  }

  /** ASDIC-Ping am Rumpf; bei Ortung folgt ein scharfes Echo. */
  asdicPing(volume, contact) {
    if (!this.ctx) return
    const nowReal = performance.now()
    if (nowReal - (this._lastPing ?? 0) < 900) return
    this._lastPing = nowReal
    const ctx = this.ctx
    if (!this.pingBus) {
      const delay = ctx.createDelay(1)
      delay.delayTime.value = 0.19
      const fb = ctx.createGain()
      fb.gain.value = 0.38
      delay.connect(fb).connect(delay)
      const bus = ctx.createGain()
      bus.connect(this.limiter)
      bus.connect(delay)
      delay.connect(this.limiter)
      this.pingBus = bus
    }
    const t = ctx.currentTime + 0.02
    const tone = (start, gain, dur) => {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.frequency.setValueAtTime(1480, start)
      o.frequency.linearRampToValueAtTime(1440, start + dur)
      g.gain.setValueAtTime(0.0001, start)
      g.gain.exponentialRampToValueAtTime(gain, start + 0.01)
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur)
      o.connect(g).connect(this.pingBus)
      o.start(start)
      o.stop(start + dur + 0.05)
    }
    tone(t, 0.13 * volume, 0.55)
    if (contact) tone(t + 0.22, 0.1 * volume, 0.3)
  }

  /** Wasserbombe: gewaltiger Unterwasser-Druckschlag, tiefes Grollen und Rumpf-Ächzen. */
  depthCharge(distanceMeters) {
    if (!this.ctx) return
    const t = this.ctx.currentTime + Math.min(3.5, distanceMeters / 1500)
    const loud = Math.max(0.35, Math.min(1.5, 280 / Math.max(35, distanceMeters)))

    // Scharfer hydraulischer Schlag am Druckkörper
    this._noiseSweep(t, 0.28, { fStart: 950, fEnd: 110, gain: 1.4 * loud, attack: 0.002, reverb: 0.4 })
    // Gewaltiger Tiefbass-Stoß
    this._subPunch(t, { fStart: 105, fEnd: 20, fDur: 0.75, dur: 2.1, gain: 1.85 * loud, attack: 0.004, type: 'triangle' })
    this._subPunch(t + 0.01, { fStart: 50, fEnd: 17, fDur: 1.2, dur: 2.6, gain: 1.6 * loud, attack: 0.008, type: 'sine' })
    // Tiefes Unterwasser-Rollen
    this._noiseSweep(t + 0.03, 3.8, { fStart: 210, fEnd: 48, gain: 1.45 * loud, attack: 0.012, brown: true, reverb: 0.65 })

    if (distanceMeters < 220) {
      // Druckkörper-Ächzen & metallisches Scheppern im Boot
      this._metalClang(t + 0.04, [130, 215, 360, 580], 0.9, 0.7 * loud, 0.3)
      for (let i = 0; i < 6; i++) {
        this._noiseSweep(t + 0.06 + i * 0.075 + Math.random() * 0.05, 0.14, {
          fStart: 2600 + Math.random() * 1400,
          fEnd: 900,
          q: 3,
          gain: 0.25 * loud,
          type: 'bandpass',
          attack: 0.003,
        })
      }
    }
  }

  /** Feindliche Granate: ferner Abschuss, kurzes Pfeifen, dann wuchtiger Einschlag oder Wasserfontäne. */
  shell(hit) {
    if (!this.ctx) return
    const t = this.ctx.currentTime + 0.04
    // Ferner Geschützdonner des Bewachers
    this._subPunch(t, { fStart: 92, fEnd: 30, fDur: 0.28, dur: 0.55, gain: 0.55, type: 'sine' })
    this._noiseSweep(t, 0.85, { fStart: 480, fEnd: 95, gain: 0.45, attack: 0.01, brown: true, reverb: 0.45 })

    // Heranheulende Granate kurz vor dem Einschlag
    const impactT = t + 0.95
    this._noiseSweep(t + 0.45, 0.52, { fStart: 1200, fEnd: 420, q: 4.5, gain: 0.24, type: 'bandpass', attack: 0.08 })

    if (hit) {
      // Direkter Granattreffer am eigenen Boot: harter Stahl-Krach + tiefer Explosionsschlag
      this._subPunch(impactT, { fStart: 125, fEnd: 22, fDur: 0.55, dur: 1.35, gain: 1.85, attack: 0.002, type: 'triangle' })
      this._subPunch(impactT + 0.01, { fStart: 62, fEnd: 19, fDur: 0.9, dur: 1.7, gain: 1.5, attack: 0.006, type: 'sine' })
      this._metalClang(impactT, [155, 248, 412, 675, 1020], 0.85, 1.15, 0.4)
      this._noiseSweep(impactT, 0.25, { fStart: 2800, fEnd: 320, gain: 1.6, attack: 0.002, reverb: 0.35 })
      this._noiseSweep(impactT + 0.03, 2.5, { fStart: 560, fEnd: 68, gain: 1.45, attack: 0.01, brown: true, reverb: 0.55 })
    } else {
      // Naheinschlag ins Wasser: satter Wasser-Schlag & Gischt
      this._subPunch(impactT, { fStart: 90, fEnd: 28, fDur: 0.32, dur: 0.65, gain: 0.95, attack: 0.005, type: 'sine' })
      this._noiseSweep(impactT, 1.45, { fStart: 1900, fEnd: 240, gain: 0.9, attack: 0.006, reverb: 0.3 })
      this._noiseSweep(impactT + 0.12, 1.7, { fStart: 360, fEnd: 85, gain: 0.75, attack: 0.05, brown: true, reverb: 0.25 })
    }
  }

  /** Eigenes 8,8-cm-Deckgeschütz (SK C/35): gewaltiger Kanonenknall, tiefer Druckstoß, Verschlussklang & See-Donner. */
  deckGunFire() {
    if (!this.ctx) return
    const t = this.ctx.currentTime + 0.008

    // 1. Rasiermesserscharfer Überschall-Mündungsknall (1 ms Attack)
    this._noiseSweep(t, 0.14, { fStart: 3400, fEnd: 520, gain: 1.65, attack: 0.001, reverb: 0.25 })

    // 2. Mächtiger Tiefbass-Kanonenstoß (spürbarer Druck auf der Brust)
    this._subPunch(t, { fStart: 138, fEnd: 26, fDur: 0.38, dur: 0.85, gain: 1.85, attack: 0.002, type: 'triangle' })
    this._subPunch(t + 0.012, { fStart: 68, fEnd: 21, fDur: 0.68, dur: 1.25, gain: 1.55, attack: 0.005, type: 'sine' })

    // 3. Treibladungs-Donner & weites Grollen über den Atlantik
    this._noiseSweep(t + 0.01, 2.6, { fStart: 980, fEnd: 72, gain: 1.55, attack: 0.006, brown: true, reverb: 0.65 })
    this._noiseSweep(t + 0.02, 1.35, { fStart: 1450, fEnd: 160, gain: 0.95, attack: 0.004, reverb: 0.45 })

    // 4. Metallischer Rücklauf / Verschlussklang des 8,8-cm-Rohrs
    this._metalClang(t, [295, 510, 860], 0.18, 0.42, 0.15)
    this._metalClang(t + 0.24, [420, 740], 0.12, 0.22, 0.1)
  }

  /** Aufschlag der eigenen 8,8-cm-Granate: wuchtiger Treffer mit Stahl-Explosion oder tiefer Wasser-Aufschlag. */
  shellImpact(distanceMeters, hit) {
    if (!this.ctx) return
    // Kompakte akustische Verzögerung, damit der Knall eng am visuellen Einschlag hängt
    const delay = Math.min(2.2, distanceMeters / 900)
    const loud = Math.max(0.55, Math.min(1.4, 2000 / Math.max(400, distanceMeters)))
    const t = this.ctx.currentTime + delay

    if (hit) {
      // Harter Granattreffer am feindlichen Schiff: Durchschlag + Sprengladung + tiefer Nachhall
      this._noiseSweep(t, 0.22, { fStart: 2200, fEnd: 280, gain: 1.35 * loud, attack: 0.002, reverb: 0.35 })
      this._subPunch(t, { fStart: 112, fEnd: 24, fDur: 0.52, dur: 1.25, gain: 1.65 * loud, attack: 0.003, type: 'triangle' })
      this._subPunch(t + 0.015, { fStart: 58, fEnd: 20, fDur: 0.85, dur: 1.6, gain: 1.35 * loud, attack: 0.008, type: 'sine' })
      this._metalClang(t, [162, 268, 435, 710], 0.65, 0.8 * loud, 0.35)
      this._noiseSweep(t + 0.025, 2.5, { fStart: 620, fEnd: 65, gain: 1.35 * loud, attack: 0.012, brown: true, reverb: 0.6 })
    } else {
      // Fehlschuss ins Wasser: tiefer Aufschlag + hohe Wassersäule
      this._subPunch(t, { fStart: 88, fEnd: 28, fDur: 0.28, dur: 0.58, gain: 0.85 * loud, attack: 0.005, type: 'sine' })
      this._noiseSweep(t, 1.35, { fStart: 1750, fEnd: 220, gain: 0.85 * loud, attack: 0.006, reverb: 0.3 })
      this._noiseSweep(t + 0.08, 1.5, { fStart: 320, fEnd: 80, gain: 0.65 * loud, attack: 0.04, brown: true, reverb: 0.25 })
    }
  }

  /** Morsezeichen beim Funkspruch-Eingang. */
  morse() {
    if (!this.ctx) return
    const unit = 0.06
    let t = this.ctx.currentTime + 0.05
    for (let i = 0; i < 14; i++) {
      const dash = Math.random() < 0.4
      this._beep(720, t, dash ? unit * 3 : unit, 0.07)
      t += (dash ? unit * 3 : unit) + unit * (Math.random() < 0.25 ? 3 : 1)
    }
  }

  /** Alarmklingel / Hupe beim Alarmtauchen. */
  alarm() {
    if (this.recordState.playing || this.recordState.loading) this.pauseRecord({ byAlarm: true })
    if (!this.ctx) return
    const t0 = this.ctx.currentTime + 0.02
    for (let i = 0; i < 4; i++) {
      this._beep(i % 2 ? 392 : 466, t0 + i * 0.42, 0.36, 0.11, 'square')
    }
  }

  /** Atlas-Echolot: kurzer Ultraschall-Lotimpuls bei Flachwasser / Grundnähe. */
  echolot(urgent = false) {
    if (!this.ctx) return
    const t = this.ctx.currentTime + 0.02
    this._beep(2420, t, 0.065, urgent ? 0.11 : 0.07)
    if (urgent) this._beep(2420, t + 0.16, 0.085, 0.12)
  }

  /** Kurzer Glockenschlag bei neuem Kontakt. */
  contact() {
    if (!this.ctx) return
    const ctx = this.ctx
    const t = ctx.currentTime + 0.02
    for (const [f, g] of [[1046, 0.12], [2093, 0.04], [1568, 0.05]]) {
      const o = ctx.createOscillator()
      const gn = ctx.createGain()
      o.frequency.value = f
      gn.gain.setValueAtTime(g, t)
      gn.gain.exponentialRampToValueAtTime(0.0001, t + 1.6)
      o.connect(gn).connect(this.limiter)
      o.start(t)
      o.stop(t + 1.7)
    }
  }

  // --- Bordgrammophon (78-U/min-Schellackplatten 1938–1941) ----------------

  _targetGramophoneGain() {
    if (this.recordState.duckedForHydrophone) return 0
    const voiceDuck = this.voiceCurrent ? 0.32 : 1
    return this.recordVolume * 0.58 * voiceDuck
  }

  _syncGramophoneGain(tau = 0.08) {
    if (!this.gramophoneBus || !this.ctx) return
    this.gramophoneBus.gain.setTargetAtTime(this._targetGramophoneGain(), this.ctx.currentTime, tau)
  }

  _emitRecordState() {
    const snap = this.getRecordState()
    for (const fn of this.recordListeners) {
      try {
        fn(snap)
      } catch {
        // Listener-Fehler isolieren
      }
    }
  }

  onRecordState(fn) {
    this.recordListeners.add(fn)
    fn(this.getRecordState())
    return () => this.recordListeners.delete(fn)
  }

  getRecordState() {
    const s = this.recordState
    let positionSec = s.offsetSec
    if (s.playing && this.ctx) {
      positionSec = Math.min(s.durationSec, Math.max(0, s.offsetSec + (this.ctx.currentTime - s.startedAtCtx)))
    }
    return {
      trackId: s.trackId,
      playing: s.playing,
      loading: s.loading,
      pausedByAlarm: s.pausedByAlarm,
      duckedForHydrophone: s.duckedForHydrophone,
      positionSec,
      durationSec: s.durationSec,
      volume: this.recordVolume,
      error: s.error,
    }
  }

  _stopRecordNodes() {
    if (this.recordSource) {
      this.recordSource.onended = null
      try {
        this.recordSource.stop()
      } catch {
        // bereits gestoppt
      }
      this.recordSource.disconnect()
      this.recordSource = null
    }
    if (this.recordCrackle) {
      try {
        this.recordCrackle.stop()
      } catch {
        // bereits gestoppt
      }
      this.recordCrackle.disconnect()
      this.recordCrackle = null
    }
  }

  _needleDrop() {
    if (!this.ctx || !this.gramophoneBus) return
    const ctx = this.ctx
    const t = ctx.currentTime + 0.01
    // Kurzes dumpfes Aufsetzen der Grammophonnadel + feiner Rillen-Kratzer
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(115, t)
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.055)
    g.gain.setValueAtTime(0.001, t)
    g.gain.linearRampToValueAtTime(0.28, t + 0.004)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08)
    osc.connect(g).connect(this.gramophoneBus)
    osc.start(t)
    osc.stop(t + 0.09)
  }

  _loadRecord(track) {
    if (!this.ctx || typeof fetch !== 'function') return Promise.resolve(null)
    if (this.recordBuffers.has(track.id)) return Promise.resolve(this.recordBuffers.get(track.id))
    if (this.recordLoading.has(track.id)) return this.recordLoading.get(track.id)
    const p = fetch(track.file)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((arr) => (arr && this.ctx ? this.ctx.decodeAudioData(arr) : null))
      .then((buf) => {
        if (buf) this.recordBuffers.set(track.id, buf)
        this.recordLoading.delete(track.id)
        return buf
      })
      .catch(() => {
        this.recordLoading.delete(track.id)
        return null
      })
    this.recordLoading.set(track.id, p)
    return p
  }

  async playRecord(trackId = this.recordState.trackId, { resume = false } = {}) {
    const track = SHELLAC_RECORDS.find((r) => r.id === trackId) ?? SHELLAC_RECORDS[0]
    this.init()
    const token = ++this._recordToken
    const sameTrack = this.recordState.trackId === track.id
    const startOffset = resume && sameTrack ? this.recordState.offsetSec : 0
    this._stopRecordNodes()
    this.recordState.trackId = track.id
    this.recordState.offsetSec = startOffset
    this.recordState.pausedByAlarm = false
    this.recordState.error = null

    if (!this.ctx) {
      this.recordState.playing = false
      this.recordState.loading = false
      this._emitRecordState()
      return false
    }
    if (this.ctx.state === 'suspended') this.ctx.resume()

    this.recordState.loading = !this.recordBuffers.has(track.id)
    this.recordState.playing = false
    this._emitRecordState()

    const buf = await this._loadRecord(track)
    if (token !== this._recordToken) return false
    this.recordState.loading = false
    if (!buf || !this.ctx || !this.gramophoneBus) {
      this.recordState.error = 'Schallplatte konnte nicht geladen werden.'
      this._emitRecordState()
      return false
    }

    const offset = Math.min(Math.max(0, startOffset), Math.max(0, buf.duration - 0.1))
    const src = this.ctx.createBufferSource()
    src.buffer = buf
    src.connect(this.gramophoneBus)

    const crackle = this.ctx.createBufferSource()
    crackle.buffer = this._crackleBuf
    crackle.loop = true
    const crackleGain = this.ctx.createGain()
    crackleGain.gain.value = 0.24
    crackle.connect(crackleGain).connect(this.gramophoneBus)

    this._needleDrop()
    this._syncGramophoneGain(0.05)

    this.recordSource = src
    this.recordCrackle = crackle
    this.recordState.playing = true
    this.recordState.offsetSec = offset
    this.recordState.durationSec = buf.duration
    this.recordState.startedAtCtx = this.ctx.currentTime

    src.onended = () => {
      if (token !== this._recordToken || !this.recordState.playing) return
      this._stopRecordNodes()
      this.recordState.playing = false
      this.recordState.offsetSec = 0
      // Nächste Schellackplatte im Plattenkoffer auflegen
      this.nextRecord()
    }

    crackle.start(0)
    src.start(0, offset)
    this._emitRecordState()
    return true
  }

  pauseRecord({ byAlarm = false } = {}) {
    if (this.recordState.playing && this.ctx) {
      this.recordState.offsetSec = Math.min(
        this.recordState.durationSec,
        Math.max(0, this.recordState.offsetSec + (this.ctx.currentTime - this.recordState.startedAtCtx)),
      )
    }
    this._recordToken++
    this._stopRecordNodes()
    this.recordState.playing = false
    this.recordState.loading = false
    this.recordState.pausedByAlarm = byAlarm
    this._emitRecordState()
  }

  stopRecord() {
    this._recordToken++
    this._stopRecordNodes()
    this.recordState.playing = false
    this.recordState.loading = false
    this.recordState.pausedByAlarm = false
    this.recordState.offsetSec = 0
    this._emitRecordState()
  }

  toggleRecord(trackId = this.recordState.trackId) {
    if (trackId === this.recordState.trackId && this.recordState.playing) {
      this.pauseRecord()
      return false
    }
    const resume = trackId === this.recordState.trackId && this.recordState.offsetSec > 0
    return this.playRecord(trackId, { resume })
  }

  nextRecord() {
    const idx = SHELLAC_RECORDS.findIndex((r) => r.id === this.recordState.trackId)
    const next = SHELLAC_RECORDS[(idx + 1 + SHELLAC_RECORDS.length) % SHELLAC_RECORDS.length]
    return this.playRecord(next.id, { resume: false })
  }

  prevRecord() {
    const idx = SHELLAC_RECORDS.findIndex((r) => r.id === this.recordState.trackId)
    const prev = SHELLAC_RECORDS[(idx - 1 + SHELLAC_RECORDS.length) % SHELLAC_RECORDS.length]
    return this.playRecord(prev.id, { resume: false })
  }

  seekRecord(sec) {
    const clamped = Math.max(0, Math.min(this.recordState.durationSec, sec))
    this.recordState.offsetSec = clamped
    if (this.recordState.playing) {
      this.playRecord(this.recordState.trackId, { resume: true })
    } else {
      this._emitRecordState()
    }
  }

  setRecordVolume(vol) {
    this.recordVolume = Math.max(0, Math.min(1, Number(vol) || 0))
    this._syncGramophoneGain(0.05)
    this._emitRecordState()
  }

  setHydrophoneListening(on) {
    const next = !!on
    if (this.recordState.duckedForHydrophone === next) return
    this.recordState.duckedForHydrophone = next
    this._syncGramophoneGain(0.12)
    this._emitRecordState()
  }
}
