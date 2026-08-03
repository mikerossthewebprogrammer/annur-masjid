import { C, F } from '../theme'
import { T } from '../i18n'
import type { Screen } from '../types'

const tabs: { label: string; icon: string; screen: Screen }[] = [
  { label: T.navHome, icon: '⌂', screen: 'home' },
  { label: T.navActivities, icon: '◷', screen: 'activities' },
  { label: T.navAccounts, icon: '৳', screen: 'accounts' },
  { label: T.navFamilies, icon: '☗', screen: 'families' },
  { label: T.navDonate, icon: '♥', screen: 'donate' },
]

// Bottom tab bar — mobile only (hidden ≥860px via .mobile-only).
export function BottomNav({ screen, go }: { screen: Screen; go: (s: Screen) => void }) {
  return (
    <nav
      className="mobile-only"
      style={{
        position: 'sticky',
        bottom: 0,
        zIndex: 40,
        background: 'linear-gradient(180deg,#0f5c4a,#0a4034)',
        borderTop: `2px solid ${C.gold}`,
        padding: '6px 6px calc(6px + env(safe-area-inset-bottom))',
      }}
    >
      {tabs.map((t) => {
        const active = t.screen === screen
        const labelFg = active ? C.goldSoft : 'rgba(232,207,130,.6)'
        return (
          <button
            key={t.screen}
            onClick={() => go(t.screen)}
            style={{
              flex: 1,
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              padding: '6px 2px 5px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 4,
              fontFamily: F.ui,
            }}
          >
            <span
              style={{
                width: 26,
                height: 26,
                borderRadius: 8,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: active ? C.gold : 'transparent',
                color: active ? C.greenDeep : 'rgba(232,207,130,.6)',
                fontWeight: 800,
                fontSize: 14,
              }}
            >
              {t.icon}
            </span>
            <span style={{ fontSize: 10, fontWeight: 700, color: labelFg }}>{t.label}</span>
          </button>
        )
      })}
    </nav>
  )
}
