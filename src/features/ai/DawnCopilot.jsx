import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore'
import DawnPanel from '@dawn/DawnPanel.jsx'
import { db } from '../../lib/firebase.js'
import { useAuth } from '../auth/useAuth.js'
import { formatCredits, typicalCharge } from '../credits/pricing.js'
import { useWallet } from '../credits/walletContext.js'
import { useTestEditor } from '../test/testContext.js'
import { changes, toDraft } from './applyEdit.js'
import { AI_FEATURES, holdRange } from './catalog.js'
import { dawnGreeting } from './dawn.js'
import { buildInstruction, contentKey, forSaving, historyFor, reopened, scaledMinutes, testForDawn } from './dawnChat.js'
import { useDawn } from './dawnContext.js'
import { dawnHints } from './dawnHints.js'
import DawnOrb from './DawnOrb.jsx'
import { useAiRun } from './useAiRun.js'
import './ai.css'

const CHAT = 'hypercbt-chat'
const EDIT = 'edit-test'
// Building charges as Edit with Dawn did: edit-test's usual quality.
const BUILD_TIER = AI_FEATURES[EDIT].defaultTier

let counter = 0
const newId = () => `${Date.now().toString(36)}-${(counter++).toString(36)}`

// Dawn the copilot, in HyperCBT's test editor (owner, 2026-11-26). The
// shared panel (quality-tools/shared/dawn) draws it; this is HyperCBT's
// harness: one saved conversation per test and person, hypercbt-chat
// replies (a tiny charge each), and Build / Do it, which run edit-test and
// land as ONE undo step. Nothing in the test changes before those presses.
export default function DawnCopilot() {
  const { open, setOpen } = useDawn()
  const { test, draft, edit, undo, flush } = useTestEditor()
  const { user } = useAuth()
  const { spendable, billing, loaded } = useWallet()
  const { pathname } = useLocation()
  const ai = useAiRun()

  const [messages, setMessages] = useState([])
  const [dismissed, setDismissed] = useState([])
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(null) // { id, kind }
  const [thinking, setThinking] = useState(false)
  const [steps, setSteps] = useState(null)
  const chatPath = `tests/${test.id}/dawnChats/${user.uid}`

  // The saved conversation (only this person: tests/{id}/dawnChats/{uid}).
  useEffect(() => {
    let live = true
    getDoc(doc(db, chatPath))
      .then((snap) => {
        if (!live) return
        const data = snap.data()
        setMessages(reopened(data?.messages))
        setDismissed(Array.isArray(data?.dismissed) ? data.dismissed : [])
      })
      .catch(() => {})
      .finally(() => live && setReady(true))
    return () => {
      live = false
    }
  }, [chatPath])

  // Saved a moment after each change.
  useEffect(() => {
    if (!ready) return
    const t = setTimeout(() => {
      setDoc(doc(db, chatPath), { messages: forSaving(messages), dismissed: dismissed.slice(-100), updatedAt: serverTimestamp() }).catch(() => {})
    }, 600)
    return () => clearTimeout(t)
  }, [messages, dismissed, ready, chatPath])

  // The test as each Dawn change left it, for that change's Undo.
  const afterRef = useRef({})
  const pendingRef = useRef(null)
  useEffect(() => {
    if (pendingRef.current && draft) {
      afterRef.current[pendingRef.current] = contentKey(draft)
      pendingRef.current = null
    }
  }, [draft])

  const view = pathname.split('/').pop()
  const locked = (test.status ?? 'draft') === 'open'

  const add = (m) => setMessages((all) => [...all, { id: newId(), ...m }])
  const patch = (id, change) => setMessages((all) => all.map((m) => (m.id === id ? { ...m, ...change } : m)))

  async function send(text, extra = {}, kind = 'send', busyId = null) {
    const history = historyFor(messages)
    setMessages((all) => [
      ...(extra.answered ? all.map((m) => (m.id === extra.answered ? { ...m, answered: true, answers: extra.answers ?? {} } : m)) : all),
      { id: newId(), role: 'owner', text },
    ])
    setBusy({ id: busyId, kind })
    setThinking(true)
    const dawnTest = testForDawn(draft)
    const range = holdRange(billing, CHAT, 'quick', 'chat', Math.min(12000, JSON.stringify(dawnTest).length) + 3000 + text.length)
    const data = await ai.run(CHAT, 'quick', { testId: test.id, message: text, history, test: dawnTest, view }, { needed: range.min, spendable })
    setThinking(false)
    setBusy(null)
    if (!data) return
    ai.finish()
    const r = data.result
    add({ role: 'dawn', text: r.reply, questions: r.questions, plan: r.plan, action: r.action, suggestions: r.suggestions, cost: data.charged })
  }

  // edit-test reads the saved test: save the latest typing first. Then one
  // run, applied as ONE undo step.
  async function change(instruction, id, label) {
    if (locked) {
      ai.setError('The test is open, so its questions are locked. Close it first (the Published menu), then try again.')
      return null
    }
    if (!(await flush())) {
      ai.setError('Your latest changes haven’t saved yet. Check your connection, then press it again.')
      return null
    }
    setSteps([
      { label, lit: false },
      { label: 'Checking options and right answers', lit: false },
    ])
    const data = await ai.run(EDIT, BUILD_TIER, { testId: test.id, instruction }, { spendable })
    if (!data) {
      setSteps(null)
      return null
    }
    const result = data.result?.test
    let out = { charged: data.charged, summary: data.result?.summary, lines: [] }
    if (result?.questions?.length) {
      const next = toDraft(draft, result)
      const { lines } = changes(draft, next)
      if (lines.length) {
        pendingRef.current = id
        edit((d) => ({ ...d, displayName: next.displayName, minutes: next.minutes, questions: next.questions }))
        out = { ...out, lines, done: true }
      }
    }
    setSteps((s) => s?.map((step) => ({ ...step, lit: true })))
    await new Promise((r) => setTimeout(r, 350))
    ai.finish()
    setSteps(null)
    return out
  }

  function report(id, out, next, from) {
    add({
      id,
      role: 'dawn',
      kind: 'report',
      text: out.done ? 'Done. Check it over, and Undo puts it all back.' : 'Nothing was changed. Try wording it another way.',
      lines: out.done ? [out.summary, ...out.lines].filter(Boolean) : [],
      undoable: Boolean(out.done),
      suggestions: out.done ? next : undefined,
      cost: out.charged,
      costNote: out.done ? 'for the change' : undefined,
      from, // the plan or change it carried out
    })
  }

  async function build(m) {
    setBusy({ id: m.id, kind: 'build' })
    const id = newId()
    const instruction = buildInstruction(m.plan, draft.questions.length > 0, AI_FEATURES[EDIT].maxChars.edit)
    const out = await change(instruction, id, 'Writing the questions and answers')
    setBusy(null)
    if (!out) return
    if (out.done) patch(m.id, { built: true })
    report(id, out, m.plan.next ?? ['Review the answers', 'Add explanations'], m.id)
  }

  async function doIt(m) {
    setBusy({ id: m.id, kind: 'do' })
    const id = newId()
    const out = await change(m.action.instruction, id, m.action.label)
    setBusy(null)
    if (!out) return
    if (out.done) patch(m.id, { actionDone: true })
    report(id, out, undefined, m.id)
  }

  function undoChange(m) {
    if (afterRef.current[m.id] !== contentKey(draft)) {
      add({ role: 'dawn', text: 'You’ve changed the test since, so I can’t take back just my part. Use Undo in the top bar to step back.' })
      return
    }
    undo()
    patch(m.id, { undone: true, undoable: true })
    // The plan or change can be carried out again.
    if (m.from) patch(m.from, { built: false, actionDone: false })
  }

  const hints = locked ? [] : dawnHints(draft).filter((h) => !dismissed.includes(h.id))
  const name = (user?.displayName || '').trim().split(/\s+/)[0]
  const typical = (f, tier) => typicalCharge(billing, billing.tiers[tier], AI_FEATURES[f].typical.inputTokens, AI_FEATURES[f].typical.outputTokens)
  const count = draft.questions.length

  return (
    <DawnPanel
      open={open}
      onClose={() => setOpen(false)}
      thing="test"
      context={`Working on: ${draft.displayName || 'Untitled test'} · ${count} question${count === 1 ? '' : 's'}`}
      greeting={dawnGreeting(name)}
      intro={
        <>
          Tell me what your test needs, or let’s plan it together. Nothing changes until you say <b>Build</b>.
        </>
      }
      orb={<DawnOrb size={30} />}
      messages={messages}
      thinking={thinking}
      busy={busy}
      steps={steps}
      hints={hints}
      onHint={(h) => {
        // Asked about: it leaves the top, and Dawn answers in the thread.
        setDismissed((d) => [...d, h.id])
        send(h.ask, {}, 'hint', h.id)
      }}
      onDismissHint={(id) => setDismissed((d) => [...d, id])}
      onSend={(text, extra) => send(text, extra)}
      onBuild={build}
      onDo={doIt}
      onUndo={undoChange}
      onUpdate={(id, change) => {
        // A topic removed from a plan: its time limit shrinks to match.
        const m = messages.find((x) => x.id === id)
        patch(id, change.plan && m?.plan ? { ...change, plan: { ...change.plan, minutes: scaledMinutes(m.plan, change.plan) } } : change)
      }}
      onCancel={ai.cancel}
      buildLabel={() => `Build this · ≈${formatCredits(typical(EDIT, BUILD_TIER))} credits`}
      formatCost={formatCredits}
      fine={`Each reply ≈${formatCredits(typical(CHAT, 'quick'))} credits${loaded ? ` · Balance ${formatCredits(spendable)}` : ''}`}
      placeholder={count ? 'Ask Dawn about your questions…' : 'Ask Dawn, or describe your test…'}
      maxChars={AI_FEATURES[CHAT].maxChars.chat}
      error={ai.error}
      onDismissError={() => ai.setError('')}
    />
  )
}
