import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { RigidBody, CuboidCollider } from '@react-three/rapier'
import * as THREE from 'three'
import Boxes, { Shapes } from './Boxes.jsx'
import { truss } from '../game/truss.js'
import { waterTime } from '../game/water.js'
import { crag, rockMaterial } from '../game/rocks.js'
import Bommies from './Bommies.jsx'
import { TRACK } from '../game/track.js'
import { VISUALS, GROUND_Y } from '../game/trackVisuals.js'
import { trackMaterials, gateMaterial, sandRoadMaterial } from '../game/materials.js'
import { THEME } from '../game/themes.js'
import { ribbons } from '../game/ribbon.js'
import { getState } from '../game/store.js'
import { clearCheckpoint, allCheckpointsCleared } from '../game/progress.js'
import { blip } from '../game/audio.js'

// Fish Pond only (themes.js road: 'sand'): sand for the road and ramp decks, reef
// bommies for the wall blocks. Everything else is untouched; colliders are the
// same either way.
const SAND = THEME.road === 'sand'
// Everywhere else the road, kerbs and barriers are swept meshes (ribbon.js).
const SWEPT = !!THEME.surfaces?.road

const RAIL_H = 0.6 // collider half-height; must stay in step with the visuals
// The barrier only needs enough length to overlap its neighbour. It must NOT
// inherit the road's overlap: a rail is straight, so on a corner every extra
// metre past the chord swings its ends inward across the road — that was an
// invisible wall up to 43cm inside the visible barrier on the entry line.
const RAIL_OVERLAP = 0.2

// Sharks. Two fins per pool, circling slowly — the whole point of a pool you
// have to clear is what's in it.
function Sharks({ pools }) {
  const ref = useRef(null)
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const fins = useMemo(() => {
    const out = []
    pools.forEach((pl, i) => {
      const [pw, plen] = pl.size
      const r = Math.min(pw, plen) * 0.28
      for (let k = 0; k < 2; k++) {
        out.push({ cx: pl.pos[0], cz: pl.pos[2], y: pl.pos[1] - 2.1, r, phase: k * Math.PI + i, spin: 0.5 + i * 0.13 })
      }
    })
    return out
  }, [pools])

  useFrame(({ clock }) => {
    const mesh = ref.current
    if (!mesh) return
    const t = clock.getElapsedTime()
    fins.forEach((f, i) => {
      const a = f.phase + t * f.spin
      dummy.position.set(f.cx + Math.cos(a) * f.r, f.y, f.cz + Math.sin(a) * f.r)
      dummy.rotation.set(0, -a, 0)
      dummy.scale.set(0.5, 0.9, 1.5)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
  })

  if (!fins.length) return null
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, fins.length]} frustumCulled={false} castShadow>
      <coneGeometry args={[0.5, 1, 4]} />
      <primitive object={trackMaterials().shark} attach="material" />
    </instancedMesh>
  )
}

// Scrolls the waterfall texture downward. A static curtain reads as tinted
// glass no matter how it's shaded — the motion is what makes it water.
function WaterMotion({ fall, pool }) {
  useFrame((_, delta) => {
    const dt = Math.min(delta, 1 / 20)
    if (fall?.map) {
      fall.map.offset.y -= dt * 1.35
      // a slow sideways drift too, so the streaks don't look like a loop
      fall.map.offset.x += dt * 0.035
    }
    if (pool?.map) pool.map.offset.x += dt * 0.05
    waterTime.value += dt
  })
  return null
}

export default function Track({ onFinish }) {
  const finished = useRef(false)
  const mats = useMemo(() => trackMaterials(), [])
  const roadMat = useMemo(
    () => (SAND ? sandRoadMaterial('road', [TRACK.roadWidth / 2.5, 2.4], THEME.water.caustics, GROUND_Y + 0.9) : mats.asphalt),
    [mats],
  )
  const deckMat = useMemo(
    () => (SAND ? sandRoadMaterial('deck', [3, 6], THEME.water.caustics, GROUND_Y + 0.9) : mats.rampTop),
    [mats],
  )
  const gateMats = useMemo(
    () => ({
      start: gateMaterial('#66ffbd'),
      cp: gateMaterial('#ffc94a'),
      finish: gateMaterial('#ffffff'),
    }),
    [],
  )

  return (
    <group>
      {/* one static body holds every road + barrier collider. Colliders come
          from the merged slabs (long boxes over straight runs) so there are no
          tile seams for the frictionless car to trip on. */}
      <RigidBody type="fixed" colliders={false}>
        {TRACK.slabs.map((slab, i) => {
          const [w, h, l] = slab.size
          // how far this collider may stretch along its length — see padSlabs()
          const pad = slab.pad
          // same reasoning as pad: don't hang a rail stub out over a void
          const railPad = slab.atGap ? 0 : RAIL_OVERLAP
          const rw = TRACK.roadWidth
          return (
            <group key={i} position={slab.pos} rotation={[slab.rot[0], slab.rot[1], slab.rot[2], 'YXZ']}>
              <CuboidCollider args={[w / 2 + pad, h / 2, l / 2 + pad]} friction={0} restitution={0} />
              {/* a fork leaves the rail open on the side facing the other route */}
              {!slab.openPos && (
                <CuboidCollider
                  args={[0.3, RAIL_H, l / 2 + railPad]}
                  position={[rw / 2 + 0.3, h / 2 + RAIL_H, 0]}
                  friction={0}
                  restitution={0.55}
                />
              )}
              {!slab.openNeg && (
                <CuboidCollider
                  args={[0.3, RAIL_H, l / 2 + railPad]}
                  position={[-rw / 2 - 0.3, h / 2 + RAIL_H, 0]}
                  friction={0}
                  restitution={0.55}
                />
              )}
            </group>
          )
        })}

        {/* Stunt ramps — tilted slabs you drive up. */}
        {/* Yaw first, then pitch ('YXZ', like the slabs and the visuals). A bare
            rotation={[-pitch, yaw, 0]} is XYZ order, which pitches about the WORLD
            X axis: on any ramp not facing +z that rolls the slab sideways and
            leaves one half of it blocked by a step. */}
        {TRACK.ramps.map((r, i) => (
          <group key={`ramp${i}`} position={r.pos} rotation={[-r.pitch, r.yaw, 0, 'YXZ']}>
            <CuboidCollider
              args={[r.size[0] / 2, r.size[1] / 2, r.size[2] / 2]}
              friction={0}
              restitution={0}
            />
          </group>
        ))}

        {/* Wall blocks. Solid and barely bouncy: hitting one should end your
            run, not flick you across the track. */}
        {TRACK.walls.map((w, i) => (
          <CuboidCollider
            key={`wall${i}`}
            args={[w.size[0] / 2, w.size[1] / 2, w.size[2] / 2]}
            position={[w.pos[0], w.pos[1] + w.size[1] / 2, w.pos[2]]}
            rotation={[0, w.yaw, 0]}
            friction={0}
            restitution={0.05}
          />
        ))}
      </RigidBody>

      {/* --- visuals: a handful of instanced meshes for the whole circuit --- */}
      {SWEPT ? (
        <Swept mats={mats} />
      ) : (
        <>
          <Boxes items={VISUALS.road} material={roadMat} receiveShadow />
          <Boxes items={VISUALS.line} material={mats.line} />
          <Boxes items={VISUALS.dash} material={mats.line} />
          <Boxes items={VISUALS.kerb} material={mats.kerb} receiveShadow />
          <Boxes items={VISUALS.wall} colors={VISUALS.wallColor} material={mats.concrete} castShadow receiveShadow />
          <Boxes items={VISUALS.stripeR} colors={VISUALS.stripeRColor} material={mats.stripeR} />
          <Boxes items={VISUALS.stripeL} colors={VISUALS.stripeLColor} material={mats.stripeL} />
        </>
      )}
      {!SWEPT && <Boxes items={VISUALS.post} material={mats.post} castShadow />}
      <Boxes items={VISUALS.chevronL} material={mats.chevronL} castShadow />
      <Boxes items={VISUALS.chevronR} material={mats.chevronR} castShadow />
      <WaterMotion fall={mats.fallWater} pool={mats.water} />
      {SWEPT ? (
        <Crags />
      ) : (
        <Boxes items={VISUALS.cliff} colors={VISUALS.cliffColor} material={mats.rock} castShadow receiveShadow />
      )}
      <Boxes items={VISUALS.fallWater} material={mats.fallWater} />
      <Boxes items={VISUALS.fallMist} material={mats.mist} />
      <Boxes items={VISUALS.rampDeck} material={deckMat} castShadow receiveShadow />
      <Boxes items={VISUALS.rampLine} material={mats.line} />
      <Boxes items={VISUALS.rampDash} material={mats.line} />
      <Boxes items={VISUALS.rampStripe} material={mats.hazard} castShadow />
      <Boxes items={VISUALS.poolWall} material={mats.poolTile} receiveShadow />
      <Boxes items={VISUALS.poolWater} material={mats.water} />
      <Sharks pools={TRACK.pools} />
      <Boxes items={VISUALS.boostPad} material={mats.boostPad} />
      <Boxes items={VISUALS.boostArrow} material={mats.boostArrow} />
      {SAND ? (
        <Bommies />
      ) : (
        <>
          <Boxes items={VISUALS.wallBlock} material={mats.brick} castShadow receiveShadow />
          <Boxes items={VISUALS.wallStripe} material={mats.hazard} castShadow />
        </>
      )}
      <Boxes items={VISUALS.pylon} material={mats.concrete} castShadow receiveShadow />
      <Boxes items={VISUALS.pylonCap} material={mats.concrete} castShadow />
      <Boxes items={SWEPT ? VISUALS.hazard.filter((h) => h.s[0] > 1) : VISUALS.hazard} material={mats.hazard} castShadow receiveShadow />
      {SWEPT && <Shapes items={VISUALS.hazard.filter((h) => h.s[0] <= 1)} geometry={drum} material={drumMat} castShadow />}
      {SWEPT ? (
        <>
          <Shapes items={VISUALS.gateLeg} geometry={lipGeo.leg} material={lipMat} castShadow />
          <Shapes items={VISUALS.gateBeam} geometry={lipGeo.beam} material={lipMat} castShadow />
        </>
      ) : (
        <>
          <Boxes items={VISUALS.gateLeg} material={mats.metal} castShadow />
          <Boxes items={VISUALS.gateBeam} material={mats.hazard} castShadow />
        </>
      )}

      {/* start / finish road markings */}
      <RoadDecal
        pos={TRACK.start.pos}
        yaw={TRACK.start.yaw}
        width={TRACK.roadWidth}
        depth={2.4}
        material={mats.checker}
        repeat={[TRACK.roadWidth / 3, 1]}
      />
      <RoadDecal
        pos={TRACK.finish.pos}
        yaw={TRACK.finish.yaw}
        width={TRACK.roadWidth}
        depth={3.2}
        material={mats.checker}
        repeat={[TRACK.roadWidth / 3, 1.4]}
      />

      <Gate
        pos={TRACK.start.pos}
        yaw={TRACK.start.yaw}
        width={TRACK.roadWidth}
        color="#66ffbd"
        curtain={gateMats.start}
        mats={mats}
      />

      {TRACK.checkpoints.map((cp, i) => (
        <group key={i}>
          <Gate
            pos={cp.pos}
            yaw={cp.yaw}
            width={cp.width}
            color="#ffc94a"
            curtain={gateMats.cp}
            mats={mats}
          />
          <CuboidCollider
            sensor
            position={[cp.pos[0], cp.pos[1] + 7, cp.pos[2]]}
            rotation={[0, cp.yaw, 0]}
            // tall enough that a car flying off a kicker still trips it —
            // spans roughly -2m to +16m above the road
            args={[cp.width / 2, 9, 0.6]}
            onIntersectionEnter={() => {
              if (getState().phase !== 'racing') return
              clearCheckpoint(i)
              blip(880, 0.1, 0.12)
            }}
          />
        </group>
      ))}

      <Gate
        pos={TRACK.finish.pos}
        yaw={TRACK.finish.yaw}
        width={TRACK.roadWidth}
        color="#ffffff"
        curtain={gateMats.finish}
        mats={mats}
        finish
      />
      <CuboidCollider
        sensor
        position={[TRACK.finish.pos[0], TRACK.finish.pos[1] + 7, TRACK.finish.pos[2]]}
        rotation={[0, TRACK.finish.yaw, 0]}
        args={[TRACK.roadWidth / 2, 9, 0.7]}
        onIntersectionEnter={() => {
          if (getState().phase !== 'racing') return
          if (finished.current) return
          if (!allCheckpointsCleared()) return
          finished.current = true
          onFinish()
        }}
      />
    </group>
  )
}

// The road markings are painted by the road's own shader (surfaceShades.js).
function Swept({ mats }) {
  const g = useMemo(() => ribbons(), [])
  return (
    <>
      <mesh geometry={g.road} material={mats.asphalt} receiveShadow frustumCulled={false} />
      <mesh geometry={g.deck} material={mats.concrete} castShadow receiveShadow frustumCulled={false} />
      <mesh geometry={g.kerb} material={mats.kerb} receiveShadow frustumCulled={false} />
      <mesh geometry={g.barrier} material={mats.barrier} castShadow receiveShadow frustumCulled={false} />
    </>
  )
}

// A flat strip painted on the road surface.
function RoadDecal({ pos, yaw, width, depth, material, repeat }) {
  const mat = useMemo(() => {
    const m = material.clone()
    if (m.map) {
      m.map = m.map.clone()
      m.map.needsUpdate = true
      m.map.repeat.set(repeat[0], repeat[1])
      m.map.wrapS = m.map.wrapT = THREE.RepeatWrapping
    }
    return m
  }, [material, repeat])

  return (
    <mesh
      position={[pos[0], pos[1] + 0.015, pos[2]]}
      rotation={[-Math.PI / 2, 0, yaw]}
      material={mat}
    >
      <planeGeometry args={[width, depth]} />
    </mesh>
  )
}

// Gantry over the road: two pylons, a banner beam, floodlight pods and a
// translucent curtain so you can see the gate from a long way out.
function Gate(props) {
  return SWEPT ? <Gantry {...props} /> : <BoxGate {...props} />
}

function BoxGate({ pos, yaw, width, color, curtain, mats, finish = false }) {
  const postH = 6.4
  const half = width / 2 + 0.9
  return (
    <group position={[pos[0], pos[1], pos[2]]} rotation={[0, yaw, 0]}>
      {[1, -1].map((s) => (
        <group key={s} position={[s * half, 0, 0]}>
          <mesh position={[0, postH / 2, 0]} castShadow material={mats.metal}>
            <boxGeometry args={[0.5, postH, 0.5]} />
          </mesh>
          <mesh position={[0, 0.35, 0]} castShadow material={mats.concrete}>
            <boxGeometry args={[1.3, 0.7, 1.3]} />
          </mesh>
          {/* diagonal brace */}
          <mesh position={[-s * 1.1, postH - 1.3, 0]} rotation={[0, 0, s * 0.72]} material={mats.metal}>
            <boxGeometry args={[0.22, 3.0, 0.22]} />
          </mesh>
        </group>
      ))}

      {/* banner beam */}
      <mesh position={[0, postH - 0.6, 0]} castShadow material={mats.metal}>
        <boxGeometry args={[half * 2, 1.2, 0.45]} />
      </mesh>
      <mesh position={[0, postH - 0.6, 0.24]}>
        <planeGeometry args={[half * 2 - 0.6, 0.9]} />
        <meshStandardMaterial
          color={finish ? '#101216' : color}
          emissive={color}
          emissiveIntensity={finish ? 0.25 : 1.4}
          roughness={0.4}
        />
      </mesh>

      {/* light pods along the beam */}
      {[-0.62, -0.2, 0.2, 0.62].map((f, i) => (
        <mesh key={i} position={[f * half * 2, postH - 1.35, 0]}>
          <boxGeometry args={[0.7, 0.2, 0.35]} />
          <meshStandardMaterial color="#fff8e0" emissive="#ffeeb8" emissiveIntensity={1.3} />
        </mesh>
      ))}

      {/* the gate itself */}
      <mesh position={[0, 2.6, 0]} material={curtain}>
        <planeGeometry args={[width, 5.2]} />
      </mesh>
    </group>
  )
}

// A lattice gantry with the gate's name on it. `real` tracks only.
const SIGN = { '#66ffbd': ['START', '#0f7a4c'], '#ffc94a': ['CHECKPOINT', '#c88a08'], '#ffffff': ['FINISH', '#15181d'] }
function signTexture(word, bg, check) {
  const c = document.createElement('canvas')
  c.width = 2048
  c.height = 160
  const g = c.getContext('2d')
  g.fillStyle = bg
  g.fillRect(0, 0, 2048, 160)
  if (check) {
    g.fillStyle = '#f2f2f0'
    for (let x = 0; x < 2048; x += 40) for (let y = 0; y < 160; y += 40) if (((x + y) / 40) % 2 === 0 && Math.abs(x + 20 - 1024) > 440) g.fillRect(x, y, 40, 40)
  } else {
    g.fillStyle = 'rgba(255,255,255,0.9)'
    for (const s of [-1, 1]) for (let k = 0; k < 4; k++) {
      const x = 1024 + s * (690 + k * 80) - 33
      g.beginPath()
      g.moveTo(x, 30); g.lineTo(x + 36, 30); g.lineTo(x + 66, 80); g.lineTo(x + 36, 130); g.lineTo(x, 130); g.lineTo(x + 30, 80)
      g.fill()
    }
  }
  g.fillStyle = '#ffffff'
  g.font = 'italic 900 122px "Arial Black", "DejaVu Sans", sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.letterSpacing = '16px'
  g.fillText(word, 1024, 86)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

function Gantry({ pos, yaw, width, color, curtain, mats }) {
  const H = 6.4
  const half = width / 2 + 1.1
  const { leg, beam, sign, lamp } = useMemo(() => {
    const [word, bg] = SIGN[color] || SIGN['#ffc94a']
    const map = signTexture(word, bg, word === 'FINISH')
    return {
      leg: truss(H, 0.55, 0.55, 0.06),
      beam: truss(half * 2 + 0.55, 0.9, 0.7, 0.06).rotateZ(Math.PI / 2).translate(half + 0.275, 0, 0),
      sign: new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: THEME.city ? 0.7 : 0.12, roughness: 0.5 }),
      lamp: new THREE.MeshStandardMaterial({ color: '#fff8e0', emissive: '#ffeeb8', emissiveIntensity: THEME.city ? 4 : 1 }),
    }
  }, [half, color])
  return (
    <group position={pos} rotation={[0, yaw, 0]}>
      {[1, -1].map((s) => (
        <group key={s} position={[s * half, 0, 0]}>
          <mesh geometry={leg} material={mats.post} castShadow />
          <mesh position={[0, 0.3, 0]} castShadow material={mats.concrete}>
            <boxGeometry args={[1.1, 0.7, 1.1]} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, H, 0]} geometry={beam} material={mats.post} castShadow />
      {/* the name, to the traffic coming at it */}
      <mesh position={[0, H, -0.44]} rotation={[0, Math.PI, 0]} material={sign}>
        <planeGeometry args={[width, width * 0.078]} />
      </mesh>
      <mesh position={[0, H, -0.4]} material={mats.post}>
        <boxGeometry args={[width + 0.1, width * 0.078 + 0.1, 0.05]} />
      </mesh>
      {[-0.36, -0.12, 0.12, 0.36].map((f) => (
        <mesh key={f} position={[f * width, H - 0.6, -0.1]} material={lamp}>
          <boxGeometry args={[0.6, 0.1, 0.3]} />
        </mesh>
      ))}
      <mesh position={[0, 2.6, 0]} material={curtain}>
        <planeGeometry args={[width, 5.2]} />
      </mesh>
    </group>
  )
}

// The rock a waterfall comes off: each block of the old mountain as a crag.
function Crags() {
  const sets = useMemo(() => {
    if (!VISUALS.cliff.length) return []
    const material = rockMaterial('rock_face_03', { tile: 18, mean: 0.158, gain: 2.2, grey: 0.5 })
    return [0, 1, 2].map((k) => ({ k, material, geometry: crag(5 + k * 7), items: VISUALS.cliff.filter((_, i) => i % 3 === k) }))
  }, [])
  return sets.map((s) => <Shapes key={s.k} items={s.items} geometry={s.geometry} material={s.material} castShadow receiveShadow />)
}

// Striped marker posts stepping up to a lip.
const drum = SWEPT && new THREE.CylinderGeometry(0.36, 0.5, 1, 18).scale(1, 1, 1)
const drumMat = SWEPT && new THREE.MeshStandardMaterial({ roughness: 0.55 })
if (drumMat) {
  const c = document.createElement('canvas')
  c.width = 4
  c.height = 96
  const g = c.getContext('2d')
  for (let i = 0; i < 6; i++) {
    g.fillStyle = i % 2 ? '#f0efe9' : '#e2560f'
    g.fillRect(0, i * 16, 4, 16)
  }
  drumMat.map = new THREE.CanvasTexture(c)
  drumMat.map.colorSpace = THREE.SRGBColorSpace
  drumMat.emissive.set(THEME.city ? '#ffffff' : '#000000')
  drumMat.emissiveMap = drumMat.map
  drumMat.emissiveIntensity = 0.25
}

// Lattice versions of the boxes over each jump lip, at the same size.
const lipGeo = SWEPT && {
  leg: truss(6.4, 0.5, 0.5, 0.06).translate(0, -3.2, 0).scale(2, 1 / 6.4, 2),
  beam: (() => {
    const w = TRACK.roadWidth + 2
    return truss(w, 1, 0.6, 0.07).rotateZ(Math.PI / 2).translate(w / 2, 0, 0).scale(1 / w, 1, 1 / 0.6)
  })(),
}
const lipMat = SWEPT && new THREE.MeshStandardMaterial({ color: '#e0a912', roughness: 0.5, metalness: 0.1 })
