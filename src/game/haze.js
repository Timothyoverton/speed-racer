// Distance haze for every fogged material.
//
// three's linear fog is a flat wall of one colour that starts at `near`. Real air
// thickens gradually, and glows towards the sun. This replaces the two fog shader
// chunks once, before any material compiles, so everything in the scene (and the
// photographed sky, which imports the same colour function) agrees.
//
// Themes opt in with `haze`:
//   density - how quickly distance is lost; 1/density is where ~63% is gone
//   start   - metres of clear air in front of the camera
//   sun     - linear rgb added to the haze when looking straight at the sun
//   max     - haze never hides more than this, so far hills keep a silhouette
import * as THREE from 'three'
import { THEME } from './themes.js'

const H = THEME.haze
const f = (n) => Number(n).toFixed(6)

// `dir` is a normalised world direction away from the camera.
export const HAZE_GLSL = H
  ? /* glsl */ `
  vec3 hazeColor(vec3 base, vec3 dir) {
    float s = max(dot(dir, vec3(${THEME.sun.dir.map(f).join(', ')})), 0.0);
    return base + vec3(${H.sun.map(f).join(', ')}) * (pow(s, 24.0) * 0.6 + pow(s, 5.0) * 0.4);
  }
`
  : 'vec3 hazeColor(vec3 base, vec3 dir) { return base; }\n'

if (H) {
  const C = THREE.ShaderChunk
  C.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogView;\n#endif'
  C.fog_vertex = '#ifdef USE_FOG\n vFogView = mvPosition.xyz;\n#endif'
  C.fog_pars_fragment = `#ifdef USE_FOG
    uniform vec3 fogColor;
    varying vec3 vFogView;
    uniform float fogNear;
    uniform float fogFar;
    ${HAZE_GLSL}
  #endif`
  C.fog_fragment = `#ifdef USE_FOG
    {
      float hzLen = length(vFogView);
      // view space to world: the view matrix is a rotation, so multiply from the left
      vec3 hzDir = normalize((vec4(vFogView, 0.0) * viewMatrix).xyz);
      float hzD = max(hzLen - ${f(H.start)}, 0.0) * ${f(H.density)};
      float hzK = min(1.0 - exp(-hzD), ${f(H.max ?? 0.94)});
      gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor(fogColor, hzDir), hzK);
    }
  #endif`
}
