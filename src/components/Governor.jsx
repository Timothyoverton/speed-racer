import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { LEVELS, PINNED, getLevel, setLevel } from '../game/quality.js'

// Watches the frame rate and moves the render level (game/quality.js). Down fast,
// up slowly, and never back to a step that already proved too heavy this visit.
const SETTLE = 3 // seconds ignored after load or a change: shaders are compiling
const WINDOW = 2 // seconds averaged
const TOO_SLOW = 45 // fps
const COMFORTABLE = 57
const PATIENCE = 4 // comfortable windows in a row before trying a step up

export default function Governor() {
  const s = useRef({ wait: SETTLE, time: 0, frames: 0, good: 0, floor: 0 })

  useFrame((_, dt) => {
    if (PINNED != null) return
    const g = s.current
    // a hidden or stalled tab says nothing about the graphics chip
    if (document.hidden || dt > 1.5) {
      g.time = g.frames = 0
      return
    }
    if (g.wait > 0) {
      g.wait -= dt
      return
    }
    g.time += dt
    g.frames++
    if (g.time < WINDOW) return
    const fps = g.frames / g.time
    g.time = g.frames = 0

    const level = getLevel()
    let next = level
    if (fps < TOO_SLOW) {
      g.good = 0
      next = Math.min(LEVELS.length - 1, level + (fps < 25 ? 2 : 1))
      g.floor = Math.max(g.floor, level + 1)
    } else if (fps >= COMFORTABLE && level > g.floor) {
      if (++g.good >= PATIENCE) {
        g.good = 0
        next = level - 1
      }
    } else g.good = 0

    if (next !== level) {
      g.wait = SETTLE
      setLevel(next)
    }
  })
  return null
}
