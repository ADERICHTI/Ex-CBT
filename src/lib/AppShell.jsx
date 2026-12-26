import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { Bookmark, Menu, Moon, PanelLeft, Search, Sun, X } from 'lucide-react'
import AccountMenu from '../features/auth/AccountMenu.jsx'
import BalanceChip from '../features/credits/BalanceChip.jsx'
import { useKeep } from '../features/keep/keepContext.js'
import AppSwitcher from './AppSwitcher.jsx'
import LogoMark from './LogoMark.jsx'
import { useTheme } from './useTheme.js'
import { AsideContext } from './asideSlot.js'
import './AppShell.css'
import { suiteUrl } from './site.js'

// The Quality Tools frame (as in PeraForm): top bar - logo, optional centre
// (search or a title), then actions, theme switch, the QT apps grid and the
// account - and, with `nav`, PeraForm's sidebar (collapses in place on
// desktop; a slide-over drawer below 768px). Only the content card scrolls.
//   nav      - sidebar items ({ to, label, icon }); no sidebar without it
//   search   - centred search bar; the page reads useOutletContext().search
//   center   - any other centred top-bar content
//   actions  - extra top-bar buttons, before the theme switch
//   switcher - show the QT apps grid: home only by default (the page with
//              search; owner, 2026-11-26), never inside a test or the editor
//   aside    - a panel beside the content card (Dawn); a bottom sheet on phones
//   children - content to show instead of the route's <Outlet />
export default function AppShell({ nav = null, search = false, center = null, actions = null, switcher = search, aside = null, children }) {
  const { theme, toggleTheme } = useTheme()
  const keep = useKeep() // null outside test makers' screens
  const [searchText, setSearchText] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const hasCenter = Boolean(search || center)

  // The side panel's place, lent to a page while Dawn does one job there.
  const [asideHost, setAsideHost] = useState(null)
  const [claims, setClaims] = useState(0)
  const claim = useCallback(() => {
    setClaims((n) => n + 1)
    return () => setClaims((n) => n - 1)
  }, [])
  const slot = useMemo(() => ({ host: asideHost, claim }), [asideHost, claim])

  useEffect(() => {
    if (!drawerOpen) return
    const onKey = (e) => e.key === 'Escape' && setDrawerOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drawerOpen])

  const card = <main className="content-card"><AsideContext.Provider value={slot}>{children ?? <Outlet context={{ search: searchText }} />}</AsideContext.Provider></main>

  return (
    <div
      className={`shell${search ? ' shell-home' : ''}`}
      data-sidebar={!nav ? 'none' : sidebarOpen ? 'open' : 'closed'}
      data-drawer={drawerOpen ? 'open' : 'closed'}
      data-aside={aside || claims ? 'open' : undefined}
    >
      <header className={`topbar${hasCenter ? ' topbar-has-center' : ''}${search ? ' topbar-home' : ''}`}>
        <div className="topbar-start">
          {nav && (
            <button type="button" className="icon-btn drawer-btn" onClick={() => setDrawerOpen(true)} aria-label="Open menu">
              <Menu size={18} />
            </button>
          )}
          <Link to="/" className="logo">
            <LogoMark />
            HyperCBT
          </Link>
        </div>
        {hasCenter && (
          <div className="topbar-center">
            {search ? <SearchBar value={searchText} onChange={setSearchText} /> : center}
          </div>
        )}
        <div className="topbar-actions">
          {actions}
          {keep && (
            <button type="button" className={`icon-btn${nav ? ' in-drawer' : ''}`} onClick={keep.openKeep} aria-label="Keep" title="Keep">
              <Bookmark size={18} />
            </button>
          )}
          <span className={nav ? 'in-drawer' : undefined}>
            <BalanceChip />
          </span>
          <button
            type="button"
            className={`icon-btn${nav ? ' in-drawer' : ''}`}
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          {switcher && <AppSwitcher />}
          <AccountMenu />
        </div>
      </header>

      {nav ? (
        <div className="shell-main">
          <aside className="sidebar" aria-label="Test sections">
            <div className="drawer-head">
              <span className="logo">
                <LogoMark />
                HyperCBT
              </span>
              <button type="button" className="icon-btn" onClick={() => setDrawerOpen(false)} aria-label="Close menu">
                <X size={18} />
              </button>
            </div>
            <nav className="sidebar-nav">
              {nav.map(({ to, label, icon: Icon }) => (
                <NavLink key={to} to={to} className="nav-item" onClick={() => setDrawerOpen(false)}>
                  <Icon size={18} />
                  <span>{label}</span>
                </NavLink>
              ))}
              {/* Phones: these sit here, as the top bar has no room (.in-drawer). */}
              <div className="drawer-extras">
                <BalanceChip />
                {keep && (
                  <button
                    type="button"
                    className="nav-item"
                    onClick={() => {
                      setDrawerOpen(false)
                      keep.openKeep()
                    }}
                  >
                    <Bookmark size={18} />
                    <span>Keep</span>
                  </button>
                )}
                <button type="button" className="nav-item" onClick={toggleTheme}>
                  {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
                  <span>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</span>
                </button>
              </div>
            </nav>
          </aside>
          <button
            type="button"
            className="icon-btn sidebar-toggle"
            onClick={() => setSidebarOpen((open) => !open)}
            aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            aria-expanded={sidebarOpen}
          >
            <PanelLeft size={16} />
          </button>
          {card}
          {claims > 0 ? <div className="shell-aside" ref={setAsideHost} /> : aside && <div className="shell-aside">{aside}</div>}
        </div>
      ) : (
        card
      )}

      <footer className="footerbar">
        HyperCBT · by <a href={suiteUrl('/')}>Quality Tools</a>
      </footer>

      {nav && <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)} />}
    </div>
  )
}

// Phones (the QT header's ≤ 640px size) show a short "Search", as in
// Quickdesign, so the hint isn't cut off.
const PHONE = '(max-width: 640px)'

function SearchBar({ value, onChange }) {
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE).matches)
  useEffect(() => {
    const query = window.matchMedia(PHONE)
    const update = () => setPhone(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return (
    <label className="searchbar">
      <Search size={17} />
      <input
        type="search"
        placeholder={phone ? 'Search' : 'Search tests'}
        aria-label="Search tests"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}
