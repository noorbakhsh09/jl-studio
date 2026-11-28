import { useEffect, useRef, useState } from 'react'
import { actions, useStore } from '../store/store'
import { Window } from './Window'
import { ctx2d, useCanvasSize } from './useCanvas'
import { patternLengthTicks, secondsPerTick, snap, snapFloor, automationValueAt } from '../audio/timeline'
import { PPQ, TICKS_PER_BAR, type Clip } from '../types'
import { usePlayhead } from './usePlayhead'
import { getEngine } from '../audio/bridge'
import { peaks } from '../lib/peaks'
import { AutomationEditor } from './AutomationEditor'

const HEAD_W = 120
const RULER_H = 22

type Drag =
  | { kind: 'move'; ids: Set<string>; sx: number; sy: number; orig: Map<string, { start: number; track: number }>; key: string; moved: boolean }
  | { kind: 'resize'; ids: Set<string>; sx: number; orig: Map<string, number>; key: string; left: boolean; origStart: Map<string, { start: number; offset: number }> }
  | { kind: 'select'; x0: number; y0: number; x1: number; y1: number }
  | { kind: 'erase' }
  | { kind: 'paint'; last: number; track: number }
  | null

export function Playlist({ onSeek }: { onSeek: (tick: number) => void }) {
  const project = useStore(s => s.project)
  const ui = useStore(s => s.ui)
  const setUI = useStore(s => s.setUI)
  const [zoom, setZoom] = useState(0.22) // px per tick
  const [trackH, setTrackH] = useState(46)
  const [scroll, setScroll] = useState({ x: 0, y: 0 })
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [editAuto, setEditAuto] = useState<string | null>(null)
  const { ref, setRef, size } = useCanvasSize()
  const drag = useRef<Drag>(null)
  const [, force] = useState(0)
  const tick = usePlayhead(4)
  const startPos = useStore(s => s.ui.playMode) // re-render on mode change
  const grid = ui.snap > 0 ? Math.max(ui.snap, PPQ / 4) : 0

  const x2t = (x: number) => (x - HEAD_W + scroll.x) / zoom
  const t2x = (t: number) => HEAD_W + t * zoom - scroll.x
  const y2tr = (y: number) => Math.floor((y - RULER_H + scroll.y) / trackH)
  const tr2y = (t: number) => RULER_H + t * trackH - scroll.y

  const clipLabel = (c: Clip) => {
    if (c.kind === 'pattern') return project.patterns.find(p => p.id === c.refId)
    if (c.kind === 'audio') return project.channels.find(ch => ch.id === c.refId)
    return project.automations.find(a => a.id === c.refId)
  }

  const hit = (x: number, y: number) => {
    const tr = y2tr(y)
    for (let i = project.clips.length - 1; i >= 0; i--) {
      const c = project.clips[i]
      if (c.track !== tr) continue
      const cx = t2x(c.start), cw = c.length * zoom
      if (x >= cx && x <= cx + cw) return { clip: c, edge: x > cx + cw - Math.min(8, cw / 3), leftEdge: x < cx + Math.min(6, cw / 4) }
    }
    return null
  }

  useEffect(() => {
    const c = ref.current
    if (!c || !size.w) return
    const g = ctx2d(c)
    g.fillStyle = '#2a3238'; g.fillRect(0, 0, size.w, size.h)
    const t0 = Math.max(0, x2t(HEAD_W)), t1 = x2t(size.w)
    // track backgrounds
    g.save(); g.beginPath(); g.rect(HEAD_W, RULER_H, size.w - HEAD_W, size.h - RULER_H); g.clip()
    project.tracks.forEach((t, i) => {
      const y = tr2y(i)
      if (y > size.h || y + trackH < RULER_H) return
      g.fillStyle = i % 2 ? '#2f383e' : '#323b42'
      g.fillRect(HEAD_W, y, size.w, trackH)
      if (t.mute) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(HEAD_W, y, size.w, trackH) }
    })
    const beatPx = PPQ * zoom
    const unit = beatPx < 8 ? TICKS_PER_BAR : PPQ
    for (let t = Math.floor(t0 / unit) * unit; t <= t1; t += unit) {
      const x = Math.round(t2x(t)) + 0.5
      g.strokeStyle = t % TICKS_PER_BAR === 0 ? '#1d2327' : '#2a3237'
      g.beginPath(); g.moveTo(x, RULER_H); g.lineTo(x, size.h); g.stroke()
    }
    // clips
    for (const clip of project.clips) {
      const x = t2x(clip.start), w = clip.length * zoom, y = tr2y(clip.track)
      if (x > size.w || x + w < HEAD_W || y > size.h || y + trackH < RULER_H) continue
      const ref = clipLabel(clip)
      const sel = selected.has(clip.id)
      const color = clip.kind === 'pattern' ? (ref as { color: string })?.color ?? '#888' : clip.kind === 'audio' ? '#3d9bff' : '#b6e05a'
      g.fillStyle = color; g.globalAlpha = 0.28; g.fillRect(x, y + 1, w, trackH - 2); g.globalAlpha = 1
      g.fillStyle = color; g.fillRect(x, y + 1, w, 13)
      g.strokeStyle = sel ? '#fff' : 'rgba(0,0,0,0.6)'; g.lineWidth = sel ? 2 : 1; g.strokeRect(x + 0.5, y + 1.5, w - 1, trackH - 3); g.lineWidth = 1
      g.save(); g.beginPath(); g.rect(x, y, w, trackH); g.clip()
      g.fillStyle = '#121619'; g.font = '10px system-ui'
      g.fillText((ref as { name: string })?.name ?? '(missing)', x + 4, y + 11)
      const bodyY = y + 15, bodyH = trackH - 18
      if (clip.kind === 'pattern') {
        const pat = ref as (typeof project.patterns)[number] | undefined
        if (pat) {
          const len = patternLengthTicks(pat)
          const all = Object.entries(pat.notes).flatMap(([, ns]) => ns)
          const keys = all.map(n => n.key)
          const lo = keys.length ? Math.min(...keys) : 0, hi = keys.length ? Math.max(...keys) : 1
          g.fillStyle = 'rgba(255,255,255,0.75)'
          for (let rep = clip.offset - (clip.offset % len); rep < clip.offset + clip.length; rep += len) {
            for (const n of all) {
              const nx = x + (rep + n.start - clip.offset) * zoom
              if (nx + n.length * zoom < x || nx > x + w) continue
              g.fillRect(nx, bodyY + bodyH - 3 - ((n.key - lo) / Math.max(1, hi - lo)) * (bodyH - 4), Math.max(1, n.length * zoom - 1), 2)
            }
            project.channels.forEach((ch, ci) => {
              const steps = pat.steps[ch.id]
              if (!steps) return
              for (let s = 0; s < pat.lengthSteps; s++) if (steps[s]) {
                const nx = x + (rep + s * PPQ / 4 - clip.offset) * zoom
                if (nx >= x && nx < x + w) g.fillRect(nx, bodyY + (ci / project.channels.length) * bodyH, Math.max(1, PPQ / 4 * zoom - 1), Math.max(1, bodyH / project.channels.length - 1))
              }
            })
          }
        }
      } else if (clip.kind === 'audio') {
        const ch = ref as (typeof project.channels)[number] | undefined
        const buf = ch?.params.sampleId ? getEngine().samples.get(ch.params.sampleId) : undefined
        if (buf) {
          const pk = peaks(buf)
          const spt = secondsPerTick(project.bpm)
          g.fillStyle = 'rgba(230,240,255,0.8)'
          const mid = bodyY + bodyH / 2
          for (let px = 0; px < w; px++) {
            const sec = (clip.offset + px / zoom) * spt
            const idx = Math.floor(sec * 200)
            if (idx >= pk.length) break
            const a = pk[idx] * bodyH / 2
            g.fillRect(x + px, mid - a, 1, a * 2 || 1)
          }
        }
      } else {
        const a = ref as (typeof project.automations)[number] | undefined
        if (a) {
          g.strokeStyle = '#e8ffc0'; g.lineWidth = 1.5; g.beginPath()
          for (let px = 0; px <= w; px += 2) {
            const v = automationValueAt(a, clip.offset + px / zoom) ?? 0
            const py = bodyY + bodyH - v * bodyH
            if (px === 0) g.moveTo(x + px, py); else g.lineTo(x + px, py)
          }
          g.stroke(); g.lineWidth = 1
        }
      }
      g.restore()
    }
    if (drag.current?.kind === 'select') {
      const d = drag.current
      g.fillStyle = 'rgba(255,138,61,0.15)'; g.strokeStyle = '#ff8a3d'
      g.fillRect(Math.min(d.x0, d.x1), Math.min(d.y0, d.y1), Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0))
      g.strokeRect(Math.min(d.x0, d.x1) + 0.5, Math.min(d.y0, d.y1) + 0.5, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0))
    }
    g.restore()
    // headers
    g.save(); g.beginPath(); g.rect(0, RULER_H, HEAD_W, size.h); g.clip()
    project.tracks.forEach((t, i) => {
      const y = tr2y(i)
      if (y > size.h || y + trackH < RULER_H) return
      g.fillStyle = '#262d32'; g.fillRect(0, y, HEAD_W, trackH)
      g.fillStyle = '#1a1f23'; g.fillRect(0, y + trackH - 1, HEAD_W, 1)
      g.fillStyle = t.mute ? '#3a454c' : '#7bd85a'; g.beginPath(); g.arc(HEAD_W - 14, y + trackH / 2, 5, 0, Math.PI * 2); g.fill()
      g.fillStyle = '#c9d2d8'; g.font = '11px system-ui'; g.fillText(t.name, 8, y + trackH / 2 + 4)
    })
    g.restore()
    // ruler
    g.fillStyle = '#20272c'; g.fillRect(0, 0, size.w, RULER_H)
    g.fillStyle = '#9aa7b0'; g.font = '10px system-ui'
    const barStep = TICKS_PER_BAR * zoom < 24 ? 4 : 1
    for (let b = Math.floor(t0 / TICKS_PER_BAR); b * TICKS_PER_BAR <= t1; b++) {
      if (b % barStep) continue
      const x = t2x(b * TICKS_PER_BAR)
      if (x >= HEAD_W) { g.fillText(String(b + 1), x + 3, 14); g.fillRect(x, 12, 1, 10) }
    }
    const lr = getEngine().loopRange
    if (lr) { g.fillStyle = 'rgba(255,138,61,0.35)'; g.fillRect(Math.max(HEAD_W, t2x(lr[0])), 0, (lr[1] - lr[0]) * zoom, 5) }
    // playhead
    if (tick >= 0 && ui.playMode === 'song') {
      const x = t2x(tick)
      if (x >= HEAD_W) { g.fillStyle = '#7bd85a'; g.fillRect(x, 0, 1.5, size.h); g.beginPath(); g.moveTo(x - 5, 0); g.lineTo(x + 6, 0); g.lineTo(x + 0.75, 8); g.fill() }
    }
  })

  const local = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  const placeSelected = (track: number, start: number) => {
    const id = actions.placePattern(track, start)
    return id
  }

  const onDown = (e: React.PointerEvent) => {
    const { x, y } = local(e)
    ;(e.target as Element).setPointerCapture(e.pointerId)
    if (y < RULER_H) {
      if (x < HEAD_W) return
      const t = snapFloor(x2t(x), TICKS_PER_BAR)
      if (e.shiftKey) { drag.current = null; const lr = getEngine().loopRange; getEngine().loopRange = lr ? null : [t, t + TICKS_PER_BAR * 4]; force(v => v + 1); return }
      setUI(u => { u.playMode = 'song' })
      onSeek(t)
      return
    }
    const tr = y2tr(y)
    if (x < HEAD_W) {
      if (tr >= 0 && tr < project.tracks.length) {
        if (x > HEAD_W - 24) actions.updateTrack(tr, t => { t.mute = !t.mute })
        else if (e.detail === 2) { const n = prompt('Track name', project.tracks[tr].name); if (n) actions.updateTrack(tr, t => { t.name = n }) }
      }
      return
    }
    if (tr < 0 || tr >= project.tracks.length) return
    const h = hit(x, y)
    if (e.button === 2 || ui.tool === 'erase') {
      drag.current = { kind: 'erase' }
      if (h) actions.removeClips(new Set([h.clip.id]))
      return
    }
    if (ui.tool === 'select' || e.ctrlKey || e.metaKey) {
      if (h) { beginMove(h.clip, x, y, e.shiftKey); return }
      drag.current = { kind: 'select', x0: x, y0: y, x1: x, y1: y }
      setSelected(new Set())
      return
    }
    if (ui.tool === 'slice' && h) {
      const t = snap(x2t(x), grid || PPQ)
      const c = h.clip
      if (t > c.start && t < c.start + c.length) {
        const left = t - c.start
        actions.updateClips(new Set([c.id]), cl => { cl.length = left })
        actions.addClip({ kind: c.kind, refId: c.refId, track: c.track, start: t, length: c.length - left, offset: c.offset + left })
      }
      return
    }
    if (h) {
      if (e.detail === 2) {
        if (h.clip.kind === 'automation') setEditAuto(h.clip.refId)
        else if (h.clip.kind === 'pattern') { setUI(u => { u.selectedPattern = h.clip.refId }); actions.openWindow('channelRack') }
        return
      }
      if (h.clip.kind === 'pattern') setUI(u => { u.selectedPattern = h.clip.refId })
      if (h.edge || h.leftEdge) {
        const ids = selected.has(h.clip.id) ? selected : new Set([h.clip.id])
        const sel = project.clips.filter(c => ids.has(c.id))
        drag.current = { kind: 'resize', ids, sx: x, left: !h.edge, key: 'rs' + performance.now(), orig: new Map(sel.map(c => [c.id, c.length])), origStart: new Map(sel.map(c => [c.id, { start: c.start, offset: c.offset }])) }
        return
      }
      beginMove(h.clip, x, y, e.shiftKey)
      return
    }
    // place new clip
    const start = snapFloor(x2t(x), grid)
    const id = placeSelected(tr, start)
    setSelected(new Set())
    if (ui.tool === 'paint') { drag.current = { kind: 'paint', last: start, track: tr }; return }
    if (id) {
      const c = useStore.getState().project.clips.find(cl => cl.id === id)!
      drag.current = { kind: 'move', ids: new Set([id]), sx: x, sy: y, orig: new Map([[id, { start: c.start, track: c.track }]]), key: 'mv' + performance.now(), moved: false }
    }
  }

  const beginMove = (clip: Clip, x: number, y: number, shift: boolean) => {
    let ids = selected.has(clip.id) ? selected : new Set([clip.id])
    if (shift) ids = new Set([...selected, clip.id])
    setSelected(ids)
    const sel = project.clips.filter(c => ids.has(c.id))
    drag.current = { kind: 'move', ids, sx: x, sy: y, orig: new Map(sel.map(c => [c.id, { start: c.start, track: c.track }])), key: 'mv' + performance.now(), moved: false }
  }

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current
    const { x, y } = local(e)
    if (!d) {
      const h = x > HEAD_W && y > RULER_H ? hit(x, y) : null
      ref.current!.style.cursor = ui.tool === 'erase' ? 'not-allowed' : h?.edge || h?.leftEdge ? 'ew-resize' : h ? 'move' : y < RULER_H ? 'pointer' : 'crosshair'
      return
    }
    if (d.kind === 'move') {
      if (!d.moved && Math.abs(x - d.sx) < 3 && Math.abs(y - d.sy) < 3) return
      d.moved = true
      const dt = snap((x - d.sx) / zoom, grid || 1)
      const dtr = Math.round((y - d.sy) / trackH)
      actions.updateClips(d.ids, c => { const o = d.orig.get(c.id)!; c.start = Math.max(0, o.start + dt); c.track = Math.max(0, Math.min(project.tracks.length - 1, o.track + dtr)) }, d.key)
    } else if (d.kind === 'resize') {
      const dt = snap((x - d.sx) / zoom, grid || 1)
      actions.updateClips(d.ids, c => {
        const len = d.orig.get(c.id)!, o = d.origStart.get(c.id)!
        if (d.left) {
          const shift = Math.max(-o.offset, Math.min(len - (grid || 6), dt))
          c.start = o.start + shift; c.offset = o.offset + shift; c.length = len - shift
        } else c.length = Math.max(grid || 6, len + dt)
      }, d.key)
    } else if (d.kind === 'select') {
      d.x1 = x; d.y1 = y
      const ta = x2t(Math.min(d.x0, x)), tb = x2t(Math.max(d.x0, x)), ra = y2tr(Math.min(d.y0, y)), rb = y2tr(Math.max(d.y0, y))
      setSelected(new Set(project.clips.filter(c => c.track >= ra && c.track <= rb && c.start + c.length > ta && c.start < tb).map(c => c.id)))
    } else if (d.kind === 'erase') {
      const h = hit(x, y)
      if (h) actions.removeClips(new Set([h.clip.id]))
    } else if (d.kind === 'paint') {
      const pat = project.patterns.find(p => p.id === ui.selectedPattern)
      if (!pat) return
      const len = patternLengthTicks(pat)
      const t = snapFloor(x2t(x), len)
      if (t >= d.last + len) { for (let s = d.last + len; s <= t; s += len) placeSelected(d.track, s); d.last = t }
    }
  }

  const onUp = () => { drag.current = null; force(v => v + 1) }

  const onWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      const { x } = local(e)
      const t = x2t(x)
      const nz = Math.max(0.02, Math.min(3, zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))
      setZoom(nz)
      setScroll(s => ({ ...s, x: Math.max(0, t * nz - (x - HEAD_W)) }))
    } else if (e.altKey) setTrackH(h => Math.max(24, Math.min(120, h + (e.deltaY < 0 ? 4 : -4))))
    else setScroll(s => ({
      x: Math.max(0, s.x + (e.shiftKey ? e.deltaY : e.deltaX)),
      y: Math.max(0, Math.min(project.tracks.length * trackH - (size.h - RULER_H) + 40, s.y + (e.shiftKey ? 0 : e.deltaY)))
    }))
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const st = useStore.getState()
      if (!st.ui.windows.playlist.open || st.ui.windows.playlist.z !== st.ui.zTop) return
      if ((e.target as HTMLElement).closest('input,textarea,select')) return
      const mod = e.ctrlKey || e.metaKey
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected.size) { actions.removeClips(selected); setSelected(new Set()); e.preventDefault() }
      else if (mod && e.key.toLowerCase() === 'a') { setSelected(new Set(st.project.clips.map(c => c.id))); e.preventDefault() }
      else if (mod && e.key.toLowerCase() === 'b' && selected.size) { setSelected(actions.duplicateClips(selected)); e.preventDefault() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected])

  // Drop samples from the browser
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    const sampleChannel = e.dataTransfer.getData('application/x-jl-channel')
    const patternId = e.dataTransfer.getData('application/x-jl-pattern')
    const { x, y } = local(e)
    const tr = y2tr(y)
    if (tr < 0 || tr >= project.tracks.length) return
    const start = snapFloor(x2t(x), grid)
    if (patternId) {
      const pat = project.patterns.find(p => p.id === patternId)
      if (pat) actions.addClip({ kind: 'pattern', refId: pat.id, track: tr, start, length: patternLengthTicks(pat), offset: 0 })
    } else if (sampleChannel) {
      const ch = project.channels.find(c => c.id === sampleChannel)
      const buf = ch?.params.sampleId ? getEngine().samples.get(ch.params.sampleId) : undefined
      const len = buf ? Math.max(PPQ / 4, Math.round(buf.duration / secondsPerTick(project.bpm))) : TICKS_PER_BAR
      actions.addClip({ kind: 'audio', refId: sampleChannel, track: tr, start, length: len, offset: 0 })
    }
  }

  const toolbar = (
    <>
      <select value={ui.selectedPattern} onChange={e => setUI(u => { u.selectedPattern = e.target.value })} title="Pattern to place">
        {project.patterns.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <button onClick={() => actions.addTracks(4)} title="Add 4 tracks">+ Tracks</button>
      <button onClick={() => { getEngine().loopRange = null; force(v => v + 1) }} title="Shift+click ruler to set a loop">Clear loop</button>
    </>
  )
  void startPos

  return (
    <Window id="playlist" title="Playlist — Arrangement" toolbar={toolbar}>
      <div className="playlist-wrap">
        <div className="pl-patterns">
          {project.patterns.map(p => (
            <div key={p.id} draggable className={`pl-pat ${p.id === ui.selectedPattern ? 'sel' : ''}`} style={{ borderLeftColor: p.color }}
              onDragStart={e => e.dataTransfer.setData('application/x-jl-pattern', p.id)}
              onClick={() => setUI(u => { u.selectedPattern = p.id })}>{p.name}</div>
          ))}
        </div>
        <div className="canvas-host" onContextMenu={e => e.preventDefault()} onDragOver={e => e.preventDefault()} onDrop={onDrop}>
          <canvas ref={setRef} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onWheel={onWheel} />
        </div>
      </div>
      {editAuto && <AutomationEditor id={editAuto} onClose={() => setEditAuto(null)} />}
    </Window>
  )
}
