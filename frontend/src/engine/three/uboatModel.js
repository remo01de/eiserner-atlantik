// Eigenes Typ-VII-C-U-Boot (65 m Länge) für die 3D-Ansicht von Brücke und 8,8-cm-Deckgeschütz.
// Koordinatensystem wie shipModels.js: Bug zeigt nach −z, Heck nach +z, Wasserlinie bei y = 0.
import * as THREE from 'three'
import { DEG } from '../../utils/geo.js'

export const OWN_UBOAT = {
  bridgeCam: { x: 0, y: 5.65, z: -2.0 },
  gunCam: { x: 0, y: 3.0, z: -11.5 },
  gunMountZ: -11.5,
  towerFrontZ: -4.2,
  towerBackZ: 4.8,
  bowZ: -29.0,
  sternZ: 36.0,
  deckY: 1.55,
}

function createMaterials() {
  return {
    hull: new THREE.MeshStandardMaterial({ color: '#394249', roughness: 0.88, metalness: 0.15, flatShading: true }),
    saddle: new THREE.MeshStandardMaterial({ color: '#2b3238', roughness: 0.9, metalness: 0.12, flatShading: true }),
    boot: new THREE.MeshStandardMaterial({ color: '#3b221c', roughness: 0.95, flatShading: true }),
    deck: new THREE.MeshStandardMaterial({ color: '#343632', roughness: 0.95, flatShading: true }),
    deckPlanks: new THREE.MeshStandardMaterial({ color: '#454138', roughness: 0.95, flatShading: true }),
    tower: new THREE.MeshStandardMaterial({ color: '#647078', roughness: 0.82, metalness: 0.18, flatShading: true }),
    towerDark: new THREE.MeshStandardMaterial({ color: '#475158', roughness: 0.85, metalness: 0.2, flatShading: true }),
    steel: new THREE.MeshStandardMaterial({ color: '#252a2e', roughness: 0.65, metalness: 0.45 }),
    brass: new THREE.MeshStandardMaterial({ color: '#9f824a', roughness: 0.5, metalness: 0.6 }),
    wire: new THREE.MeshStandardMaterial({ color: '#1b1f22', roughness: 0.8 }),
  }
}

function addBox(parent, w, h, d, x, y, z, mat) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
  m.position.set(x, y + h / 2, z)
  parent.add(m)
  return m
}

function addCyl(parent, rTop, rBottom, h, x, y, z, mat, seg = 10) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, seg), mat)
  m.position.set(x, y + h / 2, z)
  parent.add(m)
  return m
}

/** Verbindet zwei Punkte mit einem dünnen Stahlseil (Netzabweiser / Antenne). */
function addCable(parent, a, b, radius, mat) {
  const va = new THREE.Vector3(...a)
  const vb = new THREE.Vector3(...b)
  const dir = vb.clone().sub(va)
  const len = dir.length()
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 5), mat)
  mesh.position.copy(va).addScaledVector(dir, 0.5)
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize())
  parent.add(mesh)
  return mesh
}

/** Schlanker Typ-VII-C-Oberdecks-Grundriss in (x, y_shape = -z_world) für ExtrudeGeometry. */
function casingShape() {
  // Nach rotateX(-PI/2) wird shape.y zu -z_world: positive shape.y = Bug (−z), negative shape.y = Heck (+z).
  const s = new THREE.Shape()
  s.moveTo(0, 29.0) // scharfe Bugspitze (z = -29)
  s.quadraticCurveTo(1.35, 25.0, 2.05, 16.0)
  s.lineTo(2.25, 2.0)
  s.lineTo(2.15, -14.0)
  s.quadraticCurveTo(1.75, -26.0, 0.45, -35.5)
  s.quadraticCurveTo(0, -36.2, -0.45, -35.5)
  s.quadraticCurveTo(-1.75, -26.0, -2.15, -14.0)
  s.lineTo(-2.25, 2.0)
  s.lineTo(-2.05, 16.0)
  s.quadraticCurveTo(-1.35, 25.0, 0, 29.0)
  s.closePath()
  return s
}

/** Seitliche Satteltanks (Tauchbunker) des Typ VII C. */
function saddleShape() {
  const s = new THREE.Shape()
  s.moveTo(0, 24.0)
  s.quadraticCurveTo(2.9, 17.0, 3.1, 8.0)
  s.lineTo(3.1, -13.0)
  s.quadraticCurveTo(2.6, -22.0, 0, -28.0)
  s.quadraticCurveTo(-2.6, -22.0, -3.1, -13.0)
  s.lineTo(-3.1, 8.0)
  s.quadraticCurveTo(-2.9, 17.0, 0, 24.0)
  s.closePath()
  return s
}

/** Stromlinienförmiger Querschnitt des Turms (z = -4.2 bis +4.8). */
function towerShape(scaleX = 1, scaleZ = 1) {
  const s = new THREE.Shape()
  const fx = (v) => v * scaleX
  const fy = (v) => v * scaleZ
  // shape.y = -z_world -> +4.2 ist Vorderkante (z = -4.2), -4.6 ist Achterkante (z = +4.6)
  s.moveTo(0, fy(4.2))
  s.quadraticCurveTo(fx(1.22), fy(3.75), fx(1.25), fy(1.4))
  s.lineTo(fx(1.2), fy(-2.8))
  s.quadraticCurveTo(fx(1.05), fy(-4.4), 0, fy(-4.7))
  s.quadraticCurveTo(fx(-1.05), fy(-4.4), fx(-1.2), fy(-2.8))
  s.lineTo(fx(-1.25), fy(1.4))
  s.quadraticCurveTo(fx(-1.22), fy(3.75), 0, fy(4.2))
  s.closePath()
  return s
}

/**
 * Erzeugt das eigene Typ-VII-C-Boot inklusive schwenkbarem 8,8-cm-Deckgeschütz,
 * Turm, Wintergarten mit 2-cm-FlaK, Sehrohrböcken und Netzabweisern.
 */
export function buildOwnUboatModel() {
  const mat = createMaterials()
  const root = new THREE.Group()
  root.name = 'ownUboat'

  // --- 1. Satteltanks & Unterwasserrumpf ----------------------------------
  const saddleGeo = new THREE.ExtrudeGeometry(saddleShape(), { depth: 3.1, bevelEnabled: false, curveSegments: 8 })
  saddleGeo.rotateX(-Math.PI / 2)
  saddleGeo.translate(0, -2.15, 0)
  root.add(new THREE.Mesh(saddleGeo, mat.saddle))

  // Rotbrauner Wasserpass
  const bootGeo = new THREE.ExtrudeGeometry(saddleShape(), { depth: 0.45, bevelEnabled: false, curveSegments: 8 })
  bootGeo.rotateX(-Math.PI / 2)
  bootGeo.scale(1.006, 1, 1.004)
  bootGeo.translate(0, -0.25, 0)
  root.add(new THREE.Mesh(bootGeo, mat.boot))

  // --- 2. Freifluter-Oberdeck (Casing) ------------------------------------
  const casingGeo = new THREE.ExtrudeGeometry(casingShape(), { depth: 1.95, bevelEnabled: false, curveSegments: 10 })
  casingGeo.rotateX(-Math.PI / 2)
  casingGeo.translate(0, -0.4, 0)
  root.add(new THREE.Mesh(casingGeo, mat.hull))

  // Holzlatten-Laufdeck auf der Oberseite (etwas schmaler als das Casing)
  const plankGeo = new THREE.ExtrudeGeometry(casingShape(), { depth: 0.08, bevelEnabled: false, curveSegments: 10 })
  plankGeo.rotateX(-Math.PI / 2)
  plankGeo.scale(0.86, 1, 0.97)
  plankGeo.translate(0, OWN_UBOAT.deckY - 0.02, 0)
  root.add(new THREE.Mesh(plankGeo, mat.deckPlanks))

  // --- 3. Vorschiff-Details (Bug bis Turm) --------------------------------
  const dy = OWN_UBOAT.deckY
  // Bug-Netzabweiser (Säge) & Steven
  const cutter = addBox(root, 0.14, 0.72, 1.5, 0, dy, -28.0, mat.steel)
  cutter.rotation.x = 0.25
  // Ankerspill & Poller auf dem Vorschiff
  addCyl(root, 0.32, 0.38, 0.55, 0, dy, -22.5, mat.steel, 10)
  for (const sx of [-1.05, 1.05]) {
    addCyl(root, 0.14, 0.16, 0.45, sx, dy, -24.2, mat.steel, 8)
    addCyl(root, 0.14, 0.16, 0.45, sx, dy, -18.8, mat.steel, 8)
  }
  // Vorderes Torpedo-Übernahmeluk & Bereitschaftsmunitionskasten
  addBox(root, 1.25, 0.22, 2.2, 0, dy, -16.8, mat.towerDark)
  addBox(root, 0.9, 0.42, 0.85, 0, dy, -8.3, mat.towerDark)

  // --- 4. Achterschiff-Details (Wintergarten bis Heck) --------------------
  addBox(root, 1.15, 0.24, 1.6, 0, dy, 11.4, mat.towerDark) // Maschinen-/Kombüsenluk
  addBox(root, 1.25, 0.22, 2.2, 0, dy, 18.6, mat.towerDark) // achteres Torpedoluk
  for (const sx of [-1.4, 1.4]) {
    // Waagerechte Abgasrohre direkt mit Mittelpunkt platzieren (nicht über addCyl + h/2)
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 5.5, 6), mat.steel)
    exhaust.rotation.x = Math.PI / 2
    exhaust.position.set(sx, dy - 0.12, 14.5)
    root.add(exhaust)
    addCyl(root, 0.14, 0.16, 0.42, sx * 0.75, dy, 28.5, mat.steel, 8) // Achterpoller
  }
  // Heck-Ruderbock / Flaggenstock-Sockel
  addBox(root, 0.24, 0.55, 0.6, 0, dy, 34.4, mat.steel)

  // --- 5. Turm (Conning Tower) mit offener Brücke & Wintergarten ----------
  const towerGroup = new THREE.Group()
  towerGroup.name = 'conningTower'
  root.add(towerGroup)

  // Unterer massiver Turmsockel (y = 1.50 bis 3.85 = Brückenboden)
  const lowerTowerGeo = new THREE.ExtrudeGeometry(towerShape(1, 1), { depth: 2.4, bevelEnabled: false, curveSegments: 10 })
  lowerTowerGeo.rotateX(-Math.PI / 2)
  lowerTowerGeo.translate(0, 1.48, 0)
  towerGroup.add(new THREE.Mesh(lowerTowerGeo, mat.tower))

  // Brücken-Schanzkleid (offener Ring y = 3.85 bis 5.05, damit die Brückenkamera innen stehen kann!)
  // Vorderes gewölbtes Schanzkleid mit Windabweiser
  const frontWallGeo = new THREE.CylinderGeometry(1.18, 1.24, 1.22, 12, 1, true, Math.PI * 0.58, Math.PI * 0.84)
  const frontWall = new THREE.Mesh(frontWallGeo, mat.tower)
  frontWall.material = mat.tower.clone()
  frontWall.material.side = THREE.DoubleSide
  frontWall.position.set(0, 4.46, -2.95)
  towerGroup.add(frontWall)

  // Windabweiser-Krempe (Spray-Lip) oben am vorderen Schanzkleid
  const lipGeo = new THREE.TorusGeometry(1.22, 0.09, 6, 12, Math.PI * 0.86)
  lipGeo.rotateZ(Math.PI * 0.07)
  lipGeo.rotateX(-Math.PI / 2)
  const lip = new THREE.Mesh(lipGeo, mat.towerDark)
  lip.position.set(0, 5.06, -2.95)
  towerGroup.add(lip)

  // Seitenwände der Brücke (Backbord & Steuerbord)
  for (const sx of [-1.18, 1.18]) {
    addBox(towerGroup, 0.16, 1.2, 5.4, sx, 3.86, -0.35, mat.tower)
    // Handlauf / Windleiste
    addBox(towerGroup, 0.24, 0.1, 5.45, sx, 5.02, -0.35, mat.towerDark)
  }
  // Achteres Brückenschott (trennt Brücke vom Wintergarten)
  addBox(towerGroup, 2.36, 1.12, 0.22, 0, 3.86, 2.32, mat.towerDark)
  // Dunkler Brückenboden & Brückenluk
  addBox(towerGroup, 2.1, 0.08, 5.8, 0, 3.84, -0.5, mat.deck)
  addCyl(towerGroup, 0.38, 0.4, 0.18, 0, 3.9, -0.7, mat.steel, 12)
  // UZO-Säule am vorderen Brückenrand
  addCyl(towerGroup, 0.11, 0.15, 1.15, 0, 3.9, -3.55, mat.steel, 8)
  addBox(towerGroup, 0.34, 0.14, 0.2, 0, 5.05, -3.55, mat.brass)

  // Sehrohrböcke (Angriffs- und Luftzielsehrohr – leicht versetzt, damit Blick achteraus frei bleibt)
  const attackScopeBase = addCyl(towerGroup, 0.13, 0.18, 2.45, -0.42, 3.9, 0.55, mat.towerDark, 8)
  attackScopeBase.name = 'attackPeriscopeStandard'
  addCyl(towerGroup, 0.07, 0.09, 0.9, -0.42, 6.35, 0.55, mat.steel, 8)
  addCyl(towerGroup, 0.13, 0.18, 2.2, 0.42, 3.9, 1.45, mat.towerDark, 8)
  addCyl(towerGroup, 0.07, 0.09, 0.75, 0.42, 6.1, 1.45, mat.steel, 8)

  // Peilrahmen (Funkpeil-Ringantenne an Steuerbord)
  const dfLoop = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.035, 6, 14), mat.brass)
  dfLoop.position.set(1.06, 5.42, -0.9)
  dfLoop.rotation.y = Math.PI / 4
  towerGroup.add(dfLoop)
  addCyl(towerGroup, 0.04, 0.05, 0.38, 1.06, 5.04, -0.9, mat.steel, 6)

  // Front-Turmband (dunkler Kontraststreifen & Emblem-Platte, markant aus der Geschütz-Sicht!)
  addBox(towerGroup, 1.6, 0.28, 0.25, 0, 3.35, -4.16, mat.towerDark)
  addBox(towerGroup, 0.52, 0.52, 0.08, 0, 3.95, -4.17, mat.brass)

  // Wintergarten (achtere FlaK-Plattform hinter dem Turm, z = +3.2 bis +6.9)
  addBox(towerGroup, 2.4, 1.9, 3.5, 0, 1.55, 5.05, mat.tower)
  addBox(towerGroup, 2.36, 0.08, 3.5, 0, 3.45, 5.05, mat.deck)
  // Wintergarten-Reling / Splitterschutz
  for (const sx of [-1.18, 1.18]) addBox(towerGroup, 0.1, 0.88, 3.4, sx, 3.48, 5.05, mat.towerDark)
  addBox(towerGroup, 2.46, 0.88, 0.12, 0, 3.48, 6.72, mat.towerDark)

  // 2-cm-FlaK im Wintergarten
  addCyl(towerGroup, 0.22, 0.3, 0.95, 0, 3.5, 5.25, mat.steel, 8)
  addBox(towerGroup, 0.72, 0.52, 0.1, 0, 4.15, 5.45, mat.towerDark)
  const flakBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 1.75, 6), mat.steel)
  flakBarrel.rotation.x = Math.PI / 2 - 0.26
  flakBarrel.position.set(0, 4.55, 6.08)
  towerGroup.add(flakBarrel)

  // Netzabweiser-Drähte (Bug → Turm und Wintergarten → Heck)
  addCable(root, [-0.3, dy + 0.4, -27.5], [-0.95, 4.95, -3.5], 0.025, mat.wire)
  addCable(root, [0.3, dy + 0.4, -27.5], [0.95, 4.95, -3.5], 0.025, mat.wire)
  addCable(root, [-0.95, 4.35, 6.6], [-0.3, dy + 0.35, 34.3], 0.025, mat.wire)
  addCable(root, [0.95, 4.35, 6.6], [0.3, dy + 0.35, 34.3], 0.025, mat.wire)

  // --- 6. 8,8-cm-SK-C/35-Deckgeschütz (drehbar um gunYaw) -----------------
  const gunGroup = new THREE.Group()
  gunGroup.name = 'deckGun'
  gunGroup.position.set(0, dy, OWN_UBOAT.gunMountZ)
  root.add(gunGroup)

  // Sockellafette (bleibt auch in Geschützansicht sichtbar)
  addCyl(gunGroup, 0.34, 0.46, 0.92, 0, 0, 0, mat.towerDark, 10)
  // Oberlafette / Verschluss (in der Geschütz-Okularansicht ausgeblendet, damit nichts im Nahbereich clippt)
  const gunBreech = new THREE.Group()
  gunBreech.name = 'gunBreech'
  gunGroup.add(gunBreech)
  addBox(gunBreech, 0.56, 0.46, 0.95, 0, 0.85, 0.15, mat.steel)
  addBox(gunBreech, 1.05, 0.65, 0.1, 0, 0.88, -0.45, mat.towerDark) // kleiner Schutzschild

  // Langes 8,8-cm-Rohr (zeigt nach −z; −PI/2 legt das schmale Mündungsende 0.065 nach −z)
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.115, 4.3, 10), mat.steel)
  barrel.rotation.x = -Math.PI / 2
  barrel.position.set(0, 1.05, -2.55)
  gunGroup.add(barrel)

  root.traverse((o) => {
    if (o.isMesh) o.castShadow = false
  })

  return {
    group: root,
    gunGroup,
    gunBreech,
    /** Aktualisiert Geschütz-Ausrichtung und blendet nahe Teile in der Geschützansicht aus. */
    update({ gunYaw = 0, mode = 'bridge' } = {}) {
      gunGroup.rotation.y = -gunYaw * DEG
      gunBreech.visible = mode !== 'gun'
    },
    dispose() {
      root.traverse((o) => {
        if (o.isMesh) {
          o.geometry?.dispose()
          if (o.material && !Object.values(mat).includes(o.material)) o.material.dispose()
        }
      })
      for (const m of Object.values(mat)) m.dispose()
    },
  }
}
