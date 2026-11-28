import { actions, useStore } from '../store/store'
import { importAudioFiles } from '../lib/files'
import type { InstrumentKind } from '../types'
import { getEngine } from '../audio/bridge'

const GENERATORS: { kind: InstrumentKind; name: string; desc: string }[] = [
  { kind: 'synth', name: 'JL Synth', desc: '3-osc subtractive synth' },
  { kind: 'kick', name: 'JL Kick', desc: 'Synth kick drum' },
  { kind: 'snare', name: 'JL Snare', desc: 'Synth snare' },
  { kind: 'clap', name: 'JL Clap', desc: 'Synth clap' },
  { kind: 'hat', name: 'JL Hat', desc: 'Synth hi-hat' },
  { kind: 'tom', name: 'JL Tom', desc: 'Synth tom' },
  { kind: 'sampler', name: 'Sampler', desc: 'Play any audio file' }
]

export function Browser() {
  const project = useStore(s => s.project)
  const samplers = project.channels.filter(c => c.kind === 'sampler' && c.params.sampleId)
  return (
    <aside className="browser">
      <h3>Generators</h3>
      {GENERATORS.map(g => (
        <button key={g.kind} className="br-item" onClick={() => actions.addChannel(g.kind, g.name.replace(/^JL /, ''))} title={g.desc}>
          <span className="br-ico">♪</span>{g.name}
        </button>
      ))}
      <h3>Patterns <button className="mini" onClick={() => actions.addPattern()}>+</button></h3>
      {project.patterns.map(p => (
        <div key={p.id} className="br-item" draggable onDragStart={e => e.dataTransfer.setData('application/x-jl-pattern', p.id)}
          onClick={() => actions.selectPatternForPlaylist(p.id)} style={{ borderLeft: `3px solid ${p.color}` }}>{p.name}</div>
      ))}
      <h3>Audio <button className="mini" onClick={() => importAudioFiles(true)}>Import</button></h3>
      {samplers.length === 0 && <p className="hint">Import or drop audio files here, then drag them to the playlist.</p>}
      {samplers.map(c => (
        <div key={c.id} className="br-item" draggable title="Drag to playlist · click to preview"
          onDragStart={e => e.dataTransfer.setData('application/x-jl-channel', c.id)}
          onPointerDown={() => getEngine().noteOn(c.id, c.params.sampleRoot, 0.9)}
          onPointerUp={() => getEngine().noteOff(c.id, c.params.sampleRoot)}>
          <span className="br-ico">∿</span>{c.name}
        </div>
      ))}
      <h3>Automation</h3>
      <button className="br-item" onClick={() => actions.createAutomation({ type: 'tempo' }, 'Tempo', (project.bpm - 60) / 140)}>+ Tempo automation</button>
      <button className="br-item" onClick={() => actions.createAutomation({ type: 'mixer', track: 0, param: 'volume' }, 'Master volume', project.mixer[0].volume / 1.25)}>+ Master volume</button>
      {project.automations.map(a => <div key={a.id} className="br-item"><span className="br-ico">⟋</span>{a.name}</div>)}
    </aside>
  )
}
