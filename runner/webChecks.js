// Runs inside the page (page.evaluate), so it must not use anything from
// outside the function. checks: [{ kind, selector, name, expected }]
//   exists  at least one element matches
//   count   exactly `expected` elements match
//   text    a matching element's text contains `expected` (capitals and
//           extra spaces ignored)
//   attr    every match has attribute `name` (equal to `expected` if given)
//   style   every match has CSS property `name` computed as `expected`
//   → [{ pass, actual, status: 'ok' | 'bad-check' }]
export function runWebChecks(checks) {
  const tidy = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
  const read = (el, name) => getComputedStyle(el).getPropertyValue(name).trim()

  // `expected` as this element would compute it: "red" and "#f00" both
  // become "rgb(255, 0, 0)", and 2em becomes pixels.
  function computed(el, name, value) {
    const before = el.getAttribute('style')
    el.style.setProperty('transition', 'none', 'important')
    el.style.setProperty(name, value, 'important')
    const out = read(el, name)
    if (before === null) el.removeAttribute('style')
    else el.setAttribute('style', before)
    return out
  }

  return checks.map((c) => {
    let found
    try {
      found = [...document.querySelectorAll(c.selector)]
    } catch {
      return { pass: false, actual: 'That selector isn’t valid', status: 'bad-check' }
    }
    if (c.kind === 'count') return { pass: found.length === Number(c.expected), actual: `${found.length} found`, status: 'ok' }
    if (c.kind === 'exists') return { pass: found.length > 0, actual: `${found.length} found`, status: 'ok' }
    if (!found.length) return { pass: false, actual: 'No such element', status: 'ok' }

    if (c.kind === 'text') {
      const want = tidy(c.expected).toLowerCase()
      return { pass: found.some((el) => tidy(el.textContent).toLowerCase().includes(want)), actual: tidy(found[0].textContent).slice(0, 200), status: 'ok' }
    }
    if (c.kind === 'attr') {
      const wrong = found.find((el) => !el.hasAttribute(c.name) || (tidy(c.expected) && tidy(el.getAttribute(c.name)) !== tidy(c.expected)))
      const shown = (wrong ?? found[0]).getAttribute(c.name)
      return { pass: !wrong, actual: shown === null ? 'Not set' : shown.slice(0, 200), status: 'ok' }
    }
    if (c.kind === 'style') {
      const name = tidy(c.name).toLowerCase()
      if (!CSS.supports(name, tidy(c.expected))) return { pass: false, actual: 'That isn’t a valid CSS property and value', status: 'bad-check' }
      const wrong = found.find((el) => read(el, name) !== computed(el, name, tidy(c.expected)))
      return { pass: !wrong, actual: read(wrong ?? found[0], name).slice(0, 200), status: 'ok' }
    }
    return { pass: false, actual: 'Unknown check', status: 'bad-check' }
  })
}
