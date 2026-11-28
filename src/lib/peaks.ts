const cache = new WeakMap<AudioBuffer, Float32Array>()
/** Max-abs peaks for waveform drawing, ~200 peaks per second. */
export function peaks(buf: AudioBuffer): Float32Array {
  let p = cache.get(buf)
  if (p) return p
  const per = Math.max(1, Math.floor(buf.sampleRate / 200))
  const n = Math.ceil(buf.length / per)
  p = new Float32Array(n)
  const chs = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i))
  for (let i = 0; i < n; i++) {
    let m = 0
    const end = Math.min(buf.length, (i + 1) * per)
    for (const d of chs) for (let j = i * per; j < end; j += 4) { const a = Math.abs(d[j]); if (a > m) m = a }
    p[i] = m
  }
  cache.set(buf, p)
  return p
}
