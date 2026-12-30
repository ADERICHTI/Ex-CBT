import test from 'node:test'
import assert from 'node:assert/strict'
import { buildInstruction, contentKey, forSaving, historyFor, planText, reopened, scaledMinutes, testForDawn } from '../src/features/ai/dawnChat.js'
import { dawnHints } from '../src/features/ai/dawnHints.js'

// Dawn the copilot in HyperCBT: the harness's pure helpers and quiet hints.
const q = (id, question, options, correct = null) => ({ id, question, options, correct, explanation: '', difficulty: '' })
const plan = {
  title: 'The water cycle',
  mode: 'new',
  minutes: 8,
  sections: [{ name: 'Evaporation', questions: ['What evaporation is (easy)'] }],
  next: ['Review the answers'],
}

test('hints: a good test has none', () => {
  assert.deepEqual(dawnHints({ questions: [q('a', 'What is rain?', ['Water', 'Ice'], 0)] }), [])
  assert.deepEqual(dawnHints(null), [])
})

test('hints: no options, no right answer, an empty answer, the same option twice', () => {
  const hints = dawnHints({
    questions: [
      q('a', 'What is rain?', ['', ''], null),
      q('b', 'What is snow?', ['Ice', 'Water'], null),
      q('c', 'What is hail?', ['Ice', ''], 1),
      q('d', 'What is fog?', ['Cloud', 'cloud ', 'Smoke'], 0),
      q('e', '', [], null), // still being written: left alone
    ],
  })
  assert.deepEqual(
    hints.map((h) => h.id),
    ['no-options:a', 'no-options:c', 'no-answer:b', 'blank-answer:c:1', 'same-option:d:cloud'],
  )
  assert.equal(hints[0].actionLabel, 'Suggest some')
  assert.match(hints[0].ask, /Question 1 “What is rain\?” has no options yet/)
  assert.match(hints[2].ask, /Its options are: Ice, Water/)
})

test('hints: the same question twice', () => {
  const hints = dawnHints({ questions: [q('a', 'What is rain?', ['x', 'y'], 0), q('b', ' what is  RAIN? ', ['x', 'y'], 1)] })
  assert.deepEqual(hints.map((h) => h.id), ['duplicate:b'])
  assert.equal(hints[0].text, 'Questions 1 and 2 ask the same thing.')
})

test('the draft as Dawn reads it: answerIndex, -1 for none', () => {
  const t = testForDawn({ displayName: 'T', minutes: '12', questions: [q('a', 'Q', ['x', 'y'], 1), { ...q('b', 'R', ['x', 'y']), explanation: 'Why', difficulty: 'hard' }] })
  assert.deepEqual(t, {
    title: 'T',
    minutes: 12,
    questions: [
      { id: 'a', question: 'Q', options: ['x', 'y'], answerIndex: 1 },
      { id: 'b', question: 'R', options: ['x', 'y'], answerIndex: -1, explanation: 'Why', difficulty: 'hard' },
    ],
  })
})

test('build: one instruction that fits edit-test, replace or add', () => {
  const text = buildInstruction(plan, false)
  assert.match(text, /Remove every question the test has now/)
  assert.ok(text.includes(planText(plan)))
  assert.match(buildInstruction({ ...plan, mode: 'add' }, true), /Keep every question/)
  // "add" to an empty test is a new test.
  assert.match(buildInstruction({ ...plan, mode: 'add' }, false), /mode: new/)
  const huge = { ...plan, sections: Array.from({ length: 6 }, () => ({ name: 'S', questions: Array(8).fill('q'.repeat(120)) })) }
  assert.ok(buildInstruction(huge, false, 3000).length <= 3000)
})

test('conversation: history notes presses, saving drops undefined, reopening drops Undo', () => {
  const messages = [
    { id: '1', role: 'owner', text: 'Hi' },
    { id: '2', role: 'dawn', text: 'Plan', plan, built: true },
    { id: '3', role: 'dawn', kind: 'report', text: 'Done.', lines: ['2 questions added'], undoable: true, cost: undefined },
  ]
  const history = historyFor(messages)
  assert.equal(history[1].plan, plan)
  assert.match(history[1].text, /built this plan/)
  assert.match(history[2].text, /2 questions added/)
  assert.equal('cost' in forSaving(messages)[2], false)
  assert.equal(reopened(messages)[2].undoable, false)
  assert.notEqual(contentKey({ displayName: 'a', questions: [] }), contentKey({ displayName: 'b', questions: [] }))
})

test('a topic removed from a plan shrinks its time limit', () => {
  const before = { minutes: 8, sections: [{ name: 'A', questions: ['1', '2', '3'] }, { name: 'B', questions: ['4', '5', '6', '7', '8'] }] }
  assert.equal(scaledMinutes(before, { ...before, sections: before.sections.slice(0, 1) }), 3)
  assert.equal(scaledMinutes({ ...before, minutes: undefined }, { minutes: 4, sections: [] }), 4)
})

// ── Changes only, estimates, Best (owner, 2026-11-27) ─────────────────
import { applyTestOps } from '../src/features/ai/testOps.js'
import { changes } from '../src/features/ai/applyEdit.js'
import { BIG_CHARGE, REVIEW_BUDGET, estimateChange, estimateEdit, reviewInstruction, testMap, touchedIds } from '../src/features/ai/dawnChat.js'
import { AI_FEATURES, holdRange, outputBudget } from '../src/features/ai/catalog.js'
import { DEFAULT_BILLING } from '../src/features/credits/pricing.js'

const base = {
  displayName: 'Weather',
  minutes: 10,
  questions: [q('a', 'What is rain?', ['Water', 'Ice'], 0), q('b', 'What is snow?', ['Ice', 'Steam'], null), q('c', 'What is fog?', ['Cloud', 'Smoke'], 0)],
}
let n = 0
const ids = () => `id${++n}`

test('test ops: update, add in order, move, remove, title and time', () => {
  const { draft, applied, skipped } = applyTestOps(
    base,
    {
      ops: [
        { op: 'update', id: 'b', answer: 'Ice' },
        { op: 'add', id: 'new-1', after: 'a', question: 'What is hail?', options: ['Ice balls', 'Rain'], answer: 'Ice balls', difficulty: 'easy' },
        { op: 'add', id: 'new-2', after: 'new-1', question: 'What is sleet?', options: ['Mixed rain and snow', 'Fog'], answer: 'Mixed rain and snow' },
        { op: 'move', id: 'c', after: 'start' },
        { op: 'remove', id: 'a' },
      ],
      title: 'Weather words',
      minutes: 12,
    },
    ids,
  )
  assert.deepEqual(skipped, [])
  assert.equal(applied, 7)
  assert.deepEqual(draft.questions.map((x) => x.question), ['What is fog?', 'What is hail?', 'What is sleet?', 'What is snow?'])
  assert.equal(draft.questions[3].correct, 0)
  assert.equal(draft.questions[1].correct, 0)
  assert.equal(draft.questions[1].difficulty, 'easy')
  assert.equal(draft.displayName, 'Weather words')
  assert.equal(draft.minutes, 12)
  assert.equal(draft.questions[0], base.questions[2]) // untouched questions keep their object
})

test('test ops: the right answer follows its text when options change', () => {
  const { draft } = applyTestOps(base, { ops: [{ op: 'update', id: 'a', options: ['Ice', 'Water', 'Steam'] }] })
  assert.equal(draft.questions[0].correct, 1)
  const gone = applyTestOps(base, { ops: [{ op: 'update', id: 'a', options: ['Ice', 'Steam'] }] })
  assert.equal(gone.draft.questions[0].correct, null)
})

test('test ops: skips what it can’t do, with reasons, and leaves the test alone when nothing fits', () => {
  const out = applyTestOps(base, {
    ops: [
      { op: 'update', id: 'zz', question: 'x' },
      { op: 'update', id: 'a', answer: 'Lava' },
      { op: 'add', id: 'new-1', question: '', options: [] },
      { op: 'spin', id: 'a' },
    ],
  })
  assert.equal(out.applied, 0)
  assert.equal(out.draft, base)
  assert.deepEqual(out.skipped.map((x) => x.why), [
    'that question isn’t in the test',
    'the right answer “Lava” isn’t one of its options',
    'a new question needs its words and at least two options, and Dawn didn’t send them',
    'Dawn sent a change it doesn’t know how to make',
  ])
})

test('the report reads the test, not the AI', () => {
  const { draft } = applyTestOps(base, { ops: [{ op: 'remove', id: 'c' }, { op: 'update', id: 'b', answer: 'Ice' }] })
  assert.deepEqual(changes(base, draft).lines, ['1 changed', '1 removed'])
  assert.deepEqual(changes(base, base).lines, [])
})

const longTest = (count) => ({
  displayName: 'Long',
  minutes: 60,
  questions: Array.from({ length: count }, (_, i) => q(`q${i}`, `Question ${i} about the weather`, ['Alpha', 'Beta', 'Gamma', 'Delta'], 0)),
})

test('estimates measure the questions a change touches, with a ceiling the server keeps', () => {
  const big = longTest(200)
  const one = estimateEdit(DEFAULT_BILLING, { instruction: 'Make it harder', targets: ['q7'] }, 'quick', big)
  const all = estimateEdit(DEFAULT_BILLING, { instruction: 'Make it harder', targets: big.questions.map((x) => x.id) }, 'quick', big)
  assert.ok(all.about > one.about * 5)
  assert.ok(one.about < BIG_CHARGE)
  assert.ok(one.most > one.about)
  assert.equal(outputBudget('edit-test-ops', 'edit', one.maxOut), one.maxOut)
  // A plan of 30 new questions writes ~95 tokens each.
  const plan = `Build this plan.\n${Array.from({ length: 30 }, (_, i) => `- Question ${i} (easy)`).join('\n')}`
  const built = estimateEdit(DEFAULT_BILLING, { instruction: plan, targets: [] }, 'quick', { displayName: '', minutes: 10, questions: [] })
  assert.ok(built.maxOut > 30 * 95)
})

test('Best adds a review pass to the estimate; the review is small and names the request', () => {
  const part = { instruction: 'Mark the right answers', targets: ['a', 'b'] }
  const std = estimateChange(DEFAULT_BILLING, part, 'quick', base, false)
  const best = estimateChange(DEFAULT_BILLING, part, 'quick', base, true)
  assert.ok(best.about > std.about && best.most > std.most)
  assert.ok(reviewInstruction('Mark the answers').includes('"Mark the answers"'))
  assert.ok(reviewInstruction('x'.repeat(5000)).length <= AI_FEATURES['edit-test-ops'].maxChars.edit)
  assert.ok(REVIEW_BUDGET < AI_FEATURES['edit-test-ops'].maxTokens.edit)
  assert.deepEqual(touchedIds(base, { questions: [base.questions[0], { ...base.questions[1], correct: 0 }, { id: 'new' }] }), ['b', 'new'])
})

test('the map: one short line per question; holds follow the budget', () => {
  const map = testMap({ title: 'T', minutes: 5, questions: [{ id: 'q1', question: 'What  is\nrain?', options: ['a', 'b'], answerIndex: -1 }] })
  assert.match(map, /^Test: T · 1 questions · 5 min\nq1 · What is rain\? · no answer marked · ~\d+$/)
  const full = holdRange(DEFAULT_BILLING, 'edit-test-ops', 'quick', 'edit', 3000)
  const small = holdRange(DEFAULT_BILLING, 'edit-test-ops', 'quick', 'edit', 3000, 1000)
  assert.ok(small.max < full.max)
})

test('Dawn reads only the last 6 exchanges word for word (the memo keeps the rest)', () => {
  const many = Array.from({ length: 16 }, (_, i) => ({ id: String(i), role: i % 2 ? 'dawn' : 'owner', text: `m${i}` }))
  assert.deepEqual(historyFor(many).map((m) => m.text), Array.from({ length: 12 }, (_, i) => `m${i + 4}`))
})

test('Best’s review only fixes what’s there', async () => {
  const { fixesOnly } = await import('../src/features/ai/dawnChat.js')
  const out = fixesOnly({ ops: [{ op: 'update', id: 'a' }, { op: 'add', id: 'new-1' }, { op: 'remove', id: 'b' }], title: 'New', minutes: 9 })
  assert.deepEqual(out.ops, [{ op: 'update', id: 'a' }])
  assert.equal(out.title, undefined)
  assert.equal(out.minutes, undefined)
  assert.ok(reviewInstruction('x').includes('never add, remove or move anything'))
})
