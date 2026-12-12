// How much the picture costs to draw. There is no setting: the game starts where
// the graphics chip suggests and Governor.jsx moves it to hold the frame rate.
// Only pixels, edge smoothing, occlusion and shadow detail change; the landscape,
// the lights and the colour are the same on every step.
//
//   dpr    - most rendered pixels per CSS pixel
//   msaa   - multisamples; 0 means the much cheaper SMAA pass instead
//   ao     - ambient occlusion (only themes that ask for it)
//   shadow - largest shadow map
import { useSyncExternalStore } from 'react'

// coat: clear coat on the car paint (a second reflection lobe on the biggest
// thing on screen). Dropped from level 3, where the picture is already softened.
export const LEVELS = [
  { dpr: 1.5, msaa: 4, ao: true, shadow: 4096, coat: true },
  { dpr: 1.25, msaa: 0, ao: true, shadow: 4096, coat: true },
  { dpr: 1, msaa: 0, ao: true, shadow: 2048, coat: true },
  { dpr: 1, msaa: 0, ao: false, shadow: 2048, coat: false },
  { dpr: 0.8, msaa: 0, ao: false, shadow: 2048, coat: false },
  { dpr: 0.67, msaa: 0, ao: false, shadow: 1024, coat: false },
]

const KEY = 'speed-racer:render-level'
const clamp = (i) => Math.max(0, Math.min(LEVELS.length - 1, i))

// dev only: ?level=3 pins a step, to look at it or measure it
export const PINNED = import.meta.env.DEV ? new URLSearchParams(window.location.search).get('level') : null

function gpuName() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2')
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const name = gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return String(name)
  } catch {
    return ''
  }
}

function initial() {
  if (PINNED != null) return clamp(Number(PINNED) || 0)
  try {
    const saved = localStorage.getItem(KEY)
    if (saved != null) return clamp(Number(saved) || 0)
  } catch {
    /* private mode */
  }
  // graphics built into the processor share its memory and can't fill 4x samples
  return /intel|swiftshader|llvmpipe|basic render/i.test(gpuName()) ? 3 : 0
}

let level = initial()
const listeners = new Set()
const subscribe = (f) => {
  listeners.add(f)
  return () => listeners.delete(f)
}

export const getLevel = () => level

export function setLevel(next) {
  const to = clamp(next)
  if (to === level) return
  level = to
  try {
    localStorage.setItem(KEY, String(to))
  } catch {
    /* private mode */
  }
  for (const f of listeners) f()
}

export const useQuality = () => LEVELS[useSyncExternalStore(subscribe, getLevel)]
