// HyperCBT's side of Dawn the copilot: pure helpers for DawnCopilot.jsx
// (the same shape as PeraForm's peraform/src/features/ai/dawnChat.js).

// The most messages kept in a saved conversation (and sent as history).
export const KEEP_MESSAGES = 80
const HISTORY_MESSAGES = 20

// What Dawn reads of the conversation before the new message.
export function historyFor(messages) {
  return messages.slice(-HISTORY_MESSAGES).map((m) => {
    let text = m.text ?? ''
    if (m.lines?.length) text += `\n${m.lines.join('\n')}`
    if (m.built) text += '\n(The teacher built this plan.)'
    if (m.actionDone) text += '\n(The teacher pressed Do it: done.)'
    if (m.undone) text += '\n(The teacher pressed Undo: the change was taken back.)'
    return m.plan ? { role: m.role, text, plan: m.plan } : { role: m.role, text }
  })
}

// The editor's draft as Dawn reads it (the server's hypercbt-chat input).
export function testForDawn(draft) {
  return {
    title: draft.displayName ?? '',
    minutes: Number(draft.minutes) || 15,
    questions: (draft.questions ?? []).map((q) => ({
      id: q.id,
      question: q.question ?? '',
      options: q.options ?? [],
      answerIndex: q.correct ?? -1,
      ...(q.explanation ? { explanation: q.explanation } : {}),
      ...(q.difficulty ? { difficulty: q.difficulty } : {}),
    })),
  }
}

// A plan as text. COPY of testPlanText in peraform/functions/ai/hypercbt.js
// (Dawn reads plans that way): keep the two in step.
export function planText(plan) {
  return [
    `Title: ${plan.title}`,
    `Time limit: ${plan.minutes} minutes`,
    ...plan.sections.flatMap((s) => [`Topic: ${s.name}`, ...s.questions.map((q) => `- ${q}`)]),
  ].join('\n')
}

// A plan's time limit after topics are removed in the panel: the same
// minutes a question as before.
export function scaledMinutes(before, after) {
  const count = (plan) => plan.sections.reduce((n, sec) => n + sec.questions.length, 0)
  const was = count(before)
  if (!was || !before.minutes) return after.minutes
  return Math.max(1, Math.round((before.minutes * count(after)) / was))
}

// The instruction that builds an agreed plan with edit-test.
export function buildInstruction(plan, hasQuestions, max = 3000) {
  const add = plan.mode === 'add' && hasQuestions
  const how = add
    ? 'Keep every question the test has now, unchanged, and add these questions after them.'
    : 'Replace the test’s questions with these, and set the title and time limit.'
  const text = `Build this plan, agreed with the teacher. ${how} Write one multiple-choice question for each line, about what the line says, at the difficulty in brackets, with its right answer marked and a one-sentence explanation.\nmode: ${add ? 'add' : 'new'}\n${planText(plan)}`
  return text.slice(0, max)
}

// Firestore takes no undefined values: drop them before saving.
export function forSaving(messages) {
  return JSON.parse(JSON.stringify(messages.slice(-KEEP_MESSAGES)))
}

// A saved conversation, reopened: the editor's undo history is gone, so
// earlier changes can't be undone from the panel any more.
export function reopened(messages) {
  return (Array.isArray(messages) ? messages : []).map((m) => (m.undoable && !m.undone ? { ...m, undoable: false } : m))
}

// The test's content, to tell whether anything changed since Dawn's edit.
export function contentKey(draft) {
  return JSON.stringify([draft?.displayName, draft?.minutes, draft?.questions])
}
