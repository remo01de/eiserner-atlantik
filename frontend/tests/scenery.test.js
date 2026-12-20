import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { createOcean } from '../src/engine/three/ocean.js'
import { createSky, skyColors } from '../src/engine/three/sky.js'
import { buildOwnUboatModel, OWN_UBOAT } from '../src/engine/three/uboatModel.js'
import { buildShipModel, disposeShipModel } from '../src/engine/three/shipModels.js'
import { AdaptiveRenderScale } from '../src/engine/three/renderScale.js'
import { moonPosition } from '../src/utils/astro.js'

describe('3D-Landschaft', () => {
  it('behält das dichte Wellengitter bis 3500 m und schließt es mit einem Horizont-Ring ab', () => {
    const { mesh } = createOcean()
    const { geometry } = mesh
    try {
      const p = geometry.getAttribute('position')
      const radii = Array.from({ length: (p.count - 1) / 160 }, (_, ring) => p.getX(1 + ring * 160))
      expect(radii.slice(0, 3)).toEqual([1.2, 1.254, 1.31043].map(Math.fround))
      expect(radii.slice(-2)).toEqual([3500, 45000])
      expect(radii.every((r, i) => i === 0 || r > radii[i - 1])).toBe(true)
      expect(geometry.index.count / 3).toBeLessThan(60000)
    } finally {
      geometry.dispose()
      mesh.material.dispose()
    }
  })

  it('zeichnet den Himmel tiefengeprüft nach normalen undurchsichtigen Objekten', () => {
    const { mesh, stars } = createSky()
    try {
      expect(mesh.renderOrder).toBeGreaterThan(0)
      expect(mesh.material.depthTest).toBe(true)
      expect(mesh.material.depthWrite).toBe(false)
      expect(mesh.material.transparent).toBe(false)
      expect(mesh.material.vertexShader).toContain('gl_Position.w * 0.999999')
    } finally {
      mesh.geometry.dispose()
      mesh.material.dispose()
      stars.geometry.dispose()
      stars.material.dispose()
    }
  })
})

describe('Adaptive 3D-Auflösung', () => {
  it('ignoriert einen einzelnen Ausreißer und ändert die Auflösung erst bei anhaltender Last', () => {
    const quality = new AdaptiveRenderScale()
    for (let i = 0; i < 30; i++) expect(quality.sample(16)).toBeNull()
    expect(quality.sample(100)).toBeNull()
    for (let i = 0; i < 30; i++) expect(quality.sample(16)).toBeNull()
    expect(quality.scale).toBe(1)
    for (let i = 0; i < 25; i++) quality.sample(45)
    expect(quality.scale).toBe(0.85)
    for (let i = 0; i < 30; i++) quality.sample(45)
    expect(quality.scale).toBe(0.7)
  })

  it('hebt die Auflösung erst nach stabilen schnellen Frames schrittweise an', () => {
    const quality = new AdaptiveRenderScale()
    for (let i = 0; i < 30; i++) quality.sample(45)
    expect(quality.scale).toBe(0.7)
    quality.resetMeasurements()
    for (let i = 0; i < 149; i++) expect(quality.sample(16)).toBeNull()
    expect(quality.sample(16)).toBe(0.85)
    for (let i = 0; i < 149; i++) expect(quality.sample(16)).toBeNull()
    expect(quality.sample(16)).toBe(1)
  })
})

describe('Eigenes Typ-VII-C-Modell (Brücke & Deckgeschütz)', () => {
  it('erstreckt sich vor und hinter der Brücke und stellt den Turm achteraus vor das Deckgeschütz', () => {
    const uboat = buildOwnUboatModel()
    try {
      uboat.group.updateMatrixWorld(true)
      const box = new THREE.Box3().setFromObject(uboat.group)
      // Vorschiff (Bug) liegt deutlich vor der Brücke (−z), Achterschiff (Heck) deutlich dahinter (+z)
      expect(box.min.z).toBeLessThan(OWN_UBOAT.bridgeCam.z - 20)
      expect(box.max.z).toBeGreaterThan(OWN_UBOAT.bridgeCam.z + 30)

      // Turm ragt deutlich über die Geschütz-Augenhöhe hinaus und liegt hinter dem Geschütz
      const tower = uboat.group.getObjectByName('conningTower')
      expect(tower).toBeTruthy()
      const towerBox = new THREE.Box3().setFromObject(tower)
      expect(towerBox.min.z).toBeGreaterThan(OWN_UBOAT.gunCam.z + 5)
      expect(towerBox.max.y).toBeGreaterThan(OWN_UBOAT.gunCam.y + 3)

      // Geschütz-Ausrichtung & Nahbereichs-Ausblendung
      uboat.update({ gunYaw: 90, mode: 'gun' })
      expect(uboat.gunGroup.rotation.y).toBeCloseTo(-Math.PI / 2, 5)
      expect(uboat.gunBreech.visible).toBe(false)
      uboat.update({ gunYaw: 0, mode: 'bridge' })
      expect(uboat.gunBreech.visible).toBe(true)
    } finally {
      uboat.dispose()
    }
  })
})

describe('P2 Atmosphäre, Mondlicht und Schiffsmodelle', () => {
  it('berechnet Mondposition und stellt Mond-/Wolken-Uniforms im Ozean- und Himmel-Shader bereit', () => {
    const moon = moonPosition(Date.parse('1941-09-06T01:00:00Z'), 51.2, -14.5)
    expect(moon.illumination).toBeGreaterThan(0.9)
    expect(moon.azimuth).toBeGreaterThanOrEqual(0)
    expect(moon.azimuth).toBeLessThan(360)

    const ocean = createOcean()
    const sky = createSky()
    try {
      expect(ocean.uniforms.uMoonDir).toBeDefined()
      expect(ocean.uniforms.uMoonStrength).toBeDefined()
      expect(ocean.uniforms.uWindDir).toBeDefined()
      expect(sky.uniforms.uCloudCover).toBeDefined()
      expect(sky.uniforms.uMoonVisible).toBeDefined()
      expect(sky.uniforms.uTime).toBeDefined()
      const clear = skyColors(25, 0.1, 0.1)
      const storm = skyColors(25, 0.1, 0.95)
      expect(storm.zenith.b).toBeLessThan(clear.zenith.b)
    } finally {
      ocean.mesh.geometry.dispose()
      ocean.mesh.material.dispose()
      sky.mesh.geometry.dispose()
      sky.mesh.material.dispose()
      sky.stars.geometry.dispose()
      sky.stars.material.dispose()
    }
  })

  it('liefert Schornstein-Positionen für Rauchfahnen an allen Schiffsmodellen', () => {
    const cases = [
      { model: 'freighter', expected: 1 },
      { model: 'tanker', expected: 1 },
      { model: 'corvette', expected: 1 },
      { model: 'destroyer', expected: 2 },
    ]
    for (const c of cases) {
      const g = buildShipModel({
        model: c.model,
        length: 110,
        beam: 15,
        draft: 6,
        freeboard: 5,
        mastHeight: 28,
      })
      try {
        expect(g.userData.funnels).toHaveLength(c.expected)
        expect(g.userData.funnels[0].y).toBeGreaterThan(5)
      } finally {
        disposeShipModel(g)
      }
    }
  })
})
