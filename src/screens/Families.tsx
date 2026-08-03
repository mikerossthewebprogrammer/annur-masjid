import { useCallback, useEffect, useState } from 'react'
import { C, F } from '../theme'
import { T, formatDateBn, formatTk, toBn } from '../i18n'
import {
  api,
  type ContributionMetrics,
  type FamilyFilterOptions,
  type PublicFamily,
  type PublicFamilyDetail,
} from '../api'
import { ContributionMetricsPanel } from '../components/ContributionMetricsPanel'
import { CONTRIBUTION_STATUSES, STATUS_META } from '../dashboard/accountingUi'

const CONTRIBUTION_YEAR = 2027

const card: React.CSSProperties = {
  background: C.card,
  border: '1px solid rgba(184,145,46,.28)',
  borderRadius: 14,
  boxShadow: '0 6px 18px rgba(15,92,74,.06)',
}

const field: React.CSSProperties = {
  width: '100%',
  minHeight: 38,
  padding: '7px 9px',
  border: '1px solid rgba(15,92,74,.2)',
  borderRadius: 9,
  background: '#fff',
  color: C.ink,
  fontFamily: F.ui,
  fontSize: 12.5,
}

function Chip({ status }: { status?: string }) {
  const meta = STATUS_META[status ?? ''] ?? { text: status ?? '—', color: C.muted, bg: 'rgba(138,140,124,.12)' }
  return (
    <span style={{
      display: 'inline-block', padding: '3px 8px', borderRadius: 999,
      fontSize: 10.5, fontWeight: 800, color: meta.color, background: meta.bg,
    }}>{meta.text}</span>
  )
}

// Public contribution roster. Every household in the mohalla with its tier,
// contact number, and whether this year's chanda has been received.
export function Families() {
  const [families, setFamilies] = useState<PublicFamily[]>([])
  const [options, setOptions] = useState<FamilyFilterOptions>({ amounts: [], houses: [] })
  const [metrics, setMetrics] = useState<ContributionMetrics | null>(null)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [amount, setAmount] = useState('')
  const [house, setHouse] = useState('')
  const [selected, setSelected] = useState<PublicFamilyDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setFailed(false)
    try {
      const [list, metricsResult] = await Promise.all([
        api.listPublicFamilies({
          year: CONTRIBUTION_YEAR,
          search: search.trim() || undefined,
          status: status || undefined,
          amount: amount ? Number(amount) : undefined,
          house: house || undefined,
        }),
        api.getPublicContributionMetrics(CONTRIBUTION_YEAR),
      ])
      setFamilies(list.families)
      setOptions(list.options ?? { amounts: [], houses: [] })
      setMetrics(metricsResult.metrics)
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [search, status, amount, house])

  useEffect(() => { void load() }, [load])

  async function openFamily(id: number) {
    try {
      const result = await api.getPublicFamily(id, CONTRIBUTION_YEAR)
      setSelected(result.family)
      window.scrollTo({ top: 0 })
    } catch {
      setFailed(true)
    }
  }

  if (selected) {
    return (
      <div className="screen-pad" style={{ animation: 'fadeUp .25s ease' }}>
        <button type="button" onClick={() => setSelected(null)}
          style={{ ...field, width: 'auto', minHeight: 0, padding: '7px 12px', cursor: 'pointer', marginBottom: 13, fontWeight: 700, color: C.green }}>
          {T.familiesBack}
        </button>

        <section style={{ ...card, padding: 16, marginBottom: 13 }}>
          <div style={{ fontFamily: F.ui, fontSize: 17, fontWeight: 800, color: C.ink }}>{selected.name}</div>
          <div style={{ fontFamily: F.ui, fontSize: 12, color: C.muted, marginTop: 3 }}>
            {selected.code} · {selected.address || '—'} · {selected.phone || T.familiesNoPhone}
          </div>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 12, fontFamily: F.ui, fontSize: 12.5 }}>
            <span style={{ color: C.muted }}>চাঁদা <strong style={{ color: C.ink }}>{formatTk(selected.amount)}</strong></span>
            <span style={{ color: C.muted }}>আদায় <strong style={{ color: C.green }}>{formatTk(selected.paid ?? 0)}</strong></span>
            <span style={{ color: C.muted }}>বকেয়া <strong style={{ color: (selected.outstanding ?? 0) > 0 ? C.danger : C.green }}>
              {formatTk(selected.outstanding ?? 0)}
            </strong></span>
            <Chip status={selected.status} />
          </div>
        </section>

        <section style={{ ...card, padding: 16 }}>
          <h2 style={{ margin: '0 0 11px', fontFamily: F.ui, fontSize: 14, color: C.green }}>{T.familiesPayments}</h2>
          {selected.payments.length === 0 ? (
            <div style={{ fontFamily: F.ui, fontSize: 12, color: C.muted }}>{T.familiesNoPayments}</div>
          ) : selected.payments.map((payment, index) => (
            <div key={`${payment.date}-${index}`}
              style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '9px 0', borderTop: index ? '1px solid rgba(184,145,46,.18)' : 'none' }}>
              <span style={{ fontFamily: F.ui, fontSize: 12, color: C.ink2 }}>
                {formatDateBn(payment.date)}
                {payment.reference && <span style={{ color: C.muted }}> · {payment.reference}</span>}
              </span>
              <strong style={{ fontFamily: F.ui, fontSize: 12.5, color: C.green }}>{formatTk(payment.amount)}</strong>
            </div>
          ))}
        </section>
      </div>
    )
  }

  return (
    <div style={{ animation: 'fadeUp .25s ease' }}>
      <div className="screen-pad">
        <div style={{ textAlign: 'center', marginBottom: 16 }}>
          <div style={{ fontFamily: F.arabicHead, color: C.goldInk, fontSize: 17 }}>{T.familiesTitleAr}</div>
          <div style={{ fontFamily: F.ui, fontSize: 23, fontWeight: 700, color: C.green }}>{T.familiesTitle}</div>
          <div style={{ fontSize: 11, color: C.muted }}>{T.familiesSubtitle} · {toBn(CONTRIBUTION_YEAR)}</div>
        </div>

        {metrics && <ContributionMetricsPanel metrics={metrics} />}

        <div style={{ ...card, padding: 12, marginBottom: 13 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,150px),1fr))', gap: 8 }}>
            <input aria-label={T.familiesSearch} value={search} placeholder={T.familiesSearch}
              onChange={(event) => setSearch(event.target.value)} style={field} />
            <select aria-label={T.familiesAllStatuses} value={status} onChange={(event) => setStatus(event.target.value)} style={field}>
              <option value="">{T.familiesAllStatuses}</option>
              {CONTRIBUTION_STATUSES.map((value) => (
                <option key={value} value={value}>{STATUS_META[value].text}</option>
              ))}
            </select>
            <select aria-label={T.familiesAllTiers} value={amount} onChange={(event) => setAmount(event.target.value)} style={field}>
              <option value="">{T.familiesAllTiers}</option>
              {options.amounts.map((value) => <option key={value} value={value}>{formatTk(value)}</option>)}
            </select>
            <select aria-label={T.familiesAllHouses} value={house} onChange={(event) => setHouse(event.target.value)} style={field}>
              <option value="">{T.familiesAllHouses}</option>
              {options.houses.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </div>
          {metrics && (
            <div style={{ marginTop: 9, fontFamily: F.ui, fontSize: 11, color: C.muted }}>
              {T.familiesCount(families.length, metrics.progress.households)}
            </div>
          )}
        </div>

        {failed ? (
          <div style={{ ...card, padding: 22, textAlign: 'center', fontFamily: F.ui, fontSize: 12.5, color: C.danger }}>
            {T.familiesLoadError}
            <div>
              <button type="button" onClick={() => void load()}
                style={{ ...field, width: 'auto', minHeight: 0, padding: '6px 14px', marginTop: 10, cursor: 'pointer', fontWeight: 700, color: C.green }}>
                আবার চেষ্টা করুন
              </button>
            </div>
          </div>
        ) : loading ? (
          <div style={{ ...card, padding: 26, textAlign: 'center', fontFamily: F.ui, fontSize: 12.5, color: C.muted }}>
            তালিকা লোড হচ্ছে…
          </div>
        ) : families.length === 0 ? (
          <div style={{ ...card, padding: 26, textAlign: 'center', fontFamily: F.ui, fontSize: 12.5, color: C.muted }}>
            {T.familiesEmpty}
          </div>
        ) : (
          <div style={{ ...card, overflow: 'hidden' }}>
            {families.map((family, index) => (
              <button key={family.id} type="button" onClick={() => void openFamily(family.id)}
                style={{
                  display: 'flex', width: '100%', gap: 10, alignItems: 'center', flexWrap: 'wrap',
                  padding: '11px 13px', background: 'none', cursor: 'pointer', textAlign: 'left',
                  border: 'none', borderTop: index ? '1px solid rgba(184,145,46,.18)' : 'none',
                }}>
                <span style={{ flex: '1 1 180px', minWidth: 0 }}>
                  <span style={{ display: 'block', fontFamily: F.ui, fontSize: 13.5, fontWeight: 800, color: C.ink }}>
                    {family.name} <span style={{ color: C.muted, fontSize: 10.5, fontWeight: 600 }}>({family.code})</span>
                  </span>
                  <span style={{ display: 'block', fontFamily: F.ui, fontSize: 11, color: C.muted }}>
                    {family.address || '—'} · {family.phone || T.familiesNoPhone}
                  </span>
                </span>
                <span style={{ fontFamily: F.ui, fontSize: 12.5, fontWeight: 800, color: C.ink, flex: '0 0 auto' }}>
                  {formatTk(family.amount)}
                </span>
                <Chip status={family.status} />
                <span aria-hidden="true" style={{ color: C.green, fontWeight: 800 }}>›</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
