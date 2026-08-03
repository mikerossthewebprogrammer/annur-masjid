import { C, F } from '../../theme'
import { formatTk, toBn } from '../../i18n'

export type BarGroup = { key: string; label: string; expected: number; collected: number; households: number }

const MIN_VISIBLE = 1.5

// Expected against collected, per tier or per house. Bars share one vertical
// scale so groups are comparable, and a small non-zero value keeps a sliver of
// width rather than rounding away to nothing.
export function GroupedBars({ groups, emptyText }: { groups: BarGroup[]; emptyText?: string }) {
  const max = Math.max(0, ...groups.map((group) => group.expected))

  if (!groups.length || max === 0) {
    return (
      <div style={{ padding: '18px 4px', fontFamily: F.ui, fontSize: 11.5, color: C.muted }}>
        {emptyText ?? 'এখনও কোনো তথ্য নেই'}
      </div>
    )
  }

  const widthOf = (value: number) => {
    if (value <= 0) return 0
    return Math.max(MIN_VISIBLE, (value / max) * 100)
  }

  return (
    <div style={{ display: 'grid', gap: 11 }}>
      {groups.map((group) => (
        <div key={group.key}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 4, fontFamily: F.ui, fontSize: 11.5 }}>
            <span style={{ color: C.ink2, fontWeight: 700, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {group.label} <span style={{ color: C.muted, fontWeight: 500 }}>({toBn(group.households)} পরিবার)</span>
            </span>
            <span style={{ color: C.muted, flex: '0 0 auto' }}>
              <strong style={{ color: C.green }}>{formatTk(group.collected)}</strong> / {formatTk(group.expected)}
            </span>
          </div>
          <svg viewBox="0 0 100 12" preserveAspectRatio="none" role="img"
            aria-label={`${group.label}: ${group.collected} of ${group.expected} collected`}
            style={{ width: '100%', height: 18, display: 'block' }}>
            <rect x="0" y="0" width={widthOf(group.expected)} height="5" rx="2.5" fill="rgba(15,92,74,.16)" />
            <rect x="0" y="7" width={widthOf(group.collected)} height="5" rx="2.5" fill={C.green} />
          </svg>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 14, fontFamily: F.ui, fontSize: 10.5, color: C.muted }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 9, height: 5, borderRadius: 2, background: 'rgba(15,92,74,.16)' }} /> লক্ষ্য
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 9, height: 5, borderRadius: 2, background: C.green }} /> আদায়
        </span>
      </div>
    </div>
  )
}
