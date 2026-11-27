// HyperCBT's AI features, for the app's "≈ X credits" hints and hold
// estimates. COPY of peraform/functions/ai/hypercbt-catalog.js (the shared
// aiRun uses that one) - keep the two in step. The helpers below mirror
// peraform/functions/ai/catalog.js.

import { holdFor } from '../credits/pricing.js'

export const AI_FEATURES = {
  // A whole multiple-choice test: from a short description (topic, level,
  // how many questions) or from pasted notes / a syllabus. Every question
  // comes with its correct answer, a one-sentence explanation and a
  // difficulty (easy / medium / hard).
  'create-test': {
    app: 'hypercbt',
    label: 'Create a test with AI',
    tiers: ['quick', 'standard', 'best'],
    defaultTier: 'standard',
    maxChars: { describe: 2000, notes: 30000 },
    // ~90 output tokens a question (text, 4 options, answer, explanation,
    // difficulty), so up to ~60 questions from notes.
    maxTokens: { describe: 6000, notes: 8000 },
    minTokens: { describe: 3000, notes: 4000 },
    overheadTokens: 1000,
    // 10 questions from a short description.
    typical: { inputTokens: 900, outputTokens: 1500 },
  },
  // Review before publishing: reads the test (questions, options, the
  // marked answers) and suggests fixes - unclear wording, a doubtful
  // answer, two right options, weak wrong options, spelling. Read-only: the
  // app shows each suggestion with its own Apply button.
  'review-test': {
    app: 'hypercbt',
    label: 'Review a test with AI',
    tiers: ['quick', 'standard', 'best'],
    defaultTier: 'standard',
    maxChars: { review: 500 }, // what to focus on (optional)
    maxTestChars: 40000, // the test, as compact JSON
    maxTokens: { review: 5000 },
    minTokens: { review: 2000 },
    overheadTokens: 1100,
    typical: { inputTokens: 2000, outputTokens: 1200 },
  },
  // Results tab: a plain-language report on how the test went. Only the
  // totals from hypercbt-stats.js go in (score spread, per-question correct
  // rates, option picks) - never a name, email, Student ID or anyone's own
  // answers. Read-only: it changes nothing.
  'analyse-test-results': {
    app: 'hypercbt',
    label: 'Analyse test results with AI',
    tiers: ['quick', 'standard', 'best'],
    defaultTier: 'standard',
    maxChars: { analyse: 500 }, // what to focus on (optional)
    maxStatsChars: 40000, // the statistics, as compact JSON
    maxTokens: { analyse: 4000 },
    minTokens: { analyse: 1500 },
    overheadTokens: 1300,
    typical: { inputTokens: 3000, outputTokens: 1200 },
  },
  // Edit with Dawn: change the open test by asking. The saved test goes in;
  // the whole test comes back, and the app applies it as one undo step.
  'edit-test': {
    app: 'hypercbt',
    label: 'Edit a test with AI',
    tiers: ['quick', 'standard', 'best'],
    defaultTier: 'standard',
    maxChars: { edit: 3000 }, // the instruction (a Dawn plan, when building one)
    maxTestChars: 40000, // the test, as compact JSON
    maxTokens: { edit: 8000 },
    minTokens: { edit: 3000 },
    overheadTokens: 1200,
    typical: { inputTokens: 2500, outputTokens: 2200 },
  },
  // Dawn's test edits (owner, 2026-11-27): the whole test when small, else
  // a map plus the target questions; only the changes come back.
  'edit-test-ops': {
    app: 'hypercbt',
    label: 'Change a test with Dawn',
    tiers: ['quick', 'standard', 'best'],
    defaultTier: 'quick',
    maxChars: { edit: 3000 },
    maxTestChars: 40000,
    maxTokens: { edit: 6000 },
    minTokens: { edit: 600 },
    overheadTokens: 1700, // system prompt, question rules, 2 examples and schema
    typical: { inputTokens: 1500, outputTokens: 500 },
  },
  // Dawn the copilot (owner, 2026-11-26), HyperCBT's harness: every message
  // gets a reply in words first: an answer, 1-3 questions with tap chips, a
  // plan of the test to edit, or one change to "Do it". It changes nothing
  // itself; Build / Do it run edit-test. Each reply costs a tiny amount:
  // always the quick model.
  'hypercbt-chat': {
    app: 'hypercbt',
    label: 'Talk with Dawn',
    tiers: ['quick'],
    defaultTier: 'quick',
    maxChars: { chat: 2000 }, // the teacher's latest message
    maxTestChars: 12000, // the test, as compact JSON (an outline when bigger)
    maxHistoryChars: 6000, // the conversation before it, newest kept
    maxTokens: { chat: 1500 },
    minTokens: { chat: 600 },
    overheadTokens: 1400, // system prompt, 2 examples and schema
    typical: { inputTokens: 2500, outputTokens: 450 },
  },
}

// Input tokens for a run (what holds are sized on, here and on the server).
export function inputTokensFor(feature, chars) {
  return Math.ceil(chars / 3) + AI_FEATURES[feature].overheadTokens
}

// The least and the most a run reserves, before knowing the balance.
// maxOut: a smaller output budget for this run (aiRun's input.maxOut,
// clamped the same way there), so a small change reserves only what it needs.
export function outputBudget(feature, mode, maxOut) {
  const f = AI_FEATURES[feature]
  const want = Number(maxOut)
  if (!Number.isFinite(want) || want <= 0) return f.maxTokens[mode]
  return Math.max(f.minTokens[mode], Math.min(f.maxTokens[mode], Math.round(want)))
}
export function holdRange(billing, feature, tier, mode, chars, maxOut) {
  const f = AI_FEATURES[feature]
  const model = billing.tiers[tier]
  const input = inputTokensFor(feature, chars)
  const most = outputBudget(feature, mode, maxOut)
  return {
    min: holdFor(billing, model, input, Math.min(f.minTokens[mode], most)),
    max: holdFor(billing, model, input, most),
  }
}
