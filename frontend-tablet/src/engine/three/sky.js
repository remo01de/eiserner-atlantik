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
  uniform float uCloudCover;
  uniform float uTime;
  uniform vec2 uWindDir;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunVisible;
  uniform vec3 uMoonDir;
  uniform vec3 uMoonColor;
  uniform float uMoonVisible;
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

  float cloudFbm(vec2 p) {
    float v = 0.0;
    float a = 0.54;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += a * cloudNoise(p);
      p = rot * p * 2.08 + vec2(3.1, 1.7);
      a *= 0.48;
    }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y, 0.0, 1.0);
    vec3 col = mix(uHorizon, uZenith, pow(h, 0.45));

    // Sonne + atmosphärischer Rayleigh/Mie-Lichthof am Taghimmel
    float s = max(dot(d, uSunDir), 0.0);
    float horizonGlow = pow(1.0 - h, 3.0) * pow(s, 3.0) * 0.28 * uSunVisible * (1.0 - uFog * 0.6);
    col += uSunColor * (horizonGlow + pow(s, 9.0) * 0.36 * uSunVisible * (1.0 - uCloudCover * 0.45));
    col += uSunColor * smoothstep(0.9995, 0.99982, s) * 4.6 * uSunVisible * (1.0 - uFog * 0.8) * (1.0 - uCloudCover * 0.65);

    // Mond + Mondhalo bei Nacht
    if (uMoonVisible > 0.01) {
      float m = max(dot(d, uMoonDir), 0.0);
      col += uMoonColor * pow(m, 18.0) * 0.22 * uMoonVisible * (1.0 - uFog * 0.7);
      col += uMoonColor * pow(m, 160.0) * 0.55 * uMoonVisible * (1.0 - uFog * 0.8);
      col += uMoonColor * smoothstep(0.99968, 0.99988, m) * 2.6 * uMoonVisible * (1.0 - uFog * 0.85) * (1.0 - uCloudCover * 0.5);
    }

    // Hohe Cirrus-Schleier (feine, windgezogene Höhenwolken bei Tag)
    float dayLit = smoothstep(0.02, 0.28, max(uHorizon.r, uHorizon.b));
    float cirrusFade = dayLit * smoothstep(0.05, 0.28, h) * (1.0 - smoothstep(0.4, 0.85, uFog));
    if (cirrusFade > 0.005) {
      vec2 wPerp = vec2(-uWindDir.y, uWindDir.x);
      vec2 cp = d.xz / (h + 0.32);
      vec2 cuv = vec2(dot(cp, uWindDir) * 0.65, dot(cp, wPerp) * 2.4) + vec2(uTime * 0.0018, 3.7);
      float cirrus = smoothstep(0.54, 0.82, cloudFbm(cuv));
      vec3 cirrusCol = mix(uHorizon * 1.2, vec3(0.98, 0.97, 0.95), 0.45) + uSunColor * (0.14 * pow(s, 4.0) * uSunVisible);
      col = mix(col, cirrusCol, cirrus * cirrusFade * 0.34);
    }

    // Strukturierte, plastische Kumulus-/Stratocumulus-Wolkendecke mit gerichteter Sonnen-Schattierung
    float cloudLit = max(dayLit, uMoonVisible * 0.42);
    float cloudFade = cloudLit * smoothstep(0.02, 0.2, h) * (1.0 - smoothstep(0.45, 0.88, uFog));
    if (cloudFade > 0.005 && uCloudCover > 0.04) {
      vec2 drift = uWindDir * (uTime * 0.0045);
      vec2 p = d.xz / (h + 0.21);
      vec2 uv = p * vec2(1.4, 1.8) + drift + vec2(4.0, 11.0);
      float base = cloudFbm(uv);
      float detail = cloudNoise(uv * 3.6 - drift * 1.8);
      float density = base * 0.76 + detail * 0.24;
      float threshold = mix(0.64, 0.3, uCloudCover);
      float cover = smoothstep(threshold, threshold + 0.24, density);
      // Gerichtete Selbstschattierung Richtung Sonne für helle Oberkanten & kühle Wolkenbasen
      vec2 sunStep = normalize(uSunDir.xz + vec2(1e-4)) * 0.14;
      float sunSample = cloudFbm(uv + sunStep);
      float sunRim = clamp((density - sunSample) * 2.4 + 0.55, 0.0, 1.0);
      float topLight = smoothstep(threshold, threshold + 0.34, density);
      vec3 baseShadow = mix(uFogColor * 0.54, uZenith * 0.52, 0.42);
      vec3 sunlitTop = mix(uHorizon * 1.24, vec3(0.99, 0.98, 0.95), 0.35 * dayLit);
      vec3 cloud = mix(baseShadow, sunlitTop, clamp(topLight * 0.65 + sunRim * 0.45, 0.0, 1.0) * (1.0 - uCloudCover * 0.26));
      // Silberner Sonnenrand (Forward Scattering) an Wolkenkanten
      cloud += uSunColor * (0.38 * pow(s, 6.0) * uSunVisible * (1.0 - cover * 0.55));
      if (uMoonVisible > 0.01) {
        float m = max(dot(d, uMoonDir), 0.0);
        cloud += uMoonColor * (0.16 * pow(m, 6.0) * uMoonVisible);
      }
      col = mix(col, cloud, cover * cloudFade * mix(0.68, 0.92, uCloudCover));
    }

    // Atmosphärischer Dunst am Horizont (erhält Nacht-Horizontkontrast für Schiffssilhouetten)
    float hazeHeight = 0.13 + 0.52 * uFog + 0.08 * uCloudCover;
    float haze = 1.0 - smoothstep(0.0, hazeHeight, d.y);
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
    uCloudCover: { value: 0.45 },
    uTime: { value: 0 },
    uWindDir: { value: new THREE.Vector2(1, 0) },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color('#fff1d6') },
    uSunVisible: { value: 1 },
    uMoonDir: { value: new THREE.Vector3(-0.4, 0.6, 0.7).normalize() },
    uMoonColor: { value: new THREE.Color('#c2d8f5') },
    uMoonVisible: { value: 0 },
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
  dayZenith: new THREE.Color('#3b6a9a'),
  dayHorizon: new THREE.Color('#aebfcd'),
  duskZenith: new THREE.Color('#1d2d4b'),
  duskHorizon: new THREE.Color('#c98b5f'),
  nightZenith: new THREE.Color('#050b14'),
  nightHorizon: new THREE.Color('#142233'),
  overcastZenith: new THREE.Color('#3d4954'),
  overcastHorizon: new THREE.Color('#7a8792'),
  fogDay: new THREE.Color('#97a5af'),
  fogNight: new THREE.Color('#101c29'),
}

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/**
 * Himmelsfarben für eine Sonnenhöhe, Nebeldichte und Bewölkung.
 * @returns {{ zenith, horizon, fog, daylight, dusk }}
 */
export function skyColors(sunElevation, fogDensity, cloudCover = 0.45) {
  const daylight = smooth(-10, 8, sunElevation)
  const dusk = Math.max(0, 1 - Math.abs(sunElevation - -1) / 9) // Rötung um den Sonnenauf-/-untergang
  const storm = Math.max(0, Math.min(1, (cloudCover - 0.45) / 0.55)) * daylight
  const zenith = C.nightZenith.clone().lerp(C.dayZenith, daylight).lerp(C.duskZenith, dusk * 0.38).lerp(C.overcastZenith, storm * 0.65)
  const horizon = C.nightHorizon.clone().lerp(C.dayHorizon, daylight).lerp(C.duskHorizon, dusk * 0.62).lerp(C.overcastHorizon, storm * 0.55)
  const fogBase = C.fogNight.clone().lerp(C.fogDay, daylight).lerp(C.overcastHorizon, storm * 0.35)
  const fog = horizon.clone().lerp(fogBase, Math.min(1, fogDensity * 1.35 + 0.28))
  return { zenith, horizon, fog, daylight, dusk }
}
