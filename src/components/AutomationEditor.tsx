import { useEffect, useRef } from 'react'
import { actions, useStore } from '../store/store'
import { ctx2d, useCanvasSize } from './useCanvas'
import { TICKS_PER_BAR, PPQ } from '../types'
import { automationTargetLabel } from '../audio/engine'

/** Modal editor for an automation clip: click to add points, drag to move, right-click to delete. */
export function AutomationEditor({ id, onClose }: { id: string; onClose: () => void }) {
  const project = useStore(s => s.project)
  const a = project.automations.find(x => x.id === id)
  const { ref, setRef, size } = useCanvasSize()
  const drag = useRef<{ idx: number; key: string } | null>(null)
  const clip = project.clips.find(c => c.refId === id)
  const len = Math.max(TICKS_PER_BAR, clip ? clip.length + clip.offset : TICKS_PER_BAR * 4, ...(a?.points.map(p => p.tick) ?? [0]))
  const sx = (t: number) => 10 + (t / len) * (size.w - 20)
  const sy = (v: number) => 10 + (1 - v) * (size.h - 20)
  const tx = (x: number) => Math.max(0, Math.round(((x - 10) / (size.w - 20)) * len / (PPQ / 4)) * (PPQ / 4))
  const vy = (y: number) => Math.max(0, Math.min(1, 1 - (y - 10) / (size.h - 20)))

  useEffect(() => {
    const c = ref.current
    if (!c || !size.w || !a) return
    const g = ctx2d(c)
    g.fillStyle = '#20272c'; g.fillRect(0, 0, size.w, size.h)
    for (let t = 0; t <= len; t += PPQ) { g.fillStyle = t % TICKS_PER_BAR ? '#2a3237' : '#3a444b'; g.fillRect(sx(t), 0, 1, size.h) }
    g.strokeStyle = '#b6e05a'; g.lineWidth = 2; g.beginPath()
    a.points.forEach((p, i) => (i ? g.lineTo(sx(p.tick), sy(p.value)) : g.moveTo(sx(p.tick), sy(p.value))))
    g.stroke()
    g.fillStyle = '#fff'
    for (const p of a.points) { g.beginPath(); g.arc(sx(p.tick), sy(p.value), 4, 0, Math.PI * 2); g.fill() }
  })

  if (!a) return null
  const local = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
  const near = (x: number, y: number) => a.points.findIndex(p => Math.hypot(sx(p.tick) - x, sy(p.value) - y) < 8)

  return (
    <div className="modal-bg" onPointerDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal auto-ed">
        <header>
          <b>Automation: {a.name}</b><span className="tag">{automationTargetLabel(a, project)}</span>
          <button onClick={onClose}>×</button>
        </header>
        <div className="canvas-host" style={{ height: 260 }} onContextMenu={e => e.preventDefault()}>
          <canvas ref={setRef}
            onPointerDown={e => {
              const { x, y } = local(e)
              ;(e.target as Element).setPointerCapture(e.pointerId)
              const i = near(x, y)
              if (e.button === 2) { if (i >= 0 && a.points.length > 1) actions.updateAutomation(id, au => { au.points.splice(i, 1) }); return }
              const key = 'ap' + performance.now()
              if (i >= 0) { drag.current = { idx: i, key }; return }
              const t = tx(x)
              actions.updateAutomation(id, au => { au.points.push({ tick: t, value: vy(y) }) }, key)
              const idx = useStore.getState().project.automations.find(q => q.id === id)!.points.findIndex(p => p.tick === t)
              drag.current = { idx, key }
            }}
            onPointerMove={e => {
              const d = drag.current
              if (!d) return
              const { x, y } = local(e)
              actions.updateAutomation(id, au => { const p = au.points[d.idx]; if (p) { p.tick = tx(x); p.value = vy(y) } }, d.key)
              const pts = useStore.getState().project.automations.find(q => q.id === id)!.points
              d.idx = pts.findIndex(p => p.tick === tx(x) && Math.abs(p.value - vy(y)) < 1e-9)
            }}
            onPointerUp={() => (drag.current = null)}
          />
        </div>
        <p className="hint">Click to add a point · drag to move · right-click to delete</p>
      </div>
    </div>
  )
}
