import { describe, expect, it } from 'vitest'
import { encodeWav } from '../src/lib/wav'
import { exportMidi } from '../src/lib/midi'
import { parseProject, serializeProject } from '../src/lib/project'
import { demoProject } from '../src/lib/defaults'

describe('wav encoder', () => {
  it('writes a valid 16-bit stereo header and samples', () => {
    const l = new Float32Array([0, 1, -1, 0.5]), r = new Float32Array([0, -1, 1, 2])
    const buf = encodeWav([l, r], 44100)
    const v = new DataView(buf)
    const str = (o: number) => String.fromCharCode(...new Uint8Array(buf, o, 4))
    expect(str(0)).toBe('RIFF'); expect(str(8)).toBe('WAVE'); expect(str(36)).toBe('data')
    expect(v.getUint16(22, true)).toBe(2)
    expect(v.getUint32(24, true)).toBe(44100)
    expect(v.getUint32(40, true)).toBe(16)
    expect(v.getInt16(48, true)).toBe(32767) // L[1]
    expect(v.getInt16(50, true)).toBe(-32768) // R[1]
    expect(v.getInt16(58, true)).toBe(32767) // R[3] clipped
  })
  it('supports 24-bit', () => {
    const buf = encodeWav([new Float32Array(10)], 48000, 24)
    expect(buf.byteLength).toBe(44 + 30)
    expect(new DataView(buf).getUint16(34, true)).toBe(24)
  })
})

describe('midi export', () => {
  it('produces a format-1 SMF with tempo track', () => {
    const p = demoProject()
    const m = exportMidi(p)
    expect(String.fromCharCode(...m.slice(0, 4))).toBe('MThd')
    expect(m[9]).toBe(1) // format 1
    const tracks = (m[10] << 8) | m[11]
    expect(tracks).toBeGreaterThan(1)
    let count = 0
    for (let i = 0; i < m.length - 3; i++) if (m[i] === 0x4d && m[i + 1] === 0x54 && m[i + 2] === 0x72 && m[i + 3] === 0x6b) count++
    expect(count).toBe(tracks)
  })
})

describe('project files', () => {
  it('round-trips', () => {
    const p = demoProject()
    const q = parseProject(serializeProject(p))
    expect(q).toEqual(p)
  })
  it('rejects garbage and migrates missing fields', () => {
    expect(() => parseProject('{"a":1}')).toThrow()
    const p = demoProject() as unknown as Record<string, unknown>
    delete p.automations; delete p.mixer; p.bpm = 5000
    const q = parseProject(JSON.stringify(p))
    expect(q.automations).toEqual([])
    expect(q.mixer.length).toBeGreaterThan(1)
    expect(q.bpm).toBe(999)
  })
})
