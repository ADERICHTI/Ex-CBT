import { newQuestionId } from '../../services/firestore.js'

// edit-test's test → the editor's draft. Questions keep their ids ("new-…"
// ones get fresh ids); answerIndex -1 means no marked answer.
export function toDraft(draft, test) {
  const known = new Set(draft.questions.map((q) => q.id))
  const questions = test.questions.map((q) => ({
    id: known.has(q.id) ? q.id : newQuestionId(),
    question: q.question,
    options: q.options,
    correct: q.answerIndex >= 0 ? q.answerIndex : null,
    explanation: q.explanation ?? '',
    difficulty: q.difficulty ?? '',
  }))
  return {
    ...draft,
    displayName: test.title || draft.displayName,
    minutes: test.minutes ?? draft.minutes,
    questions,
  }
}

// What a change did, in counts, for Dawn's report.
export function changes(before, after) {
  const old = new Map(before.questions.map((q) => [q.id, JSON.stringify(q)]))
  const kept = new Set(after.questions.map((q) => q.id))
  const added = after.questions.filter((q) => !old.has(q.id)).length
  const changed = after.questions.filter((q) => old.has(q.id) && old.get(q.id) !== JSON.stringify(q)).length
  const removed = before.questions.filter((q) => !kept.has(q.id)).length
  const lines = []
  if (added) lines.push(`${added} question${added === 1 ? '' : 's'} added`)
  if (changed) lines.push(`${changed} changed`)
  if (removed) lines.push(`${removed} removed`)
  if (after.displayName !== before.displayName) lines.push('Title changed')
  if (after.minutes !== before.minutes) lines.push(`Time limit ${after.minutes} min`)
  return { lines, removed }
}
