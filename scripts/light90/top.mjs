// What a .cpuprofile spent its time on: node scripts/light90/top.mjs <file> [rows]. "self" is the function's own time,
// "all" also counts what it called, both as a share of the time measured.
import fs from 'node:fs'
import path from 'node:path'
const p = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
const rows = Number(process.argv[3] || 22)
const nodes = new Map(p.nodes.map((n) => [n.id, n]))
const parent = new Map()
for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id)
const total = p.endTime - p.startTime
const self = new Map(), all = new Map()
const name = (n) => `${n.callFrame.functionName || '(anonymous)'} ${path.basename(n.callFrame.url)}:${n.callFrame.lineNumber + 1}`
p.samples.forEach((id, i) => {
  const d = p.timeDeltas[i]
  let n = nodes.get(id)
  self.set(name(n), (self.get(name(n)) || 0) + d)
  const seen = new Set()
  for (; n; n = nodes.get(parent.get(n.id))) { const k = name(n); if (!seen.has(k)) { seen.add(k); all.set(k, (all.get(k) || 0) + d) } }
})
const list = (m, skip) => [...m].filter(([k]) => !skip.test(k)).sort((a, b) => b[1] - a[1]).slice(0, rows).map(([k, v]) => `${((v / total) * 100).toFixed(2).padStart(6)} %  ${k}`).join('\n')
console.log('self\n' + list(self, /^\(idle\)/) + '\n\nall\n' + list(all, /^\((?:idle|root|program)\)/))
