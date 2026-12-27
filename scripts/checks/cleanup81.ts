// Cleaning up old work copies (src/main/worktree-clean.ts, copies.ts), against real throwaway repositories. Every rule
// is met by an attempt to lose something: the copy must still be there afterwards, or everything in it must come back.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { WorkCopies, type CopiesHost } from '../../src/main/copies'
import { createWorktree, mergeWorktree } from '../../src/main/worktrees'
import { recoverStep } from '../../src/main/set-aside'
import { bringBack as putBack, decide, deleteTree, inspect, look, parseList, removeCopy, repositories, type Facts, type Journal, type Known, type RemoveHooks, type TaskNote } from '../../src/main/worktree-clean'
import { copyName, heldWords, cleanDays, lossWords, sizeWords, type RemovedCopy } from '../../src/shared/work-copies'
import type { TaskWorktree } from '../../src/shared/types'
import { findSettings } from '../../src/renderer/src/components/settings/find'
import type { Ctx } from './ctx'
import { install } from './cleanup81-loss'

const DAY = 86_400_000
const HOLD = '.ensemble-set-aside'
const env = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_(?!CEILING)/.test(k)))
const sh = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=Check', '-c', 'user.email=check@localhost', '-c', 'core.longpaths=true', ...args], { cwd, windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: env() }).trim()
const put = (dir: string, rel: string, text: string): void => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
  fs.writeFileSync(path.join(dir, rel), text)
}
const link = (target: string, at: string): void => fs.symlinkSync(target, at, process.platform === 'win32' ? 'junction' : 'dir')
/** Only the link: a junction is removed as a folder, a link elsewhere as a file. */
const unlink = (at: string): void => (process.platform === 'win32' ? fs.rmdirSync(at) : fs.unlinkSync(at))

function project(root: string, name: string): string {
  const dir = path.join(root, name)
  fs.mkdirSync(dir, { recursive: true })
  sh(dir, 'init', '-q', '-b', 'main')
  sh(dir, 'config', 'core.autocrlf', 'false')
  put(dir, 'README.md', '# Shop\n')
  put(dir, 'package.json', '{"name":"shop"}\n')
  put(dir, 'src/app.js', 'export const price = 10\n')
  put(dir, '.gitignore', 'node_modules\nout/\ndist/\n.env\n*.mp4\n*.db\nnotes/\n.shots/\n')
  sh(dir, 'add', '-A')
  sh(dir, 'commit', '-q', '-m', 'start')
  return dir
}

/** In two halves, each on folders of its own: every reason a copy stays, and what happens to one that goes. */
async function cleanup81(c: Ctx, part: 'stays' | 'goes'): Promise<void> {
  const { check, same } = c
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-cleanup81-')))
  const shop = project(root, 'shop')
  let n = 0
  function note(wt: TaskWorktree, status: string, over: Partial<TaskNote> = {}): TaskNote {
    return { chatId: 'c1', taskId: `t${n}`, title: 'Raise the price', status, parallel: false, recovering: false, worktree: wt, ...over }
  }
  /** The app's own record of every copy made here: a task that has ended. `tasks` puts others in their place. */
  const made: TaskNote[] = []
  /** A task's copy as the app makes it, with one commit of its own on its branch. */
  const copy = async (from = shop): Promise<{ at: string; branch: string; wt: TaskWorktree; sha: string }> => {
    const wt = await createWorktree({ cwd: from, taskId: `t${++n}`, title: 'Raise the price' })
    put(wt.path, 'src/app.js', `export const price = ${100 + n}\n`)
    sh(wt.path, 'commit', '-q', '-am', `work ${n}`)
    made.push(note(wt, 'failed'))
    return { at: wt.path, branch: wt.branch, wt, sha: sh(wt.path, 'rev-parse', 'HEAD') }
  }
  /** As the app does: the record of a copy that came back says when (hub.ts, onBack). */
  const madeAnew = (at: string): void => made.filter((m) => m.worktree.path === at).forEach((m) => Object.assign(m.worktree, { createdAt: Date.now() }))
  const bringBack: typeof putBack = async (...a) => {
    const r = await putBack(...a)
    if (r.ok) madeAnew(r.path)
    return r
  }
  let tasks: TaskNote[] = []
  let uses: Known['uses'] = []
  const records = (): TaskNote[] => [...made.filter((m) => !tasks.some((t) => t.worktree.path === m.worktree.path)), ...tasks]
  // Every fixture was made a moment ago: the clock is moved on, not the files.
  const later = Date.now() + 20 * DAY
  const known = (over: Partial<Known> = {}): Known => ({ tasks: records(), uses, days: 7, now: later, ...over })
  const see = async (at: string, over: Partial<Known> = {}, from = shop) => {
    const [repo] = await repositories([from])
    const w = repo.worktrees.find((x) => x.path.toLowerCase() === path.resolve(at).toLowerCase())!
    const k = known(over)
    const r = await inspect(w, repo, k, { deep: true })
    return { ...decide(r.facts, k.days, k.now), facts: r.facts, tree: r.tree }
  }
  const hooks = (over: Partial<RemoveHooks> = {}): RemoveHooks & { journals: (Journal | null)[] } => {
    const journals: (Journal | null)[] = []
    return { known: () => known(), hold: () => null, journal: (j) => (journals.push(j), true), journals, ...over }
  }
  const remove = (at: string, over: Partial<RemoveHooks> = {}, from = shop) => removeCopy({ path: at, repo: from }, hooks(over))
  const files = (dir: string): string[] => fs.readdirSync(dir).sort()
  /** Copies that are half way: moved, and neither back nor counted as removed. */
  const leftovers = (dir = root): string[] => (fs.existsSync(path.join(dir, HOLD)) ? fs.readdirSync(path.join(dir, HOLD)).filter((x) => /^[0-9a-f]{10}/.test(x) && !/"done": true/.test(fs.existsSync(path.join(dir, HOLD, x, 'about.json')) ? fs.readFileSync(path.join(dir, HOLD, x, 'about.json'), 'utf8') : '')) : [])

  try {
    if (part === 'stays') {
      // ───── what the old "Clean up" did, and does no more ─────
      {
        const old = await copy()
        put(old.at, 'unsaved.txt', 'an afternoon of work')
        // The commands it ran for a task that had stopped three days before, in its order.
        sh(shop, 'worktree', 'remove', '--force', old.at)
        sh(shop, 'branch', '-D', old.branch)
        check('PROOF: what the earlier clean-up ran deletes uncommitted files and leaves an unmerged commit on no branch', !fs.existsSync(old.at) && sh(shop, 'branch', '--all', '--contains', old.sha) === '')
        const main = path.join(process.cwd(), 'src/main')
        const forced = fs.readdirSync(main).filter((f) => f.endsWith('.ts') && /'worktree',\s*'remove',\s*'--force'|'branch',\s*'-D'|rmSync\([^)]*wt\.path/.test(fs.readFileSync(path.join(main, f), 'utf8')))
        same('nothing in the app does that any more: a forced removal is only ever asked for once the folder is gone', forced, ['set-aside.ts'])
      }

      // ───── a finished copy: the folder goes, all of the work stays ─────
      {
        const a = await copy()
        const before = sh(a.at, 'show', 'HEAD:src/app.js')
        const s = await see(a.at)
        same('a finished, committed, unused copy may go', [s.verdict, s.code], ['safe', 'ready'])
        const h = hooks()
        const r = await removeCopy({ path: a.at, repo: shop }, h)
        check('its folder is gone and nothing is left beside it', r.ok && !fs.existsSync(a.at) && !leftovers().length, JSON.stringify(r))
        check('its branch still holds the unmerged commit', sh(shop, 'rev-parse', a.branch) === a.sha && sh(shop, 'branch', '--no-merged', 'main').includes(a.branch))
        check('git does not list it any more', !sh(shop, 'worktree', 'list').includes(path.basename(a.at)))
        same('what it does is on disk before each step, and cleared at the end', h.journals.map((j) => j?.step ?? null), ['moving', 'emptying', null])
        const b = await bringBack({ path: a.at, repo: shop, branch: a.branch, sha: a.sha })
        check('Bring back gives the same folder with the same commit and files', b.ok && b.path === a.at && sh(a.at, 'rev-parse', 'HEAD') === a.sha && fs.readFileSync(path.join(a.at, 'src/app.js'), 'utf8').trim() === before && sh(a.at, 'status', '--porcelain') === '')
        await remove(a.at)
        sh(shop, 'branch', '-D', a.branch)
        const c2 = await bringBack({ path: a.at, repo: shop, branch: a.branch, sha: a.sha })
        check('even after somebody deleted the branch, its commit is found by its number', c2.ok && sh(a.at, 'rev-parse', 'HEAD') === a.sha && sh(a.at, 'symbolic-ref', '--short', 'HEAD') === a.branch)
        await remove(a.at)
        put(a.at, 'mine.txt', 'something else lives here now')
        const c3 = await bringBack({ path: a.at, repo: shop, branch: a.branch, sha: a.sha })
        check('Bring back never writes into a folder that is already there', c3.ok && c3.path === `${a.at}-2` && fs.readFileSync(path.join(a.at, 'mine.txt'), 'utf8') === 'something else lives here now')
        const gone = await bringBack({ path: path.join(root, 'shop-wt-t900'), repo: shop, branch: 'task/t900-gone', sha: 'a'.repeat(40) })
        check('and says so when neither branch nor commit is there', !gone.ok && /not in the project any more/.test(gone.error))
      }

      // ───── every reason to keep a copy, each with something to lose ─────
      const stays = async (what: string, code: string, prepare: (a: Awaited<ReturnType<typeof copy>>) => void | Promise<void>, over: Partial<Known> = {}): Promise<void> => {
        const a = await copy()
        await prepare(a)
        const was = fs.existsSync(a.at) ? (await look(a.at)).mark : ''
        const s = await see(a.at, over)
        const r = await remove(a.at, { known: () => known(over) })
        check(`${what}: kept (${code})`, s.verdict !== 'safe' && s.code === code && !r.ok && (!was || (await look(a.at)).mark === was) && !leftovers().length, `${s.verdict} ${s.code} ${s.why} ${JSON.stringify(r)}`)
        // Out of the way of the next ones: every copy on git's list is looked at for links.
        made.splice(made.findIndex((m) => m.worktree === a.wt), 1)
        fs.rmSync(a.at, { recursive: true, force: true })
        fs.rmSync(path.join(shop, '.git', 'worktrees', path.basename(a.at)), { recursive: true, force: true })
      }
      await stays('a changed file', 'uncommitted', (a) => put(a.at, 'src/app.js', 'changed, never committed\n'))
      await stays('a new file', 'uncommitted', (a) => put(a.at, 'idea.txt', 'new'))
      await stays('a new file in a repository that hides new files', 'uncommitted', (a) => {
        sh(shop, 'config', 'status.showUntrackedFiles', 'no')
        put(a.at, 'hidden-idea.txt', 'new')
      })
      sh(shop, 'config', '--unset', 'status.showUntrackedFiles')
      await stays('a change that is only staged', 'uncommitted', (a) => {
        put(a.at, 'src/app.js', 'staged only\n')
        sh(a.at, 'add', '-A')
        put(a.at, 'src/app.js', sh(a.at, 'show', 'HEAD:src/app.js') + '\n')
      })
      await stays('an edit that keeps the file’s size and time', 'uncommitted', (a) => {
        const f = path.join(a.at, 'src/app.js')
        const old = new Date(Date.now() - 5 * DAY)
        fs.utimesSync(f, old, old)
        sh(a.at, 'update-index', '--refresh')
        sh(shop, 'config', 'core.trustctime', 'false')
        fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/\d/, '7'))
        fs.utimesSync(f, old, old)
        sh(shop, 'config', '--unset', 'core.trustctime')
      })
      await stays('an edit git was told not to look at (assume-unchanged)', 'hidden-edits', (a) => {
        sh(a.at, 'update-index', '--assume-unchanged', 'src/app.js')
        put(a.at, 'src/app.js', 'local secret tweak\n')
      })
      await stays('an edit git was told to skip (skip-worktree)', 'hidden-edits', (a) => {
        sh(a.at, 'update-index', '--skip-worktree', 'src/app.js')
        put(a.at, 'src/app.js', 'local secret tweak\n')
      })
      for (const [what, rel] of [['a .env file', '.env'], ['a render', 'film.mp4'], ['a database', 'data/shop.db'], ['a folder of notes git ignores', 'notes/plan.md'], ['a render inside a build folder', 'out/film.mp4'], ['a key file inside a build folder', 'dist/live.key'], ['an .env file inside a build folder', 'dist/.env']] as const) {
        const a = await copy()
        put(a.at, rel, 'only here')
        const s = await see(a.at)
        const r = await remove(a.at)
        check(`${what}: does not keep the copy, and is set aside`, s.verdict === 'safe' && r.ok && !!r.held && fs.readFileSync(path.join(r.held.dir, rel), 'utf8') === 'only here', `${s.code} ${s.why} ${JSON.stringify(r)}`)
        if (r.ok) fs.rmSync(path.dirname(r.held!.dir), { recursive: true })
      }
      await stays('a merge half done', 'operation', (a) => {
        sh(shop, 'branch', '-f', 'clash', 'main')
        const other = path.join(root, `clash-${n}`)
        sh(shop, 'worktree', 'add', '-q', other, 'clash')
        put(other, 'src/app.js', 'other\n')
        sh(other, 'commit', '-q', '-am', 'clash')
        try { sh(a.at, 'merge', 'clash') } catch { /* conflicts, as meant */ }
        sh(shop, 'worktree', 'remove', '--force', other)
      })
      await stays('a git command under way', 'operation', (a) => fs.writeFileSync(path.join(shop, '.git', 'worktrees', path.basename(a.at), 'index.lock'), ''))
      await stays('a locked copy', 'locked', (a) => void sh(shop, 'worktree', 'lock', a.at))
      await stays('a copy switched to another branch by its task’s record', 'other-branch', (a) => {
        tasks = [note(a.wt, 'failed')]
        sh(a.at, 'switch', '-q', '-c', `task/t${n}-elsewhere`)
      })
      tasks = []
      await stays('commits reachable from no branch (made on a detached HEAD, then switched back)', 'lost-commits', (a) => {
        sh(a.at, 'switch', '-q', '--detach')
        put(a.at, 'src/app.js', 'a good idea\n')
        sh(a.at, 'commit', '-q', '-am', 'only in this copy’s log')
        sh(a.at, 'switch', '-q', a.branch)
      })
      await stays('a detached HEAD with commits on no branch', 'detached', (a) => {
        tasks = [note(a.wt, 'failed')]
        sh(a.at, 'switch', '-q', '--detach')
        put(a.at, 'src/app.js', 'detached work\n')
        sh(a.at, 'commit', '-q', '-am', 'detached')
      })
      tasks = []
      await stays('another repository inside it, in an ignored build folder', 'nested', (a) => void project(a.at, 'out/inner'))
      await stays('a submodule', 'submodule', (a) => {
        const lib = project(root, `lib-${n}`)
        sh(a.at, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', lib, 'lib')
        sh(a.at, 'commit', '-q', '-am', 'lib')
      })
      await stays('a broken .git file', 'broken', (a) => {
        // Git hides this file on Windows, and a hidden file cannot be written over: it is replaced.
        fs.rmSync(path.join(a.at, '.git'))
        fs.writeFileSync(path.join(a.at, '.git'), 'gitdir: C:/nowhere/at/all\n')
      })
      await stays('a missing .git file', 'broken', (a) => fs.rmSync(path.join(a.at, '.git')))
      await stays('a copy used three days ago', 'recent', () => undefined, { now: Date.now() + 3 * DAY })
      await stays('a file touched today, the last commit long ago', 'recent', (a) => {
        const f = path.join(a.at, 'src/app.js')
        fs.utimesSync(f, new Date(later - DAY), new Date(later - DAY))
        sh(a.at, 'update-index', '--refresh')
      })
      await stays('a file dated in the future', 'recent', (a) => fs.utimesSync(path.join(a.at, 'README.md'), new Date(later + 400 * DAY), new Date(later + 400 * DAY)))

      {
        const a = await copy()
        sh(shop, 'reflog', 'expire', '--expire=never', '--all')
        const log = path.join(shop, '.git', 'worktrees', path.basename(a.at), 'logs', 'HEAD')
        fs.utimesSync(log, new Date(later - DAY), new Date(later - DAY))
        fs.utimesSync(path.join(path.dirname(log), '..', 'index'), new Date(later - DAY), new Date(later - DAY))
        check('git’s own housekeeping (a rewritten log, a refreshed index) is not taken for use', (await see(a.at)).verdict === 'safe')
        put(a.at, 'src/app.js', 'x\n')
        execFileSync('git', ['-c', 'user.name=C', '-c', 'user.email=c@localhost', 'commit', '-q', '-am', 'recent'], { cwd: a.at, windowsHide: true, env: { ...env(), GIT_COMMITTER_DATE: new Date(later - 2 * DAY).toISOString() } })
        check('a commit two days ago is', (await see(a.at)).code === 'recent')
      }

      // ───── what the app itself knows ─────
      for (const [what, code, make] of [
        ['a running task', 'busy-task', (w: TaskWorktree) => note(w, 'running')], ['a queued task', 'busy-task', (w: TaskWorktree) => note(w, 'queued')],
        ['a task that was cut short and can be picked up', 'busy-task', (w: TaskWorktree) => note(w, 'interrupted', { recovering: true })],
        ['a finished task that waits for review', 'review', (w: TaskWorktree) => note(w, 'done')],
        ['reviewed group work', 'set-aside', (w: TaskWorktree) => note(w, 'failed', { parallel: true })],
        ['one the person set aside', 'set-aside', (w: TaskWorktree) => note({ ...w, state: 'kept' }, 'done')],
      ] as const) await stays(what, code, (a) => void (tasks = [make(a.wt)]))
      tasks = []
      await stays('a chat open in it', 'in-use', (a) => void (uses = [{ dir: a.at, why: 'the chat “Prices”' }]))
      if (process.platform === 'win32') await stays('a chat open in it, written the long way Windows also allows', 'in-use', (a) => void (uses = [{ dir: `\\\\?\\${a.at}`, why: 'the chat “Prices”' }]))
      await stays('a chat open in a folder inside it', 'in-use', (a) => void (uses = [{ dir: path.join(a.at, 'src'), why: 'the chat “Prices”' }]))
      {
        const a = await copy()
        uses = [{ dir: root, why: 'a chat above it' }]
        check('a chat on a folder above it does not hold it', (await see(a.at)).verdict === 'safe')
        uses = []
        tasks = [note(a.wt, 'failed')]
        check('a stopped task’s copy may go once it is old enough', (await see(a.at)).verdict === 'safe')
        tasks = []
      }
      {
        const mine = path.join(root, 'shop-hotfix')
        sh(shop, 'worktree', 'add', '-q', '-b', 'hotfix', mine)
        const near = path.join(root, 'shop-wt-t777')
        sh(shop, 'worktree', 'add', '-q', '-b', 'feature/price', near)
        const far = path.join(root, 'elsewhere', 'shop-wt-t778')
        sh(shop, 'worktree', 'add', '-q', '-b', 'task/t778-price', far)
        const wrong = path.join(root, 'shop-wt-t779')
        sh(shop, 'worktree', 'add', '-q', '-b', 'task/t780-price', wrong)
        const codes = await Promise.all([mine, near, far, wrong].map(async (x) => (await see(x)).code))
        same('a person’s own worktree, a task-like folder on their branch, a task-like branch elsewhere, and mixed-up numbers are never ours', codes, ['not-ours', 'not-ours', 'not-ours', 'not-ours'])
        check('and asking for their removal does nothing', !(await remove(mine)).ok && !(await remove(far)).ok && fs.existsSync(mine) && fs.existsSync(far))
        same('nor by itself when Settings puts task copies in that other folder: it is listed for the person', (await see(far, { root: path.join(root, 'elsewhere') })).code, 'unclaimed')
        const [repo] = await repositories([mine])
        const m = await inspect(repo.worktrees[0], repo, known())
        check('the project itself is never a copy, whichever worktree it was found from', decide(m.facts, 7, later).code === 'main' && !(await remove(shop)).ok && fs.existsSync(path.join(shop, '.git')))
      }
    } else {
      // ───── links ─────
      {
        const a = await copy()
        const shared = path.join(root, 'shared-modules')
        put(shared, 'left-pad/index.js', 'module.exports = 1\n')
        put(shop, 'keep/me.txt', 'in the project')
        link(shared, path.join(a.at, 'node_modules'))
        put(a.at, 'out/app/x.js', 'built')
        link(shared, path.join(a.at, 'out', 'deps'))
        link(shop, path.join(a.at, 'out', 'app', 'project'))
        link(a.at, path.join(a.at, 'out', 'loop'))
        link(path.join(root, 'not-there'), path.join(a.at, 'out', 'dangling'))
        const s = await see(a.at)
        check('links are found, not entered, and not counted', s.verdict === 'safe' && s.tree!.links.length === 5 && s.tree!.files < 12, `${s.code} ${s.why} ${s.tree?.links.length} ${s.tree?.files}`)
        const was = [files(shared), files(shop), sh(shop, 'status', '--porcelain')]
        const r = await remove(a.at)
        check('a copy with links to shared modules, to the project itself, to itself and to nowhere goes', r.ok && !fs.existsSync(a.at), JSON.stringify(r))
        same('and every folder they pointed at still has its files', [files(shared), files(shop), sh(shop, 'status', '--porcelain'), fs.readFileSync(path.join(shared, 'left-pad/index.js'), 'utf8'), fs.readFileSync(path.join(shop, 'keep/me.txt'), 'utf8')], [...was, 'module.exports = 1\n', 'in the project'])
        const lone = path.join(root, 'link-to-shared')
        link(shared, lone)
        const refused = await deleteTree(lone).then(() => '', (e: Error) => e.message)
        check('asked to delete a link as if it were a folder, it refuses', /not a folder/.test(refused) && files(shared).length === 1)
        unlink(lone)
        // The copy's own folder replaced by a link to the project.
        const b = await copy()
        const real = path.join(root, 'moved-away')
        fs.renameSync(b.at, real)
        link(shop, b.at)
        const s2 = await see(b.at)
        check('a copy whose folder became a link to the project is not touched', s2.verdict !== 'safe' && !(await remove(b.at)).ok && fs.existsSync(path.join(shop, 'src/app.js')), s2.code)
        unlink(b.at)
      }

      // ───── races: something changes after the check ─────
      {
        const late = async (what: string, step: 'checked' | 'moved' | 'verified', act: (a: Awaited<ReturnType<typeof copy>>, at: string) => void, probe: (a: Awaited<ReturnType<typeof copy>>) => boolean): Promise<void> => {
          const a = await copy()
          const h = hooks({ between: (s, at) => void (s === step && act(a, at)) })
          const r = await removeCopy({ path: a.at, repo: shop }, h)
          check(what, !r.ok && fs.existsSync(a.at) && probe(a) && !leftovers().length && h.journals.at(-1) === null, JSON.stringify(r))
        }
        await late('a file edited between the check and the removal is still there', 'checked', (a) => put(a.at, 'src/app.js', 'saved at the last second\n'), (a) => fs.readFileSync(path.join(a.at, 'src/app.js'), 'utf8') === 'saved at the last second\n')
        await late('so is a new file', 'checked', (a) => put(a.at, 'new.txt', 'x'), (a) => fs.existsSync(path.join(a.at, 'new.txt')))
        await late('so is a new ignored file', 'checked', (a) => put(a.at, 'node_modules/.env.txt', 'x'), (a) => fs.existsSync(path.join(a.at, 'node_modules/.env.txt')))
        await late('so is a new commit', 'checked', (a) => { put(a.at, 'src/app.js', 'v2\n'); sh(a.at, 'commit', '-q', '-am', 'last second') }, (a) => sh(a.at, 'log', '-1', '--format=%s') === 'last second')
        await late('a copy locked meanwhile goes back', 'checked', (a) => void sh(shop, 'worktree', 'lock', a.at), (a) => sh(shop, 'worktree', 'list', '--porcelain').includes('locked') && fs.existsSync(path.join(a.at, 'README.md')))
        await late('even an edit after the folder was moved aside is seen, and the folder goes back', 'moved', (_a, at) => put(at, 'src/app.js', 'through an open handle\n'), (a) => fs.readFileSync(path.join(a.at, 'src/app.js'), 'utf8') === 'through an open handle\n')
        const a = await copy()
        let started = false
        const r = await removeCopy({ path: a.at, repo: shop }, hooks({ hold: () => (started ? 'Somebody started working.' : null), between: (s) => void (s === 'checked' && (started = true)) }))
        check('work that starts meanwhile stops it before anything moves', !r.ok && r.stop === true && fs.existsSync(a.at))
        const b = await copy()
        const full = await remove(b.at, { journal: (_j, gone) => !gone })
        check('when what was removed cannot be written down, nothing is removed', !full.ok && full.stop === true && fs.existsSync(path.join(b.at, 'src/app.js')))
        const d = await copy()
        check('nor when the journal cannot be written', !(await remove(d.at, { journal: () => false })).ok && fs.existsSync(path.join(d.at, 'src/app.js')))
      }

      // ───── held open, read-only, very long paths ─────
      {
        const a = await copy()
        const child = spawn(process.execPath, ['-e', 'process.stdout.write("up"); setInterval(() => {}, 1000)'], { cwd: path.join(a.at, 'src'), stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
        await new Promise<void>((r) => child.stdout!.once('data', () => r()))
        const r = await remove(a.at)
        check('a program working in it keeps it, whole, and it is said', !r.ok && !r.stop && /open/.test(r.why) && fs.existsSync(path.join(a.at, 'src/app.js')) && sh(a.at, 'status', '--porcelain') === '' && !leftovers().length, JSON.stringify(r))
        const gone = new Promise<void>((x) => child.once('exit', () => x()))
        child.kill()
        await gone
        await c.until('the folder to be free', () => { try { fs.renameSync(a.at, a.at + 'x'); fs.renameSync(a.at + 'x', a.at); return true } catch { return false } }, 10_000)
        check('and it goes once that program has ended', (await remove(a.at)).ok && !fs.existsSync(a.at))
        const b = await copy()
        const deep = path.join('dist', ...Array.from({ length: 24 }, (_, i) => `a-rather-long-folder-name-${i}`))
        put(b.at, path.join(deep, 'index.js'), 'x')
        put(b.at, 'dist/ro.js', 'x')
        fs.chmodSync(path.join(b.at, 'dist/ro.js'), 0o444)
        fs.chmodSync(path.join(b.at, 'README.md'), 0o444)
        const r2 = await remove(b.at)
        check('a copy with read-only files and paths far beyond 260 characters goes, and they are set aside', path.join(b.at, deep).length > 500 && r2.ok && !fs.existsSync(b.at) && !!r2.held && ['dist/ro.js', 'README.md', path.join(deep, 'index.js')].every((f) => fs.existsSync(path.join(r2.held!.dir, f))), JSON.stringify(r2))
        if (r2.ok) await deleteTree(path.dirname(r2.held!.dir))
        check('and can be deleted', r2.ok && !fs.existsSync(path.dirname(r2.held!.dir)))
      }

      // ───── the app closes in the middle ─────
      {
        const half = async (step: 'moving' | 'emptying'): Promise<{ a: Awaited<ReturnType<typeof copy>>; j: Journal }> => {
          const a = await copy()
          put(a.at, '.env', 'only here')
          let j: Journal | null = null
          // Held for ever at this step, as a computer that lost its power would leave it.
          await Promise.race([
            removeCopy({ path: a.at, repo: shop }, hooks({ journal: (x) => ((j = x ?? j), true), between: (s) => (s === (step === 'moving' ? 'moved' : 'noted') ? new Promise<void>(() => undefined) : undefined) })),
            c.until('that step', () => j?.step === step && fs.existsSync(j.held), 20_000).then(() => c.pause(150)),
          ])
          return { a, j: j! }
        }
        const one = await half('moving')
        same('closed after the move: nothing is left to say', await recoverStep(one.j), {})
        check('and the folder is back in its place, untouched', fs.existsSync(path.join(one.a.at, 'src/app.js')) && sh(one.a.at, 'status', '--porcelain') === '' && !leftovers().length)
        const two = await half('emptying')
        fs.rmSync(path.join(two.j.held, 'README.md'))
        const done = await recoverStep(two.j)
        check('closed while space was being freed: that is finished, the rest stays set aside', !!done.gone?.held && files(two.j.held).join() === '.env' && !fs.existsSync(two.a.at), JSON.stringify(done))
        const back = await bringBack({ path: two.a.at, repo: shop, branch: two.a.branch, sha: two.a.sha, key: two.j.key, held: done.gone!.held })
        check('and all of it comes back', back.ok && fs.existsSync(path.join(two.a.at, 'README.md')) && fs.existsSync(path.join(two.a.at, '.env')) && sh(two.a.at, 'status', '--porcelain') === '' && !leftovers().length, JSON.stringify(back))
        const victim = path.join(root, 'victim')
        put(victim, 'x.txt', 'x')
        for (const held of [victim, path.join(victim, HOLD, 'x', 'y'), shop, path.join(victim, HOLD)]) for (const step of ['emptying', 'dropping', 'moving', 'returning'] as const) await recoverStep({ ...two.j, held, step })
        check('a journal that names any other folder is not believed', fs.existsSync(path.join(victim, 'x.txt')) && fs.existsSync(path.join(shop, 'README.md')))
        const three = await half('moving')
        put(three.a.at, 'new.txt', 'made meanwhile')
        const said = await recoverStep(three.j)
        check('another folder in its place is never replaced: both stay, and it is said where', !!said.open?.includes(three.j.held) && fs.existsSync(path.join(three.a.at, 'new.txt')) && fs.existsSync(path.join(three.j.held, 'src/app.js')))
        fs.rmSync(three.a.at, { recursive: true })
        await recoverStep(three.j)
      }

      // ───── a drive that is not plugged in ─────
      {
        const usb = await copy()
        const away = path.join(root, 'unplugged')
        fs.renameSync(usb.at, away)
        const a = await copy()
        check('cleaning one copy does not make git forget another whose folder is away for now', (await see(usb.at)).code === 'missing' && (await remove(a.at)).ok && sh(shop, 'worktree', 'list').includes(path.basename(usb.at)))
        fs.renameSync(away, usb.at)
        check('and that one works again when it is back', sh(usb.at, 'rev-parse', 'HEAD') === usb.sha)
      }

      // ───── the caller's own git environment ─────
      {
        const a = await copy()
        put(a.at, 'idea.txt', 'new')
        const was = { d: process.env.GIT_DIR, w: process.env.GIT_WORK_TREE }
        process.env.GIT_DIR = path.join(shop, '.git')
        process.env.GIT_WORK_TREE = shop
        const s = await see(a.at)
        if (was.d === undefined) delete process.env.GIT_DIR; else process.env.GIT_DIR = was.d
        if (was.w === undefined) delete process.env.GIT_WORK_TREE; else process.env.GIT_WORK_TREE = was.w
        same('a GIT_DIR left in the environment cannot make it look at another folder', s.code, 'uncommitted')
      }

      // ───── the decision on its own ─────
      {
        const base: Facts = { main: false, claim: 'one', tasks: [], neededBy: null, exists: true, sound: true, locked: false, branch: 'task/t1-x', branchSha: 'a', head: 'a', usedBy: null, operation: null, uncommitted: [], hidden: [], submodules: [], onlyHere: 0, ownRefs: false, nested: [], odd: null, lastActive: 0 }
        same('nothing against it', decide(base, 7, 8 * DAY).verdict, 'safe')
        const against: Partial<Facts>[] = [{ main: true }, { claim: 'none' }, { claim: 'unclear' }, { claim: 'looks-like' }, { neededBy: 'x' }, { tasks: [{ status: 'something new', state: 'active', parallel: false, recovering: false }] }, { exists: false }, { sound: false }, { locked: true }, { branch: null }, { branchSha: null }, { branchSha: 'b' }, { taskBranch: 'task/t1-y' }, { usedBy: 'x' }, { operation: 'merge' },
          { uncommitted: ['x'] }, { hidden: ['x'] }, { submodules: ['x'] }, { notThisOne: 'later' }, { notThisOne: 'more' }, { onlyHere: 1 }, { ownRefs: true }, { nested: ['x'] }, { odd: 'x' }, { lastActive: 2 * DAY }, { lastActive: Infinity }, { lastActive: NaN }, { error: 'git said no' }]
        same('any single thing against it is enough', against.filter((x) => decide({ ...base, ...x }, 7, 8 * DAY).verdict === 'safe'), [])
        same('settings: never until chosen, never when null, and never for anything odd', [undefined, 7, 14, 30, null, 0, 1, '7'].map((x) => cleanDays(x)), [null, 7, 14, 30, null, null, null, null])
        same('git’s list is read as git writes it, odd names included', parseList('worktree /a b\0HEAD 1\0branch refs/heads/main\0\0worktree /c\nd\0HEAD 2\0detached\0locked because\0\0').map((w) => [w.branch, w.main, w.locked]), [['main', true, false], [null, false, true]])
      }

      // ───── the words the person decides by ─────
      {
        const l = { exists: true, uncommitted: ['idea.txt'], files: ['.env', 'a', 'b', 'c', 'd'], commits: 2, stamp: '' }
        same('Discard says what is only there, and that it is kept', lossWords(l), 'This task’s own copy goes, with its saved steps. Only here: 2 saved steps that are nowhere else; changes not saved as a step: idea.txt; files left out of the saved steps: .env, a, b, c and 1 more. All of it is kept for 30 days in Settings, Work copies, then deleted.')
        check('says when nothing is, and when it cannot be done', /^This task’s own copy goes, with its saved steps\. It can be brought back for 30 days in Settings/.test(lossWords({ ...l, uncommitted: [], files: [], commits: 0 })) && /^Someone locked it\. It cannot/.test(lossWords({ ...l, blocked: 'Someone locked it.' })))
        const MB = 1024 ** 2
        const held = (items: [string, number][], more = 0) => ({ dir: '', bytes: 0, files: 0, items: items.map(([name, bytes]) => ({ name, bytes })), more })
        same('what was kept names a person’s own files first, and packages in one word', [heldWords(held([['node_modules', 90 * MB], ['out', 9 * MB], ['intro.mp4', 8 * MB], ['.env', 20], ['web/node_modules', 10 * MB]])), heldWords(held([['node_modules', 5 * MB]])), heldWords(held([])), heldWords(held([['.env', 20]], 3))],
          ['intro.mp4 (8 MB), .env, plus installed packages (node_modules, web/node_modules, 100 MB) and build output (out, 9 MB)', 'installed packages (node_modules, 5 MB)', 'a folder with a hidden note or mark on it', '.env and 3 more'])
        check('and so does Discard', /left out of the saved steps: \.env, notes, node_modules \(900 files\), out/.test(lossWords({ ...l, files: ['node_modules (900 files)', 'out', '.env', 'notes'] })))
        same('a copy is called by its task', [{ title: 'Gift cards', branch: 'task/t1-x', path: 'C:\\a\\shop-wt-t1' }, { branch: 'task/t12-blog-index', path: '/a/shop-wt-t12' }, { branch: 'redesign', path: 'C:\\a\\shop-new' }].map(copyName), ['Gift cards', 'Blog index', 'shop-new'])
        same('sizes', [0, 5, 3 * 1024 ** 2, 1.5 * 1024 ** 3, 14 * 1024 ** 3].map(sizeWords), ['0 MB', 'under 1 MB', '3 MB', '1.5 GB', '14 GB'])
        const settings = fs.readFileSync(path.join(process.cwd(), 'src/renderer/src/components/Dialogs.tsx'), 'utf8')
        same('Settings finds it by the words people use', ['worktree', 'clean up old copies', 'tidy finished work copies'].filter((x) => !findSettings(x).slice(0, 3).some((f) => /[Ww]ork copies|own copy/.test(f.setting.label))), [])
        const notice = fs.readFileSync(path.join(process.cwd(), 'src/renderer/src/components/settings/CopiesNotice.tsx'), 'utf8')
        check('and it says what happens to the rest, there and in the notice', [settings, notice].every((x) => /Work saved in your project stays there\. Everything else in (?:the|a) copy is kept for 30 days, then deleted\./.test(x)))
      }

      // ───── all together: two projects, the setting, the timer, the history ─────
      {
        const yard = path.join(root, 'yard')
        const one = project(yard, 'one')
        const two = project(yard, 'two')
        const a = await copy(one)
        const b = await copy(two)
        const dirty = await copy(two)
        put(dirty.at, 'idea.txt', 'new')
        const dataDir = path.join(root, 'data')
        let days: unknown
        let busy = false
        const toasts: string[] = []
        const told: RemovedCopy[] = []
        const host: CopiesHost = { dataDir, demo: false, folders: () => [one, path.join(two, 'src'), b.at, one, path.join(root, 'nothing-here'), '\\\\no-such-server\\share'], known: () => ({ tasks: records(), uses: [] }), days: () => days, busy: () => busy, changed: () => undefined, toast: (_l, t) => void toasts.push(t), onRemoved: (r) => void told.push(r), onBack: (_r, at) => madeAnew(at) }
        const fresh = (): WorkCopies => { const x = new WorkCopies(host); x.now = () => later; return x }
        let w = fresh()
        busy = true
        check('nothing happens while anyone is working', !w.due() && (await w.tick()) === null && fs.existsSync(a.at))
        busy = false
        days = null
        check('nor when it is set to never', !w.due() && (await w.tick()) === null && fs.existsSync(a.at))
        days = undefined
        check('nor before the person has agreed to it', !w.due() && (await w.tick()) === null && fs.existsSync(a.at))
        days = 7
        const run = await w.tick()
        same('one run cleans the finished copies of both projects, and only those', [run?.removed, fs.existsSync(a.at), fs.existsSync(b.at), fs.existsSync(dirty.at), run?.error], [2, false, false, true, undefined])
        check('a short line says so, without asking anything', toasts.length === 1 && /^Cleaned up 2 finished work copies and freed .+\. You can bring them back in Settings/.test(toasts[0]), toasts.join('|'))
        check('not again the same day', !w.due() || (w.view().freeGb ?? 99) < 10)
        const v = w.view()
        same('Settings knows what stays and why', v.copies.filter((x) => x.ours).map((x) => [path.basename(x.path), x.code]), [[path.basename(dirty.at), 'uncommitted']])
        await w.dispose()
        w = fresh()
        const again = w.view().history
        same('after a restart the history is there', again.map((x) => [x.auto, x.branch]).sort(), [[true, a.branch], [true, b.branch]].sort())
        const h = again.find((x) => x.branch === a.branch)!
        const back = await w.back(h.id)
        check('Bring back from the history', back.ok && sh(a.at, 'rev-parse', 'HEAD') === a.sha && !(await w.back(h.id)).ok)
        busy = true
        w.between = undefined
        const manual = await w.clean('button')
        check('the button works while others work elsewhere, by the same rules', manual.removed === 1 && !fs.existsSync(a.at) && fs.existsSync(dirty.at), JSON.stringify(manual))
        busy = false
        const x1 = await copy(one)
        const x2 = await copy(one)
        w.between = (s, at) => { if (s === 'moved') put(path.join(yard, path.basename(at)), 'sneaky.txt', 'someone wrote here again') }
        const stopped = await w.clean('button')
        check('the first surprise ends the run: the next copy is not even tried', stopped.removed === 0 && !!stopped.error && fs.existsSync(x2.at) && fs.existsSync(path.join(x1.at, 'sneaky.txt')), JSON.stringify(stopped))
        w.between = undefined
        fs.rmSync(x1.at, { recursive: true, force: true })
        await w.dispose()
        const w3 = fresh()
        await w3.recover()
        check('and the next start puts the first one back', fs.existsSync(path.join(x1.at, 'src/app.js')) && !leftovers(yard).length)
        await w3.dispose()
        {
          const p = project(path.join(root, 'queue'), 'shop')
          const list = [await copy(p), await copy(p), await copy(p)]
          const merged = await copy(p)
          const by = await mergeWorktree(merged.wt, 'Merge')
          tasks = [note({ ...merged.wt, state: 'merged', mergeSha: (by as { sha?: string }).sha }, 'done')]
          const q = new WorkCopies({ ...host, dataDir: path.join(root, 'queue-data'), folders: () => [p] })
          q.now = () => later
          // Not yet old enough to go by itself, so only the merge removes it.
          fs.utimesSync(path.join(merged.at, 'README.md'), new Date(later), new Date(later))
          const order: string[] = []
          let asked: Promise<unknown> | undefined
          q.between = (s) => { if (s === 'deleted') { order.push('folder'); asked ??= q.settle(merged.wt).then((r) => order.push(r.ok ? 'merge done' : r.why)) } }
          const all = await q.clean('button')
          await asked
          check('a merge pressed during a clean-up waits for one folder, not for all of them', all.removed === 3 && list.every((x) => !fs.existsSync(x.at)) && !fs.existsSync(merged.at) && order.indexOf('merge done') > 0 && order.indexOf('merge done') < order.length - 1, order.join(', '))
          await q.dispose()
          tasks = []
        }
        const demo = new WorkCopies({ ...host, demo: true })
        check('the scripted team never cleans up by itself', !demo.due())
        await demo.dispose()
      }

      // ───── in the app: records follow, and demo runs leave real projects alone ─────
      {
        const { hub } = await c.freshHub('cleanup81')
        try {
          const chat = hub.createChat({ cwd: shop, title: 'Prices' })
          const a = await copy()
          hub['tasksOf'](chat.id).push({ id: 't1', chatId: chat.id, title: 'Raise the price', brief: '', from: c.leadId, to: c.leadId, status: 'failed', createdAt: 1, finishedAt: 1, worktree: a.wt } as never)
          hub.copies.now = () => later
          const r = await hub.copies.clean('button')
          const t = hub['findTask'](chat.id, 't1')!
          check('a stopped task’s record says its folder was cleaned up, and keeps the branch', r.removed >= 1 && !fs.existsSync(a.at) && t.worktree!.state === 'kept' && !!t.worktree!.cleanedAt && t.worktree!.branch === a.branch, JSON.stringify(r))
          const b = await hub.copies.back(hub.copies.view().history.find((x) => x.taskId === 't1')!.id)
          check('and follows it back', b.ok && t.worktree!.state === 'active' && !t.worktree!.cleanedAt && t.worktree!.path === a.at)
          // The checkout this runs from, as a person's project would be.
          const real = process.cwd()
          const before = sh(real, 'worktree', 'list')
          const H = hub as unknown as { inRepo(dir: string, refresh?: boolean): boolean; copyFolders(): string[] }
          check('the scripted team never sees a real checkout as a place for task copies', !H.inRepo(path.join(real, 'scripts/visual/northwind57'), true) && !H.inRepo(real, true) && H.inRepo(shop, true))
          const T = hub as unknown as { throwaway(dir: string): boolean }
          same('its own throwaway projects are the only exception', [path.join(real, '.shots', 'run', 'shop'), shop, real, path.join(real, 'src'), path.join(real, '.shots')].map((d) => T.throwaway(d)), [true, true, false, false, false])
          hub.createChat({ cwd: real, title: 'A real project' })
          check('nor looks there for something to clean', !H.copyFolders().includes(real) && sh(real, 'worktree', 'list') === before)
        } finally {
          await hub.dispose()
        }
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

export const staying = (c: Ctx): Promise<void> => cleanup81(c, 'stays')
export const going = (c: Ctx): Promise<void> => cleanup81(c, 'goes')
