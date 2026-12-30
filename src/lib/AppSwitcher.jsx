import { useEffect, useRef, useState } from 'react'
import { Grip } from 'lucide-react'
import { BASE, suiteUrl } from './site.js'
import './AppSwitcher.css'

// This app's id in the suite's apps.json (highlighted, opened in place).
const CURRENT_APP = 'hypercbt'

// The suite's one app list (quality-tools/public/apps.json), shared by every
// Quality Tools switcher. On the suite's own host it is same-origin; from
// anywhere else (localhost, the old site) it comes from the suite (CORS *).
// Its href and icon are relative to the file's own address. If it can't be
// loaded, a small built-in list stands in. Fetched once per page load.
const APPS_JSON = suiteUrl('/apps.json')
const FALLBACK = [
  { id: 'qt', name: 'Quality Tools', href: '/', icon: '/logo.svg' },
  { id: 'peraform', name: 'PeraForm', href: '/peraform', icon: '/peraform/favicon.svg' },
  { id: 'hypercbt', name: 'HyperCBT', href: '/hypercbt', icon: '/hypercbt/favicon.svg' },
  { id: 'quickdesign', name: 'Quickdesign', href: '/quickdesign', icon: '/quickdesign/icon.svg' },
  { id: 'motionview', name: 'MotionView', href: '/motionview', icon: '/motionview/icon.svg' },
  { id: 'fasttex', name: 'FastTex', href: '/fasttex', icon: '/fasttex/favicon.svg' },
  { id: 'arvidesk', name: 'Arvidesk', href: '/arvidesk', icon: '/arvidesk/brand/favicon.svg' },
  { id: 'dawn', name: 'Dawn', href: '/dawn', icon: '/dawn/favicon.svg' },
]
const toItems = (apps) =>
  apps.map((a) => ({
    id: a.id,
    name: a.name,
    url: a.id === CURRENT_APP ? `${BASE}/` : new URL(a.href, APPS_JSON).href,
    icon: new URL(a.icon, APPS_JSON).href,
  }))
let appsPromise
function loadApps() {
  appsPromise ??= fetch(APPS_JSON)
    .then((res) => {
      if (!res.ok) throw new Error(`apps.json: ${res.status}`)
      return res.json()
    })
    .then(({ apps }) => toItems(apps))
    .catch(() => {
      appsPromise = null // try the real list again next time the panel opens
      return toItems(FALLBACK)
    })
  return appsPromise
}

// Top-bar "Quality Tools apps" grid (like Google's apps menu): a 3×3 dot
// button that opens a panel of every QT app. The current app is marked and
// opens in place; the others open in a new tab so work here isn't lost.
export default function AppSwitcher() {
  const [open, setOpen] = useState(false)
  const [apps, setApps] = useState(null) // null = loading
  const rootRef = useRef(null)

  // Ask for the list when the panel opens (or before, on hover), so it is
  // usually there by the time it shows.
  const fetchApps = () => loadApps().then(setApps)
  function toggle() {
    if (!open && apps === null) fetchApps()
    setOpen(!open)
  }

  useEffect(() => {
    if (!open) return
    const onPointer = (e) => !rootRef.current?.contains(e.target) && setOpen(false)
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', onPointer)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="apps" ref={rootRef}>
      <button
        type="button"
        className="icon-btn apps-btn"
        onClick={toggle}
        onPointerEnter={() => apps === null && fetchApps()}
        aria-label="Quality Tools apps"
        title="Quality Tools apps"
        aria-expanded={open}
      >
        <Grip size={20} />
      </button>

      {open && (
        <div className="apps-pop" role="menu" aria-label="Quality Tools apps">
          <p className="apps-title">Quality Tools</p>
          {apps === null && <p className="apps-note">Loading…</p>}
          <div className="apps-grid">
            {(apps || []).map(({ id, name, url, icon }) => {
              const current = id === CURRENT_APP
              return (
                <a
                  key={id}
                  href={url}
                  target={current ? undefined : '_blank'}
                  rel={current ? undefined : 'noopener'}
                  className={`apps-item${current ? ' current' : ''}`}
                  role="menuitem"
                  aria-current={current ? 'page' : undefined}
                  onClick={() => setOpen(false)}
                >
                  <span className="apps-icon">
                    <img src={icon} width="30" height="30" alt="" />
                  </span>
                  <span className="apps-name">{name}</span>
                </a>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
