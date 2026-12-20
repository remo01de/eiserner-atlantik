// Treffer-Effekte: Wassersäule, Feuerball, Lichtblitz, Rauch; Feuer & Rauchfahnen; Bugwelle & Kielwasser; Torpedo-Blasenbahn.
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

/** Prozedurale Schaumtextur für Bugwelle (oben) & Kielwasser (nach hinten abklingend). */
function wakeTexture() {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 256
  const ctx = c.getContext('2d')
  ctx.clearRect(0, 0, 128, 256)

  // Kielwasser-Kern (mittig, nach achtern/unten weich auslaufend)
  const core = ctx.createLinearGradient(0, 0, 0, 256)
  core.addColorStop(0, 'rgba(225,238,244,0.68)')
  core.addColorStop(0.28, 'rgba(210,228,236,0.46)')
  core.addColorStop(0.7, 'rgba(195,216,228,0.18)')
  core.addColorStop(1, 'rgba(190,212,224,0)')
  ctx.fillStyle = core
  ctx.beginPath()
  ctx.moveTo(50, 0)
  ctx.lineTo(78, 0)
  ctx.lineTo(106, 256)
  ctx.lineTo(22, 256)
  ctx.closePath()
  ctx.fill()

  // V-förmige Bugwellen-Arme (Kelvin-Winkel links/rechts)
  for (const side of [-1, 1]) {
    const grad = ctx.createLinearGradient(64, 0, 64 + side * 60, 220)
    grad.addColorStop(0, 'rgba(245,252,255,0.88)')
    grad.addColorStop(0.35, 'rgba(228,240,246,0.52)')
    grad.addColorStop(1, 'rgba(210,228,238,0)')
    ctx.strokeStyle = grad
    ctx.lineWidth = 7
    ctx.beginPath()
    ctx.moveTo(64 + side * 4, 4)
    ctx.quadraticCurveTo(64 + side * 26, 70, 64 + side * 56, 235)
    ctx.stroke()
  }

  // Feine Schaumtupfen für organische Struktur
  for (let i = 0; i < 160; i++) {
    const t = Math.random()
    const spread = 12 + t * 44
    const x = 64 + (Math.random() - 0.5) * 2 * spread
    const y = t * 240
    const r = 1.2 + Math.random() * 2.8
    ctx.fillStyle = `rgba(242,249,252,${((1 - t) * 0.38).toFixed(2)})`
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }

  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function ringTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const ctx = c.getContext('2d')
  const g = ctx.createRadialGradient(32, 32, 14, 32, 32, 32)
  g.addColorStop(0, 'rgba(235,245,250,0)')
  g.addColorStop(0.45, 'rgba(240,248,252,0.75)')
  g.addColorStop(0.75, 'rgba(225,238,245,0.35)')
  g.addColorStop(1, 'rgba(220,235,245,0)')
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
      spray: radialTexture([[0, 'rgba(255,255,255,1)'], [0.4, 'rgba(235,240,245,0.72)'], [1, 'rgba(235,240,245,0)']]),
      fire: radialTexture([[0, 'rgba(255,250,220,1)'], [0.25, 'rgba(255,190,80,0.95)'], [0.6, 'rgba(220,80,20,0.5)'], [1, 'rgba(120,20,0,0)']]),
      smoke: radialTexture([[0, 'rgba(42,43,46,0.82)'], [0.55, 'rgba(35,36,39,0.42)'], [1, 'rgba(30,32,35,0)']]),
      funnel: radialTexture([[0, 'rgba(58,60,64,0.52)'], [0.5, 'rgba(52,55,60,0.24)'], [1, 'rgba(46,50,55,0)']]),
      wake: wakeTexture(),
      ring: ringTexture(),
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

    // Wassersäule (Partikel + dichter weißer Kern + auslaufender Schaumring auf dem Meer)
    const n = muzzle ? 0 : shell ? 65 : water ? Math.round(100 + 340 * water) : dud ? 70 : big ? 420 : 290
    this.n = n
    this.pos = new Float32Array(n * 3)
    this.vel = new Float32Array(n * 3)
    const power = shell ? 11 : water ? 12 + 38 * water : dud ? 7 : big ? 52 : 42
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2
      const tight = i < n * 0.45 // innerer Kern schießt steil nach oben
      const spread = Math.random() * (tight ? 2.4 : water ? 4 + 10 * water : dud ? 2.5 : 8.5)
      this.pos.set([Math.cos(a) * spread, 0, Math.sin(a) * spread], i * 3)
      const vy = power * (tight ? 0.72 + Math.random() * 0.55 : 0.35 + Math.random() * 0.5)
      this.vel.set([Math.cos(a) * spread * (tight ? 0.45 : 1.05), vy, Math.sin(a) * spread * (tight ? 0.45 : 1.05)], i * 3)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3))
    this.sprayMat = new THREE.PointsMaterial({ map: tex.spray, size: water ? 6 + 9 * water : dud ? 4.5 : 10, transparent: true, depthWrite: false, opacity: 0.96, color: 0xecf2f7 })
    this.spray = new THREE.Points(geo, this.sprayMat)
    this.spray.frustumCulled = false
    this.group.add(this.spray)

    if (!muzzle) {
      // Auslaufender Schaumring auf der Wasseroberfläche
      const ringGeo = new THREE.PlaneGeometry(1, 1)
      ringGeo.rotateX(-Math.PI / 2)
      this.ringMat = new THREE.MeshBasicMaterial({ map: tex.ring, transparent: true, opacity: 0.78, depthWrite: false })
      this.ring = new THREE.Mesh(ringGeo, this.ringMat)
      this.ring.position.y = 0.22
      this.ringMax = shell ? 16 : water ? 14 + 34 * water : dud ? 12 : big ? 68 : 48
      this.group.add(this.ring)

      // Hoher Gischt-Kern für markante Wassersäulen-Silhouette
      this.plumeMat = new THREE.SpriteMaterial({ map: tex.spray, transparent: true, opacity: 0.85, depthWrite: false, color: 0xf1f6fa })
      this.plume = new THREE.Sprite(this.plumeMat)
      this.plumeHeight = shell ? 18 : water ? 18 + 56 * water : dud ? 12 : big ? 95 : 72
      this.plumeWidth = shell ? 7 : water ? 7 + 16 * water : dud ? 5 : big ? 28 : 21
      this.group.add(this.plume)
    }

    if (!dud && !water) {
      this.fireMat = new THREE.SpriteMaterial({ map: tex.fire, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })
      this.fire = new THREE.Sprite(this.fireMat)
      this.fire.position.y = muzzle ? 2.8 : 9 // Mündung etwa auf Visierhöhe
      this.group.add(this.fire)
      this.light = new THREE.PointLight(0xffa040, 0, muzzle ? 300 : 1000, 1.6)
      this.light.position.y = muzzle ? 1 : 16
      this.group.add(this.light)
      this.fireSize = muzzle ? 6 : shell ? 26 : big ? 98 : 60
      this.fireLife = muzzle ? 0.25 : shell ? 0.85 : big ? 3.2 : 1.8
      this.lightPeak = muzzle ? 8000 : shell ? 22000 : big ? 95000 : 55000
      this.smokeBase = muzzle ? 2.5 : 10
      this.smokeLife = muzzle ? 3 : 42 // Pulverdampf verweht in Sekunden
      this.smokePeak = muzzle ? 0.45 : 0.86
      this.smokeScale = muzzle ? 4 : 20
      this.smoke = []
      for (let i = 0; i < (muzzle ? 4 : shell ? 6 : big ? 20 : 12); i++) {
        const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.smoke, depthWrite: false, transparent: true, opacity: 0 }))
        m.userData = muzzle
          ? { delay: 0.05 + i * 0.08, rise: 0.6 + Math.random() * 0.5, drift: (Math.random() - 0.5) * 2 }
          : { delay: 0.45 + i * 0.32, rise: 2.8 + Math.random() * 3.2, drift: (Math.random() - 0.5) * 3.5 }
        this.group.add(m)
        this.smoke.push(m)
      }
      this.big = big
    }
    this.life = muzzle ? 7 : shell ? 18 : water ? 10 : dud ? 4.5 : 46
  }

  update(dt, windX = 0, windZ = 0) {
    this.age += dt
    const t = this.age
    for (let i = 0; i < this.n; i++) {
      const o = i * 3
      if (this.pos[o + 1] < 0 && this.vel[o + 1] < 0) continue
      this.vel[o + 1] -= 9.81 * dt
      this.pos[o] += (this.vel[o] + windX * 0.2) * dt
      this.pos[o + 1] += this.vel[o + 1] * dt
      this.pos[o + 2] += (this.vel[o + 2] + windZ * 0.2) * dt
    }
    this.spray.geometry.attributes.position.needsUpdate = true
    this.sprayMat.opacity = Math.max(0, 0.96 - Math.max(0, t - 2.6) * 0.34)
    if (this.ring) {
      const rp = Math.min(1, t / 6.5)
      const s = 4 + this.ringMax * Math.pow(rp, 0.55)
      this.ring.scale.set(s, 1, s)
      this.ringMat.opacity = 0.78 * Math.max(0, 1 - rp)
    }
    if (this.plume) {
      const rise = Math.min(1, t / 0.85)
      const fall = Math.max(0, (t - 1.6) / 4.2)
      const h = this.plumeHeight * Math.sin(rise * Math.PI * 0.5) * Math.max(0.1, 1 - fall * 0.65)
      const w = this.plumeWidth * (0.7 + rise * 0.45 + fall * 0.55)
      this.plume.scale.set(w, Math.max(1, h), 1)
      this.plume.position.set(windX * t * 0.25, h * 0.44, windZ * t * 0.25)
      this.plumeMat.opacity = Math.max(0, 0.82 * (1 - fall))
    }
    if (this.fire) {
      const k = Math.min(1, t / 0.25)
      const s = this.fireSize * k
      this.fire.scale.set(s, s, 1)
      this.fireMat.opacity = Math.max(0, 1 - t / this.fireLife)
      this.light.intensity = Math.max(0, 1 - t / Math.min(1.2, this.fireLife)) * this.lightPeak
      for (const m of this.smoke) {
        const st = t - m.userData.delay
        if (st < 0) continue
        m.position.set(m.userData.drift * st + windX * st * 0.65, this.smokeBase + st * m.userData.rise, windZ * st * 0.65)
        const sc = this.smokeScale + st * 2.4
        m.scale.set(sc, sc, 1)
        m.material.opacity = Math.min(this.smokePeak, st * (this.muzzle ? 3 : 0.65)) * Math.max(0, 1 - st / this.smokeLife)
      }
    }
    return t < this.life
  }

  dispose() {
    this.group.parent?.remove(this.group)
    this.spray.geometry.dispose()
    this.sprayMat.dispose()
    this.ring?.geometry.dispose()
    this.ringMat?.dispose()
    this.plumeMat?.dispose()
    this.fireMat?.dispose()
    this.smoke?.forEach((m) => m.material.dispose())
  }
}

/** Feuer und windgetriebener dichter Ölrauch an einem brennenden Schiff. */
export class ShipFire {
  constructor() {
    const tex = textures()
    this.group = new THREE.Group()
    this.flames = []
    for (let i = 0; i < 5; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.fire, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }))
      s.userData.phase = Math.random() * 10
      this.group.add(s)
      this.flames.push(s)
    }
    this.smoke = []
    for (let i = 0; i < 12; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.smoke, depthWrite: false, transparent: true, opacity: 0.6 }))
      s.userData.phase = i / 12
      this.group.add(s)
      this.smoke.push(s)
    }
    this.light = new THREE.PointLight(0xff8030, 7500, 560, 1.6)
    this.light.position.y = 10
    this.group.add(this.light)
    this.t = 0
  }

  update(dt, length, driftX = 3, driftZ = 0) {
    this.t += dt
    this.flames.forEach((f, i) => {
      const flick = 0.8 + 0.3 * Math.sin(this.t * 9 + f.userData.phase) + 0.15 * Math.sin(this.t * 23 + i)
      const s = 15 * flick
      f.scale.set(s, s * 1.45, 1)
      f.position.set(0, 5.5 + s * 0.4, (i - 2) * length * 0.07)
    })
    this.smoke.forEach((s) => {
      const p = (this.t * 0.036 + s.userData.phase) % 1
      s.position.set(p * driftX * 14, 11 + p * 125, p * driftZ * 14)
      const sc = 16 + p * 68
      s.scale.set(sc, sc, 1)
      s.material.opacity = 0.68 * Math.sin(Math.min(1, p * 4) * Math.PI * 0.5) * (1 - p)
    })
    this.light.intensity = 7500 * (0.85 + 0.15 * Math.sin(this.t * 13))
  }

  dispose() {
    this.group.parent?.remove(this.group)
    this.flames.forEach((f) => f.material.dispose())
    this.smoke.forEach((s) => s.material.dispose())
  }
}

/** Sichtbare, windgetriebene Schornstein-Rauchfahne eines fahrenden Schiffs. */
export class FunnelSmoke {
  constructor(funnels) {
    const tex = textures()
    this.group = new THREE.Group()
    this.puffs = []
    const sources = funnels?.length ? funnels : [{ x: 0, y: 15, z: 0 }]
    const perFunnel = sources.length > 1 ? 5 : 7
    for (const src of sources) {
      for (let i = 0; i < perFunnel; i++) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.funnel, depthWrite: false, transparent: true, opacity: 0 }))
        s.userData = { src, phase: i / perFunnel, wobble: Math.random() * Math.PI * 2 }
        this.group.add(s)
        this.puffs.push(s)
      }
    }
    this.t = 0
  }

  /**
   * @param {number} dt Sekunden
   * @param {number} localDriftX scheinbarer Wind quer im Schiffssystem (m/s)
   * @param {number} localDriftZ scheinbarer Wind längs im Schiffssystem (m/s, + = achtern)
   * @param {number} intensity 0…1 (höher bei Marschfahrt/Volllast)
   */
  update(dt, localDriftX, localDriftZ, intensity = 0.7) {
    this.t += dt
    const active = intensity > 0.05
    this.group.visible = active
    if (!active) return
    const travel = 16 // s Lebensdauer eines Rauchballs
    for (const s of this.puffs) {
      const p = (this.t / travel + s.userData.phase) % 1
      const age = p * travel
      const { src, wobble } = s.userData
      const sway = Math.sin(this.t * 0.8 + wobble + p * 4) * (1.2 + p * 5)
      s.position.set(
        src.x + localDriftX * age + sway,
        src.y + 1.5 + Math.pow(p, 0.75) * 34,
        src.z + localDriftZ * age,
      )
      const sc = 4.5 + p * 34
      s.scale.set(sc, sc * 0.82, 1)
      const fadeIn = Math.min(1, p * 6)
      const fadeOut = Math.pow(1 - p, 1.25)
      s.material.opacity = 0.44 * intensity * fadeIn * fadeOut
    }
  }

  dispose() {
    this.group.parent?.remove(this.group)
    this.puffs.forEach((p) => p.material.dispose())
  }
}

/** Bugwelle & Kielwasser als leichtgewichtiges Schaumband an der Wasserlinie (für Schiffe und eigenes Boot). */
export class ShipWake {
  constructor(scene, { length, beam }) {
    const tex = textures()
    this.length = length
    this.beam = beam
    this.group = new THREE.Group()
    // Haupt-Kielwasser & V-Bugwelle als Ebene auf der Wasserlinie
    const wakeLen = length * 3.1
    const wakeWidth = Math.max(beam * 2.8, 18)
    const geo = new THREE.PlaneGeometry(wakeWidth, wakeLen)
    geo.rotateX(-Math.PI / 2)
    // Bug liegt bei −length/2; Ebene erstreckt sich vom Bug nach achtern (+z)
    geo.translate(0, 0, -length * 0.5 + wakeLen * 0.5)
    this.mat = new THREE.MeshBasicMaterial({
      map: tex.wake,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
    this.mesh = new THREE.Mesh(geo, this.mat)
    this.mesh.renderOrder = 1
    this.group.add(this.mesh)

    // Gischt-Krone am Bug (weißer Bugschwall bei Fahrt)
    this.bowMat = new THREE.SpriteMaterial({ map: tex.spray, transparent: true, opacity: 0, depthWrite: false, color: 0xeef5fa })
    this.bowSpray = new THREE.Sprite(this.bowMat)
    this.bowSpray.position.set(0, 1.1, -length * 0.49)
    this.group.add(this.bowSpray)

    this.t = 0
    scene.add(this.group)
  }

  update(dt, { x, z, courseDeg, speedKnots, daylight = 1, waterY = 0, visible = true }) {
    const show = visible && speedKnots > 0.6
    this.group.visible = show
    if (!show) return
    this.t += dt
    const k = Math.min(1, (speedKnots - 0.5) / 11)
    this.group.position.set(x, waterY + 0.16, z)
    this.group.rotation.y = (-courseDeg * Math.PI) / 180
    const pulse = 0.92 + 0.08 * Math.sin(this.t * 4.2)
    this.mesh.scale.set(0.7 + 0.35 * k, 1, 0.5 + 0.65 * k)
    const lightBoost = 0.28 + 0.72 * daylight
    this.mat.opacity = 0.62 * k * pulse * lightBoost
    const bowSize = (this.beam * 0.6 + 2.5) * (0.4 + 0.7 * k) * pulse
    this.bowSpray.scale.set(bowSize * 1.4, bowSize * 0.65, 1)
    this.bowSpray.position.y = 0.6 + k * 0.9
    this.bowMat.opacity = 0.55 * k * lightBoost
  }

  dispose() {
    this.group.parent?.remove(this.group)
    this.mesh.geometry.dispose()
    this.mat.dispose()
    this.bowMat.dispose()
  }
}

/** Aufschäumendes Wasser & aufsteigende Luftblasen rund um ein sinkendes Schiff. */
export class SinkingFoam {
  constructor(scene, length, beam) {
    const tex = textures()
    const geo = new THREE.PlaneGeometry(beam * 2.4, length * 1.25)
    geo.rotateX(-Math.PI / 2)
    this.mat = new THREE.MeshBasicMaterial({ map: tex.ring, transparent: true, opacity: 0, depthWrite: false })
    this.mesh = new THREE.Mesh(geo, this.mat)
    this.mesh.renderOrder = 2
    this.t = 0
    scene.add(this.mesh)
  }

  update(dt, { x, z, courseDeg, progress, daylight = 1, waterY = 0 }) {
    this.t += dt
    this.mesh.position.set(x, waterY + 0.2, z)
    this.mesh.rotation.y = (-courseDeg * Math.PI) / 180
    const s = 0.7 + progress * 0.75 + 0.05 * Math.sin(this.t * 3.5)
    this.mesh.scale.set(s, 1, s)
    const env = Math.sin(Math.min(1, progress) * Math.PI)
    this.mat.opacity = 0.72 * env * (0.3 + 0.7 * daylight)
  }

  dispose() {
    this.mesh.parent?.remove(this.mesh)
    this.mesh.geometry.dispose()
    this.mat.dispose()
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
  update(dt, toLocal, windX = 0, windZ = 0) {
    this.items = this.items.filter((fx) => {
      const p = toLocal(fx.lat, fx.lon)
      fx.group.position.set(p.x, 0, p.z)
      const alive = fx.update(dt, windX, windZ)
      if (!alive) fx.dispose()
      return alive
    })
  }
}
