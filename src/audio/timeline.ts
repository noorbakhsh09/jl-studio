// Pure, DOM-free timeline logic. Converts project data into note events for a tick window.
// Kept separate from the audio engine so it can be unit tested in Node.
import type { Automation, Channel, Pattern, Project } from '../types'
import { TICKS_PER_BAR, TICKS_PER_STEP } from '../types'

export interface NoteEvent { channelId: string; key: number; velocity: number; tick: number; length: number }

export const secondsPerTick = (bpm: number, ppq = 96) => 60 / bpm / ppq

export function patternLengthTicks(p: Pattern): number {
  let end = p.lengthSteps * TICKS_PER_STEP
  for (const list of Object.values(p.notes)) for (const n of list) end = Math.max(end, n.start + n.length)
  return Math.ceil(end / TICKS_PER_BAR) * TICKS_PER_BAR || TICKS_PER_BAR
}

/** Swing delays every odd 1/16 step by up to half a step. */
export const swingOffset = (stepIndex: number, swing: number) => (stepIndex % 2 === 1 ? swing * TICKS_PER_STEP * 0.5 : 0)

/**
 * Events of a pattern whose start falls in [from, to) of pattern-local time,
 * shifted by `base` (absolute tick where pattern-local tick 0 is).
 */
export function patternEvents(p: Pattern, channels: Channel[], from: number, to: number, base: number, swing = 0): NoteEvent[] {
  const out: NoteEvent[] = []
  for (const ch of channels) {
    const steps = p.steps[ch.id]
    if (steps) {
      for (let s = 0; s < p.lengthSteps; s++) {
        const v = steps[s]
        if (!v) continue
        const t = s * TICKS_PER_STEP + swingOffset(s, swing)
        if (t >= from && t < to) out.push({ channelId: ch.id, key: 60, velocity: v / 127, tick: base + t, length: TICKS_PER_STEP })
      }
    }
    const notes = p.notes[ch.id]
    if (notes) for (const n of notes) if (n.start >= from && n.start < to) out.push({ channelId: ch.id, key: n.key, velocity: n.velocity / 127, tick: base + n.start, length: n.length })
  }
  return out
}

/** Events for a looping pattern, absolute window [from, to). */
export function loopingPatternEvents(p: Pattern, channels: Channel[], from: number, to: number, swing = 0): NoteEvent[] {
  const len = patternLengthTicks(p)
  const out: NoteEvent[] = []
  let loopStart = Math.floor(from / len) * len
  while (loopStart < to) {
    const a = Math.max(from - loopStart, 0)
    const b = Math.min(to - loopStart, len)
    if (b > a) out.push(...patternEvents(p, channels, a, b, loopStart, swing))
    loopStart += len
  }
  return out
}

export function songEnd(project: Project): number {
  let end = 0
  for (const c of project.clips) end = Math.max(end, c.start + c.length)
  return Math.max(TICKS_PER_BAR, Math.ceil(end / TICKS_PER_BAR) * TICKS_PER_BAR)
}

/** Events of all pattern clips in the playlist, absolute window [from, to). */
export function songEvents(project: Project, from: number, to: number): NoteEvent[] {
  const out: NoteEvent[] = []
  const pats = new Map(project.patterns.map(p => [p.id, p]))
  const muted = new Set<number>()
  project.tracks.forEach((t, i) => t.mute && muted.add(i))
  for (const clip of project.clips) {
    if (clip.kind !== 'pattern' || muted.has(clip.track)) continue
    const p = pats.get(clip.refId)
    if (!p) continue
    const a = Math.max(from, clip.start)
    const b = Math.min(to, clip.start + clip.length)
    if (b <= a) continue
    // Pattern content repeats inside a clip longer than the pattern.
    const len = patternLengthTicks(p)
    let local = a - clip.start + clip.offset
    const localEnd = b - clip.start + clip.offset
    let cycle = Math.floor(local / len) * len
    while (cycle < localEnd) {
      const la = Math.max(local, cycle) - cycle
      const lb = Math.min(localEnd, cycle + len) - cycle
      if (lb > la) {
        for (const ev of patternEvents(p, project.channels, la, lb, 0, project.swing)) {
          const abs = clip.start - clip.offset + cycle + ev.tick
          // clip end truncates note length
          ev.length = Math.min(ev.length, clip.start + clip.length - abs)
          ev.tick = abs
          out.push(ev)
        }
      }
      cycle += len
      local = cycle
    }
  }
  return out
}

/** Linear interpolation of automation (value 0..1) at a tick. Returns null if no points. */
export function automationValueAt(a: Automation, tick: number): number | null {
  const pts = a.points
  if (!pts.length) return null
  if (tick <= pts[0].tick) return pts[0].value
  for (let i = 1; i < pts.length; i++) {
    const p0 = pts[i - 1], p1 = pts[i]
    if (tick <= p1.tick) {
      const span = p1.tick - p0.tick
      return span <= 0 ? p1.value : p0.value + ((tick - p0.tick) / span) * (p1.value - p0.value)
    }
  }
  return pts[pts.length - 1].value
}

/** Snap a tick value to a grid. */
export const snap = (tick: number, grid: number) => (grid <= 0 ? tick : Math.round(tick / grid) * grid)
export const snapFloor = (tick: number, grid: number) => (grid <= 0 ? tick : Math.floor(tick / grid) * grid)

/** Note key -> name, e.g. 60 -> C5 (FL-style octave numbering: C5 = middle C). */
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
export const keyName = (k: number) => `${NAMES[((k % 12) + 12) % 12]}${Math.floor(k / 12)}`
export const isBlackKey = (k: number) => [1, 3, 6, 8, 10].includes(((k % 12) + 12) % 12)
export const midiToFreq = (k: number) => 440 * Math.pow(2, (k - 69) / 12)

export function formatTime(tick: number): string {
  const bar = Math.floor(tick / TICKS_PER_BAR) + 1
  const beat = Math.floor((tick % TICKS_PER_BAR) / 96) + 1
  const step = Math.floor((tick % 96) / TICKS_PER_STEP) + 1
  return `${bar}:${beat}:${step}`
}

