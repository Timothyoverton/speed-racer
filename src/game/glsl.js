// Small noise kit shared by the surface shaders. Sine-free hashes, so the pattern
// is the same on every GPU and does not band a kilometre from the origin.
export const NOISE_GLSL = /* glsl */ `
#ifndef SR_NOISE
#define SR_NOISE
float srHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float srNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(srHash(i), srHash(i + vec2(1.0, 0.0)), f.x),
             mix(srHash(i + vec2(0.0, 1.0)), srHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float srFbm(vec2 p) {
  return srNoise(p) * 0.5 + srNoise(p * 2.03 + 17.1) * 0.27 + srNoise(p * 4.1 + 5.3) * 0.15 + srNoise(p * 8.3 + 31.7) * 0.08;
}
// Metres from p to the line where the noise crosses one half, for p = metres * k.
float srContour(vec2 p, vec2 k) {
  float n = srNoise(p);
  vec2 g = vec2(srNoise(p + vec2(0.02, 0.0)) - n, srNoise(p + vec2(0.0, 0.02)) - n) * 50.0 * k;
  return abs(n - 0.5) / max(length(g), 1e-3);
}
#endif
`
