import { useState } from 'react'
import { C, F } from '../theme'
import { T, formatTk } from '../i18n'
import { amountPresets } from '../data/content'

export function Donate() {
  const [amount, setAmount] = useState<string>('৳১,০০০')
  const [bankCopied, setBankCopied] = useState(false)
  const [bkashCopied, setBkashCopied] = useState(false)

  function copy(text: string, set: (v: boolean) => void) {
    try {
      navigator.clipboard?.writeText(text)
    } catch {
      /* clipboard may be unavailable (insecure context) — silent, non-critical */
    }
    set(true)
    setTimeout(() => set(false), 1600)
  }

  const presetLabels = [...amountPresets.map((a) => formatTk(a)), T.amountOther]

  return (
    <div style={{ animation: 'fadeUp .25s ease' }}>
      <div className="donate-pad">
        <div style={{ textAlign: 'center', marginBottom: 8 }}>
          <div style={{ fontFamily: F.arabicHead, color: C.goldInk, fontSize: 17 }}>{T.donateAr}</div>
          <div className="section-title" style={{ fontFamily: F.ui, fontWeight: 700, color: C.green }}>
            {T.supportMasjid}
          </div>
        </div>

        <div
          style={{
            background: C.card,
            border: '1px solid rgba(184,145,46,.28)',
            borderRadius: 14,
            padding: 16,
            textAlign: 'center',
            marginBottom: 18,
          }}
        >
          <div style={{ fontFamily: F.arabicHead, fontSize: 19, color: C.green, direction: 'rtl', lineHeight: 1.6 }}>
            {T.ayahAr}
          </div>
          <div style={{ fontSize: 11.5, color: '#7a7c6f', marginTop: 6, lineHeight: 1.5 }}>{T.ayahBn}</div>
        </div>

        {/* Amount presets */}
        <div style={{ fontFamily: F.ui, fontSize: 16, fontWeight: 700, color: C.green, margin: '0 2px 9px' }}>
          {T.chooseAmount}
        </div>
        <div className="amounts-grid">
          {presetLabels.map((label) => {
            const active = label === amount
            return (
              <button
                key={label}
                onClick={() => setAmount(label)}
                style={{
                  background: active ? C.green : C.card,
                  color: active ? C.cream : C.green,
                  border: `1.5px solid ${active ? C.green : 'rgba(184,145,46,.4)'}`,
                  borderRadius: 11,
                  padding: '15px 4px',
                  fontWeight: 800,
                  fontSize: 15,
                  cursor: 'pointer',
                  fontFamily: F.ui,
                }}
              >
                {label}
              </button>
            )
          })}
        </div>

        <div className="donate-cols">
          {/* Bank */}
          <div
            style={{
              background: C.card,
              border: '1px solid rgba(184,145,46,.28)',
              borderRadius: 14,
              overflow: 'hidden',
              boxShadow: '0 6px 18px rgba(15,92,74,.06)',
            }}
          >
            <div
              style={{
                background: C.green,
                color: C.goldSoft,
                padding: '12px 15px',
                fontWeight: 700,
                fontSize: 13,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              {T.bankTransfer} <span style={{ fontFamily: F.arabic }}>{T.bankAr}</span>
            </div>
            <div style={{ padding: '13px 15px', fontSize: 13, lineHeight: 1.9, color: C.ink2 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                <span style={{ color: C.muted }}>{T.accountName}</span>
                <strong style={{ textAlign: 'right' }}>{T.accountNameValue}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <span style={{ color: C.muted }}>{T.accountNo}</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <strong>১২৩৪ ৫৬৭৮ ৯০১২</strong>
                  <button
                    onClick={() => copy('123456789012', setBankCopied)}
                    style={{
                      background: 'rgba(15,92,74,.09)',
                      border: 'none',
                      borderRadius: 7,
                      padding: '4px 9px',
                      fontSize: 10.5,
                      fontWeight: 700,
                      color: C.green,
                      cursor: 'pointer',
                      fontFamily: F.ui,
                    }}
                  >
                    {bankCopied ? T.copied : T.copy}
                  </button>
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                <span style={{ color: C.muted }}>{T.bankBranch}</span>
                <strong style={{ textAlign: 'right' }}>{T.bankBranchValue}</strong>
              </div>
            </div>
          </div>

          {/* bKash */}
          <div
            style={{
              background: C.card,
              border: '1px solid rgba(226,0,116,.3)',
              borderRadius: 14,
              overflow: 'hidden',
              boxShadow: '0 6px 18px rgba(15,92,74,.06)',
            }}
          >
            <div
              style={{
                background: C.bkash,
                color: '#fff',
                padding: '12px 15px',
                fontWeight: 800,
                fontSize: 13,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              bKash <span style={{ fontWeight: 600, fontSize: 11, opacity: 0.9 }}>{T.bkashSub}</span>
            </div>
            <div style={{ padding: 15, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div>
                <div style={{ fontSize: 11, color: C.muted }}>{T.bkashNumber}</div>
                <div style={{ fontWeight: 800, fontSize: 20, color: C.ink }}>০১৭১১-০০০০০০</div>
              </div>
              <button
                onClick={() => copy('01711000000', setBkashCopied)}
                style={{
                  background: C.bkash,
                  color: '#fff',
                  border: 'none',
                  borderRadius: 9,
                  padding: '11px 16px',
                  fontWeight: 800,
                  fontSize: 12,
                  cursor: 'pointer',
                  fontFamily: F.ui,
                }}
              >
                {bkashCopied ? T.copied : T.copy}
              </button>
            </div>
          </div>
        </div>

        <div style={{ textAlign: 'center', marginTop: 22, fontFamily: F.arabicHead, color: C.green, fontSize: 20, direction: 'rtl' }}>
          {T.jazakAr}
        </div>
        <div style={{ textAlign: 'center', fontSize: 11, color: C.muted2 }}>{T.jazakBn}</div>
      </div>
    </div>
  )
}
