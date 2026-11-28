// In-app smoke test, run when the Electron app is launched with JL_SMOKE=1.
// Exercises the real engine: offline render of the demo song + DOM checks.
import { useStore, actions } from './store/store'
import { renderOffline } from './audio/engine'
import { sampleBuffers, getEngine } from './audio/bridge'
import { encodeWav } from './lib/wav'

export async function runSmoke() {
  const send = (r: unknown) => (window as unknown as { jl: { smoke(r: unknown): void } }).jl.smoke(r)
  try {
    await new Promise(r => setTimeout(r, 800))
    const checks: Record<string, unknown> = {}
    actions.openWindow('pianoRoll'); actions.openWindow('mixer')
    useStore.getState().setUI(u => {
      u.windows.playlist = { ...u.windows.playlist, x: 0, y: 0, w: 900, h: 300 }
      u.windows.channelRack = { ...u.windows.channelRack, x: 905, y: 0, w: 560, h: 300 }
      u.windows.pianoRoll = { ...u.windows.pianoRoll, x: 0, y: 305, w: 700, h: 360 }
      u.windows.mixer = { ...u.windows.mixer, x: 705, y: 305, w: 760, h: 360 }
      u.selectedPattern = u.selectedPattern && useStore.getState().project.patterns[1]?.id || u.selectedPattern
      u.selectedChannel = useStore.getState().project.channels[4]?.id ?? u.selectedChannel
    })
    await new Promise(r => setTimeout(r, 300))
    checks.windows = ['playlist', 'channelRack', 'pianoRoll', 'mixer'].every(w => document.querySelector(`[data-window="${w}"]`))
    const t0 = performance.now()
    const buf = await renderOffline(useStore.getState().project, sampleBuffers(), { mode: 'song', sampleRate: 22050, tail: 0.5 })
    checks.renderMs = Math.round(performance.now() - t0)
    let peak = 0, sum = 0
    const d = buf.getChannelData(0)
    for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); sum += a * a; if (a > peak) peak = a }
    checks.seconds = +buf.duration.toFixed(2)
    checks.peak = +peak.toFixed(3)
    checks.rms = +Math.sqrt(sum / d.length).toFixed(4)
    checks.finite = Number.isFinite(peak)
    checks.wavBytes = encodeWav([buf.getChannelData(0), buf.getChannelData(1)], buf.sampleRate).byteLength
    // Live transport
    const e = getEngine()
    e.play(0)
    await new Promise(r => setTimeout(r, 600))
    checks.advanced = e.position() > 10
    e.stop()
    // Editing + undo
    const before = useStore.getState().project.channels.length
    actions.addChannel('synth')
    const added = useStore.getState().project.channels.length === before + 1
    useStore.getState().undo()
    checks.undo = added && useStore.getState().project.channels.length === before
    checks.heapMB = Math.round(((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 1048576)
    const ok = checks.windows && checks.finite && peak > 0.01 && peak <= 1.5 && checks.advanced && checks.undo
    send({ ok, checks })
  } catch (err) {
    send({ ok: false, error: String((err as Error)?.stack ?? err) })
  }
}
