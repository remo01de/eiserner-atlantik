// Prozedurale 3D-Küste aus den echten Natural-Earth-Landpolygonen (coastline.js).
// Wird nur aufgebaut, wenn sich das Boot innerhalb von ~26 sm vor einer Küste befindet;
// zwischen Rebuilds wird das Mesh kostengünstig per Position verschoben.
import * as THREE from 'three'
import { DEG, METERS_PER_NM, NM_PER_DEG_LAT, distanceNm } from '../../utils/geo.js'
import { distanceToCoastNm, isLand } from '../../data/coastline.js'

const M_PER_DEG = METERS_PER_NM * NM_PER_DEG_LAT
const COAST_CHECK_NM = 26
const REBUILD_STEP_NM = 0.6
const SECTORS = 240 // 1,5°-Auflösung am Horizont
const MAX_RADIUS_M = 42000

const RADII = (() => {
  const out = []
  let r = 120
  while (r < MAX_RADIUS_M) {
    out.push(r)
    r *= 1.135
  }
  out.push(MAX_RADIUS_M)
  return out
})()

// Deterministisches mehrstufiges Geländerauschen in Weltkoordinaten (lat/lon),
// damit Klippen und Hügel beim Neuaufbau der Geometrie nicht „wandern“.
function terrainNoise(lat, lon) {
  const a = Math.sin(lat * 42.7 + lon * 31.3) * Math.cos(lon * 53.1 - lat * 19.4)
  const b = Math.sin(lat * 117.3 - lon * 89.7) * 0.5
  const c = Math.cos(lat * 263.1 + lon * 211.9) * 0.25
  return Math.max(0, Math.min(1, 0.5 + (a * 0.65 + b * 0.55 + c * 0.4) * 0.55))
}

function vertexColor(y, n) {
  // Nordatlantik-Farbpalette: nasser Uferfels, Granitklippen, gedämpfte Küstenheide, dunkle Höhen
  if (y <= 3.5) return [0.39 + n * 0.08, 0.4 + n * 0.07, 0.37 + n * 0.06]
  if (y <= 26) return [0.3 + n * 0.09, 0.32 + n * 0.08, 0.29 + n * 0.07]
  if (y <= 82) return [0.22 + n * 0.08, 0.29 + n * 0.09, 0.21 + n * 0.06]
  return [0.28 + n * 0.09, 0.3 + n * 0.08, 0.31 + n * 0.08]
}

export class CoastTerrain {
  constructor(scene) {
    this.scene = scene
    this.anchor = null
    this.hasLand = false
    this.material = new THREE.MeshLambertMaterial({
      vertexColors: true,
      fog: true,
    })
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material)
    this.mesh.visible = false
    this.mesh.frustumCulled = false
    scene.add(this.mesh)
  }

  /**
   * Aktualisiert Position oder baut das Küsten-Mesh bei Bedarf neu auf.
   * @param {number} lat Aktuelle Bootsbreite
   * @param {number} lon Aktuelle Bootslänge
   * @param {(lat: number, lon: number) => { x: number, z: number }} toLocal
   */
  update(lat, lon, toLocal) {
    const needsRebuild =
      !this.anchor || distanceNm(lat, lon, this.anchor.lat, this.anchor.lon) > REBUILD_STEP_NM

    if (needsRebuild) {
      this.anchor = { lat, lon }
      const dCoast = distanceToCoastNm(lat, lon, COAST_CHECK_NM)
      if (dCoast > COAST_CHECK_NM) {
        this.hasLand = false
        this.mesh.visible = false
      } else {
        this._rebuild(lat, lon)
      }
    }

    if (this.hasLand && this.anchor) {
      const p = toLocal(this.anchor.lat, this.anchor.lon)
      this.mesh.position.set(p.x, 0, p.z)
      this.mesh.visible = true
    } else {
      this.mesh.visible = false
    }
  }

  _rebuild(lat0, lon0) {
    const rings = RADII.length
    const total = rings * SECTORS
    const cosLat = Math.max(0.15, Math.cos(lat0 * DEG))
    const invLonScale = 1 / (M_PER_DEG * cosLat)
    const invLatScale = 1 / M_PER_DEG

    const land = new Uint8Array(total)
    const xs = new Float32Array(total)
    const zs = new Float32Array(total)
    const lats = new Float32Array(total)
    const lons = new Float32Array(total)

    let anyLand = false
    for (let rIdx = 0; rIdx < rings; rIdx++) {
      const r = RADII[rIdx]
      const row = rIdx * SECTORS
      for (let s = 0; s < SECTORS; s++) {
        const az = (s / SECTORS) * Math.PI * 2
        const x = Math.sin(az) * r
        const z = -Math.cos(az) * r
        const vLat = lat0 - z * invLatScale
        const vLon = lon0 + x * invLonScale
        const idx = row + s
        xs[idx] = x
        zs[idx] = z
        lats[idx] = vLat
        lons[idx] = vLon
        if (isLand(vLat, vLon)) {
          land[idx] = 1
          anyLand = true
        }
      }
    }

    if (!anyLand) {
      this.hasLand = false
      this.mesh.visible = false
      return
    }

    // 2-Pass-Inlandtiefe: bestimmt Uferlinie (1), Klippe (2) und Hinterland (3)
    const depth1 = new Uint8Array(total)
    for (let r = 0; r < rings; r++) {
      const row = r * SECTORS
      for (let s = 0; s < SECTORS; s++) {
        const idx = row + s
        if (!land[idx]) continue
        const sPrev = (s + SECTORS - 1) % SECTORS
        const sNext = (s + 1) % SECTORS
        const allNeighborsLand =
          r > 0 &&
          r < rings - 1 &&
          land[idx - SECTORS] &&
          land[idx + SECTORS] &&
          land[row + sPrev] &&
          land[row + sNext]
        depth1[idx] = allNeighborsLand ? 2 : 1
      }
    }
    const inland = new Uint8Array(total)
    for (let r = 0; r < rings; r++) {
      const row = r * SECTORS
      for (let s = 0; s < SECTORS; s++) {
        const idx = row + s
        if (depth1[idx] < 2) {
          inland[idx] = depth1[idx]
          continue
        }
        const sPrev = (s + SECTORS - 1) % SECTORS
        const sNext = (s + 1) % SECTORS
        const deepInland =
          r > 1 &&
          r < rings - 2 &&
          depth1[idx - SECTORS] >= 2 &&
          depth1[idx + SECTORS] >= 2 &&
          depth1[row + sPrev] >= 2 &&
          depth1[row + sNext] >= 2
        inland[idx] = deepInland ? 3 : 2
      }
    }

    // Höhen & Farben je Vertex berechnen (nur aktive Land- und Rand-Wasser-Vertizes werden ausgegeben)
    const ys = new Float32Array(total)
    const noises = new Float32Array(total)
    // Schottland / Irland / Island / Norwegen sind gebirgiger als die Bretagne
    const latRelief = 1 + Math.max(0, Math.min(1, (lat0 - 48) / 14)) * 0.85

    for (let i = 0; i < total; i++) {
      if (!land[i]) {
        ys[i] = -6
        continue
      }
      const n = terrainNoise(lats[i], lons[i])
      noises[i] = n
      if (inland[i] === 1) {
        ys[i] = 6 + n * 16 * latRelief
      } else if (inland[i] === 2) {
        ys[i] = (24 + n * 38) * latRelief
      } else {
        ys[i] = (46 + n * 82) * latRelief
      }
    }

    const remap = new Int32Array(total).fill(-1)
    const positions = []
    const colors = []
    const indices = []
    let vertCount = 0

    const emitVertex = (idx) => {
      let out = remap[idx]
      if (out >= 0) return out
      out = vertCount++
      remap[idx] = out
      const y = ys[idx]
      positions.push(xs[idx], y, zs[idx])
      const [cr, cg, cb] = vertexColor(y, noises[idx])
      colors.push(cr, cg, cb)
      return out
    }

    for (let r = 0; r < rings - 1; r++) {
      const row0 = r * SECTORS
      const row1 = (r + 1) * SECTORS
      for (let s = 0; s < SECTORS; s++) {
        const sNext = (s + 1) % SECTORS
        const a = row0 + s
        const b = row0 + sNext
        const c = row1 + s
        const d = row1 + sNext
        if (!land[a] && !land[b] && !land[c] && !land[d]) continue
        const ia = emitVertex(a)
        const ib = emitVertex(b)
        const ic = emitVertex(c)
        const id = emitVertex(d)
        indices.push(ia, ib, ic, ib, id, ic)
      }
    }

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geo.setIndex(indices)
    geo.computeVertexNormals()

    this.mesh.geometry.dispose()
    this.mesh.geometry = geo
    this.hasLand = indices.length > 0
  }

  dispose() {
    this.scene.remove(this.mesh)
    this.mesh.geometry.dispose()
    this.material.dispose()
  }
}
