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
  assert.match(text, /Replace the test’s questions/)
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
