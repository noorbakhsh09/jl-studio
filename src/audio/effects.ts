import type { Effect } from '../types'

export interface FxNode { input: GainNode; output: GainNode; update(fx: Effect, bpm: number): void; dispose(): void }

const dbToGain = (db: number) => Math.pow(10, db / 20)

function makeImpulse(ctx: BaseAudioContext, seconds: number, decay: number): AudioBuffer {
  const len = Math.max(1, Math.floor(ctx.sampleRate * seconds))
  const buf = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c)
    let seed = 1234567 + c * 7654321
    for (let i = 0; i < len; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      d[i] = ((seed / 0x7fffffff) * 2 - 1) * Math.pow(1 - i / len, decay)
    }
  }
  return buf
}

function distCurve(drive: number): Float32Array<ArrayBuffer> {
  const k = drive * 100
  const n = 1024
  const curve = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1
    curve[i] = ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x))
  }
  return curve
}

export function createEffect(ctx: BaseAudioContext, fx: Effect, bpm: number): FxNode {
  const input = ctx.createGain()
  const output = ctx.createGain()
  const dry = ctx.createGain()
  const wet = ctx.createGain()
  input.connect(dry).connect(output)
  wet.connect(output)
  const nodes: AudioNode[] = []
  const osc: OscillatorNode[] = []
  let apply: (p: Record<string, number>, bpm: number) => void = () => {}

  switch (fx.kind) {
    case 'eq': {
      const lo = ctx.createBiquadFilter(); lo.type = 'lowshelf'; lo.frequency.value = 200
      const mid = ctx.createBiquadFilter(); mid.type = 'peaking'; mid.Q.value = 1
      const hi = ctx.createBiquadFilter(); hi.type = 'highshelf'; hi.frequency.value = 5000
      input.connect(lo).connect(mid).connect(hi).connect(wet)
      nodes.push(lo, mid, hi)
      apply = p => { lo.gain.value = p.low * 15; mid.gain.value = p.mid * 15; mid.frequency.value = 150 * Math.pow(2, p.midFreq * 6); hi.gain.value = p.high * 15 }
      break
    }
    case 'compressor':
    case 'limiter': {
      const c = ctx.createDynamicsCompressor()
      const makeup = ctx.createGain()
      input.connect(c).connect(makeup).connect(wet)
      nodes.push(c, makeup)
      apply = p => {
        if (fx.kind === 'limiter') {
          c.threshold.value = 20 * Math.log10(Math.max(0.01, p.ceiling)); c.ratio.value = 20; c.knee.value = 0; c.attack.value = 0.002; c.release.value = 0.08; makeup.gain.value = 1
        } else {
          c.threshold.value = p.threshold * 60 - 60; c.ratio.value = 1 + p.ratio * 19; c.knee.value = 6
          c.attack.value = p.attack * 0.1; c.release.value = 0.01 + p.release; makeup.gain.value = dbToGain(p.makeup * 24)
        }
      }
      break
    }
    case 'reverb': {
      const conv = ctx.createConvolver()
      const damp = ctx.createBiquadFilter(); damp.type = 'lowpass'
      input.connect(conv).connect(damp).connect(wet)
      nodes.push(conv, damp)
      let key = ''
      apply = p => {
        const k = `${p.size.toFixed(2)}_${p.decay.toFixed(2)}`
        if (k !== key) { key = k; conv.buffer = makeImpulse(ctx, 0.3 + p.size * 4.5, 1 + (1 - p.decay) * 6) }
        damp.frequency.value = 1000 + (1 - p.damp) * 15000
      }
      break
    }
    case 'delay': {
      const d = ctx.createDelay(4)
      const fb = ctx.createGain()
      const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'
      input.connect(d).connect(tone).connect(wet)
      tone.connect(fb).connect(d)
      nodes.push(d, fb, tone)
      apply = (p, b) => { d.delayTime.value = Math.min(3.9, p.time * 4 * (60 / b)); fb.gain.value = Math.min(0.95, p.feedback); tone.frequency.value = 500 + p.tone * 12000 }
      break
    }
    case 'distortion': {
      const ws = ctx.createWaveShaper(); ws.oversample = '2x'
      const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'
      input.connect(ws).connect(tone).connect(wet)
      nodes.push(ws, tone)
      let last = -1
      apply = p => { if (p.drive !== last) { last = p.drive; ws.curve = distCurve(p.drive) } tone.frequency.value = 800 + p.tone * 15000 }
      break
    }
    case 'filter': {
      const f = ctx.createBiquadFilter()
      input.connect(f).connect(wet)
      nodes.push(f)
      apply = p => {
        f.type = (['lowpass', 'bandpass', 'highpass'] as const)[Math.min(2, Math.round(p.type * 2))]
        f.frequency.value = 20 * Math.pow(2, p.cutoff * 10); f.Q.value = 0.5 + p.resonance * 20
      }
      break
    }
    case 'chorus': {
      const d = ctx.createDelay(0.1)
      const lfo = ctx.createOscillator()
      const depth = ctx.createGain()
      lfo.connect(depth).connect(d.delayTime)
      d.delayTime.value = 0.015
      lfo.start()
      osc.push(lfo)
      input.connect(d).connect(wet)
      nodes.push(d, depth)
      apply = p => { lfo.frequency.value = 0.1 + p.rate * 5; depth.gain.value = p.depth * 0.006 }
      break
    }
  }

  const update = (f: Effect, b: number) => {
    apply(f.params, b)
    const fullWet = ['eq', 'compressor', 'limiter', 'distortion', 'filter'].includes(f.kind)
    if (!f.enabled) { dry.gain.value = 1; wet.gain.value = 0 }
    else if (fullWet) { dry.gain.value = 1 - f.mix; wet.gain.value = f.mix }
    else { dry.gain.value = 1; wet.gain.value = f.mix * 1.4 }
  }
  update(fx, bpm)
  return {
    input, output, update,
    dispose() {
      for (const o of osc) { try { o.stop() } catch { /* already stopped */ } }
      for (const n of [input, output, dry, wet, ...nodes, ...osc]) n.disconnect()
    }
  }
}
