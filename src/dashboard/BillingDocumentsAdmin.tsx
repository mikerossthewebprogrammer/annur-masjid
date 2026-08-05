import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, ApiError, type BillingDocument } from '../api'
import { formatDateBn, toBn } from '../i18n'
import { C, F } from '../theme'
import { EmptyState, ErrorPanel } from './accountingUi'
import { card, fieldLabel, primaryBtn, subtleBtn } from './ui'
import { downloadBlob } from './csv'

const ACCEPTED_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
const MAX_FILE_BYTES = 15 * 1024 * 1024
const today = () => {
  const date = new Date()
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function BillingDocumentsAdmin() {
  const [documents, setDocuments] = useState<BillingDocument[]>([])
  const [file, setFile] = useState<File | null>(null)
  const [documentDate, setDocumentDate] = useState(today)
  const [note, setNote] = useState('')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [fileInputKey, setFileInputKey] = useState(0)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDate, setEditDate] = useState('')
  const [editNote, setEditNote] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await api.listBillingDocuments()
      setDocuments(result.documents)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'ডকুমেন্টের তালিকা লোড করা যায়নি।')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('bn')
    if (!needle) return documents
    return documents.filter((document) =>
      [document.name, document.note, document.documentDate, document.uploadedBy]
        .some((value) => String(value || '').toLocaleLowerCase('bn').includes(needle)),
    )
  }, [documents, query])

  async function upload(event: React.FormEvent) {
    event.preventDefault()
    setError('')
    if (!file) return setError('একটি ফাইল নির্বাচন করুন।')
    if (!ACCEPTED_TYPES.includes(file.type)) return setError('শুধু PDF, JPG, PNG বা WebP ফাইল আপলোড করুন।')
    if (file.size > MAX_FILE_BYTES) return setError('ফাইলের আকার ১৫ MB-এর বেশি হতে পারবে না।')
    setBusy(true)
    try {
      const result = await api.uploadBillingDocument(file, documentDate, note.trim())
      setDocuments((current) => [result.document, ...current])
      setFile(null)
      setDocumentDate(today())
      setNote('')
      setFileInputKey((value) => value + 1)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'ফাইল আপলোড করা যায়নি।')
    } finally {
      setBusy(false)
    }
  }

  function startEditing(document: BillingDocument) {
    setEditingId(document.id)
    setEditDate(document.documentDate)
    setEditNote(document.note)
  }

  async function saveMetadata(document: BillingDocument) {
    setBusy(true)
    setError('')
    try {
      const result = await api.updateBillingDocument(document.id, editDate, editNote.trim())
      setDocuments((current) => current.map((item) => item.id === document.id ? result.document : item))
      setEditingId(null)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'তথ্য হালনাগাদ করা যায়নি।')
    } finally {
      setBusy(false)
    }
  }

  async function download(document: BillingDocument) {
    setError('')
    try {
      const blob = await api.downloadBillingDocument(document.id)
      downloadBlob(document.name, blob)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'ফাইল ডাউনলোড করা যায়নি।')
    }
  }

  async function remove(document: BillingDocument) {
    if (!window.confirm(`“${document.name}” স্থায়ীভাবে মুছে ফেলবেন?`)) return
    setBusy(true)
    setError('')
    try {
      await api.deleteBillingDocument(document.id)
      setDocuments((current) => current.filter((item) => item.id !== document.id))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'ডকুমেন্ট মুছে ফেলা যায়নি।')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div style={{ marginBottom: 16 }}>
        <h1 style={{ margin: 0, color: C.green, fontFamily: F.ui, fontSize: 21 }}>রসিদ ও বিলিং ডকুমেন্ট</h1>
        <div style={{ marginTop: 4, color: C.muted, fontSize: 12 }}>রসিদ, বিল ও চালানের নিরাপদ ডিজিটাল সংগ্রহশালা</div>
      </div>

      <form onSubmit={upload} style={{ ...card, padding: 18, marginBottom: 18 }}>
        <div className="admin-form-grid" style={{ alignItems: 'start', gap: 14 }}>
          <div>
            <label htmlFor="billing-file" style={fieldLabel}>ডকুমেন্ট</label>
            <input
              key={fileInputKey}
              id="billing-file"
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp"
              onChange={(event) => setFile(event.target.files?.[0] || null)}
              style={fileInput}
              required
            />
            <div style={hint}>PDF বা ছবি · সর্বোচ্চ ১৫ MB</div>
          </div>
          <div>
            <label htmlFor="billing-date" style={fieldLabel}>ডকুমেন্টের তারিখ</label>
            <input id="billing-date" className="filter-input" type="date" value={documentDate} onChange={(event) => setDocumentDate(event.target.value)} required />
          </div>
          <div>
            <label htmlFor="billing-note" style={fieldLabel}>নোট (ঐচ্ছিক)</label>
            <textarea id="billing-note" className="filter-input" rows={3} maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} placeholder="পেমেন্ট, সরবরাহকারী বা কাজের বিবরণ…" style={{ resize: 'vertical' }} />
          </div>
        </div>
        <button type="submit" disabled={busy} style={{ ...primaryBtn, marginTop: 14, opacity: busy ? .65 : 1 }}>
          {busy ? 'আপলোড হচ্ছে…' : '↑ ডকুমেন্ট আপলোড করুন'}
        </button>
      </form>

      {error && <div style={{ marginBottom: 14 }}><ErrorPanel message={error} retry={load} /></div>}

      <section style={card}>
        <div className="admin-card-row" style={{ padding: 14, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', borderBottom: '1px solid rgba(15,92,74,.08)' }}>
          <div style={{ flex: 1, minWidth: 0, color: C.green, fontWeight: 800 }}>সংরক্ষিত ডকুমেন্ট · {toBn(documents.length)}</div>
          <label htmlFor="billing-search" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' }}>ডকুমেন্ট খুঁজুন</label>
          <input id="billing-search" className="filter-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="নাম, তারিখ বা নোট খুঁজুন…" style={{ width: 'min(100%, 290px)' }} />
        </div>

        {loading ? (
          <div aria-live="polite" style={{ padding: 30, textAlign: 'center', color: C.muted }}>ডকুমেন্ট লোড হচ্ছে…</div>
        ) : filtered.length === 0 ? (
          <EmptyState>{query ? 'এই অনুসন্ধানে কোনো ডকুমেন্ট পাওয়া যায়নি।' : 'এখনও কোনো ডকুমেন্ট আপলোড করা হয়নি।'}</EmptyState>
        ) : (
          <div>
            {filtered.map((document) => (
              <article key={document.id} style={{ padding: '15px 16px', borderBottom: '1px solid rgba(15,92,74,.08)' }}>
                {editingId === document.id ? (
                  <div className="admin-form-grid" style={{ gap: 12 }}>
                    <div>
                      <label htmlFor={`edit-date-${document.id}`} style={fieldLabel}>ডকুমেন্টের তারিখ</label>
                      <input id={`edit-date-${document.id}`} className="filter-input" type="date" value={editDate} onChange={(event) => setEditDate(event.target.value)} />
                    </div>
                    <div>
                      <label htmlFor={`edit-note-${document.id}`} style={fieldLabel}>নোট</label>
                      <textarea id={`edit-note-${document.id}`} className="filter-input" rows={2} maxLength={2000} value={editNote} onChange={(event) => setEditNote(event.target.value)} style={{ resize: 'vertical' }} />
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button type="button" disabled={busy || !editDate} onClick={() => void saveMetadata(document)} style={primaryBtn}>সংরক্ষণ</button>
                      <button type="button" onClick={() => setEditingId(null)} style={subtleBtn}>বাতিল</button>
                    </div>
                  </div>
                ) : (
                  <div className="admin-card-row" style={{ display: 'flex', gap: 13, alignItems: 'center', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', gap: 13, alignItems: 'center', flex: 1, minWidth: 0 }}>
                      <div aria-hidden="true" style={documentIcon}>{document.mimeType === 'application/pdf' ? 'PDF' : 'ছবি'}</div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ color: C.ink, fontWeight: 800, overflowWrap: 'anywhere' }}>{document.name}</div>
                        <div style={{ marginTop: 3, color: C.muted, fontSize: 11.5 }}>
                          {formatDateBn(document.documentDate)} · {formatSize(document.sizeBytes)}{document.uploadedBy ? ` · ${document.uploadedBy}` : ''}
                        </div>
                        {document.note && <div style={{ marginTop: 7, color: C.ink2, fontSize: 12.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{document.note}</div>}
                      </div>
                    </div>
                    <div className="admin-card-row__actions" style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
                      <button type="button" onClick={() => void download(document)} style={rowBtn}>ডাউনলোড</button>
                      <button type="button" onClick={() => startEditing(document)} style={rowBtn}>তারিখ/নোট</button>
                      <button type="button" disabled={busy} onClick={() => void remove(document)} style={{ ...rowBtn, color: C.danger }}>মুছুন</button>
                    </div>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${toBn(bytes)} B`
  if (bytes < 1024 * 1024) return `${toBn(Math.round(bytes / 1024))} KB`
  return `${toBn((bytes / (1024 * 1024)).toFixed(1))} MB`
}

const hint: React.CSSProperties = { marginTop: 5, color: C.muted2, fontSize: 10.5 }
const fileInput: React.CSSProperties = { width: '100%', fontFamily: F.ui, color: C.ink2, fontSize: 12 }
const documentIcon: React.CSSProperties = {
  width: 46, height: 46, display: 'grid', placeItems: 'center', flex: 'none', borderRadius: 11,
  background: 'rgba(15,92,74,.1)', color: C.green, fontSize: 10, fontWeight: 900,
}
const rowBtn: React.CSSProperties = {
  background: 'rgba(15,92,74,.08)', border: 'none', borderRadius: 8, padding: '7px 10px',
  fontSize: 11.5, fontWeight: 800, color: C.green, cursor: 'pointer', fontFamily: F.ui,
}
