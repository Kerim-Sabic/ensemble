// A source as it stands at one moment: copied whole, so that a file still being written, or a second change in between,
// never ends up half in a page. An address is fetched; nothing is ever sent to it.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { StaySource } from '../../shared/stay'
import { baseOf } from '../../shared/stay'

const MOST = 80 * 1024 * 1024
const FILES = 2000
export type Copied = { ok: true; at: string; print: string } | { ok: false; why: string; /** Nothing is wrong with the source itself: later it may be there again. */ away?: boolean }

const plain = (dir: string): fs.Dirent[] => fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isFile() && !d.name.startsWith('.') && !d.name.startsWith('~$')).slice(0, FILES)

/** Name, size and time of what is there: enough to see that something moved. */
export function stamp(at: string): string {
  try {
    const st = fs.statSync(at)
    return st.isDirectory() ? plain(at).map((d) => { const s = fs.statSync(path.join(at, d.name)); return `${d.name}:${s.size}:${s.mtimeMs}` }).sort().join('|') : `${st.size}:${st.mtimeMs}`
  } catch {
    return 'gone'
  }
}
const hash = (l: [string, Buffer][]): string => l.reduce((h, [n, b]) => h.update(n).update('\0').update(b), crypto.createHash('sha256')).digest('hex')

/** What an address answers now, as a file. */
export async function fetched(s: StaySource, to: string, get: (url: string, signal: AbortSignal) => Promise<{ status: number; type: string; body: Buffer }>, signal: AbortSignal): Promise<Copied> {
  const dir = path.join(to, s.id)
  fs.mkdirSync(dir, { recursive: true })
  const host = new URL(s.at).host
  let r: Awaited<ReturnType<typeof get>>
  try {
    r = await get(s.at, signal)
  } catch (e) {
    return { ok: false, away: true, why: `${host} could not be reached${/time/i.test((e as Error).message) ? ' in time' : ''}.` }
  }
  if (r.status !== 200) return { ok: false, away: r.status >= 500 || r.status === 429 || r.status === 408, why: `${host} answered with ${r.status} instead of the data.` }
  const head = r.body.subarray(0, 400).toString('utf8').trimStart()
  const page = /^<(?:!doctype html|html)\b/i.test(head)
  const name = path.basename(new URL(s.at).pathname) || 'data'
  const ext = /\.(?:csv|tsv|json|txt|xml|xlsx)$/i.exec(name)?.[0] || (/json/.test(r.type) || /^[[{]/.test(head) ? '.json' : /csv/.test(r.type) ? '.csv' : /xml/.test(r.type) ? '.xml' : '.txt')
  if (page) return { ok: false, why: `${host} answered with a web page instead of the data.` }
  const at = path.join(dir, `${path.basename(name, path.extname(name)) || 'data'}${ext}`.replace(/[^\w.-]/g, '_'))
  fs.writeFileSync(at, r.body)
  return { ok: true, at, print: hash([['', r.body]]) }
}

export async function copyFiles(s: StaySource, cwd: string, to: string): Promise<Copied> {
  const dir = path.join(to, s.id)
  fs.mkdirSync(dir, { recursive: true })
  const from = path.join(cwd, s.at)
  const name = baseOf(s.at)
  // Read twice the same, or it is still being written.
  for (let n = 0; n < 5; n++) {
    const before = stamp(from)
    if (before === 'gone') return { ok: false, why: `${name} is not there.` }
    const st = fs.statSync(from)
    const files: [string, string][] = st.isDirectory() ? plain(from).map((d) => [d.name, path.join(from, d.name)]) : [['', from]]
    if (files.reduce((a, [, f]) => a + fs.statSync(f).size, 0) > MOST) return { ok: false, why: `${name} is larger than 80 MB, which is more than the app copies each time.` }
    try {
      const got = files.map(([k, f]): [string, Buffer] => [k, fs.readFileSync(f)])
      if (stamp(from) === before) {
        const at = path.join(dir, name)
        if (st.isDirectory()) {
          fs.mkdirSync(at, { recursive: true })
          for (const [k, b] of got) fs.writeFileSync(path.join(at, k), b)
        } else fs.writeFileSync(at, got[0][1])
        return { ok: true, at, print: hash(got) }
      }
    } catch { /* another program holds it for a moment */ }
    await new Promise((r) => setTimeout(r, 400))
  }
  return { ok: false, away: true, why: `${name} is being written to at the moment.` }
}
