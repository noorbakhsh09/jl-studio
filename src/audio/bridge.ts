// Single engine instance wired to the store.
import { Engine } from './engine'
import { useStore } from '../store/store'
import type { Project } from '../types'

let engine: Engine | null = null
const decoded = new Set<string>()

function b64ToBuf(b64: string): ArrayBuffer {
  const bin = atob(b64)
  const u = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i)
  return u.buffer
}

async function syncSamples(e: Engine, p: Project) {
  for (const s of p.samples) {
    if (decoded.has(s.id)) continue
    decoded.add(s.id)
    try { await e.loadSample(s.id, b64ToBuf(s.data)); e.graph.sync(p) } catch (err) { console.warn('sample decode failed', s.name, err) }
  }
}

export function getEngine(): Engine {
  if (engine) return engine
  const e = new Engine()
  engine = e
  const st = useStore.getState()
  e.setProject(st.project)
  e.patternId = st.ui.selectedPattern
  e.mode = st.ui.playMode
  void syncSamples(e, st.project)
  let pending = false
  useStore.subscribe((s, prev) => {
    if (s.ui.selectedPattern !== prev.ui.selectedPattern) e.patternId = s.ui.selectedPattern
    if (s.ui.playMode !== prev.ui.playMode) {
      const was = e.playing
      e.mode = s.ui.playMode
      if (was) e.play(0)
    }
    if (s.project === prev.project || pending) return
    pending = true
    queueMicrotask(() => {
      pending = false
      const p = useStore.getState().project
      e.setProject(p)
      if (p.samples.length) void syncSamples(e, p)
    })
  })
  return e
}

export function sampleBuffers() { return getEngine().samples }
export const engineReady = () => engine !== null
