// Tyre smoke and skid marks. Both are fixed-size pools written straight from
// the car telemetry each frame — no allocation, no React state.
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { carState } from '../game/carState.js'
import { getState } from '../game/store.js'
import { smokeMap } from '../game/textures.js'
import { THEME } from '../game/themes.js'

// what blows about here, and how bright unlit smoke may look after dark
const DUST_COLOR = THEME.surfaces?.road?.dust || '#b39469'
const SMOKE_COLOR = THEME.city ? '#5d564f' : '#aeb4bd'

const SMOKE = 200
const DUST = 260
const MARKS = 900 // quads of rubber, shared by both rear wheels
const MARK_STEP = 0.4 // metres between joins
const MARK_W = 0.15 // half width
const SLIP_ON = 0.16 // slip above this and the tyres start protesting
const WHEEL_X = 0.94
const WHEEL_Z = -1.38
const CONTACT_Y = -0.4 // car origin sits ~0.4 above the road surface

const SMOKE_VS = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  varying float vAlpha;
  void main() {
    vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * 420.0 / max(-mv.z, 1.0);
    gl_Position = projectionMatrix * mv;
  }
`

const SMOKE_FS = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uColor;
  varying float vAlpha;
  void main() {
    vec4 t = texture2D(uMap, gl_PointCoord);
    if (t.a * vAlpha < 0.004) discard;
    // blended in linear light by the composer: half the alpha reads as before
    gl_FragColor = vec4(uColor, t.a * vAlpha * 0.5);
  }
`

// Smoke and dust share a shader but not a pool: dust is heavier, warmer and
// lives longer, and one uColor can't be two colours.
function makePool(n, colour) {
  const pos = new Float32Array(n * 3)
  const vel = new Float32Array(n * 3)
  const size = new Float32Array(n)
  const alpha = new Float32Array(n)
  const life = new Float32Array(n)
  for (let i = 0; i < n; i++) pos[i * 3 + 1] = -1000
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1))
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1))
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6)
  const mat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: smokeMap() }, uColor: { value: new THREE.Color(colour) } },
    vertexShader: SMOKE_VS,
    fragmentShader: SMOKE_FS,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  })
  return { geo, mat, pos, vel, size, alpha, life, n }
}

export default function Effects() {
  const points = useRef(null)
  const cursor = useRef(0)
  const markCursor = useRef(0)
  const emitAcc = useRef(0)
  const wasAir = useRef(false)
  const dustPoints = useRef(null)
  const dustCursor = useRef(0)
  const dustAcc = useRef(0)

  const smoke = useMemo(() => {
    const pos = new Float32Array(SMOKE * 3)
    const vel = new Float32Array(SMOKE * 3)
    const size = new Float32Array(SMOKE)
    const alpha = new Float32Array(SMOKE)
    const life = new Float32Array(SMOKE)
    // park everything far below the world until it's used
    for (let i = 0; i < SMOKE; i++) pos[i * 3 + 1] = -1000
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1))
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1))
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6)
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: smokeMap() },
        uColor: { value: new THREE.Color(SMOKE_COLOR) },
      },
      vertexShader: SMOKE_VS,
      fragmentShader: SMOKE_FS,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    })
    return { geo, mat, pos, vel, size, alpha, life }
  }, [])

  const dust = useMemo(() => makePool(DUST, DUST_COLOR), [])

  // Rubber: strips of quads that share their joins, so nothing overlaps and a long
  // slide is one even mark.
  const rubber = useMemo(() => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MARKS * 12), 3))
    // across (-1..1), metres along, strength
    geo.setAttribute('aMark', new THREE.BufferAttribute(new Float32Array(MARKS * 12), 3))
    const idx = new Uint16Array(MARKS * 6)
    for (let q = 0; q < MARKS; q++) idx.set([0, 1, 2, 2, 1, 3].map((v) => v + q * 4), q * 6)
    geo.setIndex(new THREE.BufferAttribute(idx, 1))
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6)
    const mat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        attribute vec3 aMark;
        varying vec3 vMark;
        void main() {
          vMark = aMark;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vMark;
        float h(float n) { return fract(sin(n * 127.1) * 43758.5); }
        void main() {
          float x = vMark.x * 6.0;
          // tread ribs, and patches where the tyre skipped
          float rib = mix(h(floor(x)), h(floor(x) + 1.0), smoothstep(0.2, 0.8, fract(x)));
          float m = vMark.y * 1.3;
          float skip = mix(h(floor(m)), h(floor(m) + 1.0), fract(m));
          float a = vMark.z * smoothstep(1.0, 0.7, abs(vMark.x)) * (0.55 + 0.45 * rib) * (0.6 + 0.4 * skip);
          gl_FragColor = vec4(vec3(0.006), a);
        }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    })
    // where each wheel's strip has got to
    const ends = [1, -1].map(() => ({ on: false, p: [0, 0, 0], l: [0, 0, 0], r: [0, 0, 0], run: 0, k: 0 }))
    return { geo, mat, ends }
  }, [])

  useFrame((_, delta) => {
    const dt = Math.min(delta, 1 / 30)
    const s = carState
    const racing = getState().phase === 'racing'

    // --- advect existing smoke -------------------------------------------
    const { pos, vel, size, alpha, life } = smoke
    for (let i = 0; i < SMOKE; i++) {
      if (life[i] <= 0) continue
      life[i] -= dt
      const i3 = i * 3
      pos[i3] += vel[i3] * dt
      pos[i3 + 1] += vel[i3 + 1] * dt
      pos[i3 + 2] += vel[i3 + 2] * dt
      vel[i3] *= 1 - 1.4 * dt
      vel[i3 + 2] *= 1 - 1.4 * dt
      size[i] += 4.2 * dt
      alpha[i] = Math.max(life[i] / 1.5, 0) * 0.3
      if (life[i] <= 0) {
        alpha[i] = 0
        pos[i3 + 1] = -1000
      }
    }

    // --- dust ---------------------------------------------------------------
    // Heavier than tyre smoke: it barely spreads, it sinks, and it hangs about.
    {
      const d = dust
      for (let i = 0; i < d.n; i++) {
        if (d.life[i] <= 0) continue
        d.life[i] -= dt
        const i3 = i * 3
        d.pos[i3] += d.vel[i3] * dt
        d.pos[i3 + 1] += d.vel[i3 + 1] * dt
        d.pos[i3 + 2] += d.vel[i3 + 2] * dt
        d.vel[i3] *= 1 - 0.9 * dt
        d.vel[i3 + 2] *= 1 - 0.9 * dt
        d.vel[i3 + 1] -= 1.7 * dt // settles rather than billowing away
        d.size[i] += 2.4 * dt
        d.alpha[i] = Math.max(d.life[i] / 2.2, 0) * 0.42
        if (d.life[i] <= 0) {
          d.alpha[i] = 0
          d.pos[i3 + 1] = -1000
        }
      }

      const spawn = (n, up, spread) => {
        for (let k = 0; k < n; k++) {
          const i = dustCursor.current
          dustCursor.current = (dustCursor.current + 1) % d.n
          const side = k % 2 === 0 ? 1 : -1
          const i3 = i * 3
          d.pos[i3] = s.pos[0] + s.right[0] * side * WHEEL_X + s.fwd[0] * WHEEL_Z
          d.pos[i3 + 1] = s.pos[1] + CONTACT_Y + 0.15 + Math.random() * 0.25
          d.pos[i3 + 2] = s.pos[2] + s.right[2] * side * WHEEL_X + s.fwd[2] * WHEEL_Z
          d.vel[i3] = -s.fwd[0] * (1.5 + s.speed * 0.16) + (Math.random() - 0.5) * spread
          d.vel[i3 + 1] = up * (0.6 + Math.random())
          d.vel[i3 + 2] = -s.fwd[2] * (1.5 + s.speed * 0.16) + (Math.random() - 0.5) * spread
          d.size[i] = 1.3 + Math.random() * 1.2
          d.life[i] = 1.4 + Math.random() * 1.1
          d.alpha[i] = 0.42
        }
      }

      // There is no off-road: the barriers keep you on tarmac and there's no
      // ground collider past them, so "driving on the dirt" is a state the car
      // can't be in. Dust comes off the two surfaces that do exist.
      //
      // Kerbs — grit and marbles off the rumble strip, scaled by speed.
      if (racing && s.onKerb && s.speed > 8) {
        dustAcc.current += Math.min(s.speed * 0.55, 34) * dt
        const n = Math.floor(dustAcc.current)
        dustAcc.current -= n
        spawn(n, 1.1, 1.8)
      } else {
        dustAcc.current = 0
      }
      // Landings — the big one. Freefall and Stunt Park put the car down hard
      // from 2.5s in the air, and a burst out of the contact patches is what
      // makes that read as weight.
      if (racing && s.grounded && wasAir.current && s.landing > 0.3) {
        spawn(Math.min(Math.round(s.landing * 26), 30), 2.4, 4.0)
      }

      const dg = dustPoints.current?.geometry
      if (dg) {
        dg.attributes.position.needsUpdate = true
        dg.attributes.aSize.needsUpdate = true
        dg.attributes.aAlpha.needsUpdate = true
      }
    }

    // --- landing burst ------------------------------------------------------
    // Freefall's kickers put the car down hard; a puff out of both contact
    // patches sells the impact far better than the camera dip alone.
    if (racing && s.grounded && wasAir.current && s.landing > 0.25) {
      const n = Math.min(Math.round(s.landing * 26), 30)
      for (let k = 0; k < n; k++) {
        const i = cursor.current
        cursor.current = (cursor.current + 1) % SMOKE
        const side = k % 2 === 0 ? 1 : -1
        const i3 = i * 3
        pos[i3] = s.pos[0] + s.right[0] * side * WHEEL_X + (Math.random() - 0.5) * 1.2
        pos[i3 + 1] = s.pos[1] + CONTACT_Y + 0.2 + Math.random() * 0.3
        pos[i3 + 2] = s.pos[2] + s.right[2] * side * WHEEL_X + (Math.random() - 0.5) * 1.2
        vel[i3] = s.right[0] * side * (1.6 + Math.random() * 2.4) - s.fwd[0] * 2
        vel[i3 + 1] = 1.6 + Math.random() * 2.2
        vel[i3 + 2] = s.right[2] * side * (1.6 + Math.random() * 2.4) - s.fwd[2] * 2
        size[i] = 1.1 + Math.random() * 0.9
        life[i] = 1.0 + Math.random() * 0.8
        alpha[i] = 0.34
      }
    }
    wasAir.current = !s.grounded

    // --- emit ---------------------------------------------------------------
    const slipping = racing && s.grounded && s.slip > SLIP_ON
    const spinning = racing && s.grounded && s.throttle > 0.5 && s.speed < 6
    if (slipping || spinning) {
      const strength = Math.min((s.slip - SLIP_ON) * 3 + (spinning ? 0.6 : 0), 1.4)
      emitAcc.current += strength * 90 * dt
      const n = Math.floor(emitAcc.current)
      emitAcc.current -= n
      for (let k = 0; k < n; k++) {
        const i = cursor.current
        cursor.current = (cursor.current + 1) % SMOKE
        const side = k % 2 === 0 ? 1 : -1
        const i3 = i * 3
        pos[i3] =
          s.pos[0] + s.right[0] * side * WHEEL_X + s.fwd[0] * WHEEL_Z + (Math.random() - 0.5) * 0.4
        pos[i3 + 1] = s.pos[1] + CONTACT_Y + 0.25 + Math.random() * 0.2
        pos[i3 + 2] =
          s.pos[2] + s.right[2] * side * WHEEL_X + s.fwd[2] * WHEEL_Z + (Math.random() - 0.5) * 0.4
        // thrown backwards out of the contact patch, plus a little lift
        vel[i3] = -s.fwd[0] * (2 + s.speed * 0.12) + (Math.random() - 0.5) * 2.2
        vel[i3 + 1] = 1.1 + Math.random() * 1.2
        vel[i3 + 2] = -s.fwd[2] * (2 + s.speed * 0.12) + (Math.random() - 0.5) * 2.2
        size[i] = 0.9 + Math.random() * 0.7
        life[i] = 0.9 + Math.random() * 0.7
        alpha[i] = 0.3
      }
    }

    // --- lay rubber --------------------------------------------------------
    for (let w = 0; w < 2; w++) {
      const e = rubber.ends[w]
      if (!slipping && !spinning) {
        e.on = false
        continue
      }
      const side = w ? -1 : 1
      const x = s.pos[0] + s.right[0] * side * WHEEL_X + s.fwd[0] * WHEEL_Z
      const y = s.pos[1] + CONTACT_Y + 0.03 + ((s.right[1] || 0) * side * WHEEL_X + (s.fwd[1] || 0) * WHEEL_Z)
      const z = s.pos[2] + s.right[2] * side * WHEEL_X + s.fwd[2] * WHEEL_Z
      const dx = x - e.p[0], dz = z - e.p[2]
      const d = Math.hypot(dx, dz)
      if (e.on && d < MARK_STEP) continue
      // across the way the wheel is travelling, not the way it points
      const nx = e.on ? dz / d : s.right[0]
      const nz = e.on ? -dx / d : s.right[2]
      const l = [x + nx * MARK_W, y, z + nz * MARK_W]
      const r = [x - nx * MARK_W, y, z - nz * MARK_W]
      const k = Math.min(0.25 + Math.max(0, s.slip - SLIP_ON) * 1.6 + (spinning ? 0.3 : 0), 0.75)
      // a jump this long is a respawn, not a slide
      if (e.on && d < 6) {
        const q = markCursor.current
        markCursor.current = (q + 1) % MARKS
        const pa = rubber.geo.attributes.position
        const ma = rubber.geo.attributes.aMark
        pa.array.set([...e.l, ...e.r, ...l, ...r], q * 12)
        ma.array.set([1, e.run, e.k, -1, e.run, e.k, 1, e.run + d, k, -1, e.run + d, k], q * 12)
        pa.needsUpdate = true
        ma.needsUpdate = true
        e.run += d
        e.k = k
      } else e.k = 0
      e.on = true
      e.p = [x, y, z]
      e.l = l
      e.r = r
    }

    const geo = points.current?.geometry
    if (geo) {
      geo.attributes.position.needsUpdate = true
      geo.attributes.aSize.needsUpdate = true
      geo.attributes.aAlpha.needsUpdate = true
    }
  })

  return (
    <group>
      <points ref={points} frustumCulled={false}>
        <primitive object={smoke.geo} attach="geometry" />
        <primitive object={smoke.mat} attach="material" />
      </points>

      <points ref={dustPoints} frustumCulled={false}>
        <primitive object={dust.geo} attach="geometry" />
        <primitive object={dust.mat} attach="material" />
      </points>

      <mesh geometry={rubber.geo} material={rubber.mat} frustumCulled={false} renderOrder={2} />
    </group>
  )
}
