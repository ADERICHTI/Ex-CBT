import { useId } from 'react'

// HyperCBT mark: the owner's icon (design/hypercbt-icon.svg, 2026-11-26),
// cropped to the mark. Same art as public/favicon.svg. useId keeps the
// gradient and shadow ids unique when several marks are on a page.
export default function LogoMark({ size = 20 }) {
  const id = useId().replace(/:/g, '')
  const s = `url(#${id}s)`
  return (
    <svg width={size} height={size} viewBox="193 193 126 126" aria-hidden="true" className="logo-mark">
      <defs>
        <filter id={`${id}s`} x="-60%" y="-30%" width="220%" height="160%">
          <feDropShadow dx="-2" dy="0" stdDeviation="6" floodColor="#0f172a" floodOpacity="0.078" />
        </filter>
        <linearGradient id={`${id}g`} x1="1" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f9ab00" />
          <stop offset="1" stopColor="#ed5c3b" />
        </linearGradient>
      </defs>
      <g filter={s}>
        <rect x="199" y="211.5" width="38" height="91" rx="16" fill="#f9ab00" />
        <rect x="274.5" y="203" width="38" height="106" rx="16" fill="#ffc23d" />
      </g>
      <rect x="236.5" y="221" width="38" height="70" rx="16" fill={`url(#${id}g)`} filter={s} />
      <circle cx="255.5" cy="256" r="19" fill="#fff" filter={s} />
      <g transform="translate(242 240.5) rotate(90 13.5 12)">
        <path
          d="M13.5 3.5L20.96 16.19A2.86 2.86 0 0 1 18.5 20.5L13.5 20.5"
          fill="none"
          stroke="#e8e3e3"
          strokeWidth="7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  )
}
