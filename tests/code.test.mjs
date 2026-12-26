// Code questions: what candidates can read, saving and loading, problems,
// marks. No emulator needed.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sameOutput, markOf, cleanSource } from '../functions/code.js'
import { applyTestOps } from '../src/features/ai/testOps.js'
import { dawnHints } from '../src/features/ai/dawnHints.js'
import { STARTERS, blankCode, changeLanguage, codeFields, codeProblems, describeCheck, isAnswered, languageLosesWork } from '../src/lib/code.js'
import { statsWithCode } from '../src/lib/codeStats.js'
import { keepQuestion, keepSummary } from '../src/lib/keep.js'

const code = (over = {}) => ({ id: 'q', question: 'Add', explanation: '', difficulty: '', ...blankCode('python'), checks: [{ input: '1 2', output: '3', shown: true }, { input: '5 5', output: '10', shown: false }], ...over })

test('output: line endings and trailing space don’t matter, the rest does', () => {
  assert.ok(sameOutput('a \r\nb\n\n', 'a\nb'))
  assert.ok(!sameOutput('A', 'a'))
  assert.ok(!sameOutput(' a', 'a'))
  assert.ok(!sameOutput('a\n\nb', 'a\nb'))
})
test('marks are the share of checks passed', () => {
  assert.deepEqual(markOf([{ pass: true, status: 'ok' }, { pass: false, status: 'timeout' }, { pass: true, status: 'ok' }]), { passed: 2, total: 3, points: 0.67, status: 'timeout' })
  assert.equal(markOf([]).points, 0)
})
test('answers are cleaned by language', () => {
  assert.equal(cleanSource({ language: 'python' }, '  \n'), null)
  assert.equal(cleanSource({ language: 'python' }, { html: 'x' }), null)
  assert.deepEqual(cleanSource({ language: 'web' }, { html: '<p>', evil: 1 }), { html: '<p>', css: '' })
})
test('changing language: programs keep their checks, HTML & CSS starts again', () => {
  const java = changeLanguage(code(), 'java')
  assert.equal(java.starter, STARTERS.java)
  assert.equal(java.checks.length, 2)
  assert.equal(changeLanguage(code({ starter: 'mine' }), 'c').starter, 'mine')
  assert.ok(languageLosesWork(code(), 'web'))
  assert.ok(!languageLosesWork({ ...code(), ...blankCode('python') }, 'web'))
  assert.equal(changeLanguage(code(), 'web').checks[0].kind, 'style')
})
test('problems name the question and check', () => {
  assert.deepEqual(codeProblems(code(), 2), [])
  assert.deepEqual(codeProblems(code({ checks: [] }), 2), ['Question 2 needs at least one check.'])
  const web = code({ language: 'web', checks: [{ kind: 'count', selector: 'li', name: '', expected: 'x', shown: false }] })
  assert.deepEqual(codeProblems(web, 1), ['Question 1, check 1 needs a number.'])
})
test('a file with junk in it can’t break a question', () => {
  const q = codeFields({ language: 'cobol', starter: 5, checks: [null, { input: {}, output: 7 }] })
  assert.deepEqual(q, { type: 'code', language: 'python', starter: '5', checks: [{ input: '', output: '', shown: false }, { input: '', output: '7', shown: false }] })
})
test('starter code left alone isn’t an answer', () => {
  const q = code({ starter: 'x = 1' })
  assert.ok(!isAnswered(q, undefined))
  assert.ok(!isAnswered(q, 'x = 1'))
  assert.ok(isAnswered(q, 'x = 2'))
  assert.ok(isAnswered({ options: ['a'] }, 'a'))
})
test('web checks read as sentences', () => {
  assert.equal(describeCheck({ kind: 'style', selector: 'h1', name: 'color', expected: 'red' }), 'h1 has color: red')
  assert.equal(describeCheck({ kind: 'count', selector: 'li', expected: '1' }), 'There is exactly 1 li element')
})
test('Keep holds the whole code question', () => {
  const item = keepQuestion(code())
  assert.equal(JSON.parse(item.payload).checks.length, 2)
  assert.equal(keepSummary(item), 'Code · Python')
})
test('Dawn can reword a code question but not give it options', () => {
  const draft = { questions: [code()] }
  assert.equal(applyTestOps(draft, { ops: [{ op: 'update', id: 'q', question: 'Sum' }] }).draft.questions[0].question, 'Sum')
  assert.equal(applyTestOps(draft, { ops: [{ op: 'update', id: 'q', options: ['a', 'b'] }] }).applied, 0)
  assert.deepEqual(dawnHints(draft), [])
})
test('summary: average mark, without results still being marked', () => {
  const sub = (points, status, extra) => ({ answers: ['x'], score: points, codeResults: { 0: { points, status } }, ...extra })
  const s = statsWithCode([{ id: 'q', question: 'Add', type: 'code', options: [] }], [''], [sub(1, 'passed'), sub(0.5, 'wrong'), sub(0, 'blank'), sub(0, 'wrong', { marking: 'pending' })])
  assert.equal(s.count, 3)
  assert.deepEqual([s.questions[0].correctRate, s.questions[0].noAnswer, s.questions[0].code], [0.5, 1, { full: 1, part: 1, none: 0 }])
})
