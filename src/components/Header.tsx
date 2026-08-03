import { C, F } from '../theme'
import { T } from '../i18n'
import type { Screen } from '../types'

const navLinks: { label: string; screen: Screen }[] = [
  { label: T.navHome, screen: 'home' },
  { label: T.navActivities, screen: 'activities' },
  { label: T.navAccounts, screen: 'accounts' },
  { label: T.familiesTitle, screen: 'families' },
]

export function Header({
  screen,
  go,
  onMenu,
}: {
  screen: Screen
  go: (s: Screen) => void
  onMenu: () => void
}) {
  return (
    <header
      className="site-header"
      style={{
        color: C.cream,
        borderBottom: `2px solid ${C.gold}`,
        background: C.greenDeep,
        backgroundImage:
          'linear-gradient(180deg,#0f5c4a,#0a4034),linear-gradient(45deg,rgba(201,162,39,.10) 25%,transparent 25%,transparent 75%,rgba(201,162,39,.10) 75%)',
        backgroundSize: 'auto,22px 22px',
      }}
    >
      <div className="header-inner">
        <span
          style={{
            width: 30,
            height: 30,
            borderRadius: '50%',
            boxShadow: `inset -9px 3px 0 0 ${C.gold}`,
            flex: 'none',
          }}
        />
        <div style={{ flex: 1, minWidth: 0, lineHeight: 1.1 }}>
          <div
            className="header-title-ar"
            style={{ fontFamily: F.arabicHead, fontSize: 15, color: C.goldSoft, direction: 'rtl' }}
          >
            {T.masjidNameAr}
          </div>
          <div
            className="header-title-bn"
            style={{
              fontFamily: F.ui,
              fontSize: 15,
              fontWeight: 700,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {T.masjidNameBn}
          </div>
        </div>

        {/* Desktop inline nav */}
        <nav className="desktop-only" style={{ alignItems: 'center', gap: 4 }}>
          {navLinks.map((l) => {
            const active = l.screen === screen
            return (
              <button
                key={l.screen}
                onClick={() => go(l.screen)}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  fontFamily: F.ui,
                  fontWeight: 700,
                  fontSize: 14.5,
                  color: active ? C.goldSoft : 'rgba(246,240,226,.82)',
                  padding: '9px 13px',
                  borderBottom: `2px solid ${active ? C.gold : 'transparent'}`,
                }}
              >
                {l.label}
              </button>
            )
          })}
          <button
            onClick={() => go('donate')}
            style={{
              marginLeft: 10,
              background: C.gold,
              color: C.greenDeep,
              border: 'none',
              borderRadius: 9,
              padding: '10px 20px',
              fontWeight: 800,
              fontSize: 14,
              cursor: 'pointer',
              fontFamily: F.ui,
            }}
          >
            {T.navDonate}
          </button>
        </nav>

        {/* Mobile hamburger */}
        <button
          className="mobile-only"
          onClick={onMenu}
          aria-label={T.menu}
          style={{
            flex: 'none',
            width: 38,
            height: 34,
            border: '1px solid rgba(232,207,130,.35)',
            background: 'rgba(255,255,255,.06)',
            borderRadius: 8,
            color: C.goldSoft,
            flexDirection: 'column',
            gap: 4,
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <span style={{ width: 16, height: 2, background: C.goldSoft, borderRadius: 2 }} />
          <span style={{ width: 16, height: 2, background: C.goldSoft, borderRadius: 2 }} />
          <span style={{ width: 16, height: 2, background: C.goldSoft, borderRadius: 2 }} />
        </button>
      </div>
    </header>
  )
}
