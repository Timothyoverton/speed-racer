// Modelled trees for themes whose forest asks for them (`forest.model`).
//
// Each species is grown once by ez-tree (bark and needle textures included).
// Trees close enough to the road to be looked at are drawn as that model; every
// other one, and the woods covering the hills behind, is a picture of the same
// model on a card that turns to face you. Which a tree gets is fixed by its
// distance from the circuit, so nothing pops while driving.
import { useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { Tree, TreePreset } from '@dgreenheck/ez-tree'
import { Shapes } from './Boxes.jsx'

const up = new THREE.Vector3()

function grow(preset, seed) {
  const t = new Tree()
  if (!TreePreset[preset]) throw new Error(`unknown tree preset: ${preset}`)
  t.options.copy(structuredClone(TreePreset[preset]))
  const o = t.options
  o.seed = seed
  // The presets are built to be looked at one at a time. A forest needs fewer
  // triangles each: thin out the wood, which nobody sees, and keep the crown full
  // by making the leaf cards bigger.
  const pine = preset.startsWith('Pine')
  const bush = preset.startsWith('Bush')
  // Bushes are the most numerous thing in view and nobody studies one: a third
  // of the leaf cards, each bigger, covers the same ground for a third of the cost.
  const cut = pine
    ? { sections: 0.5, segments: 0.6, children: 0.8, leaves: 0.6, size: 1.8 }
    : bush
      ? { sections: 0.4, segments: 0.5, children: 0.6, leaves: 0.4, size: 2.4 }
      : { sections: 0.5, segments: 0.6, children: 0.85, leaves: 0.85, size: 1.97 }
  for (const k in o.branch.sections) o.branch.sections[k] = Math.max(2, Math.round(o.branch.sections[k] * cut.sections))
  for (const k in o.branch.segments) o.branch.segments[k] = Math.max(3, Math.round(o.branch.segments[k] * cut.segments))
  for (const k in o.branch.children) o.branch.children[k] = Math.max(2, Math.round(o.branch.children[k] * cut.children))
  o.leaves.count = Math.max(3, Math.round(o.leaves.count * cut.leaves))
  o.leaves.size *= cut.size
  t.generate()
  const bg = t.branchesMesh.geometry
  const lg = t.leavesMesh.geometry
  bg.computeBoundingBox()
  lg.computeBoundingBox()
  const box = bg.boundingBox.clone().union(lg.boundingBox)
  const height = box.max.y
  const bm = t.branchesMesh.material
  const lm = t.leavesMesh.material
  // the library's own materials are Phong and not instancing-aware; keep its
  // textures, light them the way the rest of the scene is lit
  const bark = new THREE.MeshStandardMaterial({ map: bm.map, normalMap: bm.normalMap, color: '#cfc4b6', roughness: 0.95, metalness: 0 })
  const leaves = new THREE.MeshStandardMaterial({
    map: lm.map,
    alphaTest: 0.4,
    alphaToCoverage: true,
    side: THREE.DoubleSide,
    roughness: 0.75,
    metalness: 0,
    envMapIntensity: 1.1,
  })
  // the bush textures are photographed much darker than the tree ones
  if (preset.startsWith('Bush')) leaves.color.setRGB(2.6, 2.5, 2.2)
  leafShading(leaves)
  // Leaves are flat cards: light them as if they were part of a rounded crown, and
  // darken the ones buried inside it, or the tree reads as scattered confetti.
  const n = lg.attributes.normal
  const p = lg.attributes.position
  const half = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2
  const shade = new Float32Array(n.count * 3)
  for (let i = 0; i < n.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    up.set(x, (y - height * 0.45) * 0.6 + height * 0.25, z).normalize()
    n.setXYZ(i, up.x, up.y, up.z)
    const out = Math.min(1, Math.hypot(x / half, (y / height - 0.55) * 1.6))
    // every spray catches the light a little differently
    const spray = Math.sin(Math.floor(i / 4) * 12.9898 + seed) * 43758.5453
    const k = (0.46 + 0.62 * out) * (0.72 + 0.56 * (spray - Math.floor(spray))) * (0.82 + 0.3 * Math.min(1, Math.max(0, y / height)))
    shade[i * 3] = shade[i * 3 + 1] = shade[i * 3 + 2] = k
  }
  lg.setAttribute('color', new THREE.BufferAttribute(shade, 3))
  leaves.vertexColors = true
  return { bg, lg, bark, leaves, height, box, bush, tris: ((bg.index?.count || 0) + (lg.index?.count || 0)) / 3 }
}

// Both sides of a leaf take the crown's light (three flips the normal on back
// faces, which turns half of every tree black), some sun comes through from
// behind, and cut-outs keep their coverage as they shrink.
function leafShading(m) {
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
      .replace(
        '#include <alphatest_fragment>',
        `{
          vec2 px = vMapUv * vec2(textureSize(map, 0));
          vec2 dx = dFdx(px), dy = dFdy(px);
          float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
          diffuseColor.a *= 1.0 + lod * 0.3;
        }
        #include <alphatest_fragment>`,
      )
      .replace(
        '#include <opaque_fragment>',
        `#if NUM_DIR_LIGHTS > 0
        {
          float through = pow(clamp(dot(normalize(vViewPosition), -directionalLights[0].direction), 0.0, 1.0), 3.0);
          outgoingLight += diffuseColor.rgb * directionalLights[0].color * vec3(0.9, 1.0, 0.35) * through * 0.35;
        }
        #endif
        #include <opaque_fragment>`,
      )
  }
  m.customProgramCacheKey = () => 'leaf'
}

// --- pictures of trees ---------------------------------------------------------

// Photograph a grown tree side on, unlit, into a small texture.
// The tree textures load in the background, so this hands back a blank picture
// and a function that takes it once they are in.
function portrait(g) {
  const W = Math.max(-g.box.min.x, g.box.max.x, -g.box.min.z, g.box.max.z) * 1.02
  const H = g.height * 1.02
  const rt = new THREE.WebGLRenderTarget(256, 512, { type: THREE.HalfFloatType, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 })
  return { map: rt.texture, aspect: (2 * W) / H, ready: () => !!(g.bark.map.image?.width && g.leaves.map.image?.width), take: (gl) => take(gl, g, rt, W, H) }
}

function take(gl, g, rt, W, H) {
  const scene = new THREE.Scene()
  const bark = new THREE.MeshBasicMaterial({ map: g.bark.map, color: '#8d8378', toneMapped: false })
  const leaf = new THREE.MeshBasicMaterial({ map: g.leaves.map, vertexColors: true, alphaTest: 0.3, side: THREE.DoubleSide, toneMapped: false })
  scene.add(new THREE.Mesh(g.bg, bark), new THREE.Mesh(g.lg, leaf))
  const cam = new THREE.OrthographicCamera(-W, W, H, 0, 0.1, 400)
  cam.position.set(0, 0, 200)
  const prev = { rt: gl.getRenderTarget(), color: gl.getClearColor(new THREE.Color()), alpha: gl.getClearAlpha(), tone: gl.toneMapping, auto: gl.autoClear }
  gl.toneMapping = THREE.NoToneMapping
  gl.autoClear = true
  gl.setRenderTarget(rt)
  // clear to leaf colour so edges don't pick up a dark rim when filtered
  gl.setClearColor(new THREE.Color('#2c3f1c'), 0)
  gl.clear()
  gl.render(scene, cam)
  gl.setRenderTarget(prev.rt)
  gl.setClearColor(prev.color, prev.alpha)
  gl.toneMapping = prev.tone
  gl.autoClear = prev.auto
  bark.dispose()
  leaf.dispose()
}

const CARD = (() => {
  const g = new THREE.PlaneGeometry(1, 1)
  g.translate(0, 0.5, 0)
  return g
})()

function cardMaterial(map) {
  const m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.4, alphaToCoverage: true, roughness: 0.9, metalness: 0, envMapIntensity: 1.1 })
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `vec4 mvPosition;
      {
        vec3 c = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float sx = length(instanceMatrix[0].xyz), sy = length(instanceMatrix[1].xyz);
        vec2 f = normalize(cameraPosition.xz - c.xz + 1e-4);
        vec3 right = vec3(f.y, 0.0, -f.x);
        mvPosition = viewMatrix * vec4(c + right * position.x * sx + vec3(0.0, position.y * sy, 0.0), 1.0);
        gl_Position = projectionMatrix * mvPosition;
        // rounded like a crown, not flat like a card
        vec3 n = normalize(right * position.x * 2.2 + vec3(f.x, 0.0, f.y) * 0.75 + vec3(0.0, 0.25 + position.y * 0.6, 0.0));
        vNormal = normalize((viewMatrix * vec4(n, 0.0)).xyz);
      }`,
    )
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <alphatest_fragment>',
      `{
        vec2 px = vMapUv * vec2(textureSize(map, 0));
        vec2 dx = dFdx(px), dy = dFdy(px);
        float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
        diffuseColor.a *= 1.0 + lod * 0.45;
      }
      #include <alphatest_fragment>`,
    )
  }
  m.customProgramCacheKey = () => 'treecard'
  return m
}

export default function Trees({ spots, species }) {
  const gl = useThree((s) => s.gl)
  const { groups, pics } = useMemo(() => {
    const out = []
    const pics = []
    species.forEach((sp, si) => {
      const mine = spots.filter((s) => s.species === si)
      if (!mine.length) return
      const t0 = performance.now()
      const g = grow(sp.preset, sp.seed)
      const full = mine.filter((s) => !s.lite)
      const cards = mine.filter((s) => s.lite)
      const tone = (list) => list.map((s) => s.tint)
      if (full.length) {
        const items = full.map((s) => {
          const k = s.h / g.height
          return { p: [s.x, s.y, s.z], r: [0, s.yaw, 0], s: [k * s.girth, k, k * s.girth] }
        })
        out.push({ key: `${si}f`, g, items, tints: tone(full) })
      }
      if (cards.length) {
        const pic = portrait(g)
        pics.push(pic)
        const items = cards.map((s) => ({ p: [s.x, s.y - 0.3, s.z], r: [0, 0, 0], s: [s.h * pic.aspect * s.girth, s.h, 1] }))
        out.push({ key: `${si}c`, items, tints: tone(cards), material: cardMaterial(pic.map) })
      }
      if (import.meta.env.DEV) console.info(`[trees] ${sp.preset}: ${full.length} x ${Math.round(g.tris)} tris + ${cards.length} cards, ${Math.round(performance.now() - t0)}ms`)
    })
    return { groups: out, pics }
  }, [spots, species])

  useFrame(() => {
    for (let i = pics.length - 1; i >= 0; i--) {
      if (!pics[i].ready()) continue
      pics[i].take(gl)
      pics.splice(i, 1)
    }
  })

  return (
    <group>
      {groups.map(({ key, g, items, tints, material }) =>
        material ? (
          <Shapes key={key} items={items} geometry={CARD} material={material} colors={tints} />
        ) : (
          <group key={key}>
            <Shapes items={items} geometry={g.bg} material={g.bark} castShadow={!g.bush} receiveShadow />
            <Shapes items={items} geometry={g.lg} material={g.leaves} colors={tints} castShadow={!g.bush} receiveShadow />
          </group>
        ),
      )}
    </group>
  )
}
