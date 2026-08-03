import { useState } from 'react'
import type { Screen } from './types'
import { Header } from './components/Header'
import { MenuOverlay } from './components/MenuOverlay'
import { BottomNav } from './components/BottomNav'
import { Home } from './screens/Home'
import { Activities } from './screens/Activities'
import { Accounts } from './screens/Accounts'
import { Families } from './screens/Families'
import { Donate } from './screens/Donate'

export default function PublicSite() {
  const [screen, setScreen] = useState<Screen>('home')
  const [menuOpen, setMenuOpen] = useState(false)

  function go(s: Screen) {
    setScreen(s)
    setMenuOpen(false)
    window.scrollTo({ top: 0 })
  }

  return (
    <div className="shell">
      <Header screen={screen} go={go} onMenu={() => setMenuOpen(true)} />

      {menuOpen && <MenuOverlay onClose={() => setMenuOpen(false)} go={go} />}

      <main style={{ flex: 1 }}>
        {screen === 'home' && <Home />}
        {screen === 'activities' && <Activities />}
        {screen === 'accounts' && <Accounts />}
        {screen === 'families' && <Families />}
        {screen === 'donate' && <Donate />}
      </main>

      <BottomNav screen={screen} go={go} />
    </div>
  )
}
