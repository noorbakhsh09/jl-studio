import { actions, useStore } from '../store/store'
import { parseProject, PROJECT_EXT, serializeProject } from './project'
import { encodeWav } from './wav'
import { exportMidi } from './midi'
import { renderOffline } from '../audio/engine'
import { sampleBuffers } from '../audio/bridge'

export interface NativeApi {
  platform: string
  openFile(filters: { name: string; extensions: string[] }[], multi?: boolean): Promise<{ path: string; name: string; data: Uint8Array }[] | null>
  saveFile(defaultName: string, filters: { name: string; extensions: string[] }[], data: Uint8Array | string, path?: string | null): Promise<string | null>
  setTitle(title: string): void
  onMenu(cb: (cmd: string) => void): () => void
  confirmClose(dirty: boolean): void
}
declare global { interface Window { jl?: NativeApi } }
export const native = (): NativeApi | undefined => window.jl

const AUDIO_EXT = ['wav', 'mp3', 'ogg', 'flac', 'aif', 'aiff', 'm4a']

function toB64(u: Uint8Array): string {
  let s = ''
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
  return btoa(s)
}

function browserPick(accept: string, multi: boolean): Promise<{ name: string; data: Uint8Array }[] | null> {
  return new Promise(res => {
    const inp = document.createElement('input')
    inp.type = 'file'; inp.accept = accept; inp.multiple = multi
    inp.onchange = async () => res(await Promise.all(Array.from(inp.files ?? []).map(async f => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }))))
    inp.click()
  })
}

function browserDownload(name: string, data: Uint8Array | string, mime: string) {
  const blob = new Blob([typeof data === 'string' ? data : (data as Uint8Array<ArrayBuffer>)], { type: mime })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

async function save(name: string, ext: string, label: string, data: Uint8Array | string, mime: string, path?: string | null) {
  const n = native()
  if (n) return n.saveFile(name, [{ name: label, extensions: [ext] }], data, path)
  browserDownload(name, data, mime)
  return null
}

/** Imports audio files as samples; creates a sampler channel per file when `createChannels`. Returns sample ids. */
export async function importAudioFiles(createChannels = true, files?: { name: string; data: Uint8Array }[]): Promise<string[]> {
  const n = native()
  const picked = files ?? (n ? await n.openFile([{ name: 'Audio', extensions: AUDIO_EXT }], true) : await browserPick('audio/*', true))
  if (!picked) return []
  const ids: string[] = []
  for (const f of picked) {
    const id = actions.addSample(f.name, toB64(f.data))
    ids.push(id)
    if (createChannels) actions.addChannel('sampler', f.name.replace(/\.[^.]+$/, ''), id)
  }
  return ids
}

export async function saveProject(as = false) {
  const s = useStore.getState()
  const text = serializeProject(s.project)
  const path = await save(`${s.project.name || 'Untitled'}.${PROJECT_EXT}`, PROJECT_EXT, 'JL Studio project', text, 'application/json', as ? null : s.filePath)
  if (path || !native()) {
    if (path) { const nm = path.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, ''); if (nm !== s.project.name) actions.rename(nm) }
    useStore.getState().markSaved(path ?? s.filePath)
  }
}

export async function openProject(file?: { path?: string; name: string; data: Uint8Array }) {
  const n = native()
  const f = file ?? (n ? (await n.openFile([{ name: 'JL Studio project', extensions: [PROJECT_EXT, 'json'] }]))?.[0] : (await browserPick(`.${PROJECT_EXT},.json`, false))?.[0])
  if (!f) return
  try {
    const p = parseProject(new TextDecoder().decode(f.data))
    useStore.getState().loadProject(p, (f as { path?: string }).path ?? null)
  } catch (e) { alert(`Could not open project: ${(e as Error).message}`) }
}

export async function exportAudio(mode: 'song' | 'pattern' = 'song', bitDepth: 16 | 24 = 16) {
  const s = useStore.getState()
  const buf = await renderOffline(s.project, sampleBuffers(), { mode, patternId: s.ui.selectedPattern })
  const chans = [buf.getChannelData(0), buf.getChannelData(1)]
  const wav = new Uint8Array(encodeWav(chans, buf.sampleRate, bitDepth))
  await save(`${s.project.name || 'Untitled'}.wav`, 'wav', 'WAV audio', wav, 'audio/wav')
}

export async function exportMidiFile() {
  const s = useStore.getState()
  await save(`${s.project.name || 'Untitled'}.mid`, 'mid', 'MIDI file', exportMidi(s.project), 'audio/midi')
}
