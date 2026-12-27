// The control beside the letters: a process with nothing else to do that passes a word to a thread and back, as the search does.
//   node scripts/find10/empty.mjs <seconds>
import { Worker } from 'node:worker_threads'
const w = new Worker('const { parentPort: p } = require("node:worker_threads"); p.on("message", (m) => p.postMessage(m))', { eval: true })
const end = performance.now() + Number(process.argv[2] || 16) * 1000, all = []
while (performance.now() < end) { const t = performance.now(); w.postMessage(0); await new Promise((r) => w.once('message', r)); all.push(performance.now() - t); await new Promise((r) => setTimeout(r, 5)) }
all.sort((a, b) => a - b)
console.log(`an empty process, there and back: middle ${all[all.length >> 1].toFixed(1)} ms, 99 of 100 under ${all[Math.floor(all.length * 0.99)].toFixed(1)}, worst ${all.at(-1).toFixed(1)}, ${all.filter((x) => x > 20).length} of ${all.length} over 20 ms`)
process.exit(0)
