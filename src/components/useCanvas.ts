import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Resizes a canvas to its container with devicePixelRatio and returns its CSS size.
 * Uses a callback ref so it works for canvases that mount later (closed windows).
 */
export function useCanvasSize() {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const [el, setEl] = useState<HTMLCanvasElement | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const setRef = useCallback((c: HTMLCanvasElement | null) => { ref.current = c; setEl(c) }, [])
  useEffect(() => {
    const host = el?.parentElement
    if (!el || !host) return
    const ro = new ResizeObserver(() => {
      const r = host.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      el.width = Math.max(1, Math.floor(r.width * dpr)); el.height = Math.max(1, Math.floor(r.height * dpr))
      el.style.width = `${r.width}px`; el.style.height = `${r.height}px`
      setSize({ w: r.width, h: r.height })
    })
    ro.observe(host)
    return () => ro.disconnect()
  }, [el])
  return { ref, setRef, size }
}

export function ctx2d(c: HTMLCanvasElement) {
  const g = c.getContext('2d')!
  const dpr = window.devicePixelRatio || 1
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  return g
}
