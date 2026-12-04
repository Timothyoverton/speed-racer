// Everything around the circuit. All instanced and generated once from a fixed
// seed, so it costs a handful of draw calls and looks the same every run.
// What gets generated depends on the track theme — Test Pad keeps the original
// forest, stands and floodlights; the other five are different places.
import { useMemo } from 'react'
import * as THREE from 'three'
import Boxes, { Shapes } from './Boxes.jsx'
import { BOUNDS, GROUND_Y } from '../game/trackVisuals.js'
import { HAS_TERRAIN, terrainHeight } from '../game/terrain.js'
import Trees from './Trees.jsx'
import Grass from './Grass.jsx'
import { Cacti, Landforms, Palms } from './Nature.jsx'
import { sampleTrack } from '../game/trackQuery.js'
import { TRACK } from '../game/track.js'
import { trackMaterials, UW, CAUSTIC_GLSL, causticMap, litUnderwater } from '../game/materials.js'
import { THEME } from '../game/themes.js'

const CROWD = ['#d84a4a', '#3a6ec4', '#f2f4f8', '#e0b03a', '#2f9a5a', '#8a93a6', '#1c2430', '#e8e0d4', '#c46b2f']
// The photo-lit themes get grown plants and carved rock; Fish Pond and the night
// city keep the simple shapes their own looks are built on.
const REAL = !!THEME.sky.photo
const CLOUD_TINT = ['#ffffff', '#f7f9fc', '#eef3f8', '#fffdf8', '#e7eef6']
const CONCRETE_TINT = ['#ffffff', '#f4f5f7', '#e8ebef', '#f7f4ef', '#eef1f4']

function rng(seed) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pick(rand, list) {
  return list[(rand() * list.length) | 0]
}

// Road forward at yaw 0 is +Z. +lateral (sampleTrack, yaw 0) is +X, which is
// (cos yaw, -sin yaw). Check: yaw 0 → (1, 0).
function lateralAxis(yaw) {
  return [Math.cos(yaw), -Math.sin(yaw)]
}
function forwardAxis(yaw) {
  return [Math.sin(yaw), Math.cos(yaw)]
}

// Anything scattered near the circuit has to stay off the tarmac, the barriers,
// the stunt ramps and the gaps. sampleTrack only answers "near a tile"; a gap
// is a hole with no tile, and a 40m mesa still overlaps the road when its
// centre is clear. So the test is distance to the ribbon (tiles + the voids
// between them), widened by the object's own radius.
function buildKeepOut() {
  const CELL = 48
  const buckets = new Map()
  const segs = []
  const add = (ax, az, bx, bz, radius) => segs.push({ ax, az, bx, bz, radius })

  const ends = TRACK.tiles.map((t) => {
    const [fx, fz] = forwardAxis(t.rot[1])
    const horiz = Math.cos(t.pitch || 0)
    const half = t.size[2] / 2
    const dx = fx * horiz * half
    const dz = fz * horiz * half
    return {
      a: [t.pos[0] - dx, t.pos[2] - dz],
      b: [t.pos[0] + dx, t.pos[2] + dz],
    }
  })
  const ribbon = TRACK.roadWidth / 2 + 1.4
  for (let i = 0; i < ends.length; i++) {
    add(ends[i].a[0], ends[i].a[1], ends[i].b[0], ends[i].b[1], ribbon)
    if (i + 1 < ends.length && !TRACK.tiles[i + 1].branchStart) {
      const gap = Math.hypot(ends[i + 1].a[0] - ends[i].b[0], ends[i + 1].a[1] - ends[i].b[1])
      // corner chords miss by a few tens of centimetres; a real hole is >= 5m
      if (gap > 3) add(ends[i].b[0], ends[i].b[1], ends[i + 1].a[0], ends[i + 1].a[1], ribbon)
    }
  }
  for (const p of TRACK.pools) {
    const [fx, fz] = forwardAxis(p.yaw)
    const len = p.size[1]
    add(p.pos[0] - fx * len / 2, p.pos[2] - fz * len / 2, p.pos[0] + fx * len / 2, p.pos[2] + fz * len / 2, p.size[0] / 2 + 2)
  }
  for (const rp of TRACK.ramps) {
    add(rp.start[0], rp.start[2], rp.lip[0], rp.lip[2], rp.size[0] / 2 + 3)
  }
  for (const w of TRACK.walls) {
    add(w.pos[0], w.pos[2], w.pos[0], w.pos[2], Math.max(w.size[0], w.size[2]) / 2 + 2)
  }
  for (const f of TRACK.falls) {
    const [lx, lz] = lateralAxis(f.yaw)
    const hw = f.width / 2
    add(f.pos[0] - lx * hw, f.pos[2] - lz * hw, f.pos[0] + lx * hw, f.pos[2] + lz * hw, 4)
  }

  for (const s of segs) {
    const x0 = Math.floor((Math.min(s.ax, s.bx) - s.radius) / CELL)
    const x1 = Math.floor((Math.max(s.ax, s.bx) + s.radius) / CELL)
    const z0 = Math.floor((Math.min(s.az, s.bz) - s.radius) / CELL)
    const z1 = Math.floor((Math.max(s.az, s.bz) + s.radius) / CELL)
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        const k = x + ',' + z
        let list = buckets.get(k)
        if (!list) buckets.set(k, (list = []))
        list.push(s)
      }
    }
  }

  return function blocked(x, z, extra) {
    const on = sampleTrack(x, z)
    if (on && Math.abs(on.lateral) < TRACK.roadWidth / 2 + extra) return true
    const list = buckets.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL))
    if (!list) return false
    const lim = extra
    for (let i = 0; i < list.length; i++) {
      const s = list[i]
      const abx = s.bx - s.ax
      const abz = s.bz - s.az
      const len2 = abx * abx + abz * abz || 1
      let u = ((x - s.ax) * abx + (z - s.az) * abz) / len2
      if (u < 0) u = 0
      else if (u > 1) u = 1
      const dx = x - (s.ax + abx * u)
      const dz = z - (s.az + abz * u)
      if (dx * dx + dz * dz < (s.radius + lim) * (s.radius + lim)) return true
    }
    return false
  }
}

function noiseGround(kind, color) {
  const N = 128
  const c = document.createElement('canvas')
  c.width = c.height = N
  const g = c.getContext('2d')
  const img = g.createImageData(N, N)
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let v = 0.84
        + 0.07 * Math.sin(x * 0.37 + y * 0.13)
        + 0.05 * Math.sin(y * 0.29 - x * 0.07)
        + 0.03 * Math.sin((x + y) * 0.85)
      if (kind === 'sand') v += 0.04 * Math.sin(x * 0.08 + y * 0.05)
      const byte = Math.max(0, Math.min(255, v * 255))
      const i = (y * N + x) * 4
      img.data[i] = img.data[i + 1] = img.data[i + 2] = byte
      img.data[i + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(150, 150)
  tex.anisotropy = 8
  tex.colorSpace = THREE.SRGBColorSpace
  return new THREE.MeshStandardMaterial({ map: tex, color, roughness: 1, metalness: 0 })
}

// Sand under water: broad damp and dry patches so the floor stops tiling, fine
// ripples, and a moving net of caustics. All world-space (the plane is one big
// quad), all faded out with distance so far sand stays calm instead of shimmering.
function sandUnderwater(mat, spec) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = UW.time
    shader.uniforms.uCaustic = { value: causticMap() }
    shader.uniforms.uCaustColor = { value: new THREE.Color(spec.color) }
    shader.uniforms.uCaustK = { value: spec.strength }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWorld;
        uniform float uTime;
        uniform vec3 uCaustColor;
        uniform float uCaustK;
        ${CAUSTIC_GLSL}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float wDist = length(vWorld - cameraPosition);
        float wNear = 1.0 - smoothstep(30.0, 170.0, wDist);
        vec2 wp = vWorld.xz;
        float wPatch = sin(wp.x * 0.021 + sin(wp.y * 0.017) * 2.0) * sin(wp.y * 0.026 + sin(wp.x * 0.013) * 2.0);
        diffuseColor.rgb *= 1.0 + 0.16 * wPatch;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.82, 0.92, 0.98), smoothstep(0.1, 0.8, wPatch));
        float algae = smoothstep(0.42, 0.9, wPatch) * (0.5 + 0.5 * sin(wp.x * 0.031 + wp.y * 0.017));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.74, 1.06, 0.8), algae * 0.45);
        float ripple = 0.5 + 0.5 * sin(2.7 * (wp.x * 0.92 + wp.y * 0.38 + 2.6 * sin(wp.x * 0.07) * sin(wp.y * 0.055)));
        diffuseColor.rgb *= 1.0 - 0.1 * ripple * wNear;`,
      )
      .replace(
        '#include <opaque_fragment>',
        `outgoingLight += uCaustColor * caustic(wp * 0.07, uTime * 0.9) * uCaustK * wNear;
        #include <opaque_fragment>`,
      )
  }
  return mat
}

// A weathered mound in the same unit box as the cone it replaces (apex +0.5,
// base -0.5, radius 0.5): rounded shoulders, a blunt top and lumpy flanks, so
// hills, spires and dunes stop reading as party hats.
function rockCone() {
  const g = new THREE.ConeGeometry(0.5, 1, 28, 14)
  const p = g.attributes.position
  const n3 = (x, y, z) => Math.sin(x * 7.3 + y * 3.1) * Math.cos(z * 6.1 - y * 4.7) * 0.5 + Math.sin(x * 15.7 - z * 13.3 + y * 9.1) * 0.25
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const t = y + 0.5 // 0 at the base, 1 at the apex
    const r = Math.hypot(x, z)
    if (r < 1e-5) {
      p.setY(i, 0.5 - 0.06)
      continue
    }
    const want = 0.5 * Math.pow(1 - t, 0.62) * (1 + 0.22 * n3(x / r, t * 2.0, z / r))
    p.setXYZ(i, (x / r) * want, y - 0.06 * t + 0.05 * n3(z / r, t * 3.0, x / r) * t, (z / r) * want)
  }
  g.computeVertexNormals()
  return g
}

export default function Scenery() {
  const mats = useMemo(() => trackMaterials(), [])
  const [cx, , cz] = BOUNDS.center
  const R = BOUNDS.radius
  // scenery was authored against a ground plane at -0.9; keep it planted on the
  // ground wherever that now sits
  const gy = GROUND_Y + 0.9
  const spec = THEME.scenery

  const ground = useMemo(() => {
    const g = THEME.ground
    if (THEME.surfaces?.ground) return mats.grass
    if (g.kind === 'grass') {
      mats.grass.color.set(g.color)
      return mats.grass
    }
    const m = noiseGround(g.kind, g.color)
    return THEME.water ? sandUnderwater(m, THEME.water.caustics) : m
  }, [mats])

  const extra = useMemo(() => {
    const rand = rng(1337)
    const blocked = buildKeepOut()
    const out = {
      treeSpots: [], palmSpots: [], cactusSpots: [],
      land: { mesa: [], hoodoo: [], mountain: [] },
      trunks: [], trunkColors: [], posts: [], postColors: [], crowns: [], crownColors: [],
      scrub: [], scrubColors: [], hills: [], hillColors: [],
      rocks: [], rockColors: [], spires: [], spireColors: [],
      snow: [], snowColors: [], dunes: [], duneColors: [],
      cacti: [], cactusColors: [],
      stands: [], standColors: [], crowd: [], crowdColors: [],
      metal: [], metalColors: [], solid: [], solidColors: [],
      fronds: [], frondColors: [],
      banners: [], bannerColors: [],
      glow: [], glowColors: [], floods: [],
      clouds: [], cloudColors: [], arches: [], archColors: [],
      balloons: [], balloonColors: [],
      kelp: [], kelpColors: [], coral: [], coralColors: [],
      coralBalls: [], coralBallColors: [], glowBalls: [], glowBallColors: [],
      boulders: [], boulderColors: [], blades: [], bladeColors: [],
      palm: !!(spec.forest && spec.forest.palm),
      roundScrub: !!(spec.scrub && spec.scrub.round),
    }

    const put = (list, colors, item, color) => {
      list.push(item)
      if (colors) colors.push(color)
    }

    // Snow cap for a rock cone centred at (x,y,z): apex shared with the rock, and
    // wide enough to wrap it. (Narrower than the rock at its base, the cap sinks
    // inside the cone and only a dark triangle shows.)
    const putCap = (x, y, z, sz, sy, yaw, color) => {
      const ch = sy * 0.42
      put(out.snow, out.snowColors, {
        p: [x, y + sy * 0.5 - ch / 2, z], r: [0, yaw, 0], s: [sz * 0.48, ch, sz * 0.48],
      }, color)
    }

    // Disc around the circuit's bounds, clumped so thickets and clearings form.
    // Rejecting anything near the ribbon is what keeps the infield full without
    // planting a cone on the racing line.
    function scatterDisc(count, reach, clearance, fn) {
      for (let i = 0, tries = 0; i < count && tries < count * 20; tries++) {
        const a = rand() * Math.PI * 2
        const u = rand()
        const clump = u * u * 0.55 + u * 0.45
        const rad = Math.sqrt(clump) * reach
        const x = cx + Math.cos(a) * rad
        const z = cz + Math.sin(a) * rad
        if (blocked(x, z, clearance)) continue
        fn(x, z)
        i++
      }
    }

    // A band following the road, so a few hundred props are actually visible
    // from the cockpit instead of scattered into the fog.
    function scatterBeside(count, minOff, maxOff, clearance, fn) {
      const tiles = TRACK.tiles
      for (let i = 0, tries = 0; i < count && tries < count * 24; tries++) {
        const tile = tiles[(rand() * tiles.length) | 0]
        const yaw = tile.rot[1]
        const [lx, lz] = lateralAxis(yaw)
        const [fx, fz] = forwardAxis(yaw)
        const side = rand() < 0.5 ? 1 : -1
        const dist = TRACK.roadWidth / 2 + minOff + rand() * (maxOff - minOff)
        const along = (rand() - 0.5) * 16
        const x = tile.pos[0] + lx * side * dist + fx * along
        const z = tile.pos[2] + lz * side * dist + fz * along
        if (blocked(x, z, clearance)) continue
        if (fn(x, z, yaw, tile, side) === false) continue
        i++
      }
    }

    // Seeds marched around the lap, then a few mates beside each one, so a
    // species clumps without leaving a whole straight bare. Mates step mostly
    // outward; blocked() still rejects anything that drifts onto the ribbon.
    // `colony.phase` (0..1) staggers species so their clumps don't stack.
    function scatterColonies(count, minOff, maxOff, clearance, colony, fn) {
      const tiles = TRACK.tiles
      const mates = colony.mates ?? 2
      const spread = colony.spread ?? 10
      const phase = colony.phase || 0
      const seeds = []
      for (let i = 0, tries = 0; i < count && tries < count * 30; tries++) {
        const jitter = (rand() - 0.5) * Math.max(6, (tiles.length / Math.max(count, 1)) * 0.65)
        let idx = Math.round((phase + (i + 0.5) / count) * tiles.length + jitter)
        idx = ((idx % tiles.length) + tiles.length) % tiles.length
        const tile = tiles[idx]
        const yaw = tile.rot[1]
        const [lx, lz] = lateralAxis(yaw)
        const [fx, fz] = forwardAxis(yaw)
        const side = rand() < 0.5 ? 1 : -1
        const dist = TRACK.roadWidth / 2 + minOff + rand() * (maxOff - minOff)
        const along = (rand() - 0.5) * 18
        const x = tile.pos[0] + lx * side * dist + fx * along
        const z = tile.pos[2] + lz * side * dist + fz * along
        if (blocked(x, z, clearance)) continue
        if (fn(x, z, yaw, tile, true) === false) continue
        seeds.push({ x, z, yaw, tile, lx, lz, fx, fz, side })
        i++
      }
      for (const s of seeds) {
        const n = (rand() * (mates + 1)) | 0
        for (let m = 0; m < n; m++) {
          const along = (rand() - 0.5) * spread
          const outward = (rand() * 0.85 - 0.15) * spread
          const x = s.x + s.lx * s.side * outward + s.fx * along
          const z = s.z + s.lz * s.side * outward + s.fz * along
          if (blocked(x, z, clearance)) continue
          fn(x, z, s.yaw, s.tile, false)
        }
      }
    }

    function eachTile(every, off, sides, fn) {
      const tiles = TRACK.tiles
      for (let i = 0; i < tiles.length; i += every) {
        const tile = tiles[i]
        if (Math.abs(tile.pitch) > 0.05) continue
        const yaw = tile.rot[1]
        const choices = sides === 2 ? [1, -1] : [(i / every) % 2 === 0 ? 1 : -1]
        for (const side of choices) {
          const [lx, lz] = lateralAxis(yaw)
          const dist = TRACK.roadWidth / 2 + off
          const x = tile.pos[0] + lx * side * dist
          const z = tile.pos[2] + lz * side * dist
          if (blocked(x, z, 2)) continue
          fn({ x, z, yaw, side, lx, lz, tile })
        }
      }
    }

    // Road surface can sit well above the valley floor (Freefall, Stunt Park).
    // Props beside a tile grow from that surface, and anything with a trunk or
    // pole keeps going down to the ground so it doesn't hang in the air.
    const footOf = (tile) => (tile ? Math.max(gy, tile.pos[1] + 0.9) : gy)
    const spin = new THREE.Object3D()
    const frondDir = new THREE.Vector3()

    if (spec.forest) {
      const f = spec.forest
      const placeTree = (x, z, _yaw, tile) => {
        if (f.model) {
          // a modelled tree (Trees.jsx): record where it stands and how big
          let near = Infinity
          for (const t of TRACK.tiles) near = Math.min(near, Math.hypot(t.pos[0] - x, t.pos[2] - z))
          out.treeSpots.push({
            x, z,
            y: GROUND_Y + terrainHeight(x, z) - 0.15,
            h: f.model.height[0] + rand() * (f.model.height[1] - f.model.height[0]),
            girth: 0.85 + rand() * 0.4,
            yaw: rand() * Math.PI * 2,
            species: Math.floor(rand() * f.model.species.length),
            lite: near > f.model.fullWithin,
            tint: pick(rand, f.model.tints),
          })
          return
        }
        const h = f.palm ? 6.5 + rand() * 4 : 4.5 + rand() * 9.5
        const w = f.palm ? 2.4 + rand() * 1.4 : 2.0 + rand() * 2.4
        const bark = pick(rand, f.bark)
        const tint = pick(rand, f.palette)
        const foot = footOf(tile)
        if (f.palm && REAL) {
          const s = 8 + rand() * 6.5
          out.palmSpots.push({ p: [x, GROUND_Y - 0.1, z], yaw: rand() * 6.3, s: [s, s, s], v: (rand() * 64) | 0 })
          return
        }
        if (f.palm) {
          const trunkH = Math.max(h, foot - gy + h * 0.55)
          put(out.trunks, out.trunkColors, { p: [x, gy + trunkH * 0.5, z], r: [0, rand() * 3, 0], s: [0.42, trunkH, 0.42] }, bark)
          const top = gy + trunkH
          // fronds, not a cone: a cone crown reads as another pine
          for (let k = 0; k < 6; k++) {
            const ay = (k / 6) * Math.PI * 2 + rand() * 0.35
            const pitch = -0.45 - rand() * 0.4
            spin.rotation.set(pitch, ay, 0, 'YXZ')
            spin.updateMatrix()
            frondDir.set(0, 0, 1).applyQuaternion(spin.quaternion)
            const len = w * (1.5 + rand() * 0.6)
            put(out.fronds, out.frondColors, {
              p: [x + frondDir.x * len * 0.46, top + frondDir.y * len * 0.46, z + frondDir.z * len * 0.46],
              r: [pitch, ay, 0],
              s: [0.22, 0.07, len],
            }, tint)
          }
        } else if (f.snow) {
          // Freefall's road sits well above the valley, so what the driver sees is
          // only the part of the tree above the road. Build that part as a stout
          // three-tier conifer with a snow cap, and hold it up with a dark-green
          // post so nothing floats.
          const vis = h * 1.25
          const base = Math.min(10, Math.max(w * 1.5, vis * 0.5))
          const up = foot - gy
          if (up > 1) {
            put(out.posts, out.postColors, { p: [x, gy + up * 0.5, z], r: [0, rand(), 0], s: [1.6, up, 1.6] }, tint)
          } else {
            put(out.trunks, out.trunkColors, { p: [x, gy + 0.9, z], r: [0, rand() * 3, 0], s: [0.7, 1.8, 0.7] }, bark)
          }
          const tiers = [
            [0.0, 0.7, 1],
            [0.3, 0.6, 0.72],
            [0.58, 0.46, 0.5],
          ]
          for (const [at, th, wk] of tiers) {
            put(out.crowns, out.crownColors, {
              p: [x, foot + vis * (at + th * 0.5), z], r: [0, rand() * 3, 0], s: [base * wk, vis * th, base * wk],
            }, tint)
          }
          put(out.crowns, out.crownColors, {
            p: [x, foot + vis * 0.92, z], r: [0, rand() * 3, 0], s: [base * 0.24, vis * 0.2, base * 0.24],
          }, pick(rand, f.snowPalette))
        } else {
          const crown = foot + h * 0.55
          const trunkH = Math.max(h * 0.45, crown - gy)
          put(out.trunks, out.trunkColors, {
            p: [x, gy + trunkH * 0.5, z], r: [0, rand() * 3, 0], s: [0.5, trunkH, 0.5],
          }, bark)
          // two stacked cones give a conifer a waist instead of a single triangle
          put(out.crowns, out.crownColors, { p: [x, crown, z], r: [0, rand() * 3, 0], s: [w, h * 0.8, w] }, tint)
          put(out.crowns, out.crownColors, {
            p: [x, crown + h * 0.36, z], r: [0, rand() * 3, 0], s: [w * 0.66, h * 0.55, w * 0.66],
          }, tint)
        }
      }
      if (f.band) scatterBeside(f.count, f.band[0], f.band[1], f.clear, placeTree)
      else scatterDisc(f.count, R + (f.reach || 320), f.clear, placeTree)

      // Woods over the hills behind: thick in some places, open in others.
      if (f.woods) {
        const clump = (x, z) => Math.sin(x * 0.011 + Math.sin(z * 0.007) * 2) * Math.sin(z * 0.013 + Math.sin(x * 0.009) * 2) + 0.45 * Math.sin(x * 0.031 + z * 0.027)
        const reach = R + f.woods.reach
        for (let i = 0, tries = 0; i < f.woods.count && tries < f.woods.count * 12; tries++) {
          const a = rand() * Math.PI * 2
          const rad = Math.sqrt(rand()) * reach
          const x = cx + Math.cos(a) * rad
          const z = cz + Math.sin(a) * rad
          if (clump(x, z) < 0.12 + (rand() - 0.5) * 0.5 || blocked(x, z, f.woods.clear)) continue
          out.treeSpots.push({
            x, z,
            y: GROUND_Y + terrainHeight(x, z) - 0.4,
            h: f.model.height[0] + rand() * (f.model.height[1] - f.model.height[0]),
            girth: 0.95 + rand() * 0.45,
            yaw: 0,
            species: Math.floor(rand() * f.model.species.length),
            lite: true,
            tint: pick(rand, f.model.tints),
          })
          i++
        }
      }
    }

    if (spec.scrub) {
      const s = spec.scrub
      let family = null
      const place = (x, z, _yaw, _tile, isSeed) => {
        const mate = isSeed === false
        const w0 = s.round ? 1.4 + rand() * 2.2 : 0.9 + rand() * 1.7
        const w = mate ? w0 * (0.65 + rand() * 0.3) : w0
        const h = s.round ? w * (0.7 + rand() * 0.35) : w * 0.8
        const tint = mate && family && rand() < 0.8 ? family : pick(rand, s.palette)
        if (!mate) family = tint
        const squash = mate ? 0.85 + rand() * 0.3 : 1
        if (s.model) {
          // a modelled bush (Trees.jsx), listed after the forest's species
          if (rand() > (s.model.keep ?? 1)) return
          let near = Infinity
          for (const t of TRACK.tiles) near = Math.min(near, Math.hypot(t.pos[0] - x, t.pos[2] - z))
          out.treeSpots.push({
            x, z,
            y: GROUND_Y + terrainHeight(x, z) - 0.1,
            h: (s.model.height || 1.5) * (0.7 + w * 0.3),
            girth: 0.9 + rand() * 0.5,
            yaw: rand() * Math.PI * 2,
            species: (spec.forest?.model?.species.length || 0) + Math.floor(rand() * s.model.species.length),
            lite: false,
            tint,
          })
          return
        }
        put(out.scrub, out.scrubColors, { p: [x, gy + h * 0.35, z], r: [0, rand() * 3, 0], s: [w, h, w * squash] }, tint)
      }
      if (s.colony) scatterColonies(s.count, s.minOff, s.maxOff, s.clear, s.colony, place)
      else if (s.minOff != null) scatterBeside(s.count, s.minOff, s.maxOff, s.clear, place)
      else scatterDisc(s.count, R * 1.15, s.clear, place)
    }

    if (spec.dunes) {
      const d = spec.dunes
      scatterBeside(d.count, d.minOff, d.maxOff, 8, (x, z) => {
        const w = 16 + rand() * 26
        const h = 1.6 + rand() * 3.4
        if (blocked(x, z, w * 0.5 + 4)) return false
        put(out.dunes, out.duneColors, {
          p: [x, gy - h * 0.15, z], r: [0, rand() * 6, 0], s: [w, h, w * (0.55 + rand() * 0.4)],
        }, pick(rand, d.palette))
      })
    }

    if (spec.cacti) {
      const c = spec.cacti
      const greens = ['#2c6b3c', '#3c7e48', '#1f5a30', '#4a8a50', '#245c34', '#5a9458']
      scatterBeside(c.count, c.minOff, c.maxOff, 4, (x, z, yaw) => {
        const h = 2.4 + rand() * 3.4
        if (REAL) {
          const s = h * 1.15
          out.cactusSpots.push({ p: [x, GROUND_Y + terrainHeight(x, z), z], yaw: rand() * 6.3, s: [s, s, s], v: (rand() * 60) | 0 })
          return
        }
        const tint = pick(rand, greens)
        put(out.cacti, out.cactusColors, { p: [x, gy + h * 0.5, z], r: [0, yaw + rand(), 0], s: [0.85, h, 0.85] }, tint)
        const arms = rand() < 0.3 ? 1 : 2
        for (let a = 0; a < arms; a++) {
          const side = a === 0 ? 1 : -1
          const aw = 0.55 + rand() * 0.55
          const [lx, lz] = lateralAxis(yaw)
          put(out.solid, out.solidColors, {
            p: [x + lx * side * (0.35 + aw * 0.45), gy + h * (0.45 + rand() * 0.25), z + lz * side * (0.35 + aw * 0.45)],
            r: [0, yaw, 0],
            s: [aw, 0.32, 0.32],
          }, tint)
        }
      })
    }

    if (spec.mesas) {
      const m = spec.mesas
      scatterBeside(m.count, m.minOff, m.maxOff, 10, (x, z) => {
        const w = m.low ? 16 + rand() * 26 : 14 + rand() * 32
        const d = m.low ? 12 + rand() * 22 : 12 + rand() * 26
        const h = m.low ? 4.5 + rand() * 9 : 7 + rand() * 22
        const reach = Math.hypot(w, d) * 0.5 * (m.skirt ? 1.3 : 1) + 6
        if (blocked(x, z, reach)) return false
        const yaw = rand() * Math.PI
        if (REAL) {
          out.land.mesa.push({ p: [x, GROUND_Y + terrainHeight(x, z) - 0.3, z], yaw, s: [w, h * 1.15, d], v: (rand() * 60) | 0 })
          return
        }
        const body = pick(rand, m.palette)
        put(out.rocks, out.rockColors, { p: [x, gy + h * 0.32, z], r: [0, yaw, 0], s: [w, h, d] }, body)
        put(out.rocks, out.rockColors, {
          p: [x, gy + h * 0.32 + h * 0.46, z], r: [0, yaw + 0.2, 0], s: [w * 0.7, h * 0.18, d * 0.7],
        }, pick(rand, m.caps))
        if (m.skirt) {
          put(out.rocks, out.rockColors, {
            p: [x, gy + h * 0.1, z], r: [0, yaw + 0.4, 0], s: [w * 1.28, h * 0.22, d * 1.18],
          }, body)
        }
      })
    }

    // big tablelands along the skyline
    if (spec.mesas?.far) {
      const m = spec.mesas.far
      for (let i = 0; i < m.count; i++) {
        const a = ((i + rand() * 0.8) / m.count) * Math.PI * 2
        const rad = R + m.min + rand() * m.span
        const x = cx + Math.cos(a) * rad
        const z = cz + Math.sin(a) * rad
        const w = 130 + rand() * 260
        out.land.mesa.push({ p: [x, GROUND_Y + terrainHeight(x, z) - 8, z], yaw: rand() * 6.3, s: [w, 45 + rand() * 75, w * (0.5 + rand() * 0.5)], v: (rand() * 60) | 0 })
      }
    }

    if (spec.spires) {
      const s = spec.spires
      scatterBeside(s.count, s.minOff, s.maxOff, 8, (x, z, yaw, _tile, side) => {
        const w = 4 + rand() * 8
        const h = 14 + rand() * 28
        if (blocked(x, z, w * 0.5 + 4)) return false
        if (REAL) {
          const k = h * 0.62
          out.land.hoodoo.push({ p: [x, GROUND_Y + terrainHeight(x, z) - 0.2, z], yaw: rand() * 6.3, s: [w * 1.1, k, w * (0.9 + rand() * 0.4)], v: (rand() * 60) | 0 })
          return
        }
        const tint = pick(rand, s.palette)
        put(out.spires, out.spireColors, {
          p: [x, gy + h * 0.35, z], r: [0, rand() * 3, 0], s: [w, h, w * (0.7 + rand() * 0.4)],
        }, tint)
        if (s.cluster && rand() < 0.7) {
          const [lx, lz] = lateralAxis(yaw)
          const [fx, fz] = forwardAxis(yaw)
          const outward = 6 + rand() * 10
          const along = (rand() - 0.5) * 14
          const ox = lx * side * outward + fx * along
          const oz = lz * side * outward + fz * along
          const w2 = w * (0.32 + rand() * 0.28)
          const h2 = h * (0.4 + rand() * 0.45)
          if (!blocked(x + ox, z + oz, w2 * 0.5 + 4)) {
            put(out.spires, out.spireColors, {
              p: [x + ox, gy + h2 * 0.35, z + oz], r: [0, rand() * 3, 0], s: [w2, h2, w2 * (0.7 + rand() * 0.35)],
            }, rand() < 0.6 ? tint : pick(rand, s.palette))
          }
        }
      })
    }

    if (spec.peaks) {
      const p = spec.peaks
      scatterBeside(p.count, p.minOff, p.maxOff, 12, (x, z) => {
        const sz = 70 + rand() * 130
        const sy = sz * (0.42 + rand() * 0.3)
        if (blocked(x, z, sz * 0.5 + 8)) return false
        const yaw = rand() * 6
        if (REAL) {
          out.land.mountain.push({ p: [x, GROUND_Y + terrainHeight(x, z), z], yaw, s: [sz * 0.74, sy * 1.05, sz * 0.74], v: (rand() * 60) | 0 })
          return
        }
        put(out.spires, out.spireColors, { p: [x, gy + sy * 0.45, z], r: [0, yaw, 0], s: [sz, sy, sz] }, pick(rand, p.rock))
        putCap(x, gy + sy * 0.45, z, sz, sy, yaw, pick(rand, p.snow))
      })
    }

    if (spec.massifs) {
      for (const ring of [spec.massifs.near, spec.massifs.far]) {
        for (let i = 0, tries = 0; i < ring.count && tries < ring.count * 12; tries++) {
          const a = rand() * Math.PI * 2
          const rad = Math.max(ring.min, R + 80) + rand() * ring.span
          const sz = ring.size[0] + rand() * ring.size[1]
          const sy = sz * (0.62 + rand() * 0.34)
          const x = cx + Math.cos(a) * rad
          const z = cz + Math.sin(a) * rad
          if (blocked(x, z, sz * 0.5 + 10)) continue
          const yaw = rand() * 6
          if (REAL) {
            out.land.mountain.push({ p: [x, GROUND_Y + terrainHeight(x, z) - 2, z], yaw, s: [sz * 0.95, sy * 0.92, sz * 0.9], v: (rand() * 60) | 0 })
            i++
            continue
          }
          put(out.spires, out.spireColors, { p: [x, gy + sy * 0.45, z], r: [0, yaw, 0], s: [sz, sy, sz * 0.9] }, pick(rand, ring.rock))
          putCap(x, gy + sy * 0.45, z, sz, sy, yaw, pick(rand, ring.snow))
          i++
        }
      }
    }

    if (spec.hills) {
      const placeRing = (ring) => {
        if (!ring) return
        const far = ring === spec.hills.far
        for (let i = 0, tries = 0; i < ring.count && tries < ring.count * 12; tries++) {
          const a = rand() * Math.PI * 2
          // `past` is metres beyond the circuit bounds. Without it, the ring
          // starts just outside the track, which is what every other theme uses.
          const inner = ring.past != null ? R + ring.past : Math.max(ring.min, R + 80)
          const rad = inner + rand() * ring.span
          const sz0 = ring.size ? ring.size[0] : 120
          const sz1 = ring.size ? ring.size[1] : far ? 340 : 220
          const sz = sz0 + rand() * sz1
          const x = cx + Math.cos(a) * rad
          const z = cz + Math.sin(a) * rad
          // cone radius is half the scale (ConeGeometry is authored at r=0.5)
          if (blocked(x, z, sz * 0.5 + 10)) continue
          const yaw = rand() * 6
          // `lift` adds height without another random draw, so other themes
          // keep the same sequence. Fish Pond uses it to put peaks up in the haze.
          const sy = sz * (ring.h0 + rand() * ring.h1) + (ring.lift || 0)
          const szZ = ring.size ? sz * (0.75 + rand() * 0.4) : sz
          if (REAL) {
            out.land.mountain.push({ p: [x, GROUND_Y - 3, z], yaw, s: [sz, sy * 1.1, szZ], v: (rand() * 60) | 0 })
            i++
            continue
          }
          put(out.hills, out.hillColors, {
            p: [x, gy - ring.sink, z],
            r: [0, yaw, 0],
            s: [sz, sy, szZ],
          }, pick(rand, ring.palette))
          // a shoulder further from the circuit, so a mound isn't one cone
          if (ring.shoulder && rand() < 0.7) {
            const shove = sz * (0.2 + rand() * 0.12)
            const ox = Math.cos(a) * shove
            const oz = Math.sin(a) * shove
            const s2 = sz * (0.4 + rand() * 0.22)
            if (!blocked(x + ox, z + oz, s2 * 0.5 + 8)) {
              put(out.hills, out.hillColors, {
                p: [x + ox, gy - ring.sink * 0.65, z + oz],
                r: [0, yaw + 0.5, 0],
                s: [s2, sy * (0.5 + rand() * 0.28), s2 * (0.8 + rand() * 0.25)],
              }, pick(rand, ring.palette))
            }
          }
          i++
        }
      }
      placeRing(spec.hills.near)
      placeRing(spec.hills.mid)
      placeRing(spec.hills.far)
    }

    // Reef mounds and stone arches in the band beside the road, far enough
    // out that the ring clears the ribbon (blocked() checks the arch radius).
    if (spec.reefs) {
      const rf = spec.reefs
      scatterBeside(rf.mounds, rf.minOff, rf.maxOff, 14, (x, z) => {
        const w = 12 + rand() * 18
        const d = 9 + rand() * 14
        const h = 5 + rand() * 11
        if (blocked(x, z, Math.hypot(w, d) * 0.5 + 8)) return false
        const yaw = rand() * Math.PI
        const rock = pick(rand, rf.rock)
        put(out.rocks, out.rockColors, { p: [x, gy + h * 0.28, z], r: [0, yaw, 0], s: [w, h, d] }, rock)
        put(out.rocks, out.rockColors, {
          p: [x, gy + h * 0.72, z], r: [0, yaw + 0.25, 0], s: [w * 0.58, h * 0.24, d * 0.58],
        }, pick(rand, rf.caps))
        if (rand() < 0.55) {
          const sw = 2.2 + rand() * 2.2
          const sh = h * (0.85 + rand() * 0.7)
          const px = x + (rand() - 0.5) * w * 0.25
          const pz = z + (rand() - 0.5) * d * 0.25
          if (!blocked(px, pz, sw * 0.5 + 2)) {
            put(out.spires, out.spireColors, {
              p: [px, gy + sh * 0.35, pz],
              r: [0, yaw, 0],
              s: [sw, sh, sw * 0.8],
            }, rock)
          }
        }
      })
      scatterBeside(rf.arches, rf.minOff + 12, rf.maxOff + 20, 18, (x, z, yaw) => {
        const sc = 3.4 + rand() * 2.2
        // torus radius 4.4 plus the tube, so the ring can't lean onto the road
        const reach = 5.2 * sc
        if (blocked(x, z, reach + 6)) return false
        const tint = pick(rand, rf.arch)
        put(out.arches, out.archColors, {
          p: [x, gy + reach * (0.74 + rand() * 0.16), z],
          r: [0, yaw + (rand() < 0.5 ? 0 : Math.PI / 2), 0],
          s: [sc, sc, sc * (0.72 + rand() * 0.35)],
        }, tint)
        put(out.rocks, out.rockColors, {
          p: [x, gy + 1.1, z], r: [0, yaw, 0], s: [reach * 0.85, 2.2, reach * 0.32],
        }, tint)
      })
    }

    if (spec.clouds) {
      const c = spec.clouds
      for (let i = 0; i < c.count; i++) {
        const a = rand() * Math.PI * 2
        const rad = rand() * Math.max(700, R)
        const bx = cx + Math.cos(a) * rad
        const bz = cz + Math.sin(a) * rad
        const by = gy + 160 + rand() * 110
        const spread = 40 + rand() * 70
        const puffs = 5 + ((rand() * 5) | 0)
        const tint = pick(rand, CLOUD_TINT)
        for (let k = 0; k < puffs; k++) {
          const w = 34 + rand() * 46
          put(out.clouds, out.cloudColors, {
            p: [bx + (rand() - 0.5) * spread * 2.4, by + (rand() - 0.5) * 14, bz + (rand() - 0.5) * spread],
            r: [0, rand() * 3, 0],
            s: [w, w * (0.32 + rand() * 0.22), w * (0.7 + rand() * 0.5)],
          }, tint)
        }
      }
    }

    if (spec.stands && spec.stands.mode === 'bounds') {
      const spots = [
        { x: cx, z: cz - R - 26, rot: 0 },
        { x: cx, z: cz + R + 26, rot: Math.PI },
        { x: cx - R - 26, z: cz, rot: Math.PI / 2 },
        { x: cx + R + 26, z: cz, rot: -Math.PI / 2 },
      ]
      for (const s of spots) {
        for (let step = 0; step < 6; step++) {
          const depth = 3.2
          const off = 2 + step * depth
          const h = 2.5 + step * 2.2
          const dx = Math.sin(s.rot) * off
          const dz = Math.cos(s.rot) * off
          put(out.stands, out.standColors, {
            p: [s.x - dx, gy + h / 2, s.z - dz], r: [0, s.rot, 0], s: [70, h, depth],
          }, pick(rand, CONCRETE_TINT))
          for (let k = 0; k < 34; k++) {
            const along = (k / 33 - 0.5) * 66
            put(out.crowd, out.crowdColors, {
              p: [s.x - dx + Math.cos(s.rot) * along, gy + h + 0.5, s.z - dz - Math.sin(s.rot) * along],
              r: [0, s.rot, 0],
              s: [1.1, 0.85 + rand() * 0.3, 1.1],
            }, pick(rand, CROWD))
          }
        }
      }
    }

    if (spec.stands && spec.stands.mode === 'track') {
      // Sit a stand on the longest flat runs, stepped away from the road,
      // so the terraces are something you drive past rather than a ring at the
      // horizon of the bounding box.
      const tiles = TRACK.tiles
      const runs = []
      let start = -1
      for (let i = 0; i <= tiles.length; i++) {
        const flat = i < tiles.length && Math.abs(tiles[i].pitch) < 0.02
        if (flat && start < 0) start = i
        if (!flat && start >= 0) {
          if (i - start >= 8) runs.push([start, i])
          start = -1
        }
      }
      runs.sort((a, b) => b[1] - b[0] - (a[1] - a[0]))
      const used = runs.slice(0, spec.stands.count)
      used.forEach(([a, b], n) => {
        const tile = tiles[(a + b) >> 1]
        const yaw = tile.rot[1]
        const side = n % 2 === 0 ? 1 : -1
        const [lx, lz] = lateralAxis(yaw)
        const [fx, fz] = forwardAxis(yaw)
        const len = Math.min(56, (b - a) * 5)
        const foot = footOf(tile)
        const steps = []
        let clear = true
        for (let step = 0; step < 5; step++) {
          const depth = 2.8
          const off = TRACK.roadWidth / 2 + 12 + step * depth
          const h = 2.2 + step * 1.7
          const px = tile.pos[0] + lx * side * off
          const pz = tile.pos[2] + lz * side * off
          const half = len / 2
          if (
            blocked(px, pz, 6) ||
            blocked(px + fx * half, pz + fz * half, 6) ||
            blocked(px - fx * half, pz - fz * half, 6)
          ) {
            clear = false
            break
          }
          steps.push({ px, pz, h, depth })
        }
        if (!clear) return
        for (const step of steps) {
          const { px, pz, h, depth } = step
          const span = foot + h - gy
          put(out.stands, out.standColors, {
            p: [px, gy + span / 2, pz], r: [0, yaw, 0], s: [depth, span, len],
          }, pick(rand, CONCRETE_TINT))
          for (let k = 0; k < 14; k++) {
            const along = (k / 13 - 0.5) * (len - 4)
            put(out.crowd, out.crowdColors, {
              p: [px + fx * along, foot + h + 0.45, pz + fz * along],
              r: [0, yaw, 0],
              s: [1.0, 0.8 + rand() * 0.35, 1.0],
            }, pick(rand, CROWD))
          }
        }
      })
    }

    if (spec.masts) {
      for (let i = 0; i < spec.masts.count; i++) {
        const a = (i / spec.masts.count) * Math.PI * 2 + 0.3
        let dist = R + 46
        let x = cx + Math.cos(a) * dist
        let z = cz + Math.sin(a) * dist
        if (blocked(x, z, 4)) {
          dist += 50
          x = cx + Math.cos(a) * dist
          z = cz + Math.sin(a) * dist
        }
        put(out.metal, out.metalColors, { p: [x, gy + 15, z], r: [0, -a, 0], s: [1.0, 30, 1.0] }, pick(rand, ['#b7c0cc', '#c5ced8', '#aeb6c2', '#d0d6de']))
        out.floods.push({ p: [x, gy + 30.5, z], r: [0, -a, 0], s: [9, 3.4, 1.2] })
      }
    }

    if (spec.sheds) {
      scatterBeside(spec.sheds.count, 28, 90, 8, (x, z, yaw) => {
        const w = 14 + rand() * 16
        const h = 5.5 + rand() * 4
        const d = 9 + rand() * 8
        if (blocked(x, z, Math.hypot(w, d) * 0.5 + 4)) return false
        const tint = pick(rand, spec.sheds.palette)
        put(out.solid, out.solidColors, { p: [x, gy + h / 2, z], r: [0, yaw, 0], s: [w, h, d] }, tint)
        // a darker bay door on the face toward the pad
        const [lx, lz] = lateralAxis(yaw)
        put(out.solid, out.solidColors, {
          p: [x - lx * (w * 0.5 - 0.2), gy + h * 0.32, z - lz * (w * 0.5 - 0.2)],
          r: [0, yaw, 0],
          s: [0.4, h * 0.55, d * 0.46],
        }, '#6a7380')
      })
    }

    if (spec.flags) {
      const f = spec.flags
      eachTile(f.every, f.off, 1, ({ x, z, yaw, side, lx, lz, tile }) => {
        const [fx, fz] = forwardAxis(yaw)
        const poleH = 6.5 + rand() * 3.5
        const top = footOf(tile) + poleH
        const span = top - gy
        put(out.metal, out.metalColors, { p: [x, gy + span / 2, z], r: [0, yaw, 0], s: [0.16, span, 0.16] }, '#f2f4f7')
        const bw = 2.0 + rand() * 1.6
        const bh = 1.05 + rand() * 0.45
        put(out.banners, out.bannerColors, {
          p: [x + lx * side * 0.15 + fx * bw * 0.42, top - bh * 0.65, z + lz * side * 0.15 + fz * bw * 0.42],
          r: [0.2, yaw, side * 0.35],
          s: [0.08, bh, bw],
        }, pick(rand, f.palette))
      })
    }

    if (spec.towers) {
      const t = spec.towers
      eachTile(t.every, t.off, 1, ({ x, z, yaw, tile }) => {
        const head = footOf(tile) + 18
        const span = head - gy
        put(out.metal, out.metalColors, { p: [x, gy + span / 2, z], r: [0, yaw, 0], s: [0.9, span, 0.9] }, pick(rand, ['#d5dbe3', '#c5ccd6', '#e4e8ee']))
        const tint = pick(rand, t.palette)
        put(out.glow, out.glowColors, { p: [x, head + 0.6, z], r: [0, yaw, 0], s: [8.5, 2.2, 1.15] }, tint)
      })
    }

    if (spec.arches) {
      const a = spec.arches
      eachTile(a.every, a.off, 1, ({ x, z, yaw, tile }) => {
        // torus is authored upright in XY; yaw + 90° turns its hole toward the road
        // so the ring reads side-on from the cockpit, and the whole thing sits
        // clear of the ribbon (centre is `off` metres past the road edge).
        const s = 0.88 + rand() * 0.28
        put(out.arches, out.archColors, {
          p: [x, footOf(tile) + 4.4 * s, z],
          r: [0, yaw + Math.PI / 2, 0],
          s: [s, s, s],
        }, pick(rand, a.palette))
      })
    }

    if (spec.balloons) {
      const b = spec.balloons
      scatterBeside(b.count, b.minOff, b.maxOff, 4, (x, z, _yaw, tile) => {
        const s = 2.4 + rand() * 2.4
        put(out.balloons, out.balloonColors, {
          p: [x, footOf(tile) + 12 + rand() * 22, z], r: [0, rand() * 3, 0], s: [s, s * (1.05 + rand() * 0.15), s],
        }, pick(rand, b.palette))
      })
    }

    if (spec.skyline) {
      const k = spec.skyline
      // Towers face the circuit and carry a sparse grid of lit windows, so the
      // horizon reads as a lived-in industrial district, not a flat slab.
      for (let i = 0, tries = 0; i < k.count && tries < k.count * 12; tries++) {
        const a = rand() * Math.PI * 2
        const rad = Math.max(k.min, R + 80) + rand() * k.span
        const w = 14 + rand() * 30
        const d = 14 + rand() * 26
        const h = 45 + rand() * 150
        const x = cx + Math.cos(a) * rad
        const z = cz + Math.sin(a) * rad
        if (blocked(x, z, Math.hypot(w, d) * 0.5 + 10)) continue
        const yaw = Math.atan2(cx - x, cz - z)
        put(out.solid, out.solidColors, { p: [x, gy + h / 2, z], r: [0, yaw, 0], s: [w, h, d] }, pick(rand, k.palette))
        const sy = Math.sin(yaw)
        const cy = Math.cos(yaw)
        const cols = Math.max(2, Math.floor(w / 4.5))
        const rows = Math.floor((h - 8) / 7)
        for (let rI = 0; rI < rows; rI++) {
          for (let cI = 0; cI < cols; cI++) {
            if (rand() > 0.5) continue
            const lx = (cI - (cols - 1) / 2) * 4.5
            const ly = gy + 6 + rI * 7
            put(out.glow, out.glowColors, {
              p: [x + cy * lx + sy * (d / 2 + 0.1), ly, z - sy * lx + cy * (d / 2 + 0.1)],
              r: [0, yaw, 0],
              s: [2, 2.6, 0.2],
            }, pick(rand, k.windows))
          }
        }
        // red aircraft light on the taller ones
        if (h > 80) {
          put(out.glow, out.glowColors, { p: [x, gy + h + 1, z], r: [0, yaw, 0], s: [1.2, 1.2, 1.2] }, '#ff3b3b')
        }
        i++
      }
    }

    if (spec.blocks) {
      const b = spec.blocks
      const wins = ['#ffd98a', '#9ad4ff', '#ff8ac4', '#fff4d0', '#7dffe0', '#c4b0ff']
      scatterBeside(b.count, b.minOff, b.maxOff, 6, (x, z, yaw, tile) => {
        const w = 7 + rand() * 14
        const h = 8 + rand() * 16
        const d = 6 + rand() * 10
        if (blocked(x, z, Math.hypot(w, d) * 0.5 + 4)) return false
        // grow up to the road when the ribbon is raised, so the block reads
        // from the cockpit instead of sitting in the valley under it
        const top = Math.max(gy + h, footOf(tile) + 3)
        const span = top - gy
        put(out.solid, out.solidColors, { p: [x, gy + span / 2, z], r: [0, yaw, 0], s: [w, span, d] }, pick(rand, b.palette))
        const n = 3 + ((rand() * 4) | 0)
        for (let k = 0; k < n; k++) {
          const lx = (rand() - 0.5) * w * 0.7
          const ly = top - 1.2 - rand() * Math.min(8, span * 0.4)
          const [ax, az] = lateralAxis(yaw)
          // local +X is lateral; park the window on that face, just proud of the wall
          put(out.glow, out.glowColors, {
            p: [x + ax * (w / 2 + 0.08) + Math.sin(yaw) * lx, ly, z + az * (w / 2 + 0.08) + Math.cos(yaw) * lx],
            r: [0, yaw, 0],
            s: [0.2, 1.3, 1.15],
          }, pick(rand, wins))
        }
      })
    }

    if (spec.lamps) {
      const L = spec.lamps
      eachTile(L.every, L.off, L.sides || 1, ({ x, z, yaw, tile }) => {
        const h = 7.5
        const top = footOf(tile) + h
        const span = top - gy
        put(out.metal, out.metalColors, { p: [x, gy + span / 2, z], r: [0, yaw, 0], s: [0.22, span, 0.22] }, '#3c4452')
        const tint = pick(rand, L.palette)
        put(out.glow, out.glowColors, { p: [x, top + 0.15, z], r: [0, yaw, 0], s: [1.5, 0.28, 0.5] }, tint)
      })
    }

    if (spec.neon) {
      const n = spec.neon
      eachTile(n.every, n.off, n.sides || 1, ({ x, z, yaw, tile }) => {
        put(out.glow, out.glowColors, {
          p: [x, footOf(tile) + 1.15 + rand() * 1.6, z],
          r: [0, yaw, 0],
          s: [0.18, 0.32, 4.2],
        }, pick(rand, n.palette))
      })
    }

    // --- seabed (fish pond) -----------------------------------------------------
    // These stand on the floor, so they use gy rather than footOf(). A stalk that
    // rises past an elevated road is fine: it's kelp, and it's meant to be tall.
    if (spec.kelp) {
      const k = spec.kelp
      let family = null
      const place = (x, z, _yaw, _tile, isSeed) => {
        const mate = isSeed === false
        if (!mate) family = pick(rand, k.palette)
        const tint = mate && family && rand() < 0.84 ? family : pick(rand, k.palette)
        const stalks = (mate ? 2 : 4) + ((rand() * 3) | 0)
        const spread = mate ? 3.2 : 5.2
        for (let s = 0; s < stalks; s++) {
          const sx = x + (rand() - 0.5) * spread
          const sz = z + (rand() - 0.5) * spread
          if (blocked(sx, sz, 2)) continue
          const h = k.hMin + rand() * (k.hMax - k.hMin) * (mate ? 0.75 : 1)
          const lean = (rand() - 0.5) * 0.25
          const stalkTint = rand() < 0.72 ? tint : pick(rand, k.palette)
          put(out.kelp, out.kelpColors, {
            p: [sx, gy + h / 2, sz], r: [lean, rand() * 6, lean * 0.5], s: [0.35 + rand() * 0.15, h, 0.35 + rand() * 0.15],
          }, stalkTint)
          // crossed blades up the stalk, so it reads as a plant
          for (let b = 0; b < 3; b++) {
            put(out.blades, out.bladeColors, {
              p: [sx, gy + h * (0.22 + b * 0.24) + 0.8, sz],
              r: [0, rand() * 6, (b % 2 ? 1 : -1) * (0.28 + rand() * 0.16)],
              s: [0.7 + rand() * 0.5, 1.8 + rand() * 1.3, 1],
            }, stalkTint)
          }
        }
      }
      if (k.colony) scatterColonies(k.count, k.minOff, k.maxOff, 6, k.colony, place)
      else scatterBeside(k.count, k.minOff, k.maxOff, 6, place)
    }

    // Branching coral: a fan of stubby columns from one base, each tilted a
    // different way, so a head reads as coral from a car's height.
    // Five kinds, and a colony keeps one colour and one kind so a patch reads
    // as a garden: fingers, brain domes, sea fans, tube sponges, table coral.
    if (spec.coral) {
      const c = spec.coral
      const glowTip = (x, y, z, r) =>
        put(out.glowBalls, out.glowBallColors, { p: [x, y, z], r: [0, 0, 0], s: [r, r * (0.75 + rand() * 0.5), r] }, pick(rand, c.glow))
      let family = null
      let kindRoll = 0
      const place = (x, z, _yaw, _tile, isSeed) => {
        const mate = isSeed === false
        if (!mate) {
          family = pick(rand, c.palette)
          kindRoll = rand()
        }
        const tint = mate && family && rand() < 0.78 ? family : pick(rand, c.palette)
        const kind = !mate ? kindRoll : rand() < 0.7 ? kindRoll : rand()
        if (kind < 0.36) {
          const lit = rand() < 0.62
          const branches = 4 + ((rand() * 4) | 0)
          for (let b = 0; b < branches; b++) {
            const len = 1.8 + rand() * 3.8
            const thick = 0.38 + rand() * 0.5
            const e = new THREE.Euler((rand() - 0.5) * 0.95, rand() * 6, (rand() - 0.5) * 0.95, 'YXZ')
            const d = new THREE.Vector3(0, 1, 0).applyEuler(e)
            put(out.coral, out.coralColors, {
              p: [x + (d.x * len) / 2, gy + (d.y * len) / 2, z + (d.z * len) / 2],
              r: [e.x, e.y, e.z],
              s: [thick, len, thick * (0.75 + rand() * 0.4)],
            }, rand() < 0.8 ? tint : pick(rand, c.palette))
            if (lit && rand() < 0.7) glowTip(x + d.x * len, gy + d.y * len + thick * 0.15, z + d.z * len, thick * (0.7 + rand() * 0.7))
          }
        } else if (kind < 0.56) {
          const n = 2 + ((rand() * 3) | 0)
          for (let k = 0; k < n; k++) {
            const w = 1.4 + rand() * 2.6
            put(out.coralBalls, out.coralBallColors, {
              p: [x + (rand() - 0.5) * 2.8, gy + w * 0.05, z + (rand() - 0.5) * 2.8],
              r: [0, rand() * 6, 0],
              s: [w, w * (0.28 + rand() * 0.22), w * (0.8 + rand() * 0.35)],
            }, k && rand() < 0.4 ? pick(rand, c.palette) : tint)
          }
        } else if (kind < 0.72) {
          const h = 2.2 + rand() * 3.2
          const yaw = rand() * 3
          put(out.coral, out.coralColors, { p: [x, gy + h * 0.28, z], r: [0, 0, 0], s: [0.18, h * 0.56, 0.18] }, tint)
          put(out.coralBalls, out.coralBallColors, {
            p: [x, gy + h * 0.76, z], r: [0, yaw, 0], s: [h * (0.7 + rand() * 0.4), h * 0.75, 0.12 + rand() * 0.08],
          }, rand() < 0.7 ? tint : pick(rand, c.palette))
        } else if (kind < 0.88) {
          const n = 3 + ((rand() * 4) | 0)
          for (let k = 0; k < n; k++) {
            const len = 1.2 + rand() * 2.4
            const th = 0.5 + rand() * 0.45
            const sx = x + (rand() - 0.5) * 2.2
            const sz = z + (rand() - 0.5) * 2.2
            if (blocked(sx, sz, 1.5)) continue
            put(out.coral, out.coralColors, { p: [sx, gy + len / 2, sz], r: [0, 0, 0], s: [th, len, th] }, tint)
            if (rand() < 0.55) glowTip(sx, gy + len + 0.05, sz, th * (0.45 + rand() * 0.4))
          }
        } else {
          const w = 2.2 + rand() * 2.6
          put(out.coralBalls, out.coralBallColors, {
            p: [x, gy + w * 0.1, z], r: [0, rand() * 6, 0], s: [w, w * 0.2, w * (0.7 + rand() * 0.3)],
          }, tint)
          const n = 4 + ((rand() * 3) | 0)
          for (let f = 0; f < n; f++) {
            const len = 0.55 + rand() * 0.9
            const ang = (f / n) * Math.PI * 2 + rand() * 0.3
            const sx = x + Math.cos(ang) * w * 0.28
            const sz = z + Math.sin(ang) * w * 0.28
            const e = new THREE.Euler((rand() - 0.5) * 0.5, ang, (rand() - 0.5) * 0.5, 'YXZ')
            const d = new THREE.Vector3(0, 1, 0).applyEuler(e)
            put(out.coral, out.coralColors, {
              p: [sx + (d.x * len) / 2, gy + w * 0.18 + (d.y * len) / 2, sz + (d.z * len) / 2],
              r: [e.x, e.y, e.z],
              s: [0.26, len, 0.26],
            }, rand() < 0.65 ? tint : pick(rand, c.palette))
            if (rand() < 0.4) glowTip(sx + d.x * len, gy + w * 0.18 + d.y * len, sz + d.z * len, 0.22 + rand() * 0.16)
          }
        }
      }
      if (c.colony) scatterColonies(c.count, c.minOff, c.maxOff, 4, c.colony, place)
      else scatterBeside(c.count, c.minOff, c.maxOff, 4, place)
    }

    // Boulders in loose groups: lumpy ellipsoids half sunk in the sand, so the
    // seabed has rock at ground level and not only soaring mesas.
    if (spec.boulders) {
      const bo = spec.boulders
      let family = null
      const place = (x, z, _yaw, _tile, isSeed) => {
        const mate = isSeed === false
        if (!mate) family = pick(rand, bo.palette)
        const base = mate && family && rand() < 0.75 ? family : pick(rand, bo.palette)
        const n = (mate ? 1 : 2) + ((rand() * 3) | 0)
        for (let k = 0; k < n; k++) {
          const w = 1.3 + rand() * (mate ? 2.4 : 3.8)
          const bx = x + (rand() - 0.5) * (mate ? 3.5 : 5.5)
          const bz = z + (rand() - 0.5) * (mate ? 3.5 : 5.5)
          if (blocked(bx, bz, w * 0.6 + 2)) continue
          put(out.boulders, out.boulderColors, {
            p: [bx, gy + w * 0.12, bz], r: [(rand() - 0.5) * 0.4, rand() * 6, (rand() - 0.5) * 0.4],
            s: [w, w * (0.45 + rand() * 0.4), w * (0.65 + rand() * 0.45)],
          }, k ? pick(rand, bo.palette) : base)
        }
      }
      if (bo.colony) scatterColonies(bo.count, bo.minOff, bo.maxOff, 5, bo.colony, place)
      else scatterBeside(bo.count, bo.minOff, bo.maxOff, 5, place)
    }

    // Glowing sea-pens: a thin stalk with a bright bulb, in small colonies.
    if (spec.anemones) {
      const an = spec.anemones
      const stalks = ['#58786a', '#6a8874', '#4a6e60', '#7a9080']
      let family = null
      const place = (x, z, _yaw, _tile, isSeed) => {
        const mate = isSeed === false
        if (!mate) family = pick(rand, an.palette)
        const tint = mate && family && rand() < 0.8 ? family : pick(rand, an.palette)
        const n = (mate ? 2 : 4) + ((rand() * 4) | 0)
        for (let k = 0; k < n; k++) {
          const h = 1.1 + rand() * (mate ? 1.6 : 2.4)
          const bulb = 0.28 + rand() * 0.38
          const sx = x + (rand() - 0.5) * (mate ? 2.2 : 3.6)
          const sz = z + (rand() - 0.5) * (mate ? 2.2 : 3.6)
          if (blocked(sx, sz, 1.5)) continue
          put(out.kelp, out.kelpColors, { p: [sx, gy + h / 2, sz], r: [0, 0, 0], s: [0.08 + rand() * 0.06, h, 0.08 + rand() * 0.06] }, pick(rand, stalks))
          put(out.glowBalls, out.glowBallColors, { p: [sx, gy + h, sz], r: [0, 0, 0], s: [bulb, bulb * (0.8 + rand() * 0.35), bulb] }, rand() < 0.25 ? pick(rand, an.palette) : tint)
        }
      }
      if (an.colony) scatterColonies(an.count, an.minOff, an.maxOff, 4, an.colony, place)
      else scatterBeside(an.count, an.minOff, an.maxOff, 4, place)
    }

    // Seagrass: low clumps of blades that sway with the kelp, for the ground level.
    if (spec.seagrass) {
      const sg = spec.seagrass
      let family = null
      const place = (x, z, _yaw, _tile, isSeed) => {
        const mate = isSeed === false
        if (!mate) family = pick(rand, sg.palette)
        const tint = mate && family && rand() < 0.86 ? family : pick(rand, sg.palette)
        const n = (mate ? 3 : 6) + ((rand() * (mate ? 4 : 5)) | 0)
        const spread = mate ? 1.3 : 2.1
        for (let k = 0; k < n; k++) {
          const h = (mate ? 0.7 : 0.9) + rand() * (mate ? 1.2 : 1.8)
          const blade = rand() < 0.8 ? tint : pick(rand, sg.palette)
          put(out.blades, out.bladeColors, {
            p: [x + (rand() - 0.5) * spread, gy + h / 2, z + (rand() - 0.5) * spread],
            r: [(rand() - 0.5) * 0.35, rand() * 6, (rand() - 0.5) * 0.35],
            s: [0.28 + rand() * 0.28, h, 1],
          }, blade)
        }
      }
      if (sg.colony) scatterColonies(sg.count, sg.minOff, sg.maxOff, 3, sg.colony, place)
      else scatterBeside(sg.count, sg.minOff, sg.maxOff, 3, place)
    }

    // A sunken castle: a keep, four corner towers with cone roofs, a battlemented
    // front and back, a dark gate and lit windows. Built in the road's own axes.
    if (spec.castles) {
      const c = spec.castles
      scatterBeside(c.count, c.minOff, c.maxOff, 26, (x, z, yaw) => {
        const W = 20
        const D = 15
        const H = 9
        const T = 16
        const [lx, lz] = lateralAxis(yaw)
        const [fx, fz] = forwardAxis(yaw)
        // u across the road, v along it, y up from the floor
        const at = (u, v, y) => [x + lx * u + fx * v, gy + y, z + lz * u + fz * v]
        const stone = pick(rand, c.palette)
        const roof = pick(rand, c.roofs)
        put(out.solid, out.solidColors, { p: at(0, 0, H / 2), r: [0, yaw, 0], s: [W, H, D] }, stone)
        for (const u of [-1, 1]) {
          for (const v of [-1, 1]) {
            put(out.posts, out.postColors, { p: at((u * W) / 2, (v * D) / 2, T / 2), r: [0, yaw, 0], s: [3.4, T, 3.4] }, stone)
            put(out.crowns, out.crownColors, { p: at((u * W) / 2, (v * D) / 2, T + 3.5), r: [0, yaw, 0], s: [4.4, 7, 4.4] }, roof)
          }
        }
        for (const v of [-1, 1]) {
          for (let k = 0; k < 6; k++) {
            put(out.solid, out.solidColors, {
              p: at(-W / 2 + 1 + (k * (W - 2)) / 5, (v * D) / 2, H + 0.6), r: [0, yaw, 0], s: [1.5, 1.2, 1.2],
            }, stone)
          }
        }
        put(out.solid, out.solidColors, { p: at(0, D / 2 + 0.05, 2), r: [0, yaw, 0], s: [3.4, 4, 0.5] }, '#3a2a20')
        for (const u of [-6, 6]) {
          put(out.glow, out.glowColors, { p: at(u, D / 2 + 0.1, 6), r: [0, yaw, 0], s: [1.1, 1.8, 0.2] }, '#ffd98a')
        }
      })
    }

    // A treasure chest: dark wood body, iron bands on the front, and a gold lid
    // on the unlit glow material so it reads as lit from inside.
    if (spec.chests) {
      const ch = spec.chests
      scatterBeside(ch.count, ch.minOff, ch.maxOff, 4, (x, z, yaw) => {
        const [lx, lz] = lateralAxis(yaw)
        const [fx, fz] = forwardAxis(yaw)
        const at = (u, v, y) => [x + lx * u + fx * v, gy + y, z + lz * u + fz * v]
        put(out.solid, out.solidColors, { p: at(0, 0, 0.65), r: [0, yaw, 0], s: [2.4, 1.3, 1.6] },
          pick(rand, ['#7a4a24', '#8b5a2b', '#6b3f1f']))
        for (const u of [-0.7, 0.7]) {
          put(out.metal, out.metalColors, { p: at(u, 0.85, 0.65), r: [0, yaw, 0], s: [0.16, 1.4, 0.12] }, '#c9a24a')
        }
        put(out.glow, out.glowColors, { p: at(0, 0, 1.55), r: [0, yaw, 0], s: [2.5, 0.5, 1.7] }, '#ffc83a')
      })
    }

    // A wrecked hull lying on the floor, with a mast still standing.
    if (spec.wrecks) {
      const wk = spec.wrecks
      scatterBeside(wk.count, wk.minOff, wk.maxOff, 14, (x, z, yaw) => {
        put(out.solid, out.solidColors, { p: [x, gy + 1.4, z], r: [0.12, yaw, 0.18], s: [16, 3, 6] },
          pick(rand, ['#5a3e2a', '#6e4c32', '#4a3426']))
        put(out.metal, out.metalColors, { p: [x, gy + 7, z], r: [0.15, yaw, -0.3], s: [0.5, 15, 0.5] }, '#8a7a60')
        // a lantern still burning at the bow, and a green glint on the mast top
        const [lx, lz] = lateralAxis(yaw)
        const [fx, fz] = forwardAxis(yaw)
        put(out.glowBalls, out.glowBallColors, { p: [x + fx * 7.4 + lx * 0.4, gy + 3.3, z + fz * 7.4 + lz * 0.4], r: [0, 0, 0], s: [0.9, 0.9, 0.9] }, '#ffcf6b')
      })
    }

    return out
  }, [cx, cz, R, gy, spec])

  const flora = useMemo(() => [...(spec.forest?.model?.species || []), ...(spec.scrub?.model?.species || [])], [spec])

  const geos = useMemo(
    () => ({
      cone: new THREE.ConeGeometry(0.5, 1, 7),
      hill: THEME.surfaces ? rockCone() : new THREE.ConeGeometry(0.5, 1, 9),
      puff: new THREE.SphereGeometry(0.5, 10, 7),
      ball: new THREE.SphereGeometry(0.5, 8, 6),
      cyl: new THREE.CylinderGeometry(0.5, 0.55, 1, 6),
      arch: new THREE.TorusGeometry(4.4, 0.72, 8, 18),
      // one-triangle leaf, wide at the root and pointed at the tip (kelp, seagrass)
      blade: (() => {
        const g = new THREE.BufferGeometry()
        g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0, 0.5, 0], 3))
        g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
        g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2))
        return g
      })(),
      // a coarse bead, for glowing tips and lanterns
      gem: new THREE.SphereGeometry(0.5, 5, 4),
    }),
    [],
  )

  const mat = useMemo(
    () => ({
      white: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1 }),
      solid: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.88, metalness: 0.02 }),
      metal: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.42, metalness: 0.7 }),
      banner: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.55, metalness: 0.02 }),
      snow: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.92 }),
      arch: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4, metalness: 0.04 }),
      cloud: new THREE.MeshStandardMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: spec.clouds ? spec.clouds.opacity : 0.32,
        depthWrite: false,
        roughness: 1,
        emissive: spec.clouds ? spec.clouds.emissive : '#c9dcf2',
        emissiveIntensity: spec.clouds ? spec.clouds.emissiveIntensity : 0.25,
      }),
      // floodlight head — one warm source, same as the original pylons
      flood: new THREE.MeshStandardMaterial({
        color: '#fffbe8',
        emissive: '#fff3c4',
        emissiveIntensity: 1.4,
        roughness: 0.3,
      }),
      // self-coloured signs and lamps. Basic so a dark theme still shows them;
      // instance colour tints each one, which a shared emissive cannot.
      glow: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: true }),
      // kelp and seagrass: two-sided blades that sway (see litUnderwater)
      kelp: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8, side: THREE.DoubleSide }),
    }),
    [spec.clouds],
  )

  // Fish Pond only: everything lit by the surface above, rim and caustics
  const rock = useMemo(() => {
    if (!THEME.water) return mats.rock
    const cs = THEME.water.caustics
    litUnderwater(mat.solid, cs, gy)
    litUnderwater(mat.white, cs, gy)
    litUnderwater(mat.kelp, cs, gy, { sway: true })
    litUnderwater(mat.arch, cs, gy)
    return litUnderwater(mats.rock.clone(), cs, gy)
  }, [mats, mat, gy])

  // Sea: four slabs framing the circuit's own bounding box, so the water starts a
  // fixed distance past the outermost road however long and thin the track is.
  const sea = useMemo(() => {
    if (!spec.sea) return null
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
    for (const t of TRACK.tiles) {
      x0 = Math.min(x0, t.pos[0]); x1 = Math.max(x1, t.pos[0])
      z0 = Math.min(z0, t.pos[2]); z1 = Math.max(z1, t.pos[2])
    }
    const m = TRACK.roadWidth / 2 + spec.sea.inner
    x0 -= m; x1 += m; z0 -= m; z1 += m
    const big = 4800
    const rects = []
    const cxm = (x0 + x1) / 2
    const czm = (z0 + z1) / 2
    // north / south / west / east, overlapping at the corners
    rects.push({ x: cxm, z: z0 - big / 2, w: big * 2, d: big })
    rects.push({ x: cxm, z: z1 + big / 2, w: big * 2, d: big })
    rects.push({ x: x0 - big / 2, z: czm, w: big, d: big * 2 })
    rects.push({ x: x1 + big / 2, z: czm, w: big, d: big * 2 })
    const out = rects.map((r) => ({ ...r, shallow: false, lift: 0 }))
    // pale shallows along the shoreline
    const sh = 60
    out.push({ x: cxm, z: z0 - sh / 2, w: x1 - x0 + 2 * sh, d: sh, shallow: true, lift: 0.02 })
    out.push({ x: cxm, z: z1 + sh / 2, w: x1 - x0 + 2 * sh, d: sh, shallow: true, lift: 0.02 })
    out.push({ x: x0 - sh / 2, z: czm, w: sh, d: z1 - z0, shallow: true, lift: 0.02 })
    out.push({ x: x1 + sh / 2, z: czm, w: sh, d: z1 - z0, shallow: true, lift: 0.02 })
    return out
  }, [spec])

  const span = Math.max(2600, (R + THEME.fog.far + 200) * 2)
  // rolling themes get a real mesh; the rest keep the single flat quad
  const land = useMemo(() => {
    if (!HAS_TERRAIN) return null
    const N = 220
    const g = new THREE.PlaneGeometry(span, span, N, N)
    g.rotateX(-Math.PI / 2)
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) p.setY(i, terrainHeight(p.getX(i) + cx, p.getZ(i) + cz))
    g.computeVertexNormals()
    return g
  }, [span, cx, cz])
  const trunkGeo = extra.palm ? geos.cyl : geos.cone
  const scrubGeo = extra.roundScrub ? geos.ball : geos.cone

  return (
    <group>
      {land ? (
        <mesh position={[cx, GROUND_Y, cz]} geometry={land} receiveShadow>
          <primitive object={ground} attach="material" />
        </mesh>
      ) : (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cx, GROUND_Y, cz]} receiveShadow>
          <planeGeometry args={[span, span]} />
          <primitive object={ground} attach="material" />
        </mesh>
      )}
      {extra.treeSpots.length > 0 && <Trees spots={extra.treeSpots} species={flora} />}
      {extra.palmSpots.length > 0 && <Palms spots={extra.palmSpots} />}
      {extra.cactusSpots.length > 0 && <Cacti spots={extra.cactusSpots} />}
      {THEME.landforms && <Landforms lists={extra.land} />}
      {THEME.tufts && <Grass />}

      {sea && (
        <group position={[0, GROUND_Y, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          {sea.map((r, i) => (
            <mesh key={i} position={[r.x, -r.z, 0.04 + r.lift]}>
              <planeGeometry args={[r.w, r.d]} />
              <meshStandardMaterial
                color={r.shallow ? spec.sea.shallow : spec.sea.color}
                roughness={r.shallow ? 0.3 : 0.22}
                metalness={r.shallow ? 0.05 : 0.15}
              />
            </mesh>
          ))}
        </group>
      )}
      <Shapes items={extra.hills} geometry={geos.hill} material={mat.white} colors={extra.hillColors} />
      <Shapes items={extra.spires} geometry={geos.hill} material={rock} colors={extra.spireColors} />
      <Shapes items={extra.snow} geometry={geos.cone} material={mat.snow} colors={extra.snowColors} />
      <Shapes items={extra.dunes} geometry={geos.hill} material={THEME.surfaces?.ground ? ground : mat.white} colors={THEME.surfaces?.ground ? undefined : extra.duneColors} receiveShadow />
      <Boxes items={extra.rocks} material={rock} colors={extra.rockColors} castShadow receiveShadow />

      <Shapes items={extra.trunks} geometry={trunkGeo} material={mat.white} colors={extra.trunkColors} />
      <Shapes items={extra.posts} geometry={geos.cyl} material={mat.white} colors={extra.postColors} />
      <Shapes items={extra.crowns} geometry={geos.cone} material={mat.white} colors={extra.crownColors} castShadow />
      <Shapes items={extra.cacti} geometry={geos.cyl} material={mat.white} colors={extra.cactusColors} />
      <Shapes items={extra.scrub} geometry={scrubGeo} material={mat.white} colors={extra.scrubColors} />

      <Boxes items={extra.stands} material={mats.concrete} colors={extra.standColors} castShadow receiveShadow />
      <Boxes items={extra.crowd} material={mat.white} colors={extra.crowdColors} />
      <Boxes items={extra.metal} material={mat.metal} colors={extra.metalColors} castShadow />
      <Boxes items={extra.solid} material={mat.solid} colors={extra.solidColors} castShadow />
      <Boxes items={extra.fronds} material={mat.solid} colors={extra.frondColors} />
      <Boxes items={extra.kelp} material={mat.kelp} colors={extra.kelpColors} />
      <Shapes items={extra.blades} geometry={geos.blade} material={mat.kelp} colors={extra.bladeColors} />
      <Boxes items={extra.banners} material={mat.banner} colors={extra.bannerColors} />
      <Boxes items={extra.glow} material={mat.glow} colors={extra.glowColors} />
      <Boxes items={extra.floods} material={mat.flood} />

      <Shapes items={extra.arches} geometry={geos.arch} material={mat.arch} colors={extra.archColors} castShadow />
      <Shapes items={extra.coral} geometry={geos.cyl} material={mat.white} colors={extra.coralColors} />
      <Shapes items={extra.coralBalls} geometry={geos.ball} material={mat.white} colors={extra.coralBallColors} />
      <Shapes items={extra.boulders} geometry={geos.ball} material={rock} colors={extra.boulderColors} castShadow receiveShadow />
      <Shapes items={extra.glowBalls} geometry={geos.gem} material={mat.glow} colors={extra.glowBallColors} />
      <Shapes items={extra.balloons} geometry={geos.ball} material={mat.white} colors={extra.balloonColors} />
      <Shapes items={extra.clouds} geometry={geos.puff} material={mat.cloud} colors={extra.cloudColors} />
    </group>
  )
}
