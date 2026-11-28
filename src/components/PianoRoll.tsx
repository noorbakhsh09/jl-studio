import { useEffect, useMemo, useRef, useState } from 'react'
import { actions, useStore } from '../store/store'
import { Window } from './Window'
import { ctx2d, useCanvasSize } from './useCanvas'
import { isBlackKey, keyName, patternLengthTicks, snap, snapFloor } from '../audio/timeline'
import { PPQ, TICKS_PER_BAR, type Note } from '../types'
import { getEngine } from '../audio/bridge'
import { usePlayhead } from './usePlayhead'

const KEY_W = 56
const RULER_H = 20
const VEL_H = 70
const MIN_KEY = 0, MAX_KEY = 131
const SCALES: Record<string, number[]> = {
  None: [], Major: [0, 2, 4, 5, 7, 9, 11], Minor: [0, 2, 3, 5, 7, 8, 10], Dorian: [0, 2, 3, 5, 7, 9, 10],
  Phrygian: [0, 1, 3, 5, 7, 8, 10], 'Harmonic minor': [0, 2, 3, 5, 7, 8, 11], Pentatonic: [0, 2, 4, 7, 9], Blues: [0, 3, 5, 6, 7, 10]
}
const CHORDS: Record<string, number[]> = { None: [0], Major: [0, 4, 7], Minor: [0, 3, 7], Maj7: [0, 4, 7, 11], Min7: [0, 3, 7, 10], Dom7: [0, 4, 7, 10], Sus4: [0, 5, 7], Power: [0, 7, 12] }

let clipboard: Omit<Note, 'id'>[] = []

type Drag =
  | { kind: 'move'; ids: Set<string>; sx: number; sy: number; orig: Map<string, { start: number; key: number }>; moved: boolean; keyName: string }
  | { kind: 'resize'; ids: Set<string>; sx: number; orig: Map<string, number>; keyName: string }
  | { kind: 'select'; x0: number; y0: number; x1: number; y1: number; add: boolean }
  | { kind: 'erase' }
  | { kind: 'vel'; keyName: string }
  | null

export function PianoRoll() {
  const project = useStore(s => s.project)
  const chId = useStore(s => s.ui.selectedChannel)
  const patId = useStore(s => s.ui.selectedPattern)
  const tool = useStore(s => s.ui.tool)
  const grid = useStore(s => s.ui.snap)
  const setUI = useStore(s => s.setUI)
  const open = useStore(s => s.ui.windows.pianoRoll.open)
  const pat = project.patterns.find(p => p.id === patId) ?? project.patterns[0]
  const ch = project.channels.find(c => c.id === chId) ?? project.channels[0]
  const notes = useMemo(() => (ch ? pat.notes[ch.id] ?? [] : []), [pat, ch])
  const [zoomX, setZoomX] = useState(0.9) // px per tick
  const [rowH, setRowH] = useState(14)
  const [scroll, setScroll] = useState({ x: 0, y: (MAX_KEY - 84) * 14 })
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [lastLen, setLastLen] = useState(PPQ / 2)
  const [scale, setScale] = useState('None')
  const [root, setRoot] = useState(0)
  const [chord, setChord] = useState('None')
  const { ref, setRef, size } = useCanvasSize()
  const drag = useRef<Drag>(null)
  const [, force] = useState(0)
  const tick = usePlayhead(2)
  const preview = useRef<number | null>(null)

  const gridW = size.w - KEY_W
  const gridH = size.h - RULER_H - VEL_H
  const totalTicks = Math.max(patternLengthTicks(pat), TICKS_PER_BAR * 8)
  const x2t = (x: number) => (x - KEY_W + scroll.x) / zoomX
  const t2x = (t: number) => KEY_W + t * zoomX - scroll.x
  const y2k = (y: number) => MAX_KEY - Math.floor((y - RULER_H + scroll.y) / rowH)
  const k2y = (k: number) => RULER_H + (MAX_KEY - k) * rowH - scroll.y
  const inScale = (k: number) => scale === 'None' || SCALES[scale].includes((((k - root) % 12) + 12) % 12)

  const hit = (x: number, y: number): { note: Note; edge: boolean } | null => {
    for (let i = notes.length - 1; i >= 0; i--) {
      const n = notes[i]
      const nx = t2x(n.start), nw = n.length * zoomX, ny = k2y(n.key)
      if (x >= nx && x <= nx + nw && y >= ny && y < ny + rowH) return { note: n, edge: x > nx + nw - Math.min(8, nw / 3) }
    }
    return null
  }

  // ---- drawing ----
  useEffect(() => {
    const c = ref.current
    if (!c || !size.w || !ch) return
    const g = ctx2d(c)
    g.clearRect(0, 0, size.w, size.h)
    g.fillStyle = '#2a3238'; g.fillRect(0, 0, size.w, size.h)
    const k0 = Math.min(MAX_KEY, y2k(RULER_H)), k1 = Math.max(MIN_KEY, y2k(RULER_H + gridH))
    g.save(); g.beginPath(); g.rect(0, RULER_H, size.w, gridH); g.clip()
    for (let k = k0; k >= k1; k--) {
      const y = k2y(k)
      const black = isBlackKey(k)
      g.fillStyle = !inScale(k) ? '#262d32' : black ? '#2e373d' : '#343e45'
      g.fillRect(KEY_W, y, gridW, rowH)
      g.fillStyle = '#262d32'; g.fillRect(KEY_W, y + rowH - 1, gridW, 1)
    }
    // vertical grid
    const t0 = Math.max(0, x2t(KEY_W)), t1 = x2t(size.w)
    const step = grid > 0 ? grid : PPQ / 4
    const sub = step * zoomX < 6 ? PPQ : step
    for (let t = Math.floor(t0 / sub) * sub; t <= t1; t += sub) {
      const x = Math.round(t2x(t)) + 0.5
      g.strokeStyle = t % TICKS_PER_BAR === 0 ? '#1a1f23' : t % PPQ === 0 ? '#262d32' : '#2d353b'
      g.beginPath(); g.moveTo(x, RULER_H); g.lineTo(x, RULER_H + gridH); g.stroke()
    }
    // pattern end shade
    const endX = t2x(patternLengthTicks(pat))
    if (endX < size.w) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(Math.max(KEY_W, endX), RULER_H, size.w, gridH) }
    // ghost notes of other channels
    for (const other of project.channels) {
      if (other.id === ch.id) continue
      for (const n of pat.notes[other.id] ?? []) {
        g.fillStyle = 'rgba(255,255,255,0.06)'
        g.fillRect(t2x(n.start), k2y(n.key) + 1, n.length * zoomX, rowH - 2)
      }
    }
    // notes
    for (const n of notes) {
      const x = t2x(n.start), y = k2y(n.key), w = Math.max(3, n.length * zoomX)
      if (x > size.w || x + w < KEY_W) continue
      const sel = selected.has(n.id)
      g.fillStyle = sel ? '#ffd2a8' : ch.color
      g.globalAlpha = 0.55 + (n.velocity / 127) * 0.45
      g.fillRect(x, y + 1, w, rowH - 2)
      g.globalAlpha = 1
      g.strokeStyle = sel ? '#fff' : 'rgba(0,0,0,0.5)'; g.strokeRect(x + 0.5, y + 1.5, w - 1, rowH - 3)
      if (rowH >= 12 && w > 26) { g.fillStyle = '#1a1f23'; g.font = '9px system-ui'; g.fillText(keyName(n.key), x + 3, y + rowH - 4) }
    }
    if (drag.current?.kind === 'select') {
      const d = drag.current
      g.fillStyle = 'rgba(255,138,61,0.15)'; g.strokeStyle = '#ff8a3d'
      const rx = Math.min(d.x0, d.x1), ry = Math.min(d.y0, d.y1)
      g.fillRect(rx, ry, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0)); g.strokeRect(rx + 0.5, ry + 0.5, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0))
    }
    g.restore()
    // keyboard
    g.save(); g.beginPath(); g.rect(0, RULER_H, KEY_W, gridH); g.clip()
    for (let k = k0; k >= k1; k--) {
      const y = k2y(k)
      const black = isBlackKey(k)
      g.fillStyle = black ? '#1a1f23' : '#d9dde0'
      g.fillRect(0, y, black ? KEY_W * 0.62 : KEY_W, rowH - 0.5)
      if (k % 12 === 0) { g.fillStyle = '#333'; g.font = '9px system-ui'; g.fillText(keyName(k), KEY_W - 24, y + rowH - 3) }
    }
    g.restore()
    // ruler
    g.fillStyle = '#20272c'; g.fillRect(0, 0, size.w, RULER_H)
    g.fillStyle = '#9aa7b0'; g.font = '10px system-ui'
    for (let b = Math.floor(t0 / TICKS_PER_BAR); b * TICKS_PER_BAR <= t1; b++) {
      const x = t2x(b * TICKS_PER_BAR)
      if (x >= KEY_W) { g.fillText(String(b + 1), x + 3, 14); g.fillRect(x, 10, 1, 10) }
    }
    // velocity lane
    const vy = RULER_H + gridH
    g.fillStyle = '#1f252a'; g.fillRect(0, vy, size.w, VEL_H)
    g.fillStyle = '#6b7880'; g.fillText('Velocity', 6, vy + 14)
    for (const n of notes) {
      const x = t2x(n.start)
      if (x < KEY_W || x > size.w) continue
      const h = (n.velocity / 127) * (VEL_H - 10)
      g.fillStyle = selected.has(n.id) ? '#ffd2a8' : ch.color
      g.fillRect(x, vy + VEL_H - h, 2, h)
      g.beginPath(); g.arc(x + 1, vy + VEL_H - h, 3, 0, Math.PI * 2); g.fill()
    }
    // playhead
    if (tick >= 0 && useStore.getState().ui.playMode === 'pattern') {
      const x = t2x(tick % patternLengthTicks(pat))
      if (x >= KEY_W) { g.fillStyle = '#7bd85a'; g.fillRect(x, 0, 1.5, size.h) }
    }
  })

  // ---- interaction ----
  const local = (e: React.PointerEvent | PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const playPreview = (k: number) => {
    if (!ch) return
    if (preview.current != null) getEngine().noteOff(ch.id, preview.current)
    preview.current = k
    getEngine().noteOn(ch.id, k, 0.8)
  }
  const stopPreview = () => { if (ch && preview.current != null) getEngine().noteOff(ch.id, preview.current); preview.current = null }

  const onDown = (e: React.PointerEvent) => {
    if (!ch) return
    const { x, y } = local(e)
    ;(e.target as Element).setPointerCapture(e.pointerId)
    if (y < RULER_H) return
    if (x < KEY_W) { playPreview(y2k(y)); return }
    if (y > RULER_H + gridH) { drag.current = { kind: 'vel', keyName: 'vel' + performance.now() }; setVel(x, y); return }
    const h = hit(x, y)
    const erase = e.button === 2 || tool === 'erase'
    if (erase) {
      drag.current = { kind: 'erase' }
      if (h) actions.removeNotes(pat.id, ch.id, new Set([h.note.id]))
      return
    }
    if (tool === 'select' || e.ctrlKey || e.metaKey) {
      if (h) { startMove(h.note, x, y, e.shiftKey); return }
      drag.current = { kind: 'select', x0: x, y0: y, x1: x, y1: y, add: e.shiftKey }
      if (!e.shiftKey) setSelected(new Set())
      return
    }
    if (tool === 'slice' && h) {
      const t = snap(x2t(x), grid || 1)
      if (t > h.note.start && t < h.note.start + h.note.length) {
        const first = t - h.note.start
        actions.updateNotes(pat.id, ch.id, new Set([h.note.id]), n => { n.length = first })
        actions.addNote(pat.id, ch.id, { key: h.note.key, start: t, length: h.note.length - first, velocity: h.note.velocity })
      }
      return
    }
    if (h) {
      if (h.edge) {
        const ids = selected.has(h.note.id) ? selected : new Set([h.note.id])
        drag.current = { kind: 'resize', ids, sx: x, orig: new Map(notes.filter(n => ids.has(n.id)).map(n => [n.id, n.length])), keyName: 'rs' + performance.now() }
        return
      }
      startMove(h.note, x, y, e.shiftKey)
      playPreview(h.note.key)
      return
    }
    // draw new note(s) (chord stamp)
    const k = y2k(y)
    const start = snapFloor(x2t(x), grid)
    const ids = new Set<string>()
    for (const off of CHORDS[chord]) ids.add(actions.addNote(pat.id, ch.id, { key: Math.min(MAX_KEY, k + off), start, length: lastLen, velocity: 100 }))
    playPreview(k)
    setSelected(new Set())
    const s = useStore.getState().project.patterns.find(p => p.id === pat.id)!.notes[ch.id]
    drag.current = { kind: 'move', ids, sx: x, sy: y, orig: new Map(s.filter(n => ids.has(n.id)).map(n => [n.id, { start: n.start, key: n.key }])), moved: false, keyName: 'mv' + performance.now() }
  }

  const startMove = (note: Note, x: number, y: number, shift: boolean) => {
    let ids = selected.has(note.id) ? selected : new Set([note.id])
    if (shift) { ids = new Set([...selected, note.id]) }
    if (!selected.has(note.id) || shift) setSelected(ids)
    setLastLen(note.length)
    drag.current = { kind: 'move', ids, sx: x, sy: y, orig: new Map(notes.filter(n => ids.has(n.id)).map(n => [n.id, { start: n.start, key: n.key }])), moved: false, keyName: 'mv' + performance.now() }
  }

  const setVel = (x: number, y: number) => {
    if (!ch) return
    const v = Math.round(Math.max(1, Math.min(127, ((RULER_H + gridH + VEL_H - y) / (VEL_H - 10)) * 127)))
    const near = notes.filter(n => Math.abs(t2x(n.start) - x) < 5 && (selected.size === 0 || selected.has(n.id)))
    if (near.length) actions.updateNotes(pat.id, ch.id, new Set(near.map(n => n.id)), n => { n.velocity = v }, (drag.current as { keyName: string }).keyName)
  }

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current
    const { x, y } = local(e)
    const c = ref.current!
    if (!d) {
      const h = x > KEY_W && y > RULER_H && y < RULER_H + gridH ? hit(x, y) : null
      c.style.cursor = tool === 'erase' ? 'not-allowed' : h?.edge ? 'ew-resize' : h ? 'move' : 'crosshair'
      return
    }
    if (!ch) return
    if (d.kind === 'move') {
      const dt = snap((x - d.sx) / zoomX, grid || 1)
      const dk = Math.round((d.sy - y) / rowH)
      if (!d.moved && Math.abs(x - d.sx) < 3 && Math.abs(y - d.sy) < 3) return
      d.moved = true
      actions.updateNotes(pat.id, ch.id, d.ids, n => { const o = d.orig.get(n.id)!; n.start = Math.max(0, o.start + dt); n.key = Math.max(MIN_KEY, Math.min(MAX_KEY, o.key + dk)) }, d.keyName)
      const first = d.orig.values().next().value
      if (first && dk !== 0 && preview.current !== first.key + dk) playPreview(first.key + dk)
    } else if (d.kind === 'resize') {
      const dt = snap((x - d.sx) / zoomX, grid || 1)
      actions.updateNotes(pat.id, ch.id, d.ids, n => { n.length = Math.max(grid || 6, d.orig.get(n.id)! + dt) }, d.keyName)
      const l = d.orig.values().next().value
      if (l) setLastLen(Math.max(grid || 6, l + dt))
    } else if (d.kind === 'select') {
      d.x1 = x; d.y1 = y
      const ta = x2t(Math.min(d.x0, x)), tb = x2t(Math.max(d.x0, x)), ka = y2k(Math.max(d.y0, y)), kb = y2k(Math.min(d.y0, y))
      const ids = new Set(d.add ? selected : [])
      for (const n of notes) if (n.start + n.length > ta && n.start < tb && n.key >= ka && n.key <= kb) ids.add(n.id)
      setSelected(ids)
      force(v => v + 1)
    } else if (d.kind === 'erase') {
      const h = hit(x, y)
      if (h) actions.removeNotes(pat.id, ch.id, new Set([h.note.id]))
    } else if (d.kind === 'vel') setVel(x, y)
  }

  const onUp = () => { drag.current = null; stopPreview(); force(v => v + 1) }

  const onWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      const { x } = local(e as unknown as PointerEvent)
      const t = x2t(x)
      const nz = Math.max(0.08, Math.min(8, zoomX * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))
      setZoomX(nz)
      setScroll(s => ({ ...s, x: Math.max(0, t * nz - (x - KEY_W)) }))
    } else if (e.altKey) setRowH(h => Math.max(6, Math.min(30, h + (e.deltaY < 0 ? 1 : -1))))
    else {
      const dx = e.shiftKey ? e.deltaY : e.deltaX
      const dy = e.shiftKey ? 0 : e.deltaY
      setScroll(s => ({
        x: Math.max(0, Math.min(totalTicks * zoomX - gridW / 2, s.x + dx)),
        y: Math.max(0, Math.min((MAX_KEY + 1) * rowH - gridH, s.y + dy))
      }))
    }
  }

  // keyboard shortcuts while the piano roll is focused (topmost)
  useEffect(() => {
    if (!open || !ch) return
    const onKey = (e: KeyboardEvent) => {
      const st = useStore.getState()
      if (st.ui.windows.pianoRoll.z !== st.ui.zTop) return
      if ((e.target as HTMLElement).closest('input,textarea,select')) return
      const mod = e.ctrlKey || e.metaKey
      const sel = notes.filter(n => selected.has(n.id))
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected.size) { actions.removeNotes(pat.id, ch.id, selected); setSelected(new Set()); e.preventDefault() }
      else if (mod && e.key.toLowerCase() === 'a') { setSelected(new Set(notes.map(n => n.id))); e.preventDefault() }
      else if (mod && e.key.toLowerCase() === 'c' && sel.length) { clipboard = sel.map(({ id: _id, ...n }) => n); e.preventDefault() }
      else if (mod && e.key.toLowerCase() === 'x' && sel.length) { clipboard = sel.map(({ id: _id, ...n }) => n); actions.removeNotes(pat.id, ch.id, selected); setSelected(new Set()); e.preventDefault() }
      else if (mod && e.key.toLowerCase() === 'v' && clipboard.length) {
        const min = Math.min(...clipboard.map(n => n.start))
        const at = snapFloor(sel.length ? Math.max(...sel.map(n => n.start + n.length)) : scroll.x / zoomX, grid || PPQ / 4)
        setSelected(actions.pasteNotes(pat.id, ch.id, clipboard.map(n => ({ ...n, start: n.start - min + at }))))
        e.preventDefault()
      } else if (mod && e.key.toLowerCase() === 'b' && sel.length) {
        const a = Math.min(...sel.map(n => n.start)), b = Math.max(...sel.map(n => n.start + n.length))
        const span = Math.ceil((b - a) / (grid || PPQ / 4)) * (grid || PPQ / 4)
        setSelected(actions.pasteNotes(pat.id, ch.id, sel.map(({ id: _id, ...n }) => ({ ...n, start: n.start + span }))))
        e.preventDefault()
      } else if (mod && e.key.toLowerCase() === 'q') { actions.quantizeNotes(pat.id, ch.id, grid || PPQ / 4); e.preventDefault() }
      else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && selected.size) {
        const d = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 12 : 1)
        actions.updateNotes(pat.id, ch.id, selected, n => { n.key = Math.max(0, Math.min(MAX_KEY, n.key + d)) }, 'arrow')
        e.preventDefault()
      } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && selected.size) {
        const d = (e.key === 'ArrowRight' ? 1 : -1) * (grid || PPQ / 4)
        actions.updateNotes(pat.id, ch.id, selected, n => { n.start = Math.max(0, n.start + d) }, 'arrowx')
        e.preventDefault()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, ch, notes, selected, pat.id, grid, scroll.x, zoomX])

  const toolbar = (
    <>
      <select value={ch?.id} onChange={e => setUI(u => { u.selectedChannel = e.target.value })} title="Channel">
        {project.channels.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      <select value={pat.id} onChange={e => setUI(u => { u.selectedPattern = e.target.value })} title="Pattern">
        {project.patterns.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <label className="tb-label">Scale
        <select value={root} onChange={e => setRoot(Number(e.target.value))}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i}>{keyName(i).replace(/\d+$/, '')}</option>)}</select>
        <select value={scale} onChange={e => setScale(e.target.value)}>{Object.keys(SCALES).map(s => <option key={s}>{s}</option>)}</select>
      </label>
      <label className="tb-label">Chord
        <select value={chord} onChange={e => setChord(e.target.value)}>{Object.keys(CHORDS).map(s => <option key={s}>{s}</option>)}</select>
      </label>
      <button title="Quantize (Ctrl+Q)" onClick={() => ch && actions.quantizeNotes(pat.id, ch.id, grid || PPQ / 4)}>Quantize</button>
    </>
  )

  return (
    <Window id="pianoRoll" title={`Piano roll — ${ch?.name ?? ''}`} toolbar={toolbar}>
      <div className="canvas-host" onContextMenu={e => e.preventDefault()}>
        <canvas ref={setRef} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onWheel={onWheel} />
      </div>
    </Window>
  )
}
