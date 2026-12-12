import { useEffect, useMemo } from 'react'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { carShine } from '../game/carShine.js'
import { THEME } from '../game/themes.js'
import { useQuality } from '../game/quality.js'

// The modelled cars (credits and licences in public/assets/CREDITS.md). Each is
// scaled to a real length and stood on the game's contact patch, with the wheels
// hung on steer > spin pivots.
//
//   length     - nose to tail, metres
//   pipes      - where the exhausts are: [x, y, how far in from the tail], metres from the car's origin
//   paint      - material names that take the player's colour (second is trim)
//   brake      - material names lit by the brake pedal
//   hide       - material names not drawn (plates, badges)
//   wheelNodes - one node per wheel, already separate
//   wheelParts - node or material names whose geometry is all four wheels in
//                one piece; it is cut into four by which corner each triangle is in
//   flip       - the model's nose points along -Z after loading

const BASE = import.meta.env.BASE_URL
const DRACO = BASE + 'draco/'

const CARS = {
  concept: {
    url: 'assets/car/CarConcept.glb',
    length: 3.85,
    pipes: [[0.4, -0.3], [-0.4, -0.3]],
    paint: ['Paint 1', 'Paint 2'],
    brake: ['Brakelight'],
    hide: ['License'],
    wheelNodes: ['WheelFrontL', 'WheelFrontR', 'WheelRearL', 'WheelRearR'],
    pads: /BrakePad/,
  },
  coupe: {
    url: 'assets/car/porsche911.glb',
    length: 4.5,
    pipes: [[0.5, -0.33, 0.12], [-0.5, -0.33, 0.12]],
    paint: ['paint'],
    brake: [],
    // one material covers head and tail lamps; only the tail ones are brake lights
    brakeRear: ['lights'],
    hide: ['license', 'logo'],
    wheelParts: { nodes: ['Cylinder000', 'Cylinder001', 'Cylinder.000', 'Cylinder.001'] },
    glass: ['window', 'glass'],
  },
  classic: {
    url: 'assets/car/datsun240k.glb',
    length: 4.5,
    pipes: [[0.5, -0.36, 0.1], [0.41, -0.36, 0.1]],
    paint: ['paint'],
    brake: ['red_glass'],
    hide: ['license', 'stickers'],
    wheelParts: { materials: ['tire', 'alloy'] },
    glass: ['glass'],
  },
}

const starts = (name, list) => (list || []).findIndex((p) => name.startsWith(p))

// Cut a world-space geometry into four by corner: [front-left, front-right,
// rear-left, rear-right] in the model's own frame (x across, z along).
function quarter(geo, cx, cz) {
  const g = geo.index ? geo.toNonIndexed() : geo
  const p = g.attributes.position
  const buckets = [[], [], [], []]
  for (let t = 0; t < p.count; t += 3) {
    const x = (p.getX(t) + p.getX(t + 1) + p.getX(t + 2)) / 3
    const z = (p.getZ(t) + p.getZ(t + 1) + p.getZ(t + 2)) / 3
    buckets[(z > cz ? 0 : 2) + (x > cx ? 0 : 1)].push(t)
  }
  return buckets.map((tris) => {
    const out = new THREE.BufferGeometry()
    for (const name of Object.keys(g.attributes)) {
      const a = g.attributes[name]
      const arr = new a.array.constructor(tris.length * 3 * a.itemSize)
      tris.forEach((t, i) => {
        for (let k = 0; k < 3 * a.itemSize; k++) arr[i * 3 * a.itemSize + k] = a.array[t * a.itemSize + k]
      })
      out.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize, a.normalized))
    }
    return out
  })
}

// The models are posed with the front wheels turned, up to 30 degrees. Spun about
// the car's axle that reads as the wheel waggling, so stand each one square first.
// A wheel's flat faces (disc, rim, sidewall) point along its own axle: take the
// direction near the spin axis that holds the most face area, and turn it onto it.
function trueUp(spin, axis) {
  spin.updateWorldMatrix(true, true)
  const inv = spin.matrixWorld.clone().invert()
  const T = new THREE.Matrix4()
  const unit = new THREE.Vector3(axis === 'x' ? 1 : 0, 0, axis === 'z' ? 1 : 0)
  const faces = [] // area-weighted normals, all folded to the same side
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  spin.traverse((m) => {
    if (!m.isMesh) return
    const { index, attributes } = m.geometry
    const pos = attributes.position
    T.multiplyMatrices(inv, m.matrixWorld)
    const n = index ? index.count : pos.count
    for (let i = 0; i < n; i += 3) {
      a.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(T)
      b.fromBufferAttribute(pos, index ? index.getX(i + 1) : i + 1).applyMatrix4(T)
      c.fromBufferAttribute(pos, index ? index.getX(i + 2) : i + 2).applyMatrix4(T)
      const f = new THREE.Vector3().subVectors(c, b).cross(a.sub(b))
      if (f.dot(unit) < 0) f.negate()
      faces.push(f)
    }
  })
  // two-degree bins out to 45 degrees; the fullest is the flat of the wheel
  const bins = new Map()
  const near = Math.cos(Math.PI / 4)
  const axle = unit.clone()
  let best = 0
  for (const f of faces) {
    const len = f.length()
    if (!len || f.dot(unit) < near * len) continue
    const key = `${Math.round((f.y / len) * 30)},${Math.round((f[axis === 'x' ? 'z' : 'x'] / len) * 30)}`
    const area = (bins.get(key)?.area || 0) + len
    bins.set(key, { area })
    if (area > best) {
      best = area
      axle.copy(f).normalize()
    }
  }
  const sum = new THREE.Vector3()
  for (const cone of [6, 3, 3]) {
    const min = Math.cos(THREE.MathUtils.degToRad(cone))
    sum.set(0, 0, 0)
    for (const f of faces) if (f.dot(axle) > min * f.length()) sum.add(f)
    if (sum.lengthSq() > 0) axle.copy(sum).normalize()
  }
  const square = new THREE.Quaternion().setFromUnitVectors(axle, unit)
  // the calipers hang on the steering pivot beside the spinning part
  for (const k of [...spin.children, ...spin.parent.children.filter((c) => c !== spin)]) {
    k.position.applyQuaternion(square)
    k.quaternion.premultiply(square)
  }
}

export function useCarGlb(id, ghost, color, wheelR, wheelY) {
  const spec = CARS[id] || CARS.concept
  const { scene } = useGLTF(BASE + spec.url, DRACO)
  const { coat } = useQuality()
  const paints = useMemo(() => [], [scene, spec, ghost, color])
  useEffect(() => {
    for (const c of paints) {
      c.clearcoat = coat ? 1 : 0
      c.needsUpdate = true
    }
  }, [paints, coat])
  return useMemo(() => {
    const root = scene.clone(true)
    root.updateMatrixWorld(true)

    const ghostMat = ghost
      ? new THREE.MeshStandardMaterial({ color: '#cfe6ff', transparent: true, opacity: 0.22, depthWrite: false, roughness: 0.4, metalness: 0.2 })
      : null
    const paint = new THREE.Color(color)
    const cache = new Map()
    const brake = []
    const fix = (m) => {
      if (cache.has(m.uuid)) return cache.get(m.uuid)
      const c = m.clone()
      const n = m.name || ''
      const pi = starts(n, spec.paint)
      if (pi === 0) {
        // metallic paint under a clear coat, so the sky rolls over the panels
        c.color.copy(paint)
        c.map = null
        // a night sky gives metal almost nothing to reflect, so the colour itself carries it
        c.metalness = THEME.city ? 0.25 : 0.6
        c.roughness = 0.38
        c.clearcoat = coat ? 1 : 0
        paints.push(c)
        c.clearcoatRoughness = 0.04
        c.envMapIntensity = 1.25
        carShine(c)
      } else if (pi > 0) {
        c.color.copy(paint).multiplyScalar(0.35)
        c.map = null
      }
      // real transmission costs a second render of the whole scene per frame;
      // plain tinted alpha reads the same at driving distance
      const glassy = c.transmission > 0 || starts(n, spec.glass) >= 0
      if (glassy) {
        const dark = n === 'Glass' || n === 'window' || n === 'glass'
        c.transmission = 0
        c.thickness = 0
        c.transparent = true
        c.opacity = dark ? 0.6 : 0.75
        c.depthWrite = false
        if (dark) c.color.set('#0c1116')
        c.roughness = 0.05
        c.metalness = 0
        carShine(c)
      }
      // bright trim mirrors the road beside it, not the colour of the far ground
      if (pi < 0 && !glassy && c.metalness > 0.7 && c.roughness < 0.6) carShine(c)
      if (starts(n, spec.brake) >= 0) {
        c.emissive.set('#ff1408')
        c.emissiveMap = null
        c.emissiveIntensity = 0.7
        brake.push(c)
      }
      cache.set(m.uuid, c)
      return c
    }
    const dress = (o) => {
      if (ghost) {
        o.material = ghostMat
        return
      }
      o.material = fix(o.material)
      o.castShadow = !o.name.startsWith('Interior') && !o.material.transparent
      o.receiveShadow = true
    }

    // meshes that are all four wheels in one piece
    const lumps = []
    const P = spec.wheelParts
    root.traverse((o) => {
      if (!o.isMesh) return
      // plates and badges carry marks the licences don't cover
      // (the Concept's wipers are 24k triangles under a tinted screen: never seen)
      if (starts(o.material?.name || '', spec.hide) >= 0 || o.name === 'License Plate' || o.name === 'BodyWindshieldWipers') {
        o.visible = false
        return
      }
      if (P && ((P.nodes && P.nodes.includes(o.parent?.name)) || (P.materials && P.materials.includes(o.material?.name)))) {
        lumps.push(o)
        return
      }
      dress(o)
    })

    const body = new THREE.Group()
    const wheels = new THREE.Group()
    body.add(root)
    const box = new THREE.Box3()
    const steer = []
    const spin = []
    const centres = []
    let r = 0.384
    const hang = (c) => {
      const st = new THREE.Group()
      const sp = new THREE.Group()
      sp.name = 'wheel-spin'
      st.position.copy(c)
      st.add(sp)
      wheels.add(st)
      st.updateMatrixWorld(true)
      steer.push(st)
      spin.push(sp)
      centres.push(c)
      return [st, sp]
    }

    // which way the car lies: its long axis becomes z
    const all = new THREE.Box3().setFromObject(root, true)
    const size = all.getSize(new THREE.Vector3())
    const quarterTurn = size.x > size.z

    if (spec.wheelNodes) {
      for (const name of spec.wheelNodes) {
        const w = root.getObjectByName(name)
        // vertex by vertex: the quick box is padded by a third on a turned node
        box.setFromObject(w, true)
        const c = box.getCenter(new THREE.Vector3())
        r = (box.max.y - box.min.y) / 2
        const [st, sp] = hang(c)
        const pads = spec.pads ? w.children.filter((k) => spec.pads.test(k.name)) : []
        sp.attach(w)
        for (const p of pads) st.attach(p)
      }
    } else {
      const turn = new THREE.Matrix4().makeRotationY(quarterTurn ? Math.PI / 2 : 0)
      const mid = all.getCenter(new THREE.Vector3()).applyMatrix4(turn)
      // per corner: the pieces of every lump, in the turned frame
      const corner = [[], [], [], []]
      for (const o of lumps) {
        o.visible = false
        const g = o.geometry.clone().applyMatrix4(o.matrixWorld).applyMatrix4(turn)
        for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k)
        quarter(g, mid.x, mid.z).forEach((q, i) => corner[i].push({ q, o }))
      }
      const back = turn.clone().invert()
      corner.forEach((parts) => {
        box.makeEmpty()
        for (const { q } of parts) {
          q.computeBoundingBox()
          box.union(q.boundingBox)
        }
        const c = box.getCenter(new THREE.Vector3())
        // the tyre sets the radius; arches or discs in the lump can't exceed it
        r = (box.max.y - box.min.y) / 2
        const [, sp] = hang(c.clone().applyMatrix4(back))
        for (const { q, o } of parts) {
          q.translate(-c.x, -c.y, -c.z)
          const m = new THREE.Mesh(q, o.material)
          m.name = 'wheel'
          dress(m)
          const holder = new THREE.Group()
          holder.rotation.y = quarterTurn ? -Math.PI / 2 : 0
          holder.add(m)
          sp.add(holder)
        }
      })
      if (quarterTurn) {
        // pivots must spin about the car's own axle, so turn the whole car instead
        for (const g of [body, wheels]) g.userData.turn = Math.PI / 2
      }
    }

    // In the frame after the optional quarter turn: z along, x across.
    const turnY = body.userData.turn || 0
    for (const sp of spin) trueUp(sp, turnY ? 'z' : 'x')
    const T = new THREE.Matrix4().makeRotationY(turnY)
    const cz = centres.map((c) => c.clone().applyMatrix4(T))
    const zf = (cz[0].z + cz[1].z) / 2
    const zr = (cz[2].z + cz[3].z) / 2
    const flip = spec.flip ?? zf < zr
    const s = spec.length / Math.max(size.x, size.z)
    const axleY = wheelY - wheelR + r * s
    const mid = new THREE.Vector3((cz[0].x + cz[1].x) / 2, cz[0].y, (zf + zr) / 2)
    const sign = flip ? -1 : 1
    const allT = all.clone().applyMatrix4(T)
    for (const g of [body, wheels]) {
      // outer: fit; inner: the quarter turn
      const inner = new THREE.Group()
      inner.rotation.y = turnY
      for (const k of [...g.children]) inner.add(k)
      g.add(inner)
      g.scale.setScalar(s)
      g.rotation.y = flip ? Math.PI : 0
      g.position.set(-mid.x * s * sign, axleY - mid.y * s, -mid.z * s * sign)
    }
    // lamps that share a material front and back: light only the ones behind the middle
    if (!ghost && spec.brakeRear) {
      const c = new THREE.Vector3()
      root.traverse((o) => {
        if (!o.isMesh || !o.visible || starts(o.material?.name || '', spec.brakeRear) < 0) return
        box.setFromObject(o).getCenter(c).applyMatrix4(T)
        if ((c.z - mid.z) * sign >= 0) return
        const m = o.material.clone()
        m.emissive.set('#ff2a14')
        m.emissiveMap = m.map
        m.emissiveIntensity = 0.7
        o.material = m
        brake.push(m)
      })
    }
    const tailZ = flip ? -(allT.max.z - mid.z) * s : (allT.min.z - mid.z) * s
    // steer and spin axes are the pivots' own; with a quarter turn the axle is z
    return {
      body,
      wheels,
      // cut wheels are ordered by position, so a flipped model's fronts are the last two
      steer: P && flip ? steer.slice(2) : steer.slice(0, 2),
      spin,
      spinAxis: turnY ? 'z' : 'x',
      // the game's wheel turns at its own radius
      spinSign: ((flip ? -1 : 1) * (turnY ? -1 : 1) * wheelR) / (r * s),
      pipes: spec.pipes,
      brake,
      tailZ,
    }
  }, [scene, spec, ghost, color, wheelR, wheelY, paints])
}
