// Landforms: mesas, hoodoos and mountains, as geometry in a unit footprint with
// the base at y = 0 and the top near y = 1, plus the rock they are made of.
import * as THREE from 'three'
import { pbrSet } from './pbr.js'
import { NOISE_GLSL } from './glsl.js'

const hash = (x, y) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return s - Math.floor(s)
}
const fade = (t) => t * t * (3 - 2 * t)
function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y)
  const u = fade(x - i), v = fade(y - j)
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}
const fbm = (x, y) => noise(x, y) * 0.53 + noise(x * 2.1 + 9, y * 2.1 + 4) * 0.27 + noise(x * 4.3 + 3, y * 4.3 + 17) * 0.13 + noise(x * 8.7, y * 8.7) * 0.07
const smooth = (a, b, x) => fade(Math.min(1, Math.max(0, (x - a) / (b - a))))

// Revolve a profile, with the outline and every ledge broken up by noise.
// profile: [[height, radius, roughness], ...] from the foot up.
function carved(profile, seed, { sides = 96, sub = 5, lobes = 0.3 } = {}) {
  const rows = []
  for (let i = 0; i + 1 < profile.length; i++) {
    for (let s = 0; s < sub; s++) {
      const t = s / sub
      rows.push(profile[i].map((v, k) => v + (profile[i + 1][k] - v) * t))
    }
  }
  rows.push(profile[profile.length - 1])
  rows.push([rows[rows.length - 1][0] + 0.004, 0, 0])
  const pos = [], idx = []
  for (const [h, r, rough] of rows) {
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2
      const ca = Math.cos(a), sa = Math.sin(a)
      // the plan outline, shared by the whole height so cliffs stay vertical
      const plan = 1 + lobes * (fbm(ca * 1.6 + seed, sa * 1.6 + seed) - 0.5) * 2
      // gullies run down the face; ledges step in and out with height
      const gully = (fbm(ca * 5.5 + seed * 3, sa * 5.5 + h * 1.2) - 0.5) * rough
      const chip = (fbm(ca * 15 + h * 9, sa * 15 + seed) - 0.5) * rough * 0.5
      const R = r * (plan + gully + chip)
      const lift = r > 0 ? (noise(ca * 4 + 7, sa * 4 + seed) - 0.5) * 0.05 * h : 0
      pos.push(ca * R, h + lift, sa * R)
    }
  }
  for (let i = 0; i + 1 < rows.length; i++) {
    for (let j = 0; j < sides; j++) {
      const k = (j + 1) % sides
      const a = i * sides + j, b = i * sides + k, c = a + sides, d = b + sides
      idx.push(a, c, b, b, c, d)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

// A scree apron, a tall cliff, a ledge, a second cliff, a flat top.
export const mesa = (seed) =>
  carved([[-0.05, 0.56, 0.1], [0.1, 0.47, 0.16], [0.3, 0.39, 0.22], [0.36, 0.365, 0.3], [0.66, 0.355, 0.32], [0.69, 0.325, 0.28], [0.74, 0.315, 0.26], [0.95, 0.308, 0.28], [0.99, 0.29, 0.2], [1, 0.24, 0.1]], seed)

// A column of soft rock with a harder cap.
export const hoodoo = (seed) =>
  carved([[-0.04, 0.5, 0.1], [0.07, 0.36, 0.2], [0.2, 0.27, 0.25], [0.42, 0.21, 0.25], [0.55, 0.24, 0.2], [0.68, 0.16, 0.25], [0.8, 0.145, 0.2], [0.83, 0.22, 0.2], [0.94, 0.21, 0.2], [0.99, 0.12, 0.1]], seed, { sides: 40, sub: 4, lobes: 0.22 })

// A broken block of cliff filling the unit box centred on the origin.
export const crag = (seed) =>
  carved([[0, 0.6, 0.14], [0.2, 0.55, 0.2], [0.45, 0.53, 0.24], [0.6, 0.48, 0.26], [0.64, 0.44, 0.26], [0.86, 0.42, 0.28], [0.94, 0.33, 0.3], [1, 0.2, 0.2]], seed, { sides: 72, sub: 6, lobes: 0.2 }).translate(0, -0.5, 0)

// A mountain: ridges branching off a summit, worn into gullies.
export function mountain(seed, N = 84) {
  const g = new THREE.PlaneGeometry(1.5, 1.5, N, N)
  g.rotateX(-Math.PI / 2)
  const p = g.attributes.position
  const ridge = (x, y) => 1 - Math.abs(noise(x, y) * 2 - 1)
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i)
    const wx = x + (fbm(x * 3 + seed, z * 3) - 0.5) * 0.26
    const wz = z + (fbm(x * 3, z * 3 + seed + 8) - 0.5) * 0.26
    const r = Math.hypot(wx, wz) / 0.72
    const cone = Math.max(0, 1 - r)
    let amp = 0.5, f = 3.1, sum = 0, w = 1
    for (let o = 0; o < 5; o++) {
      let n = ridge(wx * f + seed * 1.7, wz * f + seed * 2.3)
      n *= n
      sum += n * amp * w
      w = Math.min(1, n * 1.6)
      amp *= 0.5
      f *= 2.07
    }
    const h = Math.pow(cone, 1.25) * 0.62 + sum * smooth(0, 0.55, cone) * 0.62
    p.setY(i, h * 1.02 - 0.04 - (r > 0.98 ? 0.08 : 0))
  }
  g.computeVertexNormals()
  return g
}

// --- material --------------------------------------------------------------------

// Rock projected from three sides, so a cliff, a ledge and a slope all carry the
// scan at one scale with no stretching.
//   tile   - metres per repeat
//   strata - [hex, ...] bedding colours laid in level bands, or nothing
//   snow   - { from, color }: lies wherever the slope is gentler than `from` (0..1)
export function rockMaterial(name, { tile = 14, mean = 0.3, gain = 1, strata = null, snow = null, normal = 1, grey = 0 } = {}) {
  const s = pbrSet(name)
  const m = new THREE.MeshStandardMaterial({ map: s.map, normalMap: s.normalMap, roughness: 0.95, metalness: 0 })
  const v3 = (hex) => {
    const c = new THREE.Color(hex)
    return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`
  }
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRw;\nvarying vec3 vRn;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        {
          vec4 rw = vec4(transformed, 1.0);
          vec3 rn = objectNormal;
          #ifdef USE_INSTANCING
            rw = instanceMatrix * rw;
            mat3 im = mat3(instanceMatrix);
            rn /= vec3(dot(im[0], im[0]), dot(im[1], im[1]), dot(im[2], im[2]));
            rn = im * rn;
          #endif
          vRw = (modelMatrix * rw).xyz;
          vRn = normalize(mat3(modelMatrix) * rn);
        }`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRw;
        varying vec3 vRn;
        ${NOISE_GLSL}
        vec3 rkW;
        float rkSnow = 0.0;
        vec3 rkMap(sampler2D t, vec3 p) { return texture2D(t, p.zy).rgb * rkW.x + texture2D(t, p.xz).rgb * rkW.y + texture2D(t, p.xy).rgb * rkW.z; }`)
      .replace('#include <map_fragment>', `
        vec3 rkN = normalize(vRn);
        rkW = pow(abs(rkN), vec3(5.0));
        rkW /= rkW.x + rkW.y + rkW.z;
        vec3 rkP = vRw / ${tile.toFixed(2)};
        vec3 rock = rkMap(map, rkP);
        vec3 wide = rkMap(map, rkP * 0.17 + 0.4);
        float rkL = dot(wide, vec3(0.333)) / ${mean.toFixed(3)};
        rock *= clamp(0.35 + 0.65 * rkL, 0.55, 1.5) * ${gain.toFixed(3)};
        rock = mix(rock, vec3(dot(rock, vec3(0.3, 0.59, 0.11))), ${grey.toFixed(3)});
        ${
          strata
            ? `{
          // level beds, gently warped, each its own colour and hardness
          float y = vRw.y * 0.16 + (srFbm(vRw.xz * 0.012) - 0.5) * 2.2 + (srNoise(vec2(dot(vRw.xz, vec2(0.11)), vRw.y * 0.6)) - 0.5) * 0.25;
          float k = floor(y), f = smoothstep(0.35, 0.65, fract(y));
          vec3 beds[${strata.length}] = vec3[](${strata.map(v3).join(', ')});
          int a = int(mod(k * 3.0 + floor(srHash(vec2(k, 2.0)) * 3.0), ${strata.length}.0));
          int b = int(mod((k + 1.0) * 3.0 + floor(srHash(vec2(k + 1.0, 2.0)) * 3.0), ${strata.length}.0));
          vec3 bed = mix(beds[a], beds[b], f);
          float thin = srNoise(vec2(vRw.y * 2.3, 1.0)) * 0.6 + srNoise(vec2(vRw.y * 5.9, 4.0)) * 0.4;
          float l = dot(rock, vec3(0.3, 0.59, 0.11)) / (${(mean * gain).toFixed(3)});
          float steep = 1.0 - smoothstep(0.35, 0.8, rkN.y);
          rock = bed * mix(1.0, 0.72 + 0.5 * thin, steep) * clamp(l, 0.3, 1.8);
        }`
            : ''
        }
        ${
          snow
            ? `{
          float lie = rkN.y + (srFbm(vRw.xz * 0.03) - 0.5) * 0.32 + (dot(rock, vec3(0.33)) - 0.15) * 0.5;
          rkSnow = smoothstep(${(snow.from - 0.05).toFixed(3)}, ${(snow.from + 0.07).toFixed(3)}, lie);
          rock = mix(rock, ${v3(snow.color)}, rkSnow);
        }`
            : ''
        }
        diffuseColor.rgb *= rock;`)
      .replace('#include <normal_fragment_maps>', `{
          vec3 tx = texture2D(normalMap, rkP.zy).xyz * 2.0 - 1.0;
          vec3 ty = texture2D(normalMap, rkP.xz).xyz * 2.0 - 1.0;
          vec3 tz = texture2D(normalMap, rkP.xy).xyz * 2.0 - 1.0;
          float ns = ${normal.toFixed(2)} * (1.0 - 0.8 * rkSnow);
          vec3 bump = vec3(0.0, tx.y, tx.x) * rkW.x + vec3(ty.x, 0.0, ty.y) * rkW.y + vec3(tz.x, tz.y, 0.0) * rkW.z;
          vec3 wn = normalize(rkN + bump * ns);
          normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
        }`)
      // the tangent frame three would build from uvs this geometry doesn't have
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
  }
  m.customProgramCacheKey = () => `rock:${name}:${tile}:${gain}:${JSON.stringify(strata)}:${JSON.stringify(snow)}`
  return m
}
