// One look per circuit. The active track is chosen once at load (see track.js),
// so this is a plain object the scene reads — nothing here changes per frame.
//
// The sky's horizon colour and the fog colour are the same string on purpose:
// a distant hill has to fade into the sky behind it, and two near-matches still
// leave a seam.
import { TRACK } from './track.js'

const LEAF = ['#2c5a33', '#356b3a', '#24512e', '#3d7442', '#2a6340', '#1f4a2b', '#437a46']
const BARK = ['#4a3a2c', '#5c4632', '#3b2e22', '#6a5140', '#2e261c']


export const THEMES = {
  // Proving ground. Same light as before, so the default circuit doesn't shift,
  // with the forest pulled back enough to read as an open pad.
  'test-pad-0': {
    sky: {
      zenith: '#2f6fbe', horizon: '#cddff0', sun: '#ffdca6', warm: 1, glow: 1, stars: 0,
      // A photographed sky (PhotoSky.jsx). sunDir and horizon are measured from
      // the panorama by tools/assets/encode-sky.mjs; yaw turns it so the sun
      // sits where this circuit's light has always come from.
      photo: {
        env: 'sky/kloofendal_1k.hdr',
        map: 'sky/kloofendal_sky_4k.jpg',
        sunDir: [0.554, 0.742, 0.377],
        horizon: [0.442, 0.475, 0.576],
        yaw: -1.594,
        gain: 1,
        envIntensity: 1.1,
        bounce: '#56702f',
      },
    },
    // dir is photo.sunDir turned by photo.yaw, so shadows fall away from the sun you see
    sun: { dir: [-0.39, 0.742, 0.545], color: '#fff4e2', intensity: 3.2, disc: '#fff8e6', discSize: 13 },
    fog: { color: '#cddff0', near: 180, far: 2400 },
    hemi: { sky: '#cfe0ff', ground: '#37402f', intensity: 0.55 },
    env: {
      sky: '#9dbde2',
      ground: '#4d6a45',
      groundIntensity: 0.5,
      sun: '#fff0d0',
      sunIntensity: 9,
      strip: '#ffffff',
      stripIntensity: 2.6,
      fill: '#cfe2ff',
      fillIntensity: 1.4,
    },
    haze: { density: 1 / 1500, start: 40, sun: [0.18, 0.15, 0.1], max: 0.9 },
    exposure: 1.04,
    // contact shading where things meet the ground (PostFx.jsx)
    // skyline the bodywork reflects (carShine.js)
    shine: { line: 15, color: [0.045, 0.065, 0.028] },
    grade: { ao: { radius: 1.6, intensity: 1.1 } },
    ground: { kind: 'grass', color: '#ffffff' },
    // level for `flat` metres past the circuit, then rising (terrain.js)
    terrain: { flat: 75, rise: 320, lift: 5, roll: 34, hills: 120, scale: 210 },
    // scanned surfaces (pbr.js): tile is metres per repeat
    surfaces: {
      road: { set: 'asphalt_track', tile: 4, macro: 0.3, mean: 0.015, gain: 6.5, grey: 0.85, normalScale: 1.2, dust: '#787165' },
      wall: { set: 'concrete_wall_008', tile: 3 },
      ground: { set: 'Grass005', source: 'ambientcg', tile: 4, macro: 0.8, mean: 0.13, tint: '#e9d9c4', envMapIntensity: 0.5 },
    },
    // standing grass round the camera (Grass.jsx)
    tufts: { span: 84, count: 42000, height: 0.42, width: 1, root: '#2c3a14', tip: '#6f8a35', dry: '#a39a55' },
    scenery: {
      forest: {
        woods: { count: 9000, reach: 1150, clear: 45 },
        count: 620, clear: 26, reach: 300, snow: 0, palette: LEAF, bark: BARK,
        // grown by ez-tree and instanced (Trees.jsx). Trees within fullWithin
        // metres of the road get the detailed model.
        model: {
          species: [
            { preset: 'Pine Medium', seed: 4107 },
            { preset: 'Pine Large', seed: 911 },
            { preset: 'Pine Medium', seed: 2718 },
            { preset: 'Oak Medium', seed: 77 },
            { preset: 'Ash Medium', seed: 1203 },
          ],
          height: [11, 24],
          fullWithin: 50,
          tints: ['#ffffff', '#e6f0e0', '#d5e6d0', '#f4f4e4', '#c9dcc4'],
        },
      },
      // no modelled clouds: the photographed sky has its own
      stands: { mode: 'bounds' },
      masts: { count: 8 },
      boards: { every: 24, off: 12 },
      sheds: { count: 5, palette: ['#d5dbe3', '#c3cad4', '#e4e0d4', '#b7c3b8', '#cfd6df'] },
    },
  },

  // Open, fast, coastal. High sun, pale sand, a sea ringing the land, and a few
  // wind-bent palms instead of a forest.
  'long-ribbon-1': {
    sky: { zenith: '#3e8fe2', horizon: '#d4eef8', sun: '#fff6dc', warm: 0.35, glow: 1, stars: 0,
      photo: { env: 'sky/kloofendal_1k.hdr', map: 'sky/kloofendal_sky_4k.jpg', sunDir: [0.554, 0.742, 0.377], horizon: [0.442, 0.475, 0.576], yaw: -1.348, gain: 1, envIntensity: 1.1, bounce: '#c9b891' },
    },
    sun: { dir: [-0.245, 0.742, 0.624], color: '#fff8ec', intensity: 3.2, disc: '#fffdf4', discSize: 12 },
    fog: { color: '#d4eef8', near: 780, far: 2400 },
    hemi: { sky: '#e5f5ff', ground: '#3d6e68', intensity: 0.62 },
    env: {
      sky: '#b7daf2',
      ground: '#3f7a72',
      groundIntensity: 0.45,
      sun: '#fff6e0',
      sunIntensity: 8,
      strip: '#f4fbff',
      stripIntensity: 2.4,
      fill: '#d7eeff',
      fillIntensity: 1.6,
    },
    haze: { density: 1 / 1900, start: 60, sun: [0.2, 0.18, 0.13], max: 0.9 },
    exposure: 1.05,
    // skyline the bodywork reflects (carShine.js)
    shine: { line: 5, color: [0.16, 0.16, 0.09] },
    grade: { ao: { radius: 1.6, intensity: 1.1 } },
    surfaces: {
      road: { set: 'asphalt_track', tile: 4, macro: 0.3, mean: 0.015, gain: 6.5, grey: 0.85, normalScale: 1.2, dust: '#b5a88e' },
      wall: { set: 'concrete_wall_008', tile: 3 },
      ground: { set: 'aerial_beach_01', tile: 6, macro: 0.7, mean: 0.248, tint: '#fff0d4', gain: 1.5, envMapIntensity: 0.5 },
    },
    ground: { kind: 'sand', color: '#d8c690' },
    // marram grass in clumps on the sand
    tufts: { span: 120, count: 26000, height: 0.75, width: 0.75, cover: 0.56, clump: 0.09, root: '#6e6a3a', tip: '#a3a35c', dry: '#c9b878' },
    landforms: ['rock_face_03', { tile: 40, mean: 0.158, gain: 2.2 }],
    scenery: {
      boards: { every: 46, off: 12 },
      // land reaches near..far metres past the barriers, then it's water
      sea: { near: 24, far: 130, color: '#0a4f7e', shallow: '#1fa8a6' },
      forest: {
        count: 340,
        clear: 18,
        band: [16, 120],
        snow: 0,
        palm: true,
        palette: ['#1f8a4a', '#27a05a', '#146b38', '#3cb56a', '#0f6a40', '#54c07a'],
        bark: ['#8a6a42', '#a07c4e', '#6e5434', '#b89060', '#5c482c'],
      },
      scrub: {
        model: { species: [{ preset: 'Bush 1', seed: 31 }, { preset: 'Bush 2', seed: 67 }, { preset: 'Bush 3', seed: 5 }], height: 2.1, keep: 0.6 },
        count: 220,
        clear: 10,
        minOff: 10,
        maxOff: 70,
        palette: ['#c8bb6a', '#a7b45a', '#d8cc80', '#8ea352', '#bfae5c'],
      },
      dunes: {
        count: 90,
        minOff: 16,
        maxOff: 200,
        palette: ['#e6d2a4', '#f0e0b8', '#d4c08a', '#cbb888', '#f4e8c8', '#d8c49a'],
      },
      hills: {
        far: { count: 10, min: 1300, span: 400, sink: 40, h0: 0.12, h1: 0.08, palette: ['#9ebcc8', '#a9c6d0', '#8eb0bc', '#b7d0da'] },
      },
    },
  },

  // Qiddiya: sandstone, a low golden sun, and a dry haze that eats the mesas.
  'qiddiya-rush-2': {
    sky: { zenith: '#3d6fbe', horizon: '#e4c49a', sun: '#ffb15a', warm: 0.7, glow: 1, stars: 0,
      photo: { env: 'sky/qwantani_late_1k.hdr', map: 'sky/qwantani_late_sky_4k.jpg', sunDir: [-0.7633, 0.327, -0.5571], horizon: [0.62, 0.5, 0.385], yaw: 3.272, gain: 1.15, envIntensity: 1.25, blend: 0.16, bounce: '#b08050',
        clouds: { streaks: 0.7, sheet: 0.2, lit: [1.5, 1.14, 0.86], shade: [0.5, 0.42, 0.42] } },
    },
    sun: { dir: [0.829, 0.327, 0.453], color: '#ffc27a', intensity: 3.4, disc: '#ffe0a8', discSize: 15 },
    fog: { color: '#e4c49a', near: 280, far: 1500 },
    hemi: { sky: '#ffd7a8', ground: '#8a5a32', intensity: 0.5 },
    env: {
      sky: '#e7c49a',
      ground: '#a86b3a',
      groundIntensity: 0.55,
      sun: '#ffb060',
      sunIntensity: 10,
      strip: '#ffe6c4',
      stripIntensity: 2.2,
      fill: '#f0d2a4',
      fillIntensity: 1.3,
    },
    haze: { density: 1 / 1100, start: 30, sun: [0.9, 0.55, 0.25], max: 0.9 },
    exposure: 1.06,
    // skyline the bodywork reflects (carShine.js)
    shine: { line: 13, color: [0.42, 0.26, 0.15] },
    grade: { ao: { radius: 1.6, intensity: 1.1 } },
    // half of Test Pad's relief
    terrain: { flat: 75, rise: 320, lift: 2.5, roll: 17, hills: 60, scale: 210 },
    surfaces: {
      rock: { set: 'rock_boulder_cracked', tile: 14, macro: 0.5, mean: 0.343, gain: 2.6 },
      road: { set: 'asphalt_track', tile: 4, macro: 0.3, mean: 0.015, gain: 6.5, grey: 0.85, normalScale: 1.2, dust: '#a58a6c' },
      wall: { set: 'concrete_wall_008', tile: 3 },
      ground: { set: 'aerial_beach_01', tile: 6, macro: 0.7, mean: 0.248, tint: '#ffd9ac', gain: 1.25, envMapIntensity: 0.5 },
    },
    ground: { kind: 'sand', color: '#d2b074' },
    tufts: { span: 120, count: 20000, height: 0.6, width: 0.7, cover: 0.6, clump: 0.11, root: '#6b5530', tip: '#a88d4e', dry: '#c8a768' },
    landforms: ['rock_boulder_cracked', { tile: 13, mean: 0.343, strata: ['#c08254', '#ad6b45', '#d19d6c', '#98583a', '#bd7a50', '#d8b088'] }],
    scenery: {
      boards: { every: 46, off: 12 },
      scrub: {
        model: { species: [{ preset: 'Bush 1', seed: 31 }, { preset: 'Bush 2', seed: 67 }, { preset: 'Bush 3', seed: 5 }], height: 1.8, keep: 0.6 },
        count: 200,
        clear: 9,
        minOff: 9,
        maxOff: 80,
        palette: ['#cfcb93', '#c0bf90', '#b3b67f', '#dccf9b', '#a9b084'],
      },
      cacti: { count: 150, minOff: 8, maxOff: 60 },
      mesas: {
        count: 34,
        minOff: 36,
        maxOff: 260,
        far: { count: 22, min: 320, span: 520 },
        palette: ['#c4885a', '#a86c44', '#d4a06e', '#8d5a38', '#b07848', '#e0b484', '#7a4e34'],
        caps: ['#e4c8a0', '#c9a078', '#f0d8b4', '#b88860', '#d8b890'],
      },
      spires: {
        count: 18,
        minOff: 28,
        maxOff: 180,
        palette: ['#a86848', '#8a5438', '#c48460', '#6e4030', '#b07050'],
      },
      dunes: {
        count: 80,
        minOff: 12,
        maxOff: 140,
        palette: ['#e6c98a', '#f0d7a4', '#d4b56e', '#c9a25c', '#f4e2b8', '#deb86e'],
      },
    },
  },

  // High alpine. Cool, bright, thin haze so the peaks stay readable a long way out.
  'freefall-3': {
    sky: { zenith: '#79b4f0', horizon: '#d7e6f4', sun: '#f7fbff', warm: 0.15, glow: 1, stars: 0,
      photo: { env: 'sky/kloofendal_1k.hdr', map: 'sky/kloofendal_sky_4k.jpg', sunDir: [0.554, 0.742, 0.377], horizon: [0.442, 0.475, 0.576], yaw: -1.508, gain: 1, envIntensity: 1.1, bounce: '#cdd6e0' },
    },
    sun: { dir: [-0.342, 0.742, 0.576], color: '#f4f8ff', intensity: 3.0, disc: '#ffffff', discSize: 12 },
    fog: { color: '#d7e6f4', near: 880, far: 2400 },
    hemi: { sky: '#eaf3ff', ground: '#c5d2e0', intensity: 0.66 },
    env: {
      sky: '#c5dff5',
      ground: '#d5e0ea',
      groundIntensity: 0.4,
      sun: '#ffffff',
      sunIntensity: 7,
      strip: '#f5f9ff',
      stripIntensity: 2.2,
      fill: '#e4f0ff',
      fillIntensity: 1.7,
    },
    haze: { density: 1 / 2100, start: 80, sun: [0.16, 0.15, 0.13], max: 0.88 },
    exposure: 1.05,
    // skyline the bodywork reflects (carShine.js)
    shine: { line: 16, color: [0.3, 0.32, 0.36] },
    grade: { ao: { radius: 1.6, intensity: 1.1 } },
    // half of Test Pad's relief
    terrain: { flat: 75, rise: 320, lift: 2.5, roll: 17, hills: 60, scale: 210 },
    surfaces: {
      rock: { set: 'rock_face_03', tile: 16, macro: 0.5, mean: 0.158, gain: 5.5 },
      road: { set: 'asphalt_track', tile: 4, macro: 0.3, mean: 0.015, gain: 6.5, grey: 0.85, normalScale: 1.2, dust: '#c4cbd4' },
      wall: { set: 'concrete_wall_008', tile: 3 },
      ground: { set: 'snow_02', tile: 9, macro: 0.2, mean: 0.386, normalScale: 0.6, envMapIntensity: 0.6 },
    },
    ground: { kind: 'snow', color: '#e3ebf3' },
    landforms: ['rock_face_03', { tile: 34, mean: 0.158, gain: 1.25, grey: 0.85, snow: { from: 0.57, color: '#e6edf5' } }],
    scenery: {
      forest: {
        woods: { count: 7000, reach: 800, clear: 45 },
        count: 425,
        clear: 18,
        band: [16, 110],
        snow: 1,
        palette: ['#1c3c28', '#244832', '#163224', '#2c5438', '#1a3828'],
        snowPalette: ['#f4f7fb', '#e4eaf2', '#f7f8f6', '#d5dee8', '#eef3ea'],
        bark: ['#4a4038', '#5c5148', '#3a332e', '#6a5c50'],
        model: {
          species: [
            { preset: 'Pine Medium', seed: 4107 },
            { preset: 'Pine Large', seed: 911 },
            { preset: 'Pine Medium', seed: 2718 },
          ],
          height: [10, 22],
          fullWithin: 45,
          tints: ['#ffffff', '#e2ece8', '#cfdcd8', '#eef4f0'],
        },
      },
      scrub: {
        model: { species: [{ preset: 'Bush 1', seed: 31 }, { preset: 'Bush 2', seed: 67 }, { preset: 'Bush 3', seed: 5 }], height: 1.7, keep: 0.5 },
        count: 180,
        clear: 12,
        minOff: 12,
        maxOff: 90,
        palette: ['#d5ddd4', '#c5d0c8', '#e4ebe4', '#b7c4bc', '#9aada4'],
      },
      peaks: {
        count: 28,
        minOff: 70,
        maxOff: 420,
        rock: ['#4e5c6a', '#3d4c5c', '#5c6c7c', '#2f3e4e', '#647484'],
        snow: ['#f7f9fb', '#e8eef4', '#ffffff', '#dfe7f0'],
      },
      massifs: {
        near: {
          count: 14,
          min: 380,
          span: 420,
          size: [260, 220],
          rock: ['#4f6178', '#44566e', '#5a6c82', '#3c4e66'],
          snow: ['#f7f9fc', '#e9eff6', '#ffffff'],
        },
        far: {
          count: 16,
          min: 950,
          span: 600,
          size: [420, 380],
          rock: ['#8499b3', '#7a90ab', '#90a4bb', '#6f86a2'],
          snow: ['#f4f8fc', '#e6eef7', '#ffffff'],
        },
      },
    },
  },

  // Theme park at the end of the afternoon: banners, towers, inflatable arches.
  'stunt-park-4': {
    sky: { zenith: '#3d6ed2', horizon: '#f0c7a4', sun: '#ffb060', warm: 1, glow: 1, stars: 0,
      photo: { env: 'sky/qwantani_late_1k.hdr', map: 'sky/qwantani_late_sky_4k.jpg', sunDir: [-0.7633, 0.327, -0.5571], horizon: [0.6, 0.5, 0.42], yaw: 1.475, gain: 1.15, envIntensity: 1.25, blend: 0.16, bounce: '#5f6a30',
        clouds: { streaks: 0.55, sheet: 0.75, lit: [1.5, 1.12, 0.82], shade: [0.46, 0.41, 0.46] } },
    },
    sun: { dir: [-0.628, 0.327, 0.706], color: '#ffd0a0', intensity: 3.4, disc: '#ffe6c0', discSize: 14 },
    fog: { color: '#f0c7a4', near: 520, far: 2000 },
    hemi: { sky: '#ffe0c2', ground: '#3e4a32', intensity: 0.58 },
    env: {
      sky: '#f0c8a0',
      ground: '#4e6a40',
      groundIntensity: 0.5,
      sun: '#ffb060',
      sunIntensity: 10,
      strip: '#fff2e0',
      stripIntensity: 2.8,
      fill: '#ffd8b0',
      fillIntensity: 1.5,
    },
    haze: { density: 1 / 2600, start: 80, sun: [0.8, 0.46, 0.2], max: 0.88 },
    exposure: 1.2,
    // skyline the bodywork reflects (carShine.js)
    shine: { line: 9, color: [0.05, 0.065, 0.03] },
    grade: { ao: { radius: 1.6, intensity: 1.1 } },
    // half of Test Pad's relief
    terrain: { flat: 75, rise: 320, lift: 2.5, roll: 17, hills: 190, scale: 210 },
    surfaces: {
      road: { set: 'asphalt_track', tile: 4, macro: 0.3, mean: 0.015, gain: 8.5, grey: 0.85, normalScale: 1.2, dust: '#837b6d' },
      wall: { set: 'concrete_wall_008', tile: 3 },
      ground: { set: 'Grass005', source: 'ambientcg', tile: 4, macro: 0.8, mean: 0.13, tint: '#e9d9c4', envMapIntensity: 0.5 },
    },
    ground: { kind: 'grass', color: '#d5eea8' },
    tufts: { span: 84, count: 42000, height: 0.42, width: 1, root: '#303c14', tip: '#7d9238', dry: '#b09c52' },
    scenery: {
      // half Test Pad's forest
      forest: {
        woods: { count: 11000, reach: 1100, clear: 50 },
        count: 310, clear: 30, reach: 300, snow: 0, palette: LEAF, bark: BARK,
        model: {
          species: [
            { preset: 'Oak Medium', seed: 77 },
            { preset: 'Ash Medium', seed: 1203 },
            { preset: 'Oak Large', seed: 19 },
          ],
          height: [10, 20],
          fullWithin: 140,
          tints: ['#ffffff', '#f0ecd0', '#e4e8c8', '#f6f0dc'],
        },
      },
      scrub: {
        model: { species: [{ preset: 'Bush 1', seed: 31 }, { preset: 'Bush 2', seed: 67 }, { preset: 'Bush 3', seed: 5 }], height: 2.2, keep: 0.6 },
        count: 140,
        clear: 10,
        minOff: 10,
        maxOff: 50,
        round: true,
        palette: ['#a9c077', '#c4c882', '#8fb068', '#d8cf8e', '#b4c98a'],
      },
      stands: { mode: 'track', count: 6 },
      flags: {
        every: 4,
        off: 8,
        palette: ['#e23b4a', '#f0c400', '#2f9bff', '#23c07a', '#ff7a1a', '#c86bff', '#ffffff', '#14304a'],
      },
      boards: { every: 22, off: 13 },
      arches: {
        every: 28,
        off: 15,
        palette: ['#ff4d6d', '#ffd23a', '#3ec6ff', '#7dff6b', '#ff8a3d', '#c86bff'],
      },
      balloons: {
        count: 16,
        minOff: 40,
        maxOff: 260,
        palette: ['#ff5a6a', '#ffd23a', '#4ec3ff', '#b388ff', '#7dff6b', '#ff9a3c', '#ffffff'],
      },
    },
  },

  // Night industrial. The moon is bright enough that the asphalt stays readable;
  // the sky itself stays dark, with stars in the dome rather than a second mesh.
  'mission-impossible-5': {
    sky: { zenith: '#070a16', horizon: '#2c2a3c', sun: '#d5def8', warm: 0, glow: 0.3, stars: 1, tone: true },
    sun: { dir: [-0.4, 0.82, 0.42], color: '#b9c9f5', intensity: 0.75, disc: '#eef3ff', discSize: 8 },
    fog: { color: '#2c2a3c', near: 260, far: 1500 },
    haze: { density: 1 / 900, start: 30, sun: [0, 0, 0], max: 0.92 },
    hemi: { sky: '#44527c', ground: '#4a3a30', intensity: 0.9 },
    env: {
      sky: '#12182c',
      ground: '#1a1e28',
      groundIntensity: 0.2,
      sun: '#c9d6ff',
      sunIntensity: 3.2,
      strip: '#ffd2a0',
      stripIntensity: 2.2,
      fill: '#2c3960',
      fillIntensity: 0.8,
    },
    exposure: 1.12,
    grade: { ao: { radius: 1.6, intensity: 1.1 } },
    surfaces: {
      road: { set: 'asphalt_track', tile: 4, macro: 0.3, mean: 0.015, gain: 6.5, grey: 0.85, normalScale: 1.2, dust: '#4a4c52' },
      wall: { set: 'concrete_wall_008', tile: 3 },
    },
    ground: { kind: 'night', color: '#2a3142' },
    // NightCity.jsx and nightLight.js
    city: {
      near: 130,
      far: 190,
      signs: 46,
      walls: ['#5b6270', '#6a6660', '#4b525f', '#77706a', '#535a6b', '#645c58'],
      lamp: '#ffc98a',
      power: 210,
    },
    scenery: {},
  },

  // The bottom of an aquarium. Teal water overhead, pale sand underfoot, and the
  // seabed furniture: coral, kelp, rock stacks, a sunken castle, a chest with a
  // gold lid. Fish and bubbles come from the `fish` spec (FishSchool.jsx).
  'fish-pond-7': {
    // encode: true colour-encodes the dome without tone mapping, the way fog is
    // mixed in, so sand and water meet at one colour instead of a seam. Light comes
    // from above, so the zenith is the bright end and the horizon the murky one.
    // Zenith stays the bright surface; horizon stays locked to the fog colour.
    sky: { zenith: '#3ec6d8', horizon: '#1a7f99', sun: '#f4fffd', warm: 0, glow: 0.58, stars: 0, encode: true, surface: 0.46 },
    sun: { dir: [-0.18, 0.9, 0.32], color: '#e9fff6', intensity: 2.4, disc: '#f7ffff', discSize: 11 },
    fog: { color: '#1a7f99', near: 38, far: 480 },
    hemi: { sky: '#b7f4f2', ground: '#146078', intensity: 0.64 },
    env: {
      sky: '#6ecedc',
      ground: '#1c7890',
      groundIntensity: 0.52,
      sun: '#f0ffe8',
      sunIntensity: 7,
      strip: '#e4feff',
      stripIntensity: 1.9,
      fill: '#b6f0f4',
      fillIntensity: 1.55,
    },
    exposure: 1.05,
    // custom shader materials already carry the final colours: grade only, no tone mapping
    grade: { tone: false, shadow: '#e6f4f4', high: '#fff2de', split: 0.4, contrast: 0.14, vignette: 0.3, bloom: { intensity: 0.5, threshold: 0.8 } },
    ground: { kind: 'sand', color: '#d2c198' },
    // light shafts, marine snow and sand caustics (Underwater.jsx, Scenery.jsx)
    // caustics stay as they were: the sand road reads them too
    water: {
      shafts: { count: 56, minOff: 14, maxOff: 130, height: 158, color: '#8ef4ec', color2: '#e4f6a0', fadeNear: 80, fadeFar: 380 },
      snow: { count: 1240, box: 74, size: 0.052, color: '#e6fffb', color2: '#fff0c0' },
      caustics: { color: '#c8fff0', strength: 1.1, rim: '#6fe3e6' },
    },
    // the road is sand and the wall blocks are reef bommies (Track.jsx, Bommies.jsx)
    road: 'sand',
    bommies: {
      rock: ['#c4a074', '#ae8a62', '#bba384', '#a07f60', '#b09a80', '#c9aa80', '#d4b48c', '#8f7356'],
      algae: ['#7ca85a', '#8fb55e', '#5f9a76', '#a0b95c', '#3f8f68', '#c6d46a', '#4e7a48'],
      coral: ['#ff7f8a', '#ff9a5c', '#e56aa8', '#b98cff', '#ff5f7a', '#ffd15a', '#5fd0c4', '#ff8f6a'],
      kelp: ['#4f7a2e', '#6b8f3a', '#2f6a44', '#8aaa44', '#3d8a62', '#1f5c38'],
    },
    scenery: {
      dunes: {
        count: 70,
        minOff: 14,
        maxOff: 150,
        palette: ['#e6d3a6', '#f0e2bc', '#d9c28e', '#cbb27e', '#f4e8c8', '#efe6c4', '#d7c6a2', '#c9d4c0', '#f7f0dc', '#e0cca0'],
      },
      // low reef shelves, wider than they are tall, with an algae cap
      mesas: {
        count: 16,
        minOff: 32,
        maxOff: 190,
        low: true,
        skirt: true,
        palette: ['#b08968', '#9a7a62', '#7e948c', '#c4a07a', '#6f8a80', '#a89078', '#c9b090'],
        caps: ['#6f9a62', '#8fb56a', '#5f8a78', '#c9d4b0', '#7eae74', '#d5e0c8', '#4e9a6e'],
      },
      spires: {
        count: 24,
        minOff: 26,
        maxOff: 180,
        cluster: true,
        palette: ['#6e7874', '#8a9088', '#5c6a66', '#a89880', '#4e6468', '#9a8468', '#7a6a58', '#3e585c', '#b0a48c'],
      },
      // mid-distance reef: mounds and stone arches between the verge and the haze
      reefs: {
        mounds: 12,
        arches: 8,
        minOff: 30,
        maxOff: 125,
        rock: ['#8d7a64', '#6e8a80', '#a89074', '#5c746e', '#b09a78', '#4e6864', '#c4aa86'],
        caps: ['#6ea85a', '#8fbf68', '#4f9a78', '#c5d6a4', '#7aaf74', '#dfe8c8'],
        arch: ['#9a8468', '#6f8f84', '#b09878', '#5e7872', '#c4a888', '#7aa090', '#d4b898'],
      },
      scrub: {
        count: 56,
        clear: 8,
        minOff: 10,
        maxOff: 64,
        round: true,
        colony: { mates: 2, spread: 9, phase: 0.44 },
        palette: ['#ff6f91', '#ff9a6b', '#c77dff', '#ff7aa2', '#ffb347', '#e05d9a', '#8ee3d4', '#ffd23a', '#5fd6c8', '#ff4d6d', '#b9a0ff'],
      },
      coral: {
        count: 78,
        minOff: 10,
        maxOff: 74,
        colony: { mates: 2, spread: 12, phase: 0.33 },
        palette: ['#ff6f7a', '#ff8c5a', '#e0609c', '#b98cff', '#ff9f6b', '#f7a1c4', '#ffd23a', '#5fd6c8', '#ff4d6d', '#ff7a3c', '#7aa2ff', '#3ecfb0', '#e8ff6a', '#ffb0c8'],
        glow: ['#ffe36b', '#7dfff0', '#ff8ad8', '#9fffa8', '#ffb15a', '#d0b0ff', '#fff4c4', '#5ce1ff'],
      },
      boulders: {
        count: 32,
        minOff: 12,
        maxOff: 100,
        colony: { mates: 1, spread: 14, phase: 0.17 },
        palette: ['#8f8672', '#7c7464', '#a09580', '#6f7a74', '#8a7a64', '#9a9a8e', '#6a6058', '#b0a48e', '#5e6e68'],
      },
      // Three rings, each further out and closer to the fog colour, so the
      // haze reads as layered reef instead of one band of the same teal.
      hills: {
        near: {
          count: 18,
          past: 48,
          span: 70,
          sink: 2,
          h0: 0.55,
          h1: 0.35,
          lift: 36,
          size: [34, 46],
          shoulder: true,
          palette: ['#123f4e', '#184e58', '#0f3a40', '#1a5848', '#0c4654', '#215e68'],
        },
        mid: {
          count: 14,
          past: 145,
          span: 110,
          sink: 10,
          h0: 0.48,
          h1: 0.22,
          lift: 150,
          size: [70, 90],
          shoulder: true,
          palette: ['#165e74', '#1c6e86', '#145868', '#207888', '#186480'],
        },
        far: {
          count: 16,
          past: 280,
          span: 170,
          sink: 28,
          h0: 0.46,
          h1: 0.2,
          lift: 130,
          size: [130, 150],
          palette: ['#146278', '#176c84', '#125c70', '#1a7890', '#155e78'],
        },
      },
      anemones: {
        count: 28,
        minOff: 10,
        maxOff: 62,
        colony: { mates: 2, spread: 7, phase: 0.52 },
        palette: ['#7dfff0', '#ff8ad8', '#ffe36b', '#9fffa8', '#b9a0ff', '#ff9a6a', '#7ec8ff', '#e8ff8a'],
      },
      seagrass: {
        count: 88,
        minOff: 10,
        maxOff: 52,
        colony: { mates: 2, spread: 9, phase: 0.05 },
        palette: ['#5f9a3e', '#78ad46', '#3f8a52', '#8fb84c', '#2f7a44', '#a4c45a', '#4e9a6a', '#6a8f38', '#1f6a48'],
      },
      kelp: {
        count: 36,
        minOff: 14,
        maxOff: 120,
        hMin: 8,
        hMax: 26,
        colony: { mates: 3, spread: 18, phase: 0.71 },
        palette: ['#4f8a2e', '#6aa03a', '#3d7f3c', '#7fb040', '#9ab94a', '#2f7a4a', '#5fa88a', '#8fbf55', '#245c32', '#c2d36a'],
      },
      castles: {
        count: 2,
        minOff: 45,
        maxOff: 150,
        palette: ['#e2c7a8', '#d3b9a0', '#c2b7b0', '#e6d8c0'],
        roofs: ['#2f6f8a', '#8a3d4a', '#3d5a80'],
      },
      chests: { count: 4, minOff: 9, maxOff: 40 },
      wrecks: { count: 2, minOff: 40, maxOff: 160 },
    },
    fish: {
      schools: 16,
      darters: 8,
      big: 3,
      palette: ['#ff8a2a', '#ff6b3d', '#2f7fd8', '#4fc3f7', '#ffd23a', '#ffffff', '#f2f2f2', '#ff4d6d'],
      bigPalette: ['#5b7a8c', '#6d8f7a', '#7f7f8f'],
      bubbles: { columns: 18, perColumn: 6, minOff: 3, maxOff: 21, height: 40 },
      // a bait ball of small fish turning over the pool, outside the road
      bait: { q: 1057, lat: 18, up: 8, count: 24, radius: 4.5 },
    },
    // a giant clam at every boost pad: the car drives under the open shell
    clams: {
      palette: ['#ff8fb8', '#f7c9d9', '#c9a2ff', '#ffb8a0', '#e58ad6'],
      lip: ['#ff3d8b', '#ff6f91', '#ff5fa2'],
      openDist: 110, // metres ahead of a clam at which it starts to open
    },
    // jellyfish, a whale shark, lures, a rib-cage tunnel and boost bubbles
    life: {
      jellies: 8,
      lures: 22,
      shark: { period: 40, swoop: 15, reach: 170, height: 10, lead: 12 },
      ribs: { from: 600, to: 750, every: 10, radius: 13 },
    },
  },
}

for (const id in THEMES) {
  const t = THEMES[id]
  if (t.sky.horizon !== t.fog.color) throw new Error(`${id}: sky horizon must equal fog colour`)
}

export const THEME = THEMES[TRACK.id] || THEMES['test-pad-0']
