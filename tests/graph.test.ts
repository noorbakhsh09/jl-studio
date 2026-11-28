import { describe, expect, it } from 'vitest'
import { Graph } from '../src/audio/engine'
import { demoProject } from '../src/lib/defaults'

// Minimal fake Web Audio graph that records connections.
class FakeNode {
  out = new Set<FakeNode>()
  gain = { value: 1, setTargetAtTime() {} }
  pan = { value: 0, setTargetAtTime() {} }
  fftSize = 0
  connect(n: FakeNode) { this.out.add(n); return n }
  disconnect() { this.out.clear() }
}
const ctx = {
  currentTime: 0,
  createGain: () => new FakeNode(),
  createStereoPanner: () => new FakeNode(),
  createAnalyser: () => new FakeNode()
} as unknown as BaseAudioContext

const reaches = (from: FakeNode, to: FakeNode, seen = new Set<FakeNode>()): boolean => {
  if (from === to) return true
  if (seen.has(from)) return false
  seen.add(from)
  return [...from.out].some(n => reaches(n, to, seen))
}

describe('mixer graph', () => {
  it('routes every channel to the output, including inserts without effects', () => {
    const out = new FakeNode()
    const p = demoProject()
    for (const m of p.mixer) m.effects = []
    const g = new Graph(ctx, out as unknown as AudioNode)
    g.sync(p)
    for (const c of p.channels) expect(reaches(g.channelInput(c.id) as unknown as FakeNode, out), c.name).toBe(true)
  })
})
