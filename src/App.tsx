import { useCallback, useEffect, useRef, useState } from 'react'
import { actions, useStore, type Tool, type WindowId } from './store/store'
import { getEngine } from './audio/bridge'
import { Transport } from './components/Transport'
import { Playlist } from './components/Playlist'
import { ChannelRack } from './components/ChannelRack'
import { PianoRoll } from './components/PianoRoll'
import { Mixer } from './components/Mixer'
import { Browser } from './components/Browser'
import { exportAudio, exportMidiFile, importAudioFiles, native, openProject, saveProject } from './lib/files'
import { installInput, setTypingKeyboard } from './components/input'

const TOOL_KEYS: Record<string, Tool> = { p: 'draw', b: 'paint', e: 'select', d: 'erase', c: 'slice' }
const WIN_KEYS: Record<string, WindowId> = { F5: 'playlist', F6: 'channelRack', F7: 'pianoRoll', F9: 'mixer' }

export function App() {
  const [playing, setPlaying] = useState(false)
  const [kbd, setKbd] = useState(false)
  const startTick = useRef(0)
  const browserOpen = useStore(s => s.ui.browserOpen)
  const project = useStore(s => s.project)
  const dirty = useStore(s => s.dirty)

  const play = useCallback(() => {
    const e = getEngine()
    if (e.playing) { e.stop(); setPlaying(false) }
    else { e.mode = useStore.getState().ui.playMode; e.play(e.mode === 'song' ? startTick.current : 0); setPlaying(true) }
  }, [])
  const stop = useCallback(() => { getEngine().stop(); setPlaying(false); startTick.current = getEngine().loopRange?.[0] ?? 0 }, [])
  const seek = useCallback((t: number) => {
    startTick.current = t
    const e = getEngine()
    if (e.playing) { e.mode = 'song'; e.play(t); setPlaying(true) }
  }, [])

  useEffect(() => { installInput() }, [])
  useEffect(() => { setTypingKeyboard(kbd) }, [kbd])

  useEffect(() => {
    const title = `${project.name}${dirty ? ' •' : ''} — JL Studio`
    document.title = title
    native()?.setTitle(title)
  }, [project.name, dirty])

  const runCmd = useCallback((cmd: string) => {
    const st = useStore.getState()
    switch (cmd) {
      case 'new': if (!st.dirty || confirm('Discard unsaved changes?')) actions.newProject(); break
      case 'open': void openProject(); break
      case 'save': void saveProject(); break
      case 'saveAs': void saveProject(true); break
      case 'import': void importAudioFiles(true); break
      case 'exportWav': void exportAudio('song'); break
      case 'exportMidi': void exportMidiFile(); break
      case 'undo': st.undo(); break
      case 'redo': st.redo(); break
      case 'browser': st.setUI(u => { u.browserOpen = !u.browserOpen }); break
      case 'close-request': native()?.confirmClose(st.dirty); break
      default: if (cmd.startsWith('win:')) actions.openWindow(cmd.slice(4) as WindowId, true)
    }
  }, [])

  useEffect(() => {
    const n = native()
    if (!n) return
    return n.onMenu(c => {
      if (typeof c === 'string') runCmd(c)
      else if ((c as { type: string }).type === 'open-file') void openProject((c as unknown as { file: { path: string; name: string; data: Uint8Array } }).file)
    })
  }, [runCmd])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select')) return
      const mod = e.ctrlKey || e.metaKey
      const k = e.key.toLowerCase()
      if (e.code === 'Space') { e.preventDefault(); play(); return }
      if (WIN_KEYS[e.key]) { e.preventDefault(); actions.openWindow(WIN_KEYS[e.key], true); return }
      if (e.key === 'F8' && e.altKey) { runCmd('browser'); return }
      if (mod) {
        // When running in Electron these come through the app menu instead.
        if (native()) return
        if (k === 'z') { e.preventDefault(); runCmd(e.shiftKey ? 'redo' : 'undo') }
        else if (k === 'y') { e.preventDefault(); runCmd('redo') }
        else if (k === 's') { e.preventDefault(); runCmd(e.shiftKey ? 'saveAs' : 'save') }
        else if (k === 'o') { e.preventDefault(); runCmd('open') }
        else if (k === 'n') { e.preventDefault(); runCmd('new') }
        else if (k === 'r') { e.preventDefault(); runCmd('exportWav') }
        return
      }
      if (kbd) return
      if (k === 'l') useStore.getState().setUI(u => { u.playMode = u.playMode === 'song' ? 'pattern' : 'song' })
      else if (TOOL_KEYS[k]) useStore.getState().setUI(u => { u.tool = TOOL_KEYS[k] })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [play, runCmd, kbd])

  // Drag & drop audio or project files anywhere
  const onDrop = async (e: React.DragEvent) => {
    if (!e.dataTransfer.files.length) return
    e.preventDefault()
    const files = await Promise.all(Array.from(e.dataTransfer.files).map(async f => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })))
    const proj = files.find(f => /\.(jlsp|json)$/i.test(f.name))
    if (proj) return openProject(proj)
    const audio = files.filter(f => /\.(wav|mp3|ogg|flac|aiff?|m4a)$/i.test(f.name))
    if (audio.length) await importAudioFiles(true, audio)
  }

  return (
    <div className={`app ${native()?.platform === 'darwin' ? 'mac' : ''}`} onDragOver={e => e.preventDefault()} onDrop={onDrop}>
      <Transport playing={playing} onPlay={play} onStop={stop} />
      <div className="main">
        {browserOpen && <Browser />}
        <div className="workspace">
          <Playlist onSeek={seek} />
          <ChannelRack />
          <PianoRoll />
          <Mixer />
        </div>
      </div>
      <footer className="status">
        <button className={kbd ? 'on' : ''} onClick={() => setKbd(v => !v)} title="Play the selected channel with your computer keyboard (Z–M, Q–P)">⌨ Typing keyboard {kbd ? 'ON' : 'OFF'}</button>
        <span>Space play · L pattern/song · P/B/E/D/C tools · F5–F9 windows · Ctrl+wheel zoom · Right-click delete</span>
      </footer>
    </div>
  )
}
