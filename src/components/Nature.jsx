// Palms, cacti and landforms for the photo-lit themes: Scenery decides where they
// stand, this draws them. Each spot is { p, yaw, s: [x, y, z], v } where v picks
// one of a few carved or grown variants.
import { useMemo } from 'react'
import { Shapes } from './Boxes.jsx'
import { palm, palmMaterials, saguaro, cactusMaterial } from '../game/plants.js'
import { hoodoo, mesa, mountain, rockMaterial } from '../game/rocks.js'
import { THEME } from '../game/themes.js'

// Split spots by variant into [{ key, v, items }]
function byVariant(spots, count) {
  const out = []
  for (let v = 0; v < count; v++) {
    const items = spots.filter((s) => s.v % count === v).map((s) => ({ p: s.p, r: [0, s.yaw, 0], s: s.s }))
    if (items.length) out.push({ key: v, v, items })
  }
  return out
}

export function Palms({ spots }) {
  const parts = useMemo(() => {
    const mats = palmMaterials()
    return byVariant(spots, 4).map((g) => ({ ...g, ...palm(11 + g.v * 17), mats }))
  }, [spots])
  return parts.map(({ key, items, trunk, fronds, mats }) => (
    <group key={key}>
      <Shapes items={items} geometry={trunk} material={mats.trunk} castShadow receiveShadow />
      <Shapes items={items} geometry={fronds} material={mats.fronds} castShadow receiveShadow />
    </group>
  ))
}

export function Cacti({ spots }) {
  const parts = useMemo(() => {
    const material = cactusMaterial()
    return byVariant(spots, 6).map((g) => ({ ...g, geometry: saguaro(20 + g.v), material }))
  }, [spots])
  return parts.map((g) => <Shapes key={g.key} items={g.items} geometry={g.geometry} material={g.material} castShadow receiveShadow />)
}

const SHAPES = { mesa, hoodoo, mountain }
const VARIANTS = { mesa: 4, hoodoo: 3, mountain: 5 }

export function Landforms({ lists }) {
  const parts = useMemo(() => {
    const material = rockMaterial(...THEME.landforms)
    const out = []
    for (const kind in lists) {
      for (const g of byVariant(lists[kind], VARIANTS[kind])) out.push({ ...g, key: kind + g.v, geometry: SHAPES[kind](3.7 + g.v * 5.3), near: kind !== 'mountain', material })
    }
    return out
  }, [lists])
  return parts.map((g) => <Shapes key={g.key} items={g.items} geometry={g.geometry} material={g.material} castShadow={g.near} receiveShadow={g.near} />)
}
