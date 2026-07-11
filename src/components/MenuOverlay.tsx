import { useNavigate } from 'react-router-dom'
import { C, F } from '../theme'
import { T } from '../i18n'
import { menuItems } from '../data/content'
import { useAuth } from '../auth/AuthContext'
import type { Screen } from '../types'

export function MenuOverlay({ onClose, go }: { onClose: () => void; go: (s: Screen) => void }) {
  const nav = useNavigate()
  const { user } = useAuth()
  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 200,
        background: 'rgba(10,64,52,.55)',
        backdropFilter: 'blur(2px)',
        display: 'flex',
        justifyContent: 'flex-end',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 340,
          background: C.cream,
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          animation: 'fadeUp .2s ease',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '13px 16px',
            background: C.green,
            color: C.goldSoft,
            borderBottom: `2px solid ${C.gold}`,
          }}
        >
          <span style={{ fontFamily: F.ui, fontWeight: 700 }}>{T.menu}</span>
          <button
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              color: C.goldSoft,
              fontSize: 22,
              cursor: 'pointer',
              lineHeight: 1,
            }}
          >
            ×
          </button>
        </div>

        {menuItems.map((m, i) => (
          <button
            key={i}
            onClick={() => go(m.screen)}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              width: '100%',
              textAlign: 'left',
              background: 'none',
              border: 'none',
              borderBottom: '1px solid rgba(15,92,74,.12)',
              padding: '16px 18px',
              cursor: 'pointer',
              fontFamily: F.ui,
            }}
          >
            <span style={{ fontSize: 16, fontWeight: 600, color: C.ink }}>{m.label}</span>
            <span style={{ fontFamily: F.arabic, color: C.goldInk, fontSize: 15 }}>{m.ar}</span>
          </button>
        ))}

        <button
          onClick={() => nav(user ? '/dashboard' : '/login')}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            width: '100%',
            textAlign: 'left',
            background: 'rgba(15,92,74,.06)',
            border: 'none',
            borderTop: '1px solid rgba(15,92,74,.12)',
            padding: '16px 18px',
            cursor: 'pointer',
            fontFamily: F.ui,
          }}
        >
          <span style={{ fontSize: 15, fontWeight: 700, color: C.green }}>{user ? T.dashboard : T.login}</span>
          <span style={{ fontFamily: F.arabic, color: C.goldInk, fontSize: 15 }}>الإدارة</span>
        </button>

        <div
          style={{
            marginTop: 'auto',
            padding: 18,
            textAlign: 'center',
            fontFamily: F.arabicHead,
            color: C.green,
            fontSize: 18,
            direction: 'rtl',
          }}
        >
          {T.salamAr}
        </div>
      </div>
    </div>
  )
}
