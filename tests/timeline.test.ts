import { describe, expect, it } from 'vitest'
import { automationValueAt, formatTime, keyName, loopingPatternEvents, midiToFreq, patternEvents, patternLengthTicks, secondsPerTick, snap, songEnd, songEvents, swingOffset } from '../src/audio/timeline'
import { demoProject, emptyProject, makeChannel, makePattern } from '../src/lib/defaults'
import { PPQ, TICKS_PER_BAR, TICKS_PER_STEP } from '../src/types'

describe('timeline basics', () => {
  it('converts ticks and notes', () => {
    expect(secondsPerTick(120)).toBeCloseTo(0.5 / PPQ)
    expect(midiToFreq(69)).toBe(440)
    expect(keyName(60)).toBe('C5')
    expect(snap(50, 24)).toBe(48)
    expect(formatTime(0)).toBe('1:1:1')
    expect(formatTime(TICKS_PER_BAR + PPQ + TICKS_PER_STEP)).toBe('2:2:2')
  })
  it('applies swing only to odd steps', () => {
    expect(swingOffset(0, 1)).toBe(0)
    expect(swingOffset(1, 1)).toBe(TICKS_PER_STEP / 2)
  })
})

describe('pattern events', () => {
  const ch = [makeChannel('kick', 0)]
  const p = makePattern(0, ch)
  ;[0, 4, 8, 12].forEach(s => (p.steps[ch[0].id][s] = 127))

  it('pattern length rounds up to bars and includes notes', () => {
    expect(patternLengthTicks(p)).toBe(TICKS_PER_BAR)
    const q = makePattern(1, ch)
    q.notes[ch[0].id].push({ id: 'n', key: 60, start: TICKS_PER_BAR, length: 10, velocity: 100 })
    expect(patternLengthTicks(q)).toBe(TICKS_PER_BAR * 2)
  })
  it('returns step events in window', () => {
    const ev = patternEvents(p, ch, 0, TICKS_PER_BAR, 0)
    expect(ev.map(e => e.tick)).toEqual([0, PPQ, PPQ * 2, PPQ * 3])
    expect(ev[0].velocity).toBe(1)
    expect(patternEvents(p, ch, 1, PPQ, 0)).toHaveLength(0)
  })
  it('loops patterns across windows without duplicates or gaps', () => {
    const all: number[] = []
    for (let t = 0; t < TICKS_PER_BAR * 3; t += 17) all.push(...loopingPatternEvents(p, ch, t, Math.min(t + 17, TICKS_PER_BAR * 3)).map(e => e.tick))
    expect(all).toEqual(Array.from({ length: 12 }, (_, i) => i * PPQ))
  })
})

describe('song events', () => {
  it('demo song produces events and correct end', () => {
    const p = demoProject()
    expect(songEnd(p)).toBe(TICKS_PER_BAR * 8)
    const ev = songEvents(p, 0, songEnd(p))
    expect(ev.length).toBeGreaterThan(100)
    expect(ev.every(e => e.tick >= 0 && e.tick < songEnd(p))).toBe(true)
  })
  it('respects clip offset, repetition and track mute', () => {
    const p = emptyProject()
    const kick = p.channels[0]
    p.patterns[0].steps[kick.id][0] = 100
    p.clips.push({ id: 'c', kind: 'pattern', refId: p.patterns[0].id, track: 2, start: TICKS_PER_BAR, length: TICKS_PER_BAR * 2, offset: 0 })
    expect(songEvents(p, 0, TICKS_PER_BAR * 4).map(e => e.tick)).toEqual([TICKS_PER_BAR, TICKS_PER_BAR * 2])
    p.clips[0].offset = PPQ // skip first beat → repeats' downbeats only
    expect(songEvents(p, 0, TICKS_PER_BAR * 4).map(e => e.tick)).toEqual([TICKS_PER_BAR * 2 - PPQ, TICKS_PER_BAR * 3 - PPQ])
    p.tracks[2].mute = true
    expect(songEvents(p, 0, TICKS_PER_BAR * 4)).toHaveLength(0)
  })
  it('chunked scheduling equals one-shot', () => {
    const p = demoProject()
    const end = songEnd(p)
    const one = songEvents(p, 0, end).map(e => `${e.channelId}@${e.tick}`).sort()
    const chunks: string[] = []
    for (let t = 0; t < end; t += TICKS_PER_STEP) chunks.push(...songEvents(p, t, t + TICKS_PER_STEP).map(e => `${e.channelId}@${e.tick}`))
    expect(chunks.sort()).toEqual(one)
  })
})

describe('automation', () => {
  it('interpolates linearly and clamps', () => {
    const a = { id: 'a', name: 'x', target: { type: 'tempo' as const }, points: [{ tick: 0, value: 0 }, { tick: 100, value: 1 }] }
    expect(automationValueAt(a, -5)).toBe(0)
    expect(automationValueAt(a, 50)).toBeCloseTo(0.5)
    expect(automationValueAt(a, 500)).toBe(1)
    expect(automationValueAt({ ...a, points: [] }, 0)).toBeNull()
  })
})
