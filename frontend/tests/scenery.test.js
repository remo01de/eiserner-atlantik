import { describe, expect, it } from 'vitest'
import { createOcean } from '../src/engine/three/ocean.js'
import { createSky } from '../src/engine/three/sky.js'
import { AdaptiveRenderScale } from '../src/engine/three/renderScale.js'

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
