import { actions, useStore } from '../store/store'
import { Knob } from './Knob'
import type { Waveform } from '../types'
import { keyName } from '../audio/timeline'
import { importAudioFiles } from '../lib/files'

const WAVES: Waveform[] = ['sine', 'triangle', 'sawtooth', 'square']

export function ChannelSettings({ id, onClose }: { id: string; onClose: () => void }) {
  const ch = useStore(s => s.project.channels.find(c => c.id === id))
  const samples = useStore(s => s.project.samples)
  if (!ch) return null
  const p = ch.params
  const up = (fn: Parameters<typeof actions.updateChannel>[1], key: string) => actions.updateChannel(id, fn, key + id)
  const drum = ['kick', 'snare', 'clap', 'hat', 'tom'].includes(ch.kind)
  return (
    <div className="modal-bg" onPointerDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal chs">
        <header>
          <input value={ch.name} onChange={e => actions.updateChannel(id, c => { c.name = e.target.value }, 'name' + id)} />
          <span className="tag">{ch.kind}</span>
          <input type="color" value={ch.color} onChange={e => actions.updateChannel(id, c => { c.color = e.target.value }, 'color' + id)} />
          <button onClick={onClose}>×</button>
        </header>
        <div className="chs-row">
          <Knob label="Volume" value={ch.volume} max={1.25} defaultValue={0.8} onChange={v => up(c => { c.volume = v }, 'v')} />
          <Knob label="Pan" value={ch.pan} min={-1} max={1} bipolar onChange={v => up(c => { c.pan = v }, 'p')} />
          <Knob label="Pitch" value={p.pitch} min={-24} max={24} bipolar format={v => `${Math.round(v)} st`} onChange={v => up(c => { c.params.pitch = Math.round(v) }, 'pi')} />
          <label className="field">Mixer
            <select value={ch.mixerTrack} onChange={e => actions.updateChannel(id, c => { c.mixerTrack = Number(e.target.value) })}>
              {useStore.getState().project.mixer.map((m, i) => <option key={m.id} value={i}>{i === 0 ? 'Master' : `${i} ${m.name}`}</option>)}
            </select>
          </label>
        </div>
        {ch.kind === 'synth' && (
          <>
            <h4>Oscillators</h4>
            {p.osc.map((o, i) => (
              <div className="chs-row" key={i}>
                <span className="osc-n">OSC {i + 1}</span>
                <div className="waves">
                  {WAVES.map(w => <button key={w} className={o.wave === w ? 'on' : ''} onClick={() => up(c => { c.params.osc[i].wave = w }, 'w')}>{w.slice(0, 3)}</button>)}
                </div>
                <Knob label="Level" value={o.level} onChange={v => up(c => { c.params.osc[i].level = v }, 'l' + i)} />
                <Knob label="Coarse" value={o.coarse} min={-24} max={24} bipolar format={v => `${Math.round(v)}`} onChange={v => up(c => { c.params.osc[i].coarse = Math.round(v) }, 'c' + i)} />
                <Knob label="Fine" value={o.fine} min={-100} max={100} bipolar format={v => `${Math.round(v)}c`} onChange={v => up(c => { c.params.osc[i].fine = Math.round(v) }, 'f' + i)} />
              </div>
            ))}
            <h4>Filter & Unison</h4>
            <div className="chs-row">
              <Knob label="Cutoff" value={p.cutoff} onChange={v => up(c => { c.params.cutoff = v }, 'cut')} />
              <Knob label="Reso" value={p.resonance} onChange={v => up(c => { c.params.resonance = v }, 'res')} />
              <Knob label="Env amt" value={p.filterEnv} onChange={v => up(c => { c.params.filterEnv = v }, 'fe')} />
              <Knob label="Unison" value={p.unisonDetune} onChange={v => up(c => { c.params.unisonDetune = v }, 'un')} />
            </div>
          </>
        )}
        {drum && (
          <>
            <h4>Drum</h4>
            <div className="chs-row">
              <Knob label="Tone" value={p.tone} onChange={v => up(c => { c.params.tone = v }, 'tone')} />
              <Knob label="Decay" value={p.decayDrum} onChange={v => up(c => { c.params.decayDrum = v }, 'dd')} />
            </div>
          </>
        )}
        {ch.kind === 'sampler' && (
          <>
            <h4>Sample</h4>
            <div className="chs-row">
              <select value={p.sampleId ?? ''} onChange={e => up(c => { c.params.sampleId = e.target.value || undefined }, 'smp')}>
                <option value="">(none)</option>
                {samples.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <button onClick={async () => { const ids = await importAudioFiles(false); if (ids[0]) up(c => { c.params.sampleId = ids[0] }, 'smp') }}>Load…</button>
              <Knob label={`Root ${keyName(p.sampleRoot)}`} value={p.sampleRoot} min={24} max={96} format={v => keyName(Math.round(v))} onChange={v => up(c => { c.params.sampleRoot = Math.round(v) }, 'root')} />
            </div>
          </>
        )}
        {(ch.kind === 'synth' || ch.kind === 'sampler') && (
          <>
            <h4>Envelope</h4>
            <div className="chs-row">
              <Knob label="Attack" value={p.attack} max={2} format={v => `${(v * 1000).toFixed(0)}ms`} onChange={v => up(c => { c.params.attack = v }, 'a')} />
              {ch.kind === 'synth' && <Knob label="Decay" value={p.decay} max={2} format={v => `${(v * 1000).toFixed(0)}ms`} onChange={v => up(c => { c.params.decay = v }, 'd')} />}
              {ch.kind === 'synth' && <Knob label="Sustain" value={p.sustain} onChange={v => up(c => { c.params.sustain = v }, 's')} />}
              <Knob label="Release" value={p.release} max={3} format={v => `${(v * 1000).toFixed(0)}ms`} onChange={v => up(c => { c.params.release = v }, 'r')} />
            </div>
          </>
        )}
      </div>
    </div>
  )
}
