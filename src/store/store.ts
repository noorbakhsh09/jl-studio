import { create } from 'zustand'
import { produce, type Draft } from 'immer'
import type { AutomationTarget, Clip, EffectKind, InstrumentKind, Note, PlayMode, Project } from '../types'
import { TICKS_PER_BAR } from '../types'
import { demoProject, emptyProject, makeChannel, makeEffect, makePattern, colorAt } from '../lib/defaults'
import { uid } from '../lib/id'
import { patternLengthTicks } from '../audio/timeline'

export type WindowId = 'playlist' | 'channelRack' | 'pianoRoll' | 'mixer'
export interface WinState { open: boolean; x: number; y: number; w: number; h: number; z: number }
export type Tool = 'draw' | 'paint' | 'select' | 'erase' | 'slice'

export interface UIState {
  windows: Record<WindowId, WinState>
  selectedChannel: string
  selectedPattern: string
  selectedMixer: number
  tool: Tool
  snap: number // ticks
  playMode: PlayMode
  browserOpen: boolean
  zTop: number
}

interface State {
  project: Project
  ui: UIState
  past: Project[]
  future: Project[]
  filePath: string | null
  dirty: boolean
  lastKey: string
  lastTime: number
  /** Mutate the project with undo support. `key` coalesces rapid edits (e.g. knob drags). */
  edit: (fn: (p: Draft<Project>) => void, key?: string) => void
  undo: () => void
  redo: () => void
  setUI: (fn: (u: Draft<UIState>) => void) => void
  loadProject: (p: Project, path?: string | null) => void
  markSaved: (path: string | null) => void
}

const initialWindows = (): Record<WindowId, WinState> => ({
  playlist: { open: true, x: 8, y: 8, w: 980, h: 440, z: 1 },
  channelRack: { open: true, x: 120, y: 60, w: 640, h: 330, z: 2 },
  pianoRoll: { open: false, x: 160, y: 90, w: 900, h: 460, z: 3 },
  mixer: { open: false, x: 60, y: 260, w: 1040, h: 380, z: 4 }
})

const MAX_HISTORY = 200

export const useStore = create<State>((set, get) => {
  const project = demoProject()
  return {
    project,
    ui: {
      windows: initialWindows(), selectedChannel: project.channels[0].id, selectedPattern: project.patterns[0].id,
      selectedMixer: 1, tool: 'draw', snap: 24, playMode: 'pattern', browserOpen: true, zTop: 5
    },
    past: [], future: [], filePath: null, dirty: false, lastKey: '', lastTime: 0,
    edit(fn, key) {
      const s = get()
      const next = produce(s.project, fn)
      if (next === s.project) return
      const now = performance.now()
      const coalesce = key && key === s.lastKey && now - s.lastTime < 800
      set({
        project: next,
        past: coalesce ? s.past : [...s.past.slice(-MAX_HISTORY + 1), s.project],
        future: [], dirty: true, lastKey: key ?? '', lastTime: now
      })
    },
    undo() {
      const s = get()
      if (!s.past.length) return
      set({ project: s.past[s.past.length - 1], past: s.past.slice(0, -1), future: [s.project, ...s.future], dirty: true, lastKey: '' })
      fixSelection()
    },
    redo() {
      const s = get()
      if (!s.future.length) return
      set({ project: s.future[0], future: s.future.slice(1), past: [...s.past, s.project], dirty: true, lastKey: '' })
      fixSelection()
    },
    setUI(fn) { set({ ui: produce(get().ui, fn) }) },
    loadProject(p, path = null) {
      set({ project: p, past: [], future: [], filePath: path, dirty: false, lastKey: '' })
      get().setUI(u => { u.selectedChannel = p.channels[0]?.id ?? ''; u.selectedPattern = p.patterns[0]?.id ?? '' })
    },
    markSaved(path) { set({ filePath: path, dirty: false }) }
  }
})

function fixSelection() {
  const { project, ui, setUI } = useStore.getState()
  setUI(u => {
    if (!project.channels.some(c => c.id === ui.selectedChannel)) u.selectedChannel = project.channels[0]?.id ?? ''
    if (!project.patterns.some(p => p.id === ui.selectedPattern)) u.selectedPattern = project.patterns[0]?.id ?? ''
  })
}

const edit = (fn: (p: Draft<Project>) => void, key?: string) => useStore.getState().edit(fn, key)
const ui = () => useStore.getState().ui

// ---------- Actions ----------
export const actions = {
  newProject() { useStore.getState().loadProject(emptyProject()) },

  setBpm: (bpm: number) => edit(p => { p.bpm = Math.min(999, Math.max(10, Math.round(bpm * 10) / 10)) }, 'bpm'),
  setSwing: (v: number) => edit(p => { p.swing = v }, 'swing'),
  setMasterVolume: (v: number) => edit(p => { p.masterVolume = v }, 'mastervol'),
  rename: (name: string) => edit(p => { p.name = name }),

  // Channels
  addChannel(kind: InstrumentKind, name?: string, sampleId?: string) {
    const id = uid('ch')
    edit(p => {
      const used = new Set(p.channels.map(c => c.mixerTrack))
      let insert = 1
      while (used.has(insert) && insert < p.mixer.length - 1) insert++
      const c = makeChannel(kind, p.channels.length, name, insert)
      c.id = id
      if (sampleId) c.params.sampleId = sampleId
      p.channels.push(c)
      for (const pat of p.patterns) { pat.steps[id] = new Array(pat.lengthSteps).fill(0); pat.notes[id] = [] }
    })
    useStore.getState().setUI(u => { u.selectedChannel = id })
    return id
  },
  removeChannel(id: string) {
    edit(p => {
      p.channels = p.channels.filter(c => c.id !== id)
      for (const pat of p.patterns) { delete pat.steps[id]; delete pat.notes[id] }
      p.clips = p.clips.filter(c => !(c.kind === 'audio' && c.refId === id))
    })
  },
  cloneChannel(id: string) {
    const nid = uid('ch')
    edit(p => {
      const i = p.channels.findIndex(c => c.id === id)
      if (i < 0) return
      const c = JSON.parse(JSON.stringify(p.channels[i]))
      c.id = nid; c.name += ' #2'
      p.channels.splice(i + 1, 0, c)
      for (const pat of p.patterns) { pat.steps[nid] = [...(pat.steps[id] ?? [])]; pat.notes[nid] = (pat.notes[id] ?? []).map(n => ({ ...n, id: uid('n') })) }
    })
  },
  moveChannel(id: string, dir: -1 | 1) {
    edit(p => {
      const i = p.channels.findIndex(c => c.id === id), j = i + dir
      if (i < 0 || j < 0 || j >= p.channels.length) return
      ;[p.channels[i], p.channels[j]] = [p.channels[j], p.channels[i]]
    })
  },
  updateChannel(id: string, fn: (c: Draft<Project['channels'][number]>) => void, key?: string) {
    edit(p => { const c = p.channels.find(x => x.id === id); if (c) fn(c) }, key)
  },
  toggleSolo(id: string) {
    edit(p => {
      const target = p.channels.find(c => c.id === id)
      if (!target) return
      const only = target.solo && p.channels.filter(c => c.solo).length === 1
      for (const c of p.channels) c.solo = only ? false : c.id === id
    })
  },

  // Patterns
  addPattern() {
    const id = uid('pat')
    edit(p => { const pat = makePattern(p.patterns.length, p.channels as never); pat.id = id; p.patterns.push(pat) })
    useStore.getState().setUI(u => { u.selectedPattern = id })
    return id
  },
  clonePattern(id: string) {
    const nid = uid('pat')
    edit(p => {
      const src = p.patterns.find(x => x.id === id)
      if (!src) return
      const c = JSON.parse(JSON.stringify(src))
      c.id = nid; c.name = `${src.name} (copy)`; c.color = colorAt(p.patterns.length + 3)
      p.patterns.push(c)
    })
    useStore.getState().setUI(u => { u.selectedPattern = nid })
  },
  removePattern(id: string) {
    const s = useStore.getState()
    if (s.project.patterns.length <= 1) return
    edit(p => { p.patterns = p.patterns.filter(x => x.id !== id); p.clips = p.clips.filter(c => !(c.kind === 'pattern' && c.refId === id)) })
    fixSelection()
  },
  renamePattern: (id: string, name: string) => edit(p => { const x = p.patterns.find(q => q.id === id); if (x) x.name = name }),
  setPatternLength(id: string, steps: number) {
    edit(p => {
      const pat = p.patterns.find(x => x.id === id)
      if (!pat) return
      pat.lengthSteps = steps
      for (const k of Object.keys(pat.steps)) {
        const arr = pat.steps[k]
        if (arr.length < steps) pat.steps[k] = [...arr, ...new Array(steps - arr.length).fill(0)]
        else pat.steps[k] = arr.slice(0, steps)
      }
    })
  },
  setStep(patId: string, chId: string, step: number, vel: number, key?: string) {
    edit(p => {
      const pat = p.patterns.find(x => x.id === patId)
      if (!pat) return
      const arr = (pat.steps[chId] ??= new Array(pat.lengthSteps).fill(0))
      while (arr.length < pat.lengthSteps) arr.push(0)
      arr[step] = vel
    }, key)
  },
  clearSteps(patId: string, chId: string) {
    edit(p => { const pat = p.patterns.find(x => x.id === patId); if (pat) { pat.steps[chId] = new Array(pat.lengthSteps).fill(0); pat.notes[chId] = [] } })
  },
  fillSteps(patId: string, chId: string, every: number) {
    edit(p => { const pat = p.patterns.find(x => x.id === patId); if (pat) pat.steps[chId] = Array.from({ length: pat.lengthSteps }, (_, i) => (i % every === 0 ? 100 : 0)) })
  },
  randomizeSteps(patId: string, chId: string) {
    edit(p => { const pat = p.patterns.find(x => x.id === patId); if (pat) pat.steps[chId] = Array.from({ length: pat.lengthSteps }, () => (Math.random() < 0.3 ? 60 + Math.floor(Math.random() * 60) : 0)) })
  },

  // Notes
  addNote(patId: string, chId: string, n: Omit<Note, 'id'>) {
    const id = uid('n')
    edit(p => { const pat = p.patterns.find(x => x.id === patId); if (pat) (pat.notes[chId] ??= []).push({ ...n, id }) })
    return id
  },
  updateNotes(patId: string, chId: string, ids: Set<string>, fn: (n: Draft<Note>) => void, key?: string) {
    edit(p => { const pat = p.patterns.find(x => x.id === patId); for (const n of pat?.notes[chId] ?? []) if (ids.has(n.id)) fn(n) }, key)
  },
  removeNotes(patId: string, chId: string, ids: Set<string>) {
    edit(p => { const pat = p.patterns.find(x => x.id === patId); if (pat?.notes[chId]) pat.notes[chId] = pat.notes[chId].filter(n => !ids.has(n.id)) })
  },
  pasteNotes(patId: string, chId: string, notes: Omit<Note, 'id'>[]) {
    const ids = new Set<string>()
    edit(p => { const pat = p.patterns.find(x => x.id === patId); if (!pat) return; for (const n of notes) { const id = uid('n'); ids.add(id); (pat.notes[chId] ??= []).push({ ...n, id }) } })
    return ids
  },
  quantizeNotes(patId: string, chId: string, grid: number) {
    edit(p => { const pat = p.patterns.find(x => x.id === patId); for (const n of pat?.notes[chId] ?? []) n.start = Math.round(n.start / grid) * grid })
  },

  // Playlist
  addClip(clip: Omit<Clip, 'id'>) {
    const id = uid('clip')
    edit(p => { p.clips.push({ ...clip, id }) })
    return id
  },
  updateClips(ids: Set<string>, fn: (c: Draft<Clip>) => void, key?: string) {
    edit(p => { for (const c of p.clips) if (ids.has(c.id)) fn(c) }, key)
  },
  removeClips(ids: Set<string>) { edit(p => { p.clips = p.clips.filter(c => !ids.has(c.id)) }) },
  duplicateClips(ids: Set<string>) {
    const out = new Set<string>()
    edit(p => {
      const sel = p.clips.filter(c => ids.has(c.id))
      if (!sel.length) return
      const start = Math.min(...sel.map(c => c.start)), end = Math.max(...sel.map(c => c.start + c.length))
      const shift = Math.ceil((end - start) / TICKS_PER_BAR) * TICKS_PER_BAR
      for (const c of sel) { const id = uid('clip'); out.add(id); p.clips.push({ ...c, id, start: c.start + shift }) }
    })
    return out
  },
  updateTrack: (i: number, fn: (t: Draft<Project['tracks'][number]>) => void) => edit(p => { if (p.tracks[i]) fn(p.tracks[i]) }),
  addTracks: (n = 4) => edit(p => { const base = p.tracks.length; for (let i = 0; i < n; i++) p.tracks.push({ id: uid('trk'), name: `Track ${base + i + 1}`, mute: false, color: '#4a5560' }) }),

  // Mixer
  updateMixer: (i: number, fn: (m: Draft<Project['mixer'][number]>) => void, key?: string) => edit(p => { if (p.mixer[i]) fn(p.mixer[i]) }, key),
  addEffect: (i: number, kind: EffectKind) => edit(p => { if (p.mixer[i] && p.mixer[i].effects.length < 10) p.mixer[i].effects.push(makeEffect(kind)) }),
  removeEffect: (i: number, fxId: string) => edit(p => { if (p.mixer[i]) p.mixer[i].effects = p.mixer[i].effects.filter(e => e.id !== fxId) }),
  moveEffect: (i: number, fxId: string, dir: -1 | 1) => edit(p => {
    const fx = p.mixer[i]?.effects
    if (!fx) return
    const a = fx.findIndex(e => e.id === fxId), b = a + dir
    if (a < 0 || b < 0 || b >= fx.length) return
    ;[fx[a], fx[b]] = [fx[b], fx[a]]
  }),
  updateEffect: (i: number, fxId: string, fn: (e: Draft<Project['mixer'][number]['effects'][number]>) => void, key?: string) =>
    edit(p => { const e = p.mixer[i]?.effects.find(x => x.id === fxId); if (e) fn(e) }, key),
  addMixerTrack: () => edit(p => { if (p.mixer.length < 128) p.mixer.push({ id: uid('mx'), name: `Insert ${p.mixer.length}`, volume: 0.8, pan: 0, mute: false, solo: false, effects: [], route: 0 }) }),

  // Automation
  createAutomation(target: AutomationTarget, name: string, initial: number) {
    const id = uid('auto')
    edit(p => {
      const end = Math.max(TICKS_PER_BAR * 4, ...p.clips.map(c => c.start + c.length))
      p.automations.push({ id, name, target, points: [{ tick: 0, value: initial }, { tick: TICKS_PER_BAR * 4, value: initial }] })
      const used = new Set(p.clips.map(c => c.track))
      let track = 0
      while (used.has(track) && track < p.tracks.length - 1) track++
      p.clips.push({ id: uid('clip'), kind: 'automation', refId: id, track, start: 0, length: Math.min(end, TICKS_PER_BAR * 4), offset: 0 })
    })
    return id
  },
  updateAutomation: (id: string, fn: (a: Draft<Project['automations'][number]>) => void, key?: string) =>
    edit(p => { const a = p.automations.find(x => x.id === id); if (a) { fn(a); a.points.sort((x, y) => x.tick - y.tick) } }, key),

  // Samples
  addSample(name: string, data: string) {
    const id = uid('smp')
    edit(p => { p.samples.push({ id, name, data }) })
    return id
  },

  selectPatternForPlaylist(id: string) { useStore.getState().setUI(u => { u.selectedPattern = id }) },

  placePattern(track: number, start: number) {
    const s = useStore.getState()
    const pat = s.project.patterns.find(p => p.id === s.ui.selectedPattern)
    if (!pat) return null
    return actions.addClip({ kind: 'pattern', refId: pat.id, track, start, length: patternLengthTicks(pat), offset: 0 })
  },

  openWindow(id: WindowId, toggle = false) {
    useStore.getState().setUI(u => {
      const w = u.windows[id]
      w.open = toggle ? !w.open : true
      u.zTop++
      w.z = u.zTop
    })
  },
  focusWindow(id: WindowId) {
    if (ui().windows[id].z === ui().zTop) return
    useStore.getState().setUI(u => { u.zTop++; u.windows[id].z = u.zTop })
  }
}
