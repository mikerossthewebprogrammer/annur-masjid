import { C, F } from '../../theme'
import { formatTk, toBn } from '../../i18n'

// Collection progress: how much of the year's expected total has come in.
// Renders a visible empty track at zero rather than a zero-width element,
// because the whole feature launches before any payment exists.
export function ProgressBar({ collected, expected, label }: {
  collected: number
  expected: number
  label?: string
}) {
  const safeExpected = Math.max(0, expected)
  const safeCollected = Math.max(0, collected)
  const ratio = safeExpected > 0 ? Math.min(1, safeCollected / safeExpected) : 0
  const percent = safeExpected > 0 ? Math.round(ratio * 1000) / 10 : 0

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, marginBottom: 6 }}>
        <span style={{ fontFamily: F.ui, fontSize: 12, fontWeight: 700, color: C.ink2 }}>
          {label ?? 'আদায়ের অগ্রগতি'}
        </span>
        <span style={{ fontFamily: F.ui, fontSize: 13, fontWeight: 800, color: C.green }}>
          {toBn(percent)}%
        </span>
      </div>

      <svg viewBox="0 0 100 8" preserveAspectRatio="none" role="img"
        aria-label={`${percent}% আদায় হয়েছে`}
        style={{ width: '100%', height: 14, display: 'block' }}>
        <rect x="0" y="0" width="100" height="8" rx="4" fill="rgba(15,92,74,.10)" />
        {ratio > 0 && <rect x="0" y="0" width={100 * ratio} height="8" rx="4" fill={C.green} />}
      </svg>

      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 6, fontFamily: F.ui, fontSize: 11, color: C.muted }}>
        <span>আদায়: <strong style={{ color: C.ink }}>{formatTk(safeCollected)}</strong></span>
        <span>লক্ষ্য: <strong style={{ color: C.ink }}>{formatTk(safeExpected)}</strong></span>
      </div>
    </div>
  )
}
