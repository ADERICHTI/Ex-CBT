// What Dawn's changes did, for its report (read from the test before and
// after, never from the AI's own summary). Edits are applied by testOps.js.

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
