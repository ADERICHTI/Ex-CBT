import { useState } from 'react'
import { AlertTriangle, ArrowDown, ArrowUp, CircleSlash, Info, ThumbsUp } from 'lucide-react'
import { formatCredits } from '../credits/pricing.js'
import { useWallet } from '../credits/walletContext.js'
import { BASE } from '../../lib/site.js'
import { CREDITS_URL } from '../credits/BalanceChip.jsx'
import { AI_FEATURES, holdRange } from './catalog.js'
import DawnTask from './DawnTask.jsx'
import { useAiRun } from './useAiRun.js'

const FEATURE = 'analyse-test-results'
const spec = AI_FEATURES[FEATURE]

const KINDS = {
  'too-easy': { label: 'Too easy', icon: ArrowDown },
  'too-hard': { label: 'Too hard', icon: ArrowUp },
  'unused-option': { label: 'Unused option', icon: CircleSlash },
  'possible-problem': { label: 'Check this question', icon: AlertTriangle },
  'strong-result': { label: 'Went well', icon: ThumbsUp },
  other: { label: 'Worth a look', icon: Info },
}

const ANALYSE_IDEAS = [
  {
    key: 'reteach',
    title: 'What should I reteach?',
    prompt: 'What should I reteach next week, and to whom?',
  },
  {
    key: 'fix',
    title: 'Which questions need fixing?',
    prompt: 'Which questions may be faulty or need rewording before I use this test again?',
  },
  {
    key: 'overall',
    title: 'How did the class do?',
    prompt: 'Give me a short overview of how the class did overall.',
  },
]

// "Analyse with Dawn", in the side panel: the server sums up the results (totals
// only: no names, no one's own answers) and Dawn writes a plain-language
// report. Read-only: it changes nothing.
//   questions: the test's questions (to name them "Question 3")
export default function AnalyseResultsDialog({ open, onClose, testId, title, questions, count }) {
  const { spendable, billing, loaded } = useWallet()
  const [tier, setTier] = useState(spec.defaultTier)
  const [report, setReport] = useState(null)
  const ai = useAiRun()

  // The statistics are sized roughly on the questions and their options.
  const chars = JSON.stringify(questions).length + 300
  const range = holdRange(billing, FEATURE, tier, 'analyse', chars)
  const short = loaded && spendable < range.min
  const numberOf = new Map(questions.map((q, i) => [q.id, i + 1]))

  async function run(focus) {
    setReport(null)
    const data = await ai.run(FEATURE, tier, { testId, focus }, { needed: range.min, spendable })
    if (!data) return
    ai.finish()
    setReport({ ...data.result, charged: data.charged })
  }

  const view = report && (
    <div className="review-report">
      <p className="review-summary">{report.summary}</p>
      {report.findings.length > 0 && (
        <ul className="review-list">
          {report.findings.map((f, i) => {
            const kind = KINDS[f.kind] ?? KINDS.other
            const Icon = kind.icon
            const n = numberOf.get(f.questionId)
            return (
              <li key={i} className="review-item">
                <p className="review-kind">
                  <Icon size={14} aria-hidden="true" /> <strong>{n ? `Question ${n}` : 'The whole test'}</strong> ·{' '}
                  {kind.label}
                </p>
                <p>{f.detail}</p>
              </li>
            )
          })}
        </ul>
      )}
      {report.nextSteps.length > 0 && (
        <>
          <h3 className="report-steps-title">Next steps</h3>
          <ul className="report-steps">
            {report.nextSteps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ul>
        </>
      )}
      <p className="ai-create-note">
        Used {formatCredits(report.charged)} credits. Dawn can make mistakes - check against the numbers in the
        Summary.
      </p>
    </div>
  )

  return (
    <DawnTask
      open={open}
      onClose={onClose}
      ai={ai}
      unit="finding"
      context={`Results of: ${title || 'Untitled test'} · ${count} result${count === 1 ? '' : 's'}`}
      greeting={ai.running ? 'Reading the results…' : report ? 'Here’s what I found' : 'What would you like to know?'}
      tiers={spec.tiers}
      tier={tier}
      onTier={setTier}
      fine={`Up to ${formatCredits(range.max)} credits${loaded ? ` · Balance ${formatCredits(spendable)}` : ''}`}
      action={report ? 'Analyse again' : 'Give me a full report'}
      ideas={ANALYSE_IDEAS}
      onRun={run}
      topUp={
        short ? (
          <a href={BASE + CREDITS_URL} target="_blank" rel="noopener" className="dawn-btn is-sun">
            Top up to analyse
          </a>
        ) : null
      }
      placeholder="Or ask about these results…"
      maxChars={spec.maxChars.analyse}
      note="Only totals go to Dawn, never names, emails or anyone’s own answers. Nothing in your test changes."
    >
      {ai.running ? null : view}
    </DawnTask>
  )
}
