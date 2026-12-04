// The circuit as continuous swept meshes.
//
// The physics is a chain of straight slabs, and drawing it that way leaves every
// corner a fan of boxes: notches in the road edge, gaps between barrier pieces on
// the outside, ends poking out on the inside. Here one cross-section is carried
// along the joints between tiles instead, so kerbs and barriers bend with the
// road. It is display only: the colliders still come from TRACK.slabs, and the
// joints lie on the tiles' own end faces, so the drawn surface stays on the one
// you drive on.
//
// Every vertex carries uv in metres: u across (or around) the section, v along
// the lap. That is what lets the road shader put rubber on the racing line and
// paint on the edges without extra geometry.
import * as THREE from 'three'
import { TRACK } from './track.js'

const RW = TRACK.roadWidth
const TOP = TRACK.roadThick / 2
const o = new THREE.Object3D()

// --- joints ------------------------------------------------------------------

// Runs of tiles that really join up: a gap or a fork starts a new one.
const runs = (() => {
  const tiles = TRACK.tiles
  const ends = tiles.map((t) => {
    o.position.set(...t.pos)
    o.rotation.set(t.rot[0], t.rot[1], t.rot[2], 'YXZ')
    o.updateMatrixWorld()
    const m = o.matrixWorld
    const at = (z) => new THREE.Vector3(0, TOP, z).applyMatrix4(m)
    return {
      a: at(-t.size[2] / 2),
      b: at(t.size[2] / 2),
      lat: new THREE.Vector3(1, 0, 0).transformDirection(m),
      up: new THREE.Vector3(0, 1, 0).transformDirection(m),
    }
  })
  const out = []
  let run = null
  let dist = 0
  tiles.forEach((t, i) => {
    const e = ends[i]
    const joined = run && !t.branchStart && e.a.distanceTo(ends[i - 1].b) < 1.5
    if (!joined) {
      run = { tiles: [], frames: [{ p: e.a.clone(), lat: e.lat.clone(), up: e.up.clone(), d: dist }] }
      out.push(run)
    } else {
      // the shared joint sits halfway between the two tiles' end faces
      const f = run.frames[run.frames.length - 1]
      f.p.lerp(e.a, 0.5)
      f.lat.add(e.lat).normalize()
      f.up.add(e.up).normalize()
    }
    dist += t.size[2]
    run.tiles.push(t)
    run.frames.push({ p: e.b.clone(), lat: e.lat.clone(), up: e.up.clone(), d: dist })
  })
  return out
})()

// Split every run into the stretches where `want(tile)` holds.
function stretches(want) {
  const out = []
  for (const r of runs) {
    let cur = null
    r.tiles.forEach((t, i) => {
      if (!want(t)) {
        cur = null
        return
      }
      if (!cur) out.push((cur = { frames: [r.frames[i]], tiles: [] }))
      cur.frames.push(r.frames[i + 1])
      cur.tiles.push(t)
    })
  }
  return out
}

// --- lofting -----------------------------------------------------------------

// Carry a section along each stretch. The section is a list of points [x, y],
// counter-clockwise seen looking down the road, in metres from the road centre
// and surface. Each edge gets its own vertices so corners stay crisp.
//   taper - metres over which the section's height grows in at each end
//   colors(tile, edge) - optional [r, g, b] per edge
function loft(list, section, { taper = 0, colors, caps = false } = {}) {
  const pos = [], nor = [], uv = [], col = [], idx = []
  const v = new THREE.Vector3()
  const point = (f, x, y) => v.copy(f.p).addScaledVector(f.lat, x).addScaledVector(f.up, y)
  for (const s of list) {
    const d0 = s.frames[0].d
    const d1 = s.frames[s.frames.length - 1].d
    const grow = (f) => (taper ? Math.min(1, 0.02 + Math.min(f.d - d0, d1 - f.d) / taper) : 1)
    let around = 0
    for (let e = 0; e + 1 < section.length; e++) {
      const [x0, y0] = section[e]
      const [x1, y1] = section[e + 1]
      const len = Math.hypot(x1 - x0, y1 - y0)
      const nx = (y1 - y0) / len
      const ny = -(x1 - x0) / len
      for (let i = 0; i + 1 < s.frames.length; i++) {
        const base = pos.length / 3
        const c = colors ? colors(s.tiles[i], e) : null
        for (const f of [s.frames[i], s.frames[i + 1]]) {
          const g = grow(f)
          for (const [x, y, u] of [[x0, y0, around], [x1, y1, around + len]]) {
            point(f, x, y > 0 ? y * g : y)
            pos.push(v.x, v.y, v.z)
            v.set(0, 0, 0).addScaledVector(f.lat, nx).addScaledVector(f.up, ny).normalize()
            nor.push(v.x, v.y, v.z)
            uv.push(u, f.d)
            if (c) col.push(c[0], c[1], c[2])
          }
        }
        idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2)
      }
      around += len
    }
    if (!caps) continue
    for (const end of [0, 1]) {
      const f = s.frames[end ? s.frames.length - 1 : 0]
      const base = pos.length / 3
      const n = new THREE.Vector3().crossVectors(f.lat, f.up).multiplyScalar(end ? 1 : -1)
      const c = colors ? colors(s.tiles[end ? s.tiles.length - 1 : 0], 0) : null
      for (const [x, y] of section) {
        point(f, x, y)
        pos.push(v.x, v.y, v.z)
        nor.push(n.x, n.y, n.z)
        uv.push(x, y)
        if (c) col.push(c[0], c[1], c[2])
      }
      const tris = THREE.ShapeUtils.triangulateShape(section.map(([x, y]) => new THREE.Vector2(x, y)), [])
      for (const [a, b, d] of tris) idx.push(...(end ? [base + a, base + b, base + d] : [base + a, base + d, base + b]))
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  if (col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  return g
}

// --- the pieces --------------------------------------------------------------

const rgb = (hex) => new THREE.Color(hex).toArray()
const BARE = [1, 1, 1]
const COOL = ['#2b7fc4', '#2a93bd', '#3a62c8', '#2499a6'].map(rgb)
const WARM = ['#b93440', '#c04a32', '#cc6a2c', '#a53a62'].map(rgb)
const WALL_H = 1.35

// Road deck. The running surface is its own mesh with u measured from the centre
// line; the edges and underside share the concrete.
function roadGeometry() {
  const half = TRACK.tiles[0].size[0] / 2
  const n = 4
  const top = []
  for (let i = 0; i <= n; i++) top.push([half - (i / n) * half * 2, 0])
  const g = loft(stretches(() => true), top)
  // around -> signed metres from the centre, positive to +lateral
  const uv = g.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setX(i, half - uv.getX(i))
  return g
}

function deckGeometry() {
  const half = TRACK.tiles[0].size[0] / 2
  const t = TRACK.roadThick
  return loft(stretches(() => true), [[-half, 0], [-half, -t], [half, -t], [half, 0]], { caps: false })
}

// Raised kerb: a shallow ramp up from the road, then a flat crown to the wall.
function kerbGeometry() {
  const half = RW / 2
  const list = stretches((t) => t.curve || Math.abs(t.pitch) > 1e-3)
  const right = loft(list, [[half, 0.075], [half - 0.95, 0.085], [half - 1.45, 0.055], [half - 1.62, -0.01]], { taper: 5 })
  const left = loft(list, [[-half + 1.62, -0.01], [-half + 1.45, 0.055], [-half + 0.95, 0.085], [-half, 0.075]], { taper: 5 })
  return merge([right, left])
}

// Concrete safety barrier with a painted band near the top. The foot of the road
// side stands exactly where the collider's face is, and everything above leans
// away from it, so nothing you can see is closer than what you can hit.
function barrierGeometry() {
  const half = RW / 2
  // from the top outside edge, over the crown and down the road face
  const face = [
    [0.6, -0.35], [0.6, 0.12], [0.44, 0.42], [0.4, WALL_H - 0.03], [0.37, WALL_H],
    [0.25, WALL_H], [0.22, WALL_H - 0.03], [0.205, 1.18], [0.185, 0.86], [0.15, 0.4], [0.01, 0.12], [0, -0.05],
  ]
  const BAND = 7 // the edge between y 1.18 and 0.86
  const build = (side) => {
    const list = stretches((t) => !(side > 0 ? t.openPos : t.openNeg))
    const pts = face.map(([x, y]) => [side * (half + x), y])
    const section = side > 0 ? pts : pts.slice().reverse()
    const band = side > 0 ? BAND : face.length - 2 - BAND
    const tones = side > 0 ? COOL : WARM
    return loft(list, section, {
      caps: true,
      colors: (tile, e) => {
        const i = TRACK.tiles.indexOf(tile)
        if (e === band) return tones[Math.floor(i / 6) % tones.length]
        return BARE
      },
    })
  }
  return merge([build(1), build(-1)])
}

function merge(list) {
  const g = new THREE.BufferGeometry()
  for (const name of Object.keys(list[0].attributes)) {
    const size = list[0].attributes[name].itemSize
    const data = new Float32Array(list.reduce((n, x) => n + x.attributes[name].array.length, 0))
    let at = 0
    for (const x of list) {
      data.set(x.attributes[name].array, at)
      at += x.attributes[name].array.length
    }
    g.setAttribute(name, new THREE.BufferAttribute(data, size))
  }
  const idx = []
  let base = 0
  for (const x of list) {
    for (const i of x.index.array) idx.push(i + base)
    base += x.attributes.position.count
  }
  g.setIndex(idx)
  return g
}

let cache = null
export function ribbons() {
  if (!cache) cache = { road: roadGeometry(), deck: deckGeometry(), kerb: kerbGeometry(), barrier: barrierGeometry() }
  return cache
}
