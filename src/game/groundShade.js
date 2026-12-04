// Shadows on the ground from everything the sun's shadow map doesn't reach.
//
// The shadow map covers about 85 m round the car. Past that, trees and cliffs used to
// stand on evenly lit ground and looked pasted on. The sun never moves, so their
// shadows are drawn once, from above, into a map the ground material reads.
//
// Two channels: red for things that also cast into the shadow map (their drawn shadow
// hands over to the real one as you get near), green for things that never do, such as
// picture trees and the mountains.
import * as THREE from 'three'
import { THEME } from './themes.js'
import { BOUNDS } from './trackVisuals.js'
import { carState } from './carState.js'

const SIZE = 4096
const [cx, , cz] = BOUNDS.center
const HALF = BOUNDS.radius + 650
const S = THEME.sun.dir
const flat = Math.hypot(S[0], S[2]) || 1
const away = [-S[0] / flat, -S[2] / flat] // the way shadows fall
const run = Math.min(flat / S[1], 2.6) // metres of shadow per metre of height

const blank = new THREE.DataTexture(new Uint8Array([0, 0]), 1, 1, THREE.RGFormat)
blank.needsUpdate = true
const f = (n) => n.toFixed(5)

export const shadeUniforms = { uGroundShade: { value: blank }, uShadeCar: { value: new THREE.Vector2(1e6, 1e6) } }
export const SHADE_PARS = 'uniform sampler2D uGroundShade;\nuniform vec2 uShadeCar;'

// GLSL for a material's `shade`: direct sun off, sky light kept
export const SHADE_GLSL = /* glsl */ `{
  vec2 gs = texture2D(uGroundShade, (wpos.xz - vec2(${f(cx - HALF)}, ${f(cz - HALF)})) * ${f(1 / (2 * HALF))}).rg;
  // the edge of the sun's shadow map, which is square to the light
  vec2 gd = wpos.xz - uShadeCar;
  float gm = max(abs(dot(gd, vec2(${f(-away[1])}, ${f(away[0])}))), abs(dot(gd, vec2(${f(away[0])}, ${f(away[1])}))) * ${f(S[1])});
  float shadeK = max(gs.g, gs.r * smoothstep(78.0, 85.0, gm));
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.3, 0.34, 0.42), shadeK);
}`

// list: [{ x, z, r, h, kind, real }]. kind 'cone' narrows to a point, 'crown' is a
// ball on a stem, 'block' keeps its width.
export function drawGroundShade(list) {
  const t0 = performance.now()
  const c = document.createElement('canvas')
  c.width = c.height = SIZE
  const g = c.getContext('2d', { willReadFrequently: true })
  g.fillStyle = '#000'
  g.fillRect(0, 0, SIZE, SIZE)
  const k = SIZE / (2 * HALF)
  g.setTransform(k, 0, 0, k, -(cx - HALF) * k, -(cz - HALF) * k)
  g.globalCompositeOperation = 'lighten'
  g.lineCap = 'round'
  for (const o of list) {
    const ink = o.real ? '#f00' : '#0f0'
    g.fillStyle = g.strokeStyle = ink
    const tx = o.x + away[0] * o.h * run, tz = o.z + away[1] * o.h * run
    const nx = -away[1] * o.r, nz = away[0] * o.r
    g.beginPath()
    if (o.kind === 'cone') {
      g.moveTo(o.x + nx, o.z + nz)
      g.lineTo(tx, tz)
      g.lineTo(o.x - nx, o.z - nz)
      g.arc(o.x, o.z, o.r, Math.atan2(-nz, -nx), Math.atan2(nz, nx), Math.atan2(-nz, -nx) > 0)
      g.fill()
    } else if (o.kind === 'crown') {
      // a stem, then a ragged clump of blobs for the crown
      g.lineWidth = Math.max(0.6, o.r * 0.16)
      g.moveTo(o.x, o.z)
      g.lineTo(o.x + (tx - o.x) * 0.6, o.z + (tz - o.z) * 0.6)
      g.stroke()
      for (let i = 0; i < (o.real ? 11 : 6); i++) {
        const u = Math.sin(o.x * 3.1 + i * 2.4), v = Math.sin(o.z * 2.7 + i * 4.1)
        const m = 0.6 + 0.3 * u
        const w = o.r * 0.75 * v * (1 - 0.6 * Math.abs(u))
        g.beginPath()
        g.arc(o.x + (tx - o.x) * m - away[1] * w, o.z + (tz - o.z) * m + away[0] * w, o.r * (0.3 + 0.16 * Math.sin(i * 1.9 + o.x)), 0, Math.PI * 2)
        g.fill()
      }
    } else {
      g.lineWidth = o.r * 2
      const e = Math.max(0.01, o.h * run - o.r * 0.5)
      g.moveTo(o.x, o.z)
      g.lineTo(o.x + away[0] * e, o.z + away[1] * e)
      g.stroke()
    }
  }
  const px = g.getImageData(0, 0, SIZE, SIZE).data
  const data = new Uint8Array(SIZE * SIZE * 2)
  for (let i = 0, j = 0; i < px.length; i += 4) {
    data[j++] = px[i]
    data[j++] = px[i + 1]
  }
  const t = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGFormat)
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  shadeUniforms.uGroundShade.value = t
  if (import.meta.env.DEV) console.info(`[ground shade] ${list.length} shadows, ${Math.round(performance.now() - t0)}ms`)
}

// the shadow map follows the car in 4 m steps (Scene.jsx)
export function followShade() {
  shadeUniforms.uShadeCar.value.set(Math.round(carState.pos[0] / 4) * 4, Math.round(carState.pos[2] / 4) * 4)
}
