import { isCode } from './code.js'
import { MIN_FOR_FLAGS, testStats } from './resultStats.js'

// testStats, with code questions counted by their marks. resultStats.js is
// a copy of Dawn's file and knows multiple choice only, so they're added
// here: "right" is the average mark, as code earns part marks.
// Attempts still being marked are left out until their score is final.
export function statsWithCode(questions, answers, submissions) {
  const subs = submissions.filter((s) => Array.isArray(s.answers) && !s.marking)
  const stats = testStats(questions, answers, subs)
  return {
    ...stats,
    questions: stats.questions.map((s, i) => {
      if (!isCode(questions[i])) return s
      const marks = subs.map((x) => x.codeResults?.[i]).filter(Boolean)
      const tried = marks.filter((m) => m.status !== 'blank')
      const rate = marks.length ? Math.round((marks.reduce((sum, m) => sum + m.points, 0) / marks.length) * 100) / 100 : null
      const flags = []
      if (marks.length >= MIN_FOR_FLAGS) {
        if (rate >= 0.9) flags.push('too-easy')
        if (rate <= 0.3) flags.push('too-hard')
      }
      return {
        ...s,
        code: { full: marks.filter((m) => m.status === 'passed').length, part: marks.filter((m) => m.points > 0 && m.status !== 'passed').length, none: tried.filter((m) => !m.points).length },
        answered: tried.length,
        noAnswer: marks.length - tried.length,
        correctRate: rate,
        strongRate: null,
        weakRate: null,
        discrimination: null,
        options: [],
        flags,
      }
    }),
  }
}
