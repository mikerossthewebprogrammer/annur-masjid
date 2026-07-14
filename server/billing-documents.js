import { basename, extname } from 'node:path'

export const MAX_BILLING_DOCUMENT_BYTES = 15 * 1024 * 1024

const MIME_EXTENSIONS = new Map([
  ['application/pdf', new Set(['.pdf'])],
  ['image/jpeg', new Set(['.jpg', '.jpeg'])],
  ['image/png', new Set(['.png'])],
  ['image/webp', new Set(['.webp'])],
])

export function cleanDocumentName(value) {
  return basename(String(value ?? ''))
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 255)
}

export function validateBillingDocument({ name, documentDate, mimeType, contents, isDate }) {
  const cleanName = cleanDocumentName(name)
  if (!cleanName) return 'ফাইলের নাম প্রয়োজন'
  if (!isDate(documentDate)) return 'সঠিক তারিখ দিন'
  const extensions = MIME_EXTENSIONS.get(mimeType)
  if (!extensions) return 'শুধু PDF, JPG, PNG বা WebP ফাইল আপলোড করুন'
  if (!extensions.has(extname(cleanName).toLowerCase())) return 'ফাইলের ধরন ও নাম মিলছে না'
  if (!Buffer.isBuffer(contents) || contents.length === 0) return 'ফাইলটি খালি'
  if (!matchesFileSignature(mimeType, contents)) return 'ফাইলটির আসল ধরন যাচাই করা যায়নি'
  return null
}

function matchesFileSignature(mimeType, contents) {
  if (mimeType === 'application/pdf') return contents.subarray(0, 5).equals(Buffer.from('%PDF-'))
  if (mimeType === 'image/jpeg') return contents.length >= 3 && contents[0] === 0xff && contents[1] === 0xd8 && contents[2] === 0xff
  if (mimeType === 'image/png') return contents.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  if (mimeType === 'image/webp') {
    return contents.subarray(0, 4).toString('ascii') === 'RIFF' && contents.subarray(8, 12).toString('ascii') === 'WEBP'
  }
  return false
}

export function extensionForDocument(mimeType) {
  return MIME_EXTENSIONS.get(mimeType)?.values().next().value ?? ''
}

export function billingDocumentToApi(row) {
  return {
    id: row.id,
    name: row.original_name,
    documentDate: row.document_date,
    note: row.note,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    createdAt: row.created_at,
    uploadedBy: row.uploaded_by_name || null,
  }
}

export function attachmentDisposition(name) {
  const fallback = cleanDocumentName(name).replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_') || 'document'
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(cleanDocumentName(name))}`
}
