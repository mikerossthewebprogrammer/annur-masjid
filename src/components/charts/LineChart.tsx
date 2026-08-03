import { C, F } from '../../theme'
import { BN_MONTHS, formatTk } from '../../i18n'

export type MonthlyPoint = { month: number; amount: number; cumulative: number }

const W = 300
const H = 96
const PAD_X = 6
const PAD_Y = 8

// Cumulative collection across the year. A single point renders as a visible
// marker rather than a zero-length line, and an all-zero series renders a flat
// baseline with a caption instead of nothing.
export function LineChart({ points, emptyText }: { points: MonthlyPoint[]; emptyText?: string }) {
  const peak = Math.max(0, ...points.map((point) => point.cumulative))
  const hasData = peak > 0

  const x = (index: number) => {
    if (points.length <= 1) return W / 2
    return PAD_X + (index / (points.length - 1)) * (W - PAD_X * 2)
  }
  const y = (value: number) => {
    if (!hasData) return H - PAD_Y
    return H - PAD_Y - (value / peak) * (H - PAD_Y * 2)
  }

  const line = points.map((point, index) => `${x(index)},${y(point.cumulative)}`).join(' ')
  const lastWithAmount = [...points].reverse().find((point) => point.amount > 0)

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img"
        aria-label="মাস অনুযায়ী ক্রমযোজিত আদায়"
        style={{ width: '100%', height: 96, display: 'block' }}>
        <line x1={PAD_X} y1={H - PAD_Y} x2={W - PAD_X} y2={H - PAD_Y} stroke="rgba(15,92,74,.18)" strokeWidth="1" />
        {hasData && (
          <polyline points={`${PAD_X},${H - PAD_Y} ${line} ${W - PAD_X},${H - PAD_Y}`}
            fill="rgba(15,92,74,.08)" stroke="none" />
        )}
        <polyline points={line} fill="none" stroke={hasData ? C.green : 'rgba(15,92,74,.28)'}
          strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        {points.map((point, index) => (
          point.amount > 0 && (
            <circle key={point.month} cx={x(index)} cy={y(point.cumulative)} r="3" fill={C.green} />
          )
        ))}
      </svg>

      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 5, fontFamily: F.ui, fontSize: 10, color: C.muted }}>
        <span>{BN_MONTHS[0]}</span>
        <span>{BN_MONTHS[BN_MONTHS.length - 1]}</span>
      </div>

      <div style={{ marginTop: 6, fontFamily: F.ui, fontSize: 11.5, color: C.muted }}>
        {hasData ? (
          <>
            মোট আদায়: <strong style={{ color: C.ink }}>{formatTk(peak)}</strong>
            {lastWithAmount && (
              <> · সর্বশেষ {BN_MONTHS[lastWithAmount.month - 1]}-এ {formatTk(lastWithAmount.amount)}</>
            )}
          </>
        ) : (
          (emptyText ?? 'এখনও কোনো আদায় হয়নি')
        )}
      </div>
    </div>
  )
}
