import { useMemo, useState } from 'react'
import { Check, CircleCheck } from 'lucide-react'
import { formatCredits } from '../credits/pricing.js'
import { useWallet } from '../credits/walletContext.js'
import { useTestEditor } from '../test/testContext.js'
import { callRunCode } from '../../services/firestore.js'
import { BASE } from '../../lib/site.js'
import { isCode } from '../../lib/code.js'
import { CREDITS_URL } from '../credits/BalanceChip.jsx'
import { AI_FEATURES, holdRange } from './catalog.js'
import DawnTask from './DawnTask.jsx'
import { applied, hasFix } from './reviewFix.js'
import { trySolutions } from './tryCode.js'
import { useAiRun } from './useAiRun.js'

const FEATURE = 'review-test'
const spec = AI_FEATURES[FEATURE]

const KIND_LABELS = {
  'unclear-wording': 'Unclear wording',
  'doubtful-answer': 'Check the answer',
  'two-correct': 'More than one right answer',
  'weak-options': 'Weak wrong options',
  spelling: 'Spelling and grammar',
  giveaway: 'Gives the answer away',
  'doubtful-check': 'Check the expected output',
  'weak-checks': 'Checks that miss something',
  'check-result': 'Dawn’s answer didn’t pass',
  other: 'Worth a look',
}

// Starting points for what to focus on (Dawn's chips).
const REVIEW_IDEAS = [
  {
    key: 'young',
    title: 'Simple English for young pupils',
    prompt: 'It’s for Primary 4 - flag anything worded too hard for them.',
  },
  {
    key: 'exam',
    title: 'Exam standard: be strict',
    prompt: 'This is a final exam - be strict about doubtful answers and options that could both be right.',
  },
  {
    key: 'answers',
    title: 'Just check the answers',
    prompt: 'Only check that each marked answer is right; skip wording and spelling.',
  },
]

// "Review with Dawn", in the side panel: Dawn reads the saved test (its
// questions, options and marked answers) and suggests fixes. Nothing
// changes until the teacher presses Apply on a suggestion.
export default function ReviewDialog({ open, onClose }) {
  const { test, draft, edit, flush } = useTestEditor()
  const { spendable, billing, loaded } = useWallet()
  const [tier, setTier] = useState(spec.defaultTier)
  const [report, setReport] = useState(null) // { summary, suggestions, charged }
  const [done, setDone] = useState({}) // index → 'applied' | 'dismissed'
  const ai = useAiRun()

  // The test goes in as JSON; size the estimate on it.
  const chars = useMemo(() => JSON.stringify(draft.questions).length, [draft.questions])
  const range = holdRange(billing, FEATURE, tier, 'review', chars)
  const short = loaded && spendable < range.min
  const byId = useMemo(() => new Map(draft.questions.map((q, i) => [q.id, { q, n: i + 1 }])), [draft.questions])

  async function run(focus) {
    setReport(null)
    setDone({})
    // The server reads the saved test, so save any typing first.
    if (!(await flush())) {
      ai.setError('Your latest changes couldn’t be saved, so the review would miss them. Try again in a moment.')
      return
    }
    const data = await ai.run(FEATURE, tier, { testId: test.id, focus }, { needed: range.min, spendable })
    if (!data) return
    // Dawn's own answers to the code questions, run against their checks.
    const ran = await trySolutions(callRunCode, data.result.solutions, draft.questions)
    ai.finish()
    // Ideas for options don't fit code questions.
    const fits = (s) => !isCode(byId.get(s.questionId)?.q) || (s.options == null && s.answerIndex == null)
    setReport({ ...data.result, suggestions: [...ran, ...(data.result.suggestions ?? []).filter(fits)], charged: data.charged })
  }

  function apply(index, s) {
    const target = byId.get(s.questionId)
    const next = applied(target?.q, s)
    if (!next) return
    edit((d) => ({ ...d, questions: d.questions.map((q) => (q.id === s.questionId ? { ...q, ...next } : q)) }))
    setDone((prev) => ({ ...prev, [index]: 'applied' }))
  }

  const suggestions = report?.suggestions ?? []
  const open_ = suggestions.filter((_, i) => !done[i]).length

  const report_ = report && (
    <div className="review-report">
      {report.summary && <p className="review-summary">{report.summary}</p>}
      {suggestions.length === 0 ? (
        <p className="form-success">No problems found. The questions look sound.</p>
      ) : (
        <ul className="review-list">
          {suggestions.map((s, i) => {
            const target = byId.get(s.questionId)
            const next = applied(target?.q, s)
            const state = done[i]
            return (
              <li key={i} className={`review-item${state ? ` is-${state}` : ''}`}>
                <p className="review-kind">
                  <strong>{target ? `Question ${target.n}` : 'A removed question'}</strong> ·{' '}
                  {KIND_LABELS[s.kind] ?? KIND_LABELS.other}
                </p>
                <p>{s.detail}</p>
                {hasFix(s) && next && (
                  <div className="review-fix">
                    {s.question && <p className="review-fix-q">{s.question}</p>}
                    {(s.options || s.answerIndex != null) && (
                      <ol className="review-fix-options">
                        {next.options.map((o, j) => (
                          <li key={j} className={next.correct === j ? 'is-correct' : ''}>
                            {next.correct === j && <CircleCheck size={14} aria-label="Correct answer" />}
                            {o}
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                )}
                {state ? (
                  <p className="review-state">
                    {state === 'applied' ? (
                      <>
                        <Check size={14} /> Applied
                      </>
                    ) : (
                      'Dismissed'
                    )}
                  </p>
                ) : (
                  <div className="review-actions">
                    {hasFix(s) && next && test.status !== 'open' && (
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => apply(i, s)}>
                        Apply
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setDone((prev) => ({ ...prev, [i]: 'dismissed' }))}
                    >
                      {hasFix(s) ? 'Dismiss' : 'OK'}
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <p className="ai-create-note">
        Used {formatCredits(report.charged)} credits.{' '}
        {suggestions.length > 0 && (open_ > 0 ? `${open_} suggestion${open_ === 1 ? '' : 's'} left.` : 'All done.')}
      </p>
    </div>
  )

  const count = draft.questions.length
  return (
    <DawnTask
      open={open}
      onClose={onClose}
      ai={ai}
      unit="suggestion"
      context={`Reviewing: ${draft.displayName || 'Untitled test'} · ${count} question${count === 1 ? '' : 's'}`}
      greeting={ai.running ? 'Checking your test…' : report ? 'Here’s what I found' : 'What should I check?'}
      tiers={spec.tiers}
      tier={tier}
      onTier={setTier}
      fine={`Up to ${formatCredits(range.max)} credits${loaded ? ` · Balance ${formatCredits(spendable)}` : ''}`}
      action={report ? 'Review again' : 'Check everything'}
      ideas={REVIEW_IDEAS}
      onRun={run}
      topUp={
        short ? (
          <a href={BASE + CREDITS_URL} target="_blank" rel="noopener" className="dawn-btn is-sun">
            Top up to review
          </a>
        ) : null
      }
      placeholder="Or tell Dawn what to look for…"
      maxChars={spec.maxChars.review}
      note="Nothing changes until you press Apply. Dawn can make mistakes, so check each suggestion."
    >
      {ai.running ? null : report_}
    </DawnTask>
  )
}
