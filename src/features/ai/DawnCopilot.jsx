import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore'
import DawnPanel from '@dawn/DawnPanel.jsx'
import { useDawnEngine } from '../../../../quality-tools/dawn/core/react.js'
import { db } from '../../lib/firebase.js'
import { useAuth } from '../auth/useAuth.js'
import { formatCredits, typicalCharge } from '../credits/pricing.js'
import { useWallet } from '../credits/walletContext.js'
import { useTestEditor } from '../test/testContext.js'
import { AI_FEATURES, holdRange } from './catalog.js'
import { dawnGreeting } from './dawn.js'
import { hypercbtAdapter } from './dawnAdapter.js'
import { scaledMinutes } from './dawnChat.js'
import { useDawn } from './dawnContext.js'
import DawnOrb from './DawnOrb.jsx'
import { useAiRun } from './useAiRun.js'
import './ai.css'

const PRICING = { AI_FEATURES, holdRange, typicalCharge, formatCredits }
let counter = 0
const newId = () => `${Date.now().toString(36)}-${(counter++).toString(36)}`

// Dawn the copilot, in HyperCBT's test editor. The flow is Dawn's shared
// engine (quality-tools/dawn/core); HyperCBT supplies its adapter
// (dawnAdapter.js) and the live state: the test, the wallet and the AI.
// The shared panel (quality-tools/shared/dawn) draws it.
export default function DawnCopilot() {
  const { open, setOpen } = useDawn()
  const { test, draft, edit, undo, flush } = useTestEditor()
  const { user } = useAuth()
  const { spendable, billing, loaded } = useWallet()
  const { pathname } = useLocation()
  const ai = useAiRun()
  const chatPath = `tests/${test.id}/dawnChats/${user.uid}`
  const locked = (test.status ?? 'draft') === 'open'
  const ctx = { testId: test.id, view: pathname.split('/').pop(), billing }

  const { engine, state } = useDawnEngine(chatPath, {
    adapter: hypercbtAdapter,
    pricing: PRICING,
    newId,
    deps: () => ({ draft, ctx, ai, wallet: { spendable, billing } }),
    // The saved conversation (only this person: tests/{id}/dawnChats/{uid}).
    store: {
      load: async () => (await getDoc(doc(db, chatPath))).data(),
      save: (data) => setDoc(doc(db, chatPath), { ...data, updatedAt: serverTimestamp() }),
    },
    commit: (next) => edit((d) => ({ ...d, displayName: next.displayName, minutes: next.minutes, questions: next.questions })),
    undo,
    // A change needs the test closed and the latest typing saved.
    ready: async () => {
      if (locked) return 'The test is open, so its questions are locked. Close it first (the Published menu), then try again.'
      return (await flush()) || 'Your latest changes haven’t saved yet. Check your connection, then press it again.'
    },
  })

  // Each Dawn change remembers the test it left, for its Undo.
  useEffect(() => {
    engine?.noteDraft(draft)
  }, [engine, draft])

  if (!engine) return null
  const name = (user?.displayName || '').trim().split(/\s+/)[0]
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
      messages={state.messages}
      thinking={state.thinking}
      busy={state.busy}
      steps={state.steps}
      hints={locked ? [] : engine.hints()}
      onHint={engine.askHint}
      onDismissHint={engine.dismissHint}
      onSend={(text, extra) => engine.send(text, extra)}
      onBuild={engine.build}
      onDo={engine.doIt}
      onUndo={engine.undoChange}
      onUpdate={(id, upd) => {
        // A topic removed from a plan: its time limit shrinks to match.
        const m = state.messages.find((x) => x.id === id)
        engine.patch(id, upd.plan && m?.plan ? { ...upd, plan: { ...upd.plan, minutes: scaledMinutes(m.plan, upd.plan) } } : upd)
      }}
      onCancel={ai.cancel}
      buildLabel={(m) => `Build this · ≈${formatCredits(engine.buildCost(m.plan))} credits`}
      formatCost={formatCredits}
      quality={{
        value: state.quality,
        onChange: engine.setQuality,
        options: [
          { id: 'standard', label: 'Standard', hint: 'Dawn makes each change once' },
          { id: 'best', label: 'Best', hint: 'Dawn double-checks each change with a second pass (about twice the cost)' },
        ],
      }}
      fine={`Each reply ≈${formatCredits(engine.chatTypical())} credits${loaded ? ` · Balance ${formatCredits(spendable)}` : ''}`}
      placeholder={count ? 'Ask Dawn about your questions…' : 'Ask Dawn, or describe your test…'}
      maxChars={AI_FEATURES['hypercbt-chat'].maxChars.chat}
      error={ai.error}
      onDismissError={() => ai.setError('')}
    />
  )
}
