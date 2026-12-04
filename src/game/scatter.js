// Seeded placement helpers shared by everything that scatters props round a circuit.
import { TRACK } from './track.js'
import { sampleTrack } from './trackQuery.js'

export function rng(seed) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function pick(rand, list) {
  return list[(rand() * list.length) | 0]
}

// Road forward at yaw 0 is +Z. +lateral (sampleTrack, yaw 0) is +X, which is
// (cos yaw, -sin yaw). Check: yaw 0 → (1, 0).
export function lateralAxis(yaw) {
  return [Math.cos(yaw), -Math.sin(yaw)]
}
export function forwardAxis(yaw) {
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

// Is (x, z) within `extra` metres of anything you drive on or fly over?
export const blocked = buildKeepOut()
