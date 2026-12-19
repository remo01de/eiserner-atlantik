// Treffer-Effekte: Wassersäule, Feuerball, Lichtblitz, Rauch; Feuer an Wracks; Torpedo-Blasenbahn.
import * as THREE from 'three'

function radialTexture(stops) {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const ctx = c.getContext('2d')
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  stops.forEach(([o, col]) => g.addColorStop(o, col))
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 64, 64)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

let TEX = null
function textures() {
  if (!TEX) {
    TEX = {
      spray: radialTexture([[0, 'rgba(255,255,255,1)'], [0.4, 'rgba(235,240,245,0.7)'], [1, 'rgba(235,240,245,0)']]),
      fire: radialTexture([[0, 'rgba(255,250,220,1)'], [0.25, 'rgba(255,190,80,0.95)'], [0.6, 'rgba(220,80,20,0.5)'], [1, 'rgba(120,20,0,0)']]),
      smoke: radialTexture([[0, 'rgba(60,60,62,0.75)'], [0.6, 'rgba(45,45,48,0.35)'], [1, 'rgba(40,40,42,0)']]),
    }
  }
  return TEX
}

class Explosion {
  /**
   * water: 0…1 → reine Wassersäule (Wasserbombe, Granate) mit dieser Stärke
   * kind: 'muzzle' (Mündungsfeuer) | 'shell' (Granattreffer) | undefined (Torpedo)
   */
  constructor(scene, lat, lon, big, dud, water = 0, kind) {
    const muzzle = kind === 'muzzle'
    const shell = kind === 'shell'
    this.muzzle = muzzle
    const tex = textures()
    this.lat = lat
    this.lon = lon
    this.age = 0
    this.group = new THREE.Group()
    scene.add(this.group)

    // Wassersäule
    const n = muzzle ? 0 : shell ? 50 : water ? Math.round(80 + 300 * water) : dud ? 60 : big ? 360 : 240
    this.n = n
    this.pos = new Float32Array(n * 3)
    this.vel = new Float32Array(n * 3)
    const power = shell ? 9 : water ? 10 + 32 * water : dud ? 6 : big ? 45 : 36
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2
      const spread = Math.random() * (water ? 3 + 9 * water : dud ? 2 : 7)
      this.pos.set([Math.cos(a) * spread, 0, Math.sin(a) * spread], i * 3)
      this.vel.set([Math.cos(a) * spread * 0.9, power * (0.55 + Math.random() * 0.6), Math.sin(a) * spread * 0.9], i * 3)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3))
    this.sprayMat = new THREE.PointsMaterial({ map: tex.spray, size: water ? 5 + 8 * water : dud ? 4 : 9, transparent: true, depthWrite: false, opacity: 0.95, color: 0xe8edf2 })
    this.spray = new THREE.Points(geo, this.sprayMat)
    this.spray.frustumCulled = false
    this.group.add(this.spray)

    if (!dud && !water) {
      this.fireMat = new THREE.SpriteMaterial({ map: tex.fire, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })
      this.fire = new THREE.Sprite(this.fireMat)
      this.fire.position.y = muzzle ? 2.8 : 8 // Mündung etwa auf Visierhöhe
      this.group.add(this.fire)
      this.light = new THREE.PointLight(0xffa040, 0, muzzle ? 300 : 900, 1.6)
      this.light.position.y = muzzle ? 1 : 15
      this.group.add(this.light)
      this.fireSize = muzzle ? 6 : shell ? 24 : big ? 90 : 55
      this.fireLife = muzzle ? 0.25 : shell ? 0.8 : big ? 3 : 1.6
      this.lightPeak = muzzle ? 8000 : shell ? 20000 : big ? 90000 : 50000
      this.smokeBase = muzzle ? 2.5 : 10
      this.smokeLife = muzzle ? 3 : 38 // Pulverdampf verweht in Sekunden
      this.smokePeak = muzzle ? 0.45 : 0.8
      this.smokeScale = muzzle ? 4 : 18
      this.smoke = []
      for (let i = 0; i < (muzzle ? 4 : shell ? 5 : big ? 18 : 10); i++) {
        const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.smoke, depthWrite: false, transparent: true, opacity: 0 }))
        m.userData = muzzle
          ? { delay: 0.05 + i * 0.08, rise: 0.6 + Math.random() * 0.5, drift: (Math.random() - 0.5) * 2 }
          : { delay: 0.6 + i * 0.35, rise: 3 + Math.random() * 3, drift: (Math.random() - 0.5) * 3 }
        this.group.add(m)
        this.smoke.push(m)
      }
      this.big = big
    }
    this.life = muzzle ? 7 : shell ? 18 : water ? 9 : dud ? 4 : 45
  }

  update(dt) {
    this.age += dt
    const t = this.age
    for (let i = 0; i < this.n; i++) {
      const o = i * 3
      if (this.pos[o + 1] < 0 && this.vel[o + 1] < 0) continue
      this.vel[o + 1] -= 9.81 * dt
      this.pos[o] += this.vel[o] * dt
      this.pos[o + 1] += this.vel[o + 1] * dt
      this.pos[o + 2] += this.vel[o + 2] * dt
    }
    this.spray.geometry.attributes.position.needsUpdate = true
    this.sprayMat.opacity = Math.max(0, 0.95 - Math.max(0, t - 2.5) * 0.4)
    if (this.fire) {
      const k = Math.min(1, t / 0.25)
      const s = this.fireSize * k
      this.fire.scale.set(s, s, 1)
      this.fireMat.opacity = Math.max(0, 1 - t / this.fireLife)
      this.light.intensity = Math.max(0, 1 - t / Math.min(1.2, this.fireLife)) * this.lightPeak
      for (const m of this.smoke) {
        const st = t - m.userData.delay
        if (st < 0) continue
        m.position.set(m.userData.drift * st, this.smokeBase + st * m.userData.rise, 0)
        const sc = this.smokeScale + st * 2.2
        m.scale.set(sc, sc, 1)
        m.material.opacity = Math.min(this.smokePeak, st * (this.muzzle ? 3 : 0.6)) * Math.max(0, 1 - st / this.smokeLife)
      }
    }
    return t < this.life
  }

  dispose() {
    this.group.parent?.remove(this.group)
    this.spray.geometry.dispose()
    this.sprayMat.dispose()
    this.fireMat?.dispose()
    this.smoke?.forEach((m) => m.material.dispose())
  }
}

/** Feuer und Rauch an einem brennenden Schiff. */
export class ShipFire {
  constructor() {
    const tex = textures()
    this.group = new THREE.Group()
    this.flames = []
    for (let i = 0; i < 4; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.fire, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }))
      s.userData.phase = Math.random() * 10
      this.group.add(s)
      this.flames.push(s)
    }
    this.smoke = []
    for (let i = 0; i < 8; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.smoke, depthWrite: false, transparent: true, opacity: 0.5 }))
      s.userData.phase = i / 8
      this.group.add(s)
      this.smoke.push(s)
    }
    this.light = new THREE.PointLight(0xff8030, 6000, 500, 1.6)
    this.light.position.y = 10
    this.group.add(this.light)
    this.t = 0
  }

  update(dt, length) {
    this.t += dt
    this.flames.forEach((f, i) => {
      const flick = 0.8 + 0.3 * Math.sin(this.t * 9 + f.userData.phase) + 0.15 * Math.sin(this.t * 23 + i)
      const s = 14 * flick
      f.scale.set(s, s * 1.4, 1)
      f.position.set(0, 6 + s * 0.4, (i - 1.5) * length * 0.08)
    })
    this.smoke.forEach((s) => {
      const p = (this.t * 0.04 + s.userData.phase) % 1
      s.position.set(p * 25, 12 + p * 110, 0)
      const sc = 15 + p * 55
      s.scale.set(sc, sc, 1)
      s.material.opacity = 0.55 * (1 - p)
    })
    this.light.intensity = 6000 * (0.85 + 0.15 * Math.sin(this.t * 13))
  }

  dispose() {
    this.group.parent?.remove(this.group)
    this.flames.forEach((f) => f.material.dispose())
    this.smoke.forEach((s) => s.material.dispose())
  }
}

/** Blasenbahn eines Dampftorpedos (G7a) als Band auf der Wasseroberfläche. */
export class TorpedoWake {
  constructor(scene) {
    this.points = [] // { lat, lon, age }
    // Additiv: ausgeblendete (schwarze) Abschnitte werden unsichtbar
    this.material = new THREE.MeshBasicMaterial({ color: 0x8d989f, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide, vertexColors: true, blending: THREE.AdditiveBlending })
    this.geometry = new THREE.BufferGeometry()
    this.mesh = new THREE.Mesh(this.geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 2
    scene.add(this.mesh)
    this.finished = false
    this.fade = 1
  }

  addPoint(lat, lon) {
    this.points.push({ lat, lon, age: 0 })
    if (this.points.length > 450) this.points.shift()
  }

  /** @param {(lat:number, lon:number) => {x:number,z:number}} toLocal */
  update(dt, toLocal) {
    for (const p of this.points) p.age += dt
    if (this.finished) this.fade -= dt / 60
    const n = this.points.length
    if (n < 2) return this.fade > 0
    const pos = new Float32Array(n * 2 * 3)
    const col = new Float32Array(n * 2 * 3)
    const loc = this.points.map((p) => toLocal(p.lat, p.lon))
    for (let i = 0; i < n; i++) {
      const a = loc[Math.max(0, i - 1)]
      const b = loc[Math.min(n - 1, i + 1)]
      let dx = b.x - a.x
      let dz = b.z - a.z
      const len = Math.hypot(dx, dz) || 1
      dx /= len
      dz /= len
      const age = this.points[i].age
      const w = 0.6 + Math.min(3, age * 0.05)
      // Blasen steigen erst nach einigen Sekunden auf; nahe dem Ausstoß noch kaum sichtbar
      const rise = Math.min(1, age / 6) * Math.min(1, i / 6)
      const intensity = Math.max(0, 1 - age / 90) * this.fade * rise
      const px = -dz * w
      const pz = dx * w
      pos.set([loc[i].x + px, 0.15, loc[i].z + pz, loc[i].x - px, 0.15, loc[i].z - pz], i * 6)
      col.set([intensity, intensity, intensity, intensity, intensity, intensity], i * 6)
    }
    const idx = []
    for (let i = 0; i < n - 1; i++) {
      const a = i * 2
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
    this.geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    this.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3))
    this.geometry.setIndex(idx)
    return this.fade > 0
  }

  dispose() {
    this.mesh.parent?.remove(this.mesh)
    this.geometry.dispose()
    this.material.dispose()
  }
}

export class EffectsManager {
  constructor(scene) {
    this.scene = scene
    this.items = []
  }

  explosion(lat, lon, { big = false, dud = false, water = 0, kind } = {}) {
    this.items.push(new Explosion(this.scene, lat, lon, big, dud, water, kind))
  }

  /** @param {(lat:number, lon:number) => {x:number,z:number}} toLocal */
  update(dt, toLocal) {
    this.items = this.items.filter((fx) => {
      const p = toLocal(fx.lat, fx.lon)
      fx.group.position.set(p.x, 0, p.z)
      const alive = fx.update(dt)
      if (!alive) fx.dispose()
      return alive
    })
  }
}
