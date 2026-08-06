import { useCallback, useEffect, useRef, useState } from 'react'
import {
  api,
  ApiError,
  type ContributionMetrics,
  type ContributionPayment,
  type FamilyDetail,
  type FamilyDraft,
  type FamilyFilterOptions,
  type FamilySummary,
} from '../api'
import { ContributionMetricsPanel } from '../components/ContributionMetricsPanel'
import { formatTk, toBn } from '../i18n'
import { C, F } from '../theme'
import { card, fieldLabel, primaryBtn, subtleBtn } from './ui'
import { downloadText, makeCsv, parseCsv } from './csv'
import { useAuth } from '../auth/AuthContext'
import {
  compactButton,
  CONTRIBUTION_STATUSES,
  dangerButton,
  EmptyState,
  ErrorPanel,
  formatSafeDate,
  inputStyle,
  Money,
  SectionHeading,
  STATUS_META,
  StatusChip,
} from './accountingUi'

type FamilyId = FamilySummary['id']
type Member = FamilyDetail['members'][number]
type MemberDraft = { name: string; relation: string; phone: string; active: boolean }
type PaymentDraft = { requestId: string; date: string; method: string; reference: string; note: string }

const today = () => new Date().toISOString().slice(0, 10)
const thisYear = new Date().getFullYear()
const DEFAULT_FAMILY_CONTRIBUTION = 40

const emptyFamily = (): FamilyDraft => ({
  code: '',
  name: '',
  headName: '',
  phone: '',
  address: '',
  frequency: 'monthly',
  amount: DEFAULT_FAMILY_CONTRIBUTION,
  dueDay: 10,
  startDate: today(),
  active: true,
  notes: '',
})

const emptyMember = (): MemberDraft => ({ name: '', relation: '', phone: '', active: true })
const paymentRequestId = () => globalThis.crypto?.randomUUID?.() || `payment-${Date.now()}-${Math.random().toString(36).slice(2)}`
const emptyPayment = (): PaymentDraft => ({ requestId: paymentRequestId(), date: today(), method: 'cash', reference: '', note: '' })

export function FamiliesAdmin() {
  const { user } = useAuth()
  const canManage = user?.role === 'admin'
  const [families, setFamilies] = useState<FamilySummary[]>([])
  const [options, setOptions] = useState<FamilyFilterOptions>({ amounts: [], houses: [] })
  const [metrics, setMetrics] = useState<ContributionMetrics | null>(null)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('active')
  const [amount, setAmount] = useState('')
  const [house, setHouse] = useState('')
  const [year, setYear] = useState(thisYear)
  const [selectedId, setSelectedId] = useState<FamilyId | null>(null)
  const [detail, setDetail] = useState<FamilyDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [detailLoading, setDetailLoading] = useState(false)
  const [error, setError] = useState('')
  const [form, setForm] = useState<FamilyDraft | null>(null)
  const [formId, setFormId] = useState<FamilyId | null>(null)
  const [busy, setBusy] = useState(false)
  const importRef = useRef<HTMLInputElement>(null)

  const loadFamilies = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      // Metrics describe the whole roster, so they load alongside the filtered
      // list from the same year — the two can never show different years.
      const [result, metricsResult] = await Promise.all([
        api.listFamilies({
          search: search.trim(),
          year,
          status,
          amount: amount ? Number(amount) : undefined,
          house: house || undefined,
        }),
        api.getContributionMetrics(year),
      ])
      setFamilies(result.families)
      setOptions(result.options ?? { amounts: [], houses: [] })
      setMetrics(metricsResult.metrics)
    } catch (err) {
      setError(messageOf(err, 'পরিবারের তালিকা লোড করা যায়নি।'))
    } finally {
      setLoading(false)
    }
  }, [search, status, amount, house, year])

  const loadDetail = useCallback(async (id: FamilyId) => {
    setDetailLoading(true)
    setError('')
    try {
      const result = await api.getFamily(id, year)
      setDetail(result.family)
    } catch (err) {
      setError(messageOf(err, 'পরিবারের তথ্য লোড করা যায়নি।'))
    } finally {
      setDetailLoading(false)
    }
  }, [year])

  useEffect(() => {
    const timer = window.setTimeout(loadFamilies, 250)
    return () => window.clearTimeout(timer)
  }, [loadFamilies])

  useEffect(() => {
    if (selectedId != null) loadDetail(selectedId)
  }, [loadDetail, selectedId])

  function openNew() {
    setFormId(null)
    setForm(emptyFamily())
  }

  function openEdit(family: FamilySummary | FamilyDetail) {
    setFormId(family.id)
    setForm({
      code: family.code,
      name: family.name,
      headName: family.headName || '',
      phone: family.phone || '',
      address: 'address' in family ? family.address || '' : '',
      frequency: family.frequency,
      amount: family.amount,
      dueDay: 'dueDay' in family ? family.dueDay || 10 : 10,
      startDate: 'startDate' in family ? family.startDate || today() : today(),
      active: family.active,
      notes: 'notes' in family ? family.notes || '' : '',
    })
  }

  async function saveFamily() {
    if (!form || !form.code.trim() || !form.name.trim() || form.amount <= 0) {
      setError('পরিবার কোড, নাম এবং সঠিক চাঁদার পরিমাণ দিন।')
      return
    }
    setBusy(true)
    setError('')
    try {
      const result = formId == null ? await api.createFamily(form) : await api.updateFamily(formId, form)
      setForm(null)
      setFormId(null)
      await loadFamilies()
      setSelectedId(result.family.id)
      await loadDetail(result.family.id)
    } catch (err) {
      setError(messageOf(err, 'পরিবার সংরক্ষণ করা যায়নি।'))
    } finally {
      setBusy(false)
    }
  }

  async function importCsv(file: File) {
    setBusy(true)
    setError('')
    try {
      const rows = parseCsv(await file.text())
      if (rows.length < 2) throw new Error('CSV ফাইলে কোনো পরিবার নেই।')
      const headers = rows[0].map((value) => value.trim().toLowerCase())
      const required = ['code', 'name']
      if (required.some((key) => !headers.includes(key))) throw new Error('CSV-তে code এবং name কলাম থাকতে হবে।')
      const valueAt = (row: string[], key: string) => row[headers.indexOf(key)]?.trim() || ''
      const drafts: FamilyDraft[] = rows.slice(1).map((row) => ({
        code: valueAt(row, 'code'),
        name: valueAt(row, 'name'),
        headName: valueAt(row, 'headname'),
        phone: valueAt(row, 'phone'),
        address: valueAt(row, 'address'),
        frequency: valueAt(row, 'frequency').toLowerCase() === 'annual' ? 'annual' : 'monthly',
        amount: Number(valueAt(row, 'amount')) || DEFAULT_FAMILY_CONTRIBUTION,
        dueDay: Number(valueAt(row, 'dueday')) || 10,
        startDate: valueAt(row, 'startdate') || today(),
        active: !['false', '0', 'no', 'inactive'].includes(valueAt(row, 'active').toLowerCase()),
        notes: valueAt(row, 'notes'),
      }))
      const result = await api.importFamilies(drafts)
      alert(`${toBn(result.imported)}টি পরিবার ইমপোর্ট হয়েছে${result.errors?.length ? `, ${toBn(result.errors.length)}টি ত্রুটি` : ''}।`)
      await loadFamilies()
    } catch (err) {
      setError(messageOf(err, 'CSV ইমপোর্ট করা যায়নি।'))
    } finally {
      setBusy(false)
      if (importRef.current) importRef.current.value = ''
    }
  }

  function exportCsv() {
    const rows: unknown[][] = [[
      'code', 'name', 'headName', 'phone', 'frequency', 'amount', 'active', 'members', 'expected', 'paid', 'outstanding', 'lastPaymentDate',
    ]]
    families.forEach((family) => rows.push([
      family.code, family.name, family.headName || '', family.phone || '', family.frequency, family.amount,
      family.active, family.memberCount || 0, family.expected || 0, family.paid || 0, family.outstanding || 0, family.lastPaymentDate || '',
    ]))
    downloadText(`families-${year}.csv`, makeCsv(rows))
  }

  async function refreshDetail() {
    await Promise.all([loadFamilies(), selectedId == null ? Promise.resolve() : loadDetail(selectedId)])
  }

  if (selectedId != null) {
    return (
      <div>
        <button type="button" onClick={() => { setSelectedId(null); setDetail(null) }} style={{ ...subtleBtn, marginBottom: 14 }}>← পরিবারের তালিকা</button>
        {error && <ErrorPanel message={error} retry={() => loadDetail(selectedId)} />}
        {detailLoading || !detail ? (
          <div style={{ padding: 36, textAlign: 'center', color: C.muted }}>পরিবারের তথ্য লোড হচ্ছে…</div>
        ) : (
          <FamilyDetailView
            family={detail}
            year={year}
            setYear={setYear}
            canManage={canManage}
            onEdit={() => openEdit(detail)}
            onRefresh={refreshDetail}
            onError={setError}
          />
        )}
        {form && <FamilyForm draft={form} setDraft={setForm} editing onSave={saveFamily} onClose={() => setForm(null)} busy={busy} />}
      </div>
    )
  }

  return (
    <div>
      <div className="admin-page-head">
        <div>
          <h1 style={{ margin: 0, color: C.green, fontFamily: F.ui, fontSize: 21 }}>পরিবার ও চাঁদা</h1>
          <div style={{ color: C.muted, fontSize: 12, marginTop: 3 }}>মহল্লার পরিবার, সদস্য এবং মাসিক/বার্ষিক পরিশোধ</div>
        </div>
        <div className="admin-action-group">
          <input ref={importRef} type="file" accept=".csv,text/csv" hidden onChange={(event) => event.target.files?.[0] && importCsv(event.target.files[0])} />
          {canManage && <button type="button" disabled={busy} onClick={() => importRef.current?.click()} style={subtleBtn}>CSV ইমপোর্ট</button>}
          <button type="button" onClick={exportCsv} style={subtleBtn}>CSV এক্সপোর্ট</button>
          {canManage && <button type="button" onClick={openNew} style={primaryBtn}>+ নতুন পরিবার</button>}
        </div>
      </div>

      {metrics && <ContributionMetricsPanel metrics={metrics} />}

      <div style={{ ...card, padding: 13, marginBottom: 14 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,180px),1fr))', gap: 9 }}>
          <input aria-label="পরিবার অনুসন্ধান" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="কোড, নাম বা ফোন দিয়ে খুঁজুন…" style={inputStyle} />
          <select aria-label="পরিবারের অবস্থা" value={status} onChange={(event) => setStatus(event.target.value)} style={inputStyle}>
            <option value="all">সব পরিবার</option>
            <option value="active">সক্রিয়</option>
            <option value="inactive">নিষ্ক্রিয়</option>
            {CONTRIBUTION_STATUSES.map((value) => (
              <option key={value} value={value}>{STATUS_META[value].text}</option>
            ))}
          </select>
          <select aria-label="চাঁদার হার" value={amount} onChange={(event) => setAmount(event.target.value)} style={inputStyle}>
            <option value="">সব হার</option>
            {options.amounts.map((value) => <option key={value} value={value}>{formatTk(value)}</option>)}
          </select>
          <select aria-label="বাড়ি" value={house} onChange={(event) => setHouse(event.target.value)} style={inputStyle}>
            <option value="">সব বাড়ি</option>
            {options.houses.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
          <select aria-label="চাঁদার বছর" value={year} onChange={(event) => setYear(Number(event.target.value))} style={inputStyle}>
            {yearOptions().map((value) => <option key={value} value={value}>{toBn(value)}</option>)}
          </select>
        </div>
      </div>

      {error && <ErrorPanel message={error} retry={loadFamilies} />}
      {form && <FamilyForm draft={form} setDraft={setForm} editing={formId != null} onSave={saveFamily} onClose={() => setForm(null)} busy={busy} />}

      <div style={{ ...card, overflow: 'hidden', marginTop: error || form ? 14 : 0 }}>
        {loading ? <div style={{ padding: 30, textAlign: 'center', color: C.muted }}>তালিকা লোড হচ্ছে…</div> : families.length === 0 ? <EmptyState>কোনো পরিবার পাওয়া যায়নি।</EmptyState> : families.map((family) => (
          <button className="admin-card-row" key={family.id} type="button" onClick={() => setSelectedId(family.id)} style={familyRow}>
            <div style={{ flex: '1 1 210px', minWidth: 0, textAlign: 'left' }}>
              <div style={{ color: C.ink, fontWeight: 800, fontSize: 14 }}>{family.name} <span style={{ color: C.muted, fontSize: 10.5 }}>({family.code})</span></div>
              <div style={{ color: C.muted, fontSize: 11 }}>
                {family.address || 'বাড়ি নেই'} · {family.phone || 'ফোন নেই'} · {toBn(family.memberCount || 0)} জন
              </div>
            </div>
            <div className="admin-card-row__field" style={{ minWidth: 100, textAlign: 'left' }}>
              <div style={miniLabel}>চাঁদা</div>
              <div><Money value={family.amount} /> <span style={{ color: C.muted, fontSize: 10 }}>/{family.frequency === 'annual' ? 'বছর' : 'মাস'}</span></div>
            </div>
            <div className="admin-card-row__field" style={{ minWidth: 94, textAlign: 'left' }}>
              <div style={miniLabel}>বকেয়া</div>
              <div><Money value={family.outstanding || 0} color={(family.outstanding || 0) > 0 ? C.danger : C.green} /></div>
            </div>
            {/* Chip and chevron travel together so the chevron does not land on
                a line of its own once the row stacks. */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <StatusChip status={family.active ? (family.status || ((family.outstanding || 0) > 0 ? 'overdue' : 'active')) : 'inactive'} />
              <span aria-hidden="true" style={{ color: C.green, fontWeight: 800 }}>›</span>
            </div>
          </button>
        ))}
      </div>
    </div>
  )
}

function FamilyForm({ draft, setDraft, editing, onSave, onClose, busy }: {
  draft: FamilyDraft
  setDraft: (value: FamilyDraft | null) => void
  editing: boolean
  onSave: () => void
  onClose: () => void
  busy: boolean
}) {
  const patch = (value: Partial<FamilyDraft>) => setDraft({ ...draft, ...value })
  return (
    <section style={{ ...card, padding: 17, marginBottom: 14 }}>
      <SectionHeading title={editing ? 'পরিবার সম্পাদনা' : 'নতুন পরিবার'} />
      <div style={{ margin: '-2px 0 13px', padding: '9px 11px', borderRadius: 9, background: 'rgba(201,162,39,.09)', color: C.ink2, fontSize: 11.5 }}>
        চাঁদা পুরো পরিবারের জন্য একবার নির্ধারিত হবে—পরিবারে সদস্য যতজনই থাকুক, পরিমাণ সদস্য সংখ্যা দিয়ে গুণ হবে না।
      </div>
      <div className="admin-form-grid">
        <Field label="পরিবার কোড *"><input value={draft.code} onChange={(e) => patch({ code: e.target.value })} placeholder="F-001" style={inputStyle} /></Field>
        <Field label="পরিবারের নাম *"><input value={draft.name} onChange={(e) => patch({ name: e.target.value })} style={inputStyle} /></Field>
        <Field label="পরিবার প্রধান"><input value={draft.headName} onChange={(e) => patch({ headName: e.target.value })} style={inputStyle} /></Field>
        <Field label="ফোন"><input type="tel" value={draft.phone} onChange={(e) => patch({ phone: e.target.value })} style={inputStyle} /></Field>
        <Field label="চাঁদার ধরন"><select value={draft.frequency} onChange={(e) => patch({ frequency: e.target.value as FamilyDraft['frequency'] })} style={inputStyle}><option value="monthly">মাসিক</option><option value="annual">বার্ষিক</option></select></Field>
        <Field label="পুরো পরিবারের প্রতি সময়ের চাঁদা (৳)"><input type="number" min={1} value={draft.amount || ''} onChange={(e) => patch({ amount: Number(e.target.value) })} style={inputStyle} /></Field>
        <Field label="পরিশোধের শেষ দিন"><input type="number" min={1} max={28} value={draft.dueDay} onChange={(e) => patch({ dueDay: Number(e.target.value) })} style={inputStyle} /></Field>
        <Field label="চাঁদা শুরুর তারিখ"><input type="date" value={draft.startDate} onChange={(e) => patch({ startDate: e.target.value })} style={inputStyle} /></Field>
        <Field label="অবস্থা"><select value={draft.active ? 'yes' : 'no'} onChange={(e) => patch({ active: e.target.value === 'yes' })} style={inputStyle}><option value="yes">সক্রিয়</option><option value="no">নিষ্ক্রিয়</option></select></Field>
        <Field label="ঠিকানা" wide><textarea value={draft.address} onChange={(e) => patch({ address: e.target.value })} rows={2} style={inputStyle} /></Field>
        <Field label="নোট" wide><textarea value={draft.notes} onChange={(e) => patch({ notes: e.target.value })} rows={2} style={inputStyle} /></Field>
      </div>
      <div style={{ display: 'flex', gap: 9, marginTop: 14 }}>
        <button type="button" disabled={busy} onClick={onSave} style={{ ...primaryBtn, opacity: busy ? .65 : 1 }}>{busy ? 'সংরক্ষণ হচ্ছে…' : 'সংরক্ষণ'}</button>
        <button type="button" onClick={onClose} style={subtleBtn}>বাতিল</button>
      </div>
    </section>
  )
}

function FamilyDetailView({ family, year, setYear, canManage, onEdit, onRefresh, onError }: {
  family: FamilyDetail
  year: number
  setYear: (value: number) => void
  canManage: boolean
  onEdit: () => void
  onRefresh: () => Promise<void>
  onError: (value: string) => void
}) {
  return (
    <div style={{ display: 'grid', gap: 15 }}>
      <section style={{ ...card, padding: 17 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 10, flexWrap: 'wrap' }}>
          <div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <h1 style={{ margin: 0, color: C.green, fontFamily: F.ui, fontSize: 21 }}>{family.name}</h1>
              <StatusChip status={family.active ? 'active' : 'inactive'} />
            </div>
            <div style={{ color: C.muted, fontSize: 11.5, marginTop: 4 }}>{family.code} · {family.headName || 'পরিবার প্রধান নেই'} · {family.phone || 'ফোন নেই'}</div>
            {family.address && <div style={{ color: C.ink2, fontSize: 12, marginTop: 7 }}>{family.address}</div>}
          </div>
          {canManage && <button type="button" onClick={onEdit} style={compactButton}>পরিবার সম্পাদনা</button>}
        </div>
        <div className="admin-info-strip" style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid rgba(15,92,74,.08)' }}>
          <Info label="পুরো পরিবারের চাঁদা" value={`${formatTk(family.amount)} / ${family.frequency === 'annual' ? 'বছর' : 'মাস'}`} />
          <Info label="শেষ দিন" value={`প্রতি সময়ের ${toBn(family.dueDay || 10)} তারিখ`} />
          <Info label="শুরু" value={formatSafeDate(family.startDate)} />
          {family.notes && <Info label="নোট" value={family.notes} />}
        </div>
      </section>

      <MembersSection family={family} canManage={canManage} onRefresh={onRefresh} onError={onError} />
      <ContributionSection family={family} year={year} setYear={setYear} canVoid={canManage} onRefresh={onRefresh} onError={onError} />
    </div>
  )
}

function MembersSection({ family, canManage, onRefresh, onError }: { family: FamilyDetail; canManage: boolean; onRefresh: () => Promise<void>; onError: (value: string) => void }) {
  const [editing, setEditing] = useState<Member['id'] | '' | null>(null)
  const [draft, setDraft] = useState<MemberDraft>(emptyMember())
  const [busy, setBusy] = useState(false)
  const openEdit = (member: Member) => { setEditing(member.id); setDraft({ name: member.name, relation: member.relation || '', phone: member.phone || '', active: member.active !== false }) }
  async function save() {
    if (!draft.name.trim()) return onError('সদস্যের নাম দিন।')
    setBusy(true)
    try {
      if (editing === '') await api.addFamilyMember(family.id, draft)
      else if (editing != null) await api.updateFamilyMember(family.id, editing, draft)
      setEditing(null); setDraft(emptyMember()); await onRefresh()
    } catch (err) { onError(messageOf(err, 'সদস্য সংরক্ষণ করা যায়নি।')) } finally { setBusy(false) }
  }
  async function remove(member: Member) {
    if (!confirm(`${member.name}-কে পরিবারের তালিকা থেকে সরাবেন?`)) return
    try { await api.deleteFamilyMember(family.id, member.id); await onRefresh() } catch (err) { onError(messageOf(err, 'সদস্য সরানো যায়নি।')) }
  }
  return (
    <section style={{ ...card, padding: 17 }}>
      <SectionHeading title={`পরিবারের সদস্য (${toBn(family.members.length)})`} action={canManage ? <button type="button" onClick={() => { setEditing(''); setDraft(emptyMember()) }} style={compactButton}>+ সদস্য যোগ</button> : undefined} />
      {editing != null && (
        <div className="admin-form-grid" style={{ padding: 12, marginBottom: 12, borderRadius: 10, background: 'rgba(15,92,74,.045)' }}>
          <Field label="নাম *"><input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} style={inputStyle} /></Field>
          <Field label="সম্পর্ক"><input value={draft.relation} onChange={(e) => setDraft({ ...draft, relation: e.target.value })} placeholder="পিতা / মাতা / সন্তান" style={inputStyle} /></Field>
          <Field label="ফোন"><input value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} style={inputStyle} /></Field>
          <Field label="অবস্থা"><select value={draft.active ? 'yes' : 'no'} onChange={(e) => setDraft({ ...draft, active: e.target.value === 'yes' })} style={inputStyle}><option value="yes">সক্রিয়</option><option value="no">নিষ্ক্রিয়</option></select></Field>
          <div style={{ display: 'flex', alignItems: 'end', gap: 8 }}><button type="button" disabled={busy} onClick={save} style={compactButton}>সংরক্ষণ</button><button type="button" onClick={() => setEditing(null)} style={compactButton}>বাতিল</button></div>
        </div>
      )}
      {family.members.length === 0 ? <EmptyState>এখনও কোনো সদস্য যোগ করা হয়নি।</EmptyState> : family.members.map((member) => (
        <div className="admin-card-row" key={member.id} style={listRow}>
          <div style={{ flex: 1, minWidth: 0 }}><strong>{member.name}</strong><div style={{ color: C.muted, fontSize: 10.5 }}>{member.relation || 'সম্পর্ক নেই'} · {member.phone || 'ফোন নেই'}</div></div>
          <div className="admin-card-row__actions" style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <StatusChip status={member.active === false ? 'inactive' : 'active'} />
            {canManage && <button type="button" onClick={() => openEdit(member)} style={compactButton}>সম্পাদনা</button>}
            {canManage && <button type="button" onClick={() => remove(member)} style={dangerButton}>সরান</button>}
          </div>
        </div>
      ))}
    </section>
  )
}

function ContributionSection({ family, year, setYear, canVoid, onRefresh, onError }: { family: FamilyDetail; year: number; setYear: (value: number) => void; canVoid: boolean; onRefresh: () => Promise<void>; onError: (value: string) => void }) {
  const [showPayment, setShowPayment] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [allocations, setAllocations] = useState<Record<string, number>>({})
  const [payment, setPayment] = useState<PaymentDraft>(emptyPayment())
  const [reminderPeriod, setReminderPeriod] = useState('')
  const [reminderNote, setReminderNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [receipt, setReceipt] = useState<ContributionPayment | null>(null)
  const [voidTarget, setVoidTarget] = useState<ContributionPayment | null>(null)
  const [voidReason, setVoidReason] = useState('')
  const total = selected.reduce((sum, key) => sum + (Number(allocations[key]) || 0), 0)

  // The receipt is rendered into this document and printed, rather than written
  // into a popup window. A popup carries no viewport meta tag, so a phone lays
  // it out at the ~980px default and shows it zoomed out, and mobile browsers
  // ignore the window size and replace the dashboard with a full tab.
  useEffect(() => {
    if (!receipt) return
    const clear = () => setReceipt(null)
    window.addEventListener('afterprint', clear)
    // Let the print section commit before the dialog opens. This is a timeout
    // rather than requestAnimationFrame deliberately: rAF does not fire while a
    // tab is hidden or throttled, which would render the receipt and then never
    // print it — a silent dead end. print() forces its own layout, so waiting
    // for a screen paint buys nothing.
    const frame = window.setTimeout(() => window.print(), 50)
    // afterprint does not fire everywhere, and a receipt left mounted would be
    // what a later manual print picked up instead of the screen. Clearing on a
    // delay bounds that without unmounting while the sheet is still rendering.
    const fallback = window.setTimeout(clear, 60000)
    return () => {
      window.removeEventListener('afterprint', clear)
      window.clearTimeout(frame)
      window.clearTimeout(fallback)
    }
  }, [receipt])

  function togglePeriod(key: string, outstanding: number) {
    setSelected((current) => current.includes(key) ? current.filter((value) => value !== key) : [...current, key])
    setAllocations((current) => ({ ...current, [key]: current[key] ?? Math.max(0, outstanding) }))
  }
  async function recordPayment() {
    if (!selected.length || total <= 0) return onError('কমপক্ষে একটি সময়কাল এবং পরিমাণ নির্বাচন করুন।')
    setBusy(true)
    try {
      await api.recordFamilyPayment(family.id, {
        ...payment,
        amount: total,
        allocations: selected.map((periodKey) => ({ periodKey, amount: Number(allocations[periodKey]) || 0 })).filter((item) => item.amount > 0),
      })
      setShowPayment(false); setSelected([]); setAllocations({}); setPayment(emptyPayment()); await onRefresh()
    } catch (err) { onError(messageOf(err, 'পেমেন্ট রেকর্ড করা যায়নি।')) } finally { setBusy(false) }
  }
  async function confirmVoid() {
    const reason = voidReason.trim()
    if (!voidTarget || !reason) return
    setBusy(true)
    try {
      await api.voidFamilyPayment(voidTarget.id, reason)
      setVoidTarget(null); setVoidReason('')
      await onRefresh()
    } catch (err) { onError(messageOf(err, 'পেমেন্ট বাতিল করা যায়নি।')) } finally { setBusy(false) }
  }
  async function logReminder() {
    if (!reminderPeriod || !reminderNote.trim()) return onError('সময়কাল এবং স্মরণের নোট দিন।')
    setBusy(true)
    try { await api.logFamilyReminder(family.id, { periodKey: reminderPeriod, note: reminderNote.trim() }); setReminderNote(''); await onRefresh() } catch (err) { onError(messageOf(err, 'স্মরণ রেকর্ড করা যায়নি।')) } finally { setBusy(false) }
  }
  return (
    <>
      <section style={{ ...card, padding: 17 }}>
        <SectionHeading title="পরিবারের চাঁদার অবস্থা" action={<div className="admin-action-group" style={{ gap: 8 }}><select className="admin-input--compact" aria-label="চাঁদার বছর" value={year} onChange={(e) => setYear(Number(e.target.value))} style={inputStyle}>{yearOptions().map((value) => <option key={value}>{value}</option>)}</select><button type="button" onClick={() => setShowPayment((value) => !value)} style={primaryBtn}>+ পেমেন্ট রেকর্ড</button></div>} />
        {showPayment && (
          <div className="admin-payment-panel" style={{ padding: 13, borderRadius: 10, background: 'rgba(15,92,74,.045)', marginBottom: 14 }}>
            <div style={{ fontSize: 12.5, fontWeight: 800, color: C.green, marginBottom: 10 }}>যে মাস/বছরের জন্য পেমেন্ট, সেগুলো বেছে প্রতিটির বরাদ্দ লিখুন</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(145px,1fr))', gap: 8 }}>
              {family.periods.map((period) => (
                <div key={period.key} style={{ padding: 9, opacity: period.outstanding <= 0 ? .55 : 1, border: `1px solid ${selected.includes(period.key) ? C.gold : 'rgba(15,92,74,.15)'}`, borderRadius: 9, background: selected.includes(period.key) ? 'rgba(201,162,39,.08)' : '#fff' }}>
                  {/* The label covers the period name and its outstanding line, so
                      the whole cell toggles rather than only the checkbox. The
                      allocation field stays outside it — a number input nested in
                      a label is one stray tap away from toggling the period off. */}
                  <label style={{ display: 'block', cursor: period.outstanding <= 0 ? 'default' : 'pointer' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, fontWeight: 700 }}><input type="checkbox" disabled={period.outstanding <= 0} checked={selected.includes(period.key)} onChange={() => togglePeriod(period.key, period.outstanding)} />{period.label}</span>
                    <div style={{ color: C.muted, fontSize: 10.5, margin: '4px 0' }}>বকেয়া {formatTk(period.outstanding)}</div>
                  </label>
                  {selected.includes(period.key) && <input className="admin-input--compact" aria-label={`${period.label} বরাদ্দ`} type="number" min={0} max={period.outstanding || undefined} value={allocations[period.key] || ''} onChange={(e) => setAllocations({ ...allocations, [period.key]: Number(e.target.value) })} style={inputStyle} />}
                </div>
              ))}
            </div>
            <div className="admin-form-grid" style={{ marginTop: 11 }}>
              <Field label="তারিখ"><input type="date" value={payment.date} onChange={(e) => setPayment({ ...payment, date: e.target.value })} style={inputStyle} /></Field>
              <Field label="পদ্ধতি"><select value={payment.method} onChange={(e) => setPayment({ ...payment, method: e.target.value })} style={inputStyle}><option value="cash">নগদ</option><option value="bkash">বিকাশ</option><option value="bank">ব্যাংক</option><option value="other">অন্যান্য</option></select></Field>
              <Field label="রেফারেন্স"><input value={payment.reference} onChange={(e) => setPayment({ ...payment, reference: e.target.value })} style={inputStyle} /></Field>
              <Field label="নোট"><input value={payment.note} onChange={(e) => setPayment({ ...payment, note: e.target.value })} style={inputStyle} /></Field>
            </div>
            <div className="admin-payment-total" style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 12, flexWrap: 'wrap' }}><strong>মোট: {formatTk(total)}</strong><button type="button" disabled={busy} onClick={recordPayment} style={primaryBtn}>{busy ? 'সংরক্ষণ হচ্ছে…' : 'পেমেন্ট সংরক্ষণ'}</button><button type="button" onClick={() => setShowPayment(false)} style={subtleBtn}>বাতিল</button></div>
          </div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(145px,1fr))', gap: 8 }}>
          {family.periods.map((period) => <div key={period.key} style={{ padding: 11, border: '1px solid rgba(15,92,74,.11)', borderRadius: 10 }}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 5 }}><strong style={{ fontSize: 12.5 }}>{period.label}</strong><StatusChip status={period.status} /></div><div style={{ marginTop: 7, color: C.muted, fontSize: 10.5 }}>প্রাপ্য {formatTk(period.expected)} · জমা {formatTk(period.paid)}</div><div style={{ marginTop: 4, color: period.outstanding > 0 ? C.danger : C.green, fontWeight: 800, fontSize: 12 }}>বাকি {formatTk(period.outstanding)}</div></div>)}
        </div>
      </section>

      <section style={{ ...card, padding: 17 }}>
        <SectionHeading title="পেমেন্ট ইতিহাস" />
        {family.payments.length === 0 ? <EmptyState>এখনও কোনো পেমেন্ট নেই।</EmptyState> : family.payments.map((item) => (
          <div className="admin-card-row" key={item.id} style={{ ...listRow, opacity: item.voided ? .55 : 1 }}>
            <div style={{ flex: 1, minWidth: 0 }}><strong>{formatTk(item.amount)}</strong> · {methodLabel(item.method)}<div style={{ color: C.muted, fontSize: 10.5 }}>{formatSafeDate(item.date)} · {item.allocations.map((a) => `${a.periodKey}: ${formatTk(a.amount)}`).join(', ') || 'বরাদ্দ নেই'}{item.reference ? ` · ${item.reference}` : ''}</div>{item.voided && <div style={{ color: C.danger, fontSize: 10.5 }}>বাতিল: {item.voidReason}</div>}</div>
            {!item.voided && (
              <div className="admin-card-row__actions" style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                <button type="button" onClick={() => setReceipt(item)} style={compactButton}>রসিদ</button>
                {canVoid && <button type="button" onClick={() => { setVoidTarget(item); setVoidReason('') }} style={dangerButton}>বাতিল করুন</button>}
              </div>
            )}
          </div>
        ))}
      </section>

      <section style={{ ...card, padding: 17 }}>
        <SectionHeading title="স্মরণ নথি" />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,190px),1fr))', gap: 8, alignItems: 'end' }}>
          <Field label="সময়কাল"><select value={reminderPeriod} onChange={(e) => setReminderPeriod(e.target.value)} style={inputStyle}><option value="">বেছে নিন</option>{family.periods.map((period) => <option key={period.key} value={period.key}>{period.label}</option>)}</select></Field>
          <Field label="ফোন/সাক্ষাতের নোট"><input value={reminderNote} onChange={(e) => setReminderNote(e.target.value)} placeholder="কখন ও কীভাবে জানানো হয়েছে" style={inputStyle} /></Field>
          <button type="button" disabled={busy} onClick={logReminder} style={subtleBtn}>স্মরণ সংরক্ষণ</button>
        </div>
        {(family.reminders || []).map((item) => <div key={item.id} style={listRow}><div><strong>{item.periodKey}</strong> · {item.note}<div style={{ color: C.muted, fontSize: 10.5 }}>{formatSafeDate(item.createdAt)}{item.actor ? ` · ${item.actor}` : ''}</div></div></div>)}
      </section>

      {voidTarget && (
        <div className="admin-modal" style={{ zIndex: 90, background: 'rgba(10,64,52,.55)' }} role="dialog" aria-modal="true" aria-labelledby="void-title">
          <div className="admin-modal__card" style={{ maxWidth: 380, background: C.cream, borderRadius: 16, border: `1px solid ${C.gold}`, padding: 22 }}>
            <div id="void-title" style={{ fontFamily: F.ui, fontWeight: 700, fontSize: 17, color: C.green, marginBottom: 4 }}>পেমেন্ট বাতিল করুন</div>
            <div style={{ color: C.muted, fontSize: 12, marginBottom: 14 }}>{formatTk(voidTarget.amount)} · {formatSafeDate(voidTarget.date)}</div>

            <label htmlFor="void-reason" style={fieldLabel}>পেমেন্ট বাতিল করার কারণ লিখুন</label>
            <textarea id="void-reason" className="filter-input" rows={3} value={voidReason} onChange={(event) => setVoidReason(event.target.value)} style={{ resize: 'vertical' }} autoFocus />

            <div className="admin-action-group" style={{ marginTop: 16 }}>
              <button type="button" disabled={busy || !voidReason.trim()} onClick={confirmVoid} style={{ ...dangerButton, opacity: busy || !voidReason.trim() ? 0.6 : 1 }}>
                {busy ? 'বাতিল হচ্ছে…' : 'বাতিল করুন'}
              </button>
              <button type="button" onClick={() => { setVoidTarget(null); setVoidReason('') }} style={subtleBtn}>ফিরে যান</button>
            </div>
          </div>
        </div>
      )}

      {receipt && <Receipt family={family} payment={receipt} />}
    </>
  )
}

// Printed, never shown on screen — .admin-receipt is display:none outside an
// @media print context. Rendered as JSX so React escapes the household name,
// note and reference; the old string-built popup needed a manual escapeHtml.
function Receipt({ family, payment }: { family: FamilyDetail; payment: ContributionPayment }) {
  return (
    <section className="admin-receipt" aria-hidden="true">
      <h1>সোনারগাঁও সরকারবাড়ী জামে মসজিদ</h1>
      <div className="admin-receipt__meta">পারিবারিক চাঁদার রসিদ · #{payment.id}</div>
      <p>
        <strong>পরিবার:</strong> {family.name} ({family.code})<br />
        <strong>তারিখ:</strong> {formatSafeDate(payment.date)}<br />
        <strong>পদ্ধতি:</strong> {methodLabel(payment.method)}
        {payment.reference ? <><br /><strong>রেফারেন্স:</strong> {payment.reference}</> : null}
      </p>
      <table>
        <thead>
          <tr><th>সময়কাল</th><th style={{ textAlign: 'right' }}>পরিমাণ</th></tr>
        </thead>
        <tbody>
          {payment.allocations.map((item) => (
            <tr key={item.periodKey}>
              <td>{item.periodKey}</td>
              <td style={{ textAlign: 'right' }}>{formatTk(item.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="admin-receipt__total">মোট: {formatTk(payment.amount)}</div>
      {payment.note && <p><strong>নোট:</strong> {payment.note}</p>}
      <div className="admin-receipt__footer">আদায়কারীর স্বাক্ষর</div>
    </section>
  )
}

function Field({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return <label style={{ ...(wide ? { gridColumn: '1 / -1' } : {}) }}><span style={fieldLabel}>{label}</span>{children}</label>
}

function Info({ label, value }: { label: string; value: string }) {
  return <div><div style={miniLabel}>{label}</div><div style={{ color: C.ink, fontSize: 12.5, fontWeight: 700 }}>{value}</div></div>
}

function yearOptions() {
  return Array.from({ length: 7 }, (_, index) => thisYear - 3 + index)
}

function methodLabel(method: string) {
  return ({ cash: 'নগদ', bkash: 'বিকাশ', bank: 'ব্যাংক', other: 'অন্যান্য' } as Record<string, string>)[method] || method
}

function messageOf(error: unknown, fallback: string) {
  return error instanceof ApiError || error instanceof Error ? error.message : fallback
}

const listRow: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 9, padding: '10px 2px', borderBottom: '1px solid rgba(15,92,74,.08)', flexWrap: 'wrap', fontSize: 12.5 }
const miniLabel: React.CSSProperties = { color: C.muted, fontSize: 10.5, fontWeight: 700, marginBottom: 2 }
const familyRow: React.CSSProperties = { width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', border: 0, borderBottom: '1px solid rgba(15,92,74,.08)', background: 'transparent', cursor: 'pointer', fontFamily: F.ui, flexWrap: 'wrap' }
