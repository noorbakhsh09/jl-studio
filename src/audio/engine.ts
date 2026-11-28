import type { Automation, Channel, Clip, Effect, MixerTrack, PlayMode, Project } from '../types'
import { PPQ, TICKS_PER_STEP } from '../types'
import { createEffect, type FxNode } from './effects'
import { playNote, type Voice } from './instruments'
import { automationValueAt, loopingPatternEvents, patternLengthTicks, secondsPerTick, songEnd, songEvents, type NoteEvent } from './timeline'

interface Strip {
  input: GainNode
  fx: FxNode[]
  fxKey: string
  pan: StereoPannerNode
  vol: GainNode
  analyser: AnalyserNode
  route: number
}
interface ChStrip { input: GainNode; pan: StereoPannerNode; vol: GainNode; target: number }

const faderGain = (v: number) => v * v * 1.25 // perceptual-ish curve, 0..~1.95

/** Holds the processing graph for a project on a given (realtime or offline) context. */
export class Graph {
  strips: Strip[] = []
  chans = new Map<string, ChStrip>()
  overrides = new Map<string, Partial<Record<'volume' | 'pan' | 'cutoff', number>>>()
  mixOverrides = new Map<number, Partial<Record<'volume' | 'pan', number>>>()
  constructor(public ctx: BaseAudioContext, public output: AudioNode) {}

  sync(project: Project) {
    const ctx = this.ctx
    const mixer = project.mixer
    const anySolo = mixer.some((m, i) => i > 0 && m.solo)
    // Mixer strips
    while (this.strips.length > mixer.length) this.disposeStrip(this.strips.pop()!)
    for (let i = 0; i < mixer.length; i++) {
      const m = mixer[i]
      let s = this.strips[i]
      if (!s) {
        const input = ctx.createGain(), pan = ctx.createStereoPanner(), vol = ctx.createGain(), analyser = ctx.createAnalyser()
        analyser.fftSize = 512
        pan.connect(vol).connect(analyser)
        s = { input, fx: [], fxKey: '\u0000init', pan, vol, analyser, route: -2 }
        this.strips[i] = s
      }
      const key = m.effects.map(e => e.id + e.kind).join('|')
      if (key !== s.fxKey) this.rebuildFx(s, m.effects, project.bpm)
      else m.effects.forEach((e, k) => s.fx[k].update(e, project.bpm))
      s.fxKey = key
      const mo = this.mixOverrides.get(i)
      const muted = m.mute || (anySolo && i > 0 && !m.solo && !mixer.some(o => o.solo && o.route === i))
      const volume = i === 0 ? m.volume * project.masterVolume / 0.8 : m.volume
      s.vol.gain.setTargetAtTime(muted ? 0 : faderGain(mo?.volume ?? volume), ctx.currentTime, 0.01)
      s.pan.pan.setTargetAtTime(mo?.pan ?? m.pan, ctx.currentTime, 0.01)
      const route = i === 0 ? -1 : Math.max(0, Math.min(mixer.length - 1, m.route === i ? 0 : m.route))
      if (route !== s.route) {
        s.analyser.disconnect()
        s.analyser.connect(route === -1 ? this.output : this.strips[route]?.input ?? this.strips[0].input)
        s.route = route
      }
    }
    // Channel strips
    const anyChSolo = project.channels.some(c => c.solo)
    const seen = new Set<string>()
    for (const c of project.channels) {
      seen.add(c.id)
      let cs = this.chans.get(c.id)
      if (!cs) {
        const input = ctx.createGain(), pan = ctx.createStereoPanner(), vol = ctx.createGain()
        input.connect(pan).connect(vol)
        cs = { input, pan, vol, target: -1 }
        this.chans.set(c.id, cs)
      }
      const o = this.overrides.get(c.id)
      const muted = c.mute || (anyChSolo && !c.solo)
      cs.vol.gain.setTargetAtTime(muted ? 0 : faderGain(o?.volume ?? c.volume), ctx.currentTime, 0.01)
      cs.pan.pan.setTargetAtTime(o?.pan ?? c.pan, ctx.currentTime, 0.01)
      const target = Math.max(0, Math.min(this.strips.length - 1, c.mixerTrack))
      if (target !== cs.target) { cs.vol.disconnect(); cs.vol.connect(this.strips[target].input); cs.target = target }
    }
    for (const [id, cs] of this.chans) if (!seen.has(id)) { cs.input.disconnect(); cs.vol.disconnect(); this.chans.delete(id) }
  }

  private rebuildFx(s: Strip, effects: Effect[], bpm: number) {
    s.input.disconnect()
    for (const f of s.fx) f.dispose()
    s.fx = effects.map(e => createEffect(this.ctx, e, bpm))
    let node: AudioNode = s.input
    for (const f of s.fx) { node.connect(f.input); node = f.output }
    node.connect(s.pan)
  }

  private disposeStrip(s: Strip) {
    for (const f of s.fx) f.dispose()
    for (const n of [s.input, s.pan, s.vol, s.analyser]) n.disconnect()
  }

  channelInput(id: string) { return this.chans.get(id)?.input }

  /** Apply automation clips at tick (used by scheduler). Returns tempo override if any. */
  applyAutomation(project: Project, tick: number, when: number, chById: Map<string, Channel>): number | null {
    let tempo: number | null = null
    const autos = new Map(project.automations.map(a => [a.id, a]))
    for (const clip of project.clips) {
      if (clip.kind !== 'automation' || tick < clip.start || tick >= clip.start + clip.length) continue
      if (project.tracks[clip.track]?.mute) continue
      const a = autos.get(clip.refId)
      if (!a) continue
      const v = automationValueAt(a, tick - clip.start + clip.offset)
      if (v == null) continue
      const t = a.target
      if (t.type === 'tempo') tempo = 60 + v * 140
      else if (t.type === 'channel') {
        const ov = this.overrides.get(t.channelId) ?? {}
        const cs = this.chans.get(t.channelId)
        if (t.param === 'volume') { ov.volume = v; cs?.vol.gain.setTargetAtTime(faderGain(v), when, 0.005) }
        else if (t.param === 'pan') { ov.pan = v * 2 - 1; cs?.pan.pan.setTargetAtTime(v * 2 - 1, when, 0.005) }
        else ov.cutoff = v
        this.overrides.set(t.channelId, ov)
        void chById
      } else {
        const ov = this.mixOverrides.get(t.track) ?? {}
        const s = this.strips[t.track]
        if (t.param === 'volume') { ov.volume = v; s?.vol.gain.setTargetAtTime(faderGain(v), when, 0.005) }
        else { ov.pan = v * 2 - 1; s?.pan.pan.setTargetAtTime(v * 2 - 1, when, 0.005) }
        this.mixOverrides.set(t.track, ov)
      }
    }
    return tempo
  }

  clearOverrides() { this.overrides.clear(); this.mixOverrides.clear() }

  /** Channel with automation overrides applied (cutoff). */
  effectiveChannel(c: Channel): Channel {
    const o = this.overrides.get(c.id)
    if (o?.cutoff == null) return c
    return { ...c, params: { ...c.params, cutoff: o.cutoff } }
  }
}

export const automationTargetLabel = (a: Automation, project: Project): string => {
  const t = a.target
  if (t.type === 'tempo') return 'Tempo'
  if (t.type === 'channel') return `${project.channels.find(c => c.id === t.channelId)?.name ?? '?'} ${t.param}`
  return `${project.mixer[t.track]?.name ?? '?'} ${t.param}`
}

/** Audio clip playback: sampler channel referenced by refId; plays the raw sample once. */
function startAudioClip(g: Graph, project: Project, clip: Clip, samples: Map<string, AudioBuffer>, when: number, offsetSec: number, durSec: number, gate: GainNode) {
  const ch = project.channels.find(c => c.id === clip.refId)
  const buf = ch?.params.sampleId ? samples.get(ch.params.sampleId) : undefined
  const dest = ch && g.channelInput(ch.id)
  if (!buf || !dest || offsetSec >= buf.duration) return
  const src = g.ctx.createBufferSource()
  src.buffer = buf
  src.connect(gate).connect(dest)
  src.start(when, Math.max(0, offsetSec), Math.max(0.001, durSec))
}

export interface Transport { playing: boolean; tick: number }

export class Engine {
  ctx: AudioContext
  graph: Graph
  master: GainNode
  project!: Project
  samples = new Map<string, AudioBuffer>()
  mode: PlayMode = 'pattern'
  patternId = ''
  playing = false
  metronome = false
  loopRange: [number, number] | null = null
  private timer: number | null = null
  private cursorTick = 0
  private cursorTime = 0
  private anchors: { time: number; tick: number; spt: number }[] = []
  private gates = new Set<GainNode>()
  private held = new Map<string, Voice | null>()
  private bpmOverride: number | null = null
  private justJumped = true

  constructor() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' })
    this.master = this.ctx.createGain()
    this.master.connect(this.ctx.destination)
    this.graph = new Graph(this.ctx, this.master)
  }

  setProject(p: Project) { this.project = p; this.graph.sync(p) }

  async loadSample(id: string, bytes: ArrayBuffer) {
    const buf = await this.ctx.decodeAudioData(bytes.slice(0))
    this.samples.set(id, buf)
    return buf
  }

  get bpm() { return this.bpmOverride ?? this.project.bpm }

  private range(): [number, number] {
    if (this.mode === 'pattern') {
      const p = this.project.patterns.find(x => x.id === this.patternId) ?? this.project.patterns[0]
      return [0, p ? patternLengthTicks(p) : PPQ * 4]
    }
    return this.loopRange ?? [0, songEnd(this.project)]
  }

  play(fromTick = 0) {
    if (this.playing) this.stop()
    void this.ctx.resume()
    this.playing = true
    const [, end] = this.range()
    this.cursorTick = fromTick >= end ? this.range()[0] : fromTick
    this.cursorTime = this.ctx.currentTime + 0.05
    this.anchors = [{ time: this.cursorTime, tick: this.cursorTick, spt: secondsPerTick(this.bpm) }]
    this.justJumped = true
    this.graph.clearOverrides()
    this.timer = window.setInterval(() => this.schedule(), 20)
    this.schedule()
  }

  stop() {
    this.playing = false
    if (this.timer != null) clearInterval(this.timer)
    this.timer = null
    const now = this.ctx.currentTime
    for (const g of this.gates) { g.gain.cancelScheduledValues(now); g.gain.setTargetAtTime(0, now, 0.01); setTimeout(() => g.disconnect(), 120) }
    this.gates.clear()
    this.bpmOverride = null
    this.graph.clearOverrides()
    this.graph.sync(this.project)
  }

  /** Current playhead tick (UI). */
  position(): number {
    if (!this.playing) return 0
    const now = this.ctx.currentTime
    let a = this.anchors[0]
    for (const x of this.anchors) if (x.time <= now) a = x
    return Math.max(a.tick, a.tick + (now - a.time) / a.spt)
  }

  private schedule() {
    const horizon = this.ctx.currentTime + 0.12
    let guard = 0
    while (this.cursorTime < horizon && guard++ < 64) {
      const [loopStart, loopEnd] = this.range()
      if (this.cursorTick >= loopEnd || this.cursorTick < loopStart - 1e-6 && this.mode === 'pattern') { this.cursorTick = loopStart; this.justJumped = true }
      if (this.mode === 'song') {
        const t = this.graph.applyAutomation(this.project, this.cursorTick, this.cursorTime, new Map())
        this.bpmOverride = t
      }
      const spt = secondsPerTick(this.bpm)
      const chunkEnd = Math.min(loopEnd, this.cursorTick + TICKS_PER_STEP)
      this.anchors.push({ time: this.cursorTime, tick: this.cursorTick, spt })
      if (this.anchors.length > 64) this.anchors.splice(0, this.anchors.length - 64)
      const events = this.mode === 'pattern'
        ? loopingPatternEvents(this.project.patterns.find(x => x.id === this.patternId) ?? this.project.patterns[0], this.project.channels, this.cursorTick, chunkEnd, this.project.swing)
        : songEvents(this.project, this.cursorTick, chunkEnd)
      for (const e of events) this.trigger(e, this.cursorTime + (e.tick - this.cursorTick) * spt, spt)
      if (this.mode === 'song') this.scheduleAudioClips(this.cursorTick, chunkEnd, spt)
      if (this.metronome) {
        const first = Math.ceil(this.cursorTick / PPQ) * PPQ
        for (let b = first; b < chunkEnd; b += PPQ) this.click(this.cursorTime + (b - this.cursorTick) * spt, b % (PPQ * 4) === 0)
      }
      this.justJumped = false
      this.cursorTime += (chunkEnd - this.cursorTick) * spt
      this.cursorTick = chunkEnd
    }
  }

  private scheduleAudioClips(from: number, to: number, spt: number) {
    for (const clip of this.project.clips) {
      if (clip.kind !== 'audio' || this.project.tracks[clip.track]?.mute) continue
      const end = clip.start + clip.length
      const startsHere = clip.start >= from && clip.start < to
      const resumes = this.justJumped && clip.start < from && end > from
      if (!startsHere && !resumes) continue
      const s = Math.max(clip.start, from)
      const when = this.cursorTime + (s - from) * spt
      const gate = this.ctx.createGain()
      this.gates.add(gate)
      startAudioClip(this.graph, this.project, clip, this.samples, when, (s - clip.start + clip.offset) * spt, (end - s) * spt, gate)
    }
  }

  private trigger(e: NoteEvent, when: number, spt: number) {
    const ch = this.project.channels.find(c => c.id === e.channelId)
    const dest = ch && this.graph.channelInput(ch.id)
    if (!ch || !dest) return
    const gate = this.ctx.createGain()
    gate.connect(dest)
    this.gates.add(gate)
    const v = playNote(this.ctx, this.graph.effectiveChannel(ch), gate, e.key, e.velocity, when, e.length * spt, this.samples)
    const off = when + e.length * spt
    v?.stop(off)
    const life = Math.max(0, off - this.ctx.currentTime) * 1000 + (ch.params.release * 1500) + 2500
    setTimeout(() => { this.gates.delete(gate); gate.disconnect() }, life)
  }

  private click(when: number, accent: boolean) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain()
    o.frequency.value = accent ? 1760 : 1320
    g.gain.setValueAtTime(0.25, when); g.gain.exponentialRampToValueAtTime(0.001, when + 0.05)
    o.connect(g).connect(this.master); o.start(when); o.stop(when + 0.06)
  }

  /** Live preview (keyboard, MIDI, piano roll click). */
  noteOn(channelId: string, key: number, velocity = 0.8) {
    void this.ctx.resume()
    const id = `${channelId}:${key}`
    this.noteOff(channelId, key)
    const ch = this.project.channels.find(c => c.id === channelId)
    const dest = ch && this.graph.channelInput(ch.id)
    if (!ch || !dest) return
    this.held.set(id, playNote(this.ctx, ch, dest, key, velocity, this.ctx.currentTime + 0.005, 10, this.samples))
  }
  noteOff(channelId: string, key: number) {
    const id = `${channelId}:${key}`
    if (!this.held.has(id)) return
    this.held.get(id)?.stop(this.ctx.currentTime)
    this.held.delete(id)
  }

  meter(i: number): number {
    const s = this.graph.strips[i]
    if (!s) return 0
    const d = new Float32Array(s.analyser.fftSize)
    s.analyser.getFloatTimeDomainData(d)
    let peak = 0
    for (let k = 0; k < d.length; k++) { const a = Math.abs(d[k]); if (a > peak) peak = a }
    return peak
  }
}

/** Render the whole song (or a pattern) offline. Returns stereo channel data. */
export async function renderOffline(project: Project, samples: Map<string, AudioBuffer>, opts: { mode: PlayMode; patternId?: string; sampleRate?: number; tail?: number }): Promise<AudioBuffer> {
  const sr = opts.sampleRate ?? 44100
  const spt = secondsPerTick(project.bpm)
  const pattern = project.patterns.find(p => p.id === opts.patternId) ?? project.patterns[0]
  const endTick = opts.mode === 'song' ? songEnd(project) : patternLengthTicks(pattern)
  const tail = opts.tail ?? 2
  // Tempo automation is approximated by the base tempo for offline length calculation.
  const length = Math.ceil((endTick * spt + tail) * sr)
  const ctx = new OfflineAudioContext(2, length, sr)
  const g = new Graph(ctx, ctx.destination)
  g.sync(project)
  // Automation at 1/16 resolution.
  if (opts.mode === 'song') for (let t = 0; t < endTick; t += TICKS_PER_STEP) g.applyAutomation(project, t, t * spt, new Map())
  const events = opts.mode === 'song' ? songEvents(project, 0, endTick) : loopingPatternEvents(pattern, project.channels, 0, endTick, project.swing)
  for (const e of events) {
    const ch = project.channels.find(c => c.id === e.channelId)
    const dest = ch && g.channelInput(ch.id)
    if (!ch || !dest) continue
    playNote(ctx, ch, dest, e.key, e.velocity, e.tick * spt, e.length * spt, samples)?.stop(e.tick * spt + e.length * spt)
  }
  if (opts.mode === 'song') for (const clip of project.clips) {
    if (clip.kind !== 'audio' || project.tracks[clip.track]?.mute) continue
    startAudioClip(g, project, clip, samples, clip.start * spt, clip.offset * spt, clip.length * spt, ctx.createGain())
  }
  return ctx.startRendering()
}

export type { MixerTrack }
