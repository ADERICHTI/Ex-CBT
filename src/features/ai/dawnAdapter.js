import { REVIEW_BUDGET } from '../../../../quality-tools/dawn/core/engine.js'
import { changes } from './applyEdit.js'
import { AI_FEATURES } from './catalog.js'
import { buildInstruction, contentKey, estimateChange, fixesOnly, reviewInstruction, testForDawn, touchedIds } from './dawnChat.js'
import { dawnHints } from './dawnHints.js'
import { applyTestOps } from './testOps.js'
import { tryOps } from './tryCode.js'

// HyperCBT's adapter for Dawn's shared engine (quality-tools/dawn/core).
// Everything here is about tests: one tool (the questions, changes only),
// how it runs and lands, Best's review, estimates and hints. The flow
// itself is the engine's.
//
// ctx (from DawnCopilot): { testId, view, billing, runCode }

const EDIT = 'edit-test-ops'
// Flash-Lite, as PeraForm's edits (checked by peraform's npm run eval:dawn).
const EDIT_TIER = AI_FEATURES[EDIT].defaultTier
const TOOLS = { questions: { feature: EDIT, step: 'Writing the changes to your questions' } }

export const hypercbtAdapter = {
  thing: 'test',
  who: 'teacher',
  tools: TOOLS,
  tierOf: () => EDIT_TIER,
  planNext: ['Review the answers', 'Add explanations'],

  chat: {
    feature: 'hypercbt-chat',
    holdChars: (text, draft) => Math.min(12000, JSON.stringify(testForDawn(draft)).length) + 3000 + text.length,
    input: ({ text, memo, history, draft, ctx }) => ({ testId: ctx.testId, message: text, memo, history, test: testForDawn(draft), view: ctx.view }),
  },

  usable: (parts) => parts.filter((p) => p.tool === 'questions'),

  // Each part's estimate (and Best's review), with its own output budget.
  estimate(parts, draft, ctx, best) {
    let about = 0
    let most = 0
    const priced = parts.map((part) => {
      const e = estimateChange(ctx.billing, part, EDIT_TIER, draft, best)
      about += e.about
      most += e.most
      return { ...part, maxOut: e.maxOut }
    })
    return { about, most, parts: priced }
  },

  planParts: (plan, draft) => [
    {
      tool: 'questions',
      instruction: buildInstruction(plan, draft.questions.length > 0, AI_FEATURES[EDIT].maxChars.edit),
      targets: [],
      label: 'Writing the questions and answers',
    },
  ],

  // Only the target questions go in; only the changes come back.
  async runPart(part, work, run, ctx) {
    const data = await run(EDIT, EDIT_TIER, {
      testId: ctx.testId,
      instruction: part.instruction,
      targets: part.targets ?? [],
      test: testForDawn(work),
      ...(part.maxOut ? { maxOut: part.maxOut } : {}),
    })
    if (!data) return null
    const ops = await tryOps(ctx.runCode, data.result.ops, work.questions)
    const r = applyTestOps(work, { ...data.result, ops })
    return { ...r, lines: changes(work, r.draft).lines }
  },

  // Best: a second pass sees the result and may only fix what's there.
  review: (part, before, after, ctx) => ({
    feature: EDIT,
    tier: EDIT_TIER,
    input: {
      testId: ctx.testId,
      instruction: reviewInstruction(part.instruction),
      targets: [...new Set([...touchedIds(before, after), ...(part.targets ?? [])])],
      test: testForDawn(after),
      maxOut: REVIEW_BUDGET,
    },
    // A fix to a code part isn't tried here, so applyTestOps leaves it out
    // and says why: the code passed its checks already.
    apply: (d, result) => {
      const fixes = fixesOnly(result)
      const why = 'Dawn’s second look wanted to change a code question’s checks; ask for that on its own'
      return applyTestOps(d, { ...fixes, ops: fixes.ops.map((o) => (o.code === undefined ? o : { ...o, code: null, codeWhy: why })) })
    },
  }),

  contentKey,
  hints: dawnHints,
}
