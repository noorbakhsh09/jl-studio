import { beforeEach, describe, expect, it } from 'vitest'
import { actions, useStore } from '../src/store/store'
import { emptyProject } from '../src/lib/defaults'

const st = () => useStore.getState()

describe('store', () => {
  beforeEach(() => { st().loadProject(emptyProject()) })

  it('adds channels with step arrays in all patterns, and undo/redo works', () => {
    const n = st().project.channels.length
    const id = actions.addChannel('synth')
    expect(st().project.channels).toHaveLength(n + 1)
    expect(st().project.patterns[0].steps[id]).toHaveLength(16)
    st().undo()
    expect(st().project.channels).toHaveLength(n)
    st().redo()
    expect(st().project.channels).toHaveLength(n + 1)
  })

  it('coalesces rapid edits with the same key into one undo step', () => {
    actions.setBpm(100); actions.setBpm(110); actions.setBpm(120)
    expect(st().project.bpm).toBe(120)
    st().undo()
    expect(st().project.bpm).toBe(130)
  })

  it('pattern length resizes step arrays', () => {
    const pat = st().project.patterns[0]
    actions.setPatternLength(pat.id, 32)
    const p2 = st().project.patterns[0]
    expect(Object.values(p2.steps).every(s => s.length === 32)).toBe(true)
  })

  it('removing a pattern removes its clips and keeps at least one pattern', () => {
    const id = actions.addPattern()
    actions.addClip({ kind: 'pattern', refId: id, track: 0, start: 0, length: 384, offset: 0 })
    actions.removePattern(id)
    expect(st().project.clips).toHaveLength(0)
    actions.removePattern(st().project.patterns[0].id)
    expect(st().project.patterns).toHaveLength(1)
  })

  it('duplicates clips after the selection', () => {
    const id = actions.addClip({ kind: 'pattern', refId: st().project.patterns[0].id, track: 0, start: 0, length: 384, offset: 0 })
    const dup = actions.duplicateClips(new Set([id]))
    const c = st().project.clips.find(x => dup.has(x.id))!
    expect(c.start).toBe(384)
  })

  it('creates automation with a playlist clip', () => {
    const id = actions.createAutomation({ type: 'tempo' }, 'Tempo', 0.5)
    expect(st().project.automations[0].id).toBe(id)
    expect(st().project.clips.some(c => c.kind === 'automation' && c.refId === id)).toBe(true)
  })
})
