// A photographed sky: the backdrop you see and the light the scene is lit by
// come from the same HDR panorama, so reflections and ambient colour match.
//
// Two files (see public/assets/CREDITS.md):
//   env - a 1k HDR, used for image-based lighting. The sun in it is clamped out:
//         the directional light is the sun, and counting it twice would both
//         over-light the scene and put fireflies in every reflection.
//   map - the upper hemisphere as an 8-bit image holding pow(radiance / 8, 1/2.2),
//         decoded back to linear here so the sun and cloud edges still bloom.
import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useLoader, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'
import { THEME } from '../game/themes.js'
import { HAZE_GLSL } from '../game/haze.js'
import { NOISE_GLSL } from '../game/glsl.js'

const asset = (p) => import.meta.env.BASE_URL + 'assets/' + p
const UP = new THREE.Vector3(0, 1, 0)

// The sun's direction once the panorama is turned by `yaw` about the vertical.
export function photoSunDir(photo) {
  return new THREE.Vector3(...photo.sunDir).applyAxisAngle(UP, photo.yaw || 0).toArray()
}

// Linear haze colour that meets the panorama's horizon exactly.
export function photoHorizon(photo) {
  const k = photo.gain ?? 1
  return new THREE.Color().setRGB(photo.horizon[0] * k, photo.horizon[1] * k, photo.horizon[2] * k, THREE.LinearSRGBColorSpace)
}

const VS = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

// Two of the panoramas are bare evening sky. `photo.clouds` puts high cloud over them:
// wind-combed streaks and a broken, rippled sheet, lit from the sun's side.
//   { streaks, sheet, lit, shade } - cover 0..1 for each, linear colours
// The shapes are worked out once into a map of the upper hemisphere: they are far too
// many octaves of noise to run on every pixel of sky every frame.
const CLOUDS = THEME.sky.photo?.clouds
const f3 = (a) => `vec3(${a.map((n) => n.toFixed(4)).join(', ')})`
const CLOUD_PARS = CLOUDS ? 'uniform sampler2D uClouds;' : ''
const CLOUD_BAKE = CLOUDS
  ? /* glsl */ `
  varying vec2 vUv;
  ${NOISE_GLSL}
  float fib(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 6; i++) {
      s += a * srNoise(p);
      p = mat2(1.62, 1.18, -1.18, 1.62) * p + 3.7;
      a *= 0.5;
    }
    return s;
  }
  vec2 cloudAt(vec2 p) {
    vec2 w = vec2(fib(p * 0.5), fib(p * 0.5 + 19.0)) - 0.5;
    // streaks, combed along the wind
    vec2 c = mat2(0.86, 0.51, -0.51, 0.86) * p + w * 1.3;
    float st = fib(vec2(c.x * 0.45, c.y * 2.6)) * 0.7 + fib(vec2(c.x * 1.6, c.y * 9.0)) * 0.3;
    float band = smoothstep(0.3, 0.7, srNoise(p * 0.33 + 4.0));
    float streak = smoothstep(${(0.72 - 0.4 * CLOUDS.streaks).toFixed(3)}, 0.86, st * (0.55 + 0.6 * band));
    // the sheet: small rounded cells in patches
    float patchy = smoothstep(${(0.76 - 0.42 * CLOUDS.sheet).toFixed(3)}, 0.8, fib(p * 0.42 + 40.0));
    float cells = fib(p * 3.1 + w * 1.1);
    float sheet = patchy * smoothstep(0.34, 0.66, cells);
    return vec2(streak * 0.6, sheet);
  }
  void main() {
    vec2 q = vUv * 2.0 - 1.0;
    float r2 = dot(q, q);
    vec3 d = vec3(2.0 * q.x, 1.0 - r2, 2.0 * q.y) / (1.0 + r2);
    vec2 p = d.xz / (max(d.y, 0.0) + 0.16) * 1.5;
    vec2 k = cloudAt(p);
    gl_FragColor = vec4(1.0 - (1.0 - k.x) * (1.0 - k.y * 0.85), cloudAt(p + ${`normalize(vec2(${THEME.sun.dir[0].toFixed(4)}, ${THEME.sun.dir[2].toFixed(4)}))`} * 0.09).y, 0.0, 1.0);
  }`
  : ''
const CLOUD_GLSL = CLOUDS
  ? /* glsl */ `
    if (d.y > 0.0) {
      vec3 S = ${f3(THEME.sun.dir)};
      vec2 k = texture2D(uClouds, d.xz / (1.0 + d.y) * 0.5 + 0.5).rg;
      float a = k.r;
      float thick = k.g;
      float near = max(dot(d, normalize(S)), 0.0);
      vec3 lit = ${f3(CLOUDS.lit)} * (1.0 + 1.6 * pow(near, 6.0));
      vec3 cloud = mix(lit, ${f3(CLOUDS.shade)} * (1.0 + pow(near, 4.0)), smoothstep(0.25, 1.0, thick) * 0.75);
      col = mix(col, cloud, a * smoothstep(0.02, 0.2, d.y) * 0.9);
    }`
  : ''

const FS = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uYaw;
  uniform float uGain;
  uniform vec3 uHorizon;
  uniform float uBlend;
  varying vec3 vDir;
  ${HAZE_GLSL}
  ${CLOUD_PARS}
  float max3(vec3 v) { return max(v.r, max(v.g, v.b)); }
  void main() {
    vec3 d = normalize(vDir);
    float c = cos(uYaw), s = sin(uYaw);
    // undo the panorama's turn to find where this direction was photographed
    vec3 q = vec3(d.x * c - d.z * s, d.y, d.x * s + d.z * c);
    float u = atan(q.z, q.x) * 0.15915494 + 0.5;
    float v = clamp(asin(clamp(q.y, -1.0, 1.0)) * 0.63661977, 0.004, 1.0);
    // The 8-bit panorama shows its compression blocks in plain blue sky. Average
    // each pixel with the neighbours that nearly match it: that melts the blocks
    // and leaves every cloud edge where it was.
    vec2 px = 1.0 / vec2(textureSize(uMap, 0));
    vec3 here = textureLod(uMap, vec2(u, v), 0.0).rgb;
    vec3 mid = textureLod(uMap, vec2(u, v), 1.0).rgb;
    vec3 sum = here;
    float wsum = 1.0;
    float turn = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * 6.2832;
    for (int i = 0; i < 14; i++) {
      float a = turn + float(i) * 2.39996;
      float r = 2.0 + 17.0 * sqrt((float(i) + 0.5) / 14.0);
      vec3 t = textureLod(uMap, vec2(u, v) + vec2(cos(a), sin(a)) * r * px, 1.0).rgb;
      float diff = max3(abs(t - mid)) / 0.022;
      float w = exp(-diff * diff);
      sum += t * w;
      wsum += w;
    }
    vec3 enc = sum / wsum;
    vec3 col = pow(enc, vec3(2.2)) * 8.0 * uGain;
    ${CLOUD_GLSL}
    // the last degrees above the horizon, and everything below it, settle into
    // the haze colour so distant ground has something to fade to
    col = mix(hazeColor(uHorizon, d), col, smoothstep(0.0, uBlend, d.y));
    // half a step of noise so the long gradients don't band
    col *= 1.0 + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.012;
    gl_FragColor = vec4(col, 1.0);
  }
`

// kept for as long as the renderer is: the sky never changes without a page load
const baked = new WeakMap()
function bakeClouds(gl) {
  if (baked.has(gl)) return baked.get(gl)
  const target = new THREE.WebGLRenderTarget(3072, 3072, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 })
  const quad = new FullScreenQuad(new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: CLOUD_BAKE,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  }))
  const prev = gl.getRenderTarget()
  gl.setRenderTarget(target)
  quad.render(gl)
  gl.setRenderTarget(prev)
  quad.material.dispose()
  quad.dispose()
  baked.set(gl, target)
  return target
}

export default function PhotoSky() {
  const photo = THEME.sky.photo
  const group = useRef(null)
  const scene = useThree((s) => s.scene)
  const gl = useThree((s) => s.gl)
  const clouds = useMemo(() => (CLOUDS ? bakeClouds(gl) : null), [gl])
  const env = useLoader(HDRLoader, asset(photo.env), (l) => l.setDataType(THREE.FloatType))
  const map = useLoader(THREE.TextureLoader, asset(photo.map))

  useEffect(() => {
    // clamp the sun out of the lighting panorama (once; the loader caches it)
    if (!env.userData.clamped) {
      const d = env.image.data
      const cap = photo.envClamp ?? 24
      for (let i = 0; i < d.length; i++) if (d[i] > cap) d[i] = cap
      // The panorama is all sky, above and below. Put this track's own ground in
      // the lower half, as bright as that ground is with the sun and sky on it:
      // it is the light that reaches walls, tree trunks and the car's flanks.
      if (photo.bounce) {
        const { width: w, height: h } = env.image
        const sky = [0, 0, 0]
        let sum = 0
        for (let y = 0; y < h / 2; y++) {
          const el = ((0.5 - (y + 0.5) / h) * Math.PI)
          const wt = Math.sin(el) * Math.cos(el)
          for (let x = 0; x < w; x += 8) {
            const i = (y * w + x) * 4
            for (let c = 0; c < 3; c++) sky[c] += d[i + c] * wt
            sum += wt
          }
        }
        const sun = new THREE.Color(THEME.sun.color).toArray()
        const ground = new THREE.Color(photo.bounce).toArray()
        const direct = (THEME.sun.intensity * THEME.sun.dir[1]) / Math.PI / (photo.envIntensity ?? 1)
        for (let y = Math.floor(h / 2); y < h; y++) {
          const t = Math.min(1, (y - h / 2) / (h * 0.02))
          for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 4
            for (let c = 0; c < 3; c++) {
              const g = ground[c] * (sky[c] / sum + direct * sun[c])
              d[i + c] += (g - d[i + c]) * t
            }
          }
        }
      }
      env.userData.clamped = true
      env.needsUpdate = true
    }
    env.mapping = THREE.EquirectangularReflectionMapping
    const prev = { e: scene.environment, i: scene.environmentIntensity, r: scene.environmentRotation.clone() }
    scene.environment = env
    scene.environmentIntensity = photo.envIntensity ?? 1
    scene.environmentRotation.set(0, photo.yaw || 0, 0)
    return () => {
      scene.environment = prev.e
      scene.environmentIntensity = prev.i
      scene.environmentRotation.copy(prev.r)
    }
  }, [env, scene, photo])

  const uniforms = useMemo(() => {
    map.colorSpace = THREE.NoColorSpace
    map.wrapS = THREE.RepeatWrapping
    map.wrapT = THREE.ClampToEdgeWrapping
    map.minFilter = THREE.LinearMipmapLinearFilter
    map.generateMipmaps = true
    map.needsUpdate = true
    return {
      uMap: { value: map },
      uYaw: { value: photo.yaw || 0 },
      uGain: { value: photo.gain ?? 1 },
      uClouds: { value: clouds?.texture ?? null },
      uHorizon: { value: photoHorizon(photo) },
      uBlend: { value: photo.blend ?? 0.07 },
    }
  }, [map, photo, clouds])

  useFrame(({ camera }) => {
    if (group.current) group.current.position.copy(camera.position)
  })

  return (
    <group ref={group}>
      <mesh renderOrder={-10} frustumCulled={false}>
        <sphereGeometry args={[1600, 48, 32]} />
        <shaderMaterial
          vertexShader={VS}
          fragmentShader={FS}
          uniforms={uniforms}
          side={THREE.BackSide}
          depthWrite={false}
          fog={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  )
}
