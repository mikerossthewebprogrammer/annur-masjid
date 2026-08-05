import { C, F } from '../theme'
import { T, formatMonthBn } from '../i18n'
import type { TxnType } from '../data/transactions'

export type RangeMode = 'all' | 'month' | 'date' | 'custom'
export type TypeFilter = 'all' | TxnType
export type SourceFilter = 'all' | 'family' | 'general'

export interface FilterState {
  type: TypeFilter
  source: SourceFilter
  rangeMode: RangeMode
  month: string // 'YYYY-MM'
  date: string // 'YYYY-MM-DD'
  from: string // 'YYYY-MM-DD'
  to: string // 'YYYY-MM-DD'
  search: string
}

const chip = (active: boolean) => ({
  flex: 1,
  padding: '9px 6px',
  borderRadius: 9,
  border: `1.5px solid ${active ? C.green : 'rgba(184,145,46,.35)'}`,
  background: active ? C.green : C.card,
  color: active ? C.cream : C.green,
  fontWeight: 700 as const,
  fontSize: 12.5,
  cursor: 'pointer',
  fontFamily: F.ui,
})

const fieldLabel: React.CSSProperties = {
  fontSize: 10.5,
  fontWeight: 700,
  letterSpacing: '.3px',
  color: C.muted,
  marginBottom: 5,
  display: 'block',
}

export function TxnFilters({
  value,
  onChange,
  months,
  onReset,
  showSourceFilter = false,
}: {
  value: FilterState
  onChange: (patch: Partial<FilterState>) => void
  months: string[]
  onReset: () => void
  showSourceFilter?: boolean
}) {
  return (
    <div
      style={{
        background: C.card,
        border: '1px solid rgba(184,145,46,.28)',
        borderRadius: 14,
        padding: 14,
        boxShadow: '0 6px 18px rgba(15,92,74,.06)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <div style={{ fontFamily: F.ui, fontSize: 15, fontWeight: 700, color: C.green }}>{T.filterTitle}</div>
        <button
          onClick={onReset}
          style={{
            background: 'rgba(15,92,74,.09)',
            border: 'none',
            borderRadius: 8,
            padding: '6px 12px',
            fontSize: 11.5,
            fontWeight: 700,
            color: C.green,
            cursor: 'pointer',
            fontFamily: F.ui,
          }}
        >
          {T.reset}
        </button>
      </div>

      {/* Type */}
      <span style={fieldLabel}>{T.filterType}</span>
      <div style={{ display: 'flex', gap: 7, marginBottom: 14 }}>
        <button style={chip(value.type === 'all')} onClick={() => onChange({ type: 'all' })}>
          {T.typeAll}
        </button>
        <button style={chip(value.type === 'in')} onClick={() => onChange({ type: 'in' })}>
          {T.typeIn}
        </button>
        <button style={chip(value.type === 'out')} onClick={() => onChange({ type: 'out' })}>
          {T.typeOut}
        </button>
      </div>

      {showSourceFilter && (
        <>
          <span style={fieldLabel}>লেনদেনের উৎস</span>
          <div style={{ display: 'flex', gap: 7, marginBottom: 14, flexWrap: 'wrap' }}>
            <button style={chip(value.source === 'all')} onClick={() => onChange({ source: 'all' })}>সব</button>
            <button style={chip(value.source === 'family')} onClick={() => onChange({ source: 'family' })}>পারিবারিক চাঁদা</button>
            <button style={chip(value.source === 'general')} onClick={() => onChange({ source: 'general' })}>অন্যান্য লেনদেন</button>
          </div>
        </>
      )}

      {/* Range mode */}
      <span style={fieldLabel}>{T.filterRange}</span>
      <div style={{ display: 'flex', gap: 7, marginBottom: 12, flexWrap: 'wrap' }}>
        {([
          ['all', T.rangeAll],
          ['month', T.rangeMonth],
          ['date', T.rangeDate],
          ['custom', T.rangeCustom],
        ] as [RangeMode, string][]).map(([mode, label]) => (
          <button key={mode} style={{ ...chip(value.rangeMode === mode), flex: 'none', padding: '9px 14px' }} onClick={() => onChange({ rangeMode: mode })}>
            {label}
          </button>
        ))}
      </div>

      {/* Range inputs — swap by mode */}
      {value.rangeMode === 'month' && (
        <div style={{ marginBottom: 12 }}>
          <span style={fieldLabel}>{T.rangeMonth}</span>
          <select
            className="filter-select"
            value={value.month}
            onChange={(e) => onChange({ month: e.target.value })}
          >
            {months.map((m) => (
              <option key={m} value={m}>
                {formatMonthBn(m)}
              </option>
            ))}
          </select>
        </div>
      )}

      {value.rangeMode === 'date' && (
        <div style={{ marginBottom: 12 }}>
          <span style={fieldLabel}>{T.rangeDate}</span>
          <input
            className="filter-input"
            type="date"
            value={value.date}
            onChange={(e) => onChange({ date: e.target.value })}
          />
        </div>
      )}

      {value.rangeMode === 'custom' && (
        <div className="admin-date-range" style={{ marginBottom: 12 }}>
          <div style={{ flex: 1 }}>
            <span style={fieldLabel}>{T.fromDate}</span>
            <input className="filter-input" type="date" value={value.from} onChange={(e) => onChange({ from: e.target.value })} />
          </div>
          <div style={{ flex: 1 }}>
            <span style={fieldLabel}>{T.toDate}</span>
            <input className="filter-input" type="date" value={value.to} onChange={(e) => onChange({ to: e.target.value })} />
          </div>
        </div>
      )}

      {/* Search */}
      <span style={fieldLabel}>{T.searchLabel}</span>
      <input
        className="filter-input"
        type="text"
        value={value.search}
        placeholder={T.searchPlaceholder}
        onChange={(e) => onChange({ search: e.target.value })}
      />
    </div>
  )
}
