import './tips.css'

// One styled tooltip for the whole app (never the browser's title box), a
// port of Quickdesign's initTips (quick-layout/app.js). Any [title] or
// [data-tip] shows it on mouse hover after 450ms (at once if a tip showed in
// the last 350ms): 8px below, centred, kept 8px inside the window, above
// when there's no room. A trailing "(Ctrl Y)" becomes key chips. Mouse
// only; it hides on pointer down, wheel, keys, scroll and blur.
// Copied from PeraForm (peraform/src/lib/tips.js). Added here: an element
// with data-tip-cut shows its tip only while its text is cut off (ellipsis).
const KEYS = /\s*\(((?:Ctrl|Shift|Alt|Cmd|⌘|Esc|Enter|Del|F\d+|Space|[A-Z0-9?[\]+\-/])(?:[ +][^()]*)?)\)$/

export function initTips() {
  if (typeof document === 'undefined' || document.querySelector('.ftip')) return
  const tip = document.createElement('div')
  tip.className = 'ftip'
  tip.setAttribute('role', 'tooltip')
  document.body.appendChild(tip)
  let cur = null
  let timer = 0
  let warmUntil = 0

  const fill = (text) => {
    tip.replaceChildren()
    const m = text.match(KEYS)
    const words = document.createElement('span')
    words.textContent = m ? text.slice(0, m.index) : text
    tip.append(words)
    if (!m) return
    const keys = document.createElement('span')
    keys.className = 'ftip-keys'
    for (const k of m[1].split(/\s*(?:\+|\s)\s*/).filter(Boolean)) {
      const kbd = document.createElement('kbd')
      kbd.textContent = k
      keys.append(kbd)
    }
    tip.append(keys)
  }
  const hide = () => {
    clearTimeout(timer)
    if (cur && tip.classList.contains('on')) warmUntil = performance.now() + 350
    cur = null
    tip.classList.remove('on')
  }
  const place = (el) => {
    const r = el.getBoundingClientRect()
    const t = tip.getBoundingClientRect()
    // A button on a floating bar or pill ([data-tip-bar="above" | "below"])
    // tips clear of the whole bar, on the side it names, so a tip never
    // covers its own bar; the button's centre still sets the x.
    const bar = el.closest('[data-tip-bar]')
    const box = bar ? bar.getBoundingClientRect() : r
    let side = bar?.dataset.tipBar === 'above' ? 'above' : 'below'
    let top = side === 'above' ? box.top - t.height - 8 : box.bottom + 8
    if (side === 'below' && top + t.height > innerHeight - 8) {
      top = box.top - t.height - 8
      side = 'above'
    } else if (side === 'above' && top < 8) {
      top = box.bottom + 8
      side = 'below'
    }
    const left = Math.min(Math.max(r.left + r.width / 2 - t.width / 2, 8), innerWidth - t.width - 8)
    tip.style.left = `${left}px`
    tip.style.top = `${Math.max(8, top)}px`
    tip.dataset.side = side
  }
  const show = (el) => {
    if (cur !== el || !el.isConnected) return
    const text = el.dataset.tip
    if (!text) return
    if (el.hasAttribute('data-tip-cut') && el.scrollWidth <= el.clientWidth) return
    // Still sliding in (top bar, side bar, a panel)? Wait until it's on screen.
    const r = el.getBoundingClientRect()
    if (r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) {
      timer = setTimeout(() => show(el), 120)
      return
    }
    fill(text)
    tip.classList.remove('on')
    tip.style.left = '-9999px'
    place(el)
    tip.classList.add('on')
  }

  document.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return
    const el = e.target.closest?.('[title], [data-tip]')
    if (!el || el === cur) return
    // The browser's own box never shows: the title moves to data-tip.
    const t = el.getAttribute('title')
    if (t != null) {
      el.removeAttribute('title')
      if (t) {
        el.dataset.tip = t
        if (!el.hasAttribute('aria-label') && !el.textContent.trim()) el.setAttribute('aria-label', t.replace(KEYS, ''))
      }
    }
    hide()
    cur = el
    timer = setTimeout(() => show(el), performance.now() < warmUntil ? 0 : 450)
  })
  document.addEventListener('pointerout', (e) => {
    if (cur && !cur.contains(e.relatedTarget)) hide()
  })
  for (const ev of ['pointerdown', 'wheel', 'keydown', 'blur', 'scroll']) {
    addEventListener(ev, hide, { capture: true, passive: true })
  }
}
