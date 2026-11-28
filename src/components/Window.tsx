import type { ReactNode } from 'react'
import { actions, useStore, type WindowId } from '../store/store'

/** A floating, draggable and resizable panel (FL-style workspace windows). */
export function Window({ id, title, children, toolbar }: { id: WindowId; title: string; children: ReactNode; toolbar?: ReactNode }) {
  const w = useStore(s => s.ui.windows[id])
  const setUI = useStore(s => s.setUI)
  if (!w.open) return null
  const drag = (e: React.PointerEvent, mode: 'move' | 'resize') => {
    if ((e.target as HTMLElement).closest('button,input,select')) return
    e.preventDefault()
    const sx = e.clientX, sy = e.clientY, ox = mode === 'move' ? w.x : w.w, oy = mode === 'move' ? w.y : w.h
    const move = (ev: PointerEvent) => setUI(u => {
      const t = u.windows[id]
      if (mode === 'move') { t.x = Math.max(-t.w + 80, ox + ev.clientX - sx); t.y = Math.max(0, oy + ev.clientY - sy) }
      else { t.w = Math.max(320, ox + ev.clientX - sx); t.h = Math.max(160, oy + ev.clientY - sy) }
    })
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  return (
    <section
      className="win" data-window={id}
      style={{ left: w.x, top: w.y, width: w.w, height: w.h, zIndex: w.z }}
      onPointerDownCapture={() => actions.focusWindow(id)}
    >
      <header className="win-title" onPointerDown={e => drag(e, 'move')} onDoubleClick={() => setUI(u => { const t = u.windows[id]; if (t.w > 1200) { t.w = 900; t.h = 460 } else { t.x = 0; t.y = 0; t.w = 1600; t.h = 900 } })}>
        <span className="win-name">{title}</span>
        <div className="win-tools">{toolbar}</div>
        <button className="win-close" title="Close" onClick={() => setUI(u => { u.windows[id].open = false })}>×</button>
      </header>
      <div className="win-body">{children}</div>
      <div className="win-resize" onPointerDown={e => drag(e, 'resize')} />
    </section>
  )
}
