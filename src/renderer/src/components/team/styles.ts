// The look of the Team map, kept with it. Everything is flat, so many cards cost no more than a few.
// Nothing moves by itself while you read; what arrives moves once, by transform or opacity alone, and
// everything stands still for reduced motion.

const CSS = `
.ts { --ts-floor: var(--surface-2); --ts-card: var(--surface); --ts-line: color-mix(in oklab, var(--ink) 16%, var(--ts-floor)); background: var(--ts-floor); }
.dark .ts { --ts-floor: var(--surface); --ts-card: var(--surface-2); --ts-line: color-mix(in oklab, var(--ink) 22%, var(--ts-floor)); }

.ts-node { position: absolute; top: 0; left: 0; transition: transform 0.46s cubic-bezier(0.22, 1, 0.36, 1), width 0.3s ease, height 0.3s ease; }
.ts[data-still] .ts-node { transition: none; }

/* Flat: one hairline around it. At work the line is a little darker, never a colour that reads as trouble. */
.ts-card { position: relative; height: 100%; border-radius: 14px; text-align: left; background: var(--ts-card); box-shadow: inset 0 0 0 1px var(--line), 0 1px 2px rgb(0 0 0 / 0.04); transition: box-shadow 0.2s; }
.ts-card[data-busy] { box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--ink) 34%, var(--ts-card)), 0 1px 2px rgb(0 0 0 / 0.04); }
.ts-card:hover { box-shadow: inset 0 0 0 1px var(--line-2), 0 2px 8px -2px rgb(0 0 0 / 0.1); }
.ts-card[data-busy]:hover { box-shadow: inset 0 0 0 1px var(--ink-3), 0 2px 8px -2px rgb(0 0 0 / 0.1); }
.ts-card[data-needs] { box-shadow: inset 0 0 0 1.5px var(--warn); }
.ts-card[data-problem] { box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--bad) 60%, transparent); }
.ts-panel:hover { box-shadow: inset 0 0 0 1px var(--line), 0 1px 2px rgb(0 0 0 / 0.04); }
.ts-hit { position: absolute; inset: 0; z-index: 1; border-radius: inherit; outline: none; }
.ts-hit:focus-visible { box-shadow: 0 0 0 2px var(--link); outline: none; }
.ts-row { position: absolute; border-radius: 9px; transition: background 0.15s; }
.ts-row:hover { background: var(--hover); }
.ts-row[data-needs] { background: var(--warn-soft); }

.ts-base { stroke: var(--ts-line); }
.ts-lines[data-new] { animation: ts-lines 0.5s ease-out both; }
@keyframes ts-lines { from { opacity: 0; } 40% { opacity: 0; } }
.ts-in { animation: ts-in 0.42s cubic-bezier(0.22, 1, 0.36, 1) both; }
@keyframes ts-in { from { opacity: 0; transform: translateY(-14px) scale(0.94); } }
.ts-said { animation: ts-said 0.16s ease-out; }
@keyframes ts-said { from { opacity: 0.25; } }
.ts-strip { animation: ts-strip 0.18s ease-out; }
@keyframes ts-strip { from { opacity: 0; transform: translateY(-6px); } }

/* Something on its way along a line, and the mark it leaves on whoever it reaches. */
.ts-go { animation: ts-go var(--go) cubic-bezier(0.5, 0.05, 0.3, 1) both; }
@keyframes ts-go { 0% { stroke-dashoffset: 16; opacity: 0; } 14% { opacity: 1; } 86% { opacity: 1; } 100% { stroke-dashoffset: -86; opacity: 0; } }
.ts-ping { position: absolute; inset: 0; border-radius: inherit; pointer-events: none; opacity: 0; box-shadow: inset 0 0 0 1.5px var(--ping); animation: ts-ping 0.95s ease-out var(--after) both; }
@keyframes ts-ping { 0% { opacity: 0; } 18% { opacity: 1; } 100% { opacity: 0; } }
.ts-tick { animation: ts-tick 0.3s cubic-bezier(0.34, 1.5, 0.64, 1); }
@keyframes ts-tick { from { transform: scale(0.3); opacity: 0; } }

@media (prefers-reduced-motion: reduce) {
  .ts-node, .ts-card { transition: none; }
  .ts-lines[data-new], .ts-in, .ts-said, .ts-strip, .ts-tick { animation: none; }
  .ts-go { display: none; }
  .ts-ping { animation: none; opacity: 0.85; }
}
`

if (typeof document !== 'undefined' && !document.getElementById('ts-styles')) {
  const el = document.createElement('style')
  el.id = 'ts-styles'
  el.textContent = CSS
  document.head.appendChild(el)
}

export {}
