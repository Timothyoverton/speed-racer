// Trackside things people built: grandstands with a crowd in them, floodlight
// masts, sheds, flags, billboards and hot-air balloons. Scenery.jsx decides where
// each one goes; this draws them.
import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { Shapes } from './Boxes.jsx'
import { rng } from '../game/scatter.js'
import { box, rod } from '../game/truss.js'

const time = { value: 0 }
const join = (parts) => mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)))

// Run `vertex` (edits `transformed`) and `color` (edits `diffuseColor`).
function patch(m, key, { pars = '', vertex = '', tint = '', fpars = '', color = '', last = '' }) {
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = time
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;\n${pars}`)
      .replace('#include <color_vertex>', `#include <color_vertex>\n${tint}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertex}`)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${fpars}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${color}`)
      .replace('#include <opaque_fragment>', `${last}\n#include <opaque_fragment>`)
  }
  m.customProgramCacheKey = () => key
  return m
}

// --- grandstand: one 8 m bay, +x along the road, +z away from it, y = 0 at the road

export const BAY = 8
export const STAND_DEPTH = 11
const ROWS = 10
const ROW_D = 0.85
const ROW_H = 0.46
const FRONT = 1.7
const seatY = (r) => FRONT + r * ROW_H
const seatZ = (r) => 1.5 + r * ROW_D

function standGeometry() {
  const concrete = [box(BAY, FRONT + 0.9, 0.18, 0, (FRONT + 0.9) / 2, 0)]
  concrete.push(box(BAY, 0.25, 1.4, 0, FRONT - 0.125, 0.7))
  const seats = []
  for (let r = 0; r < ROWS; r++) {
    concrete.push(box(BAY, seatY(r), ROW_D, 0, seatY(r) / 2, seatZ(r)))
    for (let k = 0; k < 14; k++) {
      const x = -BAY / 2 + 0.55 + k * 0.53
      seats.push(box(0.44, 0.06, 0.4, x, seatY(r) + 0.36, seatZ(r) - 0.08))
      seats.push(box(0.44, 0.42, 0.06, x, seatY(r) + 0.6, seatZ(r) + 0.14))
    }
  }
  const back = seatZ(ROWS) - ROW_D / 2
  const steel = []
  const roofY = seatY(ROWS) + 4.4
  for (const x of [-BAY / 2 + 0.12]) {
    steel.push(rod([x, 0, back + 0.4], [x, roofY, back + 0.4], 0.16, 8))
    // cantilevered rafter, braced under
    steel.push(rod([x, roofY - 0.1, back + 0.6], [x, roofY + 1.3, -0.6], 0.1, 6))
    steel.push(rod([x, roofY - 1.5, back + 0.4], [x, roofY + 0.85, back - 5.2], 0.08, 6))
    for (let k = 0; k < 3; k++) steel.push(rod([x, roofY - 1.5 + k * 0.78, back + 0.4 - k * 1.85], [x, roofY + 0.2 + k * 0.28, back - 1.2 - k * 1.85], 0.05, 5))
  }
  steel.push(rod([-BAY / 2, FRONT + 1.05, 0], [BAY / 2, FRONT + 1.05, 0], 0.035, 6))
  const roof = new THREE.BoxGeometry(BAY, 0.14, back + 1.8)
  roof.rotateX(Math.atan2(1.4, back + 1.2))
  roof.translate(0, roofY + 0.72, back / 2 - 0.1)
  const fascia = box(BAY, 0.8, 0.12, 0, roofY + 1.3, -0.95)
  const wall = box(BAY, seatY(ROWS) + 1.3, 0.14, 0, (seatY(ROWS) + 1.3) / 2, back + 0.2)
  return { concrete: join(concrete), seats: join(seats), steel: join(steel), roof: join([roof, wall]), fascia }
}

function personGeometry() {
  const part = (g, skin) => {
    const n = g.toNonIndexed()
    n.setAttribute('aSkin', new THREE.Float32BufferAttribute(new Float32Array(n.attributes.position.count).fill(skin), 1))
    return n
  }
  const torso = new THREE.CylinderGeometry(0.21, 0.16, 0.56, 7)
  torso.scale(1, 1, 0.68)
  torso.translate(0, 0.72, 0)
  const legs = box(0.34, 0.16, 0.46, 0, 0.42, -0.16)
  const head = new THREE.SphereGeometry(0.115, 7, 6)
  head.translate(0, 1.15, 0)
  const hair = new THREE.SphereGeometry(0.125, 7, 4, 0, Math.PI * 2, 0, Math.PI * 0.5)
  hair.translate(0, 1.17, 0.015)
  const arms = [-1, 1].map((s) => rod([s * 0.22, 0.92, 0], [s * 0.2, 0.56, -0.2], 0.05, 5))
  return mergeGeometries([part(torso, 0), part(legs, 2), part(head, 1), part(hair, 3), ...arms.map((a) => part(a, 0))])
}

const SHIRTS = ['#c8323c', '#e8e8e6', '#2b4f86', '#24282e', '#e0b030', '#4a7a4c', '#d8d2c4', '#7a8ea6', '#b8563a', '#f2f2f0', '#5a3d6a', '#3c8fa8']

function Stands({ list, mats }) {
  const geo = useMemo(standGeometry, [])
  const person = useMemo(personGeometry, [])
  const { bays, plinths, crowds } = useMemo(() => {
    const rand = rng(77)
    const bays = [], plinths = [], crowds = []
    for (const s of list) {
      const people = [], shirts = []
      crowds.push({ people, shirts })
      const ax = [Math.cos(s.yaw), -Math.sin(s.yaw)] // local x in the world
      const az = [Math.sin(s.yaw), Math.cos(s.yaw)]
      const at = (x, y, z) => [s.p[0] + ax[0] * x + az[0] * z, s.p[1] + y, s.p[2] + ax[1] * x + az[1] * z]
      const n = Math.max(2, Math.round(s.len / BAY))
      for (let b = 0; b < n; b++) {
        const bx = (b - (n - 1) / 2) * BAY
        bays.push({ p: at(bx, 0, 0), r: [0, s.yaw, 0], s: [1, 1, 1] })
        for (let r = 0; r < ROWS; r++)
          for (let k = 0; k < 14; k++) {
            if (rand() < 0.3) continue
            const h = 0.92 + rand() * 0.16
            people.push({ p: at(bx - BAY / 2 + 0.55 + k * 0.53, seatY(r) + (rand() < 0.12 ? 0.35 : 0.02), seatZ(r) - 0.02), r: [0, s.yaw + (rand() - 0.5) * 0.7, 0], s: [h, h, h] })
            shirts.push(SHIRTS[(rand() * SHIRTS.length) | 0])
          }
      }
      plinths.push({ p: at(0, -s.drop / 2 - 0.02, STAND_DEPTH / 2 - 0.4), r: [0, s.yaw, 0], s: [n * BAY, s.drop, STAND_DEPTH] })
    }
    return { bays, plinths, crowds }
  }, [list])
  const unit = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
  return (
    <>
      <Shapes items={plinths} geometry={unit} material={mats.concrete} receiveShadow castShadow />
      <Shapes items={bays} geometry={geo.concrete} material={mats.concrete} receiveShadow castShadow />
      <Shapes items={bays} geometry={geo.seats} material={mats.seat} receiveShadow />
      <Shapes items={bays} geometry={geo.steel} material={mats.steel} castShadow />
      <Shapes items={bays} geometry={geo.roof} material={mats.sheet} castShadow receiveShadow />
      <Shapes items={bays} geometry={geo.fascia} material={mats.fascia} />
      {crowds.map((c, i) => (
        <Shapes key={i} items={c.people} geometry={person} material={mats.crowd} colors={c.shirts} cull />
      ))}
    </>
  )
}

// --- floodlight mast ---------------------------------------------------------------

function mastGeometry() {
  const H = 30
  const steel = [new THREE.CylinderGeometry(0.17, 0.42, H, 12).translate(0, H / 2, 0), new THREE.CylinderGeometry(0.75, 0.75, 0.5, 14).translate(0, 0.1, 0)]
  const lens = []
  for (let r = 0; r < 4; r++) {
    const y = H - 0.6 + r * 0.95
    steel.push(rod([-2.9, y, 0.1], [2.9, y, 0.1], 0.06, 6))
    for (let k = 0; k < 6; k++) {
      const x = -2.5 + k
      const can = new THREE.CylinderGeometry(0.36, 0.2, 0.34, 12)
      can.rotateX(Math.PI / 2 + 0.3)
      can.translate(x, y, 0.38)
      steel.push(can)
      const glass = new THREE.CircleGeometry(0.32, 14)
      glass.rotateX(0.3)
      glass.translate(x, y - 0.055, 0.56)
      lens.push(glass)
    }
  }
  for (const x of [-2.9, 0, 2.9]) steel.push(rod([x, H - 0.9, 0.05], [x, H + 2.6, 0.05], 0.07, 6))
  return { steel: join(steel), lens: join(lens) }
}

// --- shed: unit footprint, walls to y = 1, ridge along z ---------------------------

function shedGeometry() {
  const g = new THREE.BufferGeometry()
  const e = 0.5, r = 1.3
  const quad = (a, b, c, d) => [...a, ...b, ...c, ...a, ...c, ...d]
  const walls = [
    ...quad([e, 0, e], [e, 0, -e], [e, 1, -e], [e, 1, e]),
    ...quad([-e, 0, -e], [-e, 0, e], [-e, 1, e], [-e, 1, -e]),
    ...quad([-e, 0, e], [e, 0, e], [e, 1, e], [-e, 1, e]),
    ...quad([e, 0, -e], [-e, 0, -e], [-e, 1, -e], [e, 1, -e]),
    -e, 1, e, e, 1, e, 0, r, e,
    e, 1, -e, -e, 1, -e, 0, r, -e,
  ]
  g.setAttribute('position', new THREE.Float32BufferAttribute(walls, 3))
  g.computeVertexNormals()
  const o = 0.54
  const roof = new THREE.BufferGeometry()
  roof.setAttribute('position', new THREE.Float32BufferAttribute([
    ...quad([o, 0.98, o], [o, 0.98, -o], [0, r + 0.02, -o], [0, r + 0.02, o]),
    ...quad([-o, 0.98, -o], [-o, 0.98, o], [0, r + 0.02, o], [0, r + 0.02, -o]),
  ], 3))
  roof.computeVertexNormals()
  return { walls: g, roof }
}

// Corrugated sheet, in metres whatever the instance scale.
const SHEET = {
  pars: 'varying vec3 vSheet;\nvarying vec3 vSheetN;',
  vertex: `vec3 shS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
    vSheet = position * shS; vSheetN = normal;`,
  fpars: 'varying vec3 vSheet;\nvarying vec3 vSheetN;',
  color: `{
    float u = abs(vSheetN.x) > 0.5 ? vSheet.z : (abs(vSheetN.y) > 0.3 ? vSheet.z : vSheet.x);
    float rib = 0.5 + 0.5 * sin(u * 25.0);
    rib = mix(rib, 0.5, smoothstep(0.08, 0.2, fwidth(u)));
    diffuseColor.rgb *= 0.74 + 0.34 * rib;
    // streaks under the eaves and dirt at the foot
    diffuseColor.rgb *= 0.88 + 0.12 * sin(u * 1.7 + sin(u * 4.3) * 2.0) * smoothstep(0.0, 4.0, vSheet.y);
    diffuseColor.rgb *= mix(0.7, 1.0, smoothstep(0.0, 0.9, vSheet.y));
  }`,
}

// --- flags and billboards ------------------------------------------------------------

function boardGeometry(w, h) {
  const steel = []
  for (const x of [-w * 0.32, w * 0.32]) {
    steel.push(rod([x, -9, -0.35], [x, h * 0.45, -0.35], 0.14, 8))
    steel.push(rod([x, -h / 2, -0.2], [x, h / 2, -0.2], 0.06, 5))
  }
  for (const y of [-h / 2, h / 2]) steel.push(rod([-w / 2, y, -0.05], [w / 2, y, -0.05], 0.07, 6))
  for (const x of [-w / 2, w / 2]) steel.push(rod([x, -h / 2, -0.05], [x, h / 2, -0.05], 0.07, 6))
  // service walkway and lamps on arms
  steel.push(box(w, 0.06, 0.7, 0, -h / 2 - 0.2, 0.3))
  for (const x of [-w * 0.3, 0, w * 0.3]) {
    steel.push(rod([x, -h / 2 - 0.15, 0.1], [x, -h / 2 + 0.1, 1.3], 0.03, 5))
    steel.push(box(0.4, 0.14, 0.22, x, -h / 2 + 0.12, 1.35))
  }
  steel.push(box(w, h, 0.08, 0, 0, -0.06))
  return { steel: join(steel), face: new THREE.PlaneGeometry(w, h) }
}

// made-up companies
const ADS = [
  ['VELOCE', 'TYRES', '#111418', '#f4c21c', '#ffffff'],
  ['Northwind', 'ENERGY', '#0d4f8b', '#ffffff', '#8fd3ff'],
  ['APEX', 'LUBRICANTS', '#c4202c', '#ffffff', '#ffd9a0'],
  ['Koru', 'COFFEE ROASTERS', '#f1e9da', '#3a2418', '#a4552c'],
  ['HELIO', 'BRAKE SYSTEMS', '#f5f6f7', '#e2541b', '#22262c'],
  ['Meridian', 'WATCHES', '#16241f', '#d9c48a', '#d9c48a'],
]
function adTexture([name, line, bg, fg, accent], i) {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 420
  const g = c.getContext('2d')
  g.fillStyle = bg
  g.fillRect(0, 0, 1024, 420)
  g.fillStyle = accent
  if (i % 3 === 0) {
    g.beginPath()
    g.moveTo(760, 0); g.lineTo(1024, 0); g.lineTo(1024, 420); g.lineTo(600, 420)
    g.globalAlpha = 0.16
    g.fill()
    g.globalAlpha = 1
  } else if (i % 3 === 1) {
    g.fillRect(0, 372, 1024, 48)
  } else {
    g.fillRect(0, 0, 34, 420)
  }
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = fg
  g.font = `italic 900 ${Math.min(230, 1250 / name.length)}px "Arial Black", "DejaVu Sans", sans-serif`
  g.fillText(name, 512, 178, 900)
  g.fillStyle = accent === bg ? fg : accent
  if (i % 3 === 1) g.fillStyle = fg
  g.font = '700 58px "DejaVu Sans", Arial, sans-serif'
  g.letterSpacing = '14px'
  g.fillText(line, 512, 312, 880)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

// --- inflatable hoop: panels of coloured and white cloth welded at the seams

export const hoopMaterial = () => patch(new THREE.MeshStandardMaterial({ roughness: 0.5 }), 'hoop', {
  pars: 'varying vec3 vHoop;',
  vertex: `vHoop = position;
    {
      // pinched in at every seam
      float seam = abs(fract(atan(position.y, position.x) / 6.28318 * 16.0) - 0.5) * 2.0;
      transformed -= normal * 0.16 * pow(seam, 6.0);
    }`,
  fpars: 'varying vec3 vHoop;',
  color: `{
    float g = atan(vHoop.y, vHoop.x) / 6.28318 * 16.0 + 8.0;
    float seam = abs(fract(g) - 0.5) * 2.0;
    float l = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
    vec3 cloth = mix(vec3(l), diffuseColor.rgb, 0.9) * 0.72;
    diffuseColor.rgb = mix(cloth, vec3(0.74, 0.73, 0.7), step(0.5, fract(floor(g) * 0.5)));
    diffuseColor.rgb *= 1.0 - 0.45 * smoothstep(0.86, 1.0, seam);
    diffuseColor.rgb *= 0.9 + 0.1 * sin(atan(vHoop.z, length(vHoop.xy) - 4.4) * 9.0 + g * 3.0) * seam;
  }`,
})

// --- hot-air balloon -------------------------------------------------------------------

// 1 unit = the envelope's diameter; y = 0 at the basket floor
function balloonGeometry() {
  const pts = []
  for (let i = 0; i <= 22; i++) {
    const t = i / 22
    // round crown drawn in to the mouth
    const y = 0.32 + t * 1.08
    const r = t < 0.58 ? 0.07 + 0.43 * Math.sin((t / 0.58) * Math.PI * 0.5) ** 0.92 : 0.5 * Math.sqrt(Math.max(0, 1 - ((t - 0.58) / 0.42) ** 2))
    pts.push(new THREE.Vector2(Math.max(r, 0.001), y))
  }
  const skin = new THREE.LatheGeometry(pts, 72)
  // each gore bellies out between its tapes
  const p = skin.attributes.position
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i))
    const b = 1 - 0.028 * (1 - Math.abs(Math.sin(a * 9)))
    p.setX(i, p.getX(i) * b)
    p.setZ(i, p.getZ(i) * b)
  }
  skin.computeVertexNormals()
  const basket = [box(0.1, 0.075, 0.1, 0, 0.037, 0)]
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) basket.push(rod([sx * 0.045, 0.07, sz * 0.045], [sx * 0.05, 0.33, sz * 0.05], 0.0025, 4))
  return { skin, basket: join(basket) }
}

export default function Props({ lists, concrete }) {
  useFrame((_, dt) => {
    time.value += Math.min(dt, 0.1)
  })

  const geo = useMemo(() => ({ mast: mastGeometry(), shed: shedGeometry(), board: boardGeometry(11, 4.5), balloon: balloonGeometry(), unit: new THREE.BoxGeometry(1, 1, 1), pole: new THREE.CylinderGeometry(0.045, 0.08, 1, 8), cloth: new THREE.PlaneGeometry(1, 1, 14, 5).translate(0.5, 0, 0) }), [])
  const mats = useMemo(() => {
    const std = (o) => new THREE.MeshStandardMaterial(o)
    return {
      concrete,
      steel: std({ color: '#a9b0b8', roughness: 0.5, metalness: 0.45 }),
      seat: std({ color: '#2d5c9a', roughness: 0.55 }),
      // the underside of a roof faces shade, not the sunlit grass the light probe has
      sheet: patch(std({ color: '#d3d8dc', roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide }), 'stand-sheet', {
        last: `{
          float down = smoothstep(0.2, 0.8, -inverseTransformDirection(normal, viewMatrix).y);
          outgoingLight = mix(outgoingLight, vec3(dot(outgoingLight, vec3(0.3, 0.5, 0.2))) * vec3(1.04, 1.0, 0.95) * 1.3, down);
        }`,
      }),
      fascia: std({ color: '#b8242e', roughness: 0.5 }),
      lens: std({ color: '#fffdf4', emissive: '#fff6da', emissiveIntensity: 0.7, roughness: 0.15 }),
      door: std({ color: '#7b858f', roughness: 0.6, metalness: 0.2 }),
      basket: std({ color: '#6b4426', roughness: 0.9 }),
      cladding: patch(std({ roughness: 0.6, metalness: 0.12 }), 'shed-wall', SHEET),
      roof: patch(std({ color: '#8b9299', roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide }), 'shed-roof', SHEET),
      crowd: patch(std({ roughness: 0.85 }), 'crowd', {
        pars: 'attribute float aSkin;',
        tint: `float who = fract(sin(dot(instanceMatrix[3].xz, vec2(12.98, 78.23))) * 43758.5);
          vec3 skin = mix(vec3(0.62, 0.36, 0.23), vec3(0.12, 0.055, 0.03), who * who);
          if (aSkin > 2.5) vColor.rgb = who < 0.3 ? vColor.rgb : mix(vec3(0.02, 0.014, 0.01), vec3(0.22, 0.12, 0.05), fract(who * 7.0));
          else if (aSkin > 1.5) vColor.rgb = mix(vec3(0.03, 0.04, 0.07), vec3(0.16, 0.14, 0.11), fract(who * 13.0));
          else if (aSkin > 0.5) vColor.rgb = skin;`,
        vertex: `float ph = fract(sin(dot(instanceMatrix[3].xz, vec2(39.3, 11.1))) * 9631.7);
          transformed.y += max(0.0, sin(uTime * (5.0 + ph * 3.0) + ph * 40.0)) * 0.12 * step(0.72, ph);
          transformed.x += sin(uTime * (0.7 + ph) + ph * 60.0) * 0.05 * position.y;`,
      }),
      flag: patch(std({ roughness: 0.75, side: THREE.DoubleSide }), 'flag', {
        pars: 'varying vec2 vCloth;\nvarying float vFold;',
        vertex: `float fp = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.3;
          float wv = position.x * 7.0 - uTime * 7.5 + fp;
          transformed.z += (sin(wv) * 0.13 + sin(wv * 1.9 + position.y * 2.5) * 0.04) * position.x;
          transformed.y -= position.x * position.x * 0.14;
          vFold = cos(wv) * position.x;
          vCloth = position.xy;`,
        fpars: 'varying vec2 vCloth;\nvarying float vFold;',
        color: `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86), smoothstep(0.155, 0.165, abs(vCloth.y)) < 0.5 ? 1.0 : 0.0);
          diffuseColor.rgb *= 0.86 + 0.2 * vFold;`,
      }),
      balloon: patch(std({ roughness: 0.6, side: THREE.DoubleSide }), 'balloon', {
        pars: 'varying vec3 vB;\nflat varying float vWho;',
        vertex: 'vB = position; vWho = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9, 78.2))) * 4375.5);',
        fpars: 'varying vec3 vB;\nflat varying float vWho;',
        color: `{
          float gore = atan(vB.z, vB.x) / 6.28318 * 18.0 + 9.0;
          float band = vB.y * 9.0;
          float alt = vWho < 0.35 ? mod(floor(gore), 2.0) : (vWho < 0.7 ? step(0.5, fract((gore + floor(band) * 1.0) / 6.0)) : step(abs(vB.y - 0.92), 0.13));
          vec3 second = vWho < 0.5 ? vec3(0.88, 0.85, 0.78) : diffuseColor.bgr * 0.8 + 0.05;
          diffuseColor.rgb = mix(diffuseColor.rgb, second, alt);
          float tape = abs(fract(gore) - 0.5);
          diffuseColor.rgb *= 1.0 - 0.25 * smoothstep(0.47, 0.5, tape);
          // sun through the fabric keeps the shaded side glowing
          totalEmissiveRadiance += diffuseColor.rgb * 0.16;
        }`,
      }),
      ads: ADS.map((a, i) => std({ map: adTexture(a, i), roughness: 0.55 })),
    }
  }, [concrete])

  const shed = useMemo(() => ({
    body: lists.sheds.map((s) => ({ p: s.p, r: [0, s.yaw, 0], s: s.s })),
    tints: lists.sheds.map((s) => s.tint),
    doors: lists.sheds.map((s) => ({ p: [s.p[0] - Math.cos(s.yaw) * s.s[0] * 0.5, s.p[1] + s.s[1] * 0.36, s.p[2] + Math.sin(s.yaw) * s.s[0] * 0.5], r: [0, s.yaw, 0], s: [0.16, s.s[1] * 0.72, s.s[2] * 0.42] })),
  }), [lists])

  const flags = useMemo(() => ({
    poles: lists.flags.map((f) => ({ p: [f.p[0], f.p[1] - f.drop / 2, f.p[2]], r: [0, 0, 0], s: [1, f.drop, 1] })),
    // all blowing the same way
    cloth: lists.flags.map((f) => ({ p: [f.p[0], f.p[1] - f.h / 2 - 0.1, f.p[2]], r: [0, 0.7, 0], s: [f.w, f.h, 1] })),
    tints: lists.flags.map((f) => f.tint),
  }), [lists])
  const balloonTints = useMemo(() => lists.air.map((b) => b.tint), [lists])

  return (
    <group>
      {lists.stands.length > 0 && <Stands list={lists.stands} mats={mats} />}
      <Shapes items={lists.masts} geometry={geo.mast.steel} material={mats.steel} castShadow />
      <Shapes items={lists.masts} geometry={geo.mast.lens} material={mats.lens} />
      <Shapes items={shed.body} geometry={geo.shed.walls} material={mats.cladding} colors={shed.tints} castShadow receiveShadow />
      <Shapes items={shed.body} geometry={geo.shed.roof} material={mats.roof} castShadow />
      <Shapes items={shed.doors} geometry={geo.unit} material={mats.door} />
      <Shapes items={flags.poles} geometry={geo.pole} material={mats.steel} castShadow />
      <Shapes items={lists.legs} geometry={geo.pole} material={mats.steel} castShadow />
      <Shapes items={flags.cloth} geometry={geo.cloth} material={mats.flag} colors={flags.tints} castShadow />
      <Shapes items={lists.boards} geometry={geo.board.steel} material={mats.steel} castShadow />
      {mats.ads.map((m, i) => (
        <Shapes key={i} items={lists.boards.filter((_, k) => k % mats.ads.length === i)} geometry={geo.board.face} material={m} />
      ))}
      <Shapes items={lists.air} geometry={geo.balloon.skin} material={mats.balloon} colors={balloonTints} castShadow />
      <Shapes items={lists.air} geometry={geo.balloon.basket} material={mats.basket} />
    </group>
  )
}
