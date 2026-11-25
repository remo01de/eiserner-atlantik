// Prozedurale Soundkulisse über die Web Audio API – kommt ohne Audiodateien aus.
// Sonar-Pings (ASDIC) und Wasserbomben folgen mit Meilenstein 4.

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

export class AudioEngine {
  constructor() {
    this.ctx = null
    this.enabled = true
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
    this.master = ctx.createGain()
    this.master.gain.value = this.enabled ? 0.8 : 0
    this.master.connect(ctx.destination)

    // Meer / Rumpfgeräusch
    const sea = ctx.createBufferSource()
    sea.buffer = noiseBuffer(ctx, 4, true)
    sea.loop = true
    this.seaFilter = ctx.createBiquadFilter()
    this.seaFilter.type = 'lowpass'
    this.seaFilter.frequency.value = 600
    this.seaGain = ctx.createGain()
    this.seaGain.gain.value = 0.15
    sea.connect(this.seaFilter).connect(this.seaGain).connect(this.master)
    sea.start()

    // Diesel: zwei Sägezähne + pulsierendes Rauschen
    this.dieselGain = ctx.createGain()
    this.dieselGain.gain.value = 0
    const dieselFilter = ctx.createBiquadFilter()
    dieselFilter.type = 'lowpass'
    dieselFilter.frequency.value = 260
    dieselFilter.connect(this.dieselGain).connect(this.master)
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
    this.motorGain.connect(this.master)
    this.motorOsc.start()
    motorHarm.start()
  }

  setEnabled(on) {
    this.enabled = on
    if (this.master) this.master.gain.setTargetAtTime(on ? 0.8 : 0, this.ctx.currentTime, 0.1)
  }

  /** Pro Frame mit dem Bootszustand aufrufen. */
  update({ speedKnots, submerged, depth, timeScale }) {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    const v = Math.abs(speedKnots)
    const quiet = timeScale === 0 ? 0.3 : 1
    const dieselOn = !submerged && v > 0.1
    this.dieselGain.gain.setTargetAtTime(dieselOn ? (0.08 + (v / 17.7) * 0.14) * quiet : 0, t, 0.4)
    const rpm = 0.6 + v / 17.7
    this.dieselOsc[0].frequency.setTargetAtTime(30 * rpm, t, 0.5)
    this.dieselOsc[1].frequency.setTargetAtTime(60.5 * rpm, t, 0.5)
    this.chugLfo.frequency.setTargetAtTime(4 + 6 * rpm, t, 0.5)

    const motorOn = submerged && v > 0.1
    this.motorGain.gain.setTargetAtTime(motorOn ? (0.015 + (v / 7.6) * 0.04) * quiet : 0, t, 0.4)
    this.motorOsc.frequency.setTargetAtTime(140 + v * 32, t, 0.5)
    this.motorHarm.frequency.setTargetAtTime(280 + v * 64, t, 0.5)

    // Unter Wasser: dumpfer, leiser
    this.seaFilter.frequency.setTargetAtTime(submerged ? 160 + Math.max(0, 80 - depth) : 650, t, 0.6)
    this.seaGain.gain.setTargetAtTime((submerged ? 0.22 : 0.14) * quiet, t, 0.6)
  }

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
    o.connect(g).connect(this.master)
    o.start(start)
    o.stop(start + dur + 0.02)
  }

  _noiseBurst(start, dur, { freq = 400, q = 0.7, gain = 0.5, type = 'lowpass', attack = 0.005 } = {}) {
    const ctx = this.ctx
    const src = ctx.createBufferSource()
    src.buffer = this._burstBuffer ??= noiseBuffer(ctx, 3, false)
    const f = ctx.createBiquadFilter()
    f.type = type
    f.frequency.value = freq
    f.Q.value = q
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, start)
    g.gain.exponentialRampToValueAtTime(gain, start + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur)
    src.connect(f).connect(g).connect(this.master)
    src.start(start)
    src.stop(start + dur + 0.05)
    return f
  }

  /** Torpedoausstoß: Druckluftstoß und Gluckern. */
  torpedoLaunch() {
    if (!this.ctx) return
    const t = this.ctx.currentTime + 0.02
    this._noiseBurst(t, 0.9, { freq: 900, gain: 0.35, type: 'bandpass', q: 0.6, attack: 0.02 })
    this._noiseBurst(t + 0.25, 1.6, { freq: 220, gain: 0.25, attack: 0.1 })
  }

  /**
   * Detonation. Schall läuft unter Wasser mit ~1 500 m/s, über Wasser mit ~340 m/s.
   */
  explosion(distanceMeters, submerged) {
    if (!this.ctx) return
    const delay = Math.min(25, distanceMeters / (submerged ? 1500 : 340))
    const loud = Math.max(0.15, Math.min(1, 2500 / Math.max(500, distanceMeters)))
    const t = this.ctx.currentTime + delay
    this._noiseBurst(t, 3.5, { freq: submerged ? 160 : 320, gain: 0.9 * loud, attack: 0.01 })
    const o = this.ctx.createOscillator()
    const g = this.ctx.createGain()
    o.frequency.setValueAtTime(70, t)
    o.frequency.exponentialRampToValueAtTime(28, t + 1.8)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.6 * loud, t + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2)
    o.connect(g).connect(this.master)
    o.start(t)
    o.stop(t + 2.3)
    // Nachhallendes Rumpeln
    this._noiseBurst(t + 0.4, 6, { freq: 90, gain: 0.35 * loud, attack: 0.3 })
  }

  /** Versager: dumpfer metallischer Schlag. */
  dud(distanceMeters, submerged) {
    if (!this.ctx) return
    const t = this.ctx.currentTime + Math.min(25, distanceMeters / (submerged ? 1500 : 340))
    this._beep(180, t, 0.12, 0.08, 'triangle')
    this._noiseBurst(t, 0.3, { freq: 600, gain: 0.08, type: 'bandpass', q: 2 })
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
      src.connect(band).connect(am).connect(out).connect(this.master)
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
      bus.connect(this.master)
      bus.connect(delay)
      delay.connect(this.master)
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
    tone(t, 0.12 * volume, 0.55)
    if (contact) tone(t + 0.22, 0.09 * volume, 0.3)
  }

  /** Wasserbombe: Schall im Wasser ~1 500 m/s; aus der Nähe zusätzlich Rasseln im Rumpf. */
  depthCharge(distanceMeters) {
    if (!this.ctx) return
    const t = this.ctx.currentTime + Math.min(5, distanceMeters / 1500)
    const loud = Math.max(0.2, Math.min(1, 220 / Math.max(40, distanceMeters)))
    this._noiseBurst(t, 2.8, { freq: 140, gain: 0.95 * loud, attack: 0.005 })
    const o = this.ctx.createOscillator()
    const g = this.ctx.createGain()
    o.frequency.setValueAtTime(55, t)
    o.frequency.exponentialRampToValueAtTime(22, t + 1.5)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.7 * loud, t + 0.01)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8)
    o.connect(g).connect(this.master)
    o.start(t)
    o.stop(t + 1.9)
    if (distanceMeters < 180) {
      for (let i = 0; i < 6; i++) {
        this._noiseBurst(t + 0.05 + i * 0.07 + Math.random() * 0.05, 0.12, { freq: 2200 + Math.random() * 1500, gain: 0.12 * loud, type: 'bandpass', q: 3 })
      }
    }
  }

  /** Granate: Abschuss in der Ferne, dann Einschlag oder Aufschlag ins Wasser. */
  shell(hit) {
    if (!this.ctx) return
    const t = this.ctx.currentTime + 0.05
    this._noiseBurst(t, 0.6, { freq: 500, gain: 0.15, attack: 0.005 })
    this._noiseBurst(t + 1.1, hit ? 1.4 : 0.7, { freq: hit ? 900 : 1800, gain: hit ? 0.7 : 0.25, type: hit ? 'lowpass' : 'highpass', attack: 0.003 })
  }

  /** Eigenes Deckgeschütz: harter Knall mit Druckwelle. */
  deckGunFire() {
    if (!this.ctx) return
    const t = this.ctx.currentTime + 0.01
    this._noiseBurst(t, 0.9, { freq: 1400, gain: 0.9, attack: 0.002 })
    this._noiseBurst(t, 1.8, { freq: 180, gain: 0.6, attack: 0.004 })
  }

  /** Aufschlag der eigenen Granate – Schall läuft mit ~340 m/s zurück. */
  shellImpact(distanceMeters, hit) {
    if (!this.ctx) return
    const t = this.ctx.currentTime + Math.min(20, distanceMeters / 340)
    const loud = Math.max(0.05, Math.min(0.6, 600 / Math.max(300, distanceMeters)))
    this._noiseBurst(t, hit ? 1.6 : 0.8, { freq: hit ? 300 : 900, gain: loud * (hit ? 1 : 0.4), attack: 0.004 })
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
    if (!this.ctx) return
    const t0 = this.ctx.currentTime + 0.02
    for (let i = 0; i < 4; i++) {
      this._beep(i % 2 ? 392 : 466, t0 + i * 0.42, 0.36, 0.1, 'square')
    }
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
      o.connect(gn).connect(this.master)
      o.start(t)
      o.stop(t + 1.7)
    }
  }
}
