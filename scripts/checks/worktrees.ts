// Each coding task in its own git worktree, reviewed and merged from the window (src/main/worktrees.ts).
// The git part runs against real throwaway repositories; the hub part runs the scripted demo team,
// whose task "work" is written into the worktree by demoWorktreeWork.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { mock } from 'node:test'
import os from 'node:os'
import path from 'node:path'
import type { Account, Chat, Task, TaskWorktree } from '../../src/shared/types'
import { WorkCopies } from '../../src/main/copies'
import { dropMerged } from '../../src/main/worktree-clean'
import { createWorktree, diffOf, mergeWorktree, repoOf, reviewWorktree, slug } from '../../src/main/worktrees'
import type { Checks } from './ctx'
import { gitRoot } from '../replay/extract'

const sh = (cwd: string, ...args: string[]): string => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd, windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const who = ['-c', 'user.name=Check', '-c', 'user.email=check@localhost']

/** A small repository on branch main with one commit, in its own temp folder (worktrees go next to it). */
function repo(root: string, name: string): string {
  const dir = path.join(root, name)
  fs.mkdirSync(dir, { recursive: true })
  sh(dir, 'init', '-q', '-b', 'main')
  // In the repository's own config, so its worktrees (made by the app with the machine's git settings) check files out the same way:
  // with the global core.autocrlf=true a worktree would get CRLF files, and a later `add -A` here could commit the line endings as a change.
  sh(dir, 'config', 'core.autocrlf', 'false')
  fs.writeFileSync(path.join(dir, 'README.md'), '# Shop\n\nLine one.\nLine two.\n')
  fs.writeFileSync(path.join(dir, 'app.js'), 'export const price = 10\n')
  sh(dir, 'add', '-A')
  sh(dir, ...who, 'commit', '-q', '-m', 'start')
  return dir
}

const checks: Checks = async (c) => {
  const { check, same } = c
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-wt-check-'))
  // Exercise both sides of the 3 GB guard regardless of the host drive. All Git operations stay real.
  const stat = fs.statfsSync
  let available = 2
  const drive = mock.method(fs, 'statfsSync', (dir: string, options?: {bigint?: false}) => {
    const result = stat(dir, options)
    // Git canonicalizes the temp prefix (drive casing on Windows, /private on macOS).
    if (typeof dir === 'string' && path.basename(dir) === path.basename(root)) {
      return { ...result, bavail: Math.ceil(available * 1024 ** 3 / result.bsize) }
    }
    return result
  })
  const copies = new WorkCopies({
    dataDir: path.join(root, 'copies-data'), demo: true, folders: () => [], known: () => ({ tasks: [], uses: [] }), days: () => null, busy: () => false,
    changed: () => undefined, toast: () => undefined, onRemoved: () => undefined, onBack: () => undefined,
  })
  /** As the person's Discard does it: shown what goes, then confirmed. */
  const discard = async (wt: TaskWorktree) => copies.discard(wt, (await copies.loss(wt)).stamp)
  /** As a finished merge does it. */
  const settle = async (wt: TaskWorktree) => {
    const r = await copies.settle(wt)
    if (r.ok) await dropMerged(wt)
    return r
  }
  try {
    // ───── the git side ─────
    same('a slug is short, lowercase and plain', slug('Fix the Čekout bug: totals & VAT!'), 'fix-the-cekout-bug-totals-vat')
    const plain = path.join(root, 'plain')
    fs.mkdirSync(plain)
    check('a folder that is not a repository is not one', (await repoOf(plain)) === null)
    let threw = ''
    await createWorktree({ cwd: plain, taskId: 't1', title: 'x' }).catch((e: Error) => (threw = e.message))
    check('no worktree is made outside a repository, with a plain reason', /not a git repository/.test(threw), threw)

    const shop = repo(root, 'shop')
    const low = await createWorktree({ cwd: shop, taskId: 'low', title: 'Not enough space' }).then(() => '', (e: Error) => e.message)
    check('a drive with 2 GB free refuses the checkout before writing', /Only 2 GB/.test(low) && !fs.existsSync(path.join(root, 'shop-wt-low')), low)
    available = 5
    const wt = await createWorktree({ cwd: shop, taskId: 't1', title: 'Raise the price' })
    same('the worktree goes next to the project, named <project>-wt-<task>', path.basename(wt.path), 'shop-wt-t1')
    check('and exists, checked out on a branch of its own', fs.existsSync(path.join(wt.path, 'app.js')) && sh(wt.path, 'branch', '--show-current') === 'task/t1-raise-the-price', sh(wt.path, 'branch', '--show-current'))
    same('it remembers the branch it came from', [wt.base, wt.baseSha], ['main', sh(shop, 'rev-parse', 'HEAD')])
    check('the project folder itself is untouched', sh(shop, 'status', '--porcelain') === '' && sh(shop, 'branch', '--show-current') === 'main')
    const again = await createWorktree({ cwd: shop, taskId: 't1', title: 'Raise the price' })
    check('a second worktree for the same task id gets a free name and branch', again.path !== wt.path && again.branch !== wt.branch, `${again.path} ${again.branch}`)
    await discard(again)

    // Work in the worktree: one commit, one file left uncommitted.
    fs.writeFileSync(path.join(wt.path, 'app.js'), 'export const price = 12\n')
    sh(wt.path, 'add', '-A')
    sh(wt.path, ...who, 'commit', '-q', '-m', 'Raise the price to 12')
    fs.writeFileSync(path.join(wt.path, 'NOTES.md'), 'Price raised.\n')
    const r = await reviewWorktree(wt)
    same('the review lists every changed file, committed or not', r.files.map((f) => `${f.status}:${f.path}`), ['modified:app.js', 'untracked:NOTES.md'])
    const app = r.files.find((f) => f.path === 'app.js')
    same('with line counts', [app?.added, app?.removed], [1, 1])
    same('the commits on the branch', r.commits.map((x) => x.subject), ['Raise the price to 12'])
    same('the uncommitted file is counted', r.uncommitted, 1)
    same('and it would merge cleanly', r.conflicts, [])
    check('the diff of one file is the change since the branch left main', /-export const price = 10\n\+export const price = 12/.test(await diffOf(wt, 'app.js')))
    check('an untracked file shows whole, as added', /\+Price raised\./.test(await diffOf(wt, 'NOTES.md')))
    same('nothing outside the worktree can be read through it', await diffOf(wt, '../shop/README.md'), '')

    const merged = await mergeWorktree(wt, 'Merge task t1')
    check('merging into main, which the project folder has checked out, works there', merged.ok && merged.how === 'checkout', JSON.stringify(merged))
    check('the project folder now has the work, uncommitted leftovers included', fs.readFileSync(path.join(shop, 'app.js'), 'utf8').includes('12') && fs.existsSync(path.join(shop, 'NOTES.md')))
    check('as a merge commit', sh(shop, 'log', '-1', '--format=%s %P').startsWith('Merge task t1 ') && sh(shop, 'log', '-1', '--format=%P').split(' ').length === 2)
    await settle(wt)
    check('afterwards the worktree folder and its branch are gone', !fs.existsSync(wt.path) && !sh(shop, 'branch', '--list', wt.branch))

    // ───── a conflict: nothing changes ─────
    const wt2 = await createWorktree({ cwd: shop, taskId: 't2', title: 'Reword the readme' })
    fs.writeFileSync(path.join(wt2.path, 'README.md'), '# Shop\n\nLine one, reworded by the task.\nLine two.\n')
    sh(wt2.path, 'add', '-A')
    sh(wt2.path, ...who, 'commit', '-q', '-m', 'Reword line one')
    fs.writeFileSync(path.join(shop, 'README.md'), '# Shop\n\nLine one, changed on main meanwhile.\nLine two.\n')
    sh(shop, 'add', '-A')
    sh(shop, ...who, 'commit', '-q', '-m', 'Change line one on main')
    const head = sh(shop, 'rev-parse', 'HEAD')
    const r2 = await reviewWorktree(wt2)
    same('the review sees the conflict before anyone merges', r2.conflicts, ['README.md'])
    same('and that main moved on since', r2.behind, 1)
    const refused = await mergeWorktree(wt2, 'Merge task t2')
    check('a merge that would conflict is refused, naming the files', !refused.ok && JSON.stringify(refused.conflicts) === '["README.md"]', JSON.stringify(refused))
    check('and changes nothing: main, the project folder and the worktree are as they were', sh(shop, 'rev-parse', 'HEAD') === head && sh(shop, 'status', '--porcelain') === '' && fs.existsSync(wt2.path))

    // ───── discard ─────
    const gone = await discard(wt2)
    check('discarding removes the worktree and deletes its branch, work and all', gone.ok && !fs.existsSync(wt2.path) && !sh(shop, 'branch', '--list', wt2.branch))

    // A teammate linked a folder outside into its worktree (node_modules to the project's copy, say):
    // removing the worktree must take the link away, never what it points to.
    const precious = path.join(root, 'precious', 'dist')
    fs.mkdirSync(precious, { recursive: true })
    fs.writeFileSync(path.join(precious, 'electron.exe'), 'not to be lost')
    const linked = await createWorktree({ cwd: shop, taskId: 't9', title: 'Linked dependencies' })
    fs.mkdirSync(path.join(linked.path, 'node_modules', 'electron'), { recursive: true })
    fs.symlinkSync(precious, path.join(linked.path, 'node_modules', 'electron', 'dist'), 'junction')
    const unlinked = await discard(linked)
    check('removing a worktree with a junction in it leaves the junction target untouched', unlinked.ok && !fs.existsSync(linked.path) && fs.readFileSync(path.join(precious, 'electron.exe'), 'utf8') === 'not to be lost')

    // ───── a base branch that is not checked out anywhere ─────
    const wt3 = await createWorktree({ cwd: shop, taskId: 't3', title: 'Add a test' })
    fs.writeFileSync(path.join(wt3.path, 'app.test.js'), "import { price } from './app.js'\n")
    sh(wt3.path, 'add', '-A')
    sh(wt3.path, ...who, 'commit', '-q', '-m', 'Add a test')
    sh(shop, 'switch', '-q', '-c', 'dev')
    const viaRef = await mergeWorktree(wt3, 'Merge task t3')
    check('with main checked out nowhere, the merge moves the branch in git alone', viaRef.ok && viaRef.how === 'ref' && sh(shop, 'show', 'main:app.test.js').includes('price'), JSON.stringify(viaRef))
    check('and the project folder, on another branch, is left alone', sh(shop, 'branch', '--show-current') === 'dev' && !fs.existsSync(path.join(shop, 'app.test.js')))
    await settle(wt3)
    sh(shop, 'switch', '-q', 'main')

    // Detached HEAD: no branch to come back to.
    sh(shop, 'checkout', '-q', '--detach')
    threw = ''
    await createWorktree({ cwd: shop, taskId: 't4', title: 'x' }).catch((e: Error) => (threw = e.message))
    check('a project on no branch gets no worktree, with the reason', /no branch/.test(threw), threw)
    sh(shop, 'switch', '-q', 'main')

    // ───── the hub: tasks get worktrees, the lead is told, review, merge, send back, discard ─────
    const { hub } = c
    const H = hub as unknown as {
      inRepo(cwd: string, refresh?: boolean): boolean
      assign(chat: Chat, from: Account, args: { to: string; title: string; brief: string; worktree?: boolean }): string
      tasksOf(id: string): Task[]
    }
    const member = hub.accounts.accounts.find((x) => x.id !== c.leadId && x.enabled && !x.spawned)
    if (!member) throw new Error('the demo team has only a lead')
    const proj = repo(root, 'storefront')
    // A project may live under an unrelated checkout. Match Git's discovery boundary even in the cached fast path.
    const outer = repo(root, 'outer')
    const nested = path.join(outer, 'scratch', 'project')
    fs.mkdirSync(nested, { recursive: true })
    check('before a ceiling is set the containing checkout is visible', H.inRepo(nested))
    const ceiling = process.env.GIT_CEILING_DIRECTORIES
    try {
      process.env.GIT_CEILING_DIRECTORIES = [ceiling, outer + path.sep].filter(Boolean).join(path.delimiter)
      let outsideGit = false
      try { sh(nested, 'rev-parse', '--show-toplevel') } catch { outsideGit = true }
      check('Git really stops before the containing checkout', outsideGit)
      check('the same boundary protects task assignment and replay', !H.inRepo(nested) && !gitRoot(nested))
      check('a project opened directly at the boundary is still usable', H.inRepo(outer) && !!gitRoot(outer))
      sh(nested, 'init', '-q', '-b', 'main')
      check('a new project in the open chat is found when assigning work', H.inRepo(nested, true) && !!gitRoot(nested))
    } finally {
      if (ceiling === undefined) delete process.env.GIT_CEILING_DIRECTORIES
      else process.env.GIT_CEILING_DIRECTORIES = ceiling
    }
    const chat = hub.createChat({ cwd: proj })
    check("the lead's briefing in a repository says tasks get worktrees and not to merge them", /own worktree and branch/.test(hub.briefingText(chat.id, c.leadId)) && /Do not make worktrees or merge task branches/.test(hub.briefingText(chat.id, c.leadId)))
    const outside = hub.createChat({ cwd: c.work })
    check('outside a repository it keeps the old advice', !/own worktree and branch/.test(hub.briefingText(outside.id, c.leadId)))

    const task = (id: string): Task => H.tasksOf(chat.id).find((t) => t.id === id) as Task
    const said = H.assign(chat, c.lead, { to: member.name, title: 'Build the pricing page', brief: 'Build the pricing page with three tiers.' })
    check('handing out a coding task works as before', /Task t1 is with/.test(said), said)
    await c.until('the task to have its worktree', () => task('t1')?.worktree?.state === 'active', 30_000)
    const w1 = task('t1').worktree!
    check('a coding task gets a worktree next to the project, on task/<id>-<slug>', fs.existsSync(w1.path) && path.basename(w1.path) === 'storefront-wt-t1' && w1.branch === 'task/t1-build-the-pricing-page', `${w1.path} ${w1.branch}`)
    await c.until('the teammate to have finished', () => task('t1').status === 'done', 60_000)
    const note = (hub as unknown as { worktreeNote(t: Task): string }).worktreeNote(task('t1'))
    check('the teammate is told where to work, to commit there, and not to merge or push', note.includes(w1.path) && /Commit your work on that branch/.test(note) && /Do not merge it, push it/.test(note), note)
    check('the report tells the lead the work waits for the user to review and merge', /The user reviews it and merges it into `main`/.test(task('t1').result || ''), task('t1').result)
    await c.until('the demo work to be committed in the worktree', () => sh(w1.path, 'log', '-1', '--format=%s') === 'Mention the pricing page in the README', 30_000)
    const rv = await hub.worktreeReview(chat.id, 't1')
    check('the review pane gets the files and commits', !!rv && rv.files.some((f) => f.path === 'src/pages/Pricing.tsx') && rv.commits.length === 2 && rv.conflicts?.length === 0, JSON.stringify(rv?.files.map((f) => f.path)))
    check('and one file diff', /\+export function Pricing\(\)/.test(await hub.worktreeDiff(chat.id, 't1', 'src/pages/Pricing.tsx')))

    // Ask for changes: back to the same teammate, in the same worktree.
    const back = await hub.worktreeChanges(chat.id, 't1', 'Show the yearly price as well.')
    check('asking for changes sends the task back', back.ok && (task('t1').status === 'queued' || task('t1').status === 'running'), JSON.stringify(back))
    await c.until('the teammate to have finished again', () => task('t1').status === 'done', 60_000)
    same('in the same worktree, one round counted', [task('t1').worktree!.path, task('t1').worktree!.rounds], [w1.path, 1])
    check('the feedback reached the teammate with the task', c.rows(chat, member.id).filter((i) => i.kind === 'peer' && i.taskId === 't1').length >= 2)

    // Pressed at the same moment: merging holds the task from the press on.
    const merging = hub.worktreeMerge(chat.id, 't1')
    const meanwhile = await Promise.all([hub.worktreeChanges(chat.id, 't1', 'One more thing.'), hub.worktreeDiscard(chat.id, 't1'), hub.worktreeMerge(chat.id, 't1')])
    const m = await merging
    same('while it is merged it cannot be sent back, discarded or merged again', [meanwhile.map((r) => r.ok), task('t1').status, task('t1').worktree!.rounds], [[false, false, false], 'done', 1])
    check('merging from the review puts the work into main in the project folder', m.ok && fs.existsSync(path.join(proj, 'src', 'pages', 'Pricing.tsx')), JSON.stringify(m))
    check('the worktree is then removed and the task says merged', task('t1').worktree!.state === 'merged' && !fs.existsSync(w1.path))
    check('whoever handed it out sees that in their transcript', c.rows(chat, c.leadId).some((i) => i.kind === 'notice' && /You merged "Build the pricing page"/.test(i.text || '')))
    same('a second merge is refused', (await hub.worktreeMerge(chat.id, 't1')).ok, false)

    // Opt-outs.
    H.assign(chat, c.lead, { to: member.name, title: 'Fix the totals bug', brief: 'Fix it in the project folder.', worktree: false })
    H.assign(chat, c.lead, { to: member.name, title: 'Research competitor prices', brief: 'Three sources.' })
    await c.until('both to have started', () => task('t2')?.status !== 'queued' && task('t3')?.status !== 'queued', 60_000)
    check('a task handed out with worktree: false works in the project folder', !task('t2').worktree)
    check('research gets no worktree', !task('t3').worktree)
    hub.setChatWorktrees(chat.id, false)
    check('turning worktrees off for a chat changes its briefing back', !/own worktree and branch/.test(hub.briefingText(chat.id, c.leadId)))
    H.assign(chat, c.lead, { to: member.name, title: 'Implement the checkout endpoint', brief: 'Code.' })
    await c.until('it to have started', () => task('t4')?.status !== 'queued', 60_000)
    check('a coding task in a chat with worktrees off gets none', !task('t4').worktree)
    hub.setChatWorktrees(chat.id, true)

    // Discard.
    // A teammate other than the one still working through t2 to t4, so this does not wait behind them.
    const other = hub.accounts.accounts.find((x) => x.id !== c.leadId && x.id !== member.id && x.enabled && !x.spawned) || member
    H.assign(chat, c.lead, { to: other.name, title: 'Refactor the cart', brief: 'Code.' })
    await c.until('its worktree', () => task('t5')?.worktree?.state === 'active', 30_000)
    await c.until('it to be done', () => task('t5').status === 'done', 180_000)
    const w5 = task('t5').worktree!
    // The demo writes and commits its "work" just after the task ends; discarding in the middle of that commit would find the folder busy.
    await c.until('the demo work to be committed in the worktree', () => sh(proj, 'rev-list', '--count', `main..${w5.branch}`) !== '0' && sh(w5.path, 'status', '--porcelain') === '', 30_000)
    const confirm = async () => hub.worktreeDiscard(chat.id, 't5', (await hub.worktreeLoss(chat.id, 't5'))?.stamp)
    // Pressed at the same moment: what is being discarded cannot be brought in or sent back.
    const stamp = (await hub.worktreeLoss(chat.id, 't5'))?.stamp
    const going = hub.worktreeDiscard(chat.id, 't5', stamp)
    const against = await Promise.all([hub.worktreeMerge(chat.id, 't5'), hub.worktreeChanges(chat.id, 't5', 'One more thing.')])
    let d = await going
    same('while it is discarded it cannot be merged or sent back', [against.map((r) => r.ok), task('t5').status], [[false, false], 'done'])
    // The scripted team makes the very same commit on another task's branch, in the same second. What only this branch
    // holds then changes under the question, which is shown again, as in the window.
    if (!d.ok && d.loss && !d.loss.blocked) d = await confirm()
    check('discarding from the review removes the folder and branch', d.ok && !fs.existsSync(w5.path) && !sh(proj, 'branch', '--list', w5.branch) && task('t5').worktree!.state === 'discarded', JSON.stringify(d))
    const sum = await hub.worktreeSummary()
    check('Settings can count what waits', typeof sum.waiting === 'number')
    await c.until('the chat to be quiet', () => c.idle(chat), 60_000)
  } finally {
    drive.mock.restore()
    await copies.dispose()
    try {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 })
    } catch {
      /* a temp folder the system cleans */
    }
  }
}

export default checks
