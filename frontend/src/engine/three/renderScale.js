// Nur den WebGL-Puffer skalieren. HUD, Eingabe und Spielzeit bleiben unverändert.
const SCALES = [1, 0.85, 0.7]
const SLOW_MS = 28
const FAST_MS = 18.5
const DOWN_FRAMES = 12
const UP_FRAMES = 150

export class AdaptiveRenderScale {
  constructor() {
    this.level = 0
    this.resetMeasurements()
  }

  get scale() {
    return SCALES[this.level]
  }

  resetMeasurements() {
    this.averageMs = 0
    this.slowFrames = 0
    this.fastFrames = 0
  }

  // Liefert nur bei einem Stufenwechsel einen Wert; kein Resize je Frame.
  sample(frameMs) {
    if (!Number.isFinite(frameMs) || frameMs <= 0) return null
    const sampleMs = Math.min(100, frameMs)
    this.averageMs = this.averageMs ? this.averageMs * 0.85 + sampleMs * 0.15 : sampleMs
    this.slowFrames = this.averageMs >= SLOW_MS ? this.slowFrames + 1 : 0
    this.fastFrames = this.averageMs <= FAST_MS ? this.fastFrames + 1 : 0

    if (this.slowFrames >= DOWN_FRAMES && this.level < SCALES.length - 1) {
      this.level++
    } else if (this.fastFrames >= UP_FRAMES && this.level > 0) {
      this.level--
    } else {
      return null
    }
    this.resetMeasurements()
    return this.scale
  }
}
