// Street lighting for the night city.
//
// Dozens of lamps are in view at once, far more than three's own lights could
// carry. The road, kerbs and barriers know how far along the lap each pixel is
// (ribbon.js uvs), so their shader looks up just the lamps near that point in a
// small table and lights itself with them: warm pools on the tarmac, and long
// reflections where it is still wet.
import * as THREE from 'three'
import { TRACK } from './track.js'
import { THEME } from './themes.js'

export const LAMP_H = 8.6 // head above the road
export const LAMP_OUT = 1.15 // pole, metres outside the road edge
export const LAMP_ARM = 2.4 // how far the arm brings the head back in
const SPACING = 26

// Where the lamps stand: { pos (road-level foot), yaw, side, head, d, slot }
export const lamps = (() => {
  if (!THEME.city) return []
  const out = []
  let d = 0
  let next = 8
  const tiles = TRACK.tiles
  tiles.forEach((t, i) => {
    const len = t.size[2]
    while (next < d + len) {
      const along = next - d - len / 2
      const slot = Math.floor(next / SPACING)
      next += SPACING
      if (Math.abs(t.pitch) > 0.35) continue
      const yaw = t.rot[1]
      const f = [Math.sin(yaw) * Math.cos(t.pitch), -Math.sin(t.rot[0]), Math.cos(yaw) * Math.cos(t.pitch)]
      for (const side of [1, -1]) {
        if (side > 0 ? t.openPos : t.openNeg) continue
        const at = (off) => [t.pos[0] + f[0] * along + Math.cos(yaw) * side * off, t.pos[1] + f[1] * along + TRACK.roadThick / 2, t.pos[2] + f[2] * along - Math.sin(yaw) * side * off]
        const foot = at(TRACK.roadWidth / 2 + LAMP_OUT)
        // not through another piece of road that passes over or beside this one
        const clash = tiles.some((o, j) => Math.abs(i - j) > 6 && Math.hypot(o.pos[0] - foot[0], o.pos[2] - foot[2]) < TRACK.roadWidth / 2 + 3.5 && o.pos[1] > foot[1] - 5 && o.pos[1] < foot[1] + LAMP_H + 3)
        if (clash) continue
        const h = at(TRACK.roadWidth / 2 + LAMP_OUT - LAMP_ARM)
        out.push({ pos: foot, yaw, side, slot, head: [h[0], h[1] + LAMP_H - 0.1, h[2]] })
      }
    }
    d += len
  })
  return out
})()

let table = null
function lampTable() {
  if (table) return table
  const n = Math.max(1, ...lamps.map((l) => l.slot + 1))
  const data = new Float32Array(n * 2 * 4)
  for (const l of lamps) {
    const i = ((l.side > 0 ? 1 : 0) * n + l.slot) * 4
    data.set([...l.head, 1], i)
  }
  table = new THREE.DataTexture(data, n, 2, THREE.RGBAFormat, THREE.FloatType)
  table.needsUpdate = true
  return table
}

export const nightUniforms = () => (THEME.city ? { uLamps: { value: lampTable() } } : {})

const c = THEME.city ? new THREE.Color(THEME.city.lamp) : new THREE.Color()

export const NIGHT_PARS = /* glsl */ `
  uniform highp sampler2D uLamps;
  vec3 streetLight(vec3 P, vec3 N, vec3 V, vec3 albedo, float rough, float lap) {
    int slot = int(floor(lap / ${SPACING.toFixed(1)}));
    int n = textureSize(uLamps, 0).x;
    float a2 = max(rough * rough, 0.006);
    a2 *= a2;
    float nv = max(dot(N, V), 0.02);
    float diff = 0.0, spec = 0.0;
    for (int s = -5; s <= 5; s++) {
      int k = slot + s;
      if (k < 0 || k >= n) continue;
      for (int side = 0; side < 2; side++) {
        vec4 L = texelFetch(uLamps, ivec2(k, side), 0);
        if (L.w == 0.0) continue;
        vec3 d = L.xyz - P;
        float r2 = dot(d, d);
        vec3 l = d / sqrt(r2);
        float nl = max(dot(N, l), 0.0);
        if (nl <= 0.0) continue;
        // the head shines down in a wide cone
        float beam = smoothstep(0.02, 0.75, l.y);
        float e = nl * beam * ${THEME.city ? THEME.city.power.toFixed(1) : '0.0'} / (r2 + 2.0);
        diff += e;
        vec3 h = normalize(l + V);
        float nh = max(dot(N, h), 0.0);
        float q = nh * nh * (a2 - 1.0) + 1.0;
        float D = a2 / (3.1416 * q * q);
        float vis = 0.25 / (max(nl, 0.05) * nv * (1.0 - rough * 0.5) + rough * 0.5 * 0.3 + 0.01);
        float fr = 0.04 + 0.96 * pow(1.0 - max(dot(V, h), 0.0), 5.0);
        // heads stay visible in wet ground well outside the pool they light
        spec += min(D * vis * fr, 60.0) * nl * (0.25 + beam) * ${THEME.city ? (THEME.city.power * 0.55).toFixed(1) : '0.0'} / (r2 + 30.0);
      }
    }
    return vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)}) * (albedo * 0.3183 * diff + spec);
  }
`

// Run just before the pixel is written. Needs vMetres.y = lap distance.
export const NIGHT_LIT = /* glsl */ `
  outgoingLight += streetLight(vSrWorld, inverseTransformDirection(normal, viewMatrix), normalize(cameraPosition - vSrWorld), diffuseColor.rgb, roughnessFactor, vMetres.y);
`

// Rain an hour ago: damp everywhere, puddles in the low spots.
export const WET_ROAD = /* glsl */ `
  float pool = smoothstep(0.5, 0.64, srFbm(m * vec2(0.16, 0.05) + 60.0)) * (1.0 - 0.6 * paint);
  diffuseColor.rgb *= mix(0.8, 0.5, pool);
  srRough *= mix(0.72, 0.16, pool);
  srWet = pool;
`
