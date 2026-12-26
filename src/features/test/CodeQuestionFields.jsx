import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import ConfirmModal from '../../lib/ConfirmModal.jsx'
import Select from '../../lib/Select.jsx'
import SourceEditor from '../../lib/SourceEditor.jsx'
import { LANGUAGES, MAX_CHECKS, WEB_CHECKS, blankCheck, changeLanguage, checkProblem, isWeb, languageLosesWork } from '../../lib/code.js'

const EXPECTED = { style: 'Value, e.g. red', count: 'How many, e.g. 3', text: 'Text to find', attr: 'Value (blank = any)' }

// A code question in the editor: its language, starter code and checks.
// change(fn, key?) edits this question (key merges typing into one undo).
export default function CodeQuestionFields({ q, n, change, disabled }) {
  const [asking, setAsking] = useState(null) // { language } | { check: index }
  const web = isWeb(q)
  const setCheck = (i, fields, part) =>
    change((x) => ({ ...x, checks: x.checks.map((c, j) => (j === i ? { ...c, ...fields } : c)) }), part && `q:${q.id}:c${i}:${part}`)
  const removeCheck = (i) => change((x) => ({ ...x, checks: x.checks.filter((_, j) => j !== i) }))
  const pickLanguage = (language) => (languageLosesWork(q, language) ? setAsking({ language }) : change((x) => changeLanguage(x, language)))

  return (
    <div className="code-fields">
      <div>
        <span className="code-label">Language</span>
        <Select value={q.language} onChange={(e) => pickLanguage(e.target.value)} disabled={disabled} aria-label={`Question ${n} language`}>
          {Object.entries(LANGUAGES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </div>

      <div>
        <span className="code-label">Starter code (optional: what candidates begin with)</span>
        <SourceEditor
          language={q.language}
          value={q.starter}
          onChange={(starter) => change((x) => ({ ...x, starter }), `q:${q.id}:starter`)}
          readOnly={disabled}
          label={`Question ${n} starter code`}
        />
      </div>

      <div>
        <span className="code-label">Checks</span>
        <p className="code-hint">
          {web
            ? 'Each check is a rule the page must follow. Use a CSS selector for the element, such as h1, .card or ul li.'
            : 'The program is run once per check. It gets the input, and must print the expected output.'}{' '}
          Marks are shared equally between checks. Candidates only see the ones shown as examples.
        </p>
      </div>

      {q.checks.map((c, i) => {
        const field = (name, placeholder, label) => (
          <input
            type="text"
            value={c[name]}
            onChange={(e) => setCheck(i, { [name]: e.target.value }, name)}
            placeholder={placeholder}
            aria-label={`Question ${n}, check ${i + 1}: ${label}`}
            autoCapitalize="none"
            spellCheck={false}
          />
        )
        const box = (name, label, placeholder) => (
          <div>
            <span className="code-label">{label}</span>
            <textarea
              className="code-input"
              value={c[name]}
              rows={2}
              maxLength={4000}
              onChange={(e) => setCheck(i, { [name]: e.target.value }, name)}
              placeholder={placeholder}
              aria-label={`Question ${n}, check ${i + 1}: ${label}`}
              autoCapitalize="none"
              spellCheck={false}
            />
          </div>
        )
        const problem = checkProblem(q.language, c)
        return (
          <div key={i} className="code-check">
            <div className="code-check-head">
              <span>Check {i + 1}</span>
              <label>
                <input type="checkbox" checked={c.shown} onChange={(e) => setCheck(i, { shown: e.target.checked })} /> Show as example
              </label>
              <button
                type="button"
                className="icon-btn"
                onClick={() => (JSON.stringify({ ...c, shown: false }) === JSON.stringify(blankCheck(q.language)) ? removeCheck(i) : setAsking({ check: i }))}
                aria-label={`Remove check ${i + 1}`}
                title="Remove check"
              >
                <Trash2 size={16} />
              </button>
            </div>
            {web ? (
              <div className="code-io">
                <Select value={c.kind} onChange={(e) => setCheck(i, { kind: e.target.value })} disabled={disabled} aria-label={`Question ${n}, check ${i + 1}: what to check`}>
                  {Object.entries(WEB_CHECKS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
                {field('selector', 'Element, e.g. h1', 'element')}
                {c.kind === 'style' && field('name', 'Property, e.g. color', 'property')}
                {c.kind === 'attr' && field('name', 'Attribute, e.g. alt', 'attribute')}
                {EXPECTED[c.kind] && field('expected', EXPECTED[c.kind], 'expected')}
              </div>
            ) : (
              <div className="code-io">
                {box('input', 'Input', 'What the program reads, e.g. 2 3')}
                {box('output', 'Expected output', 'What it must print, e.g. 5')}
              </div>
            )}
            {problem && <span className="q-hint">This check {problem}</span>}
          </div>
        )
      })}
      {q.checks.length < MAX_CHECKS && (
        <button type="button" className="link-btn q-add-option" onClick={() => change((x) => ({ ...x, checks: [...x.checks, blankCheck(x.language)] }))}>
          <Plus size={14} /> Add check
        </button>
      )}

      <ConfirmModal
        open={Boolean(asking)}
        label={asking?.language ? 'Change language' : 'Remove check'}
        title={asking?.language ? `Change to ${LANGUAGES[asking.language]}?` : `Remove check ${(asking?.check ?? 0) + 1}?`}
        message={
          asking?.language
            ? 'HTML & CSS is checked in a different way, so this question’s starter code and checks are cleared.'
            : 'The check is removed from the question, and marks are shared between the ones left.'
        }
        confirmLabel={asking?.language ? 'Change' : 'Remove'}
        onConfirm={() => {
          if (asking.language) change((x) => changeLanguage(x, asking.language))
          else removeCheck(asking.check)
          setAsking(null)
        }}
        onCancel={() => setAsking(null)}
      />
    </div>
  )
}
