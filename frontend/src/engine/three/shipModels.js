// Prozedurale Low-Poly-Schiffe. Bug zeigt nach −z, Wasserlinie bei y = 0.
import * as THREE from 'three'

const MAT = {
  hull: new THREE.MeshStandardMaterial({ color: '#30363b', roughness: 0.9, flatShading: true }),
  hullLight: new THREE.MeshStandardMaterial({ color: '#59616a', roughness: 0.9, flatShading: true }),
  hullRust: new THREE.MeshStandardMaterial({ color: '#3b3430', roughness: 0.92, flatShading: true }),
  boot: new THREE.MeshStandardMaterial({ color: '#4a2621', roughness: 0.95, flatShading: true }),
  super: new THREE.MeshStandardMaterial({ color: '#8b9096', roughness: 0.85, flatShading: true }),
  superCream: new THREE.MeshStandardMaterial({ color: '#9c988c', roughness: 0.85, flatShading: true }),
  window: new THREE.MeshStandardMaterial({ color: '#14191e', roughness: 0.4, metalness: 0.25 }),
  deck: new THREE.MeshStandardMaterial({ color: '#4d453c', roughness: 0.95, flatShading: true }),
  lifeboat: new THREE.MeshStandardMaterial({ color: '#c8c4b8', roughness: 0.85, flatShading: true }),
  funnel: new THREE.MeshStandardMaterial({ color: '#1d2124', roughness: 0.8, flatShading: true }),
  funnelBand: new THREE.MeshStandardMaterial({ color: '#8a5d36', roughness: 0.78, flatShading: true }),
  mast: new THREE.MeshStandardMaterial({ color: '#2b2f33', roughness: 0.8 }),
  navy: new THREE.MeshStandardMaterial({ color: '#76828c', roughness: 0.85, flatShading: true }),
  navyDark: new THREE.MeshStandardMaterial({ color: '#434c54', roughness: 0.85, flatShading: true }),
}

function hullShape(length, beam, bowFraction = 0.22, sternRound = 0.5) {
  const L = length / 2
  const B = beam / 2
  const s = new THREE.Shape()
  const bowStart = L - length * bowFraction
  s.moveTo(-B, -L + beam * sternRound)
  s.quadraticCurveTo(-B, -L, 0, -L)
  s.quadraticCurveTo(B, -L, B, -L + beam * sternRound)
  s.lineTo(B, bowStart)
  s.quadraticCurveTo(B * 0.95, L - length * 0.06, 0, L)
  s.quadraticCurveTo(-B * 0.95, L - length * 0.06, -B, bowStart)
  s.closePath()
  return s
}

function hull(group, dims, { color = MAT.hull, bowFraction, sternRound } = {}) {
  const shape = hullShape(dims.length, dims.beam, bowFraction, sternRound)
  const height = dims.draft + dims.freeboard
  const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: 6 })
  geo.rotateX(-Math.PI / 2)
  geo.translate(0, -dims.draft, 0)
  const mesh = new THREE.Mesh(geo, color)
  group.add(mesh)
  // Wasserpass (rotbraunes Unterwasserschiff, knapp über der Wasserlinie sichtbar)
  const bootGeo = new THREE.ExtrudeGeometry(hullShape(dims.length * 1.002, dims.beam * 1.01, bowFraction, sternRound), {
    depth: 0.6, bevelEnabled: false, curveSegments: 6,
  })
  bootGeo.rotateX(-Math.PI / 2)
  bootGeo.translate(0, -0.35, 0)
  group.add(new THREE.Mesh(bootGeo, MAT.boot))
  return mesh
}

function box(group, w, h, d, x, y, z, mat) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
  m.position.set(x, y + h / 2, z)
  group.add(m)
  return m
}

function cyl(group, rTop, rBottom, h, x, y, z, mat, seg = 10) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, seg), mat)
  m.position.set(x, y + h / 2, z)
  group.add(m)
  return m
}

/** Mast mit Saling und Krähennest bis `top` m über der Wasserlinie. */
function mast(group, z, deckY, top, r = 0.35, yard = 0, crowsNest = false) {
  cyl(group, r * 0.55, r, top - deckY, 0, deckY, z, MAT.mast, 6)
  if (yard > 0) box(group, yard, 0.24, 0.24, 0, top - (top - deckY) * 0.24, z, MAT.mast)
  if (crowsNest) cyl(group, r * 2.1, r * 1.6, 1.0, 0, deckY + (top - deckY) * 0.56, z, MAT.mast, 8)
}

function derrick(group, z, deckY, length, dir, x = 0) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, length, 5), MAT.mast)
  m.position.set(x, deckY + 1 + Math.cos(0.9) * length / 2, z + dir * Math.sin(0.9) * length / 2)
  m.rotation.x = dir * 0.9
  group.add(m)
}

function lifeboats(group, xOffset, y, zCenter, count = 1, spacing = 7) {
  for (let side of [-1, 1]) {
    for (let i = 0; i < count; i++) {
      const z = zCenter + (i - (count - 1) / 2) * spacing
      box(group, 1.35, 0.95, 4.6, side * xOffset, y, z, MAT.lifeboat)
      // Davits
      box(group, 0.2, 1.4, 0.2, side * (xOffset - 0.5), y - 0.1, z - 2.1, MAT.mast)
      box(group, 0.2, 1.4, 0.2, side * (xOffset - 0.5), y - 0.1, z + 2.1, MAT.mast)
    }
  }
}

function funnelWithBand(group, rTop, rBottom, h, x, y, z, mat, bandMat, rake = 0.1) {
  const f = cyl(group, rTop, rBottom, h, x, y, z, mat, 10)
  f.rotation.x = rake
  if (bandMat) {
    const b = cyl(group, rTop * 1.03, rBottom * 1.02, h * 0.22, x, y + h * 0.52, z + Math.sin(rake) * h * 0.1, bandMat, 10)
    b.rotation.x = rake
  }
  // Dampfrohr hinter dem Schornstein
  const pipe = cyl(group, 0.14, 0.16, h * 0.85, x, y, z + rBottom + 0.22, MAT.mast, 6)
  pipe.rotation.x = rake
  return { x, y: y + h, z: z + Math.sin(rake) * h * 0.5 }
}

function hatches(group, dims, from, to, count, deckY) {
  for (let i = 0; i < count; i++) {
    const z = from + ((to - from) * (i + 0.5)) / count
    box(group, dims.beam * 0.5, 0.95, dims.length * 0.055, 0, deckY, z, MAT.deck)
    // Lukensüll-Rand
    box(group, dims.beam * 0.54, 0.25, dims.length * 0.06, 0, deckY + 0.85, z, MAT.hullLight)
  }
}

function buildFreighter(dims, { bridgeAt = 0, small = false, bulk = false } = {}) {
  const g = new THREE.Group()
  const L = dims.length
  const B = dims.beam
  const deck = dims.freeboard
  hull(g, dims, { color: bulk ? MAT.hullRust : MAT.hull })
  // Back und Poop
  box(g, B * 0.98, 2.5, L * 0.15, 0, deck, -L * 0.42, bulk ? MAT.hullRust : MAT.hull)
  box(g, B * 0.96, 2.4, L * 0.13, 0, deck, L * 0.42, bulk ? MAT.hullRust : MAT.hull)
  // Heck-Notgeschütz auf größeren Handelsschiffen
  if (!small) {
    cyl(g, 1.4, 1.5, 0.9, 0, deck + 2.4, L * 0.44, MAT.hullLight, 8)
    box(g, 0.22, 0.22, 3.0, 0, deck + 3.4, L * 0.46, MAT.mast)
  }
  // Mittschiffsaufbau mit Brückennocken und Steuerhaus-Fensterband
  const superMat = bulk ? MAT.superCream : MAT.super
  const bz = -L * bridgeAt
  box(g, B * 0.82, 3.1, L * 0.17, 0, deck, bz, superMat)
  box(g, B * 0.64, 2.6, L * 0.11, 0, deck + 3.1, bz - L * 0.01, superMat)
  // Brückennocken (seitlich überstehende Kommandobrücke)
  box(g, B * 0.96, 1.0, L * 0.035, 0, deck + 5.7, bz - L * 0.035, superMat)
  box(g, B * 0.48, 2.1, L * 0.055, 0, deck + 5.7, bz - L * 0.03, superMat)
  // Dunkles Steuerhaus-Fensterband
  box(g, B * 0.49, 0.55, L * 0.058, 0, deck + 6.9, bz - L * 0.03, MAT.window)

  // Rettungsboote am Bootsdeck
  lifeboats(g, B * 0.44, deck + 3.2, bz + L * 0.015, small ? 1 : 2, 6.2)

  // Schornstein mit farbigem Reedereiring
  const funnelH = small ? 5.2 : 7.8
  const fTop = funnelWithBand(g, B * 0.11, B * 0.13, funnelH, 0, deck + 3.1, bz + L * 0.06, MAT.funnel, MAT.funnelBand, 0.12)
  g.userData.funnels = [fTop]

  // Masten, Ladebäume und Ladepfosten (Kingposts)
  const foreZ = -L * 0.27
  const aftZ = L * 0.27
  mast(g, foreZ, deck, dims.mastHeight, 0.4, B * 0.55, !small)
  mast(g, aftZ, deck, dims.mastHeight * 0.94, 0.38, B * 0.5)
  derrick(g, foreZ, deck, L * 0.1, 1, -0.6)
  derrick(g, foreZ, deck, L * 0.1, 1, 0.6)
  derrick(g, aftZ, deck, L * 0.1, -1, 0)
  if (!small) {
    // Zusätzliche Ladepfosten vor der Brücke
    cyl(g, 0.22, 0.26, 9, -B * 0.26, deck, bz - L * 0.11, MAT.mast, 6)
    cyl(g, 0.22, 0.26, 9, B * 0.26, deck, bz - L * 0.11, MAT.mast, 6)
  }
  hatches(g, dims, -L * 0.36, -L * 0.13, 2, deck)
  hatches(g, dims, L * 0.13, L * 0.36, 2, deck)
  return g
}

function buildTanker(dims) {
  const g = new THREE.Group()
  const L = dims.length
  const B = dims.beam
  const deck = dims.freeboard
  hull(g, dims, { bowFraction: 0.18 })
  box(g, B * 0.98, 2.4, L * 0.09, 0, deck, -L * 0.45, MAT.hull)
  // Brücke mittschiffs (typische Tanker-Insel mit Nocken)
  box(g, B * 0.72, 3.1, L * 0.085, 0, deck, -L * 0.08, MAT.super)
  box(g, B * 0.92, 0.95, L * 0.032, 0, deck + 5.5, -L * 0.09, MAT.super)
  box(g, B * 0.52, 2.6, L * 0.055, 0, deck + 3.1, -L * 0.09, MAT.super)
  box(g, B * 0.53, 0.55, L * 0.058, 0, deck + 4.9, -L * 0.09, MAT.window)
  lifeboats(g, B * 0.42, deck + 3.2, -L * 0.07, 1)

  // Achterer Maschinenaufbau mit Schornstein ganz achtern (unverwechselbare Tanker-Silhouette)
  box(g, B * 0.92, 3.5, L * 0.17, 0, deck, L * 0.38, MAT.super)
  box(g, B * 0.64, 2.5, L * 0.09, 0, deck + 3.5, L * 0.38, MAT.super)
  lifeboats(g, B * 0.46, deck + 3.6, L * 0.36, 1)
  const fTop = funnelWithBand(g, B * 0.12, B * 0.14, 7.6, 0, deck + 3.5, L * 0.43, MAT.funnel, MAT.funnelBand, 0.1)
  g.userData.funnels = [fTop]

  // Erhöhter Laufsteg (Catwalk) + Rohrleitungen auf dem Tankdeck
  box(g, 1.3, 0.45, L * 0.72, 0, deck + 2.2, 0, MAT.deck)
  for (let i = -3; i <= 3; i++) {
    box(g, 0.25, 2.2, 0.25, 0, deck, i * L * 0.095, MAT.mast)
  }
  // Tank-Kuppeln & Rohrstrang
  box(g, 0.8, 0.6, L * 0.66, B * 0.18, deck, 0, MAT.hullLight)
  box(g, 0.8, 0.6, L * 0.66, -B * 0.18, deck, 0, MAT.hullLight)
  mast(g, -L * 0.36, deck, dims.mastHeight, 0.35, B * 0.35, true)
  mast(g, L * 0.25, deck, dims.mastHeight * 0.88, 0.32, B * 0.28)
  return g
}

function buildEscort(dims, kind) {
  const g = new THREE.Group()
  const L = dims.length
  const B = dims.beam
  const deck = dims.freeboard - 1
  const d = { ...dims, freeboard: deck }
  hull(g, d, { color: MAT.navy, bowFraction: kind === 'corvette' ? 0.25 : 0.3, sternRound: kind === 'corvette' ? 0.5 : 0.25 })
  const funnels = []
  if (kind === 'corvette') {
    box(g, B * 0.95, 2.3, L * 0.36, 0, deck, -L * 0.3, MAT.navy) // Hohe Flower-Class Back
    box(g, B * 0.6, 3.2, L * 0.13, 0, deck + 2.3, -L * 0.17, MAT.navyDark) // Brücke
    box(g, B * 0.76, 1.1, L * 0.06, 0, deck + 5.5, -L * 0.18, MAT.navy) // Offene Kommandobrücke
    box(g, B * 0.62, 0.45, L * 0.08, 0, deck + 4.7, -L * 0.18, MAT.window)
    mast(g, -L * 0.08, deck + 2.3, dims.mastHeight, 0.3, B * 0.42, true)
    // Radar-Laterne (Typ 271) hinter der Brücke
    cyl(g, 0.65, 0.65, 1.3, 0, deck + 5.6, -L * 0.13, MAT.super, 8)
    funnels.push(funnelWithBand(g, B * 0.13, B * 0.15, 4.9, 0, deck + 0.5, L * 0.02, MAT.navyDark, null, 0.14))
    lifeboats(g, B * 0.46, deck + 0.8, L * 0.1, 1)
    // 10,2-cm-Buggeschütz mit Schutzschild
    box(g, 1.5, 1.5, 1.8, 0, deck + 2.3, -L * 0.39, MAT.navyDark)
    box(g, 0.22, 0.22, 3.2, 0, deck + 3.1, -L * 0.43, MAT.mast)
    // Wasserbombengestelle & Werfer achtern
    box(g, B * 0.64, 0.9, L * 0.13, 0, deck, L * 0.38, MAT.navyDark)
    cyl(g, 0.35, 0.35, 1.1, -B * 0.32, deck, L * 0.29, MAT.mast, 6)
    cyl(g, 0.35, 0.35, 1.1, B * 0.32, deck, L * 0.29, MAT.mast, 6)
  } else {
    box(g, B * 0.9, 2.3, L * 0.33, 0, deck, -L * 0.28, MAT.navy)
    box(g, B * 0.56, 3.5, L * 0.09, 0, deck + 2.3, -L * 0.15, MAT.navyDark)
    box(g, B * 0.72, 1.3, L * 0.055, 0, deck + 5.8, -L * 0.16, MAT.navy)
    box(g, B * 0.58, 0.48, L * 0.06, 0, deck + 5.0, -L * 0.16, MAT.window)
    mast(g, -L * 0.07, deck + 2.3, dims.mastHeight, 0.28, B * 0.45, true)
    funnels.push(funnelWithBand(g, B * 0.11, B * 0.13, 4.9, 0, deck + 0.4, L * 0.0, MAT.navyDark, null, 0.16))
    if (kind === 'destroyer') {
      funnels.push(funnelWithBand(g, B * 0.1, B * 0.12, 4.4, 0, deck + 0.4, L * 0.14, MAT.navyDark, null, 0.16))
      // Torpedorohrsatz mittschiffs
      box(g, B * 0.42, 1.1, 3.8, 0, deck + 0.4, L * 0.07, MAT.mast)
    }
    lifeboats(g, B * 0.45, deck + 1.0, L * 0.05, 1)
    for (const z of [-L * 0.39, -L * 0.3, L * 0.3, L * 0.4]) {
      const raised = z < 0 ? (z > -L * 0.34 ? 3.3 : 2.3) : (z < L * 0.35 ? 1.0 : 0)
      box(g, 1.7, 1.45, 2.2, 0, deck + raised, z, MAT.navyDark)
      box(g, 0.22, 0.22, 3.6, 0, deck + raised + 0.85, z - 2 * Math.sign(-z + 0.001), MAT.mast)
    }
    // Achtermast
    mast(g, L * 0.23, deck, dims.mastHeight * 0.65, 0.2, B * 0.25)
  }
  g.userData.funnels = funnels
  return g
}

/**
 * @param {{model:string,length:number,beam:number,draft:number,freeboard:number,mastHeight:number}} dims
 */
export function buildShipModel(dims) {
  let g
  switch (dims.model) {
    case 'tanker': g = buildTanker(dims); break
    case 'bulk': g = buildFreighter(dims, { bridgeAt: -0.3, bulk: true }); break
    case 'small': g = buildFreighter(dims, { bridgeAt: -0.05, small: true }); break
    case 'corvette':
    case 'destroyer':
    case 'sloop': g = buildEscort(dims, dims.model); break
    default: g = buildFreighter(dims)
  }
  g.traverse((o) => {
    if (o.isMesh) o.castShadow = false
  })
  return g
}

/** Geometrien einer Schiffsgruppe freigeben (Materialien sind geteilt). */
export function disposeShipModel(group) {
  group.traverse((o) => o.isMesh && o.geometry.dispose())
}
