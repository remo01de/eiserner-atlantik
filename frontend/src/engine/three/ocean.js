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
  uniform float uAmplitude;
  varying vec3 vWorld;
  varying float vHeight;
  varying vec2 vPlane;
  varying float vSteep;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vec2 p = vec2(wp.x, -wp.z) + uOffset;
    float dist = length(wp.xz - cameraPosition.xz);
    float h = 0.0;
    float steep = 0.0;
    if (dist < ${WAVE_FADE_END.toFixed(1)}) {
      float fade = 1.0 - smoothstep(900.0, ${WAVE_FADE_END.toFixed(1)}, dist);
      for (int i = 0; i < WAVES; i++) {
        vec4 w = uWaves[i];
        float ph = dot(w.xy, p) - w.w * uTime + uPhases[i];
        float s = sin(ph);
        // Leicht geschärfte Wellenkämme und breitere Täler (Gerstner-Anmutung)
        float sharp = s + 0.18 * (s * s - 0.5);
        h += w.z * sharp;
        steep += max(0.0, s) * w.z * length(w.xy);
      }
      h *= fade;
      steep *= fade;
    }
    wp.y += h;
    vHeight = h;
    vPlane = p;
    vWorld = wp.xyz;
    vSteep = steep;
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
  uniform vec3 uMoonDir;
  uniform vec3 uMoonColor;
  uniform float uMoonStrength;
  uniform vec2 uWindDir;
  uniform float uDaylight;
  uniform float uFoam;
  uniform float uAmplitude;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;
  varying vec3 vWorld;
  varying float vHeight;
  varying vec2 vPlane;
  varying float vSteep;

  float foamHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }

  float foamNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(foamHash(i), foamHash(i + vec2(1.0, 0.0)), f.x),
               mix(foamHash(i + vec2(0.0, 1.0)), foamHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }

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
      float ph = dot(w.xy, vPlane) - w.w * uTime + uPhases[i];
      float c = w.z * cos(ph) * (1.0 + 0.36 * sin(ph));
      slope += c * w.xy * aa;
    }
    // Mehrschichtige, unregelmäßige Windkräuselung in der Nähe
    float rippleAA = 1.0 - smoothstep(0.04, 0.22, footprint * 0.35);
    if (rippleAA > 0.0) {
      vec2 q = vPlane * 0.85;
      slope += 0.042 * rippleAA * vec2(
        cos(q.x * 1.7 + uTime * 1.3) + 0.7 * cos((q.x * 1.3 + q.y * 0.9) * 2.4 - uTime * 1.9) + 0.45 * cos((q.x * 0.6 - q.y * 1.6) * 3.7 + uTime * 2.5),
        cos(q.y * 1.9 - uTime * 1.1) + 0.7 * cos((q.x * 0.8 - q.y * 1.4) * 2.2 + uTime * 1.7) + 0.45 * cos((q.x * 1.5 + q.y * 0.7) * 3.5 - uTime * 2.3)
      );
    }
    // Weltnormale (x = Ost, y = oben, z = −Nord)
    vec3 N = normalize(vec3(-slope.x, 1.0, slope.y));
    vec3 V = normalize(cameraPosition - vWorld);
    float ndv = max(dot(N, V), 0.0);
    float fresnel = 0.025 + 0.975 * pow(1.0 - ndv, 5.0);
    vec3 R = reflect(-V, N);
    float up = clamp(R.y, 0.0, 1.0);
    vec3 sky = mix(uSkyHorizon, uSkyZenith, pow(up, 0.5));
    float crest = clamp(vHeight / max(uAmplitude, 0.05) * 0.5 + 0.5, 0.0, 1.0);
    // Tiefes, kaltes Atlantikblau mit feinerer Nacht-Abstufung zwischen Tal und Kamm
    float nightLift = mix(0.14 + 0.14 * crest, 1.0, uDaylight);
    vec3 body = mix(uDeep, uShallow, crest * 0.68) * nightLift;
    // Leichte Unterwasser-Lichtstreuung (Subsurface) durch steile Wellenkämme bei Tageslicht
    body += vec3(0.06, 0.21, 0.22) * smoothstep(0.5, 0.94, crest) * uDaylight * (0.45 + 0.55 * (1.0 - ndv));
    vec3 col = mix(body, sky, fresnel);

    if (uSunStrength > 0.0) {
      float sunDot = max(dot(R, uSunDir), 0.0);
      float spec = 2.8 * pow(sunDot, 340.0) + 0.62 * pow(sunDot, 55.0) + 0.11 * pow(sunDot, 14.0);
      col += uSunColor * spec * uSunStrength;
    }
    // Mondlichtreflexion (silberner Mondpfad auf den Wellenflanken bei Nacht)
    if (uMoonStrength > 0.0) {
      float moonDot = max(dot(R, uMoonDir), 0.0);
      float moonGlint = 1.65 * pow(moonDot, 190.0) + 0.34 * pow(moonDot, 36.0) + 0.06 * pow(moonDot, 10.0);
      col += uMoonColor * moonGlint * uMoonStrength;
    }

    // Ausgeprägte Schaumkronen (Whitecaps) und windgezogene Schaumstreifen (Langmuir-Streifen)
    float steepBoost = smoothstep(0.11, 0.38, vSteep);
    float foamDrive = clamp(uFoam * 1.15 + 0.14 * uDaylight, 0.0, 1.0);
    float crestMask = smoothstep(0.56, 0.88, crest + steepBoost * 0.24) * foamDrive;
    float streakBase = smoothstep(0.2, 0.8, foamDrive) * 0.38;
    if (crestMask > 0.01 || streakBase > 0.01) {
      float foamAA = 1.0 - smoothstep(0.08, 0.48, footprint * 0.14);
      float foamVal = 0.0;
      if (foamAA > 0.01) {
        vec2 wPerp = vec2(-uWindDir.y, uWindDir.x);
        vec2 uvAlong = vec2(dot(vPlane, uWindDir), dot(vPlane, wPerp));
        vec2 drift = vec2(-uTime * 0.75, 0.0);
        float n1 = foamNoise(uvAlong * vec2(0.12, 0.26) + drift * 0.35);
        float n2 = foamNoise(uvAlong * vec2(0.36, 0.52) + drift + n1 * 1.4);
        float patchMask = smoothstep(0.3, 0.72, n1 * 0.52 + n2 * 0.48);
        // Windgezogene Schaumfäden
        float streakNoise = foamNoise(vec2(uvAlong.x * 0.025 - uTime * 0.06, uvAlong.y * 0.16 + n1 * 0.7));
        float streaks = smoothstep(0.62, 0.84, streakNoise) * streakBase * (0.48 + 0.52 * crest);
        foamVal = mix(crestMask * 0.38, clamp(crestMask * patchMask * 1.28 + streaks, 0.0, 1.0), foamAA);
      } else {
        foamVal = crestMask * 0.38;
      }
      vec3 foamCol = vec3(0.91, 0.94, 0.96) * (0.24 + 0.76 * uDaylight) + uSunColor * (0.12 * uSunStrength) + uMoonColor * (0.18 * uMoonStrength);
      col = mix(col, foamCol, foamVal * 0.92);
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
    uDeep: { value: new THREE.Color('#092534') },
    uShallow: { value: new THREE.Color('#1c5561') },
    uSkyZenith: { value: new THREE.Color() },
    uSkyHorizon: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color('#fff4e0') },
    uSunStrength: { value: 1 },
    uMoonDir: { value: new THREE.Vector3(-0.4, 0.6, 0.7).normalize() },
    uMoonColor: { value: new THREE.Color('#b6d0f2') },
    uMoonStrength: { value: 0 },
    uWindDir: { value: new THREE.Vector2(1, 0) },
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
