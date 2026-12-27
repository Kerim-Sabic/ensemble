// The made-up world of the forty searches as the data of a demo window: `node out/test/find10-seed.mjs <empty folder>`.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { pdfOf } from '../checks/folderask10'
import { makeWorld } from './world'

const root = path.resolve(process.argv[2])
const w = makeWorld(root)
fs.writeFileSync(path.join(w.dir, 'chats.json'), JSON.stringify(w.chats.map((c) => ({ ...c, createdAt: c.updatedAt - 3_600_000, permission: 'ask' }))))
// The documents and the project's files as files: the app reads them by itself (ENSEMBLE_DEMO_DOCS=1).
const file = (to: string, body: string | Buffer): void => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, body) }
for (const [name, pages] of w.sheets) file(path.join(root, 'work', 'papers', name), pdfOf(pages))
for (const name of w.files) file(path.join(w.project, name), name === 'README.md' ? '# The shop\n\nHow to start it, and where things are.\n\n## Start\n\nRun the server, then open the page.\n' : `// ${name}\n`)
// A note of some length: the words looked for stand far down in it.
const more = (n: number): string => Array.from({ length: n }, (_, i) => `Line ${i + 1} of what was tried, and what came of it.\n\n`).join('')
file(path.join(w.dir, 'Demo vault', 'Knowledge', 'Greenhouse.md'), `# Greenhouse\n\n${more(30)}## Watering\n\nThe tomatoes get four litres each morning, from the rain barrel.\n\n${more(30)}## Shade\n\nThe net goes up in June.\n\n${more(20)}`)

const crc = (b: Buffer): number => zlib.crc32(b)
const chunk = (name: string, body: Buffer): Buffer => { const b = Buffer.concat([Buffer.from(name), body]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(body.length); c.writeUInt32BE(crc(b)); return Buffer.concat([n, b, c]) }
/** A plain flyer: a ground, a sun or a hill, lines where the words would be. */
function flyer(seed: number, blue: boolean): Buffer {
  const W = 240, H = 180, hue = blue ? [38, 92, 190] : [[190, 84, 52], [46, 128, 96], [214, 168, 60], [120, 82, 160]][seed % 4]
  const raw = Buffer.alloc((W * 3 + 1) * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const sun = Math.hypot(x - 60 - (seed * 37) % 120, y - 60) < 30 + (seed % 3) * 6, hill = y > 128 + 14 * Math.sin((x + seed * 40) / 38), line = x > 24 && x < 150 && (Math.abs(y - 146) < 4 || (Math.abs(y - 160) < 2 && x < 110))
    const c = line ? [250, 248, 240] : hill ? hue.map((v) => v * 0.62) : sun ? [250, 226, 160] : hue.map((v) => v + (255 - v) * (0.32 * (1 - y / H)))
    for (let i = 0; i < 3; i++) raw[y * (W * 3 + 1) + 1 + x * 3 + i] = c[i]
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(W, 0); head.writeUInt32BE(H, 4); head[8] = 8; head[9] = 2
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
// The rows belong to an account the demo has.
for (const c of w.chats) fs.renameSync(path.join(w.dir, 'chats', c.id, 'lead.json'), path.join(w.dir, 'chats', c.id, `${process.argv[3] || 'main'}.json`))
let n = 0
for (const c of w.chats) {
  const { shown } = JSON.parse(fs.readFileSync(path.join(w.dir, 'chats', c.id, 'result', 'shown.json'), 'utf8')) as { shown: { kind: string; full: string; title: string; note?: string }[] }
  for (const s of shown) if (s.kind === 'picture' && s.full.endsWith('.png')) fs.writeFileSync(s.full, flyer(n++, /blue/i.test(s.full + s.title + s.note)))
}
console.log(JSON.stringify({ chats: w.chats.length, messages: w.messages, things: w.things, pictures: n, answers: [...w.answers] }))
