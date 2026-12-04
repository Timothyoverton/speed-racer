// What a season of racing does to the road, the kerbs and the barriers.
//
// GLSL run inside the scanned materials (pbr.js `shade`), over the swept meshes
// of ribbon.js, whose uvs are metres: for the road m.x is metres from the centre
// line (positive to the car's left) and m.y is metres along the lap.
import * as THREE from 'three'

const v3 = (hex) => {
  const c = new THREE.Color(hex)
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`
}

// Edge lines and the dashed centre line are painted here rather than modelled, so
// they wear with the surface and stay clean at any distance.
export function roadShade(track, { dust = '#7d7358' } = {}) {
  const half = (track.roadWidth / 2).toFixed(3)
  const line = (track.roadWidth / 2 - 1.5).toFixed(3)
  return /* glsl */ `
    float ax = abs(m.x);
    float aaX = fwidth(m.x) + 0.004;
    float aaY = fwidth(m.y) + 0.004;

    // older and newer tarmac: long soft patches, then the odd square-cut repair
    float age = srFbm(vec2(m.x * 0.09, m.y * 0.022));
    diffuseColor.rgb *= 0.82 + 0.36 * age;
    vec2 cell = vec2(floor((m.x + 40.0) / 3.7), floor(m.y / 23.0));
    float rep = step(0.93, srHash(cell + 3.1));
    vec2 in2 = vec2(fract((m.x + 40.0) / 3.7) * 3.7, fract(m.y / 23.0) * 23.0);
    vec2 e2 = min(in2, vec2(3.7, 23.0) - in2) - vec2(0.25, 3.0 + 5.0 * srHash(cell));
    float inside = smoothstep(0.0, aaY, min(e2.x, e2.y)) * rep;
    float seam = (1.0 - smoothstep(0.03, 0.06 + aaY, abs(min(e2.x, e2.y)))) * rep;
    diffuseColor.rgb *= 1.0 - 0.26 * inside;
    diffuseColor.rgb *= 1.0 - 0.45 * seam;
    srRough *= 1.0 - 0.3 * seam;

    // sealed cracks wandering along and across the lanes
    vec2 jag = m + (vec2(srNoise(m * 2.6), srNoise(m * 2.6 + 31.0)) - 0.5) * 0.35;
    float c1 = abs(srNoise(vec2(jag.x * 0.42, jag.y * 0.07) + 7.0) - 0.5);
    float c2 = abs(srNoise(vec2(jag.x * 0.1, jag.y * 0.23) + 43.0) - 0.5);
    float fine = 1.0 - smoothstep(0.02, 0.1, aaY);
    float some = smoothstep(0.58, 0.7, srNoise(m * vec2(0.11, 0.021) + 5.0));
    float crack = max(1.0 - smoothstep(0.001, 0.0045, c1), 1.0 - smoothstep(0.0008, 0.003, c2));
    diffuseColor.rgb *= 1.0 - 0.45 * crack * fine * some;

    // rubber: two wheel tracks that drift across the road with the racing line,
    // laid down in streaks, smoother and darker than the stone around them
    float lineX = (srNoise(vec2(m.y * 0.009, 2.5)) - 0.5) * (${half} * 1.1);
    float tr = exp(-pow((abs(m.x - lineX) - 0.82) / 0.42, 2.0));
    float wide = exp(-pow((m.x - lineX) / 2.6, 2.0));
    float streak = srNoise(vec2(m.x * 7.0, m.y * 0.07)) * 0.6 + srNoise(vec2(m.x * 19.0, m.y * 0.15)) * 0.4;
    float rubber = clamp(tr * (0.35 + 0.65 * streak) + wide * 0.35 * streak, 0.0, 1.0);
    diffuseColor.rgb *= 1.0 - 0.5 * rubber;
    srRough *= 1.0 - 0.24 * rubber;

    // marbles and dust blown to the sides
    float edge = smoothstep(${half} - 3.4, ${half}, ax + (srFbm(m * vec2(0.8, 0.12)) - 0.5) * 2.2);
    diffuseColor.rgb = mix(diffuseColor.rgb, ${v3(dust)} * 0.75, edge * 0.42);

    // paint, scuffed through where the tyres cross it
    float solid = 1.0 - smoothstep(0.13, 0.13 + aaX, abs(ax - ${line}));
    float dash = (1.0 - smoothstep(0.12, 0.12 + aaX, ax)) * (1.0 - smoothstep(3.3, 3.3 + aaY, abs(fract(m.y / 12.0) - 0.5) * 24.0 - 0.0));
    float wear = smoothstep(0.2, 0.52, srFbm(m * vec2(5.0, 1.6)) + 0.12 - 0.3 * rubber);
    float paint = max(solid, dash) * (0.45 + 0.55 * wear);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.62, 0.59), paint);
    srRough = mix(srRough, 0.72, paint);
  `
}

// m.x runs across the kerb, m.y along the lap.
export function kerbShade({ dust = '#7d7358' } = {}) {
  return /* glsl */ `
    float aaY = fwidth(m.y) + 0.004;
    float band = abs(fract(m.y / 2.4) - 0.5) * 2.4 - 0.6;
    float red = smoothstep(-aaY, aaY, band);
    // far away the bands are thinner than a pixel: settle on their average
    red = mix(red, 0.5, smoothstep(0.5, 1.6, aaY));
    float grain = dot(diffuseColor.rgb, vec3(0.333)) / 0.3;
    float wear = srFbm(m * vec2(2.2, 1.1));
    vec3 paint = mix(vec3(0.66, 0.65, 0.62), vec3(0.5, 0.035, 0.03), red);
    paint *= 0.75 + 0.35 * clamp(grain, 0.5, 1.4);
    paint = mix(paint, vec3(0.2, 0.19, 0.18), smoothstep(0.62, 0.8, wear) * 0.55);
    // tyres leave black along the crown
    float scuff = srNoise(vec2(m.x * 9.0, m.y * 0.11)) * srNoise(vec2(m.x * 2.0, m.y * 0.03) + 9.0);
    paint *= 1.0 - 0.75 * smoothstep(0.3, 0.6, scuff);
    diffuseColor.rgb = mix(paint, ${v3(dust)} * 0.6, 0.12);
    srRough = 0.62;
  `
}

// Barriers: rain streaks, grime at the foot, tyre scrapes, and joints between
// the cast sections. m.x runs around the section from the outside foot.
export function wallShade({ dust = '#7d7358' } = {}) {
  return /* glsl */ `
    float aaY = fwidth(m.y) + 0.003;
    float streak = srNoise(vec2(m.y * 3.1, m.x * 0.35)) * 0.6 + srNoise(vec2(m.y * 9.0, m.x * 0.5)) * 0.4;
    diffuseColor.rgb *= 0.78 + 0.34 * streak;
    float blot = srFbm(m * 0.35 + 11.0);
    diffuseColor.rgb *= 0.82 + 0.36 * blot;
    // the cast sections butt together every four metres
    float j = abs(fract(m.y / 4.0) - 0.5) * 4.0;
    float joint = (1.0 - smoothstep(0.012, 0.03 + aaY, 2.0 - j)) * (1.0 - smoothstep(0.1, 0.5, aaY));
    diffuseColor.rgb *= 1.0 - 0.6 * joint;
    // the painted band carries its colour in the vertices: real paint over the
    // concrete, not a tint of it
    float painted = step(min(vColor.r, min(vColor.g, vColor.b)), 0.97);
    vec3 coat = vColor.rgb * (0.82 + 0.3 * streak) * (0.9 + 0.2 * blot);
    float chipped = smoothstep(0.66, 0.74, srFbm(m * vec2(3.0, 2.2) + 4.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, coat, painted * (1.0 - 0.8 * chipped));
    srRough = mix(srRough, 0.6, painted);
    // long horizontal scrapes
    float scr = srNoise(vec2(m.x * 26.0, m.y * 0.22)) * step(0.62, srNoise(vec2(m.x * 1.2, m.y * 0.05)));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05), smoothstep(0.66, 0.85, scr) * 0.6);
  `
}
