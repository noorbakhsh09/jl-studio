import { useEffect, useState } from 'react'
import { getEngine } from '../audio/bridge'

/** Playhead tick at animation-frame rate (-1 when stopped). Throttled to changes of `quantum` ticks. */
export function usePlayhead(quantum = 6): number {
  const [tick, setTick] = useState(-1)
  useEffect(() => {
    let raf = 0
    let last = -2
    const loop = () => {
      const e = getEngine()
      const t = e.playing ? Math.floor(e.position() / quantum) * quantum : -1
      if (t !== last) { last = t; setTick(t) }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [quantum])
  return tick
}
