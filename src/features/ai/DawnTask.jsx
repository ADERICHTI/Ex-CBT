import { useContext, useEffect, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import DawnPanel from '@dawn/DawnPanel.jsx'
import { AsideContext } from '../../lib/asideSlot.js'
import { useDawn } from './dawnContext.js'
import './ai.css'

const TIERS = {
  quick: ['Quick', 'Fast and very cheap'],
  standard: ['Standard', 'Right for most'],
  best: ['Best', 'The most careful, and costs more'],
}
const UNITS = {
  suggestion: ['Reading your test…', 'Checking question'],
  finding: ['Reading the results…', 'Writing finding'],
}

// One job for Dawn inside a project (review, analyse), in the same side panel
// as the chat: Dawn's big window is for the home page only (owner,
// 2026-12-26). It takes the chat's place while open; opening the chat closes
// it. The same file in PeraForm and HyperCBT.
//   context, greeting, placeholder, maxChars   the panel's own words
//   ai                 useAiRun(): a run goes on if the panel is closed, and is
//                      cancelled (free) if the page is left
//   unit               what's being written: 'suggestion' | 'finding'
//   tiers, tier, onTier; fine                   quality, and the credits line
//   action             the main button; ideas [{ key, title, prompt }]
//   onRun(focus)       start, with what was typed or the idea's prompt
//   topUp              shown instead of the button when credits are short
//   note               the small print; children: the finished report
export default function DawnTask({ open, onClose, ai, unit, tiers, tier, onTier, action, ideas, onRun, topUp, note, children, ...panel }) {
  const { host, claim } = useContext(AsideContext)
  const { open: chatOpen, setOpen: setChatOpen } = useDawn()
  const chatWasOpen = useRef(chatOpen)
  const body = useRef(null)
  const latest = useRef(ai)
  const done = Boolean(children)

  useEffect(() => {
    latest.current = ai
  })
  useEffect(() => () => void (latest.current.running && latest.current.cancel()), [])

  useEffect(() => {
    if (!open) return
    setChatOpen(false)
    return claim()
  }, [open, claim, setChatOpen])
  useEffect(() => {
    if (open && chatOpen && !chatWasOpen.current) onClose()
    chatWasOpen.current = chatOpen
  }, [open, chatOpen, onClose])

  // The panel keeps its newest line in view; a report is read from the top.
  useLayoutEffect(() => {
    if (!ai.running) body.current?.closest('.dawn-thread')?.scrollTo(0, 0)
  }, [open, host, done, ai.running])

  if (!open || !host) return null
  const [reading, writing] = UNITS[unit]
  const written = ai.progress?.questions ?? 0

  return createPortal(
    <DawnPanel
      open
      onClose={onClose}
      steps={ai.running ? [{ label: reading, lit: true }, ...(written ? [{ label: `${writing} ${written}…`, lit: true }] : [])] : null}
      onCancel={ai.cancel}
      error={ai.error}
      onDismissError={() => ai.setError('')}
      onSend={onRun}
      quality={{
        value: tier,
        onChange: onTier,
        options: tiers.map((id) => ({ id, label: TIERS[id][0], hint: TIERS[id][1] })),
      }}
      {...panel}
      intro={
        <div ref={body} className="dawn-task">
          {children}
          {!ai.running && (
            <>
              {topUp ?? (
                <button type="button" className="dawn-btn is-sun" onClick={() => onRun('')}>
                  {action}
                </button>
              )}
              {!topUp && !done && (
                <div className="dawn-chips">
                  {ideas.map((idea) => (
                    <button key={idea.key} type="button" className="dawn-chip" onClick={() => onRun(idea.prompt)}>
                      {idea.title}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
          <p className="dawn-task-note">{note}</p>
        </div>
      }
    />,
    host,
  )
}
