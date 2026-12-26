import { useEffect, useRef } from 'react'
import { indentWithTab } from '@codemirror/commands'
import { cpp } from '@codemirror/lang-cpp'
import { css } from '@codemirror/lang-css'
import { html } from '@codemirror/lang-html'
import { java } from '@codemirror/lang-java'
import { javascript } from '@codemirror/lang-javascript'
import { python } from '@codemirror/lang-python'
import { HighlightStyle, indentUnit, syntaxHighlighting } from '@codemirror/language'
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { tags as t } from '@lezer/highlight'
import { basicSetup } from 'codemirror'
import { MAX_SOURCE } from './code.js'

// The code box (CodeMirror). Load it through LazyCodeEditor.jsx, so only
// tests with code questions download it.
const MODES = { python, java, c: cpp, cpp, javascript, html, css }

// Colours come from code.css, so they follow light and dark mode.
const colours = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.tagName, t.operatorKeyword], color: 'var(--code-keyword)' },
  { tag: [t.string, t.attributeValue, t.special(t.string)], color: 'var(--code-string)' },
  { tag: [t.number, t.bool, t.null, t.atom, t.unit, t.color], color: 'var(--code-number)' },
  { tag: [t.comment, t.meta], color: 'var(--text-muted)' },
  { tag: [t.function(t.variableName), t.className, t.typeName, t.propertyName, t.attributeName], color: 'var(--code-name)' },
])

export default function CodeEditor({ value, onChange, mode, readOnly = false, label }) {
  const host = useRef(null)
  const view = useRef(null)
  const locked = useRef(null)
  const latest = useRef(onChange)
  useEffect(() => {
    latest.current = onChange
  })

  useEffect(() => {
    locked.current = new Compartment()
    view.current = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup,
          keymap.of([indentWithTab]),
          indentUnit.of(mode === 'html' || mode === 'css' || mode === 'javascript' ? '  ' : '    '),
          MODES[mode](),
          syntaxHighlighting(colours),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ 'aria-label': label }),
          EditorState.changeFilter.of((tr) => tr.newDoc.length <= MAX_SOURCE),
          locked.current.of([]),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) latest.current?.(u.state.doc.toString())
          }),
        ],
      }),
    })
    return () => view.current.destroy()
    // One editor per box; `value` changes are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, label])

  useEffect(() => {
    view.current.dispatch({ effects: locked.current.reconfigure(readOnly ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : []) })
  }, [readOnly, mode, label])

  // Changed from outside (undo, a new language's starter).
  useEffect(() => {
    const now = view.current.state.doc.toString()
    if (value !== now) view.current.dispatch({ changes: { from: 0, to: now.length, insert: value } })
  }, [value, mode, label])

  return <div className="code-box" ref={host} />
}
