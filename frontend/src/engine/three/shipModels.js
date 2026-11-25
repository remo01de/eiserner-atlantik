// Prozedurale Low-Poly-Schiffe. Bug zeigt nach −z, Wasserlinie bei y = 0.
import * as THREE from 'three'

const MAT = {
  hull: new THREE.MeshStandardMaterial({ color: '#30363b', roughness: 0.9, flatShading: true }),
  hullLight: new THREE.MeshStandardMaterial({ color: '#59616a', roughness: 0.9, flatShading: true }),
  boot: new THREE.MeshStandardMaterial({ color: '#4a2621', roughness: 0.95, flatShading: true }),
  super: new THREE.MeshStandardMaterial({ color: '#8b9096', roughness: 0.85, flatShading: true }),
  deck: new THREE.MeshStandardMaterial({ color: '#4d453c', roughness: 0.95, flatShading: true }),
  funnel: new THREE.MeshStandardMaterial({ color: '#1d2124', roughness: 0.8, flatShading: true }),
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

/** Mast mit Saling bis `top` m über der Wasserlinie. */
function mast(group, z, deckY, top, r = 0.35, yard = 0) {
  cyl(group, r * 0.6, r, top - deckY, 0, deckY, z, MAT.mast, 6)
  if (yard > 0) box(group, yard, 0.25, 0.25, 0, top - (top - deckY) * 0.25, z, MAT.mast)
}

function derrick(group, z, deckY, length, dir) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, length, 5), MAT.mast)
  m.position.set(0, deckY + 1 + Math.cos(0.9) * length / 2, z + dir * Math.sin(0.9) * length / 2)
  m.rotation.x = dir * 0.9
  group.add(m)
}

function hatches(group, dims, from, to, count, deckY) {
  for (let i = 0; i < count; i++) {
    const z = from + ((to - from) * (i + 0.5)) / count
    box(group, dims.beam * 0.5, 0.9, dims.length * 0.05, 0, deckY, z, MAT.deck)
  }
}

function buildFreighter(dims, { bridgeAt = 0, small = false } = {}) {
  const g = new THREE.Group()
  const L = dims.length
  const B = dims.beam
  const deck = dims.freeboard
  hull(g, dims)
  // Back und Poop
  box(g, B * 0.98, 2.4, L * 0.14, 0, deck, -L * 0.42, MAT.hull)
  box(g, B * 0.96, 2.4, L * 0.12, 0, deck, L * 0.42, MAT.hull)
  // Mittschiffsaufbau
  const bz = -L * bridgeAt
  box(g, B * 0.8, 3, L * 0.16, 0, deck, bz, MAT.super)
  box(g, B * 0.62, 2.6, L * 0.1, 0, deck + 3, bz - L * 0.01, MAT.super)
  box(g, B * 0.42, 2.2, L * 0.05, 0, deck + 5.6, bz - L * 0.03, MAT.super)
  const funnelH = small ? 5 : 7.5
  const f = cyl(g, B * 0.11, B * 0.13, funnelH, 0, deck + 3, bz + L * 0.06, MAT.funnel)
  f.rotation.x = 0.12
  // Masten mit Ladebäumen
  const foreZ = -L * 0.27
  const aftZ = L * 0.27
  mast(g, foreZ, deck, dims.mastHeight, 0.4, B * 0.5)
  mast(g, aftZ, deck, dims.mastHeight * 0.95, 0.4, B * 0.5)
  derrick(g, foreZ, deck, L * 0.1, 1)
  derrick(g, aftZ, deck, L * 0.1, -1)
  hatches(g, dims, -L * 0.38, -L * 0.12, 2, deck)
  hatches(g, dims, L * 0.12, L * 0.38, 2, deck)
  return g
}

function buildTanker(dims) {
  const g = new THREE.Group()
  const L = dims.length
  const B = dims.beam
  const deck = dims.freeboard
  hull(g, dims, { bowFraction: 0.18 })
  box(g, B * 0.98, 2.2, L * 0.08, 0, deck, -L * 0.45, MAT.hull)
  // Brücke mittschiffs
  box(g, B * 0.7, 3, L * 0.08, 0, deck, -L * 0.08, MAT.super)
  box(g, B * 0.5, 2.4, L * 0.05, 0, deck + 3, -L * 0.09, MAT.super)
  // Achterer Aufbau mit Schornstein
  box(g, B * 0.9, 3.4, L * 0.16, 0, deck, L * 0.38, MAT.super)
  box(g, B * 0.6, 2.4, L * 0.08, 0, deck + 3.4, L * 0.38, MAT.super)
  cyl(g, B * 0.12, B * 0.14, 7, 0, deck + 3.4, L * 0.43, MAT.funnel)
  // Laufsteg
  box(g, 1.2, 0.5, L * 0.7, 0, deck + 2.2, 0, MAT.deck)
  mast(g, -L * 0.36, deck, dims.mastHeight, 0.35, B * 0.35)
  mast(g, L * 0.26, deck, dims.mastHeight * 0.9, 0.35, 0)
  return g
}

function buildEscort(dims, kind) {
  const g = new THREE.Group()
  const L = dims.length
  const B = dims.beam
  const deck = dims.freeboard - 1
  const d = { ...dims, freeboard: deck }
  hull(g, d, { color: MAT.navy, bowFraction: kind === 'corvette' ? 0.25 : 0.3, sternRound: kind === 'corvette' ? 0.5 : 0.25 })
  if (kind === 'corvette') {
    box(g, B * 0.95, 2.2, L * 0.35, 0, deck, -L * 0.3, MAT.navy) // Back
    box(g, B * 0.55, 3.4, L * 0.12, 0, deck + 2.2, -L * 0.17, MAT.navyDark) // Brücke
    mast(g, -L * 0.08, deck + 2.2, dims.mastHeight, 0.3, B * 0.4)
    cyl(g, B * 0.13, B * 0.15, 4.5, 0, deck, L * 0.02, MAT.navyDark)
    box(g, 1.2, 1.4, 1.6, 0, deck + 2.2, -L * 0.4, MAT.navyDark) // Geschütz
    box(g, 0.25, 0.25, 3, 0, deck + 3, -L * 0.43, MAT.mast)
    box(g, B * 0.6, 0.8, L * 0.12, 0, deck, L * 0.38, MAT.navyDark) // Wasserbombengestelle
  } else {
    box(g, B * 0.9, 2.2, L * 0.32, 0, deck, -L * 0.28, MAT.navy)
    box(g, B * 0.5, 3.6, L * 0.08, 0, deck + 2.2, -L * 0.15, MAT.navyDark)
    mast(g, -L * 0.07, deck + 2.2, dims.mastHeight, 0.28, B * 0.4)
    cyl(g, B * 0.1, B * 0.12, 4.5, 0, deck, L * 0.0, MAT.navyDark)
    if (kind === 'destroyer') cyl(g, B * 0.1, B * 0.12, 4.2, 0, deck, L * 0.14, MAT.navyDark)
    for (const z of [-L * 0.38, -L * 0.3, L * 0.3, L * 0.4]) {
      box(g, 1.6, 1.4, 2.2, 0, deck + (z < 0 ? 2.2 : 0), z, MAT.navyDark)
      box(g, 0.25, 0.25, 3.5, 0, deck + (z < 0 ? 3 : 0.8), z - 2 * Math.sign(-z + 0.001), MAT.mast)
    }
  }
  return g
}

/**
 * @param {{model:string,length:number,beam:number,draft:number,freeboard:number,mastHeight:number}} dims
 */
export function buildShipModel(dims) {
  let g
  switch (dims.model) {
    case 'tanker': g = buildTanker(dims); break
    case 'bulk': g = buildFreighter(dims, { bridgeAt: -0.3 }); break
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
