// 16/24-bit PCM WAV encoder (pure, testable).
export function encodeWav(channels: Float32Array[], sampleRate: number, bitDepth: 16 | 24 = 16): ArrayBuffer {
  const numCh = channels.length
  const len = channels[0]?.length ?? 0
  const bytes = bitDepth / 8
  const dataSize = len * numCh * bytes
  const buf = new ArrayBuffer(44 + dataSize)
  const v = new DataView(buf)
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)) }
  str(0, 'RIFF'); v.setUint32(4, 36 + dataSize, true); str(8, 'WAVE')
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, numCh, true)
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * numCh * bytes, true)
  v.setUint16(32, numCh * bytes, true); v.setUint16(34, bitDepth, true)
  str(36, 'data'); v.setUint32(40, dataSize, true)
  let o = 44
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < numCh; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i]))
      if (bitDepth === 16) { v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2 }
      else { const x = Math.round(s < 0 ? s * 0x800000 : s * 0x7fffff); v.setUint8(o, x & 0xff); v.setUint8(o + 1, (x >> 8) & 0xff); v.setUint8(o + 2, (x >> 16) & 0xff); o += 3 }
    }
  }
  return buf
}
