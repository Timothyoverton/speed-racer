// Standing grass around the camera.
//
// One fixed field of tufts, tiled in world space: each tuft has a place inside an
// S-metre square, and the vertex shader puts it in whichever repeat of that square
// is nearest the camera. Nothing is uploaded per frame, tufts never move, and the
// field is always exactly where it can be seen. A mask drawn once from the track
// keeps it off the tarmac.
import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { TRACK } from '../game/track.js'
import { GROUND_Y } from '../game/trackVisuals.js'
import { NOISE_GLSL } from '../game/glsl.js'
import { THEME } from '../game/themes.js'
import { SHORE_PARS, shoreUniforms } from '../game/shore.js'

const SPEC = THEME.tufts

// White where grass may grow: everywhere but under road that lies on the ground.
function growthMask() {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
  for (const t of TRACK.tiles) {
    x0 = Math.min(x0, t.pos[0]); x1 = Math.max(x1, t.pos[0])
    z0 = Math.min(z0, t.pos[2]); z1 = Math.max(z1, t.pos[2])
  }
  x0 -= 40; x1 += 40; z0 -= 40; z1 += 40
  const c = document.createElement('canvas')
  c.width = c.height = 2048
  const g = c.getContext('2d')
  g.fillStyle = '#fff'
  g.fillRect(0, 0, 2048, 2048)
  g.setTransform(2048 / (x1 - x0), 0, 0, 2048 / (z1 - z0), (-x0 * 2048) / (x1 - x0), (-z0 * 2048) / (z1 - z0))
  g.strokeStyle = '#000'
  g.lineWidth = TRACK.roadWidth + 2 * 1.15
  for (const t of TRACK.tiles) {
    if (t.pos[1] - t.size[2] * 0.5 * Math.abs(Math.sin(t.pitch || 0)) - GROUND_Y > 1.4) continue
    const dx = (Math.sin(t.rot[1]) * (t.size[2] + 1)) / 2
    const dz = (Math.cos(t.rot[1]) * (t.size[2] + 1)) / 2
    g.beginPath()
    g.moveTo(t.pos[0] - dx, t.pos[2] - dz)
    g.lineTo(t.pos[0] + dx, t.pos[2] + dz)
    g.stroke()
  }
  const tex = new THREE.CanvasTexture(c)
  tex.flipY = false
  tex.generateMipmaps = false
  tex.minFilter = THREE.LinearFilter
  return { tex, rect: new THREE.Vector4(x0, z0, 1 / (x1 - x0), 1 / (z1 - z0)) }
}

// A tuft: a few bent, tapering blades leaning out from one root.
function tuft(blades, segs) {
  const pos = [], up = [], idx = []
  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * Math.PI * 2 + b * 1.7
    const ca = Math.cos(a), sa = Math.sin(a)
    const h = 0.7 + 0.3 * ((b * 0.618) % 1)
    const w = 0.055
    const lean = 0.28 + 0.3 * ((b * 0.381) % 1)
    const base = pos.length / 3
    for (let s = 0; s <= segs; s++) {
      const t = s / segs
      const r = 0.06 + lean * t * t
      const half = w * (1 - t * 0.92)
      for (const side of [-1, 1]) {
        pos.push(ca * r - sa * half * side, h * t * (1 - 0.12 * t), sa * r + ca * half * side)
        up.push(t)
      }
      if (s < segs) {
        const k = base + s * 2
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2)
      }
    }
  }
  return { pos, up, idx }
}

export default function Grass() {
  const { geometry, material, time } = useMemo(() => {
    const S = SPEC.span
    const g = new THREE.InstancedBufferGeometry()
    const t = tuft(SPEC.blades ?? 4, 2)
    g.setAttribute('position', new THREE.Float32BufferAttribute(t.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(t.pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
    g.setAttribute('aUp', new THREE.Float32BufferAttribute(t.up, 1))
    g.setIndex(t.idx)
    const seed = new Float32Array(SPEC.count * 4)
    // a jittered grid covers evenly; pure random leaves holes
    const n = Math.ceil(Math.sqrt(SPEC.count))
    let a = 7
    const rand = () => {
      a = (a * 1664525 + 1013904223) >>> 0
      return a / 4294967296
    }
    for (let i = 0; i < SPEC.count; i++) {
      seed[i * 4] = ((i % n) + rand()) / n
      seed[i * 4 + 1] = (Math.floor(i / n) + rand()) / n
      seed[i * 4 + 2] = rand()
      seed[i * 4 + 3] = rand()
    }
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4))
    g.instanceCount = SPEC.count

    const mask = growthMask()
    const time = { value: 0 }
    const m = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, side: THREE.DoubleSide, envMapIntensity: SPEC.env ?? 0.8 })
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, shoreUniforms, {
        uTime: time,
        uMask: { value: mask.tex },
        uMaskRect: { value: mask.rect },
        uRoot: { value: new THREE.Color(SPEC.root) },
        uTip: { value: new THREE.Color(SPEC.tip) },
        uDry: { value: new THREE.Color(SPEC.dry) },
      })
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          ${NOISE_GLSL}
          ${SHORE_PARS}
          attribute vec4 aSeed;
          attribute float aUp;
          uniform float uTime;
          uniform sampler2D uMask;
          uniform vec4 uMaskRect;
          uniform vec3 uRoot, uTip, uDry;
          varying vec3 vTuft;`,
        )
        .replace(
          '#include <begin_vertex>',
          `
          vec3 transformed;
          {
            const float S = ${S.toFixed(1)};
            vec3 ahead = -vec3(viewMatrix[0][2], 0.0, viewMatrix[2][2]);
            vec2 mid = cameraPosition.xz + normalize(ahead.xz + 1e-5) * S * 0.36;
            vec2 root = mid + mod(aSeed.xy * S - mid + S * 0.5, S) - S * 0.5;
            float clump = srFbm(root * ${(SPEC.clump ?? 0.16).toFixed(3)});
            float grow = smoothstep(${(SPEC.cover ?? 0.0).toFixed(3)}, ${((SPEC.cover ?? 0.0) + 0.16).toFixed(3)}, clump + aSeed.z * 0.1);
            grow *= step(0.5, textureLod(uMask, (root - uMaskRect.xy) * uMaskRect.zw, 0.0).r);
            ${SHORE_PARS ? 'grow *= step(seaward(root), -10.0);' : ''}
            float far = distance(root, cameraPosition.xz);
            grow *= 1.0 - smoothstep(S * 0.55, S * 0.84, far + aSeed.w * S * 0.12);
            float h = ${SPEC.height.toFixed(3)} * (0.55 + 0.9 * aSeed.z) * (0.6 + 0.8 * clump) * grow;
            float ca = cos(aSeed.w * 6.2832), sa = sin(aSeed.w * 6.2832);
            // blades broaden with distance so they don't thin out to nothing
            float wide = ${(SPEC.width ?? 1).toFixed(2)} * (1.0 + far * 0.02) * step(0.001, grow);
            vec3 q = vec3(position.x * ca - position.z * sa, position.y, position.x * sa + position.z * ca);
            float gust = sin(uTime * 1.7 + root.x * 0.21 + root.y * 0.17) * 0.5 + sin(uTime * 3.9 + root.x * 0.9 - root.y * 0.6) * 0.2;
            q.xz *= ${(SPEC.height * 0.9).toFixed(3)} * wide;
            q.y *= h;
            q.xz += vec2(0.8, 0.5) * gust * aUp * aUp * h * 0.28;
            transformed = vec3(root.x, ${GROUND_Y.toFixed(4)} - 0.02, root.y) + q;
            vec3 tone = mix(uTip, uDry, smoothstep(0.35, 0.75, srFbm(root * 0.045 + 3.0) + (aSeed.z - 0.5) * 0.25));
            vTuft = mix(uRoot, tone, aUp * 0.85 + 0.15) * (0.82 + 0.36 * aSeed.w);
          }`,
        )
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTuft;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = vTuft;')
        // both faces of a blade take the light its patch of ground takes
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;\nfloat faceDirection = 1.0;')
    }
    m.customProgramCacheKey = () => 'tufts'
    return { geometry: g, material: m, time }
  }, [])

  useFrame((_, dt) => {
    time.value += Math.min(dt, 0.05)
  })

  return <mesh geometry={geometry} material={material} frustumCulled={false} receiveShadow />
}
