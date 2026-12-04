// Where the land stops on a coastal track.
//
// The sea follows the road: land reaches a wandering distance either side of it and
// everything past that is water, infield included. Worked out once on a grid, as metres
// seaward (negative on land), and shared by the water, the sand beside it and whatever
// decides where things may stand, so none of them can disagree.
import * as THREE from 'three'
import { TRACK } from './track.js'
import { THEME } from './themes.js'
import { BOUNDS } from './trackVisuals.js'

const SEA = THEME.scenery?.sea
const N = 448
const [cx, , cz] = BOUNDS.center
const HALF = BOUNDS.radius + 320
const STEP = (2 * HALF) / (N - 1)

function hash(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453
  return s - Math.floor(s)
}
function noise(x, z) {
  const i = Math.floor(x), j = Math.floor(z)
  let u = x - i, v = z - j
  u = u * u * (3 - 2 * u)
  v = v * v * (3 - 2 * v)
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v
}

const field = (() => {
  if (!SEA) return null
  const out = new Float32Array(N * N)
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x = cx - HALF + i * STEP, z = cz - HALF + j * STEP
      let d2 = Infinity
      for (const t of TRACK.tiles) {
        const a = x - t.pos[0], b = z - t.pos[2]
        const q = a * a + b * b
        if (q < d2) d2 = q
      }
      // long bays and headlands, then a ragged edge
      const bay = Math.min(1, Math.max(0, (noise(x / 150 + 3.7, z / 150 + 8.1) - 0.36) / 0.4))
      const land = TRACK.roadWidth / 2 + SEA.near + (SEA.far - SEA.near) * bay * bay + (noise(x / 31, z / 31) - 0.5) * 14
      out[j * N + i] = Math.sqrt(d2) - land
    }
  }
  return out
})()

// Metres out to sea at (x, z), negative on land.
export function seaward(x, z) {
  if (!field) return -1e3
  const u = (x - cx + HALF) / STEP, v = (z - cz + HALF) / STEP
  // the far islands stand outside the grid
  if (u < 0 || v < 0 || u >= N - 1 || v >= N - 1) return -1e3
  const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * N + i
  return (field[k] * (1 - a) + field[k + 1] * a) * (1 - b) + (field[k + N] * (1 - a) + field[k + N + 1] * a) * b
}

export const shoreUniforms = {}
if (field) {
  const half = new Uint16Array(field.length)
  for (let i = 0; i < field.length; i++) half[i] = THREE.DataUtils.toHalfFloat(field[i])
  const t = new THREE.DataTexture(half, N, N, THREE.RedFormat, THREE.HalfFloatType)
  t.minFilter = t.magFilter = THREE.LinearFilter
  t.needsUpdate = true
  shoreUniforms.uShore = { value: t }
}

// GLSL: seaward(world xz)
export const SHORE_PARS = field
  ? /* glsl */ `
  uniform sampler2D uShore;
  float seaward(vec2 p) {
    return texture2D(uShore, ((p - vec2(${(cx - HALF).toFixed(3)}, ${(cz - HALF).toFixed(3)})) / ${STEP.toFixed(5)} + 0.5) / ${N.toFixed(1)}).r;
  }`
  : ''

// the sand darkens where waves have been
export const WET_SAND = field
  ? /* glsl */ `{
    float off = seaward(wpos.xz) + (srNoise(wpos.xz * 0.35) - 0.5) * 1.6;
    float wet = smoothstep(-7.0, -2.5, off);
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.6, 0.56, 0.52), wet);
    // a line of weed and shell at the top of the tide
    diffuseColor.rgb *= 1.0 - 0.45 * smoothstep(0.7, 0.0, abs(off + 8.0 + 2.0 * srNoise(wpos.xz * 0.12))) * smoothstep(0.35, 0.7, srNoise(wpos.xz * 1.7));
  }`
  : ''
