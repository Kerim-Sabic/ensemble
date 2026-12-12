import { memo } from 'react'

// Static paths keep the new-chat artwork independent of typing and streaming updates.
export const Overture = memo(function Overture() {
  return (
    <svg className="overture" viewBox="0 -32 820 230" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="overture-spectrum" gradientUnits="userSpaceOnUse" x1="0" x2="820">
          <stop stopColor="var(--wave-a)" stopOpacity="0" />
          <stop offset=".25" stopColor="var(--wave-a)" />
          <stop offset=".5" stopColor="var(--wave-b)" />
          <stop offset=".75" stopColor="var(--wave-c)" />
          <stop offset="1" stopColor="var(--wave-c)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <g stroke="url(#overture-spectrum)" strokeWidth=".85">
        {Array.from({ length: 72 }, (_, i) => {
          const t = i / 71
          const bend = Math.sin(Math.PI * t)
          return <path key={i} opacity={0.32 + 0.38 * t} d={`M0 ${85 + 20 * t}
            C155 ${15 + 150 * t} 200 ${204 - 210 * t} 330 ${88 - 34 * bend}
            S475 ${-65 + 300 * t} 590 ${83 + 16 * bend}
            S720 ${120 - 127 * t} 820 ${75 + 22 * t}`} />
        })}
      </g>
    </svg>
  )
})
