// Many hands, one result (10.0, part C): finished parts go into the job's own branch by themselves once the checks pass
// with everything together; a follow-up starts from there; a clash goes to one named agent; the person's branch and what
// lies uncommitted in their folder stay as they are until "Take it". Real git in throwaway folders, scripted programs.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Hub } from '../../src/main/hub'
import { Engine } from '../../src/main/engine'
import { Join, quickChecks } from '../../src/main/engine/join'
import type { EngineHost } from '../../src/main/engine/part'
import { engineHost } from './engine-host'
import type { AgentRuntime, RuntimeEvent, RuntimeHost } from '../../src/main/providers/types'
import type { AgentSession } from '../../src/main/session'
import { createWorktree } from '../../src/main/worktrees'
import type { Account, Chat, Task } from '../../src/shared/types'
import type { Ctx } from './ctx'

let root = ''
/** Every app begun here ends here, also when a check stops early: an open file would hold the folder. */
const hubs = new Set<Hub>()
const git = (cwd: string, ...a: string[]): string => execFileSync('git', ['-c', 'user.name=Demo', '-c', 'user.email=demo@localhost', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const read = (...p: string[]): string => fs.readFileSync(path.join(...p), 'utf8').replace(/\r/g, '')
const has = (...p: string[]): boolean => fs.existsSync(path.join(...p))

/** A small shop: a list everybody has to add a line to, and a check that fails when a price is no number. */
function shop(name: string, checks = true): string {
  const at = path.join(root, name)
  fs.mkdirSync(at, { recursive: true })
  git(at, 'init', '-q', '-b', 'main')
  git(at, 'config', 'core.autocrlf', 'false')
  // Newer ones tidy up in the background after a commit, and the folder is copied meanwhile.
  git(at, 'config', 'gc.auto', '0')
  git(at, 'config', 'maintenance.auto', 'false')
  git(at, 'config', 'user.name', 'Demo')
  git(at, 'config', 'user.email', 'demo@localhost')
  fs.writeFileSync(path.join(at, 'menu.txt'), 'top\nmiddle\nend\n')
  fs.writeFileSync(path.join(at, 'notes.txt'), 'mine\n')
  if (checks) {
    fs.writeFileSync(path.join(at, 'package.json'), JSON.stringify({ name: 'shop', scripts: { typecheck: 'node check.mjs' } }))
    fs.writeFileSync(path.join(at, 'check.mjs'), "import fs from 'node:fs'\nfor (const f of fs.readdirSync('.')) if (f.endsWith('.price') && !(Number(fs.readFileSync(f, 'utf8')) > 0)) { console.error(f + ' is no price'); process.exit(1) }\n")
  }
  git(at, 'add', '.')
  git(at, 'commit', '-qm', 'The shop')
  return at
}

const programs = new Map<string, Fake>()
class Fake implements AgentRuntime {
  readonly host: RuntimeHost
  heard: string[]
  gone = false
  constructor(readonly s: AgentSession, private does: (s: AgentSession, text: string) => string | null) {
    this.host = s.runtimeHost()
    this.heard = programs.get(s.key)?.heard ?? []
    programs.set(s.key, this)
  }
  say(ev: RuntimeEvent): void { if (!this.gone) this.host.emit(ev) }
  send(i: { text: string }): void {
    this.heard.push(i.text)
    this.say({ type: 'session', sessionId: 'demo' })
    setTimeout(() => {
      const report = this.does(this.s, i.text)
      if (report !== null) this.finish(report)
    }, 5)
  }
  finish(text: string): void { this.say({ type: 'turn-end', status: 'done', resultText: text, durationMs: 1 }) }
  async interrupt(): Promise<void> { this.say({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) }
  async setPermission(): Promise<void> {}
  dispose(): void { this.gone = true }
}

async function start(name: string, does: (s: AgentSession, text: string) => string | null): Promise<Hub> {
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

export default async function join10(c: Ctx, only = ''): Promise<void> {
  root = path.join(os.tmpdir(), `ensemble-auto-join10-${process.pid}-${only || 'all'}`)
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  fs.mkdirSync(root, { recursive: true })
  const was = console.error
  try {
    small(c)
    if (!only || only === 'twelve') await twelve(c)
    console.error = () => undefined
    if (!only || only === 'killed') await killed(c)
    if (!only || only === 'lead') await leads(c)
    console.error = was
    if (!only || only === 'stop') await stopAndTurns(c)
    if (!only || only === 'twice') await twice(c)
  } finally {
    console.error = was
    for (const h of hubs) await h.dispose().catch(() => undefined)
    hubs.clear()
    try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }) } catch { /* the next run takes it away */ }
  }
}

function small(c: Ctx): void {
  const at = path.join(root, 'scripts')
  fs.mkdirSync(at, { recursive: true })
  const scripts = (s: Record<string, string>): void => fs.writeFileSync(path.join(at, 'package.json'), JSON.stringify({ scripts: s }))
  c.same('join: a folder without scripts has no quick checks', quickChecks(at), [])
  scripts({ test: 'x', typecheck: 'x', lint: 'x' })
  c.same('join: the type check counts as quick, the tests only once this computer saw them end soon', [quickChecks(at), quickChecks(at, () => true), quickChecks(at, () => false)], [['npm run typecheck'], ['npm run typecheck', 'npm run test'], ['npm run typecheck']])
  scripts({ test: 'x', 'test:unit': 'x' })
  c.same('join: quick tests by name go before all of them', quickChecks(at, () => true), ['npm run test:unit'])
}

/** Twelve parts by several agents: three change the line another one changed, one breaks the check, two build on others. */
async function twelve(c: Ctx): Promise<void> {
  const { check, same } = c
  const repo = shop('twelve')
  const seen: Record<string, boolean> = {}
  const asked: { task: string; by: string; what: 'clash' | 'red' }[] = []
  let hub!: Hub
  let chat!: Chat
  /** What each part does in its own copy, by its number. */
  const work = (n: number, at: string): void => {
    fs.writeFileSync(path.join(at, `part${n}.txt`), `part ${n}\n`)
    // 3, 6 and 9 all change the line that 1 changed. 12 as well as 2 add to files of their own.
    if ([1, 3, 6, 9].includes(n)) fs.writeFileSync(path.join(at, 'menu.txt'), read(at, 'menu.txt').replace(/^middle.*$/m, `middle, ${n}`))
    if (n === 5) fs.writeFileSync(path.join(at, 'tea.price'), 'much')
    if (n === 11) seen.elevenSeesOne = has(at, 'part1.txt') && read(at, 'menu.txt').includes('1')
    if (n === 12) seen.twelveSeesFiveRepaired = has(at, 'tea.price') && read(at, 'tea.price') === '4'
  }
  hub = await start('twelve', (s, text) => {
    const task = s.currentTaskId ? hub['findTask'](chat.id, s.currentTaskId) : undefined
    if (!task?.worktree) return 'Understood.'
    const at = task.worktree.path
    const n = Number(/Part (\d+)/.exec(task.title)![1])
    if (/run `git merge (ensemble\/\S+)`/.test(text)) {
      const branch = /run `git merge (ensemble\/\S+)`/.exec(text)![1]
      const red = text.includes('is no price')
      asked.push({ task: task.id, by: s.account.id, what: red ? 'red' : 'clash' })
      try { git(at, 'merge', '--no-edit', branch) } catch { /* the clash that was announced */ }
      if (red) fs.writeFileSync(path.join(at, 'tea.price'), '4')
      else {
        const nums = [...new Set([...read(at, 'menu.txt').matchAll(/middle([\d, ]*)/g)].flatMap((m) => m[1].match(/\d+/g) || []))]
        fs.writeFileSync(path.join(at, 'menu.txt'), `top\nmiddle, ${nums.sort((a, b) => Number(a) - Number(b)).join(', ')}\nend\n`)
      }
      git(at, 'add', '-A')
      git(at, 'commit', '-qm', `Together with the others (${n})`)
      return 'Outcome: done. The two are put together.'
    }
    work(n, at)
    // Every second one forgets to commit.
    if (n % 2) { git(at, 'add', '-A'); git(at, 'commit', '-qm', `Part ${n}`) }
    return `Outcome: done. Part ${n} is built.`
  })
  chat = hub.createChat({ cwd: repo, title: 'Northwind shop' })
  const lead = hub['lead'](chat)!
  const mates = matesOf(hub, chat)
  // What the person has lying about, not committed.
  fs.writeFileSync(path.join(repo, 'notes.txt'), 'mine, and more\n')
  const before = [git(repo, 'rev-parse', 'main'), git(repo, 'status', '--porcelain'), read(repo, 'menu.txt')]
  for (let n = 1; n <= 12; n++) {
    hub['assign'](chat, lead, { to: mates[n % mates.length].name, title: `Build part ${n} (Part ${n})`, brief: `Build part ${n} of the shop's code.`, worktree: true, ...(n === 11 ? { after: ['t1'] } : n === 12 ? { after: ['t5'] } : {}) })
  }
  const job = (): NonNullable<ReturnType<typeof hub.engine.jobOf>> => hub.engine.jobs.lastOf(chat.id)!
  await c.until('twelve parts are in', () => (job()?.parts || []).filter((p) => p.state === 'joined').length === 12, 300_000).catch((e: Error) => { throw new Error(`${e.message} ${JSON.stringify([hub.tasksOf(chat.id).map((t) => `${t.id} ${t.status} ${t.worktree?.rounds || 0}`), job()?.parts.map((p) => `${p.taskId} ${p.state}`), job()?.log?.map((l) => l.text), asked])}`) })
  const j = job()
  same('join: twelve parts by several agents are in one result, by themselves', [j.parts.map((p) => p.state).filter((s) => s === 'joined').length, hub.tasksOf(chat.id).every((t) => t.status === 'done')], [12, true])
  const all = git(repo, 'ls-tree', '--name-only', j.result!.branch).split('\n')
  check('join: the result has every part, what was left uncommitted included', Array.from({ length: 12 }, (_, i) => `part${i + 1}.txt`).every((f) => all.includes(f)), all.join(' '))
  same('join: three planted clashes: every one was put together, nothing of either side lost', git(repo, 'show', `${j.result!.branch}:menu.txt`).split('\n')[1], 'middle, 1, 3, 6, 9')
  const clashes = asked.filter((a) => a.what === 'clash')
  check('join: each clash went to one agent, the author of the later part', clashes.length >= 3 && clashes.every((a) => hub['findTask'](chat.id, a.task)!.to === a.by) && new Set(clashes.map((a) => a.task)).size === 3, JSON.stringify(asked))
  same('join: a part that breaks the check with everything together goes back and is not in until it is right', [asked.filter((a) => a.what === 'red').map((a) => a.task), git(repo, 'show', `${j.result!.branch}:tea.price`)], [['t5'], '4'])
  same('join: a follow-up starts from what it waited for, repaired', [seen.elevenSeesOne, seen.twelveSeesFiveRepaired], [true, true])
  same('join: until "Take it" the person’s branch, their files and what they had not committed are as they were', [git(repo, 'rev-parse', 'main'), git(repo, 'status', '--porcelain'), read(repo, 'menu.txt')], before)
  const told = programs.get(`${chat.id}:${lead.id}`)!.heard.join('\n')
  await c.until('the lead hears of the whole', () => /All \d+ parts are in one result/.test(programs.get(`${chat.id}:${lead.id}`)!.heard.join('\n')) || /All \d+ parts/.test(told), 20_000)
  same('join: one part cannot be merged on its own any more', (await hub.worktreeMerge(chat.id, 't2')).ok, false)
  check('join: the copy the parts are put together in is not cleaned up', hub['foldersInUse']().some((f) => f.dir === j.result!.copy))
  // The lead changes something in the joined copy itself.
  fs.writeFileSync(path.join(j.result!.copy, 'sign.txt'), 'open\n')
  await c.until('all is quiet', () => c.idle ? ![...hub['sessions'].values()].some((s) => s.busy) : true, 20_000)
  // Something of the person's own that is in the way: refused in words, nothing changed.
  fs.writeFileSync(path.join(repo, 'menu.txt'), 'my own top\nmiddle\nend\n')
  const no = await hub.engine.api.jobTake(j.id)
  same('join: "Take it" does not run over what the person has not committed', [no.ok, /not saved in git yet/.test(no.ok ? '' : no.why), git(repo, 'rev-parse', 'main'), read(repo, 'menu.txt').split('\n')[0]], [false, true, before[0], 'my own top'])
  git(repo, 'checkout', '--', 'menu.txt')
  const yes = await hub.engine.api.jobTake(j.id)
  same('join: "Take it" brings all of it onto the person’s branch, and leaves their own changes alone', [yes.ok, job().state, has(repo, 'part12.txt'), read(repo, 'sign.txt'), read(repo, 'menu.txt').split('\n')[1], git(repo, 'status', '--porcelain')], [true, 'taken', true, 'open\n', 'middle, 1, 3, 6, 9', before[1]])
  check('join: the joined copy is gone, and each task says that it is in', !has(j.result!.copy) && hub.tasksOf(chat.id).every((t) => t.worktree?.state === 'merged'))
  await hub.dispose()
  hubs.delete(hub)
}

/** The app ends between any two steps of a join. */
class Killed extends Error {}
async function killed(c: Ctx): Promise<void> {
  let bad: string[] = []
  const steps: string[] = []
  const first = shop('kill', false)
  const one = async (at: number): Promise<{ name: string; ended: boolean }> => {
    const id = `kill${at}`
    const repo = path.join(root, id)
    fs.cpSync(first, repo, { recursive: true })
    const main = git(repo, 'rev-parse', 'main')
    const chat = { id: 'chat', cwd: repo, title: 'Shop', permission: 'auto', agents: [], sessions: {} } as unknown as Chat
    const acc = { id: 'a', name: 'Ada', enabled: true, provider: 'claude' } as Account
    const tasks: Task[] = []
    let engine!: Engine
    const host = engineHost({
      dataDir: path.join(root, `${id}-data`), chat: () => chat, chats: () => [chat], lead: () => acc, account: () => acc, baseOf: (x: string) => x, tasks: () => tasks,
      rights: () => ({ permission: 'auto', accounts: ['a'], folder: repo }), cut: () => [], saveTask: () => true, wake: () => true, now: () => ({ repairing: false }),
      times: () => null, next: () => {}, bringIn: async (_c: unknown, _a: unknown, w: () => Promise<string[] | null>) => w(),
    } as unknown as Partial<EngineHost> & Pick<EngineHost, 'dataDir'>)
    const boot = (): Join => {
      engine = new Engine(true, host)
      const join = new Join(engine, () => [], io)
      engine.use({ join })
      engine.parts = [join]
      engine.jobs.load()
      join.start()
      return join
    }
    let count = 0
    const io = { step: (_s: string): void => {} }
    let name = ''
    let ended = false
    let join = boot()
    io.step = (step) => {
      if (at === 0) steps.push(step)
      if (++count !== at) return
      name = step
      ended = true
      join['closed'] = true
      throw new Killed()
    }
    const give = async (n: number): Promise<Task> => {
      const t = { id: `t${n}`, chatId: 'chat', title: `Part ${n}`, brief: '', from: 'a', to: 'a', status: 'running', createdAt: n, cause: ['u'] } as unknown as Task
      t.worktree = await createWorktree({ cwd: repo, taskId: t.id, title: t.title, root: path.join(root, `${id}-copies`), ...join.copyFrom(chat, t) })
      fs.writeFileSync(path.join(t.worktree.path, `part${n}.txt`), `${n}\n`)
      if (!tasks.includes(t)) tasks.push(t)
      engine.task(t)
      return t
    }
    const quiet = async (): Promise<void> => { while (join['busy'].size) await c.pause(5) }
    const again = (): void => { engine.jobs.flush(); engine.jobs.dispose(); io.step = () => {}; join = boot() }
    let t1: Task | undefined
    try { t1 = await give(1) } catch (e) { if (!(e instanceof Killed)) throw e; again(); t1 = await give(1) }
    const t2 = await give(2)
    const jobId = engine.jobOf('chat')!.id
    const branch = `ensemble/${jobId}`
    t1.status = 'done'; engine.task(t1)
    t2.status = 'done'; engine.task(t2)
    await quiet()
    if (ended && name !== 'branch') {
      // What a second look finds before anything goes on: a whole state, with a part in it or not.
      const files = git(repo, 'ls-tree', '--name-only', branch).split('\n').filter((f) => f.startsWith('part'))
      const said = engine.jobs.get(jobId)!.parts.filter((p) => p.state === 'joined').map((p) => `part${p.taskId.slice(1)}.txt`)
      if (said.some((f) => !files.includes(f)) || files.some((f) => !/^part[12]\.txt$/.test(f))) bad.push(`${name}: the record says ${said}, the branch has ${files}`)
      again()
      const job = engine.jobOf('chat')!
      join.jobChanged(job)
      await quiet()
    }
    const after = engine.jobs.get(jobId)!
    const files = git(repo, 'ls-tree', '--name-only', branch).split('\n').filter((f) => f.startsWith('part'))
    const joins = git(repo, 'log', '--format=%s', branch).split('\n').filter((l) => l.startsWith('Join '))
    const right = after.parts.length === 2 && after.parts.every((p) => p.state === 'joined') && files.join() === 'part1.txt,part2.txt' && joins.length === 2 && git(repo, 'rev-parse', 'main') === main
    if (!right) bad.push(`${name || 'whole'} (${at}): ${JSON.stringify(after.parts.map((p) => [p.taskId, p.state]))} ${files} ${joins.length} joins`)
    engine.dispose()
    if (process.env.DBG) console.log(at, name, right, bad.length)
    return { name, ended }
  }
  await one(0)
  const total = steps.length
  let at = 0
  // A few side by side: each has a project of its own.
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let mine = ++at; mine <= total; mine = ++at) if (!(await one(mine)).ended) bad.push(`step ${mine} was never reached`)
  }))
  c.same(`join: the app ended at each of ${total} moments of making and joining two parts: the branch is whole each time, and both are in once afterwards`, [bad, total >= 14], [[], true])
}

/** What the lead saves in the joined copy while a part is held against the checks there: it is in the result, or kept under a name of its own. */
async function leads(c: Ctx): Promise<void> {
  const { check, same } = c
  const mine = (at: string, about: string): void => { git(at, 'add', '.', ':!node_modules'); git(at, 'commit', '-qm', about) }
  const one = async (name: string, prices: string[], at: (n: number, copy: string) => void) => {
    const repo = shop(name)
    // Its own prices have a first line only; what the lead writes comes below it.
    fs.writeFileSync(path.join(repo, 'check.mjs'), read(repo, 'check.mjs').replace("readFileSync(f, 'utf8')", "readFileSync(f, 'utf8').split('\\n')[0]"))
    git(repo, 'commit', '-qam', 'Only the first line counts')
    const chat = { id: 'chat', cwd: repo, title: 'Shop', permission: 'auto', agents: [], sessions: {} } as unknown as Chat
    const acc = { id: 'a', name: 'Ada', enabled: true, provider: 'claude' } as Account
    const tasks: Task[] = []
    const host = engineHost({ dataDir: path.join(root, `${name}-data`), chat: () => chat, chats: () => [chat], lead: () => acc, account: () => acc, tasks: () => tasks, rights: () => ({ permission: 'auto', accounts: ['a'], folder: repo }), wake: () => true } as unknown as Partial<EngineHost> & Pick<EngineHost, 'dataDir'>)
    let engine!: Engine
    let join!: Join
    let n = 0
    const job = () => engine.jobOf('chat')!
    const io = { step: (s: string): void => { if (s === 'merged') at(++n, job().result!.copy) } }
    const boot = (): void => {
      engine = new Engine(true, host)
      join = new Join(engine, () => ['node check.mjs'], io)
      engine.use({ join })
      engine.parts = [join]
      engine.jobs.load()
      join.start()
    }
    boot()
    for (const [i, price] of prices.entries()) {
      const t = { id: `t${i + 1}`, chatId: 'chat', title: `Part ${i + 1}`, brief: '', from: 'a', to: 'a', status: 'running', createdAt: i, cause: ['u'] } as unknown as Task
      t.worktree = await createWorktree({ cwd: repo, taskId: t.id, title: t.title, root: path.join(root, `${name}-copies`), ...join.copyFrom(chat, t) })
      fs.writeFileSync(path.join(t.worktree.path, `p${i + 1}.price`), `${price}\n`)
      tasks.push(t)
      engine.task(t)
    }
    const quiet = async (): Promise<void> => { do await c.pause(5); while (join['busy'].size) }
    const run = async (): Promise<void> => { for (const t of tasks) { t.status = 'done'; engine.task(t); await quiet() } }
    return {
      repo, job, run, quiet, copy: () => job().result!.copy, branch: () => job().result!.branch, tidy: () => join['tidy'](job()),
      end: () => { join['closed'] = true },
      again: async (): Promise<void> => { engine.jobs.flush(); engine.jobs.dispose(); boot(); join.jobChanged(job()); await quiet() },
      holds: (ref: string, file: string): string => { try { return git(repo, 'show', `${ref}:${file}`) } catch { return '' } },
      states: () => job().parts.map((p) => p.state === 'joined'), dispose: () => engine.dispose(),
    }
  }

  // Red with the lead's commit on top: the part goes, the commit stays, and the next part takes it into the result.
  const a = await one('lead-saved', ['4', 'much', '5'], (n, copy) => { if (n === 2) { fs.writeFileSync(path.join(copy, 'lead.txt'), 'an hour of work\n'); mine(copy, 'The lead put the pieces together') } })
  await a.run()
  same('join: what the lead committed in the joined copy while a part failed its checks there is in the result, and the part is not', [a.states(), a.holds(a.branch(), 'lead.txt'), a.holds(a.branch(), 'p2.price'), a.holds(a.branch(), 'p3.price'), has(a.copy(), 'lead.txt')], [[true, false, true], 'an hour of work', '', '5', true])
  // Taken, and then saved there once more: the copy stands on no branch, so git would let it go with the folder.
  fs.writeFileSync(path.join(a.copy(), 'late.txt'), 'after Take it\n')
  mine(a.copy(), 'Later')
  await a.tidy()
  check('join: a joined copy with something saved in it after the result was taken stays', has(a.copy(), 'late.txt'))
  git(a.copy(), 'checkout', '-q', '--detach', a.branch())
  await a.tidy()
  check('join: one with nothing of its own goes', !has(a.copy()))
  a.dispose()

  // What only makes sense with the part that goes back is kept, each time under a name of its own.
  const b = await one('lead-aside', ['4', 'much', 'more'], (n, copy) => { if (n > 1) fs.appendFileSync(path.join(copy, `p${n}.price`), `the lead's work on part ${n}\n`) })
  await b.run()
  const said = b.job().log?.map((l) => l.text).filter((t) => /are kept on/.test(t)) ?? []
  same('join: what the lead wrote into two parts that went back is kept, both', [b.states(), b.holds(`${b.branch()}-aside`, 'p2.price'), b.holds(`${b.branch()}-aside-2`, 'p3.price'), said.length, git(b.copy(), 'status', '--porcelain', '--', '.', ':!node_modules')], [[true, false, false], "much\nthe lead's work on part 2", "more\nthe lead's work on part 3", 2, ''])
  b.dispose()

  // The app ends while the checks run, with the lead's commit on top of a part that is not in yet.
  const d = await one('lead-ended', ['4', '5'], (n, copy) => {
    if (n !== 2) return
    fs.writeFileSync(path.join(copy, 'lead.txt'), 'an hour of work\n')
    mine(copy, 'The lead put the pieces together')
    d.end()
    throw new Killed()
  })
  const was = console.error
  console.error = () => undefined
  await d.run()
  await d.again()
  console.error = was
  same('join: and it is in the result when the app ended in that moment', [d.states(), d.holds(d.branch(), 'lead.txt'), d.holds(d.branch(), 'p2.price')], [[true, true], 'an hour of work', '5'])
  d.dispose()
}

/** The checks fail twice on the same part: it goes on one model up, once, and the one below is marked down for it. */
async function twice(c: Ctx): Promise<void> {
  const repo = shop('twice')
  let hub!: Hub
  let chat!: Chat
  const runs: string[] = []
  hub = await start('twice', (s, text) => {
    const t = s.currentTaskId ? hub['findTask'](chat.id, s.currentTaskId) : undefined
    if (!t?.worktree) return 'Understood.'
    runs.push(t.modelLabel || '')
    const branch = /run `git merge (ensemble\/\S+)`/.exec(text)?.[1]
    if (branch) git(t.worktree.path, 'merge', '--no-edit', branch)
    programs.get(s.key)!.say({ type: 'session', sessionId: 'demo', model: runs.length < 3 ? 'claude-sonnet-5-6' : 'claude-opus-5-6' })
    fs.writeFileSync(path.join(t.worktree.path, 'tea.price'), runs.length < 3 ? `much ${runs.length}` : '4')
    return 'Outcome: done.'
  })
  chat = hub.createChat({ cwd: repo, title: 'Shop' })
  const lead = hub['lead'](chat)!
  const mate = matesOf(hub, chat).find((a) => a.provider === 'claude')!
  hub['assign'](chat, lead, { to: mate.name, title: 'Build the price of tea', brief: 'Build the price list code.', worktree: true })
  const task = (): Task => hub.tasksOf(chat.id)[0]
  task().model ||= 'sonnet'
  task().modelWhy ||= 'Picked by the app.'
  await c.until('the third go is in', () => hub.engine.jobs.lastOf(chat.id)?.parts[0]?.state === 'joined', 60_000).catch((e: Error) => { throw new Error(`${e.message} ${JSON.stringify([runs, task().status, hub.engine.jobs.lastOf(chat.id)?.log])}`) })
  const row = hub['learning']['data'].recent.find((r: { key: string }) => r.key.endsWith(task().id)) as { attempts: Record<string, { run?: string }> } | undefined
  c.check('join: checks that fail twice on the same part take it one model up, and the work counts against the model below, not for the one above', runs.length === 3 && runs[1] === runs[0] && runs[2] !== runs[1] && task().escalated === true && row?.attempts.Sonnet?.run === 'fail' && row?.attempts.Opus?.run !== 'pass', JSON.stringify([runs, task().modelWhy, row?.attempts]))
  await hub.dispose()
  hubs.delete(hub)
}

async function stopAndTurns(c: Ctx): Promise<void> {
  const { check, same } = c
  const repo = shop('stop')
  // A check that takes long enough to press Stop in the middle of it.
  fs.writeFileSync(path.join(repo, 'check.mjs'), "import fs from 'node:fs'\nfs.writeFileSync(process.env.TEMP_MARK || 'running.txt', 'x')\nsetTimeout(() => {}, 60000)\n")
  git(repo, 'commit', '-qam', 'A slow check')
  let hub!: Hub
  let chat!: Chat
  const running = new Set<string>()
  let most = 0
  const beside: string[][] = []
  const told: string[] = []
  hub = await start('stop', (s, _text) => {
    const t = s.currentTaskId ? hub['findTask'](s.chat.id, s.currentTaskId) : undefined
    if (t?.worktree) { fs.writeFileSync(path.join(t.worktree.path, 'part.txt'), 'x\n'); return 'Outcome: done.' }
    if (!t) {
      if (/^Split the pages up/.test(_text)) {
        const mates = matesOf(hub, s.chat)
        hub['assign'](s.chat, s.account, { to: mates[0].name, title: 'Build the cookbook', brief: 'Create ONLY pages/cookbook.html; I do style.css. Read pages/rooms.html.' })
        hub['assign'](s.chat, s.account, { to: mates[1].name, title: 'Build the games, slow', brief: 'Create ONLY pages/games.html; I do style.css. Read pages/rooms.html.' })
      }
      return /How far are you/.test(_text) ? 'Half of it is there.' : 'Understood.'
    }
    const pieces = t.title === 'Build the region' ? ['Build the north', 'Build the south'] : []
    if (pieces.length) {
      for (const title of pieces) told.push(hub['spawn'](s.chat, s.account, { name: title.slice(10), role: 'builds a piece', title, brief: 'Build the code of this piece.' }))
      const wait = setInterval(() => {
        if (!pieces.every((title) => hub.tasksOf(s.chat.id).some((x) => x.title === title && x.status === 'done'))) return
        clearInterval(wait)
        programs.get(s.key)!.finish(`Outcome: done. ${t.id}`)
      }, 20)
      return null
    }
    // Without git: how many write at once.
    running.add(t.id)
    most = Math.max(most, running.size)
    beside.push([...running].map((id) => hub['findTask'](s.chat.id, id)!.title))
    setTimeout(() => { running.delete(t.id); programs.get(s.key)!.finish(`Outcome: done. ${t.id}`) }, / slow$/.test(t.title) ? 900 : 60)
    return null
  })
  chat = hub.createChat({ cwd: repo, title: 'Shop' })
  const lead = hub['lead'](chat)!
  const mates = matesOf(hub, chat)
  hub['assign'](chat, lead, { to: mates[0].name, title: 'Build the page', brief: 'Build the page code.', worktree: true })
  const job = (): NonNullable<ReturnType<typeof hub.engine.jobOf>> => hub.engine.jobs.lastOf(chat.id)!
  await c.until('the check runs', () => !!job()?.result && has(job().result!.copy, 'running.txt'), 60_000).catch((e: Error) => { throw new Error(`${e.message} ${JSON.stringify([hub.tasksOf(chat.id).map((t) => [t.status, t.worktree?.path, t.result]), job()?.state, job()?.parts, job()?.log, hub.engine.runs?.room()])}`) })
  const tip = git(repo, 'rev-parse', job().result!.branch)
  const t0 = Date.now()
  await hub.stop(chat.id)
  await c.until('the join ends', () => !(hub.engine.join as Join)['busy'].size, 20_000)
  same('join: Stop in the middle of a check: the branch has not moved, and nothing goes on', [job().state, git(repo, 'rev-parse', job().result!.branch) === tip, Date.now() - t0 < 15_000], ['stopped', true, true])
  same('join: from the moment of Stop its parts are the person’s, one by one', hub.tasksOf(chat.id).map((t) => t.worktree?.base), ['main'])
  // What was finished stays the person's to take, one by one, and it goes to their branch, not into the stopped job's.
  const seen = await hub.worktreeReview(chat.id, 't1')
  const merged = await hub.worktreeMerge(chat.id, 't1')
  same('join: after Stop a finished part is merged into the person’s branch, where they see it', [seen?.base, seen?.files.map((f) => f.path), merged.ok, has(repo, 'part.txt'), git(repo, 'rev-parse', job().result!.branch) === tip], ['main', ['part.txt'], true, true, true])

  const plain = path.join(root, 'no-git')
  fs.mkdirSync(plain, { recursive: true })
  const other = hub.createChat({ cwd: plain, title: 'Without git' })
  // Taking turns is what is left where a folder gives no copies (nogit10 has the rest): switched off here.
  hub.setChatWorktrees(other.id, false)
  for (let n = 0; n < 4; n++) hub['assign'](other, hub['lead'](other)!, { to: matesOf(hub, other)[n % mates.length].name, title: `Build page ${n}`, brief: 'Build the code of the page.' })
  hub['assign'](other, hub['lead'](other)!, { to: mates[0].name, title: 'Research prices', brief: 'Research what others charge.' })
  await c.until('all are done', () => hub.tasksOf(other.id).length === 5 && hub.tasksOf(other.id).every((t) => t.status === 'done'), 30_000)
  check('join: without git the ones that write take turns, and one that only reads does not wait for them', most <= 2, `${most} at once`)

  // A part that hands out pieces of its own waits for them, so they must not wait for it: else nobody ever goes on.
  const deep = hub.createChat({ cwd: plain, title: 'Pieces of a part' })
  hub.setChatWorktrees(deep.id, false)
  const [north] = matesOf(hub, deep)
  most = 0
  hub['assign'](deep, hub['lead'](deep)!, { to: north.name, title: 'Build the region', brief: 'Build the code of the region.' })
  await c.until('the part and its pieces are done', () => hub.tasksOf(deep.id).length === 3 && hub.tasksOf(deep.id).every((t) => t.status === 'done'), 30_000).catch((e: Error) => { throw new Error(`${e.message} ${JSON.stringify([hub.tasksOf(deep.id).map((t) => [t.title, t.status]), told])}`) })
  same('join: the pieces of a part go on while it waits for them, and still one after the other', most, 1)

  // Briefs that name files of their own go side by side in the one folder; who shares a file with somebody waits, and holds up nobody behind.
  const side = hub.createChat({ cwd: plain, title: 'Files of their own' })
  hub.setChatWorktrees(side.id, false)
  const [m1, m2, m3] = matesOf(hub, side)
  const give = (to: Account, title: string, brief: string): unknown => hub['assign'](side, hub['lead'](side)!, { to: to.name, title, brief })
  beside.length = 0
  give(m1, 'Build the cookbook, slow', 'Create ONLY pages/cookbook.html and pages/cookbook-de.html; I do the menu, build.mjs and style.css. Look at pages/rooms.html.')
  give(m2, 'Build the last page', 'Build pages/cookbook.html, pages/a.html, pages/b.html and pages/c.html.')
  give(m3, 'Build the games', 'Create ONLY pages/games.html and pages/games-de.html; I do the menu, build.mjs and style.css. Look at pages/rooms.html.')
  await c.until('all three are done', () => hub.tasksOf(side.id).length === 3 && hub.tasksOf(side.id).every((t) => t.status === 'done'), 30_000)
  const pairs = beside.filter((b) => b.length > 1).map((b) => b.slice().sort().join(' + '))
  same('join: in one folder, parts with files of their own work side by side; the others take turns', pairs, ['Build the cookbook, slow + Build the games'])

  // Without "You decide": one notice when it is over, none after each part. What the person asks in between is answered with one.
  const news = hub.createChat({ cwd: plain, title: 'One notice' })
  const notices: string[] = []
  /** Whether others were still at it when each one came. */
  const early: boolean[] = []
  hub['host'].notify = ((t: string, b: string, to?: { chatId: string }) => {
    if (to?.chatId !== news.id) return
    notices.push(`${t} | ${b}`)
    early.push(hub.tasksOf(news.id).some((x) => x.status !== 'done'))
  }) as never
  hub.updateSettings({ notifications: true })
  const boss = hub['lead'](news)!
  hub.send({ chatId: news.id, to: boss.id, text: 'Split the pages up between several of you, at the same time.' })
  await c.until('the first part is done', () => hub.tasksOf(news.id).length === 2 && hub.tasksOf(news.id)[0].status === 'done' && !hub['session'](news, boss).busy, 30_000)
  hub.send({ chatId: news.id, to: boss.id, text: 'How far are you?' })
  await c.until('the question is answered', () => notices.length > 0, 10_000)
  await c.until('it is over', () => hub.tasksOf(news.id).every((t) => t.status === 'done') && notices.length > 1, 30_000).catch((e: Error) => { throw new Error(`${e.message} ${JSON.stringify([notices, hub.tasksOf(news.id).map((t) => [t.title, t.status])])}`) })
  await new Promise((r) => setTimeout(r, 300))
  same('join: with others still at it only an answer to the person is news, and the end is said once', [notices, early], [[`${boss.name} finished | Half of it is there.`, `${boss.name} finished | Understood.`], [true, false]])
  await hub.dispose()
  hubs.delete(hub)
}
