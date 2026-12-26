import { useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Bookmark, ChevronDown, CircleCheck, Code, CopyPlus, FileInput, Lock, MessageSquareText, Plus, Trash2, X } from 'lucide-react'
import ConfirmModal from '../../lib/ConfirmModal.jsx'
import MenuButton from '../../lib/MenuButton.jsx'
import { blankCode, isCode } from '../../lib/code.js'
import { useToast } from '../../lib/useToast.jsx'
import { parseQuestionsFile } from '../../services/csv.js'
import { DIFFICULTIES, newQuestionId } from '../../services/firestore.js'
import ReviewDialog from '../ai/ReviewDialog.jsx'
import DawnOrb from '../ai/DawnOrb.jsx'
import { keepQuestion, textAsQuestion } from '../../lib/keep.js'
import { useKeep, useKeepTargets } from '../keep/keepContext.js'
import CodeQuestionFields from './CodeQuestionFields.jsx'
import { useTestEditor } from './testContext.js'

const blankQuestion = () => ({
  id: newQuestionId(),
  question: '',
  options: ['', '', '', ''],
  correct: null,
  explanation: '',
  difficulty: '',
})

const DIFFICULTY_LABELS = { '': 'No difficulty', easy: 'Easy', medium: 'Medium', hard: 'Hard' }

// Questions tab: one card per question - its text, the answer options, and
// which option is correct (the radio). Saved automatically.
export default function QuestionsTab() {
  const { test, draft, edit, readOnly } = useTestEditor()
  const [toast, showToast] = useToast()
  const [pending, setPending] = useState(null) // { kind: 'question' | 'option', index, option? }
  const [reviewing, setReviewing] = useState(false)
  // Questions whose explanation box was opened (ones with text always show it).
  const [explaining, setExplaining] = useState(() => new Set())
  const fileRef = useRef(null)
  // Answers are matched to questions by position, so changing questions
  // while candidates are sitting the test would mark them wrongly.
  const locked = readOnly || test.status === 'open'
  const questions = draft.questions
  const keep = useKeep()

  // Keep → Paste: kept questions (and text or links, as a question's
  // wording) go at the end, as one undo step. Not while the test is open.
  const pasteQuestion = (q) => edit((d) => ({ ...d, questions: [...d.questions, { ...blankQuestion(), ...q, id: newQuestionId() }] }))
  useKeepTargets(
    locked
      ? null
      : {
          question: (data) => pasteQuestion(data),
          text: (data) => pasteQuestion(textAsQuestion(data)),
        },
  )

  // key: typing in one field merges into one undo step (editorHistory.js).
  const setQuestion = (index, fn, key) =>
    edit((d) => ({ ...d, questions: d.questions.map((q, i) => (i === index ? fn(q) : q)) }), key)

  function addQuestion(code = false) {
    // A new code question starts in the language last used in this test.
    const language = questions.findLast(isCode)?.language
    edit((d) => ({ ...d, questions: [...d.questions, { ...blankQuestion(), ...(code ? blankCode(language) : {}) }] }))
    // Focus the new question once it's drawn.
    requestAnimationFrame(() => {
      const all = document.querySelectorAll('.q-text')
      all[all.length - 1]?.focus()
    })
  }

  function move(index, by) {
    edit((d) => {
      const next = [...d.questions]
      const [q] = next.splice(index, 1)
      next.splice(index + by, 0, q)
      return { ...d, questions: next }
    })
  }

  function duplicate(index) {
    edit((d) => {
      const next = [...d.questions]
      next.splice(index + 1, 0, { ...d.questions[index], id: newQuestionId(), options: [...d.questions[index].options] })
      return { ...d, questions: next }
    })
  }

  function removeOption(qIndex, oIndex) {
    setQuestion(qIndex, (q) => {
      const options = q.options.filter((_, i) => i !== oIndex)
      let correct = q.correct
      if (correct === oIndex) correct = null
      else if (correct != null && correct > oIndex) correct -= 1
      return { ...q, options, correct }
    })
  }

  function confirmRemove() {
    if (pending.kind === 'question') {
      edit((d) => ({ ...d, questions: d.questions.filter((_, i) => i !== pending.index) }))
      showToast('Question deleted')
    } else {
      removeOption(pending.index, pending.option)
    }
    setPending(null)
  }

  async function importMore(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const rows = await parseQuestionsFile(file)
      const good = rows.filter((r) => r.valid)
      const skipped = rows.length - good.length
      if (!good.length) {
        showToast('No usable questions in that file')
        return
      }
      edit((d) => ({
        ...d,
        questions: [
          ...d.questions,
          ...good.map((r) => ({
            id: newQuestionId(),
            question: r.question,
            options: r.options,
            correct: r.options.findIndex((o) => o.toLowerCase() === r.answer.toLowerCase()),
          })),
        ],
      }))
      showToast(
        `Added ${good.length} question${good.length === 1 ? '' : 's'}` +
          (skipped ? ` - ${skipped} row${skipped === 1 ? '' : 's'} had problems and were left out` : ''),
      )
    } catch (err) {
      showToast(err.message || 'Couldn’t read that file')
    }
  }

  const unmarked = questions.filter((q) => !isCode(q) && q.correct == null).length
  const chooseFile = () => fileRef.current?.click()

  return (
    <div className="q-builder">
      <div className="questions">
        {locked && (
          <p className="form-notice questions-locked" role="status">
            <Lock size={15} />
            <span>
              {readOnly
                ? 'You can view this test but not change it. Ask its owner if you need to edit.'
                : 'This test is open, so its questions can’t change while candidates are taking it. Close the test (top right) to edit them.'}
            </span>
          </p>
        )}
        {!locked && (test.submissionCount ?? 0) > 0 && (
          <p className="form-notice" role="status">
            Results already in keep the scores they got. Changes apply to anyone who takes the test from now on.
          </p>
        )}

        <div className="questions-head">
          <p className="questions-count">
            {questions.length} question{questions.length === 1 ? '' : 's'}
            {unmarked > 0 && questions.length > 0 && (
              <span className="questions-warn"> · {unmarked} without a correct answer</span>
            )}
          </p>
          {!locked && questions.length > 0 && (
            <span className="questions-ai">
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setReviewing(true)}>
                <DawnOrb size={18} /> Review with Dawn
              </button>
            </span>
          )}
        </div>


        <fieldset className="questions-list" disabled={locked}>
          {questions.map((q, index) => (
            <section key={q.id} className="q-card" aria-label={`Question ${index + 1}`}>
              <div className="q-head">
                <span className="q-num">{index + 1}</span>
                <textarea
                  className="q-text"
                  value={q.question}
                  rows={Math.min(6, Math.max(1, Math.ceil(q.question.length / 70)))}
                  onChange={(e) => {
                    const question = e.target.value
                    setQuestion(index, (x) => ({ ...x, question }), `q:${q.id}:text`)
                  }}
                  placeholder="Type the question"
                  aria-label={`Question ${index + 1}`}
                />
              </div>

              {isCode(q) ? (
                <CodeQuestionFields q={q} n={index + 1} change={(fn, key) => setQuestion(index, fn, key)} disabled={locked} />
              ) : (
              <div className="q-options" role="radiogroup" aria-label={`Correct answer for question ${index + 1}`}>
                {q.options.map((option, oIndex) => {
                  const correct = q.correct === oIndex
                  return (
                    <div key={oIndex} className={`q-option${correct ? ' correct' : ''}`}>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={correct}
                        className="q-mark"
                        onClick={() => setQuestion(index, (x) => ({ ...x, correct: oIndex }))}
                        title={correct ? 'Correct answer' : 'Mark as the correct answer'}
                        aria-label={`Mark option ${String.fromCharCode(65 + oIndex)} as correct`}
                      >
                        {correct ? <CircleCheck size={18} /> : String.fromCharCode(65 + oIndex)}
                      </button>
                      <input
                        value={option}
                        onChange={(e) => {
                          const text = e.target.value
                          setQuestion(
                            index,
                            (x) => ({ ...x, options: x.options.map((o, i) => (i === oIndex ? text : o)) }),
                            `q:${q.id}:o${oIndex}`,
                          )
                        }}
                        placeholder={`Option ${String.fromCharCode(65 + oIndex)}`}
                        aria-label={`Question ${index + 1}, option ${String.fromCharCode(65 + oIndex)}`}
                      />
                      {q.options.length > 2 && (
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() =>
                            option.trim()
                              ? setPending({ kind: 'option', index, option: oIndex })
                              : removeOption(index, oIndex)
                          }
                          aria-label={`Remove option ${String.fromCharCode(65 + oIndex)}`}
                          title="Remove option"
                        >
                          <X size={16} />
                        </button>
                      )}
                    </div>
                  )
                })}
                {q.options.length < 8 && (
                  <button
                    type="button"
                    className="link-btn q-add-option"
                    onClick={() => setQuestion(index, (x) => ({ ...x, options: [...x.options, ''] }))}
                  >
                    <Plus size={14} /> Add option
                  </button>
                )}
              </div>
              )}

              {(q.explanation || explaining.has(q.id)) && (
                <label className="q-explain">
                  <span>Explanation (only you see this)</span>
                  <textarea
                    value={q.explanation ?? ''}
                    rows={2}
                    onChange={(e) => {
                      const explanation = e.target.value
                      setQuestion(index, (x) => ({ ...x, explanation }), `q:${q.id}:why`)
                    }}
                    placeholder="Why the answer is right - handy when you go over the test with candidates"
                  />
                </label>
              )}

              <div className="q-foot">
                <MenuButton
                  className={`q-difficulty q-difficulty-${q.difficulty || 'none'}`}
                  align="left"
                  icon={
                    <>
                      {DIFFICULTY_LABELS[q.difficulty ?? '']} <ChevronDown size={13} />
                    </>
                  }
                  label={`Difficulty: ${DIFFICULTY_LABELS[q.difficulty ?? '']}`}
                  items={['', ...DIFFICULTIES].map((d) => ({
                    label: DIFFICULTY_LABELS[d],
                    checked: (q.difficulty ?? '') === d,
                    onSelect: () => setQuestion(index, (x) => ({ ...x, difficulty: d })),
                  }))}
                />
                {!isCode(q) && q.correct == null && <span className="q-hint">Click a letter to mark the correct answer</span>}
                <span className="q-tools">
                  {!q.explanation && !explaining.has(q.id) && (
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => setExplaining((prev) => new Set(prev).add(q.id))}
                      aria-label="Add an explanation"
                      title="Add an explanation"
                    >
                      <MessageSquareText size={16} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => move(index, -1)}
                    disabled={index === 0}
                    aria-label="Move up"
                    title="Move up"
                  >
                    <ArrowUp size={16} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => move(index, 1)}
                    disabled={index === questions.length - 1}
                    aria-label="Move down"
                    title="Move down"
                  >
                    <ArrowDown size={16} />
                  </button>
                  <button
                  type="button"
                  className="icon-btn"
                  onClick={() => keep?.keep(keepQuestion(q))}
                  aria-label="Keep"
                  title="Keep (paste it into any test)"
                >
                  <Bookmark size={16} />
                </button>
                <button type="button" className="icon-btn" onClick={() => duplicate(index)} aria-label="Duplicate" title="Duplicate">
                    <CopyPlus size={16} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn q-delete"
                    onClick={() => setPending({ kind: 'question', index })}
                    aria-label="Delete question"
                    title="Delete question"
                  >
                    <Trash2 size={16} />
                  </button>
                </span>
              </div>
            </section>
          ))}
        </fieldset>

        {!locked && questions.length === 0 && (
          <>
            <button type="button" className="questions-first" onClick={() => addQuestion()}>
              <Plus size={18} /> Add your first question
            </button>
            <button type="button" className="questions-first" onClick={() => addQuestion(true)}>
              <Code size={18} /> Add a code question
            </button>
          </>
        )}
        <input ref={fileRef} type="file" accept=".csv,.json,text/csv,application/json" hidden onChange={importMore} />

        <ReviewDialog open={reviewing} onClose={() => setReviewing(false)} />

        <ConfirmModal
          open={Boolean(pending)}
          label={pending?.kind === 'question' ? 'Delete question' : 'Remove option'}
          title={pending?.kind === 'question' ? `Delete question ${pending.index + 1}?` : 'Remove this option?'}
          message={
            pending?.kind === 'question'
              ? 'The question and its answers are removed from the test.'
              : 'The option and its text are removed from the question.'
          }
          confirmLabel={pending?.kind === 'question' ? 'Delete' : 'Remove'}
          onConfirm={confirmRemove}
          onCancel={() => setPending(null)}
        />
        {toast}
      </div>

      {/* Like PeraForm's: beside the questions, a bar along the bottom on phones. */}
      {!locked && (
        <aside className="questions-toolbar" aria-label="Add to test">
          <button type="button" className="icon-btn" onClick={() => addQuestion()} aria-label="Add question" title="Add question">
            <Plus size={20} />
          </button>
          <button type="button" className="icon-btn" onClick={() => addQuestion(true)} aria-label="Add code question" title="Add code question">
            <Code size={20} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={chooseFile}
            aria-label="Import questions from a file"
            title="Import questions from a file"
          >
            <FileInput size={20} />
          </button>
        </aside>
      )}
    </div>
  )
}
