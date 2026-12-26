import test from 'node:test'
import assert from 'node:assert/strict'
import { applyTestOps } from '../src/features/ai/testOps.js'
import { trySolutions, tryCode, tryOps } from '../src/features/ai/tryCode.js'
import { buildInstruction, estimateEdit, testForDawn, testMap } from '../src/features/ai/dawnChat.js'
import { dawnHints } from '../src/features/ai/dawnHints.js'
import { DEFAULT_BILLING } from '../src/features/credits/pricing.js'

// Dawn's code questions: tried on the code server before they land.
const sum = [['2\n3', '5'], ['-4\n10', '6'], ['0\n0', '0'], ['1\n1', '2']].map(([input, output], i) => ({ input, output, shown: i === 0 }))
const code = (over = {}) => ({ language: 'python', starter: '', solution: 'x', checks: sum, ...over })
// Stands in for the server: a real sum of the input's two lines.
const run = async ({ draft }) => ({
  data: { compile: null, runs: draft.checks.map((c) => { const actual = String(c.input.split('\n').reduce((a, b) => a + Number(b), 0)); return { pass: actual === c.output, status: 'ok', actual } }) },
})
const broken = async () => ({ data: { compile: { status: 'error' }, runs: [] } })
const busy = async () => { throw new Error('busy') }
const now = { waits: [0] }
const mine = { id: 'c1', type: 'code', question: 'Add them', options: [], correct: null, language: 'python', starter: 'pass', checks: sum.slice(0, 2) }

test('a good sample answer keeps every check, one shown and some hidden', async () => {
  const { code: got } = await tryCode(run, code(), now)
  assert.equal(got.checks.length, 4)
  assert.deepEqual(got.checks.map((c) => c.shown), [true, false, false, false])
  const all = await tryCode(run, code({ checks: sum.map((c) => ({ ...c, shown: true })) }), now)
  assert.equal(all.code.checks.at(-1).shown, false)
})

test('a check the answer disagrees with never lands; too few left, nor does the question', async () => {
  const wrong = (n) => sum.map((c, i) => (i < n ? { ...c, output: '99' } : c))
  const { code: got } = await tryCode(run, code({ checks: wrong(1) }), now)
  assert.deepEqual(got.checks.map((c) => c.output), ['6', '0', '2'])
  assert.equal(got.checks[0].shown, true) // still an example to see
  assert.match((await tryCode(run, code({ checks: wrong(3) }), now)).why, /didn’t agree/)
  assert.match((await tryCode(run, code({ checks: wrong(1) }), { ...now, strict: true })).why, /didn’t agree/)
  assert.match((await tryCode(broken, code(), now)).why, /compile/)
  assert.match((await tryCode(busy, code(), now)).why, /busy/)
  assert.match((await tryCode(run, null, now)).why, /complete/)
})

test('ops: added and changed only once tried, never without', async () => {
  const draft = { displayName: 'T', minutes: 5, questions: [mine] }
  const ops = [
    { op: 'add', id: 'new-1', after: 'c1', question: 'Sum', options: [], answer: '', explanation: '', difficulty: 'easy', code: code() },
    { op: 'add', id: 'new-2', after: 'new-1', question: 'Bad', options: [], answer: '', code: null },
    { op: 'update', id: 'c1', question: '', options: [], answer: '', code: code() },
  ]
  const untried = applyTestOps(draft, { ops })
  assert.equal(untried.applied, 0)
  assert.equal(untried.skipped.length, 3)
  const r = applyTestOps(draft, { ops: await tryOps(run, ops, draft.questions, now) }, () => 'n1')
  assert.deepEqual(r.draft.questions.map((q) => [q.id, q.type, q.checks.length, q.correct]), [['c1', 'code', 4, null], ['n1', 'code', 4, null]])
  assert.equal(r.draft.questions[0].starter, 'pass') // the teacher's starting code stays
  assert.equal(r.skipped.length, 1)
  assert.ok(!JSON.stringify(r.draft).includes('solution'))
})

test('ops: a teacher’s long checks are never rewritten; wording still changes', async () => {
  const long = { ...mine, checks: [{ input: 'x'.repeat(1500), output: '1', shown: true }] }
  const draft = { questions: [long] }
  const ops = await tryOps(run, [{ op: 'update', id: 'c1', code: code() }, { op: 'update', id: 'c1', question: 'Add the two numbers' }], draft.questions, now)
  const r = applyTestOps(draft, { ops })
  assert.match(r.skipped[0].why, /too long/)
  assert.equal(r.draft.questions[0].question, 'Add the two numbers')
  assert.deepEqual(r.draft.questions[0].checks, long.checks)
})

test('review: Dawn’s own answer shows which check disagrees', async () => {
  const q = { ...mine, checks: [sum[0], { ...sum[1], output: '7' }] }
  const [s] = await trySolutions(run, [{ questionId: 'c1', source: 'x', css: '' }], [q], now)
  assert.match(s.detail, /printed “6” for check 2, which expects “7”/)
  assert.deepEqual(await trySolutions(run, [{ questionId: 'c1', source: 'x' }], [mine], now), [])
  assert.deepEqual(await trySolutions(broken, [{ questionId: 'c1', source: 'x' }], [q], now), [])
  assert.deepEqual(await trySolutions(busy, [{ questionId: 'c1', source: 'x' }], [q], now), [])
})

test('Dawn reads code questions as code, in the map too', () => {
  const test = testForDawn({ displayName: 'T', minutes: 5, questions: [mine] })
  assert.equal(test.questions[0].type, 'code')
  assert.equal(test.questions[0].answerIndex, undefined)
  assert.match(testMap(test), /code \(python\)/)
  assert.doesNotMatch(testMap(test), /no answer marked/)
})

test('estimates leave room for code; plans say which lines are code', () => {
  const draft = { questions: [] }
  const most = (instruction) => estimateEdit(DEFAULT_BILLING, { instruction }, 'quick', draft).maxOut
  assert.ok(most('Add 3 Python code questions') >= 3000)
  assert.ok(most('Add 3 harder questions') < 1500)
  const plan = { title: 'P', mode: 'new', minutes: 20, sections: [{ name: 'A', questions: ['Code in Python: reverse a word (easy)', 'What a loop is (easy)'] }] }
  assert.match(buildInstruction(plan, false), /“Code in”/)
})

test('a hint when a code question’s checks aren’t finished', () => {
  assert.deepEqual(dawnHints({ questions: [mine] }), [])
  const [h] = dawnHints({ questions: [{ ...mine, checks: [{ input: '', output: '', shown: true }] }] })
  assert.equal(h.actionLabel, 'Write them')
})
