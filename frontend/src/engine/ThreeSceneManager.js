// 3D-Ozean, Himmel, Wetter, Schiffs-Rendering und Treffer-Effekte.
// Ein gemeinsamer WebGL-Renderer wird zwischen Brücke, UZO und Sehrohr umgehängt.
import * as THREE from 'three'
import { DEG, METERS_PER_NM, NM_PER_DEG_LAT, distanceNm, movePosition } from '../utils/geo.js'
import { moonPosition, sunPosition } from '../utils/astro.js'
import { shipDimensions } from '../data/ships.js'
import { allShips } from './shipPositions.js'
import { on } from './events.js'
import { createOcean, setOceanWaves } from './three/ocean.js'
import { createSky, skyColors } from './three/sky.js'
import { AdaptiveRenderScale } from './three/renderScale.js'
import { CoastTerrain } from './three/coastTerrain.js'
import { buildShipModel, disposeShipModel } from './three/shipModels.js'
import { buildOwnUboatModel, OWN_UBOAT } from './three/uboatModel.js'
import { EffectsManager, FunnelSmoke, ShipFire, ShipWake, SinkingFoam, TorpedoWake } from './three/effects.js'
import { PERIOD, waveHeightAt, waveParams, waveSlopeAt } from './three/waves.js'

const RENDER_RADIUS_M = 32000
const REF = { lat: 50, lon: -20 } // fester Bezugspunkt für das Wellenmuster
const M_PER_DEG = METERS_PER_NM * NM_PER_DEG_LAT

class ThreeSceneManager {
  constructor() {
    this.renderer = null
    this.renderScale = new AdaptiveRenderScale()
    this.container = null
    this.raf = 0
    this.time = 0
    this.lastTs = 0
    this.ships = new Map() // shipId -> { group, dims, fire }
    this.wakes = new Map() // torpedoId -> TorpedoWake
    this.waveKey = ''
    this.waves = null
    this.info = { waterLevel: 0, cameraHeight: 0 }
  }

  init() {
    const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    this.maxPixelRatio = Math.min(window.devicePixelRatio || 1, 1.5)
    r.setPixelRatio(this.maxPixelRatio * this.renderScale.scale)
    r.outputColorSpace = THREE.SRGBColorSpace
    r.toneMapping = THREE.NoToneMapping
    r.domElement.style.display = 'block'
    this.renderer = r

    const scene = (this.scene = new THREE.Scene())
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.5, 60000)
    this.camera.rotation.order = 'YXZ'

    this.sky = createSky()
    scene.add(this.sky.mesh, this.sky.stars)
    this.ocean = createOcean()
    scene.add(this.ocean.mesh)
    this.ownBoat = buildOwnUboatModel()
    this.ownBoat.group.visible = false
    scene.add(this.ownBoat.group)
    this.ownBoatWake = new ShipWake(scene, { length: 67, beam: 6.2 })
    this.ownBoatWake.group.visible = false
    this._boatEuler = new THREE.Euler(0, 0, 0, 'YXZ')
    this._lookEuler = new THREE.Euler(0, 0, 0, 'YXZ')
    this._boatQuat = new THREE.Quaternion()
    this._lookQuat = new THREE.Quaternion()
    this._camOffset = new THREE.Vector3()
    this.coast = new CoastTerrain(scene)

    this.sun = new THREE.DirectionalLight(0xffffff, 2)
    scene.add(this.sun, this.sun.target)
    this.hemi = new THREE.HemisphereLight(0xbfd4e6, 0x1a2630, 0.8)
    scene.add(this.hemi)
    scene.fog = new THREE.Fog(0x888888, 200, 20000)

    this.effects = new EffectsManager(scene)
    on('explosion', ({ lat, lon, big }) => this.effects.explosion(lat, lon, { big }))
    on('dud', ({ lat, lon }) => this.effects.explosion(lat, lon, { dud: true }))
    // Flache Wasserbomben werfen eine Wassersäule, tiefe nur einen Schwall
    on('depthCharge', ({ lat, lon, depth }) => depth < 120 && this.effects.explosion(lat, lon, { water: Math.max(0.25, 1 - depth / 120) }))
    on('shellSplash', ({ lat, lon }) => this.effects.explosion(lat, lon, { water: 0.18 }))
    on('shellHit', ({ lat, lon }) => this.effects.explosion(lat, lon, { dud: true }))
    // Deckgeschütz: Mündungsfeuer vor dem Visier in Schussrichtung, Aufschlag am Ziel
    on('deckGunFire', ({ lat, lon, bearing }) => {
      const m = movePosition(lat, lon, bearing, 25 / METERS_PER_NM)
      this.effects.explosion(m.lat, m.lon, { kind: 'muzzle' })
    })
    on('shellImpact', ({ lat, lon, hit }) => this.effects.explosion(lat, lon, hit ? { kind: 'shell' } : { water: 0.2 }))
  }

  /**
   * @param {HTMLElement} container
   * @param {object} store Pinia-Store
   * @param {() => object} getView liefert Kameraparameter je Frame
   * @param {(info: object) => void} [onFrame]
   */
  attach(container, store, getView, onFrame) {
    if (!this.renderer) this.init()
    this.detach()
    this.container = container
    this.store = store
    this.getView = getView
    this.onFrame = onFrame
    container.appendChild(this.renderer.domElement)
    this.resizeObs = new ResizeObserver(() => this.resize())
    this.resizeObs.observe(container)
    this.resize()
    this.lastTs = performance.now()
    this.renderScale.resetMeasurements()
    let measure = false
    const loop = (ts) => {
      this.raf = requestAnimationFrame(loop)
      const elapsedMs = ts - this.lastTs
      this.lastTs = ts
      if (document.hidden || !container.clientWidth || !container.clientHeight) {
        this.renderScale.resetMeasurements()
        measure = false
      } else {
        const scale = measure && elapsedMs < 500 ? this.renderScale.sample(elapsedMs) : null
        if (scale !== null) this.renderer.setPixelRatio(this.maxPixelRatio * scale)
        measure = true
      }
      this.frame(Math.min(0.1, elapsedMs / 1000))
    }
    this.raf = requestAnimationFrame(loop)
  }

  detach(container) {
    if (container && container !== this.container) return
    cancelAnimationFrame(this.raf)
    this.resizeObs?.disconnect()
    if (this.renderer?.domElement.parentNode) this.renderer.domElement.parentNode.removeChild(this.renderer.domElement)
    this.container = null
  }

  resize() {
    const el = this.container
    if (!el || el.clientWidth < 1 || el.clientHeight < 1) return
    this.renderer.setSize(el.clientWidth, el.clientHeight)
    this.camera.aspect = el.clientWidth / el.clientHeight
  }

  /** lat/lon → lokale Szenenkoordinaten um das eigene Boot (x = Ost, z = −Nord). */
  toLocal(lat, lon) {
    const o = this.origin
    return {
      x: (lon - o.lon) * M_PER_DEG * Math.cos(o.lat * DEG),
      z: -(lat - o.lat) * M_PER_DEG,
    }
  }

  frame(dt) {
    const store = this.store
    if (!store || !this.container || this.container.clientWidth < 1) return
    const view = this.getView()
    const u = store.uboat
    const scale = store.campaign.timeScale
    this.time = (this.time + dt * (scale > 0 ? 1 : 0)) % 100000
    this.origin = { lat: u.lat, lon: u.lon }

    // --- Wellen ---------------------------------------------------------
    const w = store.weather
    const key = `${Math.round(w.windDirection)}|${w.waveHeightMeters.toFixed(1)}`
    if (key !== this.waveKey) {
      this.waves = waveParams(w.windDirection, w.waveHeightMeters)
      setOceanWaves(this.ocean.uniforms, this.waves)
      this.waveKey = key
    }
    const worldEast = (((u.lon - REF.lon) * M_PER_DEG * Math.cos(REF.lat * DEG)) % PERIOD + PERIOD) % PERIOD
    const worldNorth = (((u.lat - REF.lat) * M_PER_DEG) % PERIOD + PERIOD) % PERIOD
    const windTowardRad = ((w.windDirection + 180) * DEG)
    const windDirE = Math.sin(windTowardRad)
    const windDirN = Math.cos(windTowardRad)
    const windSpeedMs = (w.windSpeedKnots ?? 12) * 0.5144
    const windX = windDirE * windSpeedMs
    const windZ = -windDirN * windSpeedMs // 3D-Szene: +z = Süd, −z = Nord
    const cloudCover = w.cloudCover ?? Math.min(0.85, 0.35 + (w.fogDensity ?? 0.15) * 0.8)

    const ou = this.ocean.uniforms
    ou.uTime.value = this.time
    ou.uOffset.value.set(worldEast, worldNorth)
    ou.uFoam.value = Math.min(1, Math.max(0.08, (w.windSpeedKnots - 7) / 21))
    ou.uWindDir.value.set(windDirE, windDirN)
    const waveAt = (x, z) => waveHeightAt(this.waves, x + worldEast, -z + worldNorth, this.time)

    // --- Kamera & eigenes Boot ------------------------------------------
    const cam = this.camera
    const water = waveAt(0, 0)
    const showOwnBoat = view.optic === 'bridge' || view.optic === 'gun'
    let camY = view.height
    if (view.bob) {
      // Boot hebt und senkt sich mit der See, stampft und rollt.
      const slope = waveSlopeAt(this.waves, worldEast, worldNorth, this.time)
      const h = u.heading * DEG
      const along = Math.atan(slope.sx * Math.sin(h) + slope.sy * Math.cos(h)) * 0.6
      const across = Math.atan(slope.sx * Math.cos(h) - slope.sy * Math.sin(h)) * 0.6
      const heave = water * 0.7

      this._boatEuler.set(along, -h, across, 'YXZ')
      this._boatQuat.setFromEuler(this._boatEuler)
      if (this.ownBoat) {
        this.ownBoat.group.visible = showOwnBoat
        if (showOwnBoat) {
          this.ownBoat.group.position.set(0, heave, 0)
          this.ownBoat.group.quaternion.copy(this._boatQuat)
          this.ownBoat.update({ gunYaw: store.optics.gunYaw ?? 0, mode: view.optic })
        }
      }

      const anchor = view.optic === 'gun' ? OWN_UBOAT.gunCam : view.optic === 'bridge' ? OWN_UBOAT.bridgeCam : null
      if (anchor) {
        this._camOffset.set(anchor.x, view.height, anchor.z).applyQuaternion(this._boatQuat)
        cam.position.set(this._camOffset.x, heave + this._camOffset.y, this._camOffset.z)
        this._lookEuler.set((view.pitch ?? 0) * DEG, -(view.yawRel ?? 0) * DEG, 0, 'YXZ')
        this._lookQuat.setFromEuler(this._lookEuler)
        cam.quaternion.copy(this._boatQuat).multiply(this._lookQuat)
        camY = cam.position.y
      } else {
        const rel = (view.yawRel ?? 0) * DEG
        camY += heave
        const wavePitch = along * Math.cos(rel) + across * Math.sin(rel)
        const roll = across * Math.cos(rel) - along * Math.sin(rel)
        cam.position.set(0, camY, 0)
        cam.rotation.set((view.pitch ?? 0) * DEG + wavePitch, -view.yaw * DEG, roll)
      }
    } else {
      if (this.ownBoat) this.ownBoat.group.visible = false
      cam.position.set(0, camY, 0)
      cam.rotation.set((view.pitch ?? 0) * DEG, -view.yaw * DEG, 0)
    }
    const span = view.span ?? this.container.clientWidth
    const tanH = Math.tan((view.fov * DEG) / 2)
    cam.fov = (2 * Math.atan(tanH * (this.container.clientHeight / span))) / DEG
    cam.updateProjectionMatrix()
    this.info.waterLevel = water
    this.info.cameraHeight = camY

    // --- Licht, Himmel, Mond, Nebel -------------------------------------
    const sp = sunPosition(store.campaign.worldTimeMs, u.lat, u.lon)
    const el = sp.elevation * DEG
    const az = sp.azimuth * DEG
    const sunDir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el))
    const mp = moonPosition(store.campaign.worldTimeMs, u.lat, u.lon)
    const mel = Math.max(4, mp.elevation) * DEG
    const maz = mp.azimuth * DEG
    const moonDir = new THREE.Vector3(Math.sin(maz) * Math.cos(mel), Math.sin(mel), -Math.cos(maz) * Math.cos(mel))

    const colors = skyColors(sp.elevation, w.fogDensity, cloudCover)
    const nightWeight = Math.max(0, 1 - colors.daylight * 2.2)
    const moonClear = (1 - w.fogDensity * 0.85) * (1 - cloudCover * 0.5)
    const moonVis = nightWeight * (mp.elevation > 0 ? Math.max(0.25, mp.illumination) : 0) * moonClear

    const su = this.sky.uniforms
    su.uZenith.value.copy(colors.zenith)
    su.uHorizon.value.copy(colors.horizon)
    su.uFogColor.value.copy(colors.fog)
    su.uFog.value = w.fogDensity
    su.uCloudCover.value = cloudCover
    su.uTime.value = this.time
    su.uWindDir.value.set(windDirE, windDirN)
    su.uSunDir.value.copy(sunDir)
    su.uSunVisible.value = sp.elevation > -1 ? 1 : 0
    su.uMoonDir.value.copy(moonDir)
    su.uMoonVisible.value = moonVis
    this.sky.starMaterial.opacity = Math.max(0, 1 - colors.daylight * 3) * (1 - w.fogDensity) * (1 - cloudCover * 0.82)

    const visibility = Math.max(400, view.visibilityMeters)
    this.scene.fog.color.copy(colors.fog)
    this.scene.fog.near = Math.min(visibility * 0.15, 1500)
    this.scene.fog.far = visibility
    ou.uFogColor.value.copy(colors.fog)
    ou.uFogNear.value = this.scene.fog.near
    ou.uFogFar.value = visibility * 1.1
    ou.uSkyZenith.value.copy(colors.zenith)
    ou.uSkyHorizon.value.copy(colors.horizon)
    ou.uSunDir.value.copy(sunDir)
    ou.uDaylight.value = colors.daylight
    ou.uSunStrength.value = sp.elevation > 0 ? (1 - w.fogDensity) * (1 - cloudCover * 0.55) : 0
    ou.uMoonDir.value.copy(moonDir)
    ou.uMoonStrength.value = moonVis

    if (sp.elevation > -2) {
      this.sun.position.copy(sunDir).multiplyScalar(1000)
      this.sun.color.setHSL(0.1, 0.58, 0.6 + 0.35 * Math.min(1, sp.elevation / 20))
      this.sun.intensity = 2.6 * colors.daylight * (1 - w.fogDensity * 0.45) * (1 - cloudCover * 0.35)
    } else {
      // Mondlicht aus tatsächlicher Mondrichtung für realistische Nacht-Schattierungen
      this.sun.position.copy(moonDir).multiplyScalar(1000)
      this.sun.color.set(0x9ab5dc)
      this.sun.intensity = 0.24 + 0.34 * moonVis
    }
    this.hemi.intensity = 0.22 + 0.14 * moonVis + 0.95 * colors.daylight
    this.hemi.color.copy(colors.horizon).lerp(new THREE.Color(0xffffff), 0.3)

    // Eigenes Kielwasser & Bugwelle an der Oberfläche (auf Brücke / Geschütz sichtbar)
    this.ownBoatWake?.update(dt, {
      x: 0,
      z: 0,
      courseDeg: u.heading,
      speedKnots: u.speedKnots,
      daylight: Math.max(colors.daylight, moonVis * 0.45),
      waterY: water * 0.45,
      visible: showOwnBoat && u.depthMeters <= 2,
    })

    // --- Küste / Land ----------------------------------------------------
    this.coast.update(u.lat, u.lon, (lat, lon) => this.toLocal(lat, lon))

    // --- Schiffe ---------------------------------------------------------
    const seen = new Set()
    for (const { ship, pose } of allShips(store)) {
      if (distanceNm(u.lat, u.lon, pose.lat, pose.lon) * METERS_PER_NM > RENDER_RADIUS_M) continue
      seen.add(ship.id)
      let rec = this.ships.get(ship.id)
      if (!rec) {
        const dims = shipDimensions(ship)
        const group = buildShipModel(dims)
        this.scene.add(group)
        const smoke = new FunnelSmoke(group.userData.funnels)
        group.add(smoke.group)
        const wake = new ShipWake(this.scene, dims)
        let h = 0
        for (const ch of ship.id) h += ch.charCodeAt(0)
        rec = { group, dims, fire: null, smoke, wake, sinkFoam: null, rollSign: h % 2 ? 1 : -1, phase: h }
        this.ships.set(ship.id, rec)
      }
      const p = this.toLocal(pose.lat, pose.lon)
      const g = rec.group
      const heave = waveAt(p.x, p.z) * (30 / (rec.dims.length + 30))
      const slope = waveSlopeAt(this.waves, p.x + worldEast, -p.z + worldNorth, this.time)
      const h = pose.course * DEG
      const damp = 40 / (rec.dims.length + 40)
      const along = (slope.sx * Math.sin(h) + slope.sy * Math.cos(h)) * damp
      const across = (slope.sx * Math.cos(h) - slope.sy * Math.sin(h)) * damp
      g.position.set(p.x, heave, p.z)
      let pitchShip = Math.atan(along)
      let rollShip = Math.atan(across)
      if (ship.state === 'sinking' || ship.state === 'damaged') {
        const prog = ship.state === 'sinking' ? ship.sinkProgress : Math.min(0.22, (ship.damage ?? 0) * 0.16)
        const depth = rec.dims.draft + rec.dims.freeboard + rec.dims.mastHeight * 0.65
        // Beschleunigtes Absacken im Endstadium + ausgeprägte Schlagseite und Bug-/Heck-Trimm
        g.position.y -= Math.pow(prog, 1.45) * depth
        const listCurve = ship.state === 'sinking' ? Math.sin(Math.min(1, prog * 1.15) * Math.PI * 0.5) * 0.72 : prog * 0.55
        rollShip += rec.rollSign * listCurve
        pitchShip -= Math.pow(prog, 1.25) * (rec.phase % 3 === 0 ? -0.44 : 0.36)
      }
      g.rotation.set(0, 0, 0)
      g.rotation.order = 'YXZ'
      g.rotation.y = -pose.course * DEG
      g.rotation.x = -pitchShip
      g.rotation.z = rollShip

      // Bugwelle & Kielwasser
      const wakeDaylight = Math.max(colors.daylight, moonVis * 0.45)
      rec.wake.update(dt, {
        x: p.x,
        z: p.z,
        courseDeg: pose.course,
        speedKnots: ship.state === 'sinking' ? 0 : (pose.speed ?? 0),
        daylight: wakeDaylight,
        waterY: heave * 0.5,
        visible: ship.state !== 'sinking',
      })

      // Aufschäumendes Wasser / Luftblasen beim Sinken
      if (ship.state === 'sinking' && (ship.sinkProgress ?? 0) > 0.02) {
        if (!rec.sinkFoam) rec.sinkFoam = new SinkingFoam(this.scene, rec.dims.length, rec.dims.beam)
        rec.sinkFoam.update(dt, {
          x: p.x,
          z: p.z,
          courseDeg: pose.course,
          progress: ship.sinkProgress,
          daylight: wakeDaylight,
          waterY: heave * 0.4,
        })
      } else if (rec.sinkFoam) {
        rec.sinkFoam.dispose()
        rec.sinkFoam = null
      }

      // Schornstein-Rauchfahne (scheinbarer Wind im Schiffskoordinatensystem: +x = Stb, +z = achtern)
      const shipSpeedMs = (pose.speed ?? 0) * 0.5144
      const relWindX = windX - Math.sin(h) * shipSpeedMs
      const relWindZ = windZ + Math.cos(h) * shipSpeedMs
      const cosH = Math.cos(h)
      const sinH = Math.sin(h)
      const localDriftX = (relWindX * cosH + relWindZ * sinH) * 0.55
      const localDriftZ = (-relWindX * sinH + relWindZ * cosH) * 0.55
      const smokeIntensity =
        ship.state === 'sinking'
          ? Math.max(0, 0.35 * (1 - (ship.sinkProgress ?? 0) * 2.5))
          : Math.min(1, (pose.speed ?? 0) / 10) * (0.45 + 0.55 * Math.max(colors.daylight, 0.25))
      rec.smoke.update(dt, localDriftX, localDriftZ, smokeIntensity)

      // Feuer & Brandrauch
      const burning = ship.fire && ship.state !== 'formation' && (ship.sinkProgress ?? 0) < 0.85
      if (burning && !rec.fire) {
        rec.fire = new ShipFire()
        g.add(rec.fire.group)
      } else if (!burning && rec.fire) {
        rec.fire.dispose()
        rec.fire = null
      }
      if (rec.fire) {
        rec.fire.group.position.set(0, rec.dims.freeboard, 0)
        rec.fire.update(dt, rec.dims.length, localDriftX * 0.4, localDriftZ * 0.4)
      }
    }
    for (const [id, rec] of this.ships) {
      if (!seen.has(id)) {
        rec.fire?.dispose()
        rec.smoke?.dispose()
        rec.wake?.dispose()
        rec.sinkFoam?.dispose()
        this.scene.remove(rec.group)
        disposeShipModel(rec.group)
        this.ships.delete(id)
      }
    }

    // --- Torpedobahnen ---------------------------------------------------
    const running = new Set()
    for (const t of store.entities) {
      if (t.kind !== 'torpedo') continue
      running.add(t.id)
      if (!t.wake) continue
      let wake = this.wakes.get(t.id)
      if (!wake) {
        wake = new TorpedoWake(this.scene)
        this.wakes.set(t.id, wake)
      }
      const last = wake.points[wake.points.length - 1]
      if (!last || distanceNm(last.lat, last.lon, t.lat, t.lon) * METERS_PER_NM > 12) wake.addPoint(t.lat, t.lon)
    }
    for (const [id, wake] of this.wakes) {
      if (!running.has(id)) wake.finished = true
      const alive = wake.update(dt, (lat, lon) => this.toLocal(lat, lon))
      if (!alive) {
        wake.dispose()
        this.wakes.delete(id)
      }
    }

    this.effects.update(dt, (lat, lon) => this.toLocal(lat, lon), windX * 0.45, windZ * 0.45)

    // --- Rendern ---------------------------------------------------------
    const r = this.renderer
    r.render(this.scene, cam)
    if (view.stadimeterAngle) {
      // Stadimeter-Doppelbild: zweites, um θ angehobenes Bild halbtransparent darüberlegen.
      // Steht die Wasserlinie des Doppelbilds auf der Mastspitze, entspricht θ der Winkelhöhe des Mastes.
      const ghost = this.ghost ?? this.createGhost()
      r.getDrawingBufferSize(ghost.size)
      if (ghost.rt.width !== ghost.size.x || ghost.rt.height !== ghost.size.y) ghost.rt.setSize(ghost.size.x, ghost.size.y)
      const baseX = cam.rotation.x
      cam.rotation.x = baseX - view.stadimeterAngle * DEG
      r.setRenderTarget(ghost.rt)
      r.render(this.scene, cam)
      r.setRenderTarget(null)
      cam.rotation.x = baseX
      r.autoClear = false
      r.render(ghost.scene, ghost.camera)
      r.autoClear = true
    }
    this.onFrame?.(this.info)
  }
}

ThreeSceneManager.prototype.createGhost = function createGhost() {
  const rt = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: true })
  const material = new THREE.MeshBasicMaterial({ map: rt.texture, transparent: true, opacity: 0.5, depthTest: false, depthWrite: false })
  material.color.setRGB(1.0, 0.93, 0.8) // leicht getönt, damit das Doppelbild unterscheidbar bleibt
  const scene = new THREE.Scene()
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material))
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  this.ghost = { rt, scene, camera, size: new THREE.Vector2() }
  return this.ghost
}

export const sceneManager = new ThreeSceneManager()
