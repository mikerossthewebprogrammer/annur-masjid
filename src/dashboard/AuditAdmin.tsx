import { useCallback, useEffect, useState } from 'react'
import { api, ApiError, type AuditEntry } from '../api'
import { C, F } from '../theme'
import { card } from './ui'
import { EmptyState, ErrorPanel, formatSafeDate } from './accountingUi'

export function AuditAdmin() {
  const [entries, setEntries] = useState<AuditEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await api.listAudit()
      setEntries(result.entries)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'অডিট ইতিহাস লোড করা যায়নি।')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  return (
    <div>
      <div style={{ marginBottom: 15 }}>
        <h1 style={{ margin: 0, color: C.green, fontFamily: F.ui, fontSize: 21 }}>অডিট ইতিহাস</h1>
        <div style={{ marginTop: 3, color: C.muted, fontSize: 12 }}>কে, কখন, কোন আর্থিক তথ্য পরিবর্তন করেছেন</div>
      </div>

      {error && <ErrorPanel message={error} retry={load} />}
      <section className="admin-audit-shell" style={{ ...card, marginTop: error ? 14 : 0 }}>
        {loading ? (
          <div aria-live="polite" style={{ padding: 30, textAlign: 'center', color: C.muted }}>ইতিহাস লোড হচ্ছে…</div>
        ) : entries.length === 0 ? (
          <EmptyState>এখনও কোনো অডিট রেকর্ড নেই।</EmptyState>
        ) : (
          // Roles are declared explicitly because the mobile restack sets
          // display:block on these elements, which strips their implicit table
          // semantics. Column width lives in CSS, not inline, so the mobile
          // rule can actually drop it.
          <table role="table" className="admin-audit-table">
            <thead role="rowgroup">
              <tr role="row" style={{ background: 'rgba(15,92,74,.06)', color: C.muted, textAlign: 'left' }}>
                {COLUMNS.map((column) => (
                  <th role="columnheader" scope="col" key={column} style={{ padding: '11px 13px', fontWeight: 800 }}>{column}</th>
                ))}
              </tr>
            </thead>
            <tbody role="rowgroup">
              {entries.map((entry) => (
                <tr role="row" key={entry.id} style={{ borderTop: '1px solid rgba(15,92,74,.08)', verticalAlign: 'top' }}>
                  <Td column={0}><span style={{ whiteSpace: 'nowrap' }}>{formatSafeDate(entry.createdAt)}</span></Td>
                  <Td column={1}><strong>{entry.actor || 'সিস্টেম'}</strong></Td>
                  <Td column={2}><span style={actionChip}>{labelAction(entry.action)}</span></Td>
                  <Td column={3}>{labelEntity(entry.entityType)}{entry.entityId ? <span style={{ color: C.muted }}> #{entry.entityId}</span> : null}</Td>
                  <Td column={4}><div style={{ maxWidth: 360, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: C.ink2 }}>{formatDetails(entry.details)}</div></Td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}

// One source for the column names, so the header and the labels the restacked
// cells show on a phone cannot drift apart.
const COLUMNS = ['তারিখ ও সময়', 'ব্যবহারকারী', 'কাজ', 'বিষয়', 'বিস্তারিত'] as const

function Td({ column, children }: { column: number; children: React.ReactNode }) {
  return (
    <td role="cell" style={{ padding: '11px 13px' }}>
      {/* A real element rather than ::before content: generated content is
          announced inconsistently across screen readers, and the header row
          already carries this name for assistive technology. */}
      <span className="admin-audit-table__label" aria-hidden="true">{COLUMNS[column]}</span>
      <span>{children}</span>
    </td>
  )
}

function labelAction(action: string) {
  const labels: Record<string, string> = {
    create: 'তৈরি', update: 'পরিবর্তন', delete: 'মুছে ফেলা', void: 'বাতিল',
    deactivate: 'নিষ্ক্রিয়', import: 'ইমপোর্ট', login: 'লগইন', backup: 'ব্যাকআপ',
  }
  const parts = action.split('.')
  const verb = parts[parts.length - 1] || action
  return labels[verb] || action
}

function labelEntity(entity: string) {
  const labels: Record<string, string> = {
    family: 'পরিবার', family_member: 'সদস্য', contribution_payment: 'পেমেন্ট', transaction: 'লেনদেন', user: 'ব্যবহারকারী', reminder: 'স্মরণ', setting: 'সেটিংস', billing_document: 'বিলিং ডকুমেন্ট',
  }
  return labels[entity] || entity
}

function formatDetails(details: AuditEntry['details']) {
  if (!details) return '—'
  if (typeof details === 'string') return details
  try {
    return JSON.stringify(details, null, 2)
  } catch {
    return String(details)
  }
}

const actionChip: React.CSSProperties = {
  display: 'inline-block',
  whiteSpace: 'nowrap',
  padding: '3px 8px',
  borderRadius: 999,
  background: 'rgba(15,92,74,.1)',
  color: C.green,
  fontSize: 10.5,
  fontWeight: 800,
}
