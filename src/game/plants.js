// Plants the tree library doesn't grow: coconut palms and saguaro cacti.
// Each is one geometry about a metre tall at scale 1 (base at y = 0), instanced.
import * as THREE from 'three'

function rng(seed) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const lerp = (a, b, t) => a + (b - a) * t

function build(pos, nor, uv, col, idx) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  if (nor) g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  if (!nor) g.computeVertexNormals()
  return g
}

// Sweep a ring of points along a curve. ring(t, angle) -> [radius, shade]
function sweep(curve, rows, sides, ring, out, color) {
  const { pos, uv, col, idx } = out
  const base = pos.length / 3
  const frames = curve.computeFrenetFrames(rows, false)
  const c = new THREE.Vector3()
  for (let i = 0; i <= rows; i++) {
    const t = i / rows
    curve.getPointAt(t, c)
    const N = frames.normals[i], B = frames.binormals[i]
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2
      const [r, k] = ring(t, a)
      pos.push(c.x + (N.x * Math.cos(a) + B.x * Math.sin(a)) * r, c.y + (N.y * Math.cos(a) + B.y * Math.sin(a)) * r, c.z + (N.z * Math.cos(a) + B.z * Math.sin(a)) * r)
      uv.push(j / sides, t)
      col.push(color[0] * k, color[1] * k, color[2] * k)
    }
  }
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < sides; j++) {
      const a = base + i * (sides + 1) + j
      const b = a + sides + 1
      idx.push(a, a + 1, b, a + 1, b + 1, b)
    }
  }
}

// --- palm ----------------------------------------------------------------------

// Leaflets fanned off a central stem, pointing to the tip.
function frondTexture() {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 128
  const g = c.getContext('2d')
  g.clearRect(0, 0, 512, 128)
  const rand = rng(4)
  g.lineCap = 'round'
  for (const side of [-1, 1]) {
    for (let i = 0; i < 64; i++) {
      const t = i / 64
      const x = 24 + t * 470
      const len = 62 * Math.sin(Math.PI * Math.min(1, 0.16 + t * 0.86)) ** 0.6
      const tone = 0.72 + rand() * 0.5
      g.strokeStyle = `rgb(${92 * tone},${128 * tone},${48 * tone})`
      g.lineWidth = 6.2
      g.beginPath()
      g.moveTo(x, 64)
      g.quadraticCurveTo(x + 14, 64 + side * len * 0.5, x + 26 + rand() * 12, 64 + side * len)
      g.stroke()
    }
  }
  g.strokeStyle = '#b3ad62'
  g.lineWidth = 5
  g.beginPath()
  g.moveTo(0, 64)
  g.lineTo(500, 64)
  g.stroke()
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

export function palm(seed) {
  const rand = rng(seed)
  const bend = 0.1 + rand() * 0.16
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.04, 0),
    new THREE.Vector3(bend * 0.18, 0.28, 0),
    new THREE.Vector3(bend * 0.55, 0.64, 0.01),
    new THREE.Vector3(bend * 1.15, 1, 0),
  ])
  const trunk = { pos: [], uv: [], col: [], idx: [] }
  sweep(curve, 40, 9, (t, a) => {
    const ring = Math.abs(((t * 20) % 1) - 0.5) * 2
    return [lerp(0.021, 0.0125, Math.min(1, t * 1.6)) * (1 + 0.1 * ring) + 0.012 * Math.exp(-t * 26), 0.62 + 0.38 * ring + 0.06 * Math.sin(a * 5)]
  }, trunk, [0.36, 0.29, 0.22])

  const head = curve.getPointAt(1)
  const f = { pos: [], nor: [], uv: [], col: [], idx: [] }
  const FRONDS = 19, SEG = 9
  const d = new THREE.Vector3(), side = new THREE.Vector3(), n = new THREE.Vector3(), p = new THREE.Vector3()
  for (let k = 0; k < FRONDS; k++) {
    const yaw = k * 2.39996 + rand() * 0.3
    const age = k / (FRONDS - 1) // 0 young and upright, 1 old and hanging
    let pitch = lerp(1.15, -0.25, age) + (rand() - 0.5) * 0.2
    const len = (0.36 + rand() * 0.08) * lerp(0.8, 1, Math.sin(Math.PI * Math.min(1, age + 0.35)))
    const droop = lerp(1.5, 1.75, rand())
    const width = 0.075
    const twist = (rand() - 0.5) * 0.5
    p.copy(head)
    const base = f.pos.length / 3
    for (let s = 0; s <= SEG; s++) {
      const t = s / SEG
      d.set(Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch), Math.sin(yaw) * Math.cos(pitch))
      side.set(-Math.sin(yaw), twist * t, Math.cos(yaw)).normalize()
      n.crossVectors(side, d).normalize()
      if (n.y < 0 && pitch > -1.3) n.negate()
      // the leaflets fold down either side of the stem
      for (const j of [-1, 0, 1]) {
        const fold = j ? -0.55 * width : 0
        f.pos.push(p.x + side.x * j * width + n.x * fold, p.y + side.y * j * width + n.y * fold, p.z + side.z * j * width + n.z * fold)
        f.nor.push(n.x * 0.6 + side.x * j * 0.35, n.y * 0.6 + 0.45, n.z * 0.6 + side.z * j * 0.35)
        f.uv.push(t, 0.5 + j * 0.5)
        const shade = lerp(0.62, 1.08, t) * (age > 0.9 ? 0.85 : 1)
        const dry = age > 0.9 ? 1.35 : 1
        f.col.push(shade * dry, shade, shade * (age > 0.9 ? 0.75 : 1))
      }
      if (s < SEG) {
        const b = base + s * 3
        f.idx.push(b, b + 1, b + 3, b + 1, b + 4, b + 3, b + 1, b + 2, b + 4, b + 2, b + 5, b + 4)
      }
      p.addScaledVector(d, len / SEG)
      pitch -= (droop / SEG) * (0.5 + t)
    }
  }
  return { trunk: build(trunk.pos, null, trunk.uv, trunk.col, trunk.idx), fronds: build(f.pos, f.nor, f.uv, f.col, f.idx) }
}

let palmMats = null
export function palmMaterials() {
  if (palmMats) return palmMats
  const fronds = new THREE.MeshStandardMaterial({ map: frondTexture(), alphaTest: 0.35, alphaToCoverage: true, side: THREE.DoubleSide, vertexColors: true, roughness: 0.55, metalness: 0, envMapIntensity: 1.1 })
  fronds.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
      .replace('#include <alphatest_fragment>', `{
        vec2 px = vMapUv * vec2(textureSize(map, 0));
        vec2 dx = dFdx(px), dy = dFdy(px);
        diffuseColor.a *= 1.0 + 0.35 * max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
      }
      #include <alphatest_fragment>`)
  }
  fronds.customProgramCacheKey = () => 'frond'
  palmMats = { trunk: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), fronds }
  return palmMats
}

// --- saguaro -------------------------------------------------------------------

export function saguaro(seed) {
  const rand = rng(seed)
  const out = { pos: [], uv: [], col: [], idx: [] }
  const RIBS = 11
  const green = [0.16, 0.24, 0.1]
  const limb = (curve, r0, rows) =>
    sweep(curve, rows, RIBS * 4, (t, a) => {
      const rib = 0.5 + 0.5 * Math.cos(a * RIBS)
      // swollen in the middle, waisted at the foot, rounded off at the crown
      const end = 1 - t
      const crown = end < 0.09 ? Math.sqrt(Math.max(0, 1 - (1 - end / 0.09) ** 2)) : 1
      const body = lerp(0.86, 1.06, Math.sin(Math.PI * Math.min(1, t * 1.1)))
      // pale spines down every crest, shade in the folds
      return [r0 * body * crown * (0.84 + 0.2 * rib), 0.5 + 0.5 * rib + (rib > 0.93 ? 0.28 : 0)]
    }, out, green)

  limb(new THREE.CatmullRomCurve3([new THREE.Vector3(0, -0.03, 0), new THREE.Vector3(0.006, 0.35, 0.004), new THREE.Vector3(-0.004, 0.7, 0), new THREE.Vector3(0, 1, 0)]), 0.062, 26)
  const arms = [0, 2, 3, 1][seed % 4]
  for (let k = 0; k < arms; k++) {
    const yaw = k * 2.3 + rand() * 1.2
    const at = 0.32 + rand() * 0.22
    const reach = 0.15 + rand() * 0.06
    const top = at + 0.22 + rand() * 0.26
    const dir = (r, y) => new THREE.Vector3(Math.cos(yaw) * r, y, Math.sin(yaw) * r)
    limb(new THREE.CatmullRomCurve3([dir(0.02, at), dir(reach * 0.7, at + 0.015), dir(reach, at + 0.08), dir(reach * 1.03, lerp(at, top, 0.6)), dir(reach, top)]), 0.041, 22)
  }
  return build(out.pos, null, out.uv, out.col, out.idx)
}

export const cactusMaterial = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 })
