import { useEffect, useRef, useState } from 'react'
import { actions, useStore } from '../store/store'
import { Knob } from './Knob'
import { Window } from './Window'
import { getEngine } from '../audio/bridge'
import { usePlayhead } from './usePlayhead'
import { TICKS_PER_STEP } from '../types'
import type { InstrumentKind } from '../types'
import { patternLengthTicks } from '../audio/timeline'
import { ChannelSettings } from './ChannelSettings'

const KINDS: InstrumentKind[] = ['synth', 'kick', 'snare', 'clap', 'hat', 'tom', 'sampler']

export function ChannelRack() {
  const project = useStore(s => s.project)
  const patId = useStore(s => s.ui.selectedPattern)
  const sel = useStore(s => s.ui.selectedChannel)
  const playMode = useStore(s => s.ui.playMode)
  const setUI = useStore(s => s.setUI)
  const pat = project.patterns.find(p => p.id === patId) ?? project.patterns[0]
  const [settingsFor, setSettingsFor] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; ch: string } | null>(null)
  const paint = useRef<{ value: number; key: string } | null>(null)
  const tick = usePlayhead()
  const curStep = playMode === 'pattern' && tick >= 0 ? Math.floor((tick % patternLengthTicks(pat)) / TICKS_PER_STEP) : -1

  useEffect(() => {
    const up = () => (paint.current = null)
    window.addEventListener('pointerup', up)
    return () => window.removeEventListener('pointerup', up)
  }, [])

  const toolbar = (
    <>
      <select value={pat.id} onChange={e => setUI(u => { u.selectedPattern = e.target.value })} title="Pattern">
        {project.patterns.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <button onClick={() => actions.addPattern()} title="New pattern">+</button>
      <button onClick={() => actions.clonePattern(pat.id)} title="Clone pattern">⧉</button>
      <button onClick={() => { const n = prompt('Pattern name', pat.name); if (n) actions.renamePattern(pat.id, n) }} title="Rename pattern">✎</button>
      <button onClick={() => actions.removePattern(pat.id)} title="Delete pattern" disabled={project.patterns.length < 2}>🗑</button>
      <label className="tb-label">Steps
        <select value={pat.lengthSteps} onChange={e => actions.setPatternLength(pat.id, Number(e.target.value))}>
          {[8, 12, 16, 24, 32, 48, 64].map(n => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      <label className="tb-label">Swing
        <Knob value={project.swing} onChange={actions.setSwing} size={22} />
      </label>
    </>
  )

  return (
    <Window id="channelRack" title={`Channel rack — ${pat.name}`} toolbar={toolbar}>
      <div className="rack" onContextMenu={e => e.preventDefault()}>
        {project.channels.map(ch => {
          const steps = pat.steps[ch.id] ?? []
          const hasNotes = (pat.notes[ch.id]?.length ?? 0) > 0
          return (
            <div key={ch.id} className={`rack-row ${sel === ch.id ? 'sel' : ''}`}>
              <button className={`led ${ch.mute ? '' : 'on'}`} title="Mute (right-click: solo)"
                onClick={() => actions.updateChannel(ch.id, c => { c.mute = !c.mute })}
                onContextMenu={() => actions.toggleSolo(ch.id)} style={ch.solo ? { boxShadow: '0 0 0 2px var(--accent2)' } : undefined} />
              <Knob value={ch.pan} min={-1} max={1} bipolar size={20} onChange={v => actions.updateChannel(ch.id, c => { c.pan = v }, 'pan' + ch.id)} label="" />
              <Knob value={ch.volume} min={0} max={1.25} size={20} defaultValue={0.8} onChange={v => actions.updateChannel(ch.id, c => { c.volume = v }, 'vol' + ch.id)} label="" />
              <input className="rack-mixer" type="number" min={0} max={project.mixer.length - 1} value={ch.mixerTrack} title="Mixer insert"
                onChange={e => actions.updateChannel(ch.id, c => { c.mixerTrack = Math.max(0, Math.min(project.mixer.length - 1, Number(e.target.value) || 0)) })} />
              <button className="rack-name" style={{ borderLeftColor: ch.color }}
                onClick={() => setUI(u => { u.selectedChannel = ch.id })}
                onDoubleClick={() => setSettingsFor(ch.id)}
                onContextMenu={e => setMenu({ x: e.clientX, y: e.clientY, ch: ch.id })}
                onPointerDown={() => getEngine().noteOn(ch.id, 60, 0.8)}
                onPointerUp={() => getEngine().noteOff(ch.id, 60)}
                onPointerLeave={() => getEngine().noteOff(ch.id, 60)}
                title="Click: select/preview · Double-click: settings · Right-click: menu"
              >{ch.name}</button>
              {hasNotes ? (
                <button className="rack-roll" onClick={() => { setUI(u => { u.selectedChannel = ch.id }); actions.openWindow('pianoRoll') }}>
                  <MiniRoll notes={pat.notes[ch.id]} len={patternLengthTicks(pat)} color={ch.color} />
                </button>
              ) : (
                <div className="steps">
                  {Array.from({ length: pat.lengthSteps }, (_, i) => {
                    const v = steps[i] ?? 0
                    return (
                      <div key={i}
                        className={`step ${Math.floor(i / 4) % 2 ? 'alt' : ''} ${v ? 'on' : ''} ${i === curStep ? 'cur' : ''}`}
                        style={v ? { opacity: 0.45 + (v / 127) * 0.55 } : undefined}
                        onPointerDown={e => {
                          e.preventDefault()
                          const value = e.button === 2 ? 0 : v ? 0 : 100
                          paint.current = { value, key: 'paint' + performance.now() }
                          actions.setStep(pat.id, ch.id, i, value, paint.current.key)
                          if (value) { getEngine().noteOn(ch.id, 60, 0.8); setTimeout(() => getEngine().noteOff(ch.id, 60), 120) }
                        }}
                        onPointerEnter={() => paint.current && actions.setStep(pat.id, ch.id, i, paint.current.value, paint.current.key)}
                        onWheel={e => v && actions.setStep(pat.id, ch.id, i, Math.max(1, Math.min(127, v - Math.sign(e.deltaY) * 8)), 'vel' + ch.id + i)}
                      />
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
        <div className="rack-add">
          {KINDS.map(k => <button key={k} onClick={() => actions.addChannel(k)}>+ {k}</button>)}
        </div>
      </div>
      {menu && (
        <div className="ctx" style={{ left: menu.x, top: menu.y }} onMouseLeave={() => setMenu(null)} onClick={() => setMenu(null)}>
          <button onClick={() => setSettingsFor(menu.ch)}>Channel settings…</button>
          <button onClick={() => { setUI(u => { u.selectedChannel = menu.ch }); actions.openWindow('pianoRoll') }}>Piano roll</button>
          <button onClick={() => { const n = prompt('Channel name', project.channels.find(c => c.id === menu.ch)?.name); if (n) actions.updateChannel(menu.ch, c => { c.name = n }) }}>Rename…</button>
          <button onClick={() => actions.fillSteps(pat.id, menu.ch, 2)}>Fill each 2 steps</button>
          <button onClick={() => actions.fillSteps(pat.id, menu.ch, 4)}>Fill each 4 steps</button>
          <button onClick={() => actions.randomizeSteps(pat.id, menu.ch)}>Randomize</button>
          <button onClick={() => actions.clearSteps(pat.id, menu.ch)}>Clear</button>
          <button onClick={() => actions.cloneChannel(menu.ch)}>Clone channel</button>
          <button onClick={() => actions.moveChannel(menu.ch, -1)}>Move up</button>
          <button onClick={() => actions.moveChannel(menu.ch, 1)}>Move down</button>
          <button onClick={() => {
            const ch = project.channels.find(c => c.id === menu.ch)
            if (!ch) return
            const t = { type: 'channel' as const, channelId: ch.id, param: 'volume' as const }
            actions.createAutomation(t, `${ch.name} volume`, ch.volume / 1.25)
          }}>Create volume automation</button>
          <button onClick={() => {
            const ch = project.channels.find(c => c.id === menu.ch)
            if (ch) actions.createAutomation({ type: 'channel', channelId: ch.id, param: 'cutoff' }, `${ch.name} cutoff`, ch.params.cutoff)
          }}>Create cutoff automation</button>
          <button className="danger" onClick={() => actions.removeChannel(menu.ch)}>Delete channel</button>
        </div>
      )}
      {settingsFor && <ChannelSettings id={settingsFor} onClose={() => setSettingsFor(null)} />}
    </Window>
  )
}

function MiniRoll({ notes, len, color }: { notes: { key: number; start: number; length: number }[]; len: number; color: string }) {
  const keys = notes.map(n => n.key)
  const lo = Math.min(...keys), hi = Math.max(...keys)
  const span = Math.max(1, hi - lo)
  return (
    <svg className="miniroll" viewBox={`0 0 ${len} 100`} preserveAspectRatio="none">
      {notes.map((n, i) => <rect key={i} x={n.start} width={Math.max(2, n.length)} y={90 - ((n.key - lo) / span) * 80} height={10} fill={color} />)}
    </svg>
  )
}
