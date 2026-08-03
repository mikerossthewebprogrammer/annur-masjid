import { C, F } from '../../theme'
import { toBn } from '../../i18n'

export type DonutSlice = { key: string; label: string; value: number; color: string }

const RADIUS = 42
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

// Status breakdown. Segments are drawn as dash offsets on stacked circles,
// which avoids arc-path maths and stays correct when one slice is the whole
// ring. An all-zero set renders the empty track plus a caption rather than an
// invisible circle.
export function Donut({ slices, centerLabel, centerValue }: {
  slices: DonutSlice[]
  centerLabel?: string
  centerValue?: string
}) {
  const total = slices.reduce((sum, slice) => sum + Math.max(0, slice.value), 0)
  const visible = slices.filter((slice) => slice.value > 0)

  let consumed = 0
  return (
    <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
      <svg viewBox="0 0 100 100" role="img" aria-label="অবস্থা অনুযায়ী পরিবার"
        style={{ width: 108, height: 108, flex: '0 0 auto' }}>
        <circle cx="50" cy="50" r={RADIUS} fill="none" strokeWidth="14" stroke="rgba(15,92,74,.10)" />
        {visible.map((slice) => {
          const length = (slice.value / total) * CIRCUMFERENCE
          const offset = -consumed
          consumed += length
          return (
            <circle key={slice.key} cx="50" cy="50" r={RADIUS} fill="none" strokeWidth="14"
              stroke={slice.color}
              strokeDasharray={`${length} ${CIRCUMFERENCE - length}`}
              strokeDashoffset={offset}
              transform="rotate(-90 50 50)" />
          )
        })}
        {total > 0 && (
          <text x="50" y={centerLabel ? 47 : 54} textAnchor="middle"
            style={{ fontFamily: F.ui, fontSize: 17, fontWeight: 800, fill: C.ink }}>
            {centerValue ?? toBn(total)}
          </text>
        )}
        {total > 0 && centerLabel && (
          <text x="50" y="60" textAnchor="middle"
            style={{ fontFamily: F.ui, fontSize: 8, fill: C.muted }}>
            {centerLabel}
          </text>
        )}
      </svg>

      <div style={{ flex: '1 1 130px', minWidth: 0 }}>
        {total === 0 ? (
          <div style={{ fontFamily: F.ui, fontSize: 11.5, color: C.muted }}>এখনও কোনো তথ্য নেই</div>
        ) : (
          slices.map((slice) => (
            <div key={slice.key} style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 4 }}>
              <span style={{ width: 9, height: 9, borderRadius: 3, background: slice.color, flex: '0 0 auto' }} />
              <span style={{ fontFamily: F.ui, fontSize: 11.5, color: C.ink2, flex: 1, minWidth: 0 }}>{slice.label}</span>
              <strong style={{ fontFamily: F.ui, fontSize: 11.5, color: C.ink }}>{toBn(slice.value)}</strong>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
