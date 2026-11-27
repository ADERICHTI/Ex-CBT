import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore'
import DawnPanel from '@dawn/DawnPanel.jsx'
import { db } from '../../lib/firebase.js'
import { useAuth } from '../auth/useAuth.js'
import { formatCredits, typicalCharge } from '../credits/pricing.js'
import { useWallet } from '../credits/walletContext.js'
import { useTestEditor } from '../test/testContext.js'
import { changes } from './applyEdit.js'
import { AI_FEATURES, holdRange } from './catalog.js'
import { dawnGreeting } from './dawn.js'
import {
  BIG_CHARGE,
  REVIEW_BUDGET,
  buildInstruction,
  contentKey,
  estimateChange,
  fixesOnly,
  forSaving,
  historyFor,
  reopened,
  reviewInstruction,
  scaledMinutes,
  testForDawn,
  touchedIds,
} from './dawnChat.js'
import { useDawn } from './dawnContext.js'
import { dawnHints } from './dawnHints.js'
import DawnOrb from './DawnOrb.jsx'
import { applyTestOps } from './testOps.js'
import { useAiRun } from './useAiRun.js'
import './ai.css'

const CHAT = 'hypercbt-chat'
// Dawn's test edits: only the changes come back (owner, 2026-11-27).
const EDIT = 'edit-test-ops'
// Flash-Lite, as PeraForm's edits (checked by peraform/tests/eval).
const EDIT_TIER = AI_FEATURES[EDIT].defaultTier

let counter = 0
const newId = () => `${Date.now().toString(36)}-${(counter++).toString(36)}`

// Dawn the copilot, in HyperCBT's test editor (owner, 2026-11-26). The
// shared panel (quality-tools/shared/dawn) draws it; this is HyperCBT's
// harness, on par with PeraForm's (2026-11-27): one saved conversation per
// test and person with Dawn's rolling memo, hypercbt-chat replies (a tiny
// charge each) that name the questions a change touches, and Build / Do it,
// which send only those questions and get back only the changes, landing
// as ONE undo step. Dawn asks first when a change costs 1 credit or more,
// reports only what really changed, and (Best) double-checks each change.
export default function DawnCopilot() {
  const { open, setOpen } = useDawn()
  const { test, draft, edit, undo, flush } = useTestEditor()
  const { user } = useAuth()
  const { spendable, billing, loaded } = useWallet()
  const { pathname } = useLocation()
  const ai = useAiRun()

  const [messages, setMessages] = useState([])
  const [dismissed, setDismissed] = useState([])
  const [memo, setMemo] = useState('')
  const [quality, setQuality] = useState('standard')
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
        setMemo(typeof data?.memo === 'string' ? data.memo : '')
        setQuality(data?.quality === 'best' ? 'best' : 'standard')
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
      setDoc(doc(db, chatPath), {
        messages: forSaving(messages),
        dismissed: dismissed.slice(-100),
        memo: memo.slice(0, 600),
        quality,
        updatedAt: serverTimestamp(),
      }).catch(() => {})
    }, 600)
    return () => clearTimeout(t)
  }, [messages, dismissed, memo, quality, ready, chatPath])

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
  const best = quality === 'best'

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
    const data = await ai.run(CHAT, 'quick', { testId: test.id, message: text, memo, history, test: dawnTest, view }, { needed: range.min, spendable })
    setThinking(false)
    setBusy(null)
    if (!data) return
    ai.finish()
    const r = data.result
    if (r.memo) setMemo(r.memo)
    add({ role: 'dawn', text: r.reply, questions: r.questions, plan: r.plan, action: r.action, suggestions: r.suggestions, cost: data.charged })
  }

  // One change: only the target questions go in, only the changes come
  // back, applied in code; with Best, a second pass checks the result.
  // Lands as ONE undo step. → { done, lines, couldnt, charged }
  async function change(part, id, label) {
    setSteps([
      { label, lit: false },
      ...(best ? [{ label: 'Double-checking the change', lit: false }] : []),
      { label: 'Checking what changed', lit: false },
    ])
    const light = (l) => setSteps((s) => s?.map((step) => (step.label === l ? { ...step, lit: true } : step)))
    const data = await ai.run(
      EDIT,
      EDIT_TIER,
      { testId: test.id, instruction: part.instruction, targets: part.targets ?? [], test: testForDawn(draft), ...(part.maxOut ? { maxOut: part.maxOut } : {}) },
      { spendable },
    )
    if (!data) {
      setSteps(null)
      return null
    }
    let charged = data.charged
    let r = applyTestOps(draft, data.result)
    light(label)
    const lines = []
    if (best && r.applied) {
      const check = await ai.run(
        EDIT,
        EDIT_TIER,
        {
          testId: test.id,
          instruction: reviewInstruction(part.instruction),
          targets: [...new Set([...touchedIds(draft, r.draft), ...(part.targets ?? [])])],
          test: testForDawn(r.draft),
          maxOut: REVIEW_BUDGET,
        },
        { spendable },
      )
      if (check) {
        charged += check.charged
        const fixed = applyTestOps(r.draft, fixesOnly(check.result))
        lines.push(fixed.applied ? `Double-checked it and fixed ${fixed.applied} ${fixed.applied === 1 ? 'thing' : 'things'}.` : 'Double-checked it: all good.')
        r = { ...fixed, skipped: [...r.skipped, ...fixed.skipped] }
      }
      light('Double-checking the change')
    }
    const next = r.draft
    const what = changes(draft, next).lines
    const done = contentKey(next) !== contentKey(draft)
    if (done) {
      pendingRef.current = id
      edit((d) => ({ ...d, displayName: next.displayName, minutes: next.minutes, questions: next.questions }))
    }
    setSteps((s) => s?.map((step) => ({ ...step, lit: true })))
    await new Promise((res) => setTimeout(res, 350))
    ai.finish()
    setSteps(null)
    return { done, lines: [...what, ...lines], couldnt: [...new Set(r.skipped.map((x) => x.why))], charged }
  }

  // Dawn's report: only what really changed, read from the test itself.
  function report(id, out, next, from, already = 0) {
    const why = out.couldnt.length ? ` ${out.couldnt.slice(0, 3).map((w) => w[0].toUpperCase() + w.slice(1)).join('. ')}.` : ''
    const text = out.done
      ? out.couldnt.length
        ? `I did part of it. Some changes didn’t fit:${why} Undo puts it all back.`
        : 'Done. Check it over; Undo puts it all back.'
      : `I couldn’t make that change, so nothing in your test changed.${why || ' What came back didn’t change anything.'} Try asking another way, or tell me more.`
    add({
      id,
      role: 'dawn',
      kind: 'report',
      text,
      lines: out.done ? out.lines : [],
      undoable: out.done,
      suggestions: out.done ? next : undefined,
      cost: out.charged + already,
      costNote: out.done ? 'for the change' : 'for trying',
      from, // the plan or change it carried out
    })
  }

  // Ready to change the test: not open, and the latest typing saved.
  async function canChange() {
    if (locked) {
      ai.setError('The test is open, so its questions are locked. Close it first (the Published menu), then try again.')
      return false
    }
    if (!(await flush())) {
      ai.setError('Your latest changes haven’t saved yet. Check your connection, then press it again.')
      return false
    }
    return true
  }

  // Owner, 2026-11-27: 1 credit or more is a big charge, so Dawn asks
  // first, with its estimate and ceiling; below that it just goes ahead.
  async function confirmOrRun(part, from, next, label) {
    const { about, most, maxOut } = estimateChange(billing, part, EDIT_TIER, draft, best)
    const priced = { ...part, maxOut }
    if (about >= BIG_CHARGE) {
      add({
        role: 'dawn',
        text: `This one is bigger: about ${formatCredits(about)} credits, and never more than ${formatCredits(most)} (you have ${formatCredits(spendable)}). Go ahead?`,
        action: { label: `Go ahead · ≈${formatCredits(about)} credits`, instruction: 'confirm' },
        confirm: { part: priced, from, next: next ?? null, label },
      })
      return
    }
    await runConfirmed(priced, from, next, label)
  }

  async function runConfirmed(part, from, next, label) {
    const id = newId()
    const out = await change(part, id, label)
    if (!out) return
    if (out.done) patch(from, { built: true, actionDone: true })
    report(id, out, next ?? undefined, from)
  }

  async function build(m) {
    setBusy({ id: m.id, kind: 'build' })
    if (await canChange()) {
      const instruction = buildInstruction(m.plan, draft.questions.length > 0, AI_FEATURES[EDIT].maxChars.edit)
      await confirmOrRun({ instruction, targets: [] }, m.id, m.plan.next ?? ['Review the answers', 'Add explanations'], 'Writing the questions and answers')
    }
    setBusy(null)
  }

  async function doIt(m) {
    setBusy({ id: m.id, kind: 'do' })
    if (await canChange()) {
      // "Go ahead" on a big change Dawn asked about: run what it priced.
      if (m.confirm) {
        patch(m.id, { actionDone: true })
        await runConfirmed(m.confirm.part, m.confirm.from, m.confirm.next, m.confirm.label)
      } else {
        await confirmOrRun({ instruction: m.action.instruction, targets: m.action.targets ?? [] }, m.id, undefined, m.action.label)
      }
    }
    setBusy(null)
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
  const chatTypical = typicalCharge(billing, billing.tiers.quick, AI_FEATURES[CHAT].typical.inputTokens, AI_FEATURES[CHAT].typical.outputTokens)
  const buildCost = (plan) =>
    estimateChange(billing, { instruction: buildInstruction(plan, draft.questions.length > 0, AI_FEATURES[EDIT].maxChars.edit), targets: [] }, EDIT_TIER, draft, best).about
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
      onUpdate={(id, upd) => {
        // A topic removed from a plan: its time limit shrinks to match.
        const m = messages.find((x) => x.id === id)
        patch(id, upd.plan && m?.plan ? { ...upd, plan: { ...upd.plan, minutes: scaledMinutes(m.plan, upd.plan) } } : upd)
      }}
      onCancel={ai.cancel}
      buildLabel={(m) => `Build this · ≈${formatCredits(buildCost(m.plan))} credits`}
      formatCost={formatCredits}
      quality={{
        value: quality,
        onChange: setQuality,
        options: [
          { id: 'standard', label: 'Standard', hint: 'Dawn makes each change once' },
          { id: 'best', label: 'Best', hint: 'Dawn double-checks each change with a second pass (about twice the cost)' },
        ],
      }}
      fine={`Each reply ≈${formatCredits(chatTypical)} credits${loaded ? ` · Balance ${formatCredits(spendable)}` : ''}`}
      placeholder={count ? 'Ask Dawn about your questions…' : 'Ask Dawn, or describe your test…'}
      maxChars={AI_FEATURES[CHAT].maxChars.chat}
      error={ai.error}
      onDismissError={() => ai.setError('')}
    />
  )
}
