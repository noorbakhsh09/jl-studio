import { useEffect, useRef } from 'react'
import { actions, useStore } from '../store/store'
import { Window } from './Window'
import { Fader, Knob } from './Knob'
import { getEngine } from '../audio/bridge'
import type { EffectKind } from '../types'

const FX: EffectKind[] = ['eq', 'compressor', 'limiter', 'reverb', 'delay', 'chorus', 'distortion', 'filter']
const FX_NAMES: Record<EffectKind, string> = { eq: 'Param EQ', compressor: 'Compressor', limiter: 'Limiter', reverb: 'Reverb', delay: 'Delay', chorus: 'Chorus', distortion: 'Distortion', filter: 'Filter' }

function Meters() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let raf = 0
    const levels: number[] = []
    const loop = () => {
      const host = ref.current?.parentElement
      if (host) {
        const bars = host.querySelectorAll<HTMLDivElement>('.meter-fill')
        bars.forEach((b, i) => {
          const v = getEngine().meter(Number(b.dataset.i))
          levels[i] = Math.max(v, (levels[i] ?? 0) * 0.9)
          b.style.height = `${Math.min(100, levels[i] * 100)}%`
          b.classList.toggle('clip', levels[i] > 0.99)
        })
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [])
  return <div ref={ref} style={{ display: 'none' }} />
}

export function Mixer() {
  const mixer = useStore(s => s.project.mixer)
  const sel = useStore(s => s.ui.selectedMixer)
  const setUI = useStore(s => s.setUI)
  const track = mixer[sel] ?? mixer[0]
  const selIdx = mixer[sel] ? sel : 0
  return (
    <Window id="mixer" title="Mixer" toolbar={<button onClick={actions.addMixerTrack}>+ Insert</button>}>
      <div className="mixer">
        <div className="strips">
          <Meters />
          {mixer.map((m, i) => (
            <div key={m.id} className={`strip ${i === selIdx ? 'sel' : ''} ${i === 0 ? 'master' : ''}`} onPointerDown={() => setUI(u => { u.selectedMixer = i })}>
              <div className="strip-name" title={m.name} onDoubleClick={() => { const n = prompt('Insert name', m.name); if (n) actions.updateMixer(i, t => { t.name = n }) }}>{i === 0 ? 'M' : i} {m.name}</div>
              <Knob size={24} value={m.pan} min={-1} max={1} bipolar onChange={v => actions.updateMixer(i, t => { t.pan = v }, 'mp' + i)} />
              <div className="strip-btns">
                <button className={m.mute ? 'on mute' : ''} onClick={() => actions.updateMixer(i, t => { t.mute = !t.mute })} title="Mute">M</button>
                {i > 0 && <button className={m.solo ? 'on solo' : ''} onClick={() => actions.updateMixer(i, t => { t.solo = !t.solo })} title="Solo">S</button>}
              </div>
              <div className="strip-fader">
                <Fader value={m.volume} onChange={v => actions.updateMixer(i, t => { t.volume = v }, 'mv' + i)} height={150} />
                <div className="meter"><div className="meter-fill" data-i={i} /></div>
              </div>
              {i > 0 && (
                <select className="strip-route" value={m.route} title="Send to" onChange={e => actions.updateMixer(i, t => { t.route = Number(e.target.value) })}>
                  {mixer.map((o, j) => j !== i && <option key={o.id} value={j}>→ {j === 0 ? 'Master' : j}</option>)}
                </select>
              )}
              <div className="strip-fx">{m.effects.length ? `${m.effects.length} fx` : ''}</div>
            </div>
          ))}
        </div>
        <div className="fx-rack">
          <div className="fx-head">
            <b>{selIdx === 0 ? 'Master' : `Insert ${selIdx}`} — {track.name}</b>
            <select value="" onChange={e => { if (e.target.value) actions.addEffect(selIdx, e.target.value as EffectKind) }}>
              <option value="">+ Add effect…</option>
              {FX.map(f => <option key={f} value={f}>{FX_NAMES[f]}</option>)}
            </select>
          </div>
          {track.effects.length === 0 && <p className="hint">No effects. Add one from the menu above.</p>}
          {track.effects.map(fx => (
            <div key={fx.id} className={`fx ${fx.enabled ? '' : 'off'}`}>
              <div className="fx-title">
                <button className={`led ${fx.enabled ? 'on' : ''}`} onClick={() => actions.updateEffect(selIdx, fx.id, e => { e.enabled = !e.enabled })} />
                <span>{FX_NAMES[fx.kind]}</span>
                <button onClick={() => actions.moveEffect(selIdx, fx.id, -1)} title="Move up">↑</button>
                <button onClick={() => actions.moveEffect(selIdx, fx.id, 1)} title="Move down">↓</button>
                <button onClick={() => actions.removeEffect(selIdx, fx.id)} title="Remove">×</button>
              </div>
              <div className="fx-params">
                <Knob label="Mix" size={26} value={fx.mix} onChange={v => actions.updateEffect(selIdx, fx.id, e => { e.mix = v }, 'mix' + fx.id)} />
                {Object.entries(fx.params).map(([k, v]) => {
                  const bip = fx.kind === 'eq' && ['low', 'mid', 'high'].includes(k)
                  return <Knob key={k} label={k} size={26} value={v} min={bip ? -1 : 0} max={1} bipolar={bip}
                    onChange={nv => actions.updateEffect(selIdx, fx.id, e => { e.params[k] = nv }, k + fx.id)} />
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </Window>
  )
}
