import { STARTERS } from '../../lib/code.js'

// Dawn's code questions are tried before anyone sees them: its sample answer
// runs on the code server against its own checks. A check they disagree on
// is left out (one of the two is wrong, and nothing says which), and with
// too few left the question goes. Pure: `run` is callRunCode, so tests can
// pass their own.
const AT_ONCE = 3
const WAITS = [2000, 5000]
const wait = (ms) => new Promise((done) => setTimeout(done, ms))

// One answer against a question's checks → { compile, runs }. A busy server
// is tried again; throws when it stays busy.
export async function runDraft(run, { language, checks }, source, waits = WAITS) {
  for (let i = 0; ; i++) {
    try {
      return (await run({ draft: { language, checks }, source })).data
    } catch (err) {
      if (i >= waits.length) throw err
      await wait(waits[i])
    }
  }
}

// { language, starter, solution, checks } → { code } (its fields, ready for
// the question) or { why }. strict (a question the teacher already has):
// every check must agree, so none of theirs is dropped.
export async function tryCode(run, code, { strict = false, waits } = {}) {
  if (!code) return { why: 'Dawn didn’t send a complete code question' }
  let result
  try {
    result = await runDraft(run, code, code.solution, waits)
  } catch {
    return { why: 'the code server was busy, so Dawn’s checks couldn’t be tried' }
  }
  if (result.compile) return { why: 'Dawn’s sample answer didn’t compile' }
  const good = code.checks.filter((_, i) => result.runs[i]?.pass)
  const left = code.checks.length - good.length
  if (strict ? left : good.length < 2 || good.length < left) return { why: 'Dawn’s sample answer didn’t agree with its checks' }
  // Always an example to see, and always something hidden.
  const checks = good.map((c) => ({ ...c }))
  if (!checks.some((c) => c.shown)) checks[0].shown = true
  if (!strict && checks.every((c) => c.shown)) checks.at(-1).shown = false
  const blank = typeof code.starter === 'string' ? !code.starter.trim() : !code.starter?.html?.trim() && !code.starter?.css?.trim()
  return { code: { language: code.language, starter: blank ? null : code.starter, checks } }
}

export const starterFor = (code) => code.starter ?? STARTERS[code.language]

// A few at a time: the server allows each teacher 20 runs a minute.
export async function eachFew(list, job, atOnce = AT_ONCE) {
  const out = []
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(atOnce, list.length) }, async () => {
      while (next < list.length) {
        const i = next++
        out[i] = await job(list[i], i)
      }
    }),
  )
  return out
}

// Dawn's ops with each code part tried: `code` ready to apply, or `codeWhy`.
export const tryOps = (run, ops, questions, options) =>
  eachFew(Array.isArray(ops) ? ops : [], async (op) => {
    if (!op || op.code === undefined) return op
    const { code, ...rest } = op
    const mine = op.op === 'update' && questions.some((q) => q.id === op.id && q.type === 'code')
    const tried = await tryCode(run, code, { ...options, strict: mine })
    return tried.code ? { ...rest, code: tried.code, tried: true } : { ...rest, code: null, codeWhy: tried.why }
  })

// Dawn's own answers from a review, run against the teacher's checks: each
// disagreement becomes a suggestion to look at (it changes nothing).
const show = (s) => {
  const t = String(s ?? '').trimEnd().replace(/\n/g, ' ⏎ ')
  return t ? `“${t.length > 80 ? `${t.slice(0, 80)}…` : t}”` : 'nothing'
}
export async function trySolutions(run, solutions, questions, options = {}) {
  const jobs = (solutions ?? []).map((s) => ({ s, q: questions.find((q) => q.id === s.questionId && q.type === 'code') })).filter(({ q }) => q?.checks?.length)
  const found = await eachFew(jobs, async ({ s, q }) => {
    const source = q.language === 'web' ? { html: s.source, css: s.css ?? '' } : s.source
    let result
    try {
      result = await runDraft(run, q, source, options.waits)
    } catch {
      return null
    }
    // An answer of Dawn's that doesn't even run says nothing about the checks.
    if (result.compile || result.runs.every((r) => !['ok', 'bad-check'].includes(r.status))) return null
    const off = result.runs.map((r, i) => ({ r, c: q.checks[i], n: i + 1 })).filter(({ r }) => !r.pass)
    if (!off.length) return null
    const lines = off.slice(0, 3).map(({ r, c, n }) =>
      r.status === 'bad-check'
        ? `check ${n} isn’t valid`
        : q.language === 'web'
          ? `check ${n} failed`
          : r.status !== 'ok'
            ? `it stopped on check ${n}`
            : `it printed ${show(r.actual)} for check ${n}, which expects ${show(c.output)}`,
    )
    const more = off.length > 3 ? `; ${off.length - 3} more differ` : ''
    return {
      questionId: q.id,
      kind: 'check-result',
      detail: `Dawn wrote its own answer and ran it: ${lines.join('; ')}${more}. Either ${off.length === 1 ? 'that check is' : 'those checks are'} wrong, the question can be read another way, or Dawn’s answer is wrong. Work it out by hand before you change anything.`,
    }
  })
  return found.filter(Boolean)
}
