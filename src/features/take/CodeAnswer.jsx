import { useState } from 'react'
import { CircleCheck, CircleX, Play, RotateCcw } from 'lucide-react'
import ConfirmModal from '../../lib/ConfirmModal.jsx'
import SourceEditor from '../../lib/SourceEditor.jsx'
import WebPreview from '../../lib/WebPreview.jsx'
import { LANGUAGES, MARK_WORDS, describeCheck, isAnswered, isBlank, isWeb } from '../../lib/code.js'
import { callRunCode } from '../../services/firestore.js'

const Io = ({ label, children }) => (
  <div>
    <span className="code-label">{label}</span>
    <pre>{children || '(nothing)'}</pre>
  </div>
)

// Answering a code question: write, run against the examples (or your own
// input), read what happened. Marking uses hidden checks too, on submit.
export default function CodeAnswer({ testId, attemptId, index, question, value, onChange }) {
  const web = isWeb(question)
  const samples = question.samples ?? []
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const [own, setOwn] = useState(false)
  const [input, setInput] = useState('')
  const [resetting, setResetting] = useState(false)
  const source = value ?? question.starter

  async function run() {
    setRunning(true)
    setError('')
    setResult(null)
    try {
      const { data } = await callRunCode({ testId, attemptId, index, source, ...(own ? { input } : {}) })
      setResult({ ...data, own })
    } catch (err) {
      setError(err?.code === 'functions/internal' ? 'That didn’t run. Check your connection and try again.' : err.message)
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="code-area">
      <p className="code-hint">
        Write this in <strong>{LANGUAGES[question.language]}</strong>.{' '}
        {!web && 'Your program reads its input and prints the answer. Print only the answer, with no extra words. '}
        Your marks also depend on checks you can’t see here.
      </p>

      {samples.length > 0 && !result && (
        <ul className="code-examples" aria-label="Examples">
          {samples.map((s, i) => (
            <li key={i}>
              {web ? (
                describeCheck(s)
              ) : (
                <div className="code-io">
                  <Io label="Input">{s.input}</Io>
                  <Io label="Should print">{s.output}</Io>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <SourceEditor language={question.language} value={source} onChange={onChange} label="Your code" />

      {web && (
        <div>
          <span className="code-label">Your page</span>
          <WebPreview source={source} />
        </div>
      )}

      {own && (
        <textarea
          className="code-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Type the input your program should read"
          aria-label="Your own input"
          autoCapitalize="none"
          spellCheck={false}
        />
      )}

      <div className="code-run">
        {(!web || samples.length > 0) && (
          <button type="button" className="btn btn-outline btn-sm" onClick={run} disabled={running || isBlank(source)}>
            <Play size={15} /> {running ? 'Running…' : web ? 'Check my page' : 'Run code'}
          </button>
        )}
        {!web && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOwn((x) => !x)} aria-pressed={own}>
            {own ? 'Use the examples' : 'Use my own input'}
          </button>
        )}
        {isAnswered(question, source) && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setResetting(true)}>
            <RotateCcw size={15} /> Start over
          </button>
        )}
      </div>

      <div aria-live="polite">
        {error && <p className="form-error">{error}</p>}
        {result?.compile && (
          <>
            <p className="code-verdict is-fail">
              <CircleX size={16} /> {result.compile.status === 'timeout' ? 'Compiling took too long' : MARK_WORDS.compile}
            </p>
            <pre className="code-error">{result.compile.stderr}</pre>
          </>
        )}
        {result && !result.compile && (
          <ul className="code-examples" aria-label="Run results">
            {result.runs.map((r, i) => {
              const Icon = r.pass ? CircleCheck : CircleX
              const sample = samples[i]
              return (
                <li key={i}>
                  {(r.pass !== null || r.status !== 'ok') && (
                    <p className={`code-verdict ${r.pass ? 'is-pass' : 'is-fail'}`}>
                      <Icon size={16} />
                      {web ? describeCheck(sample) : r.status !== 'ok' ? MARK_WORDS[r.status] : r.pass ? 'Correct' : 'Not the right output'}
                    </p>
                  )}
                  {web ? (
                    !r.pass && <span>Found: {r.actual || 'nothing'}</span>
                  ) : (
                    <div className="code-io">
                      {r.pass !== null && <Io label="Input">{sample?.input}</Io>}
                      {r.pass !== null && <Io label="Should print">{sample?.output}</Io>}
                      <Io label="Your program printed">{r.actual}</Io>
                    </div>
                  )}
                  {r.stderr && <pre className="code-error">{r.stderr}</pre>}
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <ConfirmModal
        open={resetting}
        label="Start over"
        icon={RotateCcw}
        title="Start this question over?"
        message="Your code for this question is removed and the starting code comes back."
        confirmLabel="Start over"
        onConfirm={() => {
          onChange(question.starter)
          setResult(null)
          setResetting(false)
        }}
        onCancel={() => setResetting(false)}
      />
    </div>
  )
}
