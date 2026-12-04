// Tyre smoke and skid marks. Both are fixed-size pools written straight from
// the car telemetry each frame — no allocation, no React state.
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { carState } from '../game/carState.js'
import { getState } from '../game/store.js'
import { NOISE_GLSL } from '../game/glsl.js'
import { THEME } from '../game/themes.js'

// what blows about here, and how bright unlit smoke may look after dark
const DUST_COLOR = THEME.surfaces?.road?.dust || '#b39469'
const SMOKE_COLOR = THEME.city ? '#5d564f' : '#aeb4bd'

const SMOKE = 640
const DUST = 420
const MARKS = 900 // quads of rubber, shared by both rear wheels
const MARK_STEP = 0.4 // metres between joins
const MARK_W = 0.15 // half width
const SLIP_ON = 0.16 // slip above this and the tyres start protesting
const WHEEL_X = 0.94
const WHEEL_Z = -1.38
const CONTACT_Y = -0.4 // car origin sits ~0.4 above the road surface

// Each point is a puff with its own torn edge: a disc eaten away by noise, more so as
// it thins out, lit from above.
const SMOKE_VS = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  varying float vAlpha;
  varying float vSeed;
  uniform float uHeight;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    // a puff filling the screen is a blur, not smoke: clear it before it arrives
    vAlpha = aAlpha * smoothstep(2.5, 8.0, -mv.z);
    vSeed = float(gl_VertexID % 61);
    gl_PointSize = vAlpha > 0.0 ? aSize * uHeight / max(-mv.z, 1.0) : 0.0;
    gl_Position = projectionMatrix * mv;
  }
`

const SMOKE_FS = /* glsl */ `
  uniform vec3 uColor;
  varying float vAlpha;
  varying float vSeed;
  ${NOISE_GLSL}
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float a = vSeed * 1.7;
    vec2 q = mat2(cos(a), sin(a), -sin(a), cos(a)) * p;
    float n = srFbm(q * 1.9 + vSeed * 7.3);
    float body = smoothstep(1.0, 0.1, length(p) + (n - 0.5) * 0.9);
    float k = body * smoothstep(0.25, 0.65, n + body * 0.35) * vAlpha;
    if (k < 0.004) discard;
    gl_FragColor = vec4(uColor * (0.78 + 0.34 * n - 0.2 * p.y), k);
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
    uniforms: { uHeight: { value: 420 }, uColor: { value: new THREE.Color(colour) } },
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

  const smoke = useMemo(() => makePool(SMOKE, SMOKE_COLOR), [])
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

  useFrame((state, delta) => {
    // metres to pixels
    const px = (state.gl.domElement.height / 2) * state.camera.projectionMatrix.elements[5]
    smoke.mat.uniforms.uHeight.value = dust.mat.uniforms.uHeight.value = px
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
      size[i] += 3.4 * dt
      alpha[i] = Math.min(Math.max(life[i] / 1.5, 0), 1) * 0.2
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
        d.alpha[i] = Math.max(d.life[i] / 2.2, 0) * 0.24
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
          const back = WHEEL_Z - Math.random() * s.speed * dt
          d.pos[i3] = s.pos[0] + s.right[0] * side * WHEEL_X + s.fwd[0] * back
          d.pos[i3 + 1] = s.pos[1] + CONTACT_Y + 0.15 + Math.random() * 0.25
          d.pos[i3 + 2] = s.pos[2] + s.right[2] * side * WHEEL_X + s.fwd[2] * back
          d.vel[i3] = -s.fwd[0] * (1.5 + s.speed * 0.16) + (Math.random() - 0.5) * spread
          d.vel[i3 + 1] = up * (0.6 + Math.random())
          d.vel[i3 + 2] = -s.fwd[2] * (1.5 + s.speed * 0.16) + (Math.random() - 0.5) * spread
          d.size[i] = 1.3 + Math.random() * 1.2
          d.life[i] = 1.4 + Math.random() * 1.1
          d.alpha[i] = 0.24
        }
      }

      // There is no off-road: the barriers keep you on tarmac and there's no
      // ground collider past them, so "driving on the dirt" is a state the car
      // can't be in. Dust comes off the two surfaces that do exist.
      //
      // Kerbs — grit and marbles off the rumble strip, scaled by speed.
      if (racing && s.onKerb && s.speed > 8) {
        dustAcc.current += Math.min(s.speed * 1.4, 80) * dt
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
        alpha[i] = 0.2
      }
    }
    wasAir.current = !s.grounded

    // --- emit ---------------------------------------------------------------
    const slipping = racing && s.grounded && s.slip > SLIP_ON
    const spinning = racing && s.grounded && s.throttle > 0.5 && s.speed < 6
    if (slipping || spinning) {
      const strength = Math.min((s.slip - SLIP_ON) * 3 + (spinning ? 0.6 : 0), 1.4)
      emitAcc.current += strength * 260 * dt
      const n = Math.floor(emitAcc.current)
      emitAcc.current -= n
      for (let k = 0; k < n; k++) {
        const i = cursor.current
        cursor.current = (cursor.current + 1) % SMOKE
        const side = k % 2 === 0 ? 1 : -1
        const i3 = i * 3
        const back = WHEEL_Z - Math.random() * s.speed * dt
        pos[i3] =
          s.pos[0] + s.right[0] * side * WHEEL_X + s.fwd[0] * back + (Math.random() - 0.5) * 0.4
        pos[i3 + 1] = s.pos[1] + CONTACT_Y + 0.25 + Math.random() * 0.2
        pos[i3 + 2] =
          s.pos[2] + s.right[2] * side * WHEEL_X + s.fwd[2] * back + (Math.random() - 0.5) * 0.4
        // thrown backwards out of the contact patch, plus a little lift
        vel[i3] = -s.fwd[0] * (2 + s.speed * 0.12) + (Math.random() - 0.5) * 2.2
        vel[i3 + 1] = 1.1 + Math.random() * 1.2
        vel[i3 + 2] = -s.fwd[2] * (2 + s.speed * 0.12) + (Math.random() - 0.5) * 2.2
        size[i] = 0.6 + Math.random() * 0.5
        life[i] = 0.9 + Math.random() * 0.7
        alpha[i] = 0.2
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
