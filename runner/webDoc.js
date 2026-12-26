// A candidate's HTML and CSS as one page. Used by the runner (marking) and
// the app (the live preview), so both show the same page. Scripts and
// outside files are blocked: HTML/CSS questions are about HTML and CSS.
const POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:"

export function webDoc({ html = '', css = '' } = {}) {
  const head =
    `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}">` +
    `<style>${String(css).replace(/<\/style/gi, '<\\/style')}</style>`
  const page = String(html)
  for (const tag of [/<head(\s[^>]*)?>/i, /<html(\s[^>]*)?>/i, /<!doctype[^>]*>/i]) {
    const m = tag.exec(page)
    if (m) {
      const end = m.index + m[0].length
      return page.slice(0, end) + head + page.slice(end)
    }
  }
  return `<!doctype html>${head}${page}`
}
