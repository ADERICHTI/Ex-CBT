// HyperCBT's side of Dawn the copilot: pure helpers for its adapter
// (dawnAdapter.js). The shared parts (history, saving, Best's review, the
// ask-first line) live in Dawn's engine, quality-tools/dawn/core, and are
// re-exported here so existing imports keep working.
import {
  BIG_CHARGE,
  KEEP_MESSAGES,
  REVIEW_BUDGET,
  fixesOnly,
  forSaving,
  historyFor as engineHistoryFor,
  reopened,
  reviewInstruction as engineReviewInstruction,
} from '../../../../quality-tools/dawn/core/engine.js'
import { CODE_OPS, CODE_QUESTION_TOKENS, codeCount, codeForDawn, editNeedsCode } from '../../../../quality-tools/dawn/functions/ai/hypercbt-code.js'
import { inputTokensFor, outputBudget } from './catalog.js'
import { holdFor, typicalCharge } from '../credits/pricing.js'
export { BIG_CHARGE, KEEP_MESSAGES, REVIEW_BUDGET, fixesOnly, forSaving, reopened }

// What Dawn reads of the conversation: its memo plus the last 2 exchanges.
export const historyFor = (messages) => engineHistoryFor(messages, 'teacher')
// Best's checking pass, within edit-test-ops' instruction limit.
export const reviewInstruction = (instruction) => engineReviewInstruction(instruction, 3000)

// The editor's draft as Dawn reads it (the server's hypercbt-chat input).
export function testForDawn(draft) {
  return {
    title: draft.displayName ?? '',
    minutes: Number(draft.minutes) || 15,
    questions: (draft.questions ?? []).map((q) => (q.type === 'code' ? codeForDawn(q) : {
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
  const text = `Build this plan, agreed with the teacher. ${how} Write one multiple-choice question for each line, in order, about what the line says, at the difficulty in brackets, with its right answer marked and a one-sentence explanation.${codeCount(planText(plan)) ? ' A line that starts with “Code in” is a code question in that language instead.' : ''}\nmode: ${add ? 'add' : 'new'}\n${planText(plan)}`
  return text.slice(0, max)
}

// A plan as one build per topic, for when it's too much for one run: the
// first piece starts the test (or adds to it), the rest go after it.
export function planPieces(plan) {
  return plan.sections.map((s, i) => ({ name: s.name, plan: { ...plan, sections: [s], mode: i ? 'add' : plan.mode } }))
}

// One pass over some of the items, when a whole job is too much for one run.
export function passInstruction(instruction, ids) {
  return `${instruction.slice(0, 1700)}\n\nThis job is done a few items at a time. In this pass, change only these items and leave every other one alone (another pass does them): ${ids.join(', ')}`.slice(0, 3000)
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
const EDIT = 'edit-test-ops'
const MAP_ABOVE_TOKENS = 1500 // as hypercbt.js TEST_MAP_ABOVE_TOKENS

// COPY of testMap in peraform/functions/ai/hypercbt.js: keep in step.
export function testMap(test) {
  const lines = [`Test: ${test.title || 'Untitled test'} · ${test.questions.length} questions · ${test.minutes ?? 15} min`]
  for (const q of test.questions) {
    lines.push(`${q.id} · ${String(q.question).replace(/\s+/g, ' ').slice(0, 70)}${q.type === 'code' ? ` · code (${q.language})` : q.answerIndex < 0 ? ' · no answer marked' : ''} · ~${Math.ceil(JSON.stringify(q).length / 3)}`)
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
  const sent = small ? whole : testMap(test) + JSON.stringify(chosen)
  const inChars = instruction + sent.length + (editNeedsCode(part.instruction, sent) ? CODE_OPS.length : 0)
  const touched = chosen.reduce((n, q) => n + Math.ceil(JSON.stringify(q).length / 3), 0)
  const codes = codeCount(part.instruction)
  const newLines = Math.max(0, (String(part.instruction ?? '').match(/^- /gm) ?? []).length - codes)
  let outTokens = part.review ? Math.ceil(150 + touched * 0.3) : Math.ceil(touched * 1.2 + newLines * 95 + codes * CODE_QUESTION_TOKENS + (newLines ? 0 : instruction / 3) + 150)
  let maxOut = part.review ? REVIEW_BUDGET : Math.ceil(outTokens * 2 + 400)
  // No questions named = the change may touch every one, so it gets room for
  // the whole test, not for the length of the request.
  if (!part.review && !part.plan && !chosen.length) {
    outTokens = Math.max(outTokens, Math.ceil((whole.length / 3) * 0.6))
    maxOut = Math.max(maxOut, Math.ceil((whole.length / 3) * 1.4 + 800))
  }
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

// The questions a change touched (added or changed), for the review.
export function touchedIds(before, after) {
  const old = new Map((before.questions ?? []).map((q) => [q.id, JSON.stringify(q)]))
  return (after.questions ?? []).filter((q) => old.get(q.id) !== JSON.stringify(q)).map((q) => q.id)
}
