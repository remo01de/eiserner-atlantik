import * as THREE from 'three'
import { WAVE_COUNT, WAVE_PHASES } from './waves.js'

const WAVE_FADE_END = 3500
const OCEAN_RADIUS = 45000

/**
 * Dichtes Gitter im Wellenbereich, ein flacher Ring bis zum Horizont.
 */
function radialGeometry(segments = 160, inner = 1.2, growth = 1.045) {
  const radii = [0]
  let r = inner
  while (r < WAVE_FADE_END) {
    radii.push(r)
    r *= growth
  }
  radii.push(WAVE_FADE_END, OCEAN_RADIUS)
  const positions = []
  const indices = []
  positions.push(0, 0, 0)
  for (let ring = 1; ring < radii.length; ring++) {
    for (let s = 0; s < segments; s++) {
      const a = (s / segments) * Math.PI * 2
      positions.push(Math.cos(a) * radii[ring], 0, Math.sin(a) * radii[ring])
    }
  }
  const idx = (ring, s) => (ring === 0 ? 0 : 1 + (ring - 1) * segments + (s % segments))
  for (let s = 0; s < segments; s++) indices.push(0, idx(1, s + 1), idx(1, s))
  for (let ring = 1; ring < radii.length - 1; ring++) {
    for (let s = 0; s < segments; s++) {
      const a = idx(ring, s)
      const b = idx(ring, s + 1)
      const c = idx(ring + 1, s)
      const d = idx(ring + 1, s + 1)
      indices.push(a, b, c, b, d, c)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setIndex(indices)
  return g
}

const vertexShader = /* glsl */ `
  #define WAVES ${WAVE_COUNT}
  uniform vec4 uWaves[WAVES];
  uniform float uPhases[WAVES];
  uniform float uTime;
  uniform vec2 uOffset; // Weltversatz (Ost, Nord) modulo Periode
  varying vec3 vWorld;
  varying float vHeight;
  varying vec2 vPlane;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vec2 p = vec2(wp.x, -wp.z) + uOffset;
    float dist = length(wp.xz - cameraPosition.xz);
    float h = 0.0;
    if (dist < ${WAVE_FADE_END.toFixed(1)}) {
      for (int i = 0; i < WAVES; i++) {
        vec4 w = uWaves[i];
        h += w.z * sin(dot(w.xy, p) - w.w * uTime + uPhases[i]);
      }
      h *= 1.0 - smoothstep(900.0, ${WAVE_FADE_END.toFixed(1)}, dist);
    }
    wp.y += h;
    vHeight = h;
    vPlane = p;
    vWorld = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`

const fragmentShader = /* glsl */ `
  #define WAVES ${WAVE_COUNT}
  uniform vec4 uWaves[WAVES];
  uniform float uPhases[WAVES];
  uniform float uTime;
  uniform vec3 uDeep;
  uniform vec3 uShallow;
  uniform vec3 uSkyZenith;
  uniform vec3 uSkyHorizon;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunStrength;
  uniform float uDaylight;
  uniform float uFoam;
  uniform float uAmplitude;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;
  varying vec3 vWorld;
  varying float vHeight;
  varying vec2 vPlane;

  void writeColor(vec3 color) {
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }

  void main() {
    float dist = length(vWorld.xz - cameraPosition.xz);
    // Meter pro Pixel am Boden: Wellen, die kleiner als ~3 Pixel werden, ausblenden (gegen Moiré)
    float footprint = max(length(fwidth(vPlane)), 1e-4);
    float fog = smoothstep(uFogNear, uFogFar, dist);
    if (fog >= 1.0) {
      writeColor(uFogColor);
      return;
    }
    vec2 slope = vec2(0.0);
    for (int i = 0; i < WAVES; i++) {
      vec4 w = uWaves[i];
      float k = length(w.xy);
      float aa = 1.0 - smoothstep(0.06, 0.25, footprint * k / 6.2831);
      float c = w.z * cos(dot(w.xy, vPlane) - w.w * uTime + uPhases[i]);
      slope += c * w.xy * aa;
    }
    // feine Kräuselung nur für die Normalen, nur in der Nähe
    float rippleAA = 1.0 - smoothstep(0.04, 0.2, footprint * 0.35);
    if (rippleAA > 0.0) {
      vec2 q = vPlane * 0.9;
      slope += 0.035 * rippleAA * vec2(cos(q.x * 1.7 + uTime * 1.3) + cos((q.x + q.y) * 2.3 - uTime * 1.9),
                                       cos(q.y * 1.9 - uTime * 1.1) + cos((q.x - q.y) * 2.1 + uTime * 1.6));
    }
    // Weltnormale (x = Ost, y = oben, z = −Nord)
    vec3 N = normalize(vec3(-slope.x, 1.0, slope.y));
    vec3 V = normalize(cameraPosition - vWorld);
    float ndv = max(dot(N, V), 0.0);
    float fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
    vec3 R = reflect(-V, N);
    float up = clamp(R.y, 0.0, 1.0);
    vec3 sky = mix(uSkyHorizon, uSkyZenith, pow(up, 0.5));
    float crest = clamp(vHeight / max(uAmplitude, 0.05) * 0.5 + 0.5, 0.0, 1.0);
    vec3 body = mix(uDeep, uShallow, crest * 0.6) * (0.18 + 0.82 * uDaylight);
    vec3 col = mix(body, sky, fresnel);
    if (uSunStrength > 0.0) {
      float sunDot = max(dot(R, uSunDir), 0.0);
      float spec = 2.1 * pow(sunDot, 380.0) + 0.35 * pow(sunDot, 85.0);
      col += uSunColor * spec * uSunStrength;
    }
    // Schaumdetails nur dort berechnen, wo die Krone sichtbar ist.
    float foamMask = smoothstep(0.72, 0.95, crest) * uFoam;
    if (foamMask > 0.0) {
      float foamAA = 1.0 - smoothstep(0.1, 0.5, footprint * 0.15);
      float noise = 0.35;
      if (foamAA > 0.0) {
        noise = 0.5 + 0.5 * sin(vPlane.x * 0.9 + sin(vPlane.y * 0.7)) * sin(vPlane.y * 1.1 - uTime * 0.6);
      }
      col = mix(col, vec3(0.85, 0.88, 0.9) * (0.25 + 0.75 * uDaylight),
                foamMask * mix(0.35, noise, foamAA) * (0.3 + 0.7 * foamAA));
    }
    col = mix(col, uFogColor, fog);
    writeColor(col);
  }
`

export function createOcean() {
  const uniforms = {
    uWaves: { value: Array.from({ length: WAVE_COUNT }, () => new THREE.Vector4()) },
    uPhases: { value: Array.from(WAVE_PHASES) },
    uTime: { value: 0 },
    uOffset: { value: new THREE.Vector2() },
    uDeep: { value: new THREE.Color('#0b2a38') },
    uShallow: { value: new THREE.Color('#1d5560') },
    uSkyZenith: { value: new THREE.Color() },
    uSkyHorizon: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color('#fff4e0') },
    uSunStrength: { value: 1 },
    uDaylight: { value: 1 },
    uFoam: { value: 0.5 },
    uAmplitude: { value: 1 },
    uFogColor: { value: new THREE.Color() },
    uFogNear: { value: 100 },
    uFogFar: { value: 20000 },
  }
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader })
  const mesh = new THREE.Mesh(radialGeometry(), material)
  mesh.frustumCulled = false
  return { mesh, uniforms }
}

/** Wellenparameter (Float32Array aus waveParams) in die Uniforms schreiben. */
export function setOceanWaves(uniforms, params) {
  let amp = 0
  for (let i = 0; i < WAVE_COUNT; i++) {
    const o = i * 4
    uniforms.uWaves.value[i].set(params[o], params[o + 1], params[o + 2], params[o + 3])
    amp += params[o + 2]
  }
  uniforms.uAmplitude.value = amp
}
