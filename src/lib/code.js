// Code questions: { type: 'code', language, starter, checks } next to a
// question's usual fields (options stays [], so everything that reads
// options keeps working). Pure, so tests can use it.
//   program checks  { input, output, shown }
//   web checks      { kind, selector, name, expected, shown }
// shown: candidates see it as an example and can run it; the rest are
// hidden, and live only in the owner-only answer key.
export const LANGUAGES = { python: 'Python', java: 'Java', c: 'C', cpp: 'C++', javascript: 'JavaScript', web: 'HTML & CSS' }

export const STARTERS = {
  python: '',
  java: 'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner in = new Scanner(System.in);\n\n    }\n}\n',
  c: '#include <stdio.h>\n\nint main(void) {\n\n    return 0;\n}\n',
  cpp: '#include <iostream>\nusing namespace std;\n\nint main() {\n\n    return 0;\n}\n',
  javascript: "const lines = require('fs').readFileSync(0, 'utf8').split('\\n');\n",
  web: { html: '', css: '' },
}

export const WEB_CHECKS = {
  style: 'CSS property',
  exists: 'Element exists',
  count: 'Number of elements',
  text: 'Contains text',
  attr: 'Attribute',
}

export const MAX_CHECKS = 20
export const MAX_SOURCE = 20_000 // same as functions/code.js
const MAX_TEXT = 4000

export const isCode = (q) => q?.type === 'code'
export const isWeb = (q) => q?.language === 'web'

export const blankCheck = (language, shown = false) =>
  language === 'web' ? { kind: 'style', selector: '', name: '', expected: '', shown } : { input: '', output: '', shown }

export const blankCode = (language = 'python') => ({
  type: 'code',
  options: [],
  correct: null,
  language,
  starter: STARTERS[language],
  checks: [blankCheck(language, true), blankCheck(language)],
})

const text = (v, max = MAX_TEXT) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, max) : '')

export function cleanSource(language, source) {
  if (language !== 'web') return text(source, MAX_SOURCE)
  return { html: text(source?.html, MAX_SOURCE), css: text(source?.css, MAX_SOURCE) }
}

export function cleanCheck(language, c) {
  const shown = Boolean(c?.shown)
  if (language !== 'web') return { input: text(c?.input), output: text(c?.output), shown }
  return { kind: WEB_CHECKS[c?.kind] ? c.kind : 'exists', selector: text(c?.selector), name: text(c?.name), expected: text(c?.expected), shown }
}

// A code question's own fields, tidied (from the editor, a file or Keep).
export function codeFields(q) {
  const language = LANGUAGES[q.language] ? q.language : 'python'
  return {
    type: 'code',
    language,
    starter: cleanSource(language, q.starter),
    checks: (Array.isArray(q.checks) ? q.checks : []).slice(0, MAX_CHECKS).map((c) => cleanCheck(language, c)),
  }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
// Has something the teacher wrote, that changing language would lose?
export const hasWork = (q) =>
  !same(q.starter, STARTERS[q.language]) || q.checks.some((c) => (c.input ?? c.selector ?? '').trim() || (c.output ?? c.expected ?? '').trim())

// A new language. Inputs and outputs work in every programming language;
// HTML & CSS checks are a different kind, so those start again.
export function changeLanguage(q, language) {
  if ((language === 'web') !== isWeb(q)) return { ...q, ...blankCode(language) }
  return { ...q, language, starter: same(q.starter, STARTERS[q.language]) ? STARTERS[language] : q.starter }
}
export const languageLosesWork = (q, language) => (language === 'web') !== isWeb(q) && hasWork(q)

// What's wrong with a check, in plain words (null = fine).
export function checkProblem(language, c) {
  if (language !== 'web') return c.output.trim() ? null : 'needs an expected output'
  if (!c.selector.trim()) return 'needs an element'
  if (c.kind === 'style' && (!c.name.trim() || !c.expected.trim())) return 'needs a property and a value'
  if (c.kind === 'attr' && !c.name.trim()) return 'needs an attribute name'
  if (c.kind === 'text' && !c.expected.trim()) return 'needs the text to look for'
  if (c.kind === 'count' && !/^\d+$/.test(c.expected.trim())) return 'needs a number'
  return null
}

export function codeProblems(q, n) {
  const problems = []
  if (!q.checks.length) problems.push(`Question ${n} needs at least one check.`)
  q.checks.forEach((c, i) => {
    const problem = checkProblem(q.language, c)
    if (problem) problems.push(`Question ${n}, check ${i + 1} ${problem}.`)
  })
  return problems
}

// A web check as a sentence, for candidates.
export function describeCheck({ kind, selector, name, expected }) {
  if (kind === 'exists') return `There is a ${selector} element`
  if (kind === 'count') return `There ${expected === '1' ? 'is' : 'are'} exactly ${expected} ${selector} element${expected === '1' ? '' : 's'}`
  if (kind === 'text') return `${selector} contains the text “${expected}”`
  if (kind === 'attr') return expected ? `${selector} has ${name} set to “${expected}”` : `${selector} has the ${name} attribute`
  return `${selector} has ${name}: ${expected}`
}

export const isBlank = (source) =>
  source == null || (typeof source === 'string' ? !source.trim() : !source.html?.trim() && !source.css?.trim())

// Answered = they wrote something other than the starter code.
export const isAnswered = (q, answer) => (isCode(q) ? !isBlank(answer) && !same(answer, q.starter) : answer !== undefined)

export const MARK_WORDS = {
  passed: 'All checks passed',
  wrong: 'Wrong answer on some checks',
  error: 'The program crashed',
  timeout: 'The program took too long',
  'too-much-output': 'The program printed too much',
  compile: 'The code didn’t compile',
  blank: 'No answer',
  'bad-check': 'One of the checks isn’t valid',
}
