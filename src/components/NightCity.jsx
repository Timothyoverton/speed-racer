// The city round the night circuit: towers with lit windows, signs, street lamps,
// and the car's own headlights.
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import Boxes, { Shapes } from './Boxes.jsx'
import { THEME } from '../game/themes.js'
import { TRACK } from '../game/track.js'
import { BOUNDS, GROUND_Y } from '../game/trackVisuals.js'
import { NOISE_GLSL } from '../game/glsl.js'
import { blocked, pick, rng } from '../game/scatter.js'
import { carState } from '../game/carState.js'
import { LAMP_ARM, LAMP_H, lamps } from '../game/nightLight.js'

const CITY = THEME.city
const [cx, , cz] = BOUNDS.center
const R = BOUNDS.radius

// --- buildings ------------------------------------------------------------------

function plan() {
  const rand = rng(2024)
  const boxes = [], tints = [], beacons = [], signs = []
  const tower = (x, z, w, d, h, yaw) => {
    const tint = pick(rand, CITY.walls)
    boxes.push({ p: [x, GROUND_Y + h / 2, z], r: [0, yaw, 0], s: [w, h, d] })
    tints.push(tint)
    let top = h
    // setbacks: a narrower block on top, sometimes two
    for (let k = 0, f = 0.72; k < 2 && h > 34 && rand() < 0.6; k++, f *= 0.65) {
      const up = h * (0.1 + rand() * 0.22)
      boxes.push({ p: [x, GROUND_Y + top + up / 2, z], r: [0, yaw, 0], s: [w * f, up, d * f] })
      tints.push(tint)
      top += up
    }
    if (top > 75) {
      boxes.push({ p: [x, GROUND_Y + top + 5, z], r: [0, yaw, 0], s: [0.5, 10, 0.5] })
      tints.push('#20242c')
      beacons.push({ p: [x, GROUND_Y + top + 10, z], r: [0, 0, 0], s: [0.9, 0.9, 0.9] })
    }
    return top
  }

  // beside the road
  const tiles = TRACK.tiles
  for (let i = 0, tries = 0; i < CITY.near && tries < CITY.near * 30; tries++) {
    const t = tiles[(rand() * tiles.length) | 0]
    const yaw = t.rot[1]
    const side = rand() < 0.5 ? 1 : -1
    const w = 12 + rand() * 16 // across, away from the road
    const d = 14 + rand() * 22 // along it
    const off = TRACK.roadWidth / 2 + 12 + w / 2 + rand() * rand() * 90
    const x = t.pos[0] + Math.cos(yaw) * side * off
    const z = t.pos[2] - Math.sin(yaw) * side * off
    if (blocked(x, z, Math.hypot(w, d) / 2 + 3)) continue
    if (boxes.some((b) => Math.hypot(b.p[0] - x, b.p[2] - z) < (Math.max(b.s[0], b.s[2]) + Math.max(w, d)) * 0.52)) continue
    const road = t.pos[1] - GROUND_Y
    const h = road + 7 + rand() * rand() * 46
    tower(x, z, w, d, h, yaw)
    if (signs.length < CITY.signs && rand() < 0.75) {
      // hung on the wall that faces the road
      const tall = rand() < 0.5
      const sh = tall ? Math.min(11, h * 0.45) : 2.6
      const sw = tall ? sh * 0.25 : 10.4
      const y = Math.min(h - sh / 2 - 1, road + 3 + sh / 2 + rand() * 4)
      const along = (rand() - 0.5) * Math.max(0, d - sw - 2)
      const out = -(side * (w / 2 + 0.35))
      signs.push({
        p: [x + Math.cos(yaw) * out + Math.sin(yaw) * along, GROUND_Y + y, z - Math.sin(yaw) * out + Math.cos(yaw) * along],
        yaw: yaw - (side * Math.PI) / 2,
        s: [sw, sh, 1],
        tall,
        v: (rand() * 60) | 0,
      })
    }
    i++
  }

  // the skyline, taller toward one end so it has a centre
  const core = [cx + Math.cos(0.9) * (R + 380), cz + Math.sin(0.9) * (R + 380)]
  for (let i = 0, tries = 0; i < CITY.far && tries < CITY.far * 10; tries++) {
    const a = rand() * Math.PI * 2
    const rad = R + 60 + rand() * 760
    const x = cx + Math.cos(a) * rad
    const z = cz + Math.sin(a) * rad
    const w = 18 + rand() * 30
    const d = 18 + rand() * 30
    if (blocked(x, z, Math.hypot(w, d) / 2 + 8)) continue
    const near = Math.exp(-((Math.hypot(x - core[0], z - core[1]) / 420) ** 2))
    tower(x, z, w, d, 18 + rand() * 46 + near * (50 + rand() * 150), Math.round(rand() * 4) * 0.39)
    i++
  }
  // low blocks between the streets (one every 70 m, see streets()), so from the road
  // the ground is roofs with light between them
  const tall = boxes.slice()
  const G = 70, N = Math.ceil((R + 1150) / G)
  for (let gx = Math.floor(cx / G) - N; gx <= Math.floor(cx / G) + N; gx++) {
    for (let gz = Math.floor(cz / G) - N; gz <= Math.floor(cz / G) + N; gz++) {
      const mx = (gx + 1) * G, mz = (gz + 1) * G
      if (Math.hypot(mx - cx, mz - cz) > R + 1150) continue
      for (const [u, v] of [[-13, -13], [13, -13], [-13, 13], [13, 13]]) {
        if (rand() < 0.1) continue
        const w = 19 + rand() * 6, d = 19 + rand() * 6
        const x = mx + u, z = mz + v
        if (blocked(x, z, 18) || tall.some((b) => Math.abs(b.p[0] - x) < (b.s[0] + b.s[2] + w) * 0.42 && Math.abs(b.p[2] - z) < (b.s[0] + b.s[2] + d) * 0.42)) continue
        const h = 7 + rand() * rand() * 22
        boxes.push({ p: [x, GROUND_Y + h / 2, z], r: [0, 0, 0], s: [w, h, d] })
        tints.push(pick(rand, CITY.walls))
      }
    }
  }
  // lift housings, tanks and air handlers on the nearer roofs
  const near = boxes.filter((b) => b.s[0] > 8 && Math.hypot(b.p[0] - cx, b.p[2] - cz) < R + 120)
  for (const b of near) {
    const top = b.p[1] + b.s[1] / 2
    for (let k = 0; k < 5; k++) {
      const u = (rand() - 0.5) * (b.s[0] - 5), v = (rand() - 0.5) * (b.s[2] - 5)
      const s = [1.5 + rand() * 3, 1 + rand() * 2, 1.5 + rand() * 3]
      boxes.push({ p: [b.p[0] + Math.cos(b.r[1]) * u + Math.sin(b.r[1]) * v, top + s[1] / 2, b.p[2] - Math.sin(b.r[1]) * u + Math.cos(b.r[1]) * v], r: b.r, s })
      tints.push('#4a4e56')
    }
  }
  return { boxes, tints, beacons, signs }
}

// Window grid in metres, each pane lit or dark on its own. Far enough away that a
// pane is smaller than a pixel, the wall settles on their average instead.
function facade() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0 })
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFace;\nflat varying float vSeed;\nflat varying float vRoof;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          vec3 q = (position + 0.5) * sc;
          vFace = abs(normal.x) > 0.5 ? vec3(q.z, q.y, sc.y) : vec3(q.x, q.y, sc.y);
          vRoof = step(0.5, abs(normal.y));
          vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9, 78.2)) + dot(normal, vec3(1.0, 2.0, 3.0))) * 4375.5);
        }`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${NOISE_GLSL}\nvarying vec3 vFace;\nflat varying float vSeed;\nflat varying float vRoof;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (vRoof < 0.5 && vFace.z > 4.0) {
          // each building has its own bay width and window shape
          float bay = 1.7 + 1.5 * fract(vSeed * 7.3);
          float ribbon = step(0.72, fract(vSeed * 3.7)); // some have unbroken window bands
          vec2 g = vFace.xy / vec2(bay, 3.2);
          vec2 id = floor(g);
          vec2 f = fract(g);
          vec2 aa = fwidth(g) + 1e-4;
          vec2 lo = vec2(mix(0.2, 0.03, ribbon), 0.26), hi = vec2(mix(0.8, 0.97, ribbon), 0.82);
          vec2 in2 = smoothstep(lo - aa, lo + aa, f) * (1.0 - smoothstep(hi - aa, hi + aa, f));
          float pane = in2.x * in2.y;
          float blur = smoothstep(0.35, 1.1, max(aa.x, aa.y));
          pane = mix(pane, (hi.x - lo.x) * (hi.y - lo.y), blur);
          float r = srHash(id + vSeed * 91.0);
          float floorOn = srHash(vec2(id.y, vSeed * 53.0));
          float share = mix(0.14, 0.42, fract(vSeed * 11.1)) + step(0.9, floorOn) * 0.5;
          float on = mix(step(1.0 - share, r), share, blur);
          float tone = srHash(id * 1.7 + vSeed * 17.0);
          vec3 warm = mix(vec3(1.0, 0.62, 0.28), vec3(1.0, 0.82, 0.58), tone);
          vec3 cool = mix(vec3(0.72, 0.88, 1.0), vec3(0.95, 0.97, 1.0), tone);
          vec3 lamp = mix(warm, cool, step(0.7, fract(vSeed * 5.9 + step(0.93, tone) * 0.5)));
          // ceiling lights: brighter at the top of the pane, blinds part way down some
          float room = 0.45 + 0.75 * smoothstep(0.2, 0.85, f.y);
          room *= mix(1.0, 0.35, step(0.6, srHash(id + 5.0)) * step(0.55, f.y));
          room *= 0.75 + 0.5 * srNoise(vec2(f.x * 5.0 + id.x * 9.0, f.y * 3.0 + id.y * 5.0));
          room = mix(room, 0.8, blur);
          totalEmissiveRadiance += lamp * pane * on * room * (0.3 + 1.25 * tone * tone) * 0.9;
          // curtains drawn in from the sides, and people's clutter along the sill
          float cur = step(0.55, srHash(id * 3.1 + 2.0)) * 0.3 * srHash(id + 11.0);
          totalEmissiveRadiance *= 1.0 - (1.0 - blur) * pane * on * 0.6 * (1.0 - smoothstep(cur, cur + 0.03, min(f.x - lo.x, hi.x - f.x)));
          totalEmissiveRadiance *= 1.0 - (1.0 - blur) * pane * on * 0.5 * (1.0 - smoothstep(0.0, 0.03, f.y - lo.y - 0.14 * srHash(floor(vec2(f.x * 7.0, 0.0)) + id * 5.0)));
          // glazing bar
          float bar = (1.0 - smoothstep(0.02, 0.03 + aa.x, abs(f.x - 0.5))) * (1.0 - blur);
          on *= 1.0 - 0.8 * bar;
          diffuseColor.rgb *= 1.0 - 0.72 * pane * (1.0 - bar);
          // floor slabs and rain streaks on the wall between
          diffuseColor.rgb *= 0.8 + 0.3 * srFbm(vFace.xy * vec2(0.6, 0.07));
          // street light climbing the first few storeys
          totalEmissiveRadiance += diffuseColor.rgb * (vec3(1.0, 0.66, 0.38) * 0.3 * exp(-vFace.y / 14.0) + vec3(0.1, 0.085, 0.1));
          // dark glass still mirrors the sky glow
          totalEmissiveRadiance += vec3(0.02, 0.022, 0.035) * pane * (1.0 - on) * (0.4 + r);
          // shopfronts at street level
          float shop = step(vFace.y, 3.6) * step(0.4, fract(vSeed * 19.0)) * step(0.35, srHash(vec2(id.x, vSeed * 7.0)));
          totalEmissiveRadiance += mix(lamp, vec3(0.5, 0.9, 1.0), step(0.8, tone)) * shop * smoothstep(0.04, 0.1, f.x) * (1.0 - smoothstep(0.9, 0.96, f.x)) * 0.7;
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>`)
  }
  m.customProgramCacheKey = () => 'facade'
  return m
}

// --- signs ------------------------------------------------------------------------

const WORDS = [['HOTEL', '#ff4f7b'], ['RAMEN', '#ffb13d'], ['KARAOKE', '#c56bff'], ['24H', '#4dffb8'], ['NOVA', '#46d8ff'], ['ARCADE', '#ff5f3c'], ['CINEMA', '#ffd84a'], ['GARAGE', '#6f9bff']]
function neon(word, color, tall) {
  const c = document.createElement('canvas')
  c.width = tall ? 128 : 512
  c.height = tall ? 512 : 128
  const g = c.getContext('2d')
  g.fillStyle = '#07080c'
  g.fillRect(0, 0, c.width, c.height)
  g.strokeStyle = color
  g.fillStyle = '#fff'
  g.shadowColor = color
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const tube = (draw) => {
    g.shadowBlur = 26
    g.lineWidth = 7
    draw()
    draw()
    g.shadowBlur = 0
    g.strokeStyle = '#fff'
    g.globalAlpha = 0.65
    g.lineWidth = 2
    draw()
    g.globalAlpha = 1
    g.strokeStyle = color
  }
  tube(() => g.strokeRect(14, 14, c.width - 28, c.height - 28))
  if (tall) {
    const step = (512 - 60) / word.length
    g.font = `700 ${Math.min(82, step * 0.95)}px sans-serif`
    tube(() => [...word].forEach((ch, i) => g.strokeText(ch, 64, 30 + step * (i + 0.5))))
  } else {
    g.font = `700 ${Math.min(84, 640 / word.length)}px sans-serif`
    tube(() => g.strokeText(word, 256, 67))
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(2.2, 2.2, 2.2) })
}

// --- lamps ------------------------------------------------------------------------

// Origin at the road surface beside the pole; the arm reaches along +x.
function lampGeometry() {
  const pole = new THREE.CylinderGeometry(0.07, 0.12, LAMP_H + 1.6, 8)
  pole.translate(0, LAMP_H / 2 - 1.2, 0)
  const bend = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, LAMP_H - 0.5, 0),
    new THREE.Vector3(0.35, LAMP_H - 0.08, 0),
    new THREE.Vector3(1.0, LAMP_H + 0.06, 0),
    new THREE.Vector3(LAMP_ARM - 0.4, LAMP_H + 0.08, 0),
  ])
  const arm = new THREE.TubeGeometry(bend, 10, 0.055, 6)
  const hood = new THREE.BoxGeometry(1.0, 0.1, 0.34)
  hood.translate(LAMP_ARM, LAMP_H + 0.07, 0)
  const lens = new THREE.BoxGeometry(0.86, 0.05, 0.26)
  lens.translate(LAMP_ARM, LAMP_H, 0)
  return { body: mergeGeometries([pole, arm, hood].map((g) => g.toNonIndexed())), lens }
}

function Headlights() {
  const light = useRef(null)
  useFrame(() => {
    const l = light.current
    if (!l) return
    const [x, y, z] = carState.pos
    const f = carState.fwd
    l.position.set(x + f[0] * 2.4, y + 0.35, z + f[2] * 2.4)
    l.target.position.set(x + f[0] * 26, y - 0.9 + f[1] * 24, z + f[2] * 26)
    l.target.updateMatrixWorld()
  })
  return <spotLight ref={light} color="#e8f0ff" intensity={34} distance={110} angle={0.46} penumbra={0.9} decay={1.02} />
}

// Streets far below the circuit: kerb-lit blocks with traffic moving along them.
function streets() {
  const m = new THREE.MeshStandardMaterial({ color: '#15171c', roughness: 0.9 })
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = clock
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vStreet;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvStreet = (modelMatrix * vec4(position, 1.0)).xz;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      ${NOISE_GLSL}
      uniform float uTime;
      varying vec2 vStreet;
      // along x: one street every 70 m, 14 m wide
      vec3 street(vec2 p, float seed) {
        float row = floor(p.y / 70.0);
        float y = p.y - (row + 0.5) * 70.0;
        float aa = fwidth(p.y) + fwidth(p.x) * 0.2 + 0.01;
        float on = 1.0 - smoothstep(7.0, 7.0 + aa, abs(y));
        vec3 c = vec3(0.0);
        // lamps every 28 m on both kerbs, and the pools under them
        vec2 l = vec2(mod(p.x, 28.0) - 14.0, abs(y) - 6.0);
        c += vec3(1.0, 0.6, 0.28) * 0.55 * exp(-dot(l, l) / 60.0);
        c += vec3(1.0, 0.72, 0.42) * 3.0 * exp(-dot(l, l) / (0.3 + aa * aa * 0.3)) / (1.0 + aa * aa * 0.6);
        // cars: white toward, red away
        for (int k = 0; k < 2; k++) {
          float dir = k == 0 ? 1.0 : -1.0;
          float lane = y - dir * 2.6;
          float x = p.x - dir * uTime * (11.0 + 4.0 * srHash(vec2(row, seed + float(k))));
          float cell = floor(x / 24.0);
          float there = step(0.45, srHash(vec2(cell, row * 3.1 + seed + float(k) * 7.0)));
          float dx = mod(x, 24.0) - 12.0;
          vec2 q = vec2(dx * 0.5, abs(lane) - 0.6);
          vec3 hue = k == 0 ? vec3(1.0, 0.95, 0.85) : vec3(1.0, 0.07, 0.03);
          c += hue * there * (2.4 * exp(-dot(q, q) / (0.12 + aa * aa * 0.2)) / (1.0 + aa * aa * 0.5) + 0.35 * exp(-(dx * dx / 30.0 + lane * lane / 3.0)));
        }
        return c * max(on, 0.25);
      }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // seen edge-on the streets run together: settle on their average
        float edge = smoothstep(5.0, 26.0, max(fwidth(vStreet.x), fwidth(vStreet.y)));
        totalEmissiveRadiance += mix(street(vStreet, 1.0) + street(vStreet.yx, 5.0), vec3(0.1, 0.06, 0.034), edge);
        // the blocks between: roofs, yards and the odd lit doorway
        vec2 lot = floor(vStreet / 17.5);
        totalEmissiveRadiance += vec3(0.05, 0.04, 0.035) * (0.4 + srHash(lot)) * (0.5 + srNoise(vStreet * 0.2));`)
  }
  m.customProgramCacheKey = () => 'streets'
  return m
}

const clock = { value: 0 }

// Lamps over the road light the car as it passes under them.
function Passing() {
  const light = useRef(null)
  useFrame((_, dt) => {
    clock.value += Math.min(dt, 0.1)
    const l = light.current
    if (!l) return
    const [x, y, z] = carState.pos
    const f = carState.fwd
    let best = 1e9, hit = null
    for (const p of lamps) {
      const d = (p.head[0] - x) ** 2 + (p.head[1] - y - 8) ** 2 + (p.head[2] - z) ** 2
      if (d < best) { best = d; hit = p }
    }
    const pool = hit ? Math.exp(-best / 170) : 0
    // between lamps the light comes from behind, along the road
    l.position.set(x - f[0] * 4.4, y + 6.4, z - f[2] * 4.4)
    l.intensity = 9 + 24 * pool
  })
  return <pointLight ref={light} color={CITY.lamp} distance={12} decay={1.1} />
}

export default function NightCity() {
  const { boxes, tints, beacons, signs } = useMemo(plan, [])
  const mats = useMemo(
    () => ({
      facade: facade(),
      street: streets(),
      beacon: new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.25, 0.2) }),
      steel: new THREE.MeshStandardMaterial({ color: '#4a505b', roughness: 0.55, metalness: 0.3 }),
      lens: new THREE.MeshBasicMaterial({ color: new THREE.Color(CITY.lamp).multiplyScalar(6) }),
    }),
    [],
  )
  const boards = useMemo(() => {
    const geo = new THREE.PlaneGeometry(1, 1)
    const out = []
    for (const tall of [true, false]) {
      WORDS.forEach(([word, color], k) => {
        const items = signs.filter((s) => s.tall === tall && s.v % WORDS.length === k).map((s) => ({ p: s.p, r: [0, s.yaw, 0], s: s.s }))
        if (items.length) out.push({ key: word + tall, items, geo, material: neon(word, color, tall) })
      })
    }
    return out
  }, [signs])
  const lamp = useMemo(() => ({ ...lampGeometry(), items: lamps.map((l) => ({ p: l.pos, r: [0, l.yaw + (l.side > 0 ? Math.PI : 0), 0], s: [1, 1, 1] })) }), [])

  return (
    <group>
      <Boxes items={boxes} colors={tints} material={mats.facade} receiveShadow castShadow />
      <Boxes items={beacons} material={mats.beacon} />
      {boards.map((b) => (
        <Shapes key={b.key} items={b.items} geometry={b.geo} material={b.material} />
      ))}
      <Shapes items={lamp.items} geometry={lamp.body} material={mats.steel} castShadow />
      <Shapes items={lamp.items} geometry={lamp.lens} material={mats.lens} />
      <Headlights />
      <Passing />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cx, GROUND_Y + 0.12, cz]} material={mats.street}>
        <planeGeometry args={[4200, 4200]} />
      </mesh>
    </group>
  )
}
