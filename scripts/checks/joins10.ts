// Two changes in one place join by themselves (10.0, G32): what does not contradict is joined without a model and without
// a question, a contradiction never is, and nothing of either side gets lost. First the 120 made-up conflicts with the
// result each has to have, then the places of the app where two states meet: copies with Git, the parts of a job with and
// without Git, and two people. Real git in throwaway folders, scripted programs.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Hub } from '../../src/main/hub'
import { Join } from '../../src/main/engine/join'
import { forgetGit } from '../../src/main/engine/plain'
import { asOne } from '../../src/main/joins'
import { joinTexts } from '../../src/main/joins/join'
import { joinsOf, withJoins } from '../../src/main/joins/log'
import type { AgentRuntime, RuntimeEvent, RuntimeHost } from '../../src/main/providers/types'
import type { AgentSession } from '../../src/main/session'
import { conflictsOf, createWorktree, mergeWorktree, met } from '../../src/main/worktrees'
import { joinedWords } from '../../src/shared/joins'
import type { Timeline } from '../../src/shared/time'
import type { Account, Chat } from '../../src/shared/types'
import type { Ctx } from './ctx'
import { pair, world } from './duo10-kit'

// ───── texts ─────
interface Case { id: string; file: string; sort: 'join' | 'contradiction'; base: string; mine: string; theirs: string; expected?: string }
const plainRows = (t: string): string[] => t.split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean)
const bare = (l: string): string => l.replace(/[\s,;]+/g, '')

export async function joinsTexts(c: Ctx): Promise<void> {
  const { check, same } = c
  const cases = JSON.parse(fs.readFileSync(path.resolve('scripts/checks/joins10-cases.json'), 'utf8')) as Case[]
  const can = cases.filter((x) => x.sort === 'join')
  const cannot = cases.filter((x) => x.sort === 'contradiction')
  same('joins: 120 made-up conflicts in 8 kinds of files, 40 of them real contradictions', [cases.length, new Set(cases.map((x) => x.file.split('.').pop())).size >= 8, cannot.length], [120, true, 40])
  const right: string[] = [], other: string[] = [], left: string[] = [], wrong: string[] = []
  for (const x of can) {
    const r = await joinTexts(x)
    if (!r.ok) left.push(`${x.id} (${r.why})`)
    else if (plainRows(r.text).join('\n') === plainRows(x.expected!).join('\n')) right.push(x.id)
    else other.push(x.id)
  }
  for (const x of cannot) if ((await joinTexts(x)).ok) wrong.push(x.id)
  check(`joins: at least 64 of the 80 without a contradiction come out exactly as expected (${right.length})`, right.length >= 64, `${left.join(', ')} | ${other.join(', ')}`)
  same('joins: not one of the 40 contradictions is joined, and none of the others comes out differently', [wrong, other], [[], []])

  // What a second look found: two wordings of one sentence, two values for one thing, what has its order. [file, base, mine, theirs, joins]
  const more = JSON.parse(fs.readFileSync(path.resolve('scripts/checks/joins10-more.json'), 'utf8')) as [string, string, string, string, boolean][]
  const not: string[] = []
  for (const [file, base, mine, theirs, joins] of more) if ((await joinTexts({ file, base, mine, theirs })).ok !== joins) not.push(`${file} ${JSON.stringify(mine)} ${JSON.stringify(theirs)}`)
  same(`joins: ${more.length} close calls, ${more.filter((x) => !x[4]).length} of them contradictions, each as it has to be`, not, [])

  const list = 'import a from "a"\nimport b from "b"\n\nexport const prices = {\n  tea: 2,\n  cake: 4,\n}\n'
  const one = (file: string, base: string, mine: string, theirs: string): ReturnType<typeof joinTexts> => joinTexts({ file, base, mine, theirs })
  same('joins: an entry each in one list, in the order they came', await one('prices.ts', list, list.replace('  cake: 4,\n', '  cake: 4,\n  milk: 1,\n'), list.replace('  cake: 4,\n', '  cake: 4,\n  soup: 6,\n')), { ok: true, text: list.replace('  cake: 4,\n', '  cake: 4,\n  milk: 1,\n  soup: 6,\n') })
  same('joins: the same name with another value on each side is a contradiction', (await one('prices.ts', list, list.replace('  cake: 4,\n', '  cake: 4,\n  milk: 1,\n'), list.replace('  cake: 4,\n', '  cake: 4,\n  milk: 3,\n'))).ok, false)
  same('joins: both changed one value, or one deleted what the other changed: left as it is', [(await one('prices.ts', list, list.replace('tea: 2', 'tea: 3'), list.replace('tea: 2', 'tea: 5'))).ok, (await one('prices.ts', list, list.replace('  tea: 2,\n', ''), list.replace('tea: 2', 'tea: 5'))).ok], [false, false])
  const lock = '{\n  "a": 1\n}\n'
  same('joins: lock files are not joined line by line', await Promise.all(['package-lock.json', 'web/pnpm-lock.yaml', 'yarn.lock', 'Cargo.lock', 'poetry.lock'].map(async (f) => (await one(f, lock, lock.replace('1\n', '1,\n  "b": 1\n'), lock.replace('1\n', '1,\n  "c": 1\n'))).ok)), [false, false, false, false, false])
  same('joins: a kind it cannot read afterwards is left alone', (await one('notes.xyz', 'a\n', 'a\nb\n', 'a\nc\n')).ok, false)
  same('joins: a file that does not read as what it is afterwards is left alone', (await one('a.json', '{\n  "a": [\n    1\n  ]\n}\n', '{\n  "a": [\n    1,\n    2\n  ]\n\n', '{\n  "a": [\n    1,\n    3\n  ]\n}\n')).ok, false)

  // Any two changes: whatever is joined has every row either side put in, and every row neither took out.
  let seed = 7
  const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n) }
  let joined = 0
  const lost: string[] = []
  for (let n = 0; n < 600; n++) {
    const css = n % 2
    const base = Array.from({ length: 6 + rnd(6) }, (_, i) => (css ? `.r${i} { top: ${i}px; }` : `  key${i}: ${i},`))
    const change = (who: string): string[] => {
      const rows = [...base]
      for (let k = 0; k <= rnd(3); k++) {
        const at = rnd(rows.length)
        const fresh = css ? `.${who}${n}x${k} { left: ${rnd(90)}px; }` : `  ${who}${k}: ${rnd(90)},`
        if (rnd(4)) rows.splice(at, 0, fresh)
        else if (rnd(2)) rows.splice(at, 1)
        else rows[at] = css ? rows[at].replace(/\d+px/, `${rnd(900)}px`) : rows[at].replace(/: \d+/, `: ${rnd(900)}`)
      }
      return rows
    }
    const mine = change('m'), theirs = change('t')
    const wrap = (rows: string[]): string => (css ? `${rows.join('\n')}\n` : `export const all = {\n${rows.join('\n')}\n}\n`)
    const r = await one(css ? 'all.css' : 'all.ts', wrap(base), wrap(mine), wrap(theirs))
    if (!r.ok) continue
    joined++
    const have = new Set(plainRows(r.text).map(bare))
    const want = [...mine.filter((l) => !base.includes(l)), ...theirs.filter((l) => !base.includes(l)), ...base.filter((l) => mine.includes(l) && theirs.includes(l))]
    const gone = want.filter((l) => !have.has(bare(l)))
    if (gone.length) lost.push(`${n}: ${gone.join(' / ')}`)
  }
  check(`joins: 600 pairs of changes by chance: ${joined} joined, nothing of either side lost`, joined > 100 && !lost.length, lost.slice(0, 3).join(' | '))

  // Best of a few: another program at work must not decide this.
  const long = (kind: string): [string, string, string] => {
    const rows = Array.from({ length: 5_000 }, (_, i) => (kind === 'json' ? `  "key${i}": "value ${i}"${i < 4_999 ? ',' : ''}` : kind === 'css' ? `.r${i} { top: ${i}px; }` : `export const v${i} = make(${i}, "part ${i % 97}")`))
    const all = (r: string[]): string => (kind === 'json' ? `{\n${r.join('\n')}\n}\n` : `${r.join('\n')}\n`)
    const put = (at: number, name: string): string[] => rows.toSpliced(at, 0, kind === 'json' ? `  "${name}": "new",` : kind === 'css' ? `.${name} { top: 1px; }` : `export const ${name} = make(1, "new")`)
    return [all(rows), all(put(2_500, 'mine')), all(put(2_500, 'theirs'))]
  }
  const took: Record<string, number> = {}
  for (const kind of ['ts', 'json', 'css']) {
    const [b, m, t] = long(kind)
    took[kind] = Infinity
    for (let k = 0; k < 6; k++) {
      const from = performance.now()
      const r = await one(`long.${kind}`, b, m, t)
      took[kind] = Math.min(took[kind], Math.round(performance.now() - from))
      if (!r.ok) took[kind] = Infinity
    }
  }
  check(`joins: a file of 5,000 lines in under 100 ms (${JSON.stringify(took)})`, Object.values(took).every((ms) => ms < 100), JSON.stringify(took))

  same('joins: one sentence', [joinedWords(['src/prices.ts']), joinedWords(['a/x.ts', 'y.css']), joinedWords(['a', 'b', 'c'])], ['Two changes in prices.ts were joined.', 'Two changes each in x.ts and y.css were joined.', 'Two changes each in 3 files were joined.'])
  const line = { moments: [{ id: 'm1', kind: 'joined', at: 1_000 }, { id: 'm2', kind: 'asked', at: 9_000 }, { id: 'm3', kind: 'joined', at: 60_000 }] } as unknown as Timeline
  const files = [{ file: 'prices.ts', mine: '', theirs: '' }]
  same('joins: the sentence stands at the moment the work came in', withJoins(line, [{ id: 'b1', at: 58_000, words: '', files }]).moments.map((m) => m.both), [undefined, undefined, { id: 'b1', words: 'Two changes in prices.ts were joined.' }])
}

// ───── places ─────
let root = ''
const hubs = new Set<Hub>()
const git = (cwd: string, ...a: string[]): string => execFileSync('git', ['-c', 'user.name=Demo', '-c', 'user.email=demo@localhost', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const read = (...p: string[]): string => fs.readFileSync(path.join(...p), 'utf8').replace(/\r/g, '')
const has = (...p: string[]): boolean => fs.existsSync(path.join(...p))
const PRICES = 'export const prices = {\n  tea: 2,\n  cake: 4,\n}\n'
const add = (name: string, value: number, to = PRICES): string => to.replace('  cake: 4,\n', `  cake: 4,\n  ${name}: ${value},\n`)

function shop(name: string, withGit = true): string {
  const at = path.join(root, name)
  fs.mkdirSync(at, { recursive: true })
  fs.writeFileSync(path.join(at, 'prices.ts'), PRICES)
  fs.writeFileSync(path.join(at, 'notes.txt'), 'mine\n')
  fs.writeFileSync(path.join(at, 'package-lock.json'), '{\n  "tea": 1\n}\n')
  if (withGit) {
    git(at, 'init', '-q', '-b', 'main')
    git(at, 'config', 'core.autocrlf', 'false')
    git(at, 'config', 'user.name', 'Demo')
    git(at, 'config', 'user.email', 'demo@localhost')
    git(at, 'add', '.')
    git(at, 'commit', '-qm', 'The shop')
  }
  return at
}

const programs = new Map<string, Fake>()
class Fake implements AgentRuntime {
  readonly host: RuntimeHost
  heard: string[]
  gone = false
  constructor(readonly s: AgentSession, private does: (s: AgentSession, text: string, me: Fake) => string | null) {
    this.host = s.runtimeHost()
    this.heard = programs.get(s.key)?.heard ?? []
    programs.set(s.key, this)
  }
  say(ev: RuntimeEvent): void { if (!this.gone) this.host.emit(ev) }
  send(i: { text: string }): void {
    this.heard.push(i.text)
    this.say({ type: 'session', sessionId: 'demo' })
    setTimeout(() => { const r = this.does(this.s, i.text, this); if (r !== null) this.finish(r) }, 5)
  }
  finish(text: string): void { this.say({ type: 'turn-end', status: 'done', resultText: text, durationMs: 1 }) }
  async interrupt(): Promise<void> { this.say({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) }
  async setPermission(): Promise<void> {}
  dispose(): void { this.gone = true }
}
async function start(name: string, does: (s: AgentSession, text: string, me: Fake) => string | null): Promise<Hub> {
  const hub = new Hub({ dataDir: path.join(root, `${name}-data`), version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {}, engine: true })
  hubs.add(hub)
  hub.buildRuntime = (s: AgentSession) => new Fake(s, does)
  await hub.start()
  for (const a of await hub.accounts.discover()) if (a.signedIn) hub.accounts.add({ name: a.suggestedName, provider: a.provider, configDir: a.configDir })
  await hub.accounts.refresh()
  hub.updateSettings({ smartTitles: false, worktreeRoot: path.join(root, `${name}-copies`) })
  return hub
}
const matesOf = (hub: Hub, chat: Chat): Account[] => hub.accounts.accounts.filter((a) => a.enabled && a.id !== hub['lead'](chat)!.id && a.provider !== 'gemini' && a.provider !== 'operator' && a.provider !== 'grok')

export default async function joins10(c: Ctx, only = ''): Promise<void> {
  root = path.join(fs.realpathSync.native(os.tmpdir()), `ensemble-auto-joins10-${process.pid}-${only || 'all'}`)
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  fs.mkdirSync(root, { recursive: true })
  const waits = Join.waitMs
  try {
    if (!only || only === 'copies') { await copies(c); await meanwhile(c) }
    if (!only || only === 'job') await parts(c, true)
    if (!only || only === 'plain') await parts(c, false)
    if (!only || only === 'two') await two(c)
  } finally {
    Join.waitMs = waits
    forgetGit()
    for (const h of hubs) await h.dispose().catch(() => undefined)
    hubs.clear()
    try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }) } catch { /* the next run takes it away */ }
  }
}

/** Does something at the very moment a joined state is being written down: after it was worked out, before it is taken in. */
async function whileJoining<T>(work: Promise<T>, does: () => void): Promise<{ r: T; hit: boolean }> {
  const there = (): string[] => fs.readdirSync(os.tmpdir()).filter((n) => /^ensemble-join-[0-9a-f-]{36}$/.test(n))
  const before = new Set(there())
  let over = false
  let hit = false
  const end = work.finally(() => { over = true })
  while (!over && !hit) { if (there().some((n) => !before.has(n))) { hit = true; does() } else await new Promise((r) => setImmediate(r)) }
  return { r: await end, hit }
}

/** Somebody saves something in the branch in the middle of it, or has a merge of their own open. */
async function meanwhile(c: Ctx): Promise<void> {
  const { check, same } = c
  const both = (text: string): boolean => /milk: 1/.test(text) && /soup: 6/.test(text)
  const begin = async (name: string): Promise<{ repo: string; wt: Awaited<ReturnType<typeof createWorktree>> }> => {
    const repo = shop(name)
    const wt = await createWorktree({ cwd: repo, taskId: name, title: name, root: path.join(root, 'copies-of') })
    fs.writeFileSync(path.join(wt.path, 'prices.ts'), add('soup', 6))
    git(wt.path, 'commit', '-qam', 'There')
    fs.writeFileSync(path.join(repo, 'prices.ts'), add('milk', 1))
    git(repo, 'commit', '-qam', 'Here')
    return { repo, wt }
  }
  const a = await begin('meanwhile-open')
  const one = await whileJoining(mergeWorktree(a.wt, 'Work'), () => { fs.writeFileSync(path.join(a.repo, 'notes.txt'), 'mine, and more\n'); git(a.repo, 'commit', '-qam', 'In between') })
  same('joins: what somebody saves in the middle of it stays, on the disk and in Git, and both changes are in',
    [one.hit, one.r.ok, read(a.repo, 'notes.txt'), git(a.repo, 'show', 'main:notes.txt'), both(read(a.repo, 'prices.ts')), git(a.repo, 'status', '--porcelain')], [true, true, 'mine, and more\n', 'mine, and more', true, ''])

  const b = await begin('meanwhile-away')
  fs.writeFileSync(path.join(b.repo, 'notes.txt'), 'mine, and more\n')
  git(b.repo, 'commit', '-qam', 'In between')
  const later = git(b.repo, 'rev-parse', 'HEAD')
  git(b.repo, 'reset', '-q', '--hard', 'HEAD~1')
  git(b.repo, 'checkout', '-qb', 'aside')
  const two = await whileJoining(mergeWorktree(b.wt, 'Work'), () => git(b.repo, 'update-ref', 'refs/heads/main', later))
  same('joins: the same in a branch nobody has open', [two.hit, two.r.ok, git(b.repo, 'show', 'main:notes.txt'), both(git(b.repo, 'show', 'main:prices.ts'))], [true, true, 'mine, and more', true])

  const d = await begin('meanwhile-late')
  const m = await met(d.repo, 'main', d.wt.branch)
  fs.writeFileSync(path.join(d.wt.path, 'notes.txt'), 'the last word\n')
  git(d.wt.path, 'commit', '-qam', 'One more there')
  if (m?.is === 'joined') await asOne(d.repo, [], m, 'Work')
  check('joins: a change that came too late counts as not brought in yet, and is not lost', m?.is === 'joined' && git(d.repo, 'rev-list', '--count', `main..${d.wt.branch}`) === '1' && read(d.repo, 'notes.txt') === 'mine\n')

  // Keys the person keeps where Git does not look, and an agent's file of the same name.
  for (const [name, joined, saved] of [['hidden-joined', true, true], ['hidden-plain', false, true], ['hidden-unsaved', false, false]] as const) {
    const h = joined ? await begin(name) : await (async () => { const repo = shop(name); return { repo, wt: await createWorktree({ cwd: repo, taskId: name, title: name, root: path.join(root, 'copies-of') }) } })()
    fs.writeFileSync(path.join(h.repo, '.gitignore'), 'config.local.json\nown/\n')
    if (saved) { git(h.repo, 'add', '.gitignore'); git(h.repo, 'commit', '-qm', 'Not for Git') }
    fs.writeFileSync(path.join(h.repo, 'config.local.json'), 'my keys')
    fs.mkdirSync(path.join(h.repo, 'own'))
    fs.writeFileSync(path.join(h.repo, 'own', 'notes.md'), 'my notes')
    fs.writeFileSync(path.join(h.wt.path, 'config.local.json'), 'theirs')
    fs.writeFileSync(path.join(h.wt.path, 'own'), 'a file where the folder is')
    git(h.wt.path, 'add', '-A')
    git(h.wt.path, 'commit', '-qm', 'Settings')
    const before = git(h.repo, 'rev-parse', 'HEAD')
    const r = await mergeWorktree(h.wt, 'Work')
    check(`joins: a file of the person's that Git ignores is not written over (${name})`, !r.ok && /config\.local\.json/.test(r.error) && /own\/notes\.md/.test(r.error) && read(h.repo, 'config.local.json') === 'my keys' && read(h.repo, 'own', 'notes.md') === 'my notes' && git(h.repo, 'rev-parse', 'HEAD') === before, JSON.stringify(r))
    fs.renameSync(path.join(h.repo, 'config.local.json'), path.join(h.repo, 'mine.json'))
    fs.renameSync(path.join(h.repo, 'own'), path.join(h.repo, 'my-own'))
    const again = await mergeWorktree(h.wt, 'Work')
    check(`joins: and once it has another name the work comes in (${name})`, again.ok && read(h.repo, 'config.local.json') === 'theirs' && read(h.repo, 'mine.json') === 'my keys', JSON.stringify(again))
  }

  // A project that puts unsaved work aside by itself before a merge.
  const u = await begin('stashes')
  git(u.repo, 'config', 'merge.autoStash', 'true')
  fs.writeFileSync(path.join(u.repo, 'prices.ts'), add('salt', 9))
  const kept = await mergeWorktree(u.wt, 'Work')
  check('joins: unsaved work is not put aside behind the person', !kept.ok && read(u.repo, 'prices.ts') === add('salt', 9) && git(u.repo, 'stash', 'list') === '', JSON.stringify(kept))

  // Only the letters of a name changed: that is no file in the way.
  const l = await begin('letters')
  git(l.wt.path, 'mv', 'notes.txt', 'Notes.txt')
  git(l.wt.path, 'commit', '-qm', 'A capital letter')
  const letters = await mergeWorktree(l.wt, 'Work')
  check('joins: a name that only changed its letters is no clash', letters.ok && git(l.repo, 'ls-files').split('\n').includes('Notes.txt'), JSON.stringify(letters))

  const e = await begin('meanwhile-own')
  git(e.repo, 'checkout', '-qb', 'aside')
  fs.writeFileSync(path.join(e.repo, 'notes.txt'), 'one way\n')
  git(e.repo, 'commit', '-qam', 'One way')
  git(e.repo, 'checkout', '-q', 'main')
  fs.writeFileSync(path.join(e.repo, 'notes.txt'), 'another way\n')
  git(e.repo, 'commit', '-qam', 'Another way')
  try { git(e.repo, 'merge', 'aside') } catch { /* a clash, on purpose */ }
  fs.writeFileSync(path.join(e.repo, 'notes.txt'), 'half done by hand\n')
  const r = await mergeWorktree(e.wt, 'Work')
  check('joins: a merge the person has open themselves is not called off', !r.ok && /middle of a merge/.test(r.error) && read(e.repo, 'notes.txt') === 'half done by hand\n' && has(e.repo, '.git', 'MERGE_HEAD'), JSON.stringify(r))
}

/** A copy that is brought back into a branch that went on meanwhile. */
async function copies(c: Ctx): Promise<void> {
  const { check, same } = c
  const repo = shop('copies')
  let n = 0
  /** A copy in which `there` is done, while `here` is done in the project; then it is brought back. */
  const meet = async (here: () => void, there: (at: string) => void) => {
    const wt = await createWorktree({ cwd: repo, taskId: `t${++n}`, title: `Work ${n}`, root: path.join(root, 'copies-of') })
    there(wt.path)
    git(wt.path, 'add', '-A')
    git(wt.path, 'commit', '-qm', 'There')
    here()
    git(repo, 'add', '-A')
    git(repo, 'commit', '-qm', 'Here')
    return wt
  }
  const set = (at: string, file: string, text: string): void => fs.writeFileSync(path.join(at, file), text)

  const a = await meet(() => set(repo, 'prices.ts', add('milk', 1)), (at) => set(at, 'prices.ts', add('soup', 6)))
  same('joins: an entry each in one place is no clash any more', await conflictsOf(a), [])
  set(repo, 'notes.txt', 'mine, and more\n')
  const r = await mergeWorktree(a, 'Bring it back')
  same('joins: the copy comes back by itself with both in', [r.ok, read(repo, 'prices.ts'), git(repo, 'rev-list', '--parents', '-1', 'HEAD').split(' ').length, git(repo, 'status', '--porcelain')], [true, PRICES.replace('  cake: 4,\n', '  cake: 4,\n  milk: 1,\n  soup: 6,\n'), 3, 'M notes.txt'])
  check('joins: what each of the two did can be looked at', r.ok && r.joined?.length === 1 && r.joined[0].file === 'prices.ts' && /^\+ {2}milk: 1,$/m.test(r.joined[0].mine) && !/soup/.test(r.joined[0].mine) && /^\+ {2}soup: 6,$/m.test(r.joined[0].theirs), JSON.stringify(r))

  const now = read(repo, 'prices.ts')
  const b = await meet(() => set(repo, 'prices.ts', now.replace('tea: 2', 'tea: 3')), (at) => set(at, 'prices.ts', now.replace('tea: 2', 'tea: 5')))
  const no = await mergeWorktree(b, 'Bring it back')
  same('joins: two values for one thing stay a question', [await conflictsOf(b), no.ok, !no.ok && no.conflicts, read(repo, 'prices.ts').includes('tea: 3')], [['prices.ts'], false, ['prices.ts'], true])

  const l = await meet(() => set(repo, 'package-lock.json', '{\n  "tea": 1,\n  "milk": 1\n}\n'), (at) => set(at, 'package-lock.json', '{\n  "tea": 1,\n  "soup": 1\n}\n'))
  same('joins: a lock file stays as today', await conflictsOf(l), ['package-lock.json'])

  // One can be joined, the other not: nothing is joined.
  const p = read(repo, 'prices.ts')
  const both = await meet(() => { set(repo, 'prices.ts', p.replace('  cake: 4,\n', '  cake: 4,\n  rice: 1,\n')); set(repo, 'package-lock.json', '{\n  "a": 1\n}\n') }, (at) => { set(at, 'prices.ts', p.replace('  cake: 4,\n', '  cake: 4,\n  corn: 1,\n')); set(at, 'package-lock.json', '{\n  "b": 1\n}\n') })
  same('joins: all of it or none', [(await conflictsOf(both))?.sort(), read(repo, 'prices.ts').includes('corn')], [['package-lock.json', 'prices.ts'], false])

  const q = read(repo, 'prices.ts')
  const moved = await meet(() => { git(repo, 'mv', 'prices.ts', 'menu.ts'); set(repo, 'menu.ts', q.replace('  tea: 3,\n', '  tea: 3,\n  salt: 1,\n')) }, (at) => set(at, 'prices.ts', q.replace('  tea: 3,\n', '  tea: 3,\n  jam: 2,\n')))
  const m = await mergeWorktree(moved, 'Bring it back')
  same('joins: one renamed the file, the other changed it', [m.ok, has(repo, 'prices.ts'), /salt: 1,\n {2}jam: 2,\n/.test(read(repo, 'menu.ts'))], [true, false, true])

  const t = read(repo, 'menu.ts')
  const own = await meet(() => { set(repo, '.gitattributes', 'menu.ts -merge\n'); set(repo, 'menu.ts', t.replace('  salt: 1,\n', '  salt: 1,\n  oil: 1,\n')) }, (at) => set(at, 'menu.ts', t.replace('  salt: 1,\n', '  salt: 1,\n  egg: 1,\n')))
  same('joins: a project that says how a file is merged is heard', await conflictsOf(own), ['menu.ts'])
  git(repo, 'rm', '-qf', '.gitattributes')
  git(repo, 'commit', '-qm', 'As before')

  // The person has the same file open with changes nobody saved in git.
  set(repo, 'menu.ts', `${read(repo, 'menu.ts')}// my own line\n`)
  const lies = await mergeWorktree(own, 'Bring it back')
  same('joins: what the person has not saved in git is not run over', [lies.ok, /changes of its own/.test(lies.ok ? '' : lies.error), read(repo, 'menu.ts').endsWith('// my own line\n')], [false, true, true])
  git(repo, 'checkout', '--', 'menu.ts')
  git(repo, 'checkout', '-q', '-b', 'elsewhere')
  const ref = await mergeWorktree(own, 'Bring it back')
  same('joins: also into a branch nobody has open', [ref.ok && ref.how, /oil: 1,\n {2}egg: 1,\n/.test(git(repo, 'show', 'main:menu.ts')), /egg/.test(read(repo, 'menu.ts'))], ['ref', true, false])
}

/** Two parts of a job add to the same list. No agent is asked, and one line says so. */
async function parts(c: Ctx, withGit: boolean): Promise<void> {
  const { check, same } = c
  const say = withGit ? 'joins' : 'joins: no git'
  const name = withGit ? 'job' : 'plain'
  const repo = shop(name, withGit)
  const at = new Set<string>()
  let most = 0
  const back: string[] = []
  let hub!: Hub
  hub = await start(name, (s, text, me) => {
    const t = s.currentTaskId ? hub['findTask'](s.chat.id, s.currentTaskId) : undefined
    if (!t?.worktree) return 'Understood.'
    if (/run `git merge|not in the project folder yet/.test(text)) { back.push(text); return 'Outcome: blocked. That was not expected.' }
    at.add(t.id)
    most = Math.max(most, at.size)
    const file = path.join(t.worktree.path, 'prices.ts')
    fs.writeFileSync(file, add(/milk/.test(t.title) ? 'milk' : 'soup', 7, fs.readFileSync(file, 'utf8')))
    // Neither is done before both began.
    const wait = setInterval(() => { if (most < 2) return; clearInterval(wait); me.finish('Outcome: done. It is in the list.') }, 20)
    return null
  })
  Join.waitMs = 150
  ;(hub.engine.runs as unknown as { computer: { agents(): number } }).computer.agents = () => 8
  const chat = hub.createChat({ cwd: repo, title: 'Northwind shop' })
  const lead = hub['lead'](chat)!
  const mates = matesOf(hub, chat)
  for (const [i, what] of ['milk', 'soup'].entries()) hub['assign'](chat, lead, { to: mates[i].name, title: `Build the ${what}`, brief: `Add ${what} to the code of the list.`, ...(withGit ? { worktree: true } : {}) })
  const job = (): NonNullable<ReturnType<typeof hub.engine.jobOf>> => hub.engine.jobs.lastOf(chat.id)!
  await c.until(`${say}: both parts are in`, () => (job()?.parts || []).filter((p) => p.state === 'joined').length === 2, 60_000).catch((e: Error) => { throw new Error(`${e.message} ${JSON.stringify([back, hub.tasksOf(chat.id).map((t) => [t.id, t.status]), job()?.parts, job()?.log])}`) })
  const text = withGit ? git(repo, 'show', `${job().result!.branch}:prices.ts`) : read(repo, 'prices.ts')
  same(`${say}: two parts that add to one list are both in, and nobody was asked`, [/ {2}milk: 7,\n/.test(text), / {2}soup: 7,\n/.test(text), back.length], [true, true, 0])
  const rows = (): { text: string; look?: string }[] => (job().log || []).filter((l) => /were joined/.test(l.text))
  await c.until(`${say}: it is said`, () => rows().length > 0, 10_000).catch(() => undefined)
  same(`${say}: one quiet line in the job’s report`, rows().map((l) => l.text), ['Two changes in prices.ts were joined.'])
  const kept = joinsOf(path.join(root, `${name}-data`), chat.id)
  check(`${say}: with what each of the two did, to look at`, kept.length === 1 && kept[0].id === rows()[0]?.look && /\+ {2}(milk|soup): 7/.test(kept[0].files[0].mine) && /\+ {2}(milk|soup): 7/.test(kept[0].files[0].theirs), JSON.stringify(kept).slice(0, 400))

  if (withGit) {
    // The person went on in the same list and saved it in git.
    fs.writeFileSync(path.join(repo, 'prices.ts'), add('bread', 3))
    git(repo, 'commit', '-qam', 'Bread')
    await c.until('all is quiet', () => ![...hub['sessions'].values()].some((s) => s.busy), 20_000)
    const yes = await hub.engine.api.jobTake(job().id)
    const now = read(repo, 'prices.ts')
    same('joins: "Take it" joins it with what the person added meanwhile', [yes.ok || yes, ['bread', 'milk', 'soup', 'tea', 'cake'].every((w) => now.includes(`  ${w}: `)), git(repo, 'status', '--porcelain')], [true, true, ''])
  }
  await c.pause(1_500)
  await hub.undo.settled()
  const line = await hub.timeLine(chat.id)
  check(`${say}: the line of time says it at the moment the work came in`, line.moments.some((m) => m.both?.words === 'Two changes in prices.ts were joined.' && joinsOf(path.join(root, `${name}-data`), chat.id).some((j) => j.id === m.both!.id)), JSON.stringify([line.moments.map((m) => [m.kind, m.title, m.at, m.both]), kept.map((k) => k.at)]))
  await hub.dispose()
  hubs.delete(hub)
}

/** Two people on two computers add to the same list. */
async function two(c: Ctx): Promise<void> {
  const { check, same } = c
  const w = await world(c, 'joins')
  try {
    const { kerim, ana } = await pair(c, w)
    kerim.write('src/prices.ts', PRICES)
    await kerim.hub.duo.calls.share(kerim.chat.id, { title: 'The list' })
    await kerim.sync()
    await ana.sync()
    await ana.hub.duo.calls.take(ana.chat.id, ana.piece('The list').id)
    await ana.sync()
    await kerim.sync()
    kerim.write('src/prices.ts', add('milk', 1))
    ana.write('src/prices.ts', add('soup', 6))
    await kerim.hub.duo.calls.share(kerim.chat.id, { title: 'Milk' })
    await kerim.sync()
    await ana.sync()
    same('joins: two people added to one list: the piece fits', ana.piece('Milk').state, 'fits')
    const took = await ana.hub.duo.calls.take(ana.chat.id, ana.piece('Milk').id)
    const now = ana.read('src/prices.ts')!
    same('joins: taken, both are in, and it is said once in a quiet line', [took.ok, /milk: 1/.test(now), /soup: 6/.test(now), ana.said(/Two changes in prices\.ts were joined\./)], [true, true, true, true])
    check('joins: and what each did is kept to look at', joinsOf(ana.dataDir, ana.chat.id)[0]?.files[0].file === 'src/prices.ts')

    await ana.sync()
    kerim.write('src/prices.ts', kerim.read('src/prices.ts')!.replace('tea: 2', 'tea: 3'))
    ana.write('src/prices.ts', now.replace('tea: 2', 'tea: 5'))
    await kerim.hub.duo.calls.share(kerim.chat.id, { title: 'Tea' })
    await kerim.sync()
    await ana.sync()
    same('joins: two prices for one thing stay a question between the two', ana.piece('Tea').state, 'clash')
  } finally {
    await w.close()
  }
}
