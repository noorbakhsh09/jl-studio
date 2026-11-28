// Core data model. All time values are in ticks (PPQ ticks per quarter note).
export const PPQ = 96
export const TICKS_PER_STEP = PPQ / 4 // one 1/16 step
export const STEPS_PER_BAR = 16
export const TICKS_PER_BAR = PPQ * 4

export type InstrumentKind = 'synth' | 'kick' | 'snare' | 'hat' | 'clap' | 'tom' | 'sampler'
export type Waveform = 'sine' | 'square' | 'sawtooth' | 'triangle'

export interface OscParams { wave: Waveform; coarse: number; fine: number; level: number }

export interface InstrumentParams {
  osc: OscParams[]
  attack: number
  decay: number
  sustain: number
  release: number
  cutoff: number
  resonance: number
  filterEnv: number
  unisonDetune: number
  tone: number // generic tone param for drums
  decayDrum: number
  pitch: number // semitone offset
  sampleId?: string
  sampleRoot: number
}

export interface Channel {
  id: string
  name: string
  kind: InstrumentKind
  color: string
  volume: number // 0..1.25
  pan: number // -1..1
  mute: boolean
  solo: boolean
  mixerTrack: number // insert index (0 = master)
  params: InstrumentParams
}

export interface Note { id: string; key: number; start: number; length: number; velocity: number }

export interface Pattern {
  id: string
  name: string
  color: string
  lengthSteps: number
  steps: Record<string, number[]> // channelId -> velocities per step (0 = off)
  notes: Record<string, Note[]> // channelId -> piano roll notes
}

export type ClipKind = 'pattern' | 'audio' | 'automation'

export interface Clip {
  id: string
  kind: ClipKind
  refId: string // pattern id, sample id or automation id
  track: number
  start: number // ticks
  length: number // ticks
  offset: number // ticks into source
}

export interface PlaylistTrack { id: string; name: string; mute: boolean; color: string }

export type EffectKind = 'eq' | 'compressor' | 'reverb' | 'delay' | 'distortion' | 'filter' | 'chorus' | 'limiter'

export interface Effect { id: string; kind: EffectKind; enabled: boolean; mix: number; params: Record<string, number> }

export interface MixerTrack {
  id: string
  name: string
  volume: number
  pan: number
  mute: boolean
  solo: boolean
  effects: Effect[]
  route: number // index of destination insert; -1 for master output itself
}

export type AutomationTarget =
  | { type: 'channel'; channelId: string; param: 'volume' | 'pan' | 'cutoff' }
  | { type: 'mixer'; track: number; param: 'volume' | 'pan' }
  | { type: 'tempo' }

export interface AutomationPoint { tick: number; value: number } // value 0..1
export interface Automation { id: string; name: string; target: AutomationTarget; points: AutomationPoint[] }

export interface SampleRef { id: string; name: string; data: string } // base64 of original file bytes

export interface Project {
  version: number
  name: string
  bpm: number
  swing: number // 0..1
  masterVolume: number
  channels: Channel[]
  patterns: Pattern[]
  tracks: PlaylistTrack[]
  clips: Clip[]
  mixer: MixerTrack[]
  automations: Automation[]
  samples: SampleRef[]
  songLength: number // ticks, used for loop end in song mode (computed if 0)
}

export type PlayMode = 'pattern' | 'song'
