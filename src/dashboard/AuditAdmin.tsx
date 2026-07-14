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
      <section style={{ ...card, marginTop: error ? 14 : 0, overflowX: 'auto' }}>
        {loading ? (
          <div aria-live="polite" style={{ padding: 30, textAlign: 'center', color: C.muted }}>ইতিহাস লোড হচ্ছে…</div>
        ) : entries.length === 0 ? (
          <EmptyState>এখনও কোনো অডিট রেকর্ড নেই।</EmptyState>
        ) : (
          <table style={{ width: '100%', minWidth: 720, borderCollapse: 'collapse', fontSize: 12.5 }}>
            <thead>
              <tr style={{ background: 'rgba(15,92,74,.06)', color: C.muted, textAlign: 'left' }}>
                <Th>তারিখ ও সময়</Th>
                <Th>ব্যবহারকারী</Th>
                <Th>কাজ</Th>
                <Th>বিষয়</Th>
                <Th>বিস্তারিত</Th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id} style={{ borderTop: '1px solid rgba(15,92,74,.08)', verticalAlign: 'top' }}>
                  <Td><span style={{ whiteSpace: 'nowrap' }}>{formatSafeDate(entry.createdAt)}</span></Td>
                  <Td><strong>{entry.actor || 'সিস্টেম'}</strong></Td>
                  <Td><span style={actionChip}>{labelAction(entry.action)}</span></Td>
                  <Td>{labelEntity(entry.entityType)}{entry.entityId ? <span style={{ color: C.muted }}> #{entry.entityId}</span> : null}</Td>
                  <Td><div style={{ maxWidth: 360, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: C.ink2 }}>{formatDetails(entry.details)}</div></Td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}

function Th({ children }: { children: React.ReactNode }) {
  return <th scope="col" style={{ padding: '11px 13px', fontWeight: 800 }}>{children}</th>
}

function Td({ children }: { children: React.ReactNode }) {
  return <td style={{ padding: '11px 13px' }}>{children}</td>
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
