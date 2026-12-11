import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'

const col = new THREE.Color()

const o = new THREE.Object3D()

function useInstanceMatrices(ref, items, colors) {
  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    for (let i = 0; i < items.length; i++) {
      const it = items[i]
      o.position.set(it.p[0], it.p[1], it.p[2])
      o.rotation.set(it.r[0], it.r[1], it.r[2], 'YXZ')
      o.scale.set(it.s[0], it.s[1], it.s[2])
      o.updateMatrix()
      mesh.setMatrixAt(i, o.matrix)
    }
    mesh.instanceMatrix.needsUpdate = true
    // per-instance tint, so one mesh can carry a whole palette
    if (colors && colors.length === items.length) {
      for (let i = 0; i < colors.length; i++) mesh.setColorAt(i, col.set(colors[i]))
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
    mesh.computeBoundingSphere()
  }, [ref, items, colors])
}

// A list scattered round the whole circuit is cut into ground squares, one mesh
// each, so the squares out of view (or out of the shadow map) are skipped. Small
// lists stay in one piece: another draw call would cost more than it saves.
const CELL = 160
const WORTH_SPLITTING = 40000 // triangles
const BOX = new THREE.BoxGeometry()

function useCells(items, colors, triangles) {
  return useMemo(() => {
    if (items.length * triangles < WORTH_SPLITTING) return [{ key: 'all', items, colors }]
    const cells = new Map()
    const tinted = colors && colors.length === items.length
    for (let i = 0; i < items.length; i++) {
      const key = `${Math.floor(items[i].p[0] / CELL)},${Math.floor(items[i].p[2] / CELL)}`
      let c = cells.get(key)
      if (!c) cells.set(key, (c = { key, items: [], colors: tinted ? [] : undefined }))
      c.items.push(items[i])
      if (tinted) c.colors.push(colors[i])
    }
    return [...cells.values()]
  }, [items, colors, triangles])
}

function Cell({ items, colors, geometry, material, castShadow, receiveShadow }) {
  const ref = useRef(null)
  useInstanceMatrices(ref, items, colors)
  return (
    <instancedMesh key={items.length} ref={ref} args={[undefined, undefined, items.length]} castShadow={castShadow} receiveShadow={receiveShadow}>
      <primitive object={geometry || BOX} attach="geometry" />
      <primitive object={material} attach="material" />
    </instancedMesh>
  )
}

function Instances({ items, geometry, material, colors, castShadow, receiveShadow }) {
  const triangles = geometry ? (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3 : 12
  const cells = useCells(items, colors, triangles)
  if (!items.length) return null
  return cells.map((c) => (
    <Cell key={c.key} items={c.items} colors={c.colors} geometry={geometry} material={material} castShadow={castShadow} receiveShadow={receiveShadow} />
  ))
}

// InstancedMeshes from a list of { p, r, s } box transforms.
export default function Boxes({ castShadow = false, receiveShadow = false, ...props }) {
  return <Instances castShadow={castShadow} receiveShadow={receiveShadow} {...props} />
}

// Same, for an arbitrary shared geometry (trees, floodlights, crowd blocks).
export function Shapes({ castShadow = false, receiveShadow = false, ...props }) {
  return <Instances castShadow={castShadow} receiveShadow={receiveShadow} {...props} />
}
