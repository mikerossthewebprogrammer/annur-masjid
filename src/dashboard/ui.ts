import type { CSSProperties } from 'react'
import { C, F } from '../theme'

export const card: CSSProperties = {
  background: C.card,
  border: '1px solid rgba(184,145,46,.28)',
  borderRadius: 14,
  boxShadow: '0 6px 18px rgba(15,92,74,.06)',
}

export const fieldLabel: CSSProperties = {
  display: 'block',
  fontSize: 11,
  fontWeight: 700,
  letterSpacing: '.3px',
  color: C.muted,
  marginBottom: 5,
}

export const primaryBtn: CSSProperties = {
  background: C.green,
  color: C.cream,
  border: 'none',
  borderRadius: 9,
  padding: '10px 16px',
  fontWeight: 800,
  fontSize: 13.5,
  cursor: 'pointer',
  fontFamily: F.ui,
}

export const subtleBtn: CSSProperties = {
  background: 'rgba(15,92,74,.09)',
  color: C.green,
  border: 'none',
  borderRadius: 9,
  padding: '10px 16px',
  fontWeight: 700,
  fontSize: 13.5,
  cursor: 'pointer',
  fontFamily: F.ui,
}
