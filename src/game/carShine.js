// What the car's clear coat and glass reflect besides the sky.
//
// The sky panorama alone gives bodywork a soft wash with no edges. Real panels carry
// a hard horizon: dark road below, the barrier, a ragged treeline, then sky. These are
// worked out from the reflected ray in world metres, so they slide over the car as it
// drives. No extra render.
//
// A theme's `shine` is { line, color }: how tall the skyline beside the road is in
// metres, and its linear colour.
import { THEME } from './themes.js'
import { NOISE_GLSL } from './glsl.js'

const S = THEME.shine
const v3 = (a) => `vec3(${a.map((n) => n.toFixed(4)).join(', ')})`

export function carShine(m) {
  if (!S) return m
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vShineP;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvShineP = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vShineP;
        ${NOISE_GLSL}
        vec3 surroundings(vec3 sky, vec3 r, float soft) {
          float f = max(length(r.xz), 0.04);
          vec2 d = r.xz / f;
          float rise = r.y / f;
          // the skyline, some way back from the road
          vec2 q = vShineP.xz + d * 34.0;
          float top = ${S ? S.line.toFixed(2) : '0.0'} * (0.3 + 0.75 * srNoise(q * 0.09) + 0.3 * srNoise(q * 0.4));
          vec3 c = mix(${S ? v3(S.color) : 'vec3(0.0)'} * (0.7 + 0.6 * srNoise(q * 0.7)), sky, smoothstep(-1.0 - soft * 12.0, 1.0 + soft * 12.0, rise * 34.0 - top));
          // the barrier, then the road under it
          float h = 0.65 + rise * 7.5;
          c = mix(vec3(0.3, 0.29, 0.27) * (0.8 + 0.4 * srNoise((vShineP.xz + d * 7.5) * 0.5)), c, smoothstep(0.95 - soft, 1.05 + soft, h));
          return mix(vec3(0.07, 0.07, 0.072), c, smoothstep(-0.05 - soft, 0.05 + soft, h));
        }`,
      )
      .replace(
        '#include <lights_fragment_maps>',
        `#include <lights_fragment_maps>
        {
          vec3 shR = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix);
          radiance = surroundings(radiance, shR, material.roughness * 1.2);
          #ifdef USE_CLEARCOAT
            clearcoatRadiance = surroundings(clearcoatRadiance, shR, 0.03);
          #endif
        }`,
      )
  }
  m.customProgramCacheKey = () => 'car-shine'
  return m
}
