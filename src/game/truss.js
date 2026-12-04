// Steelwork: rods, boxes and the lattice truss the gates are made of.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

const UP = new THREE.Vector3(0, 1, 0)

export function rod(a, b, r, sides = 6) {
  const A = new THREE.Vector3(...a)
  const d = new THREE.Vector3(...b).sub(A)
  const len = d.length()
  const g = new THREE.CylinderGeometry(r, r, len, sides)
  g.translate(0, len / 2, 0)
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()))
  g.translate(...a)
  return g
}

export const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)

// Four chords laced with diagonals, standing on y = 0 and `len` tall.
export function truss(len, w, d, r = 0.05) {
  const parts = []
  const c = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]
  for (const [x, z] of c) parts.push(rod([x, 0, z], [x, len, z], r, 8))
  const n = Math.max(2, Math.round(len / Math.max(w, d)))
  const h = len / n
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 4; k++) {
      const [x0, z0] = c[k]
      const [x1, z1] = c[(k + 1) % 4]
      const flip = (i + k) % 2
      parts.push(rod([x0, (i + flip) * h, z0], [x1, (i + 1 - flip) * h, z1], r * 0.55, 5))
      if (i === 0) parts.push(rod([x0, r, z0], [x1, r, z1], r * 0.55, 5))
      parts.push(rod([x0, (i + 1) * h - r, z0], [x1, (i + 1) * h - r, z1], r * 0.55, 5))
    }
  return mergeGeometries(parts)
}
