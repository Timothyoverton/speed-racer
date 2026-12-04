// Moving water for the sea and the shark pools: ripples as a normal worked out in
// world metres, so the sun breaks up on them and a mile of it never tiles.
import { NOISE_GLSL } from './glsl.js'

export const waterTime = { value: 0 }

// shore: { x0, x1, z0, z1, shallow } - the land's rectangle. Water runs from
// `shallow` (linear rgb) to its own colour away from it, with surf at the edge.
export function ripple(m, { amp = 1, size = 1, shore = null } = {}) {
  m.onBeforeCompile = (s) => {
    s.uniforms.uWaterT = waterTime
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWaterP;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        {
          vec4 wq = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wq = instanceMatrix * wq;
          #endif
          vWaterP = (modelMatrix * wq).xyz;
        }`)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWaterP;
        uniform float uWaterT;
        ${NOISE_GLSL}
        float seaH(vec2 p) {
          float t = uWaterT;
          float h = srNoise(p * 0.07 + vec2(t * 0.11, t * 0.06)) * 2.4;
          h += srNoise(p * 0.23 + vec2(-t * 0.22, t * 0.17)) * 0.8;
          h += srNoise(mat2(0.8, 0.6, -0.6, 0.8) * p * 0.71 + vec2(t * 0.5, -t * 0.28)) * 0.26;
          h += srNoise(p * 1.9 + vec2(-t * 0.7, -t * 0.9)) * 0.08;
          return h;
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        ${shore ? `{
          vec2 q = max(vec2(${shore.x0.toFixed(1)}, ${shore.z0.toFixed(1)}) - vWaterP.xz, vWaterP.xz - vec2(${shore.x1.toFixed(1)}, ${shore.z1.toFixed(1)}));
          float off = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
          off += (srFbm(vWaterP.xz * 0.02) - 0.5) * 34.0;
          diffuseColor.rgb = mix(vec3(${shore.shallow.map((v) => v.toFixed(4)).join(', ')}), diffuseColor.rgb, smoothstep(0.0, 110.0, off));
          // patches of reef and weed, and wind lanes further out
          diffuseColor.rgb *= 0.8 + 0.4 * srFbm(vWaterP.xz * vec2(0.006, 0.011) + 9.0);
          // surf: lines running in, broken up, gone beyond the shallows
          float run = off * 0.16 + uWaterT * 0.35 + srFbm(vWaterP.xz * 0.05) * 3.0;
          float surf = smoothstep(0.82, 0.97, fract(run)) * (1.0 - smoothstep(6.0, 46.0, off)) * smoothstep(0.35, 0.6, srNoise(vWaterP.xz * 0.6 + uWaterT * 0.2));
          surf = max(surf, (1.0 - smoothstep(0.0, 3.0, off + sin(uWaterT * 0.6) * 1.5)) * 0.8);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85), surf);
        }` : ''}`)
      .replace('#include <normal_fragment_maps>', `{
          vec2 wp = vWaterP.xz * ${(1 / size).toFixed(3)};
          float far = length(vViewPosition);
          float e = 0.12 + far * 0.002;
          float h0 = seaH(wp);
          vec2 g = vec2(seaH(wp + vec2(e, 0.0)) - h0, seaH(wp + vec2(0.0, e)) - h0) / e;
          g *= ${amp.toFixed(3)} / (1.0 + far * 0.004);
          normal = normalize((viewMatrix * vec4(normalize(vec3(-g.x, 1.0, -g.y)), 0.0)).xyz);
        }`)
  }
  m.customProgramCacheKey = () => `ripple${amp}${size}${shore ? 'shore' : ''}`
  return m
}
