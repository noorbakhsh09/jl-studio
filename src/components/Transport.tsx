import { useEffect, useRef, useState } from 'react'
import { actions, useStore, type Tool } from '../store/store'
import { getEngine } from '../audio/bridge'
import { formatTime } from '../audio/timeline'
import { Knob } from './Knob'
import { PPQ } from '../types'
import { exportAudio, exportMidiFile, importAudioFiles, openProject, saveProject } from '../lib/files'

const TOOLS: { id: Tool; icon: string; name: string; key: string }[] = [
  { id: 'draw', icon: '✎', name: 'Draw', key: 'P' }, { id: 'paint', icon: '🖌', name: 'Paint', key: 'B' },
  { id: 'select', icon: '⬚', name: 'Select', key: 'E' }, { id: 'erase', icon: '⌫', name: 'Delete', key: 'D' },
  { id: 'slice', icon: '✂', name: 'Slice', key: 'C' }
]
const SNAPS: [string, number][] = [['None', 0], ['Bar', PPQ * 4], ['Beat', PPQ], ['1/2 beat', PPQ / 2], ['Step', PPQ / 4], ['1/2 step', PPQ / 8], ['1/3 beat', PPQ / 3], ['1/6 beat', PPQ / 6]]

export function Transport({ playing, onPlay, onStop }: { playing: boolean; onPlay: () => void; onStop: () => void }) {
  const project = useStore(s => s.project)
  const ui = useStore(s => s.ui)
  const setUI = useStore(s => s.setUI)
  const dirty = useStore(s => s.dirty)
  const [metro, setMetro] = useState(false)
  const [busy, setBusy] = useState('')
  const timeRef = useRef<HTMLSpanElement>(null)
  const cpuRef = useRef<HTMLSpanElement>(null)
  const [fileMenu, setFileMenu] = useState(false)

  useEffect(() => {
    let raf = 0, frames = 0, lastT = performance.now()
    const loop = () => {
      const e = getEngine()
      if (timeRef.current) timeRef.current.textContent = formatTime(e.playing ? e.position() : 0)
      frames++
      const now = performance.now()
      if (now - lastT > 1000 && cpuRef.current) { cpuRef.current.textContent = `${frames} fps · ${Math.round((e.ctx.baseLatency + (e.ctx.outputLatency || 0)) * 1000)} ms`; frames = 0; lastT = now }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [])

  const run = async (label: string, fn: () => Promise<unknown>) => { setBusy(label); try { await fn() } catch (e) { alert(`${label} failed: ${(e as Error).message}`) } finally { setBusy('') } }

  const bpmDrag = useRef<{ y: number; v: number } | null>(null)

  return (
    <div className="transport">
      <div className="tp-group">
        <div className="logo"><img src="./favicon.png" alt="" width={22} height={22} />JL<span>Studio</span></div>
        <div className="menu-wrap">
          <button onClick={() => setFileMenu(v => !v)}>File ▾</button>
          {fileMenu && (
            <div className="ctx" style={{ top: 30, left: 0 }} onMouseLeave={() => setFileMenu(false)} onClick={() => setFileMenu(false)}>
              <button onClick={() => { if (!dirty || confirm('Discard unsaved changes?')) actions.newProject() }}>New</button>
              <button onClick={() => openProject()}>Open…</button>
              <button onClick={() => saveProject()}>Save</button>
              <button onClick={() => saveProject(true)}>Save as…</button>
              <button onClick={() => importAudioFiles(true)}>Import audio…</button>
              <button onClick={() => run('Export WAV', () => exportAudio('song'))}>Export song (WAV 16-bit)</button>
              <button onClick={() => run('Export WAV', () => exportAudio('song', 24))}>Export song (WAV 24-bit)</button>
              <button onClick={() => run('Export WAV', () => exportAudio('pattern'))}>Export pattern (WAV)</button>
              <button onClick={() => run('Export MIDI', exportMidiFile)}>Export MIDI</button>
            </div>
          )}
        </div>
        <button onClick={() => useStore.getState().undo()} title="Undo (Ctrl+Z)">↶</button>
        <button onClick={() => useStore.getState().redo()} title="Redo (Ctrl+Shift+Z)">↷</button>
      </div>

      <div className="tp-group">
        <div className="mode">
          <button className={ui.playMode === 'pattern' ? 'on' : ''} onClick={() => setUI(u => { u.playMode = 'pattern' })} title="Pattern mode (L)">PAT</button>
          <button className={ui.playMode === 'song' ? 'on' : ''} onClick={() => setUI(u => { u.playMode = 'song' })} title="Song mode (L)">SONG</button>
        </div>
        <button className={`play ${playing ? 'on' : ''}`} onClick={onPlay} title="Play/Pause (Space)">{playing ? '❚❚' : '▶'}</button>
        <button className="stop" onClick={onStop} title="Stop">■</button>
        <button className={`rec ${metro ? 'on' : ''}`} onClick={() => { getEngine().metronome = !metro; setMetro(!metro) }} title="Metronome">♩</button>
        <div className="lcd">
          <span ref={timeRef} className="lcd-time">1:1:1</span>
          <span className="lcd-label">B:S:T</span>
        </div>
        <div className="lcd bpm" title="Drag or scroll to change tempo, double-click to type"
          onPointerDown={e => { (e.target as Element).setPointerCapture(e.pointerId); bpmDrag.current = { y: e.clientY, v: project.bpm } }}
          onPointerMove={e => { if (bpmDrag.current) actions.setBpm(bpmDrag.current.v + Math.round((bpmDrag.current.y - e.clientY) / 2)) }}
          onPointerUp={() => (bpmDrag.current = null)}
          onWheel={e => actions.setBpm(project.bpm - Math.sign(e.deltaY))}
          onDoubleClick={() => { const v = Number(prompt('Tempo (BPM)', String(project.bpm))); if (v) actions.setBpm(v) }}>
          <span className="lcd-time">{project.bpm.toFixed(project.bpm % 1 ? 1 : 0)}</span>
          <span className="lcd-label">BPM</span>
        </div>
        <Knob label="Master" size={26} value={project.masterVolume} max={1.25} defaultValue={0.8} onChange={actions.setMasterVolume} />
      </div>

      <div className="tp-group">
        {TOOLS.map(t => <button key={t.id} className={ui.tool === t.id ? 'on' : ''} onClick={() => setUI(u => { u.tool = t.id })} title={`${t.name} (${t.key})`}>{t.icon}</button>)}
        <select value={ui.snap} onChange={e => setUI(u => { u.snap = Number(e.target.value) })} title="Snap">
          {SNAPS.map(([n, v]) => <option key={n} value={v}>{n}</option>)}
        </select>
      </div>

      <div className="tp-group">
        <button onClick={() => actions.openWindow('playlist', true)} className={ui.windows.playlist.open ? 'on' : ''} title="Playlist (F5)">Playlist</button>
        <button onClick={() => actions.openWindow('channelRack', true)} className={ui.windows.channelRack.open ? 'on' : ''} title="Channel rack (F6)">Rack</button>
        <button onClick={() => actions.openWindow('pianoRoll', true)} className={ui.windows.pianoRoll.open ? 'on' : ''} title="Piano roll (F7)">Piano</button>
        <button onClick={() => actions.openWindow('mixer', true)} className={ui.windows.mixer.open ? 'on' : ''} title="Mixer (F9)">Mixer</button>
        <button onClick={() => setUI(u => { u.browserOpen = !u.browserOpen })} className={ui.browserOpen ? 'on' : ''} title="Browser (Alt+F8)">Browser</button>
      </div>
      <div className="tp-group grow">
        <input className="proj-name" value={project.name} onChange={e => actions.rename(e.target.value)} title="Project name" />
        {dirty && <span className="dirty" title="Unsaved changes">●</span>}
        {busy && <span className="busy">{busy}…</span>}
        <span ref={cpuRef} className="perf" />
      </div>
    </div>
  )
}
