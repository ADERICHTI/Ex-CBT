// HyperCBT's side of Dawn the copilot: pure helpers for DawnCopilot.jsx
// (the same shape as PeraForm's peraform/src/features/ai/dawnChat.js).
import { AI_FEATURES, inputTokensFor, outputBudget } from './catalog.js'
import { holdFor, typicalCharge } from '../credits/pricing.js'

// The most messages kept in a saved conversation (and sent as history).
export const KEEP_MESSAGES = 80
// The last 2 exchanges go word for word; older ones live in Dawn's memo.
const HISTORY_MESSAGES = 4

// What Dawn reads of the conversation before the new message.
export function historyFor(messages) {
  return messages.slice(-HISTORY_MESSAGES).map((m) => {
    let text = m.text ?? ''
    if (m.lines?.length) text += `\n${m.lines.join('\n')}`
    if (m.built) text += '\n(The teacher built this plan.)'
    if (m.actionDone) text += '\n(The teacher pressed Do it: done.)'
    if (m.undone) text += '\n(The teacher pressed Undo: the change was taken back.)'
    return m.plan ? { role: m.role, text, plan: m.plan } : { role: m.role, text }
  })
}

// The editor's draft as Dawn reads it (the server's hypercbt-chat input).
export function testForDawn(draft) {
  return {
    title: draft.displayName ?? '',
    minutes: Number(draft.minutes) || 15,
    questions: (draft.questions ?? []).map((q) => ({
      id: q.id,
      question: q.question ?? '',
      options: q.options ?? [],
      answerIndex: q.correct ?? -1,
      ...(q.explanation ? { explanation: q.explanation } : {}),
      ...(q.difficulty ? { difficulty: q.difficulty } : {}),
    })),
  }
}

// A plan as text. COPY of testPlanText in peraform/functions/ai/hypercbt.js
// (Dawn reads plans that way): keep the two in step.
export function planText(plan) {
  return [
    `Title: ${plan.title}`,
    `Time limit: ${plan.minutes} minutes`,
    ...plan.sections.flatMap((s) => [`Topic: ${s.name}`, ...s.questions.map((q) => `- ${q}`)]),
  ].join('\n')
}

// A plan's time limit after topics are removed in the panel: the same
// minutes a question as before.
export function scaledMinutes(before, after) {
  const count = (plan) => plan.sections.reduce((n, sec) => n + sec.questions.length, 0)
  const was = count(before)
  if (!was || !before.minutes) return after.minutes
  return Math.max(1, Math.round((before.minutes * count(after)) / was))
}

// The instruction that builds an agreed plan with edit-test.
export function buildInstruction(plan, hasQuestions, max = 3000) {
  const add = plan.mode === 'add' && hasQuestions
  const how = add
    ? 'Keep every question the test has now, unchanged, and add these questions after them.'
    : 'Remove every question the test has now, then add these, and set the title and time limit.'
  const text = `Build this plan, agreed with the teacher. ${how} Write one multiple-choice question for each line, in order, about what the line says, at the difficulty in brackets, with its right answer marked and a one-sentence explanation.\nmode: ${add ? 'add' : 'new'}\n${planText(plan)}`
  return text.slice(0, max)
}

// Firestore takes no undefined values: drop them before saving.
export function forSaving(messages) {
  return JSON.parse(JSON.stringify(messages.slice(-KEEP_MESSAGES)))
}

// A saved conversation, reopened: the editor's undo history is gone, so
// earlier changes can't be undone from the panel any more.
export function reopened(messages) {
  return (Array.isArray(messages) ? messages : []).map((m) => (m.undoable && !m.undone ? { ...m, undoable: false } : m))
}

// The test's content, to tell whether anything changed since Dawn's edit.
export function contentKey(draft) {
  return JSON.stringify([draft?.displayName, draft?.minutes, draft?.questions])
}

// ── What a change will cost, before it runs (owner, 2026-11-27) ──────
// As PeraForm's: measure exactly what will be sent (the whole test when
// small, else the map plus the target questions) and what should come back
// (about the size of the targets, plus ~95 tokens for each new question a
// plan asks for). "most" is the ceiling: the run gets that output budget
// (aiRun input.maxOut) and the server reserves exactly that.
export const BIG_CHARGE = 1000 // millicredits = 1 credit
export const REVIEW_BUDGET = 900
const EDIT = 'edit-test-ops'
const MAP_ABOVE_TOKENS = 1500 // as hypercbt.js TEST_MAP_ABOVE_TOKENS

// COPY of testMap in peraform/functions/ai/hypercbt.js: keep in step.
export function testMap(test) {
  const lines = [`Test: ${test.title || 'Untitled test'} · ${test.questions.length} questions · ${test.minutes ?? 15} min`]
  for (const q of test.questions) {
    lines.push(`${q.id} · ${String(q.question).replace(/\s+/g, ' ').slice(0, 70)}${q.answerIndex < 0 ? ' · no answer marked' : ''} · ~${Math.ceil(JSON.stringify(q).length / 3)}`)
  }
  return lines.join('\n')
}

export function estimateEdit(billing, part, tier, draft) {
  const test = testForDawn(draft)
  const targets = new Set(part.targets ?? [])
  const chosen = test.questions.filter((q) => targets.has(q.id))
  const whole = JSON.stringify(test)
  const small = Math.ceil(whole.length / 3) <= MAP_ABOVE_TOKENS || !chosen.length
  const instruction = part.instruction?.length ?? 0
  const inChars = instruction + (small ? whole.length : testMap(test).length + JSON.stringify(chosen).length)
  const touched = chosen.reduce((n, q) => n + Math.ceil(JSON.stringify(q).length / 3), 0)
  const newLines = (String(part.instruction ?? '').match(/^- /gm) ?? []).length
  let outTokens = part.review ? Math.ceil(150 + touched * 0.3) : Math.ceil(touched * 1.2 + newLines * 95 + (newLines ? 0 : instruction / 3) + 150)
  const maxOut = part.review ? REVIEW_BUDGET : Math.ceil(outTokens * 2 + 400)
  const budget = outputBudget(EDIT, 'edit', maxOut)
  outTokens = Math.min(outTokens, budget)
  const model = billing.tiers[tier]
  const input = inputTokensFor(EDIT, inChars)
  return { about: typicalCharge(billing, model, input, outTokens), most: holdFor(billing, model, input, budget), maxOut }
}

// A change, with Best's review pass when asked for.
export function estimateChange(billing, part, tier, draft, best) {
  const e = estimateEdit(billing, part, tier, draft)
  if (!best) return e
  const r = estimateEdit(billing, { ...part, review: true, instruction: reviewInstruction(part.instruction) }, tier, draft)
  return { about: e.about + r.about, most: e.most + r.most, maxOut: e.maxOut }
}

// ── Best: a second, checking pass ────────────────────────────────────
export function reviewInstruction(instruction) {
  return `Check a change you just made against this request: "${String(instruction).slice(0, 1200)}"
What you see already HAS the change. If anything is wrong or missing for that request (a wrong or missing right answer, options that don't fit, a wrong difficulty, the wrong order, wording that doesn't match, something changed that wasn't asked), return only "update" changes that fix what's there: never add, remove or move anything, since the change itself is already done. If it's right, return no changes at all.`.slice(0, AI_FEATURES[EDIT].maxChars.edit)
}

// A review only corrects what's there: its adds, removes and moves, and
// any title or time change, are dropped (as PeraForm's fixesOnly).
export function fixesOnly(result) {
  const ops = Array.isArray(result?.ops) ? result.ops : []
  return { ops: ops.filter((o) => o?.op === 'update'), summary: result?.summary ?? '' }
}

// The questions a change touched (added or changed), for the review.
export function touchedIds(before, after) {
  const old = new Map((before.questions ?? []).map((q) => [q.id, JSON.stringify(q)]))
  return (after.questions ?? []).filter((q) => old.get(q.id) !== JSON.stringify(q)).map((q) => q.id)
}
