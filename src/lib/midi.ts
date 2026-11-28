// Standard MIDI File (format 1) export. One track per channel that has notes.
import type { Project } from '../types'
import { PPQ } from '../types'
import { songEnd, songEvents } from '../audio/timeline'

const vlq = (n: number): number[] => {
  const out = [n & 0x7f]
  while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80)
  return out
}
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
const ascii = (s: string) => Array.from(s).map(c => c.charCodeAt(0) & 0x7f)

export function exportMidi(project: Project): Uint8Array {
  const events = songEvents(project, 0, songEnd(project))
  const tracks: number[][] = []
  // tempo track
  const us = Math.round(60_000_000 / project.bpm)
  tracks.push([0, 0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255, 0, 0xff, 0x2f, 0])
  project.channels.forEach((ch, idx) => {
    const evs = events.filter(e => e.channelId === ch.id)
    if (!evs.length) return
    const midiCh = ch.kind === 'synth' || ch.kind === 'sampler' ? idx % 9 : 9
    const raw: { t: number; d: number[] }[] = []
    for (const e of evs) {
      const key = midiCh === 9 ? ({ kick: 36, snare: 38, clap: 39, hat: 42, tom: 45 } as Record<string, number>)[ch.kind] ?? 60 : e.key
      const vel = Math.max(1, Math.min(127, Math.round(e.velocity * 127)))
      raw.push({ t: Math.round(e.tick), d: [0x90 | midiCh, key, vel] })
      raw.push({ t: Math.round(e.tick + Math.max(1, e.length)), d: [0x80 | midiCh, key, 0] })
    }
    raw.sort((a, b) => a.t - b.t || (a.d[0] & 0xf0) - (b.d[0] & 0xf0))
    const name = ascii(ch.name)
    const data: number[] = [0, 0xff, 0x03, ...vlq(name.length), ...name]
    let last = 0
    for (const r of raw) { data.push(...vlq(r.t - last), ...r.d); last = r.t }
    data.push(0, 0xff, 0x2f, 0)
    tracks.push(data)
  })
  const out: number[] = [...ascii('MThd'), ...u32(6), 0, 1, (tracks.length >> 8) & 255, tracks.length & 255, (PPQ >> 8) & 255, PPQ & 255]
  for (const t of tracks) out.push(...ascii('MTrk'), ...u32(t.length), ...t)
  return new Uint8Array(out)
}
