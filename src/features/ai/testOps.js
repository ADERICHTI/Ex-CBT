// Dawn's test edits (edit-test-ops, owner 2026-11-27): a list of changes,
// not the whole test. Applied here, each checked, so a bad answer can't
// break the test; each change that can't be made is skipped with a plain
// reason. Pure (as PeraForm's applyQuestionOps), so tests and the eval can
// use it.
//   draft questions: { id, question, options, correct (index or null), explanation, difficulty }
//   → { draft, applied, skipped: [{ change, why }] }

import { MAX_CHECK_TEXT } from '../../../../quality-tools/dawn/functions/ai/hypercbt-code.js'
import { STARTERS, codeFields } from '../../lib/code.js'

const freshId = () => Math.random().toString(36).slice(2, 10) // as services/firestore.js newQuestionId
const norm = (s) => String(s ?? '').trim().toLowerCase()
const DIFFICULTIES = ['easy', 'medium', 'hard']

export function applyTestOps(draft, { ops = [], title, minutes } = {}, newId = freshId) {
  let items = [...(draft.questions ?? [])]
  const ids = {} // the AI's "new-1" → the real id
  const real = (id) => ids[id] ?? id
  const at = (id) => items.findIndex((q) => q.id === real(id))
  const place = (after) => (after === 'start' ? 0 : at(after) >= 0 ? at(after) + 1 : items.length)
  const skipped = []
  const skip = (change, why, same) => skipped.push({ change, why, ...(same ? { same } : {}) })
  let applied = 0
  const has = (v) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)
  const cleanOptions = (list) => list.map((o) => String(o).trim()).filter(Boolean).slice(0, 8)

  for (const op of Array.isArray(ops) ? ops : []) {
    if (!op || typeof op !== 'object') continue
    if (op.op === 'update') {
      const i = at(op.id)
      if (i < 0) {
        skip(op, 'that question isn’t in the test')
        continue
      }
      const old = items[i]
      const next = { ...old }
      if (has(op.question)) next.question = String(op.question).trim().slice(0, old.type === 'code' || op.code ? 4000 : 1000)
      // A code question's new code part: only once Dawn's sample answer has
      // passed its checks on the code server (tryCode.js).
      if (op.code !== undefined) {
        const long = old.type === 'code' && old.checks.some((c) => Object.values(c).some((v) => String(v).length > MAX_CHECK_TEXT))
        if (!op.code || !op.tried || long) {
          skip(op, long ? 'its checks are too long for Dawn to rewrite' : (op.codeWhy ?? 'Dawn’s sample answer wasn’t tried'))
          continue
        }
        const { language, checks } = op.code
        const starter = op.code.starter ?? (old.type === 'code' && old.language === language ? old.starter : STARTERS[language])
        Object.assign(next, codeFields({ language, starter, checks }), { options: [], correct: null })
      } else if (old.type === 'code' && (has(op.options) || has(op.answer))) {
        skip(op, 'code questions have checks instead of options')
        continue
      }
      if (has(op.options)) {
        const options = cleanOptions(op.options)
        if (options.length >= 2) {
          next.options = options
          // The right answer follows its text when the options change.
          const was = old.correct != null ? old.options?.[old.correct] : null
          const keep = was != null ? options.findIndex((o) => norm(o) === norm(was)) : -1
          next.correct = keep >= 0 ? keep : null
        } else skip(op, 'a question needs at least two options')
      }
      if (has(op.answer)) {
        const k = next.options.findIndex((o) => norm(o) === norm(op.answer))
        if (k >= 0) next.correct = k
        else skip(op, `the right answer “${op.answer}” isn’t one of its options`)
      }
      if (has(op.explanation)) next.explanation = String(op.explanation).trim().slice(0, 300)
      if (DIFFICULTIES.includes(op.difficulty)) next.difficulty = op.difficulty
      if (JSON.stringify(next) === JSON.stringify(old)) {
        if (!skipped.some((x) => x.change === op)) skip(op, `there was nothing to change on “${String(old.question || 'Untitled').slice(0, 60)}”`, true)
        continue
      }
      items[i] = next
      applied++
    } else if (op.op === 'add' && op.code !== undefined) {
      if (!op.code || !op.tried || !has(op.question)) {
        skip(op, op.codeWhy ? `a code question was left out: ${op.codeWhy}` : 'a new code question needs its words and checks, and Dawn didn’t send them')
        continue
      }
      const item = {
        id: newId(),
        question: String(op.question).trim().slice(0, 4000),
        options: [],
        correct: null,
        ...codeFields({ ...op.code, starter: op.code.starter ?? STARTERS[op.code.language] }),
        explanation: has(op.explanation) ? String(op.explanation).trim().slice(0, 300) : '',
        difficulty: DIFFICULTIES.includes(op.difficulty) ? op.difficulty : '',
      }
      items.splice(place(op.after), 0, item)
      if (typeof op.id === 'string') ids[op.id] = item.id
      applied++
    } else if (op.op === 'add') {
      const options = cleanOptions(Array.isArray(op.options) ? op.options : [])
      if (!has(op.question) || options.length < 2) {
        skip(op, 'a new question needs its words and at least two options, and Dawn didn’t send them')
        continue
      }
      const k = options.findIndex((o) => norm(o) === norm(op.answer))
      const item = {
        id: newId(),
        question: String(op.question).trim().slice(0, 1000),
        options,
        correct: k >= 0 ? k : null,
        explanation: has(op.explanation) ? String(op.explanation).trim().slice(0, 300) : '',
        difficulty: DIFFICULTIES.includes(op.difficulty) ? op.difficulty : '',
      }
      items.splice(place(op.after), 0, item)
      if (typeof op.id === 'string') ids[op.id] = item.id
      applied++
    } else if (op.op === 'remove') {
      const i = at(op.id)
      if (i < 0) {
        skip(op, 'that question isn’t in the test')
        continue
      }
      items.splice(i, 1)
      applied++
    } else if (op.op === 'move') {
      const i = at(op.id)
      if (i < 0) {
        skip(op, 'that question isn’t in the test')
        continue
      }
      const [item] = items.splice(i, 1)
      items.splice(place(op.after), 0, item)
      applied++
    } else skip(op, 'Dawn sent a change it doesn’t know how to make')
  }

  const next = { ...draft, questions: items }
  if (typeof title === 'string' && title.trim() && title.trim() !== draft.displayName) {
    next.displayName = title.trim().slice(0, 200)
    applied++
  }
  if (Number.isInteger(minutes) && minutes > 0 && minutes !== draft.minutes) {
    next.minutes = Math.min(180, minutes)
    applied++
  }
  return applied ? { draft: next, applied, skipped } : { draft, applied, skipped }
}
