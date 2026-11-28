import type { Channel } from '../types'
import { midiToFreq } from './timeline'

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>()
function noise(ctx: BaseAudioContext): AudioBuffer {
  let b = noiseCache.get(ctx)
  if (!b) {
    b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const d = b.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    noiseCache.set(ctx, b)
  }
  return b
}

export interface Voice { stop(at: number): void }

/** Exponential-ish envelope helper that is safe for zero targets. */
function env(p: AudioParam, t: number, attack: number, peak: number, decay: number, sustain: number) {
  p.cancelScheduledValues(t)
  p.setValueAtTime(0, t)
  p.linearRampToValueAtTime(peak, t + Math.max(0.001, attack))
  p.setTargetAtTime(peak * sustain, t + attack, Math.max(0.001, decay) / 3)
}

function noiseSource(ctx: BaseAudioContext, t: number, dur: number): AudioBufferSourceNode {
  const s = ctx.createBufferSource()
  s.buffer = noise(ctx)
  s.loop = true
  s.start(t, Math.random() * 0.5)
  s.stop(t + dur + 0.05)
  return s
}

/**
 * Plays a note. Returns a Voice whose stop() schedules the release.
 * `dest` is the channel strip input. `length` is in seconds (gate time).
 */
export function playNote(ctx: BaseAudioContext, ch: Channel, dest: AudioNode, key: number, velocity: number, t: number, length: number, samples: Map<string, AudioBuffer>): Voice | null {
  const p = ch.params
  const vel = Math.max(0, Math.min(1, velocity))
  const semis = key - 60 + p.pitch
  const ratio = Math.pow(2, semis / 12)
  const out = ctx.createGain()
  out.connect(dest)
  const cleanupAt = (when: number) => setTimeoutSafe(ctx, when, () => out.disconnect())

  switch (ch.kind) {
    case 'synth': {
      const f = ctx.createBiquadFilter()
      f.type = 'lowpass'
      const baseCut = 40 * Math.pow(2, p.cutoff * 9)
      f.Q.value = p.resonance * 18
      f.frequency.setValueAtTime(baseCut, t)
      const envTop = Math.min(20000, baseCut * Math.pow(2, p.filterEnv * 5))
      f.frequency.linearRampToValueAtTime(envTop, t + Math.max(0.002, p.attack))
      f.frequency.setTargetAtTime(baseCut, t + p.attack, Math.max(0.01, p.decay) / 2)
      const amp = ctx.createGain()
      env(amp.gain, t, p.attack, vel * 0.5, p.decay, p.sustain)
      f.connect(amp).connect(out)
      const freq = midiToFreq(key + p.pitch)
      const oscs: OscillatorNode[] = []
      for (const o of p.osc) {
        if (o.level <= 0) continue
        const unison = p.unisonDetune > 0 ? [-1, 1] : [0]
        for (const u of unison) {
          const osc = ctx.createOscillator()
          osc.type = o.wave
          osc.frequency.value = freq * Math.pow(2, o.coarse / 12)
          osc.detune.value = o.fine + u * p.unisonDetune * 25
          const g = ctx.createGain()
          g.gain.value = o.level / unison.length
          osc.connect(g).connect(f)
          osc.start(t)
          oscs.push(osc)
        }
      }
      return {
        stop(at) {
          const end = Math.max(at, t + 0.005)
          amp.gain.cancelScheduledValues(end)
          amp.gain.setTargetAtTime(0, end, Math.max(0.005, p.release) / 4)
          const off = end + p.release * 1.5 + 0.05
          for (const o of oscs) o.stop(off)
          cleanupAt(off)
        }
      }
    }
    case 'kick': {
      const osc = ctx.createOscillator()
      const amp = ctx.createGain()
      const dec = 0.15 + p.decayDrum * 0.8
      const top = 160 * ratio * (0.6 + p.tone)
      osc.frequency.setValueAtTime(top, t)
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, 45 * ratio), t + 0.08)
      amp.gain.setValueAtTime(vel, t)
      amp.gain.exponentialRampToValueAtTime(0.001, t + dec)
      osc.connect(amp).connect(out)
      // click transient
      const click = ctx.createOscillator()
      const cg = ctx.createGain()
      click.type = 'square'; click.frequency.value = 1500
      cg.gain.setValueAtTime(vel * 0.15 * p.tone, t)
      cg.gain.exponentialRampToValueAtTime(0.001, t + 0.01)
      click.connect(cg).connect(out)
      osc.start(t); osc.stop(t + dec + 0.05); click.start(t); click.stop(t + 0.02)
      cleanupAt(t + dec + 0.1)
      return null
    }
    case 'snare': {
      const dec = 0.08 + p.decayDrum * 0.35
      const n = noiseSource(ctx, t, dec)
      const bp = ctx.createBiquadFilter(); bp.type = 'highpass'; bp.frequency.value = 1200 + p.tone * 3000
      const ng = ctx.createGain()
      ng.gain.setValueAtTime(vel * 0.7, t); ng.gain.exponentialRampToValueAtTime(0.001, t + dec)
      n.connect(bp).connect(ng).connect(out)
      const osc = ctx.createOscillator(); osc.type = 'triangle'
      osc.frequency.setValueAtTime(220 * ratio, t); osc.frequency.exponentialRampToValueAtTime(120 * ratio, t + 0.05)
      const og = ctx.createGain()
      og.gain.setValueAtTime(vel * 0.6, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.12)
      osc.connect(og).connect(out); osc.start(t); osc.stop(t + 0.15)
      cleanupAt(t + dec + 0.1)
      return null
    }
    case 'hat': {
      const dec = 0.02 + p.decayDrum * 0.4
      const n = noiseSource(ctx, t, dec)
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = (5000 + p.tone * 5000) * Math.min(2, ratio)
      const g = ctx.createGain()
      g.gain.setValueAtTime(vel * 0.45, t); g.gain.exponentialRampToValueAtTime(0.001, t + dec)
      n.connect(hp).connect(g).connect(out)
      cleanupAt(t + dec + 0.1)
      return null
    }
    case 'clap': {
      const dec = 0.1 + p.decayDrum * 0.4
      const n = noiseSource(ctx, t, dec + 0.04)
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = (900 + p.tone * 1500) * ratio; bp.Q.value = 1.2
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, t)
      for (let i = 0; i < 3; i++) {
        const s = t + i * 0.011
        g.gain.setValueAtTime(vel * 0.9, s)
        g.gain.exponentialRampToValueAtTime(0.05, s + 0.009)
      }
      g.gain.setValueAtTime(vel * 0.8, t + 0.033)
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.033 + dec)
      n.connect(bp).connect(g).connect(out)
      cleanupAt(t + dec + 0.15)
      return null
    }
    case 'tom': {
      const dec = 0.15 + p.decayDrum * 0.6
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      const f0 = (110 + p.tone * 120) * ratio
      osc.frequency.setValueAtTime(f0 * 1.6, t); osc.frequency.exponentialRampToValueAtTime(f0, t + 0.06)
      g.gain.setValueAtTime(vel * 0.8, t); g.gain.exponentialRampToValueAtTime(0.001, t + dec)
      osc.connect(g).connect(out); osc.start(t); osc.stop(t + dec + 0.05)
      cleanupAt(t + dec + 0.1)
      return null
    }
    case 'sampler': {
      const buf = p.sampleId ? samples.get(p.sampleId) : undefined
      if (!buf) { out.disconnect(); return null }
      const src = ctx.createBufferSource()
      src.buffer = buf
      src.playbackRate.value = Math.pow(2, (key - p.sampleRoot + p.pitch) / 12)
      const amp = ctx.createGain()
      amp.gain.setValueAtTime(0, t)
      amp.gain.linearRampToValueAtTime(vel, t + Math.max(0.001, p.attack))
      src.connect(amp).connect(out)
      src.start(t)
      const natural = t + buf.duration / src.playbackRate.value
      return {
        stop(at) {
          const end = Math.max(at, t + 0.005)
          amp.gain.cancelScheduledValues(end)
          amp.gain.setTargetAtTime(0, end, Math.max(0.005, p.release) / 4)
          const off = Math.min(natural, end + p.release * 1.5 + 0.05)
          try { src.stop(off) } catch { /* noop */ }
          cleanupAt(Math.max(off, t) + 0.05)
        }
      }
    }
  }
  void length
  return null
}

/** Disconnect nodes after audio time `when` (realtime contexts only, offline graphs are thrown away). */
function setTimeoutSafe(ctx: BaseAudioContext, when: number, fn: () => void) {
  if (typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext) return
  const ms = Math.max(0, (when - ctx.currentTime) * 1000 + 50)
  setTimeout(fn, ms)
}
