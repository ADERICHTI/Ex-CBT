import { useState } from 'react'
import {
  ArrowDown,
  ArrowDownLeft,
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  Blend,
  Bookmark,
  Check,
} from 'lucide-react'
import { ColourWheelButton } from '@shared/colour-wheel/ColourWheelButton.jsx'
import { useColourWheel } from '@shared/colour-wheel/useColourWheel.js'
import { useKeep } from '../features/keep/keepContext.js'
import { keepColour } from './keep.js'
import { contrast, normalizeHex } from './color.js'
import { gradient, isGradient, parseGradient } from './gradient.js'
import './ColorPicker.css'

// Preset swatches plus the palette button: Quality Tools' colour wheel, or a
// hex typed in. Used for form themes, and anywhere else a colour is chosen.
//   value    — a preset's value, or a '#rrggbb'
//   presets  — [{ value, label, swatch }] (swatch: the colour to show — a
//              hex, a CSS colour such as a theme variable, or 'transparent')
//   onChange — called with a preset value or a '#rrggbb'
//   gradients — optional [{ value, label }]: offers gradients too (value is
//              then a CSS linear-gradient, see lib/designStyles.js)
// A gradient's direction: eight arrows (CSS angles: 0 = towards the top).
const DIRECTIONS = [
  [90, ArrowRight, 'Left to right'],
  [135, ArrowDownRight, 'Top left to bottom right'],
  [180, ArrowDown, 'Top to bottom'],
  [225, ArrowDownLeft, 'Top right to bottom left'],
  [270, ArrowLeft, 'Right to left'],
  [315, ArrowUpLeft, 'Bottom right to top left'],
  [0, ArrowUp, 'Bottom to top'],
  [45, ArrowUpRight, 'Bottom left to top right'],
]

// The panels a picker sits in: the wheel opens next to them, not over them.
const BESIDE = 'aside, dialog, .dm-pill'

export default function ColorPicker({ value, presets, onChange, label = 'Colour', gradients }) {
  const custom = presets.some((p) => p.value === value) ? null : normalizeHex(value)
  const grad = gradients && isGradient(value) ? (parseGradient(value) ?? { from: '#667eea', to: '#764ba2', angle: 135 }) : null
  const isPresetGradient = Boolean(gradients?.some((g) => g.value === value))
  const [typed, setTyped] = useState(null) // hex text while it's being typed
  // Kept colours from every Quality Tools app (Quickdesign, MotionView…), and keeping this one.
  const keepApi = useKeep()
  const kept = (keepApi?.colours ?? []).filter((h) => !presets.some((p) => normalizeHex(p.swatch) === h)).slice(0, 12)
  const current = normalizeHex(value)
  const swatchHex = normalizeHex(presets.find((p) => p.value === value)?.swatch)
  const wheel = {
    beside: BESIDE,
    keep: keepApi && { colours: keepApi.colours, signedIn: keepApi.signedIn, save: (hex) => keepApi.keep(keepColour(hex)) },
  }
  const isKept = Boolean(current && keepApi?.colours?.includes(current))

  // Check mark that stays visible on light and dark colours alike.
  // (Non-hex swatches get a white tick with a shadow, see ColorPicker.css.)
  const tick = (hex) =>
    !normalizeHex(hex) ? '#ffffff' : contrast(hex, '#ffffff') >= 2.5 ? '#ffffff' : '#0e0f13'

  function commitTyped() {
    const hex = normalizeHex(typed ?? '')
    if (hex) onChange(hex)
    setTyped(null)
  }

  return (
    <div className="color-picker">
      <div className="color-swatches" role="radiogroup" aria-label={label}>
        {presets.map((p) => (
          <button
            key={p.value}
            type="button"
            role="radio"
            aria-checked={value === p.value}
            aria-label={p.label}
            title={p.label}
            className={`color-swatch${p.swatch === 'transparent' ? ' color-swatch-clear' : ''}${normalizeHex(p.swatch) ? '' : ' color-swatch-var'}`}
            style={{ background: p.swatch === 'transparent' ? undefined : p.swatch, color: tick(p.swatch) }}
            onClick={() => onChange(p.value)}
          >
            {value === p.value && <Check size={16} />}
          </button>
        ))}
        {/* A custom colour joins the row as a swatch like the others. */}
        {custom && (
          <button
            type="button"
            role="radio"
            aria-checked="true"
            aria-label={`Custom colour ${custom.toUpperCase()}`}
            className="color-swatch"
            style={{ background: custom, color: tick(custom) }}
          >
            <Check size={16} />
          </button>
        )}
        <ColourWheelButton className="color-swatch color-swatch-add" value={current ?? swatchHex ?? '#4f46e5'} onChange={onChange} {...wheel} />
      </div>
      {keepApi?.signedIn && (kept.length > 0 || current) && (
        <div className="color-kept">
          <span className="color-kept-label">Kept</span>
          <div className="color-swatches" role="radiogroup" aria-label={`${label}: kept colours`}>
            {kept.map((h) => (
              <button
                key={h}
                type="button"
                role="radio"
                aria-checked={current === h}
                aria-label={`Kept colour ${h.toUpperCase()}`}
                data-tip={h.toUpperCase()}
                className="color-swatch"
                style={{ background: h, color: tick(h) }}
                onClick={() => onChange(h)}
              >
                {current === h && <Check size={16} />}
              </button>
            ))}
            {current && !isKept && (
              <button
                type="button"
                className="color-swatch color-swatch-add"
                data-tip="Keep this colour (it shows in every Quality Tools app)"
                aria-label="Keep this colour"
                onClick={() => keepApi.keep(keepColour(current))}
              >
                <Bookmark size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}
      {gradients && (
        <div className="color-swatches color-gradients" role="radiogroup" aria-label={`${label}: gradient`}>
          {gradients.map((g) => (
            <button
              key={g.value}
              type="button"
              role="radio"
              aria-checked={value === g.value}
              aria-label={g.label}
              title={g.label}
              className="color-swatch"
              style={{ background: g.value, color: '#ffffff' }}
              onClick={() => onChange(g.value)}
            >
              {value === g.value && <Check size={16} />}
            </button>
          ))}
          {grad && !isPresetGradient && (
            <button
              type="button"
              role="radio"
              aria-checked="true"
              aria-label="Custom gradient"
              className="color-swatch"
              style={{ background: value, color: '#ffffff' }}
            >
              <Check size={16} />
            </button>
          )}
          <button
            type="button"
            className="color-swatch color-swatch-add"
            data-tip="Custom gradient"
            aria-label="Custom gradient"
            onClick={() => onChange(grad ? value : gradient('#667eea', '#764ba2'))}
          >
            <Blend size={14} aria-hidden="true" />
          </button>
        </div>
      )}
      {grad && (
        <div className="color-gradient-edit">
          <StopChip name="From" hex={grad.from} wheel={wheel} onPick={(hex) => onChange(gradient(hex, grad.to, grad.angle))} />
          <StopChip name="To" hex={grad.to} wheel={wheel} onPick={(hex) => onChange(gradient(grad.from, hex, grad.angle))} />
          <div className="color-gradient-dir">
            <span>Direction</span>
            <div className="segmented color-dirs" role="radiogroup" aria-label="Gradient direction">
              {DIRECTIONS.map(([deg, Icon, name]) => (
                <button
                  key={deg}
                  type="button"
                  role="radio"
                  aria-checked={grad.angle === deg}
                  className={grad.angle === deg ? 'active' : ''}
                  onClick={() => onChange(gradient(grad.from, grad.to, deg))}
                  aria-label={name}
                  title={name}
                >
                  <Icon size={14} aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {custom && (
        <label className="color-hex">
          <span>Custom</span>
          <input
            value={typed ?? custom.toUpperCase()}
            onChange={(e) => setTyped(e.target.value)}
            onBlur={commitTyped}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                commitTyped()
              }
            }}
            maxLength={7}
            spellCheck={false}
            aria-label="Custom colour hex code"
          />
          {typed !== null && !normalizeHex(typed) && <em>Use a hex code like #4F46E5</em>}
        </label>
      )}
    </div>
  )
}

// A gradient's From / To colour: a round swatch like the row's, with its
// hex muted beside it; it opens the same colour wheel.
function StopChip({ name, hex, onPick, wheel }) {
  const toggle = useColourWheel({ value: hex, onChange: onPick, ...wheel })
  return (
    <button type="button" className="color-stop" onClick={toggle} aria-haspopup="dialog" aria-label={`${name} colour, ${hex.toUpperCase()}`}>
      <span className="color-swatch color-stop-chip" style={{ background: hex }} />
      <span className="color-stop-text">
        <span>{name}</span>
        <small>{hex.toUpperCase()}</small>
      </span>
    </button>
  )
}
