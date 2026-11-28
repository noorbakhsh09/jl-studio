import type { Channel, InstrumentKind, InstrumentParams, MixerTrack, Pattern, Project, PlaylistTrack, Effect, EffectKind } from '../types'
import { TICKS_PER_BAR } from '../types'
import { uid } from './id'

export const COLORS = ['#ff8a3d', '#ffc23d', '#7bd85a', '#3dd6c2', '#3d9bff', '#8f6bff', '#e05aff', '#ff5a7a']
export const colorAt = (i: number) => COLORS[((i % COLORS.length) + COLORS.length) % COLORS.length]

export function defaultParams(kind: InstrumentKind): InstrumentParams {
  const base: InstrumentParams = {
    osc: [
      { wave: 'sawtooth', coarse: 0, fine: 0, level: 0.7 },
      { wave: 'square', coarse: -12, fine: 7, level: 0.35 },
      { wave: 'sine', coarse: 0, fine: 0, level: 0 }
    ],
    attack: 0.005, decay: 0.25, sustain: 0.6, release: 0.25,
    cutoff: 0.7, resonance: 0.15, filterEnv: 0.3, unisonDetune: 0.1,
    tone: 0.5, decayDrum: 0.5, pitch: 0, sampleRoot: 60
  }
  if (kind === 'synth') return base
  return { ...base, osc: base.osc.map(o => ({ ...o })) }
}

const DRUM_NAMES: Record<InstrumentKind, string> = {
  kick: 'Kick', snare: 'Snare', hat: 'Hi-Hat', clap: 'Clap', tom: 'Tom', synth: 'Synth', sampler: 'Sampler'
}

export function makeChannel(kind: InstrumentKind, index: number, name?: string, mixerTrack = 0): Channel {
  return {
    id: uid('ch'), name: name ?? DRUM_NAMES[kind], kind, color: colorAt(index),
    volume: 0.8, pan: 0, mute: false, solo: false, mixerTrack, params: defaultParams(kind)
  }
}

export function makePattern(index: number, channels: Channel[]): Pattern {
  const steps: Record<string, number[]> = {}
  const notes: Record<string, never[]> = {}
  for (const c of channels) { steps[c.id] = new Array(16).fill(0); notes[c.id] = [] }
  return { id: uid('pat'), name: `Pattern ${index + 1}`, color: colorAt(index + 3), lengthSteps: 16, steps, notes }
}

export function defaultEffectParams(kind: EffectKind): Record<string, number> {
  switch (kind) {
    case 'eq': return { low: 0, mid: 0, high: 0, midFreq: 0.5 }
    case 'compressor': return { threshold: 0.6, ratio: 0.3, attack: 0.1, release: 0.3, makeup: 0.2 }
    case 'reverb': return { size: 0.5, decay: 0.5, damp: 0.5 }
    case 'delay': return { time: 0.375, feedback: 0.4, tone: 0.6 }
    case 'distortion': return { drive: 0.4, tone: 0.6 }
    case 'filter': return { cutoff: 0.6, resonance: 0.2, type: 0 }
    case 'chorus': return { rate: 0.3, depth: 0.5 }
    case 'limiter': return { ceiling: 0.9 }
  }
}

export function makeEffect(kind: EffectKind): Effect {
  return { id: uid('fx'), kind, enabled: true, mix: kind === 'reverb' || kind === 'delay' || kind === 'chorus' ? 0.3 : 1, params: defaultEffectParams(kind) }
}

export const MIXER_INSERTS = 16

export function makeMixer(): MixerTrack[] {
  const tracks: MixerTrack[] = [{ id: uid('mx'), name: 'Master', volume: 0.8, pan: 0, mute: false, solo: false, effects: [makeEffect('limiter')], route: -1 }]
  for (let i = 1; i <= MIXER_INSERTS; i++) tracks.push({ id: uid('mx'), name: `Insert ${i}`, volume: 0.8, pan: 0, mute: false, solo: false, effects: [], route: 0 })
  return tracks
}

export function makeTracks(n = 12): PlaylistTrack[] {
  return Array.from({ length: n }, (_, i) => ({ id: uid('trk'), name: `Track ${i + 1}`, mute: false, color: '#4a5560' }))
}

/** A small demo project so the app is not empty on first launch. */
export function demoProject(): Project {
  const channels = [
    makeChannel('kick', 0, 'Kick', 1),
    makeChannel('clap', 1, 'Clap', 2),
    makeChannel('hat', 2, 'Hi-Hat', 3),
    makeChannel('snare', 3, 'Snare', 2),
    makeChannel('synth', 4, 'Bass Synth', 4),
    makeChannel('synth', 5, 'Lead Synth', 5)
  ]
  const [kick, clap, hat, , bass, lead] = channels
  bass.params.osc[0].wave = 'sawtooth'; bass.params.osc[1].level = 0.5; bass.params.cutoff = 0.35; bass.params.release = 0.1
  lead.params.osc[0].wave = 'square'; lead.params.osc[1] = { wave: 'sawtooth', coarse: 0, fine: 12, level: 0.5 }; lead.params.cutoff = 0.6; lead.volume = 0.55

  const beat = makePattern(0, channels)
  beat.name = 'Beat'
  ;[0, 4, 8, 12].forEach(s => (beat.steps[kick.id][s] = 100))
  ;[4, 12].forEach(s => (beat.steps[clap.id][s] = 90))
  for (let s = 0; s < 16; s++) beat.steps[hat.id][s] = s % 2 === 0 ? 70 : 40

  const melody = makePattern(1, channels)
  melody.name = 'Bassline'
  melody.lengthSteps = 64
  for (const c of channels) melody.steps[c.id] = new Array(64).fill(0)
  const bassKeys = [36, 36, 39, 41, 43, 41, 39, 34]
  bassKeys.forEach((k, i) => melody.notes[bass.id].push({ id: uid('n'), key: k, start: i * 48, length: 40, velocity: 100 } as never))
  const leadKeys = [72, 75, 77, 79, 77, 75, 72, 70]
  leadKeys.forEach((k, i) => melody.notes[lead.id].push({ id: uid('n'), key: k, start: i * 48 + 24, length: 20, velocity: 80 } as never))

  const tracks = makeTracks()
  const mixer = makeMixer()
  mixer[1].name = 'Kick'; mixer[2].name = 'Clap/Snare'; mixer[3].name = 'Hats'; mixer[4].name = 'Bass'; mixer[5].name = 'Lead'
  mixer[5].effects.push(makeEffect('delay'), makeEffect('reverb'))
  mixer[4].effects.push(makeEffect('compressor'))

  const clips = []
  for (let b = 0; b < 8; b++) clips.push({ id: uid('clip'), kind: 'pattern' as const, refId: beat.id, track: 0, start: b * TICKS_PER_BAR, length: TICKS_PER_BAR, offset: 0 })
  for (let b = 0; b < 8; b += 4) clips.push({ id: uid('clip'), kind: 'pattern' as const, refId: melody.id, track: 1, start: b * TICKS_PER_BAR, length: TICKS_PER_BAR * 4, offset: 0 })

  return {
    version: 1, name: 'Untitled', bpm: 128, swing: 0, masterVolume: 0.8,
    channels, patterns: [beat, melody], tracks, clips, mixer, automations: [], samples: [], songLength: 0
  }
}

export function emptyProject(): Project {
  const channels = [makeChannel('kick', 0, 'Kick', 1), makeChannel('clap', 1, 'Clap', 2), makeChannel('hat', 2, 'Hi-Hat', 3), makeChannel('snare', 3, 'Snare', 2)]
  return {
    version: 1, name: 'Untitled', bpm: 130, swing: 0, masterVolume: 0.8,
    channels, patterns: [makePattern(0, channels)], tracks: makeTracks(), clips: [], mixer: makeMixer(), automations: [], samples: [], songLength: 0
  }
}
