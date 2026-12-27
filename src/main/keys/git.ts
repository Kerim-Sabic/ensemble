// A key that a command put into Git: in a file, a message, a stash or a tag. What the command stored is written anew
// without it, and everything that named it (branches, their history, the list of files) names the new. Git's objects are
// small packed files, each named by the sum of what is in it.
//
// What was there before is never touched, also when it looks new: commits that were fetched, or packed anew by Git itself.
// A commit says when it was made. And a file that had the key in the last commit from before keeps it in the next one.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { deflateSync, inflateSync } from 'node:zlib'
import type { Blank } from './blank'

const fsp = fs.promises
const LOOSE = /^(.*)[\\/]objects[\\/][0-9a-f]{2}[\\/](?:[0-9a-f]{38}|[0-9a-f]{62})$/i
const PACK = /^(.*)[\\/]objects[\\/]pack[\\/][^\\/]+\.(?:pack|idx|rev)$/i
/** Packs are opened into single files up to this size. In larger ones it is only said that the key is there. */
const PACK_MOST = 40 * 1024 * 1024

/** The Git folder this file is a stored object of. */
export const inGitStore = (file: string): string | null => LOOSE.exec(file)?.[1] ?? PACK.exec(file)?.[1] ?? null

/** What Git says to this, or null. Never a key among the words: other programs could read them. */
export const says = (dir: string, args: string[], input?: string): Promise<Buffer | null> => new Promise((resolve) => {
  const p = execFile('git', args, { cwd: dir, windowsHide: true, timeout: 20_000, encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 }, (e, out) => resolve(e ? null : out))
  p.stdin?.on('error', () => undefined)
  p.stdin?.end(input ?? '')
})
const lines = (b: Buffer | null): string[] => b?.toString('latin1').split('\n').filter(Boolean) ?? []

interface Obj { id: string; file: string; type: string; body: Buffer }

const sum = (type: string, body: Buffer, long: boolean): string => createHash(long ? 'sha256' : 'sha1').update(`${type} ${body.length}\0`).update(body).digest('hex')

async function looseSince(git: string, since: number): Promise<Map<string, Obj>> {
  const out = new Map<string, Obj>()
  const top = path.join(git, 'objects')
  for (const d of await fsp.readdir(top).catch(() => [] as string[])) {
    if (!/^[0-9a-f]{2}$/.test(d)) continue
    const dir = path.join(top, d)
    if ((await fsp.stat(dir).catch(() => null))?.mtimeMs! < since) continue
    for (const f of await fsp.readdir(dir).catch(() => [] as string[])) {
      if (!/^[0-9a-f]{38}(?:[0-9a-f]{24})?$/.test(f)) continue
      const file = path.join(dir, f)
      const s = await fsp.stat(file).catch(() => null)
      // Git gives an object it is handed once more a new date. It is as old as its file.
      if (!s || s.mtimeMs < since || (s.birthtimeMs && s.birthtimeMs < since)) continue
      try {
        const all = inflateSync(await fsp.readFile(file))
        const nul = all.indexOf(0)
        out.set(d + f, { id: d + f, file, type: all.toString('latin1', 0, all.indexOf(32)), body: all.subarray(nul + 1) })
      } catch { /* not one of Git's, or being written */ }
    }
  }
  return out
}

/** The objects this one names. */
function named(o: Obj): string[] {
  if (o.type === 'blob') return []
  if (o.type !== 'tree') return o.body.toString('latin1').match(/\b(?:[0-9a-f]{64}|[0-9a-f]{40})\b/g) ?? []
  const out: string[] = []
  const n = o.id.length / 2
  for (let i = 0; i < o.body.length;) {
    const nul = o.body.indexOf(0, i)
    if (nul < 0) break
    out.push(o.body.toString('hex', nul + 1, nul + 1 + n))
    i = nul + 1 + n
  }
  return out
}

/** Every id that is another now, in these bytes: as the bytes they are, and as text. */
function renamed(body: Buffer, ids: Map<string, string>, raw: boolean): Buffer | null {
  let out: Buffer | null = null
  for (const [was, now] of ids) {
    const [a, b] = raw ? [Buffer.from(was, 'hex'), Buffer.from(now, 'hex')] : [Buffer.from(was), Buffer.from(now)]
    for (let i = (out ?? body).indexOf(a); i >= 0; i = (out ?? body).indexOf(a, i + a.length)) { out ??= Buffer.from(body); b.copy(out, i) }
  }
  return out
}

/** The commits that were there before, and all they name. */
function older(objects: Map<string, Obj>, since: number): Set<string> {
  const out = new Set<string>()
  const todo = [...objects.values()].filter((o) => (o.type === 'commit' || o.type === 'tag') && Number(/^(?:committer|tagger) .* (\d+) [+-]\d{4}$/m.exec(o.body.toString('latin1'))?.[1] ?? Infinity) * 1000 < since)
  for (let o = todo.pop(); o; o = todo.pop()) {
    if (out.has(o.id)) continue
    out.add(o.id)
    for (const id of named(o)) { const x = objects.get(id); if (x) todo.push(x) }
  }
  return out
}

/** Files that had a key in the last commit from before: what the command stored of them. */
async function hadBefore(git: string, blank: Blank, head: string, hits: Set<string>, commits: string[]): Promise<Set<string>> {
  const out = new Set<string>()
  if (!head || !hits.size) return out
  const how = ['-r', '--raw', '--no-abbrev', '--no-renames']
  const all = await Promise.all([...commits.slice(-20).map((c) => says(git, ['diff-tree', ...how, head, c])), says(git, ['diff-index', '--cached', ...how.slice(1), head])])
  for (const l of all.flatMap(lines)) {
    const [, was, now] = /^:\d+ \d+ ([0-9a-f]+) ([0-9a-f]+) M/.exec(l) ?? []
    if (was && now && hits.has(now) && !out.has(now) && blank.marks((await says(git, ['cat-file', 'blob', was]))?.toString('latin1') ?? '').length) out.add(now)
  }
  return out
}

/** Packs written since: opened into single objects when a key went into them, so that it can be taken out. */
async function openPacks(git: string, blank: Blank, since: number, head: string): Promise<{ opened: string[]; left: string[]; many?: true }> {
  const dir = path.join(git, 'objects', 'pack')
  const opened: string[] = []
  const packs: string[] = []
  let size = 0
  for (const f of await fsp.readdir(dir).catch(() => [] as string[])) {
    const s = f.endsWith('.pack') ? await fsp.stat(path.join(dir, f)).catch(() => null) : null
    if (s && s.mtimeMs >= since) { packs.push(f); size += s.size }
  }
  if (!packs.length) return { opened, left: [] }
  // What the command itself committed. All else in there was fetched, or was there before.
  const made = lines(await says(git, ['rev-list', '--all', '--reflog', `--max-age=${Math.floor(since / 1000)}`, '--max-count=1000']))
  if (!made.length) return { opened, left: [] }
  const ids = lines(await says(git, ['rev-list', '--objects', '--stdin'], [...made, ...(head ? [`^${head}`] : []), ''].join('\n'))).map((l) => l.split(' ')[0]!)
  const tags = lines(await says(git, ['for-each-ref', '--count=50', '--sort=-creatordate', '--format=%(objectname)', 'refs/tags']))
  const all = ids.length ? await says(git, ['cat-file', '--batch'], [...ids, ...tags, ''].join('\n')) : null
  if (!all) return { opened, left: [], many: true }
  const left = new Set<string>()
  for (let at = 0; at < all.length; at += 960 * 1024) {
    for (const m of blank.marks(all.toString('latin1', at, at + 1024 * 1024))) left.add(m.name)
    await new Promise((r) => setImmediate(r))
  }
  if (!left.size || size > PACK_MOST) return { opened, left: [...left] }
  for (const f of packs) {
    const name = f.slice(0, -5)
    const aside = path.join(git, 'objects', `ens-${name}`)
    try {
      await fsp.mkdir(aside, { recursive: true })
      for (const e of ['.pack', '.idx', '.rev', '.mtimes', '.promisor']) await fsp.rename(path.join(dir, name + e), path.join(aside, name + e)).catch(() => undefined)
      await new Promise<void>((resolve, reject) => {
        const p = execFile('git', [`--git-dir=${git}`, 'unpack-objects', '-q'], { windowsHide: true, timeout: 60_000 }, (e) => (e ? reject(e) : resolve()))
        fs.createReadStream(path.join(aside, f)).pipe(p.stdin!)
      })
      opened.push(aside)
    } catch {
      // Back where it was: nothing was lost, and it is said that it was not looked into.
      for (const e of await fsp.readdir(aside).catch(() => [] as string[])) await fsp.rename(path.join(aside, e), path.join(dir, e)).catch(() => undefined)
      await fsp.rmdir(aside).catch(() => undefined)
      return { opened, left: [...left] }
    }
  }
  return { opened, left: [] }
}

async function refFiles(git: string): Promise<string[]> {
  const out: string[] = []
  const walk = async (dir: string, deep: number): Promise<void> => {
    for (const e of await fsp.readdir(dir, { withFileTypes: true }).catch(() => [] as fs.Dirent[])) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) { if (deep && !(dir === git && /^(?:objects|hooks|modules|lfs)$/.test(e.name))) await walk(p, deep - 1) }
      else if (e.isFile() && !/\.lock$/.test(e.name)) out.push(p)
    }
  }
  await walk(git, 12)
  return out
}

export interface InGit { names: string[]; now?: string; how?: 'left' | 'many'; file?: string }
/** Takes the key out of everything the command put into this Git folder. `head`: the commit the project was at before. What it did, in words, or nothing. */
export async function repairGit(git: string, blank: Blank, since: number, head = ''): Promise<InGit[]> {
  if (head && !(await says(git, ['cat-file', '-e', `${head}^{commit}`]))) head = ''
  const { opened: packs, left, many } = await openPacks(git, blank, since, head)
  const more: InGit[] = [...(left.length ? [{ names: left, how: 'left' as const }] : []), ...(many ? [{ names: [], how: 'many' as const, file: 'the packed files of Git' }] : [])]
  const objects = await looseSince(git, since)
  const theirs = older(objects, since)
  const hits = new Set([...objects.values()].filter((o) => o.type === 'blob' && !theirs.has(o.id) && blank.marks(o.body.toString('latin1')).length).map((o) => o.id))
  for (const id of await hadBefore(git, blank, head, hits, [...objects.values()].filter((o) => o.type === 'commit' && !theirs.has(o.id)).map((o) => o.id))) theirs.add(id)
  const names = new Set<string>()
  const now = new Map<string, Obj>()
  const ids = new Map<string, string>()
  // From the bottom up: whatever an object names is written before it. No two can name each other, since each name is a
  // sum of what is in it.
  const done = new Set<string>()
  const todo = [...objects.keys()].filter((id) => !theirs.has(id))
  while (todo.length) {
    const id = todo.at(-1)!
    const o = objects.get(id)!
    const below = done.has(id) ? [] : named(o).filter((x) => x !== id && objects.has(x) && !theirs.has(x))
    const first = below.filter((x) => !done.has(x))
    if (first.length) { todo.push(...first); continue }
    todo.pop()
    if (done.has(id)) continue
    done.add(id)
    const moved = new Map(below.flatMap((x) => (ids.has(x) ? [[x, ids.get(x)!] as const] : [])))
    let body = (moved.size && renamed(o.body, moved, o.type === 'tree')) || o.body
    // The names of files are in order there, and stay as they are.
    if (o.type !== 'tree' && (o.type !== 'blob' || hits.has(id))) body = blank.mask(body, names) ?? body
    if (body === o.body) continue
    const to = sum(o.type, body, id.length === 64)
    ids.set(id, to)
    now.set(id, { ...o, id: to, body })
  }
  if (!ids.size) {
    // Nothing in them: they go back into their packs as they were.
    for (const aside of packs) {
      for (const e of await fsp.readdir(aside)) await fsp.rename(path.join(aside, e), path.join(git, 'objects', 'pack', e)).catch(() => undefined)
      await fsp.rmdir(aside).catch(() => undefined)
    }
    return more
  }
  for (const o of now.values()) {
    const dir = path.join(git, 'objects', o.id.slice(0, 2))
    const file = path.join(dir, o.id.slice(2))
    if (fs.existsSync(file)) continue
    await fsp.mkdir(dir, { recursive: true })
    const tmp = `${file}.ens`
    await fsp.writeFile(tmp, deflateSync(Buffer.concat([Buffer.from(`${o.type} ${o.body.length}\0`), o.body])), { mode: 0o444 })
    await fsp.rename(tmp, file)
  }
  for (const file of await refFiles(git)) {
    const b = await fsp.readFile(file).catch(() => null)
    if (!b || b.length > 256 * 1024 * 1024) continue
    if (path.basename(file) === 'index') {
      const long = [...ids.keys()][0]!.length === 64
      const n = long ? 32 : 20
      const body = b.subarray(0, b.length - n)
      const next = b.toString('latin1', 0, 4) === 'DIRC' ? renamed(body, ids, true) : null
      if (!next) continue
      // A list whose own sum was left out stays without.
      const last = b.subarray(b.length - n).every((x) => !x) ? Buffer.alloc(n) : createHash(long ? 'sha256' : 'sha1').update(next).digest()
      await swap(file, Buffer.concat([next, last]))
    } else {
      const next = renamed(b, ids, false)
      if (next) await swap(file, next)
    }
  }
  // The old ones held the key, or named what did.
  for (const id of ids.keys()) {
    const file = objects.get(id)?.file
    if (!file || [...now.values()].some((o) => o.id === id)) continue
    await fsp.chmod(file, 0o666).catch(() => undefined)
    await fsp.rm(file, { force: true })
  }
  for (const aside of packs) await fsp.rm(aside, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined)
  // Lists Git made to be quicker name the old ones: it makes them anew.
  for (const f of ['info/commit-graph', 'info/commit-graphs', 'pack/multi-pack-index']) await fsp.rm(path.join(git, 'objects', f), { recursive: true, force: true }).catch(() => undefined)
  const commits = [...objects.values()].filter((o) => o.type === 'commit' && ids.has(o.id)).map((o) => `${o.id.slice(0, 7)} is ${ids.get(o.id)!.slice(0, 7)} now`)
  return [...more, { names: [...names], ...(commits.length ? { now: commits.length > 3 ? `${commits.length} commits have other numbers now` : `commit ${commits.join(', ')}` } : {}) }]
}

async function swap(file: string, body: Buffer): Promise<void> {
  const s = await fsp.stat(file)
  if (!(s.mode & 0o200)) await fsp.chmod(file, s.mode | 0o200).catch(() => undefined)
  await fsp.writeFile(file, body)
}
