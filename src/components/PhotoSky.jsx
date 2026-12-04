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
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'
import { THEME } from '../game/themes.js'
import { HAZE_GLSL } from '../game/haze.js'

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

const FS = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uYaw;
  uniform float uGain;
  uniform vec3 uHorizon;
  uniform float uBlend;
  varying vec3 vDir;
  ${HAZE_GLSL}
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
    // the last degrees above the horizon, and everything below it, settle into
    // the haze colour so distant ground has something to fade to
    col = mix(hazeColor(uHorizon, d), col, smoothstep(0.0, uBlend, d.y));
    // half a step of noise so the long gradients don't band
    col *= 1.0 + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.012;
    gl_FragColor = vec4(col, 1.0);
  }
`

export default function PhotoSky() {
  const photo = THEME.sky.photo
  const group = useRef(null)
  const scene = useThree((s) => s.scene)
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
      uHorizon: { value: photoHorizon(photo) },
      uBlend: { value: photo.blend ?? 0.07 },
    }
  }, [map, photo])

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
