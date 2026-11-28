import { useRef } from 'react'

interface Props {
  value: number
  min?: number
  max?: number
  onChange: (v: number) => void
  label?: string
  size?: number
  bipolar?: boolean
  defaultValue?: number
  format?: (v: number) => string
  color?: string
}

/** Vertical-drag knob. Shift for fine control, double-click to reset. */
export function Knob({ value, min = 0, max = 1, onChange, label, size = 32, bipolar, defaultValue, format, color = 'var(--accent)' }: Props) {
  const start = useRef<{ y: number; v: number } | null>(null)
  const norm = (value - min) / (max - min)
  const a0 = -135, a1 = 135
  const ang = a0 + norm * (a1 - a0)
  const r = size / 2 - 3
  const c = size / 2
  const pt = (deg: number) => [c + r * Math.sin((deg * Math.PI) / 180), c - r * Math.cos((deg * Math.PI) / 180)]
  const arc = (from: number, to: number) => {
    const [x0, y0] = pt(from), [x1, y1] = pt(to)
    return `M${x0} ${y0} A${r} ${r} 0 ${Math.abs(to - from) > 180 ? 1 : 0} ${to > from ? 1 : 0} ${x1} ${y1}`
  }
  const startAng = bipolar ? 0 : a0
  const title = `${label ?? ''} ${format ? format(value) : value.toFixed(2)}`
  return (
    <div className="knob" title={title}>
      <svg
        width={size} height={size}
        onPointerDown={e => { (e.target as Element).setPointerCapture(e.pointerId); start.current = { y: e.clientY, v: value } }}
        onPointerMove={e => {
          if (!start.current) return
          const k = e.shiftKey ? 0.001 : 0.006
          const nv = Math.min(max, Math.max(min, start.current.v + (start.current.y - e.clientY) * k * (max - min)))
          if (nv !== value) onChange(nv)
        }}
        onPointerUp={() => (start.current = null)}
        onDoubleClick={() => onChange(defaultValue ?? (bipolar ? (min + max) / 2 : min))}
        onWheel={e => onChange(Math.min(max, Math.max(min, value - Math.sign(e.deltaY) * 0.02 * (max - min))))}
      >
        <circle cx={c} cy={c} r={r} className="knob-bg" />
        <path d={arc(a0, a1)} className="knob-track" />
        {Math.abs(ang - startAng) > 0.5 && <path d={ang > startAng ? arc(startAng, ang) : arc(ang, startAng)} stroke={color} className="knob-val" />}
        <line x1={c} y1={c} x2={pt(ang)[0]} y2={pt(ang)[1]} className="knob-ptr" />
      </svg>
      {label && <span className="knob-label">{label}</span>}
    </div>
  )
}

export function Fader({ value, onChange, height = 120, max = 1.25 }: { value: number; onChange: (v: number) => void; height?: number; max?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const set = (clientY: number) => {
    const r = ref.current!.getBoundingClientRect()
    onChange(Math.min(max, Math.max(0, ((r.bottom - clientY) / r.height) * max)))
  }
  return (
    <div
      ref={ref} className="fader" style={{ height }}
      onPointerDown={e => { (e.target as Element).setPointerCapture(e.pointerId); set(e.clientY) }}
      onPointerMove={e => e.buttons && set(e.clientY)}
      onDoubleClick={() => onChange(0.8)}
      title={`${(20 * Math.log10(Math.max(1e-4, value * value * 1.25))).toFixed(1)} dB`}
    >
      <div className="fader-line" />
      <div className="fader-cap" style={{ bottom: `calc(${(value / max) * 100}% - 6px)` }} />
    </div>
  )
}
