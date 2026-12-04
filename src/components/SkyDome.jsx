// The sky, and the sun you can see in it.
//
// This replaces drei's <Sky>. That one is a physical (Preetham) model whose
// output is HDR and very bright: against our ACES tone mapping at exposure
// ~1.0 it flattened to near-white at every turbidity/rayleigh pairing worth
// having, so the whole picture lost its lid. A hand-rolled gradient is less
// clever and completely predictable — the colours below are the colours you
// get, and they can be matched to the fog exactly.
//
// The dome rides with the camera, so it behaves like sky rather than like a
// very large ball the car can approach. That matters here: Freefall and Stunt
// Park cover 2km, which is most of the radius drei's Sky was using.
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { THEME } from '../game/themes.js'
import { displayColor } from '../game/fxColor.js'
import { UW, CAUSTIC_GLSL, causticMap } from '../game/materials.js'

const VS = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const FS = /* glsl */ `
  ${CAUSTIC_GLSL}
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uSun;
  uniform vec3 uSunDir;
  uniform float uWarm;
  uniform float uGlow;
  uniform float uStars;
  uniform float uSurface;
  uniform float uTime;
  varying vec3 vDir;

  float hash13(vec3 p) {
    return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453);
  }

  void main() {
    vec3 d = normalize(vDir);
    // ease the gradient so the blue holds well down the sky instead of
    // washing out the moment you look below the zenith
    float t = pow(clamp(d.y, 0.0, 1.0), 0.42);
    vec3 col = mix(uHorizon, uZenith, t);
    float s = max(dot(d, normalize(uSunDir)), 0.0);
    col += uSun * pow(s, 200.0) * 0.65 * uGlow;   // tight core
    col += uSun * pow(s, 9.0) * 0.22 * uGlow;     // the glow around it
    col += uSun * pow(s, 2.0) * 0.06 * uGlow;     // broad warmth across that half
    // warm the last few degrees above the horizon, like late afternoon.
    // uWarm is 0 at night so the horizon stays the fog colour.
    col = mix(col, mix(col, uSun, 0.30), pow(1.0 - abs(d.y), 8.0) * uWarm);
    if (uStars > 0.0 && d.y > 0.0) {
      // one star somewhere inside each cell of an octahedral grid: a point, not a
      // square, and never smaller than the pixel that has to show it
      vec2 oc = d.xz / (abs(d.x) + d.y + abs(d.z));
      for (int lay = 0; lay < 2; lay++) {
        float grid = lay == 0 ? 46.0 : 120.0;
        vec2 g = oc * grid + float(lay) * 17.0;
        vec2 id = floor(g);
        float r0 = hash13(vec3(id, 1.0)), r1 = hash13(vec3(id, 2.0)), r2 = hash13(vec3(id, 3.0)), r3 = hash13(vec3(id, 4.0));
        vec2 at = fract(g) - vec2(0.2 + 0.6 * r0, 0.2 + 0.6 * r1);
        // offset in pixels, so a star is round wherever the grid is stretched
        vec2 gx = dFdx(oc) * grid, gy = dFdy(oc) * grid;
        float det = gx.x * gy.y - gx.y * gy.x;
        vec2 off = vec2(at.x * gy.y - at.y * gy.x, at.y * gx.x - at.x * gx.y) / (abs(det) < 1e-9 ? 1e-9 : det);
        float mag = pow(r2, 10.0) * (lay == 0 ? 1.6 : 0.5) + 0.04;
        float star = exp(-dot(off, off) * 1.1) * mag * step(lay == 0 ? 0.55 : 0.7, r3);
        col += mix(vec3(1.0, 0.82, 0.66), vec3(0.74, 0.85, 1.0), r1) * star * smoothstep(0.03, 0.4, d.y);
      }
      vec3 sd = normalize(uSunDir);
      // thin cloud lit from below by the city
      vec2 cp = d.xz / (d.y + 0.12) * 1.3;
      float n1 = 0.0, am = 0.5;
      for (int o = 0; o < 5; o++) {
        vec2 ip = floor(cp), fp = fract(cp);
        fp = fp * fp * (3.0 - 2.0 * fp);
        n1 += am * mix(mix(hash13(vec3(ip, 9.0)), hash13(vec3(ip + vec2(1.0, 0.0), 9.0)), fp.x), mix(hash13(vec3(ip + vec2(0.0, 1.0), 9.0)), hash13(vec3(ip + 1.0, 9.0)), fp.x), fp.y);
        cp = cp * 2.07 + 11.3;
        am *= 0.5;
      }
      float cloud = smoothstep(0.46, 0.8, n1) * smoothstep(0.02, 0.22, d.y);
      col = mix(col, uHorizon * 0.9 + uSun * pow(max(dot(d, sd), 0.0), 12.0) * 0.12, cloud * 0.8);
    }
    // Underwater: the surface seen from below, a lattice of moving light that
    // fades out toward the horizon.
    if (uSurface > 0.0 && d.y > 0.12) {
      float fade = smoothstep(0.12, 0.5, d.y);
      col += uSun * caustic(d.xz / d.y * 0.35, uTime * 0.6) * uSurface * fade;
    }
    gl_FragColor = vec4(col, 1.0);
    // Night: run the dome through the same tone-map + encode as the ground, or
    // the fogged horizon (tone-mapped, so lighter) shows as a slab against it.
    #ifdef SKY_TONED
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    #endif
    // Fog is mixed in after tone mapping, so a dome that has to meet fogged ground
    // exactly is only colour-encoded, never tone mapped.
    #ifdef SKY_ENCODED
      #include <colorspace_fragment>
    #endif
  }
`

// fx: the post-processing composer is running, so the dome is left linear like
// everything else and tone-mapped with it; the encode/tone tricks are for the
// plain renderer path only.
export default function SkyDome({ fx = false }) {
  const group = useRef(null)
  const sky = THEME.sky
  const sunDir = THEME.sun.dir

  const uniforms = useMemo(
    () => ({
      uZenith: { value: displayColor(sky.zenith, THEME, fx) },
      uHorizon: { value: displayColor(sky.horizon, THEME, fx) },
      uSun: { value: new THREE.Color(sky.sun) },
      uSunDir: { value: new THREE.Vector3(...sunDir) },
      uWarm: { value: sky.warm },
      uGlow: { value: sky.glow },
      uStars: { value: sky.stars },
      uSurface: { value: sky.surface || 0 },
      uTime: UW.time,
      uCaustic: { value: sky.surface ? causticMap() : null },
    }),
    [sky, sunDir, fx],
  )

  // sky is at infinity: keep it centred on the camera every frame
  useFrame(({ camera }) => {
    if (group.current) group.current.position.copy(camera.position)
  })

  return (
    <group ref={group}>
      <mesh renderOrder={-10}>
        <sphereGeometry args={[1600, 32, 20]} />
        <shaderMaterial
          vertexShader={VS}
          fragmentShader={FS}
          side={THREE.BackSide}
          depthWrite={false}
          fog={false}
          key={fx ? 'fx' : 'plain'}
          toneMapped={!fx && !!sky.tone}
          defines={fx ? {} : sky.tone ? { SKY_TONED: 1 } : sky.encode ? { SKY_ENCODED: 1 } : {}}
          uniforms={uniforms}
        />
      </mesh>

      {/* the disc itself, sized to read as a sun rather than a dinner plate */}
      <mesh position={sunDir.map((v) => v * 1400)} renderOrder={-9}>
        <sphereGeometry args={[THEME.sun.discSize, 20, 20]} />
        <meshBasicMaterial color={THEME.sun.disc} fog={false} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  )
}
