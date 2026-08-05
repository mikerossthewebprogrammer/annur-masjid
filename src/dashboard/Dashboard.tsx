import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { C, F } from '../theme'
import { T } from '../i18n'
import { useAuth } from '../auth/AuthContext'
import { TransactionsAdmin } from './TransactionsAdmin'
import { PrayerTimesAdmin } from './PrayerTimesAdmin'
import { UsersAdmin } from './UsersAdmin'
import { ChangePassword } from './ChangePassword'
import { OverviewAdmin } from './OverviewAdmin'
import { FamiliesAdmin } from './FamiliesAdmin'
import { AuditAdmin } from './AuditAdmin'
import { StepUpDialog } from '../auth/StepUpDialog'
import { BillingDocumentsAdmin } from './BillingDocumentsAdmin'

type Tab = 'overview' | 'transactions' | 'families' | 'documents' | 'prayer' | 'users' | 'audit'

export function Dashboard() {
  const { user, logout } = useAuth()
  const [tab, setTab] = useState<Tab>('overview')
  const [showPw, setShowPw] = useState(false)

  const allTabs: { key: Tab; label: string; adminOnly?: boolean }[] = [
    { key: 'overview', label: T.tabOverview },
    { key: 'transactions', label: T.tabTransactions },
    { key: 'families', label: T.tabFamilies },
    { key: 'documents', label: T.tabDocuments, adminOnly: true },
    { key: 'prayer', label: T.tabPrayer },
    { key: 'users', label: T.tabUsers, adminOnly: true },
    { key: 'audit', label: T.tabAudit, adminOnly: true },
  ]
  const tabs = allTabs.filter((t) => !t.adminOnly || user?.role === 'admin')
  const tabsRef = useRef<HTMLDivElement>(null)

  // The strip scrolls horizontally on a phone. Keep the selected tab in view,
  // and only mark it as overflowing when it genuinely is — a permanent edge
  // fade would imply tabs that aren't there for an editor's shorter list.
  useEffect(() => {
    const strip = tabsRef.current
    if (!strip) return
    // Measuring is cheap and belongs on resize; the scroll animation does not —
    // as a resize handler it restarted on every tick of a window drag.
    const measure = () => strip.toggleAttribute('data-overflowing', strip.scrollWidth > strip.clientWidth + 1)
    measure()
    const active = strip.querySelector<HTMLElement>('[data-active="true"]')
    if (active) {
      // Scroll the strip itself rather than calling scrollIntoView, which would
      // also move the page and fight the sticky bar.
      strip.scrollTo({ left: Math.max(0, active.offsetLeft - (strip.clientWidth - active.offsetWidth) / 2), behavior: 'smooth' })
    }
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [tab, tabs.length])

  return (
    <div className="admin-root" style={{ minHeight: '100vh', background: C.cream }}>
      {/* Top bar. The tab strip lives outside the header so it can pin on its
          own — a sticky header carrying both rows would eat a third of a
          phone screen. */}
      <header
        className="dashboard-header"
        style={{
          background: C.greenDeep,
          backgroundImage: 'linear-gradient(180deg,#0f5c4a,#0a4034)',
          color: C.cream,
        }}
      >
        <div className="dashboard-header__inner">
          <div className="dashboard-header__identity">
            <div style={{ fontFamily: F.ui, fontWeight: 800, fontSize: 16, color: C.goldSoft }}>{T.dashboard}</div>
            <div style={{ fontSize: 11.5, color: 'rgba(246,240,226,.75)' }}>
              {user?.username} · {user?.role === 'admin' ? T.roleAdmin : T.roleEditor}
            </div>
          </div>
          <div className="dashboard-header__actions">
            <Link to="/" style={{ fontSize: 12.5, color: 'rgba(246,240,226,.85)' }}>
              {T.backToSite}
            </Link>
            <button onClick={() => setShowPw(true)} style={ghostBtn}>
              {T.changePassword}
            </button>
            <button onClick={logout} style={{ ...ghostBtn, borderColor: 'rgba(232,207,130,.5)' }}>
              {T.logout}
            </button>
          </div>
        </div>
      </header>

      {/* Tabs — sticky below 860px so navigation survives a long list */}
      <div className="dashboard-tabbar">
        <div ref={tabsRef} className="dashboard-tabs" style={{ maxWidth: 1100, margin: '0 auto', display: 'flex', gap: 4 }}>
          {tabs.map((t) => {
            const active = t.key === tab
            return (
              <button
                key={t.key}
                data-active={active}
                aria-current={active ? 'page' : undefined}
                onClick={() => setTab(t.key)}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  fontFamily: F.ui,
                  fontWeight: 700,
                  fontSize: 14,
                  color: active ? C.goldSoft : 'rgba(246,240,226,.7)',
                  padding: '10px 14px',
                  borderBottom: `3px solid ${active ? C.gold : 'transparent'}`,
                }}
              >
                {t.label}
              </button>
            )
          })}
        </div>
      </div>

      <main className="dashboard-main">
        {tab === 'overview' && (
          <OverviewAdmin
            onOpenTransactions={() => setTab('transactions')}
            onOpenFamilies={() => setTab('families')}
          />
        )}
        {tab === 'transactions' && <TransactionsAdmin />}
        {tab === 'families' && <FamiliesAdmin />}
        {tab === 'documents' && user?.role === 'admin' && <BillingDocumentsAdmin />}
        {tab === 'prayer' && <PrayerTimesAdmin />}
        {tab === 'users' && user?.role === 'admin' && <UsersAdmin currentUserId={user.id} />}
        {tab === 'audit' && user?.role === 'admin' && <AuditAdmin />}
      </main>

      {showPw && <ChangePassword onClose={() => setShowPw(false)} />}
      {user?.role === 'admin' && <StepUpDialog />}
    </div>
  )
}

const ghostBtn: React.CSSProperties = {
  background: 'rgba(255,255,255,.08)',
  border: '1px solid rgba(232,207,130,.3)',
  color: C.goldSoft,
  borderRadius: 8,
  padding: '7px 12px',
  fontSize: 12.5,
  fontWeight: 700,
  cursor: 'pointer',
  fontFamily: F.ui,
}
