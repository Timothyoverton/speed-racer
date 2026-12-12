import { Suspense, useEffect, useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { Physics } from '@react-three/rapier'
import { Environment, Lightformer } from '@react-three/drei'
import * as THREE from 'three'
import '../game/haze.js'
import Race from './Race.jsx'
import Scenery from './Scenery.jsx'
import FishSchool from './FishSchool.jsx'
import ClamGates from './ClamGates.jsx'
import SeaLife from './SeaLife.jsx'
import SkyDome from './SkyDome.jsx'
import Underwater from './Underwater.jsx'
import { useRunId } from '../game/store.js'
import { BOUNDS } from '../game/trackVisuals.js'
import { carState } from '../game/carState.js'
import { THEME } from '../game/themes.js'
import PerfProbe from './PerfProbe.jsx'
import PostFx from './PostFx.jsx'
import Governor from './Governor.jsx'
import { getLevel, useQuality } from '../game/quality.js'
import { displayColor } from '../game/fxColor.js'
import PhotoSky, { photoHorizon } from './PhotoSky.jsx'

const PHOTO = THEME.sky.photo
const HAZE = PHOTO ? photoHorizon(PHOTO) : null

const [cx, , cz] = BOUNDS.center

// Direction comes from the track's theme. Test Pad keeps the original
// late-afternoon angle, low enough to throw long shadows down the straights.
const SUN = THEME.sun.dir
const SUN_DIST = 300
const sunPos = [cx + SUN[0] * SUN_DIST, SUN[1] * SUN_DIST, cz + SUN[2] * SUN_DIST]

// The shadow camera follows the car, so it only has to cover what's near it —
// which also makes the shadows much sharper than stretching one box over the
// whole circuit. Long Ribbon is ~1km end to end; a fixed box centred on the
// track would simply run out before the ends.
// Photo-lit themes get a tighter, much denser map: about 4cm a texel near the car.
const shadowSpan = PHOTO ? 85 : 110
const shadowSize = PHOTO ? 4096 : 1024

function SunFollow({ lightRef }) {
  const frame = useRef(0)
  useFrame(({ gl }) => {
    const l = lightRef.current
    if (!l) return
    // On the slower render levels the shadow map is redrawn every other frame:
    // the sun follows the car in 4 m steps anyway, so the edge of a shadow
    // lags by a frame at most, and the shadow pass is a big share of the cost.
    gl.shadowMap.autoUpdate = false
    gl.shadowMap.needsUpdate = getLevel() < 3 || (frame.current++ & 1) === 0
    let [px, py, pz] = carState.pos
    // move in whole steps so shadow edges don't crawl as the car drives
    const q = 4
    px = Math.round(px / q) * q
    py = Math.round(py / q) * q
    pz = Math.round(pz / q) * q
    l.position.set(px + SUN[0] * SUN_DIST, py + SUN[1] * SUN_DIST, pz + SUN[2] * SUN_DIST)
    l.target.position.set(px, py, pz)
    l.target.updateMatrixWorld()
  })
  return null
}

export default function Scene() {
  const runId = useRunId()
  const sun = useRef(null)
  // pixels, samples, occlusion and shadow size follow the frame rate (Governor)
  const quality = useQuality()
  const mapSize = Math.min(shadowSize, quality.shadow)
  // a new size only takes once the old map is thrown away
  useEffect(() => {
    const shadow = sun.current?.shadow
    if (!shadow?.map) return
    shadow.map.dispose()
    shadow.map = null
  }, [mapSize])

  return (
    <Canvas
      shadows
      dpr={Math.min(window.devicePixelRatio || 1, quality.dpr)}
      camera={{ fov: 62, near: 0.3, far: 2600, position: [0, 8, -14] }}
      onCreated={(s) => {
        if (import.meta.env.DEV) window.__three = s
      }}
      gl={{
        antialias: true,
        powerPreference: 'high-performance',
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: THEME.exposure,
      }}
    >
      <Governor />
      <PerfProbe />
      <color attach="background" args={[HAZE || displayColor(THEME.sky.horizon, THEME, true)]} />
      {/* Haze tinted to this track's horizon, so distance reads as depth.
          The colour is the sky horizon (themes.js keeps them as one string):
          a distant hill fades into the sky behind it instead of into a
          slightly different blue. */}
      <fog attach="fog" args={[HAZE || displayColor(THEME.fog.color, THEME, true), THEME.fog.near, THEME.fog.far]} />

      {PHOTO ? (
        <Suspense fallback={null}>
          <PhotoSky />
        </Suspense>
      ) : (
        <>
          <SkyDome fx />
      <Environment resolution={128} frames={1} background={false}>
        <mesh scale={120}>
          <sphereGeometry args={[1, 24, 24]} />
          <meshBasicMaterial color={THEME.env.sky} side={THREE.BackSide} />
        </mesh>
        {/* ground bounce */}
        <Lightformer
          form="rect"
          intensity={THEME.env.groundIntensity}
          color={THEME.env.ground}
          scale={[80, 80, 1]}
          position={[0, -12, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
        />
        {/* the sun */}
        <Lightformer
          form="circle"
          intensity={THEME.env.sunIntensity}
          color={THEME.env.sun}
          scale={[10, 10, 1]}
          position={[SUN[0] * 30, SUN[1] * 30 + 6, SUN[2] * 30]}
          target={[0, 0, 0]}
        />
        {/* long soft strips overhead — these are what the bodywork catches as
            it turns, and what stops metal reading as flat grey */}
        {[-1, 1].map((s) => (
          <Lightformer
            key={s}
            form="rect"
            intensity={THEME.env.stripIntensity}
            color={THEME.env.strip}
            scale={[3, 40, 1]}
            position={[s * 14, 22, 0]}
            rotation={[Math.PI / 2, 0, 0]}
          />
        ))}
        {/* soft sky fill from overhead */}
        <Lightformer
          form="rect"
          intensity={THEME.env.fillIntensity}
          color={THEME.env.fill}
          scale={[60, 60, 1]}
          position={[0, 30, 0]}
          rotation={[Math.PI / 2, 0, 0]}
        />
      </Environment>

      <hemisphereLight args={[THEME.hemi.sky, THEME.hemi.ground, THEME.hemi.intensity]} />
        </>
      )}
      <directionalLight
        ref={sun}
        castShadow
        position={sunPos}
        target-position={[cx, 0, cz]}
        intensity={THEME.sun.intensity}
        color={THEME.sun.color}
        shadow-mapSize={[mapSize, mapSize]}
        shadow-camera-left={-shadowSpan}
        shadow-camera-right={shadowSpan}
        shadow-camera-top={shadowSpan}
        shadow-camera-bottom={-shadowSpan}
        shadow-camera-near={1}
        shadow-camera-far={SUN_DIST * 2}
        shadow-bias={PHOTO ? -0.0002 : -0.0006}
        shadow-normalBias={PHOTO ? 0.06 : 0.03}
      />

      <SunFollow lightRef={sun} />
      <Scenery />
      {THEME.fish && <FishSchool />}
      {THEME.water && <Underwater />}
      {THEME.clams && <ClamGates />}
      {THEME.life && <SeaLife />}

      <Physics timeStep={1 / 60} gravity={[0, -22, 0]} interpolate>
        <Race key={runId} />
      </Physics>

      {/* Bloom on the emissive gate lights, brake lights and sun highlights, then
          a colour grade and a gentle vignette to sit the picture down at the
          edges. */}
      <PostFx />
    </Canvas>
  )
}
