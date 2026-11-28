// Computer keyboard piano + Web MIDI input. Both play the selected channel.
import { getEngine } from '../audio/bridge'
import { useStore } from '../store/store'

const KEYMAP: Record<string, number> = {
  z: 0, s: 1, x: 2, d: 3, c: 4, v: 5, g: 6, b: 7, h: 8, n: 9, j: 10, m: 11, ',': 12,
  q: 12, '2': 13, w: 14, '3': 15, e: 16, r: 17, '5': 18, t: 19, '6': 20, y: 21, '7': 22, u: 23, i: 24, '9': 25, o: 26, '0': 27, p: 28
}
export let typingKeyboard = false
export const setTypingKeyboard = (v: boolean) => { typingKeyboard = v }

export function installInput() {
  const down = new Map<string, { ch: string; key: number }>()
  const base = () => 60
  window.addEventListener('keydown', e => {
    if (!typingKeyboard || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
    if ((e.target as HTMLElement).closest('input,textarea,select')) return
    const off = KEYMAP[e.key.toLowerCase()]
    if (off == null || down.has(e.code)) return
    const ch = useStore.getState().ui.selectedChannel
    const key = base() + off
    down.set(e.code, { ch, key })
    getEngine().noteOn(ch, key, 0.8)
    e.stopImmediatePropagation()
  }, true)
  window.addEventListener('keyup', e => {
    const d = down.get(e.code)
    if (!d) return
    down.delete(e.code)
    getEngine().noteOff(d.ch, d.key)
  }, true)

  const nav = navigator as Navigator & { requestMIDIAccess?: () => Promise<MIDIAccess> }
  if (!nav.requestMIDIAccess) return
  nav.requestMIDIAccess().then(access => {
    const bind = () => access.inputs.forEach(input => {
      input.onmidimessage = (m: MIDIMessageEvent) => {
        const d = m.data
        if (!d || d.length < 3) return
        const cmd = d[0] & 0xf0
        const ch = useStore.getState().ui.selectedChannel
        if (cmd === 0x90 && d[2] > 0) getEngine().noteOn(ch, d[1], d[2] / 127)
        else if (cmd === 0x80 || (cmd === 0x90 && d[2] === 0)) getEngine().noteOff(ch, d[1])
      }
    })
    bind()
    access.onstatechange = bind
  }).catch(() => { /* MIDI unavailable */ })
}
