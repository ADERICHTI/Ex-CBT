// Dawn's quiet hints in HyperCBT (owner, 2026-11-26; as in PeraForm):
// cheap checks in code, no AI. Each shows as a dismissible chip at the top
// of Dawn's panel, never a pop-up. Its button asks Dawn, who proposes a
// change to "Do it".
//   → [{ id, text, actionLabel, ask }]; id is stable, so a dismissed hint
//     stays dismissed while the problem is the same.

import { LANGUAGES, codeProblems } from '../../lib/code.js'

const norm = (s) => (typeof s === 'string' ? s.trim().toLowerCase().replace(/\s+/g, ' ') : '')
const filled = (q) => (q.options ?? []).filter((o) => norm(o))
const named = (q) => `“${q.question.trim()}”`

// Code questions have checks instead of options.
const choice = ({ q }) => q.type !== 'code'

export function dawnHints(draft) {
  if (!draft) return []
  const hints = []
  // A question still being written (no text yet) is left alone.
  const numbered = (draft.questions ?? []).map((q, i) => ({ q, n: i + 1 })).filter(({ q }) => q.question?.trim())

  // Fewer than two answer options.
  for (const { q, n } of numbered.filter(choice)) {
    if (filled(q).length >= 2) continue
    hints.push({
      id: `no-options:${q.id}`,
      text: `Question ${n} needs answer options.`,
      actionLabel: 'Suggest some',
      ask: `Question ${n} ${named(q)} has ${filled(q).length ? 'only one option' : 'no options'} yet. Suggest some options for it, with the right one.`,
    })
  }

  // A code question whose checks aren't finished.
  for (const { q, n } of numbered) {
    if (choice({ q }) || !codeProblems(q, n).length) continue
    hints.push({
      id: `no-checks:${q.id}`,
      text: `Question ${n}’s checks aren’t finished.`,
      actionLabel: 'Write them',
      ask: `Question ${n} ${named(q)} is a ${LANGUAGES[q.language]} code question and its checks aren’t finished. Write its checks.`,
    })
  }

  // Options there, but no right answer marked.
  for (const { q, n } of numbered) {
    if (filled(q).length < 2 || q.correct != null) continue
    hints.push({
      id: `no-answer:${q.id}`,
      text: `Question ${n} has no right answer marked.`,
      actionLabel: 'Suggest one',
      ask: `Question ${n} ${named(q)} has no right answer marked. Its options are: ${filled(q).join(', ')}. Which is the right answer?`,
    })
  }

  // The right answer is an empty option (its text was deleted).
  for (const { q, n } of numbered) {
    if (q.correct == null || norm(q.options?.[q.correct])) continue
    hints.push({
      id: `blank-answer:${q.id}:${q.correct}`,
      text: `Question ${n}’s right answer is an empty option.`,
      actionLabel: 'Fix it',
      ask: `In question ${n} ${named(q)}, the option marked right is empty. Its other options are: ${filled(q).join(', ') || 'none'}. How should I fix it?`,
    })
  }

  // The same option twice in one question.
  for (const { q, n } of numbered) {
    const options = filled(q).map(norm)
    const twice = options.find((o, i) => options.indexOf(o) !== i)
    if (!twice) continue
    hints.push({
      id: `same-option:${q.id}:${twice}`,
      text: `Question ${n} has the same option twice.`,
      actionLabel: 'Fix it',
      ask: `Question ${n} ${named(q)} has the option “${twice}” twice. Suggest a different option to replace one of them.`,
    })
  }

  // The same question twice.
  const seen = new Map()
  for (const { q, n } of numbered) {
    const key = norm(q.question)
    if (seen.has(key)) {
      hints.push({
        id: `duplicate:${q.id}`,
        text: `Questions ${seen.get(key)} and ${n} ask the same thing.`,
        actionLabel: 'Sort it out',
        ask: `Questions ${seen.get(key)} and ${n} are both ${named(q)}. Should one go, or be reworded?`,
      })
    } else seen.set(key, n)
  }

  return hints
}
