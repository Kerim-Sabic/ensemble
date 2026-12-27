// Nothing in a removed copy is judged any more: files git has are deleted, everything else is set aside for 30 days and
// comes back where it was. The letters are the findings of the second review of 22 December 2026.
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { WorkCopies, type CopiesHost } from '../../src/main/copies'
import { folderKey, inspect, decide, repositories, type Known, type TaskNote } from '../../src/main/worktree-clean'
import { WRITING } from '../../src/main/set-aside'
import { createWorktree, mergeWorktree } from '../../src/main/worktrees'
import { cleanDays, dayWords, heldWords, type RemovedCopy } from '../../src/shared/work-copies'
import type { TaskWorktree } from '../../src/shared/types'
import type { Ctx } from './ctx'
import { install } from './cleanup81-loss'

const DAY = 86_400_000
const win = process.platform === 'win32'
const env = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_(?!CEILING)/.test(k)))
export const sh = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=Check', '-c', 'user.email=check@localhost', '-c', 'core.longpaths=true', ...args], { cwd, windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: env() }).trim()
export const put = (dir: string, rel: string, text: string | Buffer): string => {
  const at = path.join(dir, rel)
  fs.mkdirSync(path.dirname(at), { recursive: true })
  fs.writeFileSync(at, text)
  return at
}
const link = (target: string, at: string): void => {
  fs.mkdirSync(path.dirname(at), { recursive: true })
  fs.symlinkSync(target, at, win ? 'junction' : 'dir')
}
const attrib = (...args: string[]): string => (win ? execFileSync('attrib.exe', args, { windowsHide: true, encoding: 'utf8' }) : '')
const HOLD = '.ensemble-set-aside'

/** A project as git for Windows makes one: line endings are changed on the way in and out. */
export function project(root: string, name: string, crlf = false): string {
  const dir = path.join(root, name)
  fs.mkdirSync(dir, { recursive: true })
  sh(dir, 'init', '-q', '-b', 'main')
  sh(dir, 'config', 'core.autocrlf', String(crlf))
  put(dir, 'package.json', '{"name":"shop"}\n')
  put(dir, 'src/app.js', 'export const price = 10\nexport const name = "shop"\n')
  put(dir, 'src/deep/er/Ünï çode ž.txt', 'names\n')
  put(dir, 'empty.txt', '')
  put(dir, 'art/logo.bin', Buffer.from(Array.from({ length: 70_000 }, (_, i) => (i * 31) % 256)))
  put(dir, 'art/big.bin', Buffer.alloc(1_300_000, 'ab\r\ncd\n'))
  put(dir, 'notes.md', 'one\ntwo\n')
  put(dir, 'tools/run.txt', 'run\n')
  put(dir, '.gitignore', 'node_modules\nout/\ndist/\n.cache/\n.env\nnotes/\n')
  sh(dir, 'add', '-A')
  sh(dir, 'commit', '-q', '-m', 'start')
  return dir
}

/** Every file, folder and link below a folder: bytes, times of what git does not have, marks and hidden notes. */
export function picture(dir: string, tracked: Set<string>, noted: string[]): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (at: string, rel: string): void => {
    for (const d of fs.readdirSync(at, { withFileTypes: true })) {
      const r = rel ? `${rel}/${d.name}` : d.name
      if (r === '.git') continue
      const p = path.join(at, d.name)
      if (d.isSymbolicLink()) out[r] = `link to ${fs.readlinkSync(p)}`
      else if (d.isDirectory()) {
        out[r] = 'folder'
        walk(p, r)
      } else {
        const s = fs.statSync(p)
        out[r] = `${createHash('sha256').update(fs.readFileSync(p)).digest('hex')} ${s.size} ${(s.mode & 0o777).toString(8)}${tracked.has(r) ? '' : ` ${s.mtimeMs}`}`
      }
    }
  }
  walk(dir, '')
  if (win) for (const n of noted) out[`note ${n}`] = fs.existsSync(path.join(dir, n)) ? fs.readFileSync(path.join(dir, n), 'utf8') : 'missing'
  return out
}
export const differences = (a: Record<string, string>, b: Record<string, string>): string[] => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).map((k) => `${k}: ${a[k] ?? 'not there'} / ${b[k] ?? 'not there'}`)

export type Made = { at: string; branch: string; wt: TaskWorktree; sha: string }

export function yard(prefix: string) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)))
  let n = 0
  const copy = async (from: string, id = `t${++n}`): Promise<Made> => {
    const wt = await createWorktree({ cwd: from, taskId: id, title: 'Raise the price' })
    // As an agent writes: line feeds alone, whatever the project's setting makes of them.
    put(wt.path, 'src/app.js', `export const price = '${id} ${++n}'\nexport const name = "shop"\n`)
    sh(wt.path, 'commit', '-q', '-am', `work ${n}`)
    return { at: wt.path, branch: wt.branch, wt, sha: sh(wt.path, 'rev-parse', 'HEAD') }
  }
  const note = (a: Made, status = 'failed', over: Partial<TaskNote> = {}): TaskNote => ({ chatId: 'c1', taskId: path.basename(a.at), title: 'Raise the price', status, parallel: false, recovering: false, worktree: a.wt, ...over })
  const app = (name: string, p: string, tasks: () => TaskNote[], over: Partial<CopiesHost> = {}): WorkCopies => {
    const w = new WorkCopies({ dataDir: path.join(root, name), demo: false, folders: () => [p], known: () => ({ tasks: tasks(), uses: [] }), days: () => 7, busy: () => false, changed: () => undefined, toast: () => undefined, onRemoved: () => undefined, onBack: () => undefined, ...over })
    w.now = () => Date.now() + 20 * DAY
    return w
  }
  const clear = (): void => {
    try {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    } catch {
      /* a temp folder the run clears */
    }
  }
  return { root, copy, note, app, clear }
}

/** One of everything a copy can hold that git does not have. */
export function furnish(at: string, root: string): string[] {
  const shared = path.join(root, 'shared')
  if (!fs.existsSync(shared)) put(shared, 'left-pad/index.js', 'module.exports = 1\n')
  install(at, Object.fromEntries(Array.from({ length: 40 }, (_, i) => [i % 4 ? `package-${i}` : `@acme/part-${i}`, { 'index.js': `module.exports = ${i}\n`, 'dist/x.css': 'a{}', 'README.md': '#' }])))
  put(at, 'node_modules/package-1/index.js', 'module.exports = "patched by hand"\n')
  put(at, 'node_modules/my-engine/index.js', 'a private package that is only here')
  link(shared, path.join(at, 'node_modules/linked'))
  link(path.join(at, 'node_modules/package-2'), path.join(at, 'node_modules/package-3/node_modules/package-2'))
  link(path.join(root, 'not-there'), path.join(at, 'out/nowhere'))
  put(at, 'out/repair-orders.js', '// written by hand\n')
  put(at, 'dist/print.css', '/* mine */')
  put(at, 'out/level1.map', 'a drawn map')
  put(at, '.cache/customers.js', 'x')
  put(at, '.env', 'KEY=only here')
  put(at, 'notes/Thumbs.db', 'my own database')
  put(at, 'src/out/journal.cjs', 'mine, beside files git has')
  put(at, `dist/${Array.from({ length: 14 }, (_, i) => `a-rather-long-folder-name-${i}`).join('/')}/index.js`, 'far')
  fs.mkdirSync(path.join(at, 'out/plan/week-1'), { recursive: true })
  fs.linkSync(put(root, `store-${path.basename(at)}.js`, 'one file, two names'), path.join(at, 'node_modules/package-5/store.js'))
  fs.chmodSync(path.join(at, 'node_modules/package-6/index.js'), 0o444)
  fs.chmodSync(path.join(at, 'tools/run.txt'), 0o444)
  if (!win) return []
  fs.writeFileSync(`${at}:todo`, 'on the folder itself')
  fs.writeFileSync(path.join(at, 'notes.md') + ':todo', 'beside a file git has')
  fs.writeFileSync(path.join(at, 'src/deep') + ':todo', 'beside a folder git has')
  fs.writeFileSync(path.join(at, 'out/repair-orders.js') + ':Zone.Identifier', 'my own text')
  attrib('+h', path.join(at, 'art/logo.bin'))
  attrib('+h', '+s', path.join(at, 'node_modules/my-engine'))
  attrib('+h', path.join(at, '.env'))
  return ['../' + path.basename(at) + ':todo', 'notes.md:todo', 'src/deep:todo', 'out/repair-orders.js:Zone.Identifier']
}
const marks = (at: string): string => ['art/logo.bin', 'node_modules/my-engine', '.env', 'src/app.js', 'art'].map((f) => attrib(path.join(at, f)).slice(0, 13)).join('|')
export const listed = (at: string): Set<string> => new Set(sh(at, 'ls-files', '-z').split('\0'))

export async function roundTrips(c: Ctx): Promise<void> {
  const { check, same } = c
  const { root, copy, note, app, clear } = yard('ensemble-round81-')
  try {
    // ───── the whole way there and back, three times: cleaned up, merged, discarded ─────
    for (const [how, crlf] of [['cleaned up', true], ['merged', false], ['discarded', false]] as const) {
      const p = project(path.join(root, how.replace(' ', '-')), 'shop', crlf)
      const a = await copy(p)
      const noted = furnish(a.at, root)
      const status = (): string => sh(a.at, 'status', '--porcelain')
      if (how === 'discarded') {
        put(a.at, 'src/app.js', 'staged\n')
        sh(a.at, 'add', 'src/app.js')
        put(a.at, 'src/app.js', 'and changed again\n')
        put(a.at, 'idea.txt', 'never added')
        fs.rmSync(path.join(a.at, 'empty.txt'))
      }
      const tracked = listed(a.at)
      const was = picture(a.at, tracked, noted)
      const wasMarks = marks(a.at)
      const wasStatus = status()
      const w = app(`app-${how}`, p, () => [note(a)])
      if (how === 'merged') {
        const m = await mergeWorktree(a.wt, 'Merge')
        check(`${how}: the merge itself`, m.ok, JSON.stringify(m))
        await w.settle(a.wt)
      } else if (how === 'discarded') await w.discard(a.wt, (await w.loss(a.wt)).stamp)
      else await w.clean('button')
      const r = w.view().history[0]
      const there = r?.held && fs.existsSync(r.held.dir)
      check(`${how}: the folder is gone and everything git does not have is set aside, in one place of its own`, !fs.existsSync(a.at) && !!there && path.dirname(path.dirname(path.dirname(r.held!.dir))) === path.dirname(p) && !fs.existsSync(path.join(r.held!.dir, '.git')), JSON.stringify(r))
      if (!there) continue
      const held = picture(r.held!.dir, tracked, noted.map((x) => x.replace(/^\.\.\/[^:]+/, `../${path.basename(a.at)}`)))
      const outside = Object.keys(was).filter((k) => was[k] !== 'folder' && !tracked.has(k))
      same(`${how}: not one of ${outside.length} files, links and notes outside git is missing or different there`, outside.filter((k) => held[k] !== was[k]), [])
      const own = Object.keys(held).filter((k) => tracked.has(k)).sort()
      const wanted = [...(crlf ? ['src/app.js'] : []), ...(win ? ['art/logo.bin', 'notes.md'] : []), 'tools/run.txt', ...(how === 'discarded' ? ['src/app.js'] : [])].sort()
      same(`${how}: of the files git has, only those stay that git would not give back exactly (${wanted.length} of ${tracked.size})`, own, wanted)
      check(`${how}: what is freed now and what later is said`, r.bytes > 1_000_000 && r.held!.bytes > 0 && r.held!.items.some((x) => x.name === 'node_modules') && /installed packages \(node_modules, /.test(heldWords(r.held!, 9)) && r.held!.items.some((x) => x.name === '.env'), JSON.stringify([r.bytes, r.held]))
      if (how !== 'cleaned up') sh(p, 'reflog', 'expire', '--expire=now', '--expire-unreachable=now', '--all')
      if (how !== 'cleaned up') sh(p, 'gc', '-q', '--prune=now')
      if (how === 'discarded') check('discarded: the branch went too', sh(p, 'branch', '--list', a.branch) === '')
      const b = await w.back(r.id)
      check(`${how}: Bring back says where it is`, b.ok && b.path === a.at && b.files === 'back' && sh(a.at, 'rev-parse', 'HEAD') === a.sha && sh(a.at, 'symbolic-ref', '--short', 'HEAD') === a.branch, JSON.stringify(b))
      if (!b.ok) continue
      const now = picture(a.at, tracked, noted)
      same(`${how}: every one of ${Object.keys(was).length} files, folders, links and notes is back, byte for byte`, differences(was, now), [])
      same(`${how}: with its marks`, marks(a.at), wasMarks)
      same(`${how}: and git sees the same state as before`, status(), wasStatus)
      check(`${how}: nothing is left behind where it was set aside`, !fs.existsSync(path.dirname(r.held!.dir)) && fs.readFileSync(path.join(path.dirname(p), HOLD, '.gitignore'), 'utf8') === '*\n')
      await w.dispose()
    }

  } finally {
    clear()
  }
}

export async function aside(c: Ctx): Promise<void> {
  const { check, same } = c
  const { root, copy, note, app, clear } = yard('ensemble-aside81-')
  try {
    const shop = project(root, 'shop')
    // ───── a copy with nothing of its own leaves nothing ─────
    {
      const a = await copy(shop)
      const w = app('plain', shop, () => [note(a)])
      await w.clean('button')
      const r = w.view().history[0]
      check('a copy that holds only what git has leaves nothing behind', !fs.existsSync(a.at) && !r.held && r.due === undefined && fs.readdirSync(path.join(root, HOLD)).filter((x) => /^[0-9a-f]/.test(x)).length === 0, JSON.stringify(r))
      await w.dispose()
    }

    // The only thing git does not have is on a folder: in no list of files.
    if (win) for (const [what, make, read] of [
      ['a hidden note on the copy’s own folder', (at) => fs.writeFileSync(`${at}:todo`, 'only here'), (at) => fs.readFileSync(`${at}:todo`, 'utf8')],
      ['a hidden note on a folder git has', (at) => fs.writeFileSync(`${path.join(at, 'src')}:todo`, 'only here'), (at) => fs.readFileSync(`${path.join(at, 'src')}:todo`, 'utf8')],
      ['a hidden note on a folder inside another', (at) => fs.writeFileSync(`${path.join(at, 'src/deep/er')}:todo`, 'only here'), (at) => fs.readFileSync(`${path.join(at, 'src/deep/er')}:todo`, 'utf8')],
      ['a folder somebody hid', (at) => void attrib('+h', path.join(at, 'art')), (at) => (/^\s*H/.test(attrib(path.join(at, 'art'))) ? 'only here' : 'not hidden')],
    ] as [string, (at: string) => void, (at: string) => string][]) {
      const a = await copy(shop)
      make(a.at)
      const w = app(`note-${path.basename(a.at)}`, shop, () => [note(a)])
      const said = await w.clean('button')
      const r = w.view().history[0]
      const held = r?.held?.dir || 'none'
      const b = r ? await w.back(r.id) : { ok: false as const, error: 'not removed' }
      let now = ''
      try {
        now = read(a.at)
      } catch (e) {
        now = (e as Error).message
      }
      check(`F. ${what} is set aside, even when nothing else is, and comes back`, !!r?.held && !fs.existsSync(held) && b.ok && now === 'only here' && sh(a.at, 'status', '--porcelain') === '', JSON.stringify([said, r, b, now]))
      await w.dispose()
    }

    // ───── where ─────
    {
      const p = project(path.join(root, 'nest'), 'shop')
      const wt: TaskWorktree = { ...(await copy(p)).wt }
      const inside = path.join(p, '.trees', 'shop-wt-t90')
      fs.mkdirSync(path.dirname(inside))
      sh(p, 'worktree', 'move', wt.path, inside)
      const a: Made = { at: inside, branch: wt.branch, wt: { ...wt, path: inside }, sha: sh(inside, 'rev-parse', 'HEAD') }
      put(a.at, '.env', 'x')
      const w = app('nest-app', p, () => [note(a)])
      await w.clean('button')
      const r = w.view().history[0]
      check('copies kept inside a project are set aside outside of it, so git and its watchers never see them', !!r?.held && path.dirname(path.dirname(path.dirname(r.held.dir))) === path.join(root, 'nest') && sh(p, 'status', '--porcelain').split('\n').every((l) => !l.includes(HOLD)), JSON.stringify(r?.held))
      await w.dispose()
    }
    {
      // No place to put it: the copy stays.
      const lone = path.join(root, 'taken')
      const p = project(lone, 'shop')
      const a = await copy(p)
      put(a.at, '.env', 'x')
      put(lone, HOLD, 'a file somebody has by that name')
      const w = new WorkCopies({ dataDir: path.join(root, 'nowhere-app'), demo: false, folders: () => [p], known: () => ({ tasks: [note(a)], uses: [] }), days: () => 7, busy: () => false, changed: () => undefined, toast: () => undefined, onRemoved: () => undefined, onBack: () => undefined })
      w.now = () => Date.now() + 20 * DAY
      fs.mkdirSync(path.join(root, 'nowhere-app'), { recursive: true })
      put(path.join(root, 'nowhere-app'), HOLD, 'here too')
      const r = await w.clean('button')
      check('with no place to set anything aside the copy stays, and it is said why', r.removed === 0 && /same drive to set its files aside in/.test(r.skipped[0]?.why || '') && fs.existsSync(path.join(a.at, '.env')) && fs.existsSync(path.join(a.at, 'src/app.js')), JSON.stringify(r))
      await w.dispose()
    }

    // ───── D, E: Merge and Discard in the app ─────
    {
      const { hub } = await c.freshHub('aside81')
      try {
        const p = project(path.join(root, 'review'), 'shop')
        const chat = hub.createChat({ cwd: p, title: 'Prices' })
        const task = async (status = 'done') => {
          const a = await copy(p)
          const id = path.basename(a.at).replace('shop-wt-', '')
          hub['tasksOf'](chat.id).push({ id, chatId: chat.id, title: 'Raise the price', brief: '', from: c.leadId, to: c.leadId, status, createdAt: 1, finishedAt: 1, worktree: a.wt } as never)
          return { ...a, id, task: hub['findTask'](chat.id, id)! }
        }
        const a = await task()
        put(a.at, 'out/repair-orders.js', '// by hand')
        install(a.at, { 'left-pad': { 'index.js': 'patched by hand' } })
        const m = await hub.worktreeMerge(chat.id, a.id)
        const r = hub.copies.view().history.find((x) => x.taskId === a.id)!
        check('D. Merge sets hand-written and patched files aside and says where', m.ok && !fs.existsSync(a.at) && /kept until at least \d+ \w+.*Settings, Work copies/.test(m.aside || '') && fs.readFileSync(path.join(r.held!.dir, 'out/repair-orders.js'), 'utf8') === '// by hand' && fs.readFileSync(path.join(r.held!.dir, 'node_modules/left-pad/index.js'), 'utf8') === 'patched by hand', JSON.stringify(m))
        const b = await task()
        sh(b.at, 'reset', '-q', '--hard', 'main')
        put(b.at, 'out/repair-orders.js', '// by hand')
        const l = (await hub.worktreeLoss(chat.id, b.id))!
        check('E. Discard names a hand-written file in a build folder', l.files.includes('out/repair-orders.js') && l.commits === 0, JSON.stringify(l))
        const d = await hub.worktreeDiscard(chat.id, b.id, l.stamp)
        const rb = hub.copies.view().history.find((x) => x.taskId === b.id)!
        check('E. and sets it aside', d.ok && /kept until/.test(d.aside || '') && fs.existsSync(path.join(rb.held!.dir, 'out/repair-orders.js')) && b.task.worktree!.state === 'discarded', JSON.stringify(d))
        const back = await hub.copies.back(rb.id)
        check('E. a discarded task is open again once it is brought back', back.ok && b.task.worktree!.state === 'active' && !b.task.worktree!.cleanedAt && fs.existsSync(path.join(b.at, 'out/repair-orders.js')), JSON.stringify(back))
        const gone = await task('failed')
        fs.rmSync(gone.at, { recursive: true, force: true })
        const l2 = (await hub.worktreeLoss(chat.id, gone.id))!
        const d2 = await hub.worktreeDiscard(chat.id, gone.id, l2.stamp)
        sh(p, 'reflog', 'expire', '--expire=now', '--expire-unreachable=now', '--all')
        sh(p, 'gc', '-q', '--prune=now')
        const b2 = await hub.copies.back(hub.copies.view().history.find((x) => x.taskId === gone.id)!.id)
        check('E. a discarded task whose folder was gone already can be brought back from its commit', d2.ok && b2.ok && sh(b2.path, 'rev-parse', 'HEAD') === gone.sha, JSON.stringify([d2, b2]))
      } finally {
        await hub.dispose()
      }
    }

    // ───── G ─────
    same('G. any value of the setting but 7, 14 and 30 means never', [undefined, null, false, 0, 'never', '7', NaN, -1, 1, 365, 7, 14, 30].map(cleanDays), [null, null, null, null, null, null, null, null, null, null, 7, 14, 30])

    // ───── H: an old record, and a copy that is newer ─────
    {
      const p = project(path.join(root, 'again'), 'shop')
      const one = await copy(p, 't1')
      const merged = await mergeWorktree(one.wt, 'Merge')
      sh(p, 'worktree', 'remove', '--force', one.at)
      sh(p, 'branch', '-D', one.branch)
      const two = await copy(p, 't1')
      const record = (over: Partial<TaskWorktree>): TaskNote => note(two, 'done', { chatId: 'older', worktree: { ...one.wt, state: 'merged', ...over } })
      const see = async (t: TaskNote) => {
        const [repo] = await repositories([p])
        const k: Known = { tasks: [t], uses: [], days: 7, now: Date.now() + 20 * DAY }
        const r = await inspect(repo.worktrees.find((x) => x.path === two.at)!, repo, k)
        return decide(r.facts, k.days, k.now)
      }
      const s = await see(record({ createdAt: Date.now(), mergeSha: (merged as { sha?: string }).sha }))
      check('H. a newer copy does not go on the word of an older, merged record: its commits are not in that merge', s.verdict === 'ask' && s.code === 'other-copy' && /not found in the merge/.test(s.why), JSON.stringify(s))
      const s2 = await see(record({ createdAt: Date.now() - 3 * DAY }))
      check('H. nor when only the times tell them apart', s2.verdict === 'ask' && s2.code === 'other-copy' && /made later/.test(s2.why), JSON.stringify(s2))
      check('H. its own record still lets it go', (await see(note(two))).verdict === 'safe')
      const w = app('again-app', p, () => [record({ createdAt: Date.now() - 3 * DAY })])
      const r = await w.clean('button')
      check('H. and nothing removes it', r.removed === 0 && fs.existsSync(two.at))
      await w.dispose()
    }

    // ───── J: who else uses its packages ─────
    {
      const p = project(path.join(root, 'links'), 'shop')
      const other = project(path.join(root, 'links'), 'other')
      for (const [what, where, name] of [
        ['another project', path.join(other, 'node_modules'), 'other'], ['a folder four deep in another copy', 'packages/group/part/web/node_modules', 'copy'], ['a package linked by itself', 'node_modules/@acme/left-pad', 'copy'],
      ] as const) {
        const a = await copy(p)
        const b = await copy(p)
        install(a.at, { 'left-pad': { 'index.js': '1' } })
        link(name === 'copy' && where.endsWith('left-pad') ? path.join(a.at, 'node_modules/left-pad') : path.join(a.at, 'node_modules'), name === 'copy' ? path.join(b.at, where) : where)
        const w = app(`links-${name}-${where.length}`, p, () => [note(a), note(b, 'running')], { folders: () => [p, other] })
        const r = await w.clean('button')
        const row = w.view().copies.find((x) => x.path === a.at)
        check(`J. a copy whose packages are used by ${what} stays, and it says by whom`, r.removed === 0 && fs.existsSync(a.at) && row?.code === 'needed' && row.why.includes(name === 'other' ? 'other' : path.basename(b.at)), JSON.stringify(row))
        await w.dispose()
        fs.rmSync(name === 'other' ? where : path.join(b.at, where), { force: true })
        for (const x of [a, b]) sh(p, 'worktree', 'remove', '--force', x.at)
      }
    }

    // ───── K: two removals of one commit ─────
    {
      const p = project(path.join(root, 'marks'), 'shop')
      const a = await copy(p)
      const twin = path.join(root, 'marks', 'shop-wt-t700')
      sh(p, 'worktree', 'add', '-q', '-b', 'task/t700-raise-the-price', twin, a.sha)
      const b: Made = { at: twin, branch: 'task/t700-raise-the-price', sha: a.sha, wt: { ...a.wt, path: twin, branch: 'task/t700-raise-the-price' } }
      let tasks = [note(a)]
      const w = app('marks-app', p, () => tasks)
      await w.clean('button')
      sh(p, 'branch', '-D', a.branch)
      tasks = [note(b)]
      const d = await w.discard(b.wt, (await w.loss(b.wt)).stamp)
      const tidy = (): void => {
        sh(p, 'reflog', 'expire', '--expire=now', '--expire-unreachable=now', '--all')
        sh(p, 'gc', '-q', '--prune=now')
      }
      tidy()
      const rows = w.view().history
      // The discarded one's 30 days pass: only its own mark goes.
      let passed = 0
      w.up = () => os.uptime() * 1000 + passed
      await w.tick()
      passed = 31 * DAY
      await w.tick()
      tidy()
      const back = await w.back(rows.find((x) => x.branch === a.branch)!.id)
      check('K. discarding one copy, and its 30 days passing, leaves the mark of another on the same commit', d.ok && back.ok && sh(back.path, 'rev-parse', 'HEAD') === a.sha, JSON.stringify(back))
      await w.dispose()
    }

    // ───── L: one folder, many spellings ─────
    if (win) {
      const at = path.join(root, 'shop')
      const drive = at[0]
      const rest = at.slice(3)
      const spelt = [`\\\\localhost\\${drive}$\\${rest}`, `\\\\127.0.0.1\\${drive}$\\${rest}`, `\\\\${os.hostname()}\\${drive.toLowerCase()}$\\${rest}`, `//LOCALHOST/${drive}$/${rest.replace(/\\/g, '/')}`, `\\\\?\\UNC\\localhost\\${drive}$\\${rest}`, `\\\\?\\${at}`, `\\\\.\\${at}`, at.toUpperCase()]
      same('L. eight spellings of one folder are one folder', spelt.filter((x) => folderKey(x) !== folderKey(at)), [])
      same('L. a folder on another computer is not', folderKey(`\\\\some-server\\${drive}$\\${rest}`) === folderKey(at), false)
      const a = await copy(shop)
      const see = async (dir: string): Promise<string> => {
        const [repo] = await repositories([shop])
        const r = await inspect(repo.worktrees.find((x) => x.path === a.at)!, repo, { tasks: [note(a)], uses: [{ dir, why: 'the chat “Prices”' }], days: 7, now: Date.now() + 20 * DAY })
        return decide(r.facts, 7, Date.now() + 20 * DAY).code
      }
      same('L. a chat opened on a copy through a network name of this computer holds it, also under a share nobody can place', [await see(`\\\\localhost\\${a.at.replace(':', '$')}`), await see(`\\\\localhost\\${a.at.replace(':', '$')}\\src`), await see('\\\\localhost\\some-share-of-mine\\x'), await see('\\\\some-server\\share\\x')], ['in-use', 'in-use', 'in-use', 'ready'])
    }
  } finally {
    clear()
  }
}

/** The 30 days: never early, only while nobody works, and seen coming. */
export async function days30(c: Ctx): Promise<void> {
  const { check, same } = c
  const { root, copy, note, app, clear } = yard('ensemble-days81-')
  try {
    const p = project(root, 'shop')
    const shared = path.join(root, 'shared')
    put(shared, 'left-pad/index.js', 'module.exports = 1\n')
    let busy = false
    let tasks: TaskNote[] = []
    // A clock that is set, and the time since the computer started, which nobody sets.
    let wall = Date.now()
    let up = 5 * DAY
    const fresh = (name = 'days-app'): WorkCopies => {
      const w = app(name, p, () => tasks, { busy: () => busy, days: () => null })
      w.now = () => wall
      w.up = () => up
      return w
    }
    let w = fresh()
    const away = async (): Promise<RemovedCopy> => {
      const a = await copy(p)
      put(a.at, '.env', 'KEY=only here')
      put(a.at, 'out/big.bin', Buffer.alloc(300_000, 7))
      link(shared, path.join(a.at, 'node_modules'))
      const r = await w.discard(a.wt, (await w.loss(a.wt)).stamp, { title: 'Raise the price' })
      check('set aside for this check', r.ok, JSON.stringify(r))
      return w.view().history[0]
    }
    const there = (r: RemovedCopy): boolean => fs.existsSync(path.join(r.held!.dir, '.env')) && fs.existsSync(path.join(r.held!.dir, 'out/big.bin'))
    const row = (r: RemovedCopy): RemovedCopy => w.view().history.find((x) => x.id === r.id)!
    const run = async (ms: number): Promise<void> => {
      wall += ms
      up += ms
      await w.tick()
    }
    const restart = async (): Promise<void> => {
      await w.dispose()
      w = fresh()
      w['count']()
    }

    const a = await away()
    same('the day it goes is known from the start', dayWords(a.due!, wall), dayWords(wall + 30 * DAY, wall))
    await run(DAY)
    wall += 400 * DAY
    await w.tick()
    check('a clock set 400 days ahead while the app runs deletes nothing', there(a) && row(a).aged! < 1.1 * DAY, String(row(a).aged! / DAY))
    wall -= 400 * DAY
    await w.tick()
    wall -= 900 * DAY
    await w.tick()
    check('nor does one set years back', there(a))
    wall += 900 * DAY
    await restart()
    wall += 400 * DAY
    await w.tick()
    check('nor one set ahead while the app was closed', there(a) && row(a).aged! < 1.1 * DAY, String(row(a).aged! / DAY))
    wall -= 400 * DAY
    await w.tick()
    // The computer was off, and the clock came back wrong: a day of it is believed at most, and is waited for once more.
    up = 60_000
    wall += 400 * DAY
    await restart()
    check('nor one that was wrong after the computer was off', there(a) && row(a).aged! <= 2.1 * DAY && row(a).trusted! === DAY, JSON.stringify(row(a)))
    wall -= 400 * DAY
    up += 60_000
    await w.tick()
    check('and when it is put right, the day it was believed for is taken back', row(a).aged! < 1.1 * DAY, String(row(a).aged! / DAY))
    let days = 1
    while (days < 30) {
      await run(DAY)
      days++
    }
    check('after 30 days of use it is still there, for the day the clock alone had vouched for', there(a) && row(a).aged! >= 29.9 * DAY)
    busy = true
    await run(3 * DAY)
    check('nothing is deleted while anyone works, however late it is', there(a))
    busy = false
    put(a.held!.dir, 'late.txt', 'somebody put this here')
    await run(60_000)
    check('something changed in it: its 30 days start again', there(a) && row(a).aged! < DAY && row(a).due! > wall + 29 * DAY)
    for (let i = 0; i < 29; i++) await run(DAY)
    check('29 days later it is there', there(a))
    await run(1.1 * DAY)
    const r = row(a)
    check('and then it goes, with git’s mark on the discarded commit, and nothing it linked to', !fs.existsSync(path.dirname(a.held!.dir)) && !!r.endedAt && r.held!.goneBy === 'time' && fs.existsSync(path.join(shared, 'left-pad/index.js')) && sh(p, 'for-each-ref', '--format=%(refname)', 'refs/ensemble') === '', JSON.stringify(r))
    // By itself, day after day, with the computer off at night.
    const b = await away()
    let real = 0
    while (there(b) && real < 60) {
      wall += DAY
      real++
      // Started in the morning, used for nine hours.
      wall -= 9 * 3_600_000
      up = 60_000
      await restart()
      wall += 9 * 3_600_000
      up += 9 * 3_600_000
      await w.tick()
    }
    check('with the computer off every night it goes after 31 or 32 days, not before 30', real >= 30 && real <= 32, `${real} days`)

    // ───── Delete now ─────
    {
      const x = await away()
      const y = await away()
      same('what the question names is the largest first', x.held!.items.map((i) => i.name).slice(0, 2), ['out/big.bin', '.env'])
      if (win) {
        const holder = spawn(process.execPath, ['-e', `require('fs').openSync(${JSON.stringify(path.join(y.held!.dir, '.env'))},'r');process.stdout.write('up');setInterval(()=>{},1000)`], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
        await new Promise<void>((done) => holder.stdout!.once('data', () => done()))
        const no = await w.drop([y.id])
        check('one a program has open is left whole, and it is said', no.deleted === 0 && /open/.test(no.left[0]?.why || '') && there(y) && !row(y).held!.goneAt, JSON.stringify(no))
        const ended = new Promise<void>((done) => holder.once('exit', () => done()))
        holder.kill()
        await ended
      }
      const got = await w.drop([x.id, 'not-in-the-list'])
      check('Delete now deletes the one that was chosen, and only that', got.deleted === 1 && got.bytes === x.held!.bytes && !fs.existsSync(path.dirname(x.held!.dir)) && there(y) && fs.existsSync(path.join(shared, 'left-pad/index.js')), JSON.stringify(got))
      const back = await w.back(x.id)
      check('its commit can still be brought back, and it is said that the rest was not there', back.ok && back.files === 'none' && sh(back.path, 'rev-parse', 'HEAD') === x.sha, JSON.stringify(back))
    }

    // ───── closing the app does not wait for a large folder ─────
    {
      const a2 = await copy(p)
      install(a2.at, Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`package-${i}`, Object.fromEntries(Array.from({ length: 20 }, (_x, k) => [`f${k}.js`, 'x']))])))
      const d = await w.discard(a2.wt, (await w.loss(a2.wt)).stamp)
      const x = w.view().history[0]
      let closing: Promise<void> | undefined
      w.between = (s) => {
        if (s === 'dropping') closing = w.dispose()
      }
      await w.drop([x.id])
      await closing
      const rest = `${path.dirname(x.held!.dir)}.gone`
      const left = fs.existsSync(rest)
      w = fresh()
      await w.recover()
      check('closing the app in the middle of deleting stops it at once, and the next start finishes it', d.ok && left && !fs.existsSync(rest) && !!row(x).held!.goneAt && !w.view().trouble, JSON.stringify([left, row(x)]))
    }

    // ───── bringing back meets something else in its place ─────
    {
      const x = await away()
      put(x.path, '.env', 'somebody else’s')
      put(x.path, 'src/app.js', 'somebody else’s')
      const got = await w.back(x.id)
      check('another folder in its place is not written into: it comes back beside it', got.ok && got.path === `${x.path}-2` && fs.readFileSync(path.join(x.path, '.env'), 'utf8') === 'somebody else’s' && fs.readFileSync(path.join(got.path, '.env'), 'utf8') === 'KEY=only here', JSON.stringify(got))
    }

    // ───── the app's own list is lost ─────
    {
      const x = await away()
      await w.dispose()
      fs.rmSync(path.join(root, 'days-app'), { recursive: true, force: true })
      const real = Date.now
      Date.now = () => real() + 3_600_000
      try {
        const other = fresh('another-ensemble')
        await other.look()
        check('another Ensemble leaves it alone', there(x) && !other.view().history.length)
        await other.dispose()
        w = fresh()
        await w.look()
      } finally {
        Date.now = real
      }
      const found = w.view().history.find((r) => r.sha === x.sha)
      check('this one finds it again, and gives it 30 days from now', !!found?.held && there({ ...x, held: found.held }) && found.due! >= wall + 29.9 * DAY, JSON.stringify(w.view().history))
      const got = found && (await w.back(found.id))
      check('and can bring it back', !!got && got.ok && fs.readFileSync(path.join(got.path, '.env'), 'utf8') === 'KEY=only here', JSON.stringify(got))
    }
    await w.dispose()
  } finally {
    clear()
  }
}

/** The app is killed by the system at every new step, and nothing is lost by it. */
export async function killed(c: Ctx): Promise<void> {
  const { check, same } = c
  const { root, copy, note, app, clear } = yard('ensemble-kill81-')
  try {
    const bundle = path.join(root, 'child.mjs')
    const cli = path.join(process.cwd(), 'node_modules/rolldown/bin/cli.mjs')
    execFileSync(process.execPath, [cli, path.join(process.cwd(), 'scripts/checks/cleanup81-child.ts'), '--platform', 'node', '--format', 'esm', '--no-codeSplitting', '--external', 'electron', '--file', bundle], { cwd: process.cwd(), windowsHide: true, stdio: 'pipe' })
    const child = (order: object, name: string): Promise<string> => {
      const file = put(root, `orders/${name}.json`, JSON.stringify(order))
      return new Promise((done) => {
        let out = ''
        const k = spawn(process.execPath, [bundle, file], { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
        k.stdout.on('data', (d) => (out += d))
        k.stderr.on('data', (d) => (/Experimental|trace-warn/.test(String(d)) ? undefined : (out += d)))
        k.on('close', () => done(out.trim()))
      })
    }
    type Kill = [act: 'clean' | 'back' | 'drop' | 'discard', step: string, after?: number]
    const kills: Kill[] = [
      ['clean', 'checked'], ['clean', 'moved'], ['clean', 'verified'], ['clean', 'noted'], ['clean', 'emptying'], ['clean', 'emptied'], ['clean', 'deleted'], ['clean', 'noted', 4], ['clean', 'moved', 60],
      ['back', 'added'], ['back', 'cleared'], ['back', 'returned'], ['back', 'written'], ['back', 'placing'], ['back', 'placing', 3], ['back', 'filled'], ['back', 'added', 6], ['discard', 'noted'], ['discard', 'emptied'], ['drop', 'dropping'], ['drop', 'dropping', 5],
    ]
    let done = 0
    let next = 0
    const lane = async (i: number): Promise<void> => {
      const p = project(path.join(root, `lane-${i}`), 'shop', i % 2 === 0)
      while (next < kills.length) {
        const k = next++
        const [act, step, after] = kills[k]
        const what = `killed at "${step}"${after ? ` and ${after} ms` : ''} while ${{ clean: 'removing', back: 'bringing back', discard: 'discarding', drop: 'deleting what was set aside' }[act]}`
        const a = await copy(p, `t${k + 1}`)
        const noted = furnish(a.at, path.join(root, `lane-${i}`))
        const tracked = listed(a.at)
        const was = picture(a.at, tracked, noted)
        const wasMarks = marks(a.at)
        const name = `kill-${k}`
        const tasks = [note(a)]
        const open = (): WorkCopies => app(name, p, () => tasks)
        let id: string | undefined
        if (act === 'back' || act === 'drop') {
          const w = open()
          await w.clean('button')
          id = w.view().history[0]?.id
          await w.dispose()
        }
        const said = await child({ dataDir: path.join(root, name), project: p, tasks, act, id, step, after }, name)
        const w = open()
        await w.recover()
        const row = w.view().history[0]
        const trouble = w.view().trouble
        if (said === 'killed') done++
        if (act === 'drop') {
          const got = await w.back(row.id)
          check(`${what}: it is finished, nothing half deleted is offered, and the commit comes back`, said === 'killed' && !trouble && !fs.existsSync(path.dirname(row.held!.dir)) && !fs.existsSync(`${path.dirname(row.held!.dir)}.gone`) && got.ok && got.files === 'none' && sh(got.path, 'rev-parse', 'HEAD') === a.sha && fs.existsSync(path.join(root, `lane-${i}`, 'shared/left-pad/index.js')), `${said} ${trouble} ${JSON.stringify(row)} ${JSON.stringify(got)}`)
          await w.dispose()
          continue
        }
        const whole = fs.existsSync(path.join(a.at, '.git'))
        // Not removed at all, back already, or set aside: whichever it is, one press at most brings all of it back.
        const got = whole ? { ok: true as const, path: a.at } : row ? await w.back(row.id) : { ok: false as const, error: 'nothing knows of it' }
        const diff = got.ok ? differences(was, picture(got.path, tracked, noted)) : [JSON.stringify(got)]
        check(`${what}: ${Object.keys(was).length} files, folders, links and notes are there again, byte for byte`, said === 'killed' && !trouble && !diff.length && (!got.ok || (got.path === a.at && marks(a.at) === wasMarks && sh(a.at, 'rev-parse', 'HEAD') === a.sha && sh(a.at, 'status', '--porcelain') === '')), `${said} | ${trouble ?? ''} | ${diff.slice(0, 5).join('; ')} | ${got.ok ? sh(got.path, 'status', '--porcelain').slice(0, 200) : ''}`)
        const again = open()
        check(`${what}: and nothing is left open`, !again['saved'].journals.length, JSON.stringify(again['saved'].journals))
        await again.dispose()
        await w.dispose()
      }
    }
    await Promise.all([0, 1, 2, 3].map(lane))
    same('real kills', done, kills.length)

    // What was ended may still be at home there for a moment, or a scanner is: the next start waits for it instead of giving up.
    {
      const lane = path.join(root, 'lane-held')
      const p = project(lane, 'shop')
      const a = await copy(p, 'held')
      const said = await child({ dataDir: path.join(root, 'kill-held'), project: p, tasks: [note(a)], act: 'clean', step: 'moved' }, 'kill-held')
      const aside = path.join(lane, '.ensemble-set-aside')
      const held = path.join(aside, fs.readdirSync(aside).find((x) => fs.existsSync(path.join(aside, x, path.basename(a.at))))!, path.basename(a.at))
      // A program that works in a folder holds it on Windows.
      const guest = spawn(process.execPath, ['-e', "console.log('in'); setTimeout(() => {}, 900)"], { cwd: held, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
      await new Promise((r) => guest.stdout.once('data', r))
      const w = app('kill-held', p, () => [note(a)])
      await w.recover()
      check('a folder that is held for a moment at the next start is put back all the same', said === 'killed' && !w.view().trouble && fs.existsSync(path.join(a.at, '.git')) && !w['saved'].journals.length, JSON.stringify([said, w.view().trouble]))
      await w.dispose()
    }

    // The app is gone, and the git it had started is still taking the copy off its list while the next start looks.
    for (const [ends, what] of [[true, 'is through a moment later: finished, without a word'], [false, 'never gets through: said, and nothing is lost']] as const) {
      const p = project(path.join(root, `lane-git-${ends}`), 'shop')
      const a = await copy(p, 'late')
      const noted = furnish(a.at, path.join(root, `lane-git-${ends}`))
      const tracked = listed(a.at)
      const was = picture(a.at, tracked, noted)
      const admin = fs.readFileSync(path.join(a.at, '.git'), 'utf8').replace(/^gitdir:\s*/, '').trim()
      const name = `kill-git-${ends}`
      const said = await child({ dataDir: path.join(root, name), project: p, tasks: [note(a)], act: 'clean', step: 'noted' }, name)
      const kept = fs.readFileSync(path.join(admin, 'commondir'))
      fs.rmSync(path.join(admin, 'commondir'))
      const through = ends && setTimeout(() => fs.rmSync(admin, { recursive: true, force: true }), 300)
      const w = app(name, p, () => [note(a)])
      await w.recover()
      if (through) clearTimeout(through)
      const trouble = w.view().trouble
      if (!ends) {
        fs.writeFileSync(path.join(admin, 'commondir'), kept)
        await w.recover()
      }
      const got = await w.back(w.view().history[0]?.id)
      const diff = got.ok ? differences(was, picture(got.path, tracked, noted)) : [JSON.stringify(got)]
      check(`a git that outlived the app and ${what}`, said === 'killed' && !!trouble === !ends && !diff.length, `${said} | ${trouble ?? ''} | ${diff.slice(0, 5).join('; ')}`)
      await w.dispose()
    }
  } finally {
    clear()
  }
}

/** No room on the drive, pretended: every write fails from a chosen moment on, in the app and for git. Nothing real is filled. */
function fullFrom(p: string): { now(): void; over(): void } {
  const sync = { openSync: fs.openSync, writeSync: fs.writeSync, writeFileSync: fs.writeFileSync, mkdirSync: fs.mkdirSync, copyFileSync: fs.copyFileSync }
  const later = { writeFile: fs.promises.writeFile, mkdir: fs.promises.mkdir, copyFile: fs.promises.copyFile }
  const no = (): never => {
    throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' })
  }
  // Git cannot write a mark while something else has the name of its folder.
  const marks = path.join(p, '.git', 'refs', 'ensemble')
  return {
    now: () => {
      if (!fs.existsSync(marks)) sync.writeFileSync(marks, '')
      Object.assign(fs, { writeSync: no, writeFileSync: no, mkdirSync: no, copyFileSync: no })
      Object.assign(fs.promises, { writeFile: async () => no(), mkdir: async () => no(), copyFile: async () => no() })
    },
    over: () => {
      Object.assign(fs, sync)
      Object.assign(fs.promises, later)
      if (fs.existsSync(marks) && fs.statSync(marks).isFile()) fs.unlinkSync(marks)
    },
  }
}

/** No room, and more than one drive: it refuses and leaves everything in place; what is set aside never changes drives. */
export async function fullDisk(c: Ctx): Promise<void> {
  const { check, same } = c
  const { root, copy, note, app, clear } = yard('ensemble-full81-')
  const held = (at: string): string[] => (fs.existsSync(path.join(path.dirname(at), HOLD)) ? fs.readdirSync(path.join(path.dirname(at), HOLD)).filter((x) => /^[0-9a-f]{10}/.test(x)) : [])
  try {
    // ───── before the copy counts as removed: it is back where it was, whole ─────
    for (const when of ['checked', 'moved', 'verified'] as const) {
      for (const how of ['clean', 'merge', 'discard'] as const) {
        const p = project(path.join(root, `${how}-${when}`), 'shop')
        const a = await copy(p)
        const noted = furnish(a.at, root)
        // What a merge leaves behind has no changes of its own; the others keep the marks a person set.
        const files = new Set(sh(a.at, 'ls-files', '-z').split('\0').filter(Boolean))
        if (how === 'merge') a.wt = { ...a.wt, state: 'merged', mergeSha: (await mergeWorktree(a.wt, 'Merge') as { sha?: string }).sha } as TaskWorktree
        const was = picture(a.at, files, noted)
        const w = app(`${how}-${when}-app`, p, () => [note(a, how === 'merge' ? 'done' : 'failed')])
        const disk = fullFrom(p)
        const stamp = how === 'discard' ? (await w.loss(a.wt)).stamp : ''
        w.between = (s) => {
          if (s === when) disk.now()
        }
        let said: unknown
        try {
          said = how === 'clean' ? await w.clean('button') : how === 'merge' ? await w.settle(a.wt) : await w.discard(a.wt, stamp)
        } finally {
          disk.over()
          w.between = undefined
        }
        await w.dispose()
        // The next start tidies what could not even be written down.
        const w2 = app(`${how}-${when}-app`, p, () => [note(a, how === 'merge' ? 'done' : 'failed')])
        await w2.recover()
        const lost = fs.existsSync(a.at) ? differences(was, picture(a.at, files, noted)) : ['the folder']
        const ok = how === 'clean' ? (said as { removed: number }).removed === 0 : !(said as { ok: boolean }).ok
        check(`no room on the drive from "${when}" on: ${how} refuses and everything is where it was`, ok && !lost.length && !held(a.at).length && !w2.view().history.some((r) => !r.backAt) && sh(p, 'rev-parse', a.branch) === a.sha && sh(p, 'worktree', 'list').includes(path.basename(a.at)), JSON.stringify([said, lost.slice(0, 5), held(a.at), w2.view().history]))
        await w2.dispose()
      }
    }

    // ───── after that it only frees space, and Bring back waits for room ─────
    {
      const p = project(path.join(root, 'after'), 'shop')
      const a = await copy(p)
      const noted = furnish(a.at, root)
      const files = new Set(sh(a.at, 'ls-files', '-z').split('\0').filter(Boolean))
      const was = picture(a.at, files, noted)
      let w = app('after-app', p, () => [note(a)])
      const disk = fullFrom(p)
      w.between = (s) => {
        if (s === 'noted') disk.now()
      }
      const said = await w.clean('button').finally(disk.over)
      await w.dispose()
      w = app('after-app', p, () => [note(a)])
      await w.recover()
      const r = w.view().history[0]
      check('no room after it was written down: the copy counts as removed and its files are set aside', !fs.existsSync(a.at) && !!r?.held && fs.existsSync(path.join(r.held.dir, '.env')), JSON.stringify([said, r]))
      const [one, two] = [fs.statfsSync, fs.promises.statfs]
      const small = { type: 0, bsize: 4096, blocks: 1e9, bfree: 1000, bavail: 1000, files: 0, ffree: 0 }
      Object.assign(fs, { statfsSync: () => small })
      Object.assign(fs.promises, { statfs: async () => small })
      let no
      try {
        no = await w.back(r.id)
      } finally {
        Object.assign(fs, { statfsSync: one })
        Object.assign(fs.promises, { statfs: two })
      }
      check('Bring back refuses while there is no room, and what is set aside stays', !no.ok && /GB is free/.test(no.error) && !fs.existsSync(a.at) && fs.existsSync(path.join(r.held!.dir, '.env')), JSON.stringify(no))
      // Room when it is asked, none any more when it starts to write.
      w.between = (s) => {
        if (s === 'added') disk.now()
      }
      const mid = await w.back(r.id).finally(disk.over)
      w.between = undefined
      await w.dispose()
      w = app('after-app', p, () => [note(a)])
      await w.recover()
      check('nor is anything lost when the room runs out while it comes back', !mid.ok && !fs.existsSync(path.join(a.at, '.git')) && fs.existsSync(path.join(r.held!.dir, '.env')), JSON.stringify(mid))
      // The worst: it ends in the middle of a file. That one is cut short where git writes it, never where it belongs.
      const cut: string[] = []
      w.between = (s) => {
        if (s !== 'written') return
        const half = path.join(a.at, WRITING, 'art/big.bin')
        fs.truncateSync(half, 1000)
        for (const f of files) if (fs.existsSync(path.join(a.at, f)) && differences({ [f]: was[f] }, { [f]: picture(a.at, files, [])[f] }).length) cut.push(f)
        throw new Error('the power is cut')
      }
      const cutOff = await w.back(r.id)
      const early = fs.existsSync(path.join(a.at, 'art/big.bin'))
      w.between = undefined
      await w.dispose()
      w = app('after-app', p, () => [note(a)])
      await w.recover()
      check('a file cut short while git writes it is never seen in its place', !cutOff.ok && !early && !cut.length, JSON.stringify([cutOff, early, cut]))
      same('and the next start brings every file back whole, with nothing left over', [w.view().history[0]?.backPath, differences(was, picture(a.at, files, noted)), fs.existsSync(path.join(a.at, WRITING))], [a.at, [], false])
      await w.dispose()
    }

    // ───── two drives: what is set aside stays on the drive of its copy ─────
    // A real second drive when the run is given one (a folder of its own there); otherwise the drives' numbers are pretended.
    {
      const other = process.env.ENSEMBLE_CHECK_OTHER_DRIVE
      const far = other ? fs.realpathSync.native(fs.mkdtempSync(path.join(other, 'full81-far-'))) : path.join(root, 'far')
      fs.mkdirSync(far, { recursive: true })
      const real = fs.promises.stat
      if (!other) Object.assign(fs.promises, { stat: async (at: string, o: never) => {
        const st = await real(at, o) as unknown as { dev: bigint | number }
        if (folderKey(String(at)).startsWith(folderKey(far))) st.dev = typeof st.dev === 'bigint' ? st.dev + 1n : st.dev + 1
        return st
      } })
      try {
        const p = project(path.join(root, 'near'), 'shop')
        const a = await copy(p)
        const at = path.join(far, 'shop-wt-far')
        // Git cannot move a copy between drives, so it is made there.
        sh(p, 'worktree', 'remove', '--force', a.at)
        sh(p, 'worktree', 'add', '-q', at, a.branch)
        const b: Made = { ...a, at, wt: { ...a.wt, path: at, createdAt: Date.now() } }
        const noted = furnish(at, other ? far : root)
        const files = new Set(sh(at, 'ls-files', '-z').split('\0').filter(Boolean))
        const was = picture(at, files, noted)
        const w = app('near-app', p, () => [note(b)])
        const said = await w.clean('button')
        const r = w.view().history[0]
        check(`${other ? 'two real drives' : 'two drives'}: a copy on the other drive than its project is set aside on its own drive`, said.removed === 1 && !!r?.held && folderKey(r.held.dir).startsWith(folderKey(path.join(far, HOLD))) && !fs.existsSync(path.join(root, HOLD)) && !fs.existsSync(path.join(root, 'near', HOLD)), JSON.stringify([said, r?.held?.dir]))
        const back = r ? await w.back(r.id) : { ok: false as const, error: 'not removed' }
        same('and comes back there, every file', back.ok ? differences(was, picture(at, files, noted)) : [back], [])
        // The only place left for it is on another drive: it is not copied there.
        fs.rmSync(path.join(far, HOLD), { recursive: true, force: true })
        put(far, HOLD, 'a file somebody has by that name')
        b.wt = { ...b.wt, createdAt: Date.now() }
        const no = await w.clean('button')
        check('with room only on another drive it stays, and it is said why', no.removed === 0 && /same drive to set its files aside in/.test(no.skipped[0]?.why || '') && !differences(was, picture(at, files, noted)).length, JSON.stringify(no))
        await w.dispose()
      } finally {
        Object.assign(fs.promises, { stat: real })
        if (other) fs.rmSync(far, { recursive: true, force: true, maxRetries: 5 })
      }
    }
  } finally {
    clear()
  }
}
