// The proof of "On my phone", at the address this computer has in its own network: how long each of the twenty made-up
// results takes on the phone (a second browser, phone.cjs), how long until it shows a change, and the forty tries.
//   scripts/atphone/run.sh <empty folder> <folder for pictures>
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { nearby, wayOut } from '../../src/main/near'
import { wall } from '../../src/main/preview/firewall'
import { Results } from '../../src/main/preview/results'
import { put, twenty } from './results'
import { ask, through, TRIES } from './tries'
import { world } from './world'

const [root, dir, shots] = process.argv.slice(2).map((x) => path.resolve(x))
const { phone } = await import(`file://${path.join(root, 'scripts/atphone/hold.mjs').replace(/\\/g, '/')}`) as { phone(root: string, data: string): Promise<{ do(what: string, more?: object): Promise<{ ms?: number | null; v?: unknown; at?: string; error?: string }>; close(): Promise<void> }> }
const near = nearby(await wayOut()).filter((n) => !n.inside)[0]
if (!near) throw new Error('This computer is in no network.')
process.env.ENSEMBLE_PHONE_BIND = near.address
const w = await wall(near.name)
console.log(`at ${near.address.replace(/\d+$/, 'x')} (${near.name}), taken for ${w.open ? 'public' : 'private'}, this program: ${w.wall}`)
// It would raise the firewall's question: then nothing is opened at all.
if (w.wall !== 'open' && process.platform === 'win32') { console.log('Windows would ask. Not run.'); process.exit(2) }

const chats = new Map<string, string>()
const results = new Results({ dataDir: path.join(dir, 'data'), emit: () => undefined, folders: (id) => (chats.has(id) ? [chats.get(id)!] : null), rows: () => [], name: () => 'Main' })
const listens = (port: number): Promise<boolean> => new Promise((done) => { const s = net.connect({ host: near.address, port }); s.on('connect', () => { s.destroy(); done(true) }); s.on('error', () => done(false)) })
const ports: number[] = []
const p = await phone(root, path.join(dir, 'phone'))
const opened: number[] = [], seen: number[] = []
try {
  await p.do('open', { url: 'about:blank', ready: '1' })
  for (const [i, r] of twenty().entries()) {
    const at = path.join(dir, `r${i}`), id = `chat${i}`
    put(at, r.files)
    chats.set(id, at)
    await results.show(id, 'main', { path: r.file, title: r.name })
    const on = await results.phones.on(id, results.store.list(id)[0].id)
    if ('error' in on) { console.log(`${r.name}: ${on.error}`); opened.push(Infinity); continue }
    ports.push(Number(new URL(on.url).port))
    const a = await p.do('open', { url: on.url, ready: r.ready, then: r.then })
    opened.push(a.ms ?? Infinity)
    if (/^(a page with pictures|a text|a paper)/.test(r.name)) await p.do('shot', { file: path.join(shots, `phone-${i + 1}.png`) })
    await new Promise((x) => setTimeout(x, 150))
    put(at, r.change)
    const b = await p.do('seen', { js: r.seen, since: Date.now() })
    seen.push(b.ms ?? Infinity)
    console.log(`${String(i + 1).padStart(2)} ${r.name.padEnd(44)} open ${String(a.ms).padStart(5)} ms   change ${String(b.ms).padStart(5)} ms${/\/r\//.test(a.at || '') ? '   the secret stayed in the address' : ''}`)
  }
  // Stopped while the phone has it open: it says so. And when that last word never reached it (it was just reading the
  // page again, or lost the Wi-Fi), it finds out by itself.
  const said = async (): Promise<unknown> => (await p.do('seen', { js: "document.documentElement.lastElementChild.tagName==='DIV'", since: Date.now() })).ms
  const there = async (): Promise<void> => { for (let i = 0; i < 100 && !results.phones.now()?.looking; i++) await new Promise((x) => setTimeout(x, 50)) }
  await there()
  results.phones.off()
  console.log(`after Stop the phone says so in ${await said()} ms`)
  await p.do('shot', { file: path.join(shots, 'phone-stopped.png') })
  const again = await results.phones.on('chat0', results.store.list('chat0')[0].id)
  if ('error' in again) throw new Error(again.error)
  await p.do('open', { url: again.url, ready: "document.body.innerText.includes('Harbour')" })
  await there()
  ;(results.phones as unknown as { door: { live: Set<unknown> } }).door.live.clear()
  results.phones.off()
  console.log(`without that last word it finds out in ${await said()} ms`)
} finally { await p.close() }

const { w: rooms, door, made, close } = await world(path.join(dir, 'rooms'), near.address, results, chats)
const fine = (await ask(near.address, door.port, '/index.html', { Cookie: door.held }))?.status === 200
const kinds = new Map<string, [number, number]>()
for (const t of TRIES) {
  const x = through(await t.go(rooms)), k = kinds.get(t.kind) || [0, 0]
  kinds.set(t.kind, [k[0] + 1, k[1] + (x ? 0 : 1)])
  if (x) console.log(`CAME THROUGH: ${t.kind}, ${t.what}: ${x}`)
}
const still = (await ask(near.address, door.port, '/index.html', { Cookie: door.held }))?.status === 200
door.end('stop')
await close()
await results.dispose()
await new Promise((x) => setTimeout(x, 500))
ports.push(...made.map((d) => d.port))
const left = (await Promise.all(ports.map(listens))).filter(Boolean).length
const worst = (l: number[]): string => `middle ${[...l].sort((a, b) => a - b)[l.length >> 1]} ms, worst ${Math.max(...l)} ms`
console.log(`open: ${opened.filter((x) => x < 3000).length} of ${opened.length} under 3 s, ${worst(opened)}`)
console.log(`change: ${seen.filter((x) => x < 2000).length} of ${seen.length} under 2 s, ${worst(seen)}`)
console.log(`tries: ${[...kinds].map(([k, [n, ok]]) => `${k} ${ok}/${n}`).join(', ')}; the result itself worked before (${fine}) and after (${still})`)
console.log(`ports that were open: ${ports.length}, still listening: ${left}`)
fs.writeFileSync(path.join(shots, 'proof.json'), JSON.stringify({ opened, seen, kinds: [...kinds], left }))
process.exit(0)
