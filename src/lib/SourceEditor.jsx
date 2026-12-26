import { Suspense, lazy } from 'react'
import './code.css'

const CodeEditor = lazy(() => import('./CodeEditor.jsx'))

// An answer's code: one box, or HTML and CSS boxes for a web question.
export default function SourceEditor({ language, value, onChange, readOnly, label = 'Code' }) {
  const loading = <div className="code-box code-loading">Loading the code box…</div>
  if (language !== 'web') {
    return (
      <Suspense fallback={loading}>
        <CodeEditor key={language} mode={language} value={value ?? ''} onChange={onChange} readOnly={readOnly} label={label} />
      </Suspense>
    )
  }
  const source = { html: value?.html ?? '', css: value?.css ?? '' }
  return (
    <Suspense fallback={loading}>
      <div className="code-pair">
        {['html', 'css'].map((part) => (
          <div key={part}>
            <span className="code-label">{part.toUpperCase()}</span>
            <CodeEditor mode={part} value={source[part]} onChange={(v) => onChange?.({ ...source, [part]: v })} readOnly={readOnly} label={`${label}: ${part.toUpperCase()}`} />
          </div>
        ))}
      </div>
    </Suspense>
  )
}
