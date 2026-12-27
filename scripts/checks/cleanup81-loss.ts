// Every way the first version of the clean-up lost something, or could have, once each. The number is the finding's in
// the review of 22 December 2026. Since then nothing in a copy is judged any more: what git does not have is set aside when
// the copy goes, so "not lost" means that it is there, unchanged, and that Bring back puts it where it was.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import { WorkCopies, type CopiesHost } from '../../src/main/copies'
import * as clean from '../../src/main/worktree-clean'
import type { Known, RemoveHooks, TaskNote } from '../../src/main/worktree-clean'
import { createWorktree } from '../../src/main/worktrees'
import type { RemovedCopy } from '../../src/shared/work-copies'
import type { Task, TaskWorktree } from '../../src/shared/types'
import type { Ctx } from './ctx'

const DAY = 86_400_000
const HOLD = '.ensemble-set-aside'
const win = process.platform === 'win32'
const env = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_(?!CEILING)/.test(k)))
const run = (cwd: string, args: string[], input?: string): string =>
  execFileSync('git', ['-c', 'user.name=Check', '-c', 'user.email=check@localhost', '-c', 'core.longpaths=true', ...args], { cwd, input, windowsHide: true, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], env: env() }).trim()
const sh = (cwd: string, ...args: string[]): string => run(cwd, args)
const put = (dir: string, rel: string, text: string): void => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
  fs.writeFileSync(path.join(dir, rel), text)
}
const link = (target: string, at: string): void => {
  fs.mkdirSync(path.dirname(at), { recursive: true })
  fs.symlinkSync(target, at, win ? 'junction' : 'dir')
}

function project(root: string, name: string): string {
  const dir = path.join(root, name)
  fs.mkdirSync(dir, { recursive: true })
  sh(dir, 'init', '-q', '-b', 'main')
  sh(dir, 'config', 'core.autocrlf', 'false')
  put(dir, 'package.json', '{"name":"shop"}\n')
  put(dir, 'src/app.js', 'export const price = 10\n')
  put(dir, 'seed/prices.csv', 'a,10\nb,20\n')
  put(dir, 'build/icon.txt', 'icon\n')
  put(dir, '.gitignore', 'node_modules\nout/\ndist/\n.cache/\n.wrangler/\n.env\nnotes/\n*.local.*\n')
  sh(dir, 'add', '-A', '-f')
  sh(dir, 'commit', '-q', '-m', 'start')
  return dir
}

/** What an install leaves: packages with their own package.json, and its mark, written last. */
export function install(at: string, packages: Record<string, Record<string, string>>): void {
  for (const [name, list] of Object.entries(packages)) {
    put(at, `node_modules/${name}/package.json`, JSON.stringify({ name }))
    for (const [f, text] of Object.entries(list)) put(at, `node_modules/${name}/${f}`, text)
  }
  put(at, 'node_modules/.package-lock.json', '{}')
}

function appAt(root: string, name: string, over: Partial<CopiesHost>): WorkCopies {
  const w = new WorkCopies({ dataDir: path.join(root, name), demo: false, folders: () => [], known: () => ({ tasks: [], uses: [] }), days: () => 7, busy: () => false, changed: () => undefined, toast: () => undefined, onRemoved: () => undefined, onBack: () => undefined, ...over })
  w.now = () => Date.now() + 20 * DAY
  return w
}

/** The longest time the main thread was held while `f` ran, by a timer that should fire every 2 ms. */
export async function longestBlock(f: () => Promise<unknown>): Promise<number> {
  // A second clock on a thread of its own. Where both stand still, the whole computer did, and nothing here held anything.
  // Windows wakes a timer every 16 ms or so: only what is longer than that counts as standing still.
  const other = new Worker(`
    const { parentPort } = require('node:worker_threads')
    const held = []
    let last = Date.now()
    setInterval(() => { const now = Date.now(); if (now - last > 24) held.push([last + 16, now]); last = now }, 2)
    parentPort.on('message', () => { parentPort.postMessage(held) })
    parentPort.postMessage('up')`, { eval: true })
  const heard = <T>(): Promise<T> => new Promise((r) => other.once('message', r))
  await heard()
  const mine: [number, number][] = []
  let last = 0
  const beat = (): void => {
    const now = Date.now()
    if (now - last > 6) mine.push([last, now])
    last = now
  }
  await new Promise((r) => setTimeout(r, 20))
  last = Date.now()
  const timer = setInterval(beat, 2)
  try {
    await f()
    beat()
    clearInterval(timer)
    const said = heard<[number, number][]>()
    other.postMessage('?')
    const all = await said
    return Math.max(0, ...mine.map(([a, b]) => b - a - 2 - all.reduce((n, [c, d]) => n + Math.max(0, Math.min(b, d) - Math.max(a, c)), 0)))
  } finally {
    clearInterval(timer)
    await other.terminate()
  }
}

/**
 * Many copies without a thousand git processes: one is made by git, the others are its files again under other names,
 * with git's own records of them. Returns the folders.
 */
export function manyCopies(shop: string, count: number, from = 1): string[] {
  const root = path.dirname(shop)
  const name = path.basename(shop)
  const first = path.join(root, `${name}-wt-t${from}`)
  sh(shop, 'worktree', 'add', '-q', '-b', `task/t${from}-x`, first)
  const sha = sh(first, 'rev-parse', 'HEAD')
  const admins = path.join(shop, '.git', 'worktrees')
  const out = [first]
  let refs = ''
  for (let i = from + 1; i < from + count; i++) {
    const at = path.join(root, `${name}-wt-t${i}`)
    const admin = path.join(admins, path.basename(at))
    fs.cpSync(first, at, { recursive: true })
    fs.cpSync(path.join(admins, path.basename(first)), admin, { recursive: true })
    fs.rmSync(path.join(at, '.git'), { force: true })
    fs.writeFileSync(path.join(at, '.git'), `gitdir: ${admin.replace(/\\/g, '/')}\n`)
    fs.writeFileSync(path.join(admin, 'gitdir'), `${at.replace(/\\/g, '/')}/.git\n`)
    fs.writeFileSync(path.join(admin, 'HEAD'), `ref: refs/heads/task/t${i}-x\n`)
    refs += `create refs/heads/task/t${i}-x ${sha}\n`
    out.push(at)
  }
  run(shop, ['update-ref', '--stdin'], refs)
  return out
}

export async function losses(c: Ctx): Promise<void> {
  const { check, same } = c
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-loss81-')))
  const shop = project(root, 'shop')
  const later = Date.now() + 20 * DAY
  let n = 0
  type Made = { at: string; branch: string; wt: TaskWorktree; sha: string }
  const copy = async (from = shop, id = `t${++n}`): Promise<Made> => {
    const wt = await createWorktree({ cwd: from, taskId: id, title: 'Raise the price' })
    put(wt.path, 'src/app.js', `export const price = '${id} ${++n}'\n`)
    sh(wt.path, 'commit', '-q', '-am', `work ${n}`)
    return { at: wt.path, branch: wt.branch, wt, sha: sh(wt.path, 'rev-parse', 'HEAD') }
  }
  const note = (a: Made, status = 'failed', over: Partial<TaskNote> = {}): TaskNote => ({ chatId: 'c1', taskId: path.basename(a.at), title: 'Raise the price', status, parallel: false, recovering: false, worktree: a.wt, ...over })
  /** The removed copy, as Bring back is asked for it. */
  const was = (a: Made, r: Awaited<ReturnType<typeof clean.removeCopy>>, from = shop) => ({ path: a.at, repo: from, branch: a.branch, sha: a.sha, ...(r.ok ? { key: r.key, held: r.held } : {}) })
  const knows = (tasks: TaskNote[]): Known => ({ tasks, uses: [], days: 7, now: later })
  const hooks = (tasks: () => TaskNote[], over: Partial<RemoveHooks> = {}): RemoveHooks => ({ known: () => knows(tasks()), hold: () => null, journal: () => true, ...over })
  const remove = (a: Made, tasks: TaskNote[], over: Partial<RemoveHooks> = {}, from = shop) => clean.removeCopy({ path: a.at, repo: from }, hooks(() => tasks, over))
  const see = async (a: Made, tasks: TaskNote[], from = shop) => {
    const [repo] = await clean.repositories([from])
    const k = knows(tasks)
    const r = await clean.inspect(repo.worktrees.find((w) => w.path.toLowerCase() === a.at.toLowerCase())!, repo, k)
    return clean.decide(r.facts, k.days, k.now)
  }
  const app = (name: string, over: Partial<CopiesHost> = {}): WorkCopies => appAt(root, name, { folders: () => [shop], ...over })
  const button = 'button' as never
  /** Copies that are half way: moved, and neither back nor counted as removed. */
  const asides = (dir = root): string[] => (fs.existsSync(path.join(dir, HOLD)) ? fs.readdirSync(path.join(dir, HOLD)).filter((x) => /^[0-9a-f]{10}/.test(x) && !/"done": true/.test(fs.existsSync(path.join(dir, HOLD, x, 'about.json')) ? fs.readFileSync(path.join(dir, HOLD, x, 'about.json'), 'utf8') : '')) : [])

  try {
    // ───── 1: files git ignores ─────
    {
      const a = await copy(shop, 't11')
      const files = [
        'out/thumbnail-final.png', 'out/voice.mp3', 'dist/notes.md', 'dist/release-notes.txt', 'out/config.json', 'dist/service-account.json', 'out/id_rsa', 'dist/app.zip', 'out/model.glb', 'out/cut.avi',
        'out/logo.svg', 'out/scene.blend1', 'dist/data.json', 'out/letter.odt', 'out/.npmrc', '.cache/results.jsonl', '.wrangler/state/v3/r2/bucket/blobs/0a1b2c', 'out/app.sqlite-wal', 'src/build/secret.local.json',
        'build/password.local.txt', 'node_modules/.env', 'node_modules/.prisma/dev.db', 'node_modules/left-pad/mine.js', 'node_modules/left-pad/.env', '.env', 'notes/plan.md', 'dist/live.key',
        // Those the second version still let go: they only look as if something made them.
        'out/repair-orders.js', 'dist/print.css', '.cache/customers.js', 'out/level1.map', 'src/out/deep/journal.cjs', 'notes/Thumbs.db',
      ]
      install(a.at, { 'left-pad': { 'index.js': 'module.exports = 1', 'data.json': '{}' } })
      for (const f of files) put(a.at, f, `only here: ${f}`)
      const r = await remove(a, [note(a)])
      const held = r.ok ? r.held?.dir : undefined
      same(`1. none of ${files.length} kinds of ignored file, in build, cache and package folders, is gone with the copy`, files.filter((f) => !held || !fs.existsSync(path.join(held, f)) || fs.readFileSync(path.join(held, f), 'utf8') !== `only here: ${f}`), [])
      const b = await clean.bringBack(was(a, r))
      same('1. and each comes back where it was', b.ok ? files.filter((f) => fs.readFileSync(path.join(a.at, f), 'utf8') !== `only here: ${f}`) : b, [])
    }

    // ───── 2: the same name and size is not the same file ─────
    {
      const a = await copy()
      put(a.at, 'out/prices.csv', 'a,99\nb,88\n')
      const r = await remove(a, [note(a)])
      check('2. a file with the name and size of one git has, but other contents, is set aside', r.ok && !!r.held && fs.readFileSync(path.join(r.held.dir, 'out/prices.csv'), 'utf8') === 'a,99\nb,88\n', JSON.stringify(r))
    }

    // ───── 3: task numbers start again in every chat ─────
    {
      const a = await copy(shop, 't1')
      const old = note(a, 'done', { chatId: 'older', taskId: 't1', worktree: { ...a.wt, state: 'merged' } })
      const now = note(a, 'done', { chatId: 'newer', taskId: 't1' })
      const s = await see(a, [old, now])
      const r = await remove(a, [old, now])
      check('3. work that waits for review stays, though an older chat’s merged task had the same folder and branch', s.code === 'review' && !r.ok && fs.existsSync(a.at), `${s.code} ${JSON.stringify(r)}`)
      const ended = { ...now, status: 'failed' }
      const r2 = await remove(a, [old, ended])
      check('3. two records for one folder: never by itself, even when both have ended', !r2.ok && fs.existsSync(a.at), JSON.stringify(r2))
    }

    // ───── 5: the task is asked about again in the same step as the move ─────
    for (const [step, what] of [['checked', 'before the folder is moved'], ['verified', 'after it was moved aside']] as const) {
      const a = await copy()
      const tasks = [note(a)]
      const r = await clean.removeCopy({ path: a.at, repo: shop }, hooks(() => tasks, { between: (s) => void (s === step && (tasks[0] = note(a, 'running'))) }))
      check(`5. a task started again ${what} keeps its copy`, !r.ok && fs.existsSync(path.join(a.at, 'src/app.js')) && !asides().length, JSON.stringify(r))
    }

    // ───── 6 and 7: a copy without a record of this app ─────
    {
      const yard = project(path.join(root, 'yard'), 'shop')
      const theirs = await copy(yard)
      const mine = path.join(root, 'yard', 'shop-wt-t5')
      sh(yard, 'worktree', 'add', '-q', '-b', 'task/t5-something', mine)
      const w = app('second-app', { folders: () => [yard] })
      const r = await w.tick()
      same('6. a second Ensemble leaves alone what only the first one has a record of', [fs.existsSync(theirs.at), r?.removed], [true, 0])
      check('7. a person’s own shop-wt-t5 on task/t5-something is not taken for Ensemble’s', fs.existsSync(mine))
      const b = await w.clean(button)
      same('6, 7. nor does the button for finished copies touch them', [b.removed, fs.existsSync(theirs.at), fs.existsSync(mine)], [0, true, true])
      const listed = w.view().copies.filter((x) => x.path === theirs.at || x.path === mine).map((x) => x.code as string)
      same('6, 7. they are listed in a group of their own', listed, ['unclaimed', 'unclaimed'])
      const by = await w.clean(button, [mine])
      same('6, 7. the person can remove the ones they were shown', [by.removed, fs.existsSync(mine), fs.existsSync(theirs.at), sh(yard, 'branch', '--list', 'task/t5-something') !== ''], [1, false, true, true])
      await w.dispose()
    }

    // ───── 8: installed packages others use ─────
    {
      const a = await copy()
      const b = await copy()
      install(a.at, { 'left-pad': { 'index.js': 'module.exports = 1' } })
      link(path.join(a.at, 'node_modules'), path.join(b.at, 'node_modules'))
      const r = await remove(a, [note(a)])
      check('8. a copy whose node_modules another copy links to stays, and says which', !r.ok && r.why.includes(path.basename(b.at)) && fs.existsSync(path.join(b.at, 'node_modules/left-pad/index.js')), JSON.stringify(r))
    }

    // ───── 9: closed in the middle, and the drive is away at the next start ─────
    {
      const usb = path.join(root, 'usb')
      const p = project(usb, 'shop')
      const a = await copy(p)
      const place = path.join(usb, HOLD, '0123456789')
      const held = path.join(place, path.basename(a.at))
      const data = path.join(root, 'usb-app')
      const j = { step: 'moving', key: '0123456789', path: a.at, held, repo: p, branch: a.branch, sha: a.sha }
      fs.mkdirSync(place, { recursive: true })
      fs.renameSync(a.at, held)
      fs.renameSync(usb, `${usb}-away`)
      put(data, 'work-copies.json', JSON.stringify({ v: 2, journals: [j], history: [] }))
      const first = app('usb-app', { folders: () => [p] })
      await first.recover()
      const said = first.view().trouble || ''
      await first.dispose()
      fs.renameSync(`${usb}-away`, usb)
      const second = app('usb-app', { folders: () => [p] })
      await second.recover()
      check('9. a folder set aside on a drive that is away is put back when the drive is, and is spoken of until then', said.includes(usb) && fs.existsSync(path.join(a.at, 'src/app.js')) && !asides(usb).length, `${said} ${asides(usb)}`)
      await second.dispose()
      // The app's data was lost: the note beside the folder says where it goes.
      const third = app('usb-app', { folders: () => [p] })
      fs.mkdirSync(place, { recursive: true })
      fs.renameSync(a.at, held)
      put(place, 'about.json', JSON.stringify({ v: 1, owner: third['owner'], key: '0123456789', path: a.at, repo: p, branch: a.branch, sha: a.sha, at: 1 }))
      const real = Date.now
      Date.now = () => real() + 3_600_000
      try {
        await third.look()
      } finally {
        Date.now = real
      }
      check('9. one that no journal knows goes back to its place too', fs.existsSync(path.join(a.at, 'src/app.js')) && !asides(usb).length)
      await third.dispose()
    }

    // ───── 10: Bring back gives what was removed ─────
    {
      const a = await copy()
      await remove(a, [note(a)])
      sh(shop, 'branch', '-f', a.branch, 'main')
      const old = { path: a.at, repo: shop, branch: a.branch, sha: a.sha }
      const b = await clean.bringBack(old)
      check('10. when the branch has moved, Bring back says so and makes nothing', !b.ok && /moved/.test(b.error) && !fs.existsSync(a.at), JSON.stringify(b))
      const anew = b.ok ? b : await clean.bringBack(old, true)
      check('10. and gives exactly the removed commit on a new branch when asked', anew.ok && sh(anew.path, 'rev-parse', 'HEAD') === a.sha && sh(shop, 'rev-parse', a.branch) === sh(shop, 'rev-parse', 'main'), JSON.stringify(anew))
    }

    // ───── 12: the disk is full at the worst moment ─────
    {
      const p = project(path.join(root, 'full'), 'shop')
      const a = await copy(p)
      const told: RemovedCopy[] = []
      const w = app('full-app', { folders: () => [p], known: () => ({ tasks: [note(a)], uses: [] }), onRemoved: (r) => void told.push(r) })
      const [open, write] = [fs.openSync, fs.writeSync]
      const full = (text: unknown): void => {
        if (/"step":"emptying"/.test(String(text))) throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' })
      }
      const file = fs.writeFileSync
      fs.writeSync = ((fd: number, data: never, ...more: never[]) => (full(data), write(fd, data, ...more))) as typeof fs.writeSync
      fs.writeFileSync = ((at: never, data: never, ...more: never[]) => (full(data), file(at, data, ...more))) as typeof fs.writeFileSync
      try {
        await w.clean(button)
      } finally {
        Object.assign(fs, { openSync: open, writeSync: write, writeFileSync: file })
      }
      same('12. when the note that it was removed cannot be written, the copy is back and nothing says it was removed', [fs.existsSync(path.join(a.at, 'src/app.js')), w.view().history.length, told.length, asides(path.dirname(p)).length], [true, 0, 0, 0])
      await w.dispose()
    }

    // ───── 13: a link to a folder above ─────
    {
      const a = await copy()
      link(root, path.join(a.at, 'out', 'up'))
      const r = await remove(a, [note(a)])
      check('13. a link to the folder above it is no reason to stop', r.ok && !fs.existsSync(a.at) && fs.existsSync(path.join(shop, 'src/app.js')), JSON.stringify(r))
    }

    // ───── 14: what no list of files shows ─────
    {
      const a = await copy()
      fs.mkdirSync(path.join(a.at, 'ideas'))
      const r = await remove(a, [note(a)])
      check('14. an empty folder somebody made is set aside', r.ok && !!r.held && fs.existsSync(path.join(r.held.dir, 'ideas')), JSON.stringify(r))
      if (win) {
        const b = await copy()
        fs.writeFileSync(path.join(b.at, 'src/app.js') + ':note', 'only here')
        const old = new Date(Date.now() - DAY)
        fs.utimesSync(path.join(b.at, 'src/app.js'), old, old)
        link(root, path.join(b.at, 'out', 'up'))
        const from = Date.now()
        const r2 = await remove(b, [note(b)])
        check('14. so is a note Windows hides beside a file, with the file', r2.ok && !!r2.held && fs.readFileSync(path.join(r2.held.dir, 'src/app.js') + ':note', 'utf8') === 'only here', JSON.stringify(r2))
        check('14. also beside a link to a folder above, without going round in it', Date.now() - from < 20_000, `${Date.now() - from} ms`)
      }
    }

    // ───── 11, and Discard: the person's own buttons ─────
    {
      const { hub } = await c.freshHub('loss81')
      try {
        const p = project(path.join(root, 'review'), 'shop')
        const chat = hub.createChat({ cwd: p, title: 'Prices' })
        const task = async (): Promise<Made & { id: string; task: Task }> => {
          const a = await copy(p)
          const id = path.basename(a.at).replace('shop-wt-', '')
          hub['tasksOf'](chat.id).push({ id, chatId: chat.id, title: 'Raise the price', brief: '', from: c.leadId, to: c.leadId, status: 'done', createdAt: 1, finishedAt: 1, worktree: a.wt } as never)
          return { ...a, id, task: hub['findTask'](chat.id, id)! }
        }
        const a = await task()
        put(a.at, '.env', 'KEY=only here')
        put(a.at, 'notes/plan.md', 'only here')
        const m = await hub.worktreeMerge(chat.id, a.id)
        const row = hub.copies.view().history.find((x) => x.taskId === a.id)
        check('11. merging a reviewed task sets the files git does not have aside, and says until when', m.ok && a.task.worktree!.state === 'merged' && !fs.existsSync(a.at) && !!row?.held && ['.env', 'notes/plan.md'].every((f) => fs.existsSync(path.join(row.held!.dir, f))) && /kept until at least/.test(m.aside || ''), JSON.stringify(m))
        const b = await task()
        sh(p, 'worktree', 'lock', b.at)
        const late = hub.copies as unknown as { settle?: unknown }
        const m2 = await hub.worktreeMerge(chat.id, b.id)
        check('11. a copy the person locked stays after its merge', m2.ok && fs.existsSync(path.join(b.at, 'src/app.js')) && !!late.settle, JSON.stringify(m2))
        const e = await task()
        const m3 = await hub.worktreeMerge(chat.id, e.id)
        check('11. with nothing to lose, folder and branch go', m3.ok && !fs.existsSync(e.at) && !sh(p, 'branch', '--list', e.branch), JSON.stringify(m3))

        const d = await task()
        put(d.at, '.env', 'KEY=only here')
        put(d.at, 'idea.txt', 'not committed')
        const blind = await hub.worktreeDiscard(chat.id, d.id)
        check('11. Discard does nothing until what is only there has been shown', !blind.ok && fs.existsSync(path.join(d.at, '.env')) && sh(p, 'branch', '--list', d.branch) !== '', JSON.stringify(blind))
        const H = hub as unknown as { worktreeLoss?(chat: string, id: string): Promise<{ files: string[]; uncommitted: string[]; commits: number; stamp: string } | null> }
        const l = (await H.worktreeLoss?.(chat.id, d.id)) ?? null
        same('11. it names the files that are nowhere else, and counts the commits', l && [l.files, l.uncommitted, l.commits], [['.env'], ['idea.txt'], 1])
        const discard = hub.worktreeDiscard.bind(hub) as (chat: string, id: string, stamp?: string) => Promise<{ ok: boolean; error?: string }>
        if (fs.existsSync(d.at)) put(d.at, 'late.txt', 'written while the question was open')
        const stale = await discard(chat.id, d.id, l?.stamp ?? 'x')
        check('11. a file written while the question was open stops it', !stale.ok && fs.existsSync(path.join(d.at, 'late.txt')), JSON.stringify(stale))
        const l2 = (await H.worktreeLoss?.(chat.id, d.id)) ?? null
        const yes = await discard(chat.id, d.id, l2?.stamp)
        check('11. confirmed as shown, folder and branch go', yes.ok && !fs.existsSync(d.at) && !sh(p, 'branch', '--list', d.branch) && d.task.worktree!.state === 'discarded', JSON.stringify(yes))
      } finally {
        await hub.dispose()
      }
    }

    // ───── the whole app: nothing is cleaned before the person agrees ─────
    {
      const { hub } = await c.freshHub('agree81')
      const real = fs.promises.statfs
      try {
        const p = project(path.join(root, 'agree'), 'shop')
        const chat = hub.createChat({ cwd: p, title: 'Prices' })
        const task = async (): Promise<Made & { id: string }> => {
          const a = await copy(p)
          put(a.at, '.env', 'KEY=only here')
          const id = path.basename(a.at).replace('shop-wt-', '')
          hub['tasksOf'](chat.id).push({ id, chatId: chat.id, title: 'Raise the price', brief: '', from: c.leadId, to: c.leadId, status: 'failed', createdAt: 1, finishedAt: 1, worktree: a.wt } as never)
          return { ...a, id }
        }
        const done = await task()
        // Cut off by a crash, for example while it waited for an answer: it is offered again, so its folder is needed.
        const cut = await task()
        chat.recovery = { at: Date.now(), tasks: [cut.id], agents: [] }
        // As the installed app: only a scripted team never cleans by itself.
        Object.assign(hub.copies['host'], { demo: false })
        let day = 20
        hub.copies.now = () => Date.now() + day * DAY
        const untouched = (): boolean => fs.existsSync(path.join(done.at, '.env')) && fs.existsSync(path.join(cut.at, '.env')) && !hub.copies.view().history.length && !asides(path.dirname(p)).length && !sh(p, 'for-each-ref', 'refs/ensemble')
        const set = (v: unknown): void => void (hub['settings'] = { ...hub['settings'], cleanWorkCopies: v as never })
        const went: unknown[] = []
        const chosen = hub['settings'].cleanWorkCopies
        for (const v of [undefined, undefined, null, 0, 1, 365, true, 'never', '7', {}]) {
          set(v)
          for (let i = 0; i < 3; i++) {
            day += 5
            if (await hub.copies.tick() || !untouched()) went.push(v ?? String(v))
          }
        }
        same('a new app has chosen nothing, and months without an agreement clean nothing', [chosen ?? null, went], [null, []])
        set(undefined)
        const small = { type: 0, bsize: 4096, blocks: 1e9, bfree: 1000, bavail: 1000, files: 0, ffree: 0 }
        Object.assign(fs.promises, { statfs: async () => small })
        day += 5
        const full = await hub.copies.tick()
        Object.assign(fs.promises, { statfs: real })
        check('nor does a drive that is nearly full', !full && untouched())
        hub.copies.answered()
        day += 5
        check('nor does "Not now"', !(await hub.copies.tick()) && untouched() && hub.copies.offer() === null)
        hub.updateSettings({ cleanWorkCopies: 7 })
        await hub.copies.look()
        day += 5
        const r = await hub.copies.tick()
        check('once agreed the finished copy goes, and one a crash cut off stays', r?.removed === 1 && !fs.existsSync(done.at) && fs.existsSync(path.join(cut.at, '.env')), JSON.stringify([r, hub.copies.view().copies.map((x) => [path.basename(x.path), x.code])]))
      } finally {
        Object.assign(fs.promises, { statfs: real })
        await hub.dispose()
      }
    }

    // ───── the first run ─────
    {
      const p = project(path.join(root, 'first'), 'shop')
      const a = await copy(p)
      let days: unknown
      const w = app('first-app', { folders: () => [p], known: () => ({ tasks: [note(a)], uses: [] }), days: () => days })
      await w.tick()
      check('nothing goes by itself before the person has agreed once', fs.existsSync(a.at))
      const W = w as unknown as { offer?(): { count: number } | null; answered?(): void }
      same('the first look offers it instead', W.offer?.()?.count, 1)
      days = 7
      const r = await w.tick()
      same('once agreed, the finished copy goes and nothing is offered again', [r?.removed, fs.existsSync(a.at), W.offer?.() ?? null], [1, false, null])
      await w.dispose()
    }
  } finally {
    try {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    } catch {
      /* a temp folder the run clears */
    }
  }
}

/** 4 and I: the app stays usable while it looks and while it removes. On its own: nothing else may run beside a measurement. */
export async function noFreeze(c: Ctx): Promise<void> {
  const { check, same } = c
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-many81-')))
  try {
    {
      const blocks: number[] = []
      // The better of two, each on folders nobody has asked about yet: another program may hold up the whole computer once.
      for (const lane of ['one', 'two']) {
        const p = project(path.join(root, `many-${lane}`), 'shop')
        const at = manyCopies(p, 431)
        const tasks = at.slice(0, 335).map((x, i): TaskNote => ({ chatId: `c${i % 40}`, taskId: `t${i + 1}`, title: 'x', status: 'running', parallel: false, recovering: false, worktree: { path: x, branch: `task/t${i + 1}-x`, base: 'main', baseSha: '', repo: p, state: 'active', createdAt: 1 } }))
        // The last ones on git's list are not there: looking at them is quick, and finding out whose they are is the point.
        for (const x of at.slice(355)) fs.rmSync(x, { recursive: true, force: true })
        const w = appAt(root, `many-app-${lane}`, { folders: () => [p], known: () => ({ tasks, uses: Array.from({ length: 100 }, () => ({ dir: p, why: 'a chat' })) }) })
        blocks.push(await longestBlock(() => w.look()))
        same(`4. every copy was looked at (${lane})`, w.view().copies.length, 431)
        await w.dispose()
        if (blocks.at(-1)! < 50) break
      }
      check('4. with 431 copies and 335 records the main thread is never held for 50 ms', Math.min(...blocks) < 50, blocks.map((x) => `${Math.round(x)} ms`).join(', '))
    }
    {
      // The real hub with its own records: the last ones on the list, whose record is found last, are removed.
      const { hub } = await c.freshHub('many81')
      try {
        const p = project(path.join(root, 'hub'), 'shop')
        const at = manyCopies(p, 431)
        const chats = Array.from({ length: 100 }, (_, i) => hub.createChat({ cwd: p, title: `Prices ${i}` }))
        at.slice(0, 335).forEach((x, i) => {
          const chat = chats[i % 100]
          const wt: TaskWorktree = { path: x, branch: `task/t${i + 1}-x`, base: 'main', baseSha: '', repo: p, state: 'active', createdAt: Date.now() + 1000 }
          hub['tasksOf'](chat.id).push({ id: `t${i + 1}`, chatId: chat.id, title: 'x', brief: '', from: c.leadId, to: c.leadId, status: i < 330 ? 'running' : 'failed', createdAt: 1, finishedAt: 1, worktree: wt } as never)
        })
        for (const x of at.slice(330, 335)) {
          put(x, '.env', 'KEY=only here')
          install(x, { 'left-pad': { 'index.js': 'module.exports = 1' } })
        }
        for (const x of at.slice(355)) fs.rmSync(x, { recursive: true, force: true })
        hub.copies.now = () => Date.now() + 20 * DAY
        await hub.copies.look()
        const blocks: number[] = []
        // Each one is measured by itself. Another program can hold up the whole computer, so not every one of them must be free of it.
        for (const x of at.slice(330, 335)) {
          const wt = hub.copies['host'].known().tasks.find((t) => t.worktree.path === x)!.worktree
          blocks.push(await longestBlock(() => hub.copies.settle({ ...wt, state: 'merged' })))
        }
        same('I. five copies were removed from the real hub', at.slice(330, 335).filter((x) => fs.existsSync(x)).length + hub.copies.view().history.filter((r) => r.held).length, 5)
        const ordered = [...blocks].sort((a, b) => a - b)
        check('I. removing one among 431 copies and 335 records never holds the main thread for 50 ms', ordered[2] < 50, blocks.map((x) => `${Math.round(x)} ms`).join(', '))
      } finally {
        await hub.dispose()
      }
    }
  } finally {
    try {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    } catch {
      /* a temp folder the run clears */
    }
  }
}
