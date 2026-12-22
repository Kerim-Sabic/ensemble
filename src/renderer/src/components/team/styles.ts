// The look of the Team stage, kept with it. Light comes from painted gradients, never from a blur over
// moving things, so many cards cost no more than a few. What moves for longer than a moment moves by
// transform or opacity alone; everything stands still for reduced motion.

const CSS = `
.ts { --ts-floor: var(--surface-2); --ts-line: color-mix(in oklab, var(--ink) 17%, var(--ts-floor)); --ts-card: #fff; --ts-tint: 9%; --ts-edge: 26%; --ts-pool: 13%; --ts-orbit: color-mix(in oklab, var(--ink) 7%, transparent); }
.dark .ts { --ts-floor: #0a0c12; --ts-line: color-mix(in oklab, var(--ink) 24%, var(--ts-floor)); --ts-card: #12151d; --ts-tint: 24%; --ts-edge: 38%; --ts-pool: 25%; --ts-orbit: color-mix(in oklab, var(--ink) 6%, transparent); }
.ts { background: var(--ts-floor); }
.ts-sky { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
.ts-sky > i { position: absolute; display: block; border-radius: 9999px; }
.ts-pool { position: absolute; pointer-events: none; border-radius: 9999px; background: radial-gradient(closest-side, color-mix(in oklab, var(--a2) var(--ts-pool), transparent), color-mix(in oklab, var(--a2) calc(var(--ts-pool) * 0.35), transparent) 55%, transparent); }

.ts-node { position: absolute; top: 0; left: 0; transition: transform 0.46s cubic-bezier(0.22, 1, 0.36, 1), width 0.3s ease, height 0.3s ease; }
.ts[data-still] .ts-node, .ts[data-still] .ts-pool { transition: none; }
.ts-pool { transition: transform 0.46s cubic-bezier(0.22, 1, 0.36, 1); top: 0; left: 0; }

.ts-card {
  position: relative; height: 100%; border-radius: 16px; text-align: left;
  background:
    linear-gradient(180deg, color-mix(in oklab, white 5%, transparent), transparent 46%),
    radial-gradient(130% 150% at 0% 0%, color-mix(in oklab, var(--a2) var(--ts-tint), transparent), color-mix(in oklab, var(--a2) calc(var(--ts-tint) * 0.3), transparent) 58%, transparent),
    var(--ts-card);
  box-shadow:
    inset 0 0 0 1px color-mix(in oklab, var(--a2) var(--ts-edge), var(--line)),
    inset 0 1px 0 color-mix(in oklab, white 13%, transparent),
    0 1px 2px rgb(0 0 0 / 0.05), 0 14px 34px -18px color-mix(in oklab, var(--a2) 42%, rgb(20 18 12 / 0.3));
  transition: box-shadow 0.25s;
}
.dark .ts-card { box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--a2) var(--ts-edge), var(--line)), inset 0 1px 0 color-mix(in oklab, var(--a1) 26%, transparent), 0 18px 40px -20px rgb(0 0 0 / 0.9); }
.ts-card[data-calm] { --ts-tint: 4%; --ts-edge: 12%; }
.dark .ts-card[data-calm] { --ts-tint: 9%; --ts-edge: 16%; }
.ts-card[data-lead] { border-radius: 22px; }
/* Where the work leaves the lead. */
.ts-card[data-lead]::after { content: ''; position: absolute; left: 50%; bottom: 0; width: 46%; height: 62%; transform: translateX(-50%); border-radius: inherit; pointer-events: none; background: radial-gradient(50% 100% at 50% 100%, color-mix(in oklab, var(--a2) calc(var(--ts-tint) * 1.25), transparent), transparent); }
.ts-card:hover, .ts-card:has(> .ts-hit:focus-visible) { --ts-edge: 62%; }
.ts-card[data-needs] { box-shadow: inset 0 0 0 1.5px color-mix(in oklab, var(--warn) 78%, transparent), 0 0 0 4px color-mix(in oklab, var(--warn) 11%, transparent), 0 14px 34px -18px color-mix(in oklab, var(--warn) 60%, transparent); }
.ts-panel { --ts-tint: 0%; --ts-edge: 0%; }
.ts-hit { position: absolute; inset: 0; z-index: 1; border-radius: inherit; outline: none; }
.ts-hit:focus-visible { box-shadow: 0 0 0 2px var(--link); outline: none; }
.ts-row { position: absolute; border-radius: 9px; transition: background 0.15s; }
.ts-row:hover { background: var(--hover); }
.ts-row[data-needs] { background: var(--warn-soft); }

/* An agent's face on the stage: a glass ball lit from the upper left. */
.ts-ball { position: relative; display: block; flex: none; border-radius: 9999px;
  background: radial-gradient(circle at 33% 25%, color-mix(in oklab, var(--a1) 45%, white) 0, var(--a1) 13%, color-mix(in oklab, var(--a1) 34%, var(--a2)) 40%, var(--a2) 70%, color-mix(in oklab, var(--a2) 74%, black) 100%);
  box-shadow: inset 0 -0.12em 0.24em rgb(0 0 0 / 0.22), inset 0 0.02em 0.03em rgb(255 255 255 / 0.55), 0 0.1em 0.5em -0.08em color-mix(in oklab, var(--a2) 60%, transparent); }
.ts-ball::before { content: ''; position: absolute; left: 21%; top: 9%; width: 40%; height: 24%; border-radius: 9999px; background: linear-gradient(rgb(255 255 255 / 0.72), rgb(255 255 255 / 0.05)); transform: rotate(-18deg); }
.dark .ts-ball { box-shadow: inset 0 -0.12em 0.24em rgb(0 0 0 / 0.3), inset 0 0.02em 0.03em rgb(255 255 255 / 0.5), 0 0 0.62em -0.02em color-mix(in oklab, var(--a2) 72%, transparent); }
.ts-ball[data-calm] { opacity: 0.62; box-shadow: inset 0 -0.12em 0.24em rgb(0 0 0 / 0.25); }
.ts-ball[data-live]::after { content: ''; position: absolute; inset: -0.115em; border-radius: 9999px; background: conic-gradient(transparent 0 48%, color-mix(in oklab, var(--a1) 85%, white) 82%, transparent 100%); -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 1.4px)); mask: radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 1.4px)); animation: turn 1.9s linear infinite; will-change: transform; }

.ts-base { stroke: var(--ts-line); }
.ts-lines[data-new] { animation: ts-lines 0.5s ease-out both; }
.ts-dust { display: none; }
.dark .ts-dust { display: block; }
@keyframes ts-lines { from { opacity: 0; } 40% { opacity: 0; } }
.ts-in { animation: ts-in 0.42s cubic-bezier(0.22, 1, 0.36, 1) both; }
@keyframes ts-in { from { opacity: 0; transform: translateY(-14px) scale(0.94); } }
.ts-said { animation: ts-said 0.16s ease-out; }
@keyframes ts-said { from { opacity: 0.25; } }
.ts-strip { animation: ts-strip 0.18s ease-out; }
@keyframes ts-strip { from { opacity: 0; transform: translateY(-6px); } }

/* Something on its way along a line, and the light it leaves on whoever it reaches. */
.ts-go { animation: ts-go var(--go) cubic-bezier(0.5, 0.05, 0.3, 1) both; }
@keyframes ts-go { 0% { stroke-dashoffset: var(--d0, 16); opacity: 0; } 14% { opacity: 1; } 86% { opacity: 1; } 100% { stroke-dashoffset: var(--d1, -86); opacity: 0; } }
.ts-wake { animation: ts-wake calc(var(--go) + 0.5s) ease-out both; }
@keyframes ts-wake { 0% { opacity: 0; } 30% { opacity: 0.75; } 60% { opacity: 0.75; } 100% { opacity: 0; } }
.ts-ping { position: absolute; inset: -1px; border-radius: inherit; pointer-events: none; opacity: 0; box-shadow: inset 0 0 0 1.5px var(--ping), 0 0 34px -4px var(--ping); animation: ts-ping 0.95s ease-out var(--after) both; }
@keyframes ts-ping { 0% { opacity: 0; } 18% { opacity: 1; } 100% { opacity: 0; } }
.ts-tick { animation: ts-tick 0.3s cubic-bezier(0.34, 1.5, 0.64, 1); }
@keyframes ts-tick { from { transform: scale(0.3); opacity: 0; } }

@media (prefers-reduced-motion: reduce) {
  .ts-node, .ts-pool, .ts-card { transition: none; }
  .ts-ball[data-live]::after, .ts-lines[data-new], .ts-in, .ts-said, .ts-strip, .ts-tick { animation: none; }
  .ts-go, .ts-wake { display: none; }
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
