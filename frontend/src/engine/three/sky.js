import * as THREE from 'three'

const vertexShader = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vDir = normalize(wp.xyz - cameraPosition);
    gl_Position = projectionMatrix * viewMatrix * wp;
    // Knapp vor der Far Plane (hinter 45-km-Horizont, schützt iPad/Metal vor z>w Clipping)
    gl_Position.z = gl_Position.w * 0.999999;
  }
`

const fragmentShader = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uFogColor;
  uniform float uFog;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunVisible;
  varying vec3 vDir;

  float hashCell(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }

  float cloudNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hashCell(i), hashCell(i + vec2(1.0, 0.0)), f.x),
               mix(hashCell(i + vec2(0.0, 1.0)), hashCell(i + vec2(1.0, 1.0)), f.x), f.y);
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y, 0.0, 1.0);
    vec3 col = mix(uHorizon, uZenith, pow(h, 0.45));
    float s = max(dot(d, uSunDir), 0.0);
    col += uSunColor * pow(s, 12.0) * 0.35 * uSunVisible;
    col += uSunColor * smoothstep(0.99955, 0.9998, s) * 4.0 * uSunVisible * (1.0 - uFog * 0.8);
    // Flache Wolkenbank mit weichen Rändern, nur oberhalb des Dunstbands.
    float light = smoothstep(0.025, 0.28, max(uHorizon.r, uHorizon.b));
    float cloudFade = light * smoothstep(0.035, 0.23, h) * (1.0 - smoothstep(0.35, 0.8, uFog));
    if (cloudFade > 0.005) {
      vec2 p = d.xz / (h + 0.2);
      p = p * vec2(2.1, 3.4) + vec2(4.0, 11.0);
      float layer = 0.72 * cloudNoise(p) + 0.28 * cloudNoise(p * 2.7 + 7.0);
      float cover = smoothstep(0.44, 0.68, layer);
      vec3 cloud = mix(uFogColor * 0.78, uHorizon * 1.36, smoothstep(0.47, 0.77, layer));
      cloud += uSunColor * (0.14 * pow(s, 5.0) * uSunVisible);
      col = mix(col, cloud, cover * cloudFade * 0.72);
    }
    // Dunst am Horizont, unter dem Horizont Nebelfarbe
    float haze = 1.0 - smoothstep(0.0, 0.12 + 0.5 * uFog, d.y);
    col = mix(col, uFogColor, clamp(haze + uFog * 0.55, 0.0, 1.0));
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`

export function createSky() {
  const uniforms = {
    uZenith: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uFogColor: { value: new THREE.Color() },
    uFog: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color('#fff1d6') },
    uSunVisible: { value: 1 },
  }
  const material = new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader, side: THREE.BackSide, depthWrite: false,
  })
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(40000, 48, 24), material)
  // Der Himmel liegt auf der Far Plane. Opaque Geometrie füllt zuerst den Tiefenpuffer,
  // sodass Wasser und Schiffe den aufwendigeren Himmel-Shader verdecken.
  mesh.renderOrder = 10
  mesh.frustumCulled = false

  // Sterne
  const count = 1400
  const pos = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    const u = Math.random()
    const v = Math.random() * 0.95 + 0.03
    const theta = u * Math.PI * 2
    const phi = Math.asin(v)
    pos.set([Math.cos(theta) * Math.cos(phi) * 38000, Math.sin(phi) * 38000, Math.sin(theta) * Math.cos(phi) * 38000], i * 3)
  }
  const sg = new THREE.BufferGeometry()
  sg.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  const starMaterial = new THREE.PointsMaterial({ color: 0xcfd8e6, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false })
  const stars = new THREE.Points(sg, starMaterial)
  stars.renderOrder = -9
  stars.frustumCulled = false
  return { mesh, uniforms, stars, starMaterial }
}

// Farbpaletten (sRGB)
const C = {
  dayZenith: new THREE.Color('#41709f'),
  dayHorizon: new THREE.Color('#a9bccb'),
  duskZenith: new THREE.Color('#1f2f4d'),
  duskHorizon: new THREE.Color('#c48a62'),
  nightZenith: new THREE.Color('#03070d'),
  nightHorizon: new THREE.Color('#0b1520'),
  fogDay: new THREE.Color('#9aa7b1'),
  fogNight: new THREE.Color('#0a1016'),
}

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/**
 * Himmelsfarben für eine Sonnenhöhe und Nebeldichte.
 * @returns {{ zenith, horizon, fog, daylight, dusk }}
 */
export function skyColors(sunElevation, fogDensity) {
  const daylight = smooth(-10, 8, sunElevation)
  const dusk = Math.max(0, 1 - Math.abs(sunElevation - -1) / 9) // Rötung um den Sonnenauf-/-untergang
  const zenith = C.nightZenith.clone().lerp(C.dayZenith, daylight).lerp(C.duskZenith, dusk * 0.35)
  const horizon = C.nightHorizon.clone().lerp(C.dayHorizon, daylight).lerp(C.duskHorizon, dusk * 0.6)
  const fogBase = C.fogNight.clone().lerp(C.fogDay, daylight)
  const fog = horizon.clone().lerp(fogBase, Math.min(1, fogDensity * 1.4 + 0.25))
  return { zenith, horizon, fog, daylight, dusk }
}
