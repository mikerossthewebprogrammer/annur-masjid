import type { CSSProperties, ReactNode } from 'react'
import { C, F } from '../theme'
import { formatTk } from '../i18n'
import { subtleBtn } from './ui'

export const inputStyle: CSSProperties = {
  width: '100%',
  minHeight: 40,
  padding: '8px 10px',
  border: '1px solid rgba(15,92,74,.2)',
  borderRadius: 9,
  background: '#fff',
  color: C.ink,
  fontFamily: F.ui,
  fontSize: 13,
}

export const compactButton: CSSProperties = {
  ...subtleBtn,
  padding: '6px 10px',
  fontSize: 11.5,
}

export const dangerButton: CSSProperties = {
  ...compactButton,
  background: 'rgba(164,68,46,.1)',
  color: C.danger,
}

export function Money({ value, color }: { value: number; color?: string }) {
  return <span style={{ fontWeight: 800, color: color ?? C.ink }}>{formatTk(Number(value) || 0)}</span>
}

export function SectionHeading({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
      <h2 style={{ margin: 0, color: C.green, fontFamily: F.ui, fontSize: 17 }}>{title}</h2>
      {action}
    </div>
  )
}

export function ErrorPanel({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div role="alert" style={{ padding: 14, borderRadius: 10, background: 'rgba(164,68,46,.1)', color: C.danger, fontSize: 13 }}>
      <div>{message}</div>
      {retry && (
        <button type="button" onClick={retry} style={{ ...dangerButton, marginTop: 9 }}>
          আবার চেষ্টা করুন
        </button>
      )}
    </div>
  )
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <div style={{ padding: 24, textAlign: 'center', color: C.muted, fontSize: 13 }}>{children}</div>
}

// Single source for contribution-status wording and colour. Chips, filter
// dropdowns, and charts all read this so they cannot describe the same status
// differently. `chart` is the solid fill charts need; `bg` is the chip wash.
export const STATUS_META: Record<string, { text: string; color: string; bg: string; chart: string }> = {
  paid: { text: 'পরিশোধিত', color: C.green, bg: 'rgba(15,92,74,.12)', chart: C.green },
  partial: { text: 'আংশিক', color: C.goldInk, bg: 'rgba(201,162,39,.15)', chart: C.gold },
  unpaid: { text: 'অপরিশোধিত', color: C.danger, bg: 'rgba(164,68,46,.11)', chart: C.muted2 },
  overdue: { text: 'বকেয়া', color: C.danger, bg: 'rgba(164,68,46,.13)', chart: C.danger },
  not_due: { text: 'এখনও বাকি নয়', color: C.muted, bg: 'rgba(138,140,124,.12)', chart: C.muted },
  active: { text: 'সক্রিয়', color: C.green, bg: 'rgba(15,92,74,.12)', chart: C.green },
  inactive: { text: 'নিষ্ক্রিয়', color: C.muted, bg: 'rgba(138,140,124,.12)', chart: C.muted },
}

// The order the five contribution states are offered and charted in.
export const CONTRIBUTION_STATUSES = ['paid', 'partial', 'overdue', 'not_due', 'unpaid'] as const

export function StatusChip({ status }: { status: string }) {
  const c = STATUS_META[status] ?? { text: status, color: C.muted, bg: 'rgba(138,140,124,.12)', chart: C.muted }
  return <span style={{ display: 'inline-block', padding: '3px 8px', borderRadius: 999, fontSize: 10.5, fontWeight: 800, color: c.color, background: c.bg }}>{c.text}</span>
}

export function formatSafeDate(value?: string) {
  if (!value) return '—'
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('bn-BD', value.length > 10 ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' }).format(date)
}
