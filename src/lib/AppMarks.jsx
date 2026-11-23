import { useId } from 'react'

// Marks of the other Quality Tools apps, for the app switcher.

// The suite mark: two sparkles in the Quality Tools spectrum.
export function QtMark({ size = 20 }) {
  const id = useId()
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="12" y1="12" x2="38" y2="38">
          <stop offset="0" stopColor="#ff6b8b" />
          <stop offset="0.3" stopColor="#ffb347" />
          <stop offset="0.55" stopColor="#3ddc97" />
          <stop offset="0.78" stopColor="#3fa9ff" />
          <stop offset="1" stopColor="#8b5cf6" />
        </linearGradient>
      </defs>
      <path
        fill={`url(#${id})`}
        d="M21 9c1.2 7.6 4.4 10.8 12 12-7.6 1.2-10.8 4.4-12 12-1.2-7.6-4.4-10.8-12-12 7.6-1.2 10.8-4.4 12-12z"
      />
      <path fill={`url(#${id})`} d="M34 27c.6 3.7 2.3 5.4 6 6-3.7.6-5.4 2.3-6 6-.6-3.7-2.3-5.4-6-6 3.7-.6 5.4-2.3 6-6z" />
    </svg>
  )
}

// PeraForm's mark: a copy of peraform/src/lib/LogoMark.jsx (86a0153, the
// owner's Quickdesign icon). Keep the two in step.
export function PeraFormMark({ size = 20 }) {
  const id = useId()
  const shadow = `${id}-shadow`
  const bar = `${id}-bar`
  return (
    <svg width={size} height={size} viewBox="166 138 194 194" aria-hidden="true">
      <defs>
        <filter id={shadow} x="-50%" y="-50%" width="200%" height="200%">
          <feDropShadow dx="0" dy="2" stdDeviation="6" floodColor="#0f172a" floodOpacity="0.078" />
        </filter>
        <linearGradient id={bar} gradientUnits="userSpaceOnUse" x1="211.5" y1="241.5" x2="306.5" y2="336.5">
          <stop offset="0" stopColor="#44e4d1" />
          <stop offset="1" stopColor="#a33bed" />
        </linearGradient>
      </defs>
      <rect x="151" y="237" width="106" height="40" rx="20" fill="#897eed" filter={`url(#${shadow})`} transform="rotate(-90 204 257)" />
      <rect x="169" y="235" width="136" height="40" rx="20" fill="#5746e4" filter={`url(#${shadow})`} transform="rotate(-45 237 255)" />
      <rect x="184" y="269" width="150" height="40" rx="20" fill={`url(#${bar})`} filter={`url(#${shadow})`} />
      <rect x="233" y="284" width="79" height="11" rx="5.5" fill="#ffffff" filter={`url(#${shadow})`} />
      <circle cx="203" cy="289" r="20" fill="#ffffff" filter={`url(#${shadow})`} />
      <g transform="translate(176 157) rotate(90 80 80)" filter={`url(#${shadow})`}>
        <path
          d="M12.51 81.18A67.5 67.5 0 0 1 80 12.5"
          fill="none"
          stroke="#ffffff"
          strokeWidth="25"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  )
}

// FastTex mark: a page leaning forward (fast) with a coloured band, a picture
// circle and text lines — a designed page, in FastTex teal.
export function FastTexMark({ size = 20 }) {
  const id = useId()
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className="logo-mark">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#14a3ae" />
          <stop offset="1" stopColor="#0e7c86" />
        </linearGradient>
      </defs>
      <g transform="skewX(-10) translate(5 0)">
        <rect x="9" y="5" width="30" height="38" rx="6" fill="#e7f4f5" />
        <rect x="9" y="5" width="30" height="13" rx="6" fill={`url(#${id})`} />
        <rect x="9" y="12" width="30" height="6" fill={`url(#${id})`} />
        <circle cx="31" cy="27" r="4.5" fill="#f2b35a" />
        <rect x="14" y="24.5" width="11" height="3.5" rx="1.75" fill="#0e7c86" />
        <rect x="14" y="31" width="20" height="3.5" rx="1.75" fill="#7cc4ca" />
        <rect x="14" y="37" width="14" height="3" rx="1.5" fill="#7cc4ca" />
      </g>
      <rect x="1" y="13" width="7" height="2" rx="1" fill="#7cc4ca" opacity="0.7" />
      <rect x="3" y="20" width="5" height="2" rx="1" fill="#7cc4ca" opacity="0.7" />
    </svg>
  )
}
