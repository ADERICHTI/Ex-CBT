import { Code } from 'lucide-react'
import QtWindow from '../../lib/QtWindow.jsx'
import SourceEditor from '../../lib/SourceEditor.jsx'
import WebPreview from '../../lib/WebPreview.jsx'
import { LANGUAGES, MARK_WORDS, isCode, isWeb } from '../../lib/code.js'

// Results → Individual: one candidate's code, with the marks it got.
export default function CodeAnswersDialog({ submission, questions, onClose }) {
  return (
    <QtWindow
      open={Boolean(submission)}
      onClose={onClose}
      icon={Code}
      label="Code answers"
      context={submission?.name}
      title={`${submission?.name ?? ''}’s code`}
      hint="What they submitted for each code question, and how it did against your checks."
      size="wide"
    >
      <div className="code-answers">
        {submission &&
          questions.map((q, i) => {
            if (!isCode(q)) return null
            const mark = submission.codeResults?.[i]
            const answer = submission.answers?.[i]
            return (
              <section key={q.id ?? i} className="code-area" aria-label={`Question ${i + 1}`}>
                <strong>
                  {i + 1}. {q.question}
                </strong>
                <p className={`code-verdict ${mark?.status === 'passed' ? 'is-pass' : mark ? 'is-fail' : ''}`}>
                  {mark ? `${mark.points} / 1 · ${mark.passed} of ${mark.total} checks passed · ${MARK_WORDS[mark.status] ?? MARK_WORDS.wrong}` : 'Being marked'}
                </p>
                {answer != null && (
                  <>
                    <span className="code-label">{LANGUAGES[q.language]}</span>
                    <SourceEditor language={q.language} value={answer} readOnly label={`Answer to question ${i + 1}`} />
                    {isWeb(q) && <WebPreview source={answer} />}
                  </>
                )}
              </section>
            )
          })}
      </div>
    </QtWindow>
  )
}
