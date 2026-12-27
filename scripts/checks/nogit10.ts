// Many hands at once in a folder without Git (10.0): each part that writes has a copy of its own, made from a store the app
// keeps in its own data, and goes into the person's folder by itself. Whatever happens in between, nothing of the person's is
// lost, no file of git ever lies in their folder, and nothing is left behind. Real git and real files in throwaway folders.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Hub } from '../../src/main/hub'
import { Engine } from '../../src/main/engine'
import { Join } from '../../src/main/engine/join'
import type { EngineHost } from '../../src/main/engine/part'
import { forgetGit, LIMITS, Plain, type Put } from '../../src/main/engine/plain'
import { FolderLine } from '../../src/main/folder-line'
import type { AgentRuntime, RuntimeEvent, RuntimeHost } from '../../src/main/providers/types'
import type { AgentSession } from '../../src/main/session'
import { Undo } from '../../src/main/undo'
import type { Account, Chat, Task, TaskWorktree } from '../../src/shared/types'
import { lossWords } from '../../src/shared/work-copies'
import type { Ctx } from './ctx'
import { engineHost } from './engine-host'

let root = ''
const hubs = new Set<Hub>()
const read = (...p: string[]): string => fs.readFileSync(path.join(...p), 'utf8')
const has = (...p: string[]): boolean => fs.existsSync(path.join(...p))
const put = (at: string, rel: string, body: string | Buffer): void => {
  fs.mkdirSync(path.dirname(path.join(at, rel)), { recursive: true })
  fs.writeFileSync(path.join(at, rel), body)
}
/** Every file and link of a folder with its bytes; what is installed as well. No link is entered. */
function all(at: string): Record<string, string> {
  const out: Record<string, string> = {}
  const go = (dir: string): void => {
    for (const e of fs.readdirSync(path.join(at, dir), { withFileTypes: true })) {
      const rel = dir ? `${dir}/${e.name}` : e.name
      if (e.isSymbolicLink()) out[rel] = '→'
      else if (e.isDirectory()) go(rel)
      else out[rel] = fs.readFileSync(path.join(at, rel)).toString('latin1')
    }
  }
  go('')
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)))
}
/** What of git or of the app lies in the person's folder: there must never be any. */
const foreign = (at: string): string[] => Object.keys(all(at)).filter((f) => /(^|\/)\.git|\.~ensemble-/.test(f) && !/\.git(ignore|attributes)$/.test(f))
const link = (to: string, at: string): void => fs.symlinkSync(to, at, 'junction')

/** Another program that has a file open so that nobody may write or replace it, until `free`. */
async function hold(file: string): Promise<{ free(): Promise<void> }> {
  // On a Mac the file is locked as Finder does it: that one cannot be replaced, and everything beside it can, as with an open one on Windows.
  if (process.platform === 'darwin') {
    execFileSync('/usr/bin/chflags', ['uchg', file])
    return { free: async () => { execFileSync('/usr/bin/chflags', ['nouchg', file]) } }
  }
  if (process.platform !== 'win32') {
    const dir = path.dirname(file)
    fs.chmodSync(dir, 0o555)
    return { free: async () => fs.chmodSync(dir, 0o755) }
  }
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$f=[IO.File]::Open('${file.replace(/'/g, "''")}','Open','Read','Read'); [Console]::Out.WriteLine('held'); [void][Console]::In.ReadLine(); $f.Close()`], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
  await new Promise<void>((ok, no) => { child.stdout.once('data', () => ok()); child.once('exit', () => no(new Error('The file could not be held.'))) })
  return { free: () => new Promise((ok) => { child.once('exit', () => ok()); child.stdin.end('\n') }) }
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
    setTimeout(() => { const report = this.does(this.s, i.text, this); if (report !== null) this.finish(report) }, 5)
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
  hub.updateSettings({ smartTitles: false })
  return hub
}
const matesOf = (hub: Hub, chat: Chat): Account[] => hub.accounts.accounts.filter((a) => a.enabled && a.id !== hub['lead'](chat)!.id && a.provider !== 'operator')
const notices = (hub: Hub, chat: Chat): string => hub['sessionsOf'](chat.id).flatMap((s) => s.items).map((i) => (i.kind === 'notice' ? i.text : '')).join('\n')
const sideOf = (name: string): string[] => { try { return fs.readdirSync(path.join(root, `${name}-data`, 'side')) } catch { return [] } }

export default async function nogit10(c: Ctx, only = ''): Promise<void> {
  root = path.join(fs.realpathSync.native(os.tmpdir()), `ensemble-auto-nogit10-${process.pid}-${only || 'all'}`)
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  fs.mkdirSync(root, { recursive: true })
  const was = console.error
  const waits = Join.waitMs
  try {
    if (!only || only === 'hands') await hands(c)
    if (!only || only === 'turns') await turns(c)
    if (!only || only === 'files') await files(c)
    if (!only || only === 'red') await red(c)
    console.error = () => undefined
    if (!only || only === 'ended') await ended(c, false)
    if (!only || only === 'at work') await ended(c, true)
  } finally {
    console.error = was
    Join.waitMs = waits
    forgetGit()
    for (const h of hubs) await h.dispose().catch(() => undefined)
    hubs.clear()
    try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }) } catch { /* the next run takes it away */ }
  }
}

/** Four at once, as the app does it: joined, a clash between two, one with the person, a held file, a stop, and nothing left. */
async function hands(c: Ctx): Promise<void> {
  const { check, same } = c
  const shop = path.join(root, 'Flower shop')
  const outside = path.join(root, 'outside')
  put(outside, 'secret.txt', 'not part of the project\n')
  put(shop, 'menu.txt', 'top\r\nmiddle\r\nend\r\n')
  put(shop, 'hours.txt', 'Monday\nTuesday\nWednesday\n')
  put(shop, 'old.txt', 'old\n')
  put(shop, 'open.txt', 'open in Word\n')
  put(shop, 'node_modules/tool/index.js', 'installed\n')
  link(outside, path.join(shop, 'elsewhere'))
  const before = all(shop)

  let hub!: Hub
  const at = new Set<string>()
  let most = 0
  const seen: Record<string, string[]> = {}
  const back: string[] = []
  const four = (): boolean => most >= 4
  hub = await start('hands', (s, text, me) => {
    const t = s.currentTaskId ? hub['findTask'](s.chat.id, s.currentTaskId) : undefined
    if (!t) {
      if (/Build the four parts/.test(text)) {
        const mates = matesOf(hub, s.chat)
        for (let n = 1; n <= 3; n++) hub['assign'](s.chat, s.account, { to: mates[n - 1].name, title: `Build part ${n}`, brief: `Build the code of part ${n}.` })
        hub['spawn'](s.chat, s.account, { name: 'Fourth', role: 'builds', title: 'Build part 4', brief: 'Build the code of part 4.' })
      }
      return 'Understood.'
    }
    const n = Number(/(\d+)/.exec(t.title)?.[1])
    const first = s.chat.title === 'Four at once'
    const here = t.worktree?.path || s.chat.cwd
    if (/not in the project folder yet/.test(text)) {
      back.push(text)
      // Both versions lie there, between the marks: one of them is made.
      for (const f of ['menu.txt', 'hours.txt']) put(here, f, read(here, f).replace(/^(<<<<<<<|=======|>>>>>>>).*\r?\n/gm, ''))
      return 'Outcome: done. Put together.'
    }
    at.add(t.id)
    most = Math.max(most, at.size)
    seen[t.id] = Object.keys(all(here))
    put(here, `part${n}.txt`, first ? `part ${n}\n` : `part ${n}, again\n`)
    if (first && n <= 2) put(here, 'menu.txt', read(here, 'menu.txt').replace('middle', `middle ${n}`))
    if (first && n === 3) { fs.rmSync(path.join(here, 'old.txt')); put(here, 'hours.txt', read(here, 'hours.txt').replace('Tuesday', 'Tuesday, closed')) }
    if (first && n === 4) put(here, 'open.txt', 'changed by part 4\n')
    // Nobody ends before all four are at work.
    const wait = setInterval(() => { if (!four() && n <= 4) return; clearInterval(wait); at.delete(t.id); me.finish(`Outcome: done. See ${path.join(here, `part${n}.txt`)}`) }, 20)
    return null
  })
  Join.waitMs = 150
  // A small computer lets fewer work at once. That is checked elsewhere (engine10); here four are needed.
  const runs = hub.engine.runs as unknown as { computer: { agents(): number } }
  runs.computer.agents = () => 8
  const chat = hub.createChat({ cwd: shop, title: 'Four at once' })
  const lead = hub['lead'](chat)!
  const mates = matesOf(hub, chat)
  const held = await hold(path.join(shop, 'open.txt'))
  hub.send({ chatId: chat.id, to: lead.id, text: 'Build the four parts of the shop.' })
  await c.until('four are at work together', four, 30_000).catch((e: Error) => { throw new Error(`${e.message} ${JSON.stringify([mates.map((m) => m.name), hub.tasksOf(chat.id).map((t) => [t.id, t.status, t.worktree?.path])])}`) })
  // The copies lie in the app's own data, where an agent has no business otherwise: in its copy it works without a question.
  const one4 = hub.tasksOf(chat.id)[0]
  const who = { chatId: chat.id, agentId: one4.to, accountId: one4.to, name: 'Bo' }
  const free = await Promise.race([hub['safe'].before(who, { tool: 'Bash', input: { command: 'rm -rf pages && echo x > new.txt && rm old.txt' }, cwd: one4.worktree!.path, signal: new AbortController().signal }), c.pause(5_000).then(() => 'asked')])
  same('no git: an agent changes and deletes in its copy without a question to the person', free, null)
  // The person goes on in the same folder: a file a part changes as well, and one nobody else touches.
  put(shop, 'hours.txt', 'Monday\nTuesday\nWednesday, my own words\n')
  put(shop, 'mine.txt', 'written while they worked\n')
  const job = (): NonNullable<ReturnType<typeof hub.engine.jobOf>> => hub.engine.jobs.lastOf(chat.id)!
  const inside = (): string[] => (job()?.parts || []).filter((p) => p.state === 'joined').map((p) => p.taskId).sort()
  const how = (e: Error): never => { throw new Error(`${e.message} ${JSON.stringify([hub.tasksOf(chat.id).map((t) => [t.id, t.status, t.worktree?.rounds]), job()?.state, hub.engine.may(job()?.id || ''), hub.folderLine.at(shop), [...(hub.engine.join as Join)['busy'].keys()], [...(hub.engine.join as Join)['stuck']], job()?.parts, job()?.log?.map((l) => l.text)])}`) }
  await c.until('three are in, one waits', () => inside().join() === 't1,t2,t3', 60_000).catch(how)
  same('no git: four write at the same time, each in a copy of its own', [most, hub.tasksOf(chat.id).map((t) => !!t.worktree?.plain), new Set(hub.tasksOf(chat.id).map((t) => t.worktree?.path)).size], [4, [true, true, true, true], 4])
  check('no git: a copy has the whole project, without what is installed and without links that lead out', Object.values(seen).every((f) => f.includes('menu.txt') && !f.some((x) => /node_modules|elsewhere/.test(x))), JSON.stringify(seen.t1))
  await c.until('it is said that one waits', () => /open\.txt is open in another program/.test(notices(hub, chat)), 20_000).catch(how)
  same('no git: a part whose file another program has open waits whole, and that is said once', [has(shop, 'part4.txt'), read(shop, 'open.txt'), notices(hub, chat).split('\n').filter((l) => /open\.txt is open/.test(l)), foreign(shop)], [false, 'open in Word\n', ['“Build part 4” is finished and waits: open.txt is open in another program. It goes into your folder by itself after that.'], []])
  await held.free()
  await c.until('the fourth is in', () => inside().length === 4, 60_000).catch(how)
  same('no git: closed again, it goes in by itself', [read(shop, 'open.txt'), read(shop, 'part4.txt')], ['changed by part 4\n', 'part 4\n'])
  const menu = read(shop, 'menu.txt')
  check('no git: two parts that changed the same line: the later one goes back to its author, and both are kept', menu.includes('middle 1') && menu.includes('middle 2') && !/<<<<|>>>>/.test(menu) && menu.startsWith('top\r\n') && menu.endsWith('end\r\n'), JSON.stringify(menu))
  const hours = read(shop, 'hours.txt')
  check('no git: what the person changed meanwhile is never written over; the part is put together with it', hours.includes('Wednesday, my own words') && hours.includes('Tuesday, closed') && !/<<<<|>>>>/.test(hours), JSON.stringify(hours))
  same('no git: only the two that clashed went back, once each', [back.length, back.filter((t) => /hours\.txt was changed in the project folder itself/.test(t)).length], [2, 1])
  const now = all(shop)
  same('no git: the folder holds everything, and nothing of git or of the app', [Object.keys(now), now['mine.txt'], now['node_modules/tool/index.js'], foreign(shop), all(outside)], [['elsewhere', 'hours.txt', 'menu.txt', 'mine.txt', 'node_modules/tool/index.js', 'open.txt', 'part1.txt', 'part2.txt', 'part3.txt', 'part4.txt'], 'written while they worked\n', before['node_modules/tool/index.js'], [], { 'secret.txt': 'not part of the project\n' }])
  await c.until('all is quiet', () => ![...hub['sessions'].values()].some((s) => s.busy), 20_000)
  const t4 = hub['findTask'](chat.id, 't4')!
  check('no git: a report names the file where it is, not the copy it was made in', (t4.result || '').includes(path.join(shop, 'part4.txt')) && !(t4.result || '').includes(t4.worktree!.path), t4.result)

  // One entry in the line of time for each part, and the way back leaves what is the person's.
  await c.pause(1_500)
  await hub.undo.settled()
  const line = await hub.undo.line(chat.id)
  // Some while the request is still open, some after it: one each. The last one within a request stands under the request's own words.
  const each = line.moments.filter((m) => m.kind === 'part' || m.kind === 'joined').map((m) => m.title)
  check('no git: each part that comes in is one moment in the line of time', each.length >= 3 && each.length <= 4 && new Set(each).size === each.length && each.every((t) => /^Part \d built$/.test(t)), JSON.stringify(line.moments.map((m) => [m.kind, m.title])))
  const gone = await hub.undo.go(chat.id, line.moments.at(-2)!.id, false, [])
  same('no git: the last part can be taken back alone', [gone.error || gone.ok, has(shop, 'part4.txt'), read(shop, 'open.txt'), has(shop, 'part3.txt'), read(shop, 'mine.txt')], [true, false, 'open in Word\n', true, 'written while they worked\n'])

  // Work after that starts from the folder as it is now, taken back part and all.
  hub['assign'](chat, lead, { to: mates[0].name, title: 'Build part 5', brief: 'Build the code of part 5.' })
  await c.until('the fifth is in', () => has(shop, 'part5.txt'), 30_000).catch(how)
  same('no git: what was taken back does not come in again with the next part', [seen.t5.includes('part4.txt'), seen.t5.includes('mine.txt'), has(shop, 'part4.txt'), read(shop, 'open.txt')], [false, true, false, 'open in Word\n'])

  // An agent that changes its copy once more after its part was in.
  const late = hub['findTask'](chat.id, 't5')!
  await c.until('it counts as in', () => late.worktree?.state === 'merged', 20_000)
  put(late.worktree!.path, 'part5.txt', 'part 5, one word better\n')
  ;(hub.engine.join as Join).turnEnd({ chat, account: { id: late.to } })
  await c.until('the late change is in too', () => read(shop, 'part5.txt') === 'part 5, one word better\n', 20_000).catch(how)
  check('no git: a change made after the part was in does not get lost in the copy', true)

  // Stop: what is not in yet is kept and can be brought in or thrown away one by one.
  const stopped = hub.createChat({ cwd: shop, title: 'Stopped' })
  most = 0
  at.clear()
  for (let n = 1; n <= 2; n++) hub['assign'](stopped, hub['lead'](stopped)!, { to: mates[n - 1].name, title: `Build part ${n}`, brief: 'Build the code.' })
  await c.until('both are at work', () => at.size === 2, 30_000)
  const was = all(shop)
  await hub.stop(stopped.id)
  const [one, two] = hub.tasksOf(stopped.id)
  same('no git: after Stop the folder is as it was, the work is kept in the copies, and that is said', [JSON.stringify(all(shop)) === JSON.stringify(was), has(one.worktree!.path, 'part1.txt'), /2 parts were not in your folder yet\. What was done is kept: say “go on”/.test(notices(hub, stopped))], [true, true, true])
  put(one.worktree!.path, 'part1.txt', 'after the stop\n')
  one.status = 'done'
  const took = await hub.worktreeMerge(stopped.id, one.id)
  const loss = await hub.worktreeLoss(stopped.id, two.id)
  const words = loss ? lossWords(loss) : ''
  const drop = await hub.worktreeDiscard(stopped.id, two.id, loss?.stamp)
  same('no git: one by one, the person brings a part in or throws it away', [took, read(shop, 'part1.txt'), drop.ok, has(two.worktree!.path), foreign(shop)], [{ ok: true }, 'after the stop\n', true, false, []])

  same('no git: before throwing away it is said what is lost, without a promise that it can be brought back', words, 'This task’s own copy is deleted and cannot be brought back. Only here: part2.txt. Your folder stays as it is.')

  // The chats go: so does everything the app kept of the folder.
  check('no git: the store lies in the app’s own data', sideOf('hands').length === 1)
  for (const x of [chat, stopped]) await hub.deleteChat(x.id)
  await (hub.engine.join as Join).sweep()
  await c.until('the store is gone', () => sideOf('hands').length === 0, 20_000).catch((e: Error) => { throw new Error(`${e.message} ${JSON.stringify(sideOf('hands').map((k) => fs.readdirSync(path.join(root, 'hands-data', 'side', k))))}`) })
  same('no git: with its last chat everything kept of a folder goes, and the folder stays as it is', [read(shop, 'mine.txt'), read(shop, 'node_modules/tool/index.js'), read(outside, 'secret.txt')], ['written while they worked\n', 'installed\n', 'not part of the project\n'])
  await hub.dispose()
  hubs.delete(hub)
}

/** Where no copies are possible the parts take turns, and that is said once in words. */
async function turns(c: Ctx): Promise<void> {
  const { same } = c
  let hub!: Hub
  const at = new Map<string, Set<string>>()
  const most = new Map<string, number>()
  hub = await start('turns', (s, _text, me) => {
    const t = s.currentTaskId ? hub['findTask'](s.chat.id, s.currentTaskId) : undefined
    if (!t) return 'Understood.'
    const now = at.get(s.chat.id) || new Set()
    at.set(s.chat.id, now.add(t.id))
    most.set(s.chat.id, Math.max(most.get(s.chat.id) || 0, now.size))
    put(t.worktree?.path || s.chat.cwd, `${t.id}.txt`, 'x\n')
    // With a copy of its own a part goes on until the third is at work too: on a slow computer the first would be done before that.
    const till = Date.now() + (t.worktree ? 15_000 : 0)
    const end = (): void => {
      if (most.get(s.chat.id)! < 3 && Date.now() < till) return void setTimeout(end, 50)
      now.delete(t.id)
      me.finish('Outcome: done.')
    }
    setTimeout(end, 150)
    return null
  })
  const go = async (name: string, prepare: (dir: string) => void, chatHow?: (chat: Chat) => void): Promise<[number, boolean, string]> => {
    const dir = path.join(root, name)
    put(dir, 'a.txt', 'a\n')
    prepare(dir)
    const chat = hub.createChat({ cwd: dir, title: name })
    chatHow?.(chat)
    const mates = matesOf(hub, chat)
    for (let n = 0; n < 3; n++) hub['assign'](chat, hub['lead'](chat)!, { to: mates[n].name, title: `Build page ${n}`, brief: 'Build the code of the page.' })
    await c.until(`${name}: all are done`, () => hub.tasksOf(chat.id).length === 3 && hub.tasksOf(chat.id).every((t) => t.status === 'done') && ['t1', 't2', 't3'].every((t) => has(dir, `${t}.txt`)), 40_000).catch((e: Error) => { throw new Error(`${e.message} ${JSON.stringify(hub.tasksOf(chat.id).map((t) => [t.status, t.worktree?.path]))}`) })
    const why = notices(hub, chat).split('\n').filter((l) => /waits for its turn/.test(l))
    return [most.get(chat.id) || 0, hub.tasksOf(chat.id).some((t) => !!t.worktree), why.length > 1 ? `${why.length} times` : /because (.*)\.$/.exec(why[0] || '')?.[1] || '']
  }
  const usual = { ...LIMITS }
  try {
    same('turns: a small folder needs none', await go('small', () => {}), [3, true, ''])
    LIMITS.files = 20
    same('turns: more files than a copy is worth', await go('large', (d) => { for (let i = 0; i < 30; i++) put(d, `f${i}.txt`, 'x') }), [1, false, 'it holds too much to copy for each part'])
    same('turns: what is installed does not count', await go('installed', (d) => { for (let i = 0; i < 30; i++) put(d, `node_modules/f${i}.txt`, 'x') }), [3, true, ''])
    LIMITS.files = usual.files
    same('turns: a Git project inside it', await go('inside', (d) => put(d, 'theirs/.git/HEAD', 'ref: refs/heads/main\n')), [1, false, 'there is a Git project inside it'])
    same('turns: copies switched off in the chat', await go('off', () => {}, (chat) => void hub.setChatWorktrees(chat.id, false)), [1, false, ''])
    same('turns: a chat that asks before every command', await go('asks', () => {}, (chat) => void hub.updateChat(chat.id, { permission: 'ask' })), [1, false, ''])
    forgetGit(false)
    same('turns: no git on this computer', await go('none', () => {}), [1, false, 'Git is not on this computer'])
  } finally {
    Object.assign(LIMITS, usual)
    forgetGit()
  }
  await hub.dispose()
  hubs.delete(hub)
}

/** The project's own quick checks run on the whole before a part goes in. What failed without it as well is not its fault. */
async function red(c: Ctx): Promise<void> {
  const { same } = c
  const dir = path.join(root, 'prices')
  put(dir, 'package.json', JSON.stringify({ name: 'shop', scripts: { typecheck: 'node check.mjs' } }))
  put(dir, 'check.mjs', "import fs from 'node:fs'\nfor (const f of fs.readdirSync('.')) if (f.endsWith('.price') && !(Number(fs.readFileSync(f, 'utf8')) > 0)) { console.error(f + ' is no price'); process.exit(1) }\n")
  const sent: string[] = []
  const hub = await start('red', (s, text) => {
    const t = s.currentTaskId ? hub['findTask'](s.chat.id, s.currentTaskId) : undefined
    if (!t?.worktree) return 'Understood.'
    if (/is no price/.test(text)) sent.push(text)
    put(t.worktree.path, t.title === 'Build the tea' ? 'tea.price' : 'cake.price', sent.length || t.title !== 'Build the tea' ? '4' : 'much')
    return 'Outcome: done.'
  })
  const chat = hub.createChat({ cwd: dir, title: 'Prices' })
  const give = (n: number, title: string): unknown => hub['assign'](chat, hub['lead'](chat)!, { to: matesOf(hub, chat)[n].name, title, brief: 'Build the code of it.' })
  const how = (e: Error): never => { throw new Error(`${e.message} ${JSON.stringify([sent, hub.tasksOf(chat.id).map((t) => [t.status, t.worktree?.path]), hub.engine.jobs.lastOf(chat.id)?.log?.map((l) => l.text)])}`) }
  let early = false
  const eye = setInterval(() => { early ||= has(dir, 'tea.price') && read(dir, 'tea.price') !== '4' }, 5)
  give(0, 'Build the tea')
  await c.until('the price is in', () => has(dir, 'tea.price'), 60_000).catch(how).finally(() => clearInterval(eye))
  same('checks: what fails with everything together goes back to its author and never reaches the folder', [read(dir, 'tea.price'), sent.length, early], ['4', 1, false])
  put(dir, 'coffee.price', 'I do not know yet')
  give(1, 'Build the cake')
  await c.until('the cake is in', () => has(dir, 'cake.price'), 60_000).catch(how)
  same('checks: what failed in the folder before does not hold a part up, and is noted', [sent.length, hub.engine.jobs.lastOf(chat.id)!.log!.some((l) => /failed before “Build the cake” went in too/.test(l.text)), read(dir, 'coffee.price'), foreign(dir), Object.keys(all(dir))], [1, true, 'I do not know yet', [], ['cake.price', 'check.mjs', 'coffee.price', 'package.json', 'tea.price']])
  await hub.dispose()
  hubs.delete(hub)
}

/** File by file, with the store alone: bytes, names, swaps, links, and somebody at the same file at every moment. */
async function files(c: Ctx): Promise<void> {
  const { check, same } = c
  const line = new FolderLine()
  const io = { step: (_at: string): void => {} }
  const plain = new Plain({ dataDir: path.join(root, 'files-data'), alone: (f, w) => line.turn(f, 'x', w), room: async (at) => ({ ok: true, at, done: () => {} }), noted: async () => false, closed: () => false }, io)
  let count = 0
  const part = async (dir: string): Promise<TaskWorktree> => {
    const wt = await plain.copy(dir, { id: `t${++count}`, job: 'jfiles', title: 'A part' })
    if (typeof wt === 'string') throw new Error(wt)
    return wt
  }
  const bring = async (wt: TaskWorktree): Promise<Put> => {
    await plain.save(wt, 'A part')
    const r = await plain.put(wt)
    if (r.ok) await plain.over(wt)
    return r
  }
  const folder = (name: string, what: Record<string, string | Buffer>): string => {
    const dir = path.join(root, name)
    fs.mkdirSync(dir, { recursive: true })
    for (const [f, b] of Object.entries(what)) put(dir, f, b)
    return dir
  }
  const outcome = (r: Put): string => (r.ok ? 'in' : 'look' in r ? (r.look.is === 'clash' ? `clash ${r.look.files.join()}${r.look.yours.length ? ' yours' : ''}` : r.look.is) : 'busy' in r ? `busy ${r.busy}` : `readonly ${r.readonly}`)

  // Bytes and names.
  const odd = Buffer.from([0, 255, 13, 10, 13, 13, 10, 26, 0, 1])
  const names: Record<string, string | Buffer> = {
    '.gitattributes': '* text=auto eol=lf\n*.txt ident filter=lfs\n', '.gitignore': 'secret.env\n*.log\n', 'secret.env': 'KEY=1\r\n', 'crlf.txt': 'a\r\nb\r\n$Id$\r\n', 'mixed.txt': 'a\nb\r\nc\r', 'odd.bin': odd,
    'empty.txt': '', 'Äpfel & Birnen (1).txt': 'ü\r\n', '-rf.txt': 'x\n', 'marks.md': '<<<<<<< not a clash\n=======\n>>>>>>> just text\n', 'deep/er/and/deeper/file.txt': 'd\r\n', 'utf16.txt': Buffer.from('\ufeffhallo\r\n', 'utf16le'),
  }
  const bytes = folder('bytes', names)
  const a = await part(bytes)
  const copied = all(a.path)
  delete copied['.git']
  same('files: a copy is the folder to the byte, whatever the folder says to git about line ends, filters and files to leave out', copied, all(bytes))
  for (const f of Object.keys(names)) if (!/^\.git/.test(f)) fs.appendFileSync(path.join(a.path, f), Buffer.from([13, 10, 7]))
  put(a.path, 'new.log', 'left out by .gitignore\r\n')
  const want = { ...all(a.path) }
  delete want['.git']
  same('files: what comes back is what the part left, to the byte, files git would leave out included', [outcome(await bring(a)), all(bytes)], ['in', want])
  same('files: a part that is in already, or changed nothing, changes nothing', [outcome(await bring(a)), outcome(await bring(await part(bytes)))], ['in', 'in'])

  // One that was not cut off writes the part down in the moment the app, begun again, does the same.
  const twice = await part(bytes)
  put(twice.path, 'twice.txt', 'written down twice\n')
  const hooks = path.join(root, 'files-hooks')
  put(hooks, 'prepare-commit-msg', '#!/bin/sh\n[ -f "$0.done" ] && exit 0\n: > "$0.done"\ngit update-ref HEAD "$(git commit-tree "$(git write-tree)" -p HEAD -m other)"\n')
  fs.chmodSync(path.join(hooks, 'prepare-commit-msg'), 0o755)
  const setHooks = (to: string): void => void execFileSync('git', ['config', 'core.hooksPath', to], { cwd: twice.repo })
  setHooks(hooks)
  const wrote = await bring(twice).then(outcome, (e: Error) => e.message)
  setHooks('no-hooks')
  same('files: a part that another git writes down in the same moment goes in all the same', [wrote, has(hooks, 'prepare-commit-msg.done'), read(bytes, 'twice.txt')], ['in', true, 'written down twice\n'])

  // A git that was cut off together with the app leaves a lock behind, which would stand there for good.
  const locked = await part(bytes)
  put(locked.path, 'after.txt', 'after the lock\n')
  const store = path.dirname(locked.repo)
  const old = new Date(Date.now() - process.uptime() * 1000 - 60_000)
  for (const f of [path.join(locked.repo, 'worktrees', path.basename(locked.path), 'index.lock'), path.join(store, 'folder.index.lock'), path.join(locked.repo, 'refs', 'heads', 'ensemble', 'folder.lock')]) { put(path.dirname(f), path.basename(f), ''); fs.utimesSync(f, old, old) }
  put(bytes, 'mine.txt', 'mine\n')
  same('files: locks left behind by a git that was cut off do not hold anything up', [outcome(await bring(locked)), read(bytes, 'after.txt'), read(bytes, 'mine.txt')], ['in', 'after the lock\n', 'mine\n'])

  // Names and places.
  const swap = folder('swap', { 'readme.md': 'r\n', thing: 'a file\n', 'box/a.txt': 'a\n', 'box/b.txt': 'b\n', 'away/only.txt': 'o\n', 'keep/x.txt': 'x\n' })
  const b = await part(swap)
  fs.renameSync(path.join(b.path, 'readme.md'), path.join(b.path, 'README.md'))
  fs.rmSync(path.join(b.path, 'thing')); put(b.path, 'thing/inside.txt', 'now a folder\n')
  fs.rmSync(path.join(b.path, 'box'), { recursive: true }); put(b.path, 'box', 'now a file\n')
  fs.rmSync(path.join(b.path, 'away'), { recursive: true })
  same('files: other capitals, a file that becomes a folder and the reverse, and a folder that goes', [outcome(await bring(b)), all(swap), has(swap, 'away')], ['in', { 'README.md': 'r\n', box: 'now a file\n', 'keep/x.txt': 'x\n', 'thing/inside.txt': 'now a folder\n' }, false])
  same('files: and all of that is known the next time', outcome(await bring(await part(swap))), 'in')

  // Two parts, one file, different places. And one the person changed: git could put it together, the app asks the author.
  const text = Array.from({ length: 30 }, (_, i) => `line ${i}\n`).join('')
  const both = folder('both', { 'long.txt': text, 'other.txt': 'o\n' })
  const [p1, p2, p3] = [await part(both), await part(both), await part(both)]
  put(p1.path, 'long.txt', text.replace('line 3\n', 'line three\n'))
  put(p2.path, 'long.txt', text.replace('line 25\n', 'line twentyfive\n'))
  put(p3.path, 'long.txt', text.replace('line 15\n', 'line fifteen\n'))
  const two = [outcome(await bring(p1)), outcome(await bring(p2)), read(both, 'long.txt') === text.replace('line 3\n', 'line three\n').replace('line 25\n', 'line twentyfive\n')]
  put(both, 'long.txt', read(both, 'long.txt').replace('line 0\n', 'mine\n'))
  const mine = read(both, 'long.txt')
  const third = outcome(await bring(p3))
  same('files: two parts at different places of one file go together; where the person was at it, their file stays', [two, third, read(both, 'long.txt') === mine], [['in', 'in', true], 'clash long.txt yours', true])
  same('files: the author gets both, and then it fits', [await plain.meet(p3), outcome(await bring(p3)), read(both, 'long.txt') === mine.replace('line 15\n', 'line fifteen\n')], [[], 'in', true])
  const rough = await part(both)
  put(rough.path, 'other.txt', 'theirs\n')
  put(both, 'other.txt', 'mine\n')
  await bring(rough)
  await plain.meet(rough)
  same('files: marks that were left standing never reach the folder', [outcome(await bring(rough)), read(both, 'other.txt')], ['clash other.txt', 'mine\n'])

  // Links that lead out.
  const out = folder('out', { 'secret.txt': 'theirs\n' })
  const links = folder('links', { 'a.txt': 'a\n', 'node_modules/tool/x.js': 'x\n' })
  link(out, path.join(links, 'door'))
  const l1 = await part(links)
  const hidden = !has(l1.path, 'door')
  put(l1.path, 'door/secret.txt', 'overwritten\n')
  const l2 = await part(links)
  link(out, path.join(l2.path, 'made'))
  put(l2.path, 'b.txt', 'b\n')
  const said = await plain.save(l2, 'x')
  same('files: a link that leads out is not copied, not written through and not brought in', [hidden, outcome(await bring(l1)), said.links, outcome(await bring(l2)), all(out), Object.keys(all(links))], [true, 'clash door/secret.txt yours', ['made'], 'in', { 'secret.txt': 'theirs\n' }, ['a.txt', 'b.txt', 'door', 'node_modules/tool/x.js']])
  const look = await part(links)
  put(look.path, 'c.txt', 'c\n')
  await plain.save(look, 'x')
  const fit = await plain.look(look)
  if (fit.is !== 'fits') throw new Error(`expected it to fit: ${JSON.stringify(fit)}`)
  const stage = await plain.stage(look, fit, 'jfiles')
  same('files: the checks run on the whole with the part in it, and the folder has not changed for that', [read(stage, 'b.txt'), read(stage, 'c.txt'), read(stage, 'node_modules/tool/x.js'), has(links, 'c.txt')], ['b\n', 'c\n', 'x\n', false])

  // A held file: whole or not at all, and again when it is free.
  const busy = folder('busy', { 'a.txt': 'a\n', 'z.txt': 'z\n' })
  const h = await part(busy)
  put(h.path, 'a.txt', 'a2\n'); put(h.path, 'z.txt', 'z2\n'); put(h.path, 'sub/new.txt', 'n\n')
  const held = await hold(path.join(busy, 'z.txt'))
  const while_ = [outcome(await bring(h)), all(busy), has(busy, 'sub')]
  await held.free()
  // Elsewhere the whole folder is held, so either of the two may be the one it names.
  if (process.platform !== 'win32') while_[0] = String(while_[0]).replace('z.txt', 'a.txt')
  same('files: one held file, and nothing of the part is in; free again, all of it is', [while_, outcome(await bring(h)), all(busy)], [[process.platform === 'win32' ? 'busy z.txt' : 'busy a.txt', { 'a.txt': 'a\n', 'z.txt': 'z\n' }, false], 'in', { 'a.txt': 'a2\n', 'sub/new.txt': 'n\n', 'z.txt': 'z2\n' }])

  // Somebody saves the same file, makes the same file or deletes it, at every single step.
  const lost: string[] = []
  const tried = new Set<string>()
  const steps: string[] = []
  const race = async (n: number, act: 'save' | 'make' | 'delete'): Promise<void> => {
    const dir = folder(`race-${act}-${n}`, { 'a.txt': 'a\n', 'b.txt': 'b\n', 'gone.txt': 'g\n' })
    const wt = await part(dir)
    put(wt.path, 'a.txt', 'a, theirs\n'); put(wt.path, 'b.txt', 'b, theirs\n'); put(wt.path, 'new.txt', 'new, theirs\n'); fs.rmSync(path.join(wt.path, 'gone.txt'))
    await plain.save(wt, 'x')
    let i = 0
    io.step = (at) => {
      if (n < 0) return void steps.push(at)
      if (i++ !== n) return
      tried.add(`${act} ${at}`)
      if (act === 'save') put(dir, 'b.txt', 'b, mine\n')
      if (act === 'make') put(dir, 'new.txt', 'new, mine\n')
      if (act === 'delete') { fs.rmSync(path.join(dir, 'b.txt')); put(dir, 'gone.txt', 'g, mine\n') }
    }
    const r = outcome(await bring(wt).finally(() => { io.step = () => {} }))
    if (n < 0) return
    const now = all(dir)
    const kept = act === 'save' ? now['b.txt'] === 'b, mine\n' : act === 'make' ? now['new.txt'] === 'new, mine\n' : now['b.txt'] === undefined && now['gone.txt'] === 'g, mine\n'
    // All of the rest is in, or nothing is.
    const rest = r === 'in' ? now['a.txt'] === 'a, theirs\n' : now['a.txt'] === 'a\n'
    if (!kept || !rest || foreign(dir).length) lost.push(`${act} at ${steps[n]}: ${r} ${JSON.stringify(now)}`)
    // And afterwards everything goes on: put together with what the person did, it is in.
    if (r !== 'in') {
      await plain.meet(wt)
      for (const f of Object.keys(all(wt.path))) if (f !== '.git') put(wt.path, f, read(wt.path, f).replace(/^(<<<<<<<|=======|>>>>>>>).*\n/gm, ''))
      const again = outcome(await bring(wt))
      if (again !== 'in' || !read(dir, 'a.txt').includes('theirs')) lost.push(`${act} at ${steps[n]}, again: ${again}`)
    }
  }
  await race(-1, 'save')
  for (const act of ['save', 'make', 'delete'] as const) for (let n = 0; n < steps.length; n++) await race(n, act)
  same(`files: the person saves, makes or deletes the same file at each of ${steps.length} moments of putting a part in: theirs always stays, and the rest is whole`, [lost, tried.size, steps.length >= 8], [[], steps.length * 3, true])

  // The lead is woken the moment a part is in, or in the middle of it: the part keeps its own moment and can still be taken back.
  for (const when of ['during', 'after'] as const) {
    const dir = folder(`woken-${when}`, { 'a.txt': 'a\n', 'old.txt': 'old\n' })
    const undo = new Undo({ dataDir: path.join(root, `woken-${when}-data`), workerFile: null, enabled: () => true, changed: () => {}, titleOf: () => 'Go on', taskOf: () => 'Build it', quietMs: 10 })
    const wake = (): void => undo.starting({ id: 'w', cwd: dir }, { fresh: false, gather: () => ({ work: [], others: [], shared: false, turnIds: [] }) })
    const wt = await part(dir)
    put(wt.path, 'a.txt', 'a2\n'); put(wt.path, 'new.txt', 'n\n'); fs.rmSync(path.join(wt.path, 'old.txt'))
    await plain.save(wt, 'x')
    io.step = (at) => { if (when === 'during' && at === 'ready') wake() }
    await undo.join({ id: 'w', cwd: dir }, { task: 't1', agent: 'Bo' }, async () => { const r = await plain.put(wt); return r.ok ? r.files : null }, async (f) => f)
    await plain.over(wt)
    io.step = () => {}
    if (when === 'after') wake()
    undo.turnOver('w', () => true)
    await c.pause(60)
    await undo.settled()
    const tl = await undo.line('w')
    const went = await undo.go('w', tl.moments[0].id, false, [])
    same(`files: the lead is woken ${when} a join: the part is one moment, and can be taken back whole`, [tl.moments.map((m) => m.kind), went.ok, went.left, all(dir)], [['start', 'joined'], true, [], { 'a.txt': 'a\n', 'old.txt': 'old\n' }])
    undo.dispose()
  }

  // Nothing is left behind, and what is installed or linked is not deleted with a copy.
  for (const s of plain.list()) await plain.drop(s.key, () => false)
  same('files: clearing up takes the app’s own away and nothing else', [fs.readdirSync(path.join(root, 'files-data', 'side')), read(links, 'node_modules/tool/x.js'), read(out, 'secret.txt')], [[], 'x\n', 'theirs\n'])
  check('files: nothing of git or of the app in any of the folders', ['bytes', 'swap', 'both', 'links', 'busy'].every((d) => !foreign(path.join(root, d)).length))
  plain.dispose()
}

/** The app ends between any two steps of two parts going in; `atWork`: the person changes files before it starts again. */
class Killed extends Error {}
async function ended(c: Ctx, atWork: boolean): Promise<void> {
  const bad: string[] = []
  const steps: string[] = []
  const one = async (at: number, meanwhile: boolean): Promise<boolean> => {
    const id = `end${at}${meanwhile ? 'b' : 'a'}`
    const dir = path.join(root, id)
    put(dir, 'menu.txt', 'top\nmiddle\nend\n')
    put(dir, 'old.txt', 'old\n')
    put(dir, 'mine.txt', 'mine\n')
    const first = all(dir)
    const chat = { id: 'chat', cwd: dir, title: 'Shop', permission: 'auto', agents: [], sessions: {} } as unknown as Chat
    const acc = { id: 'a', name: 'Ada', enabled: true, provider: 'claude' } as Account
    const tasks: Task[] = []
    const back: string[] = []
    const io = { step: (_s: string): void => {} }
    let line = new FolderLine()
    let undo!: Undo
    let engine!: Engine
    let count = 0
    let over = false
    const boot = (): Join => {
      line = new FolderLine()
      undo = new Undo({ dataDir: path.join(root, `${id}-data`), workerFile: null, enabled: () => true, changed: () => {}, titleOf: () => '', taskOf: (_c, t) => t, turn: (ch, about, work) => line.turn(ch.cwd, about.task, work), quietMs: 10 })
      engine = new Engine(true, engineHost({
        dataDir: path.join(root, `${id}-data`), chat: () => chat, chats: () => [chat], lead: () => acc, account: () => acc, tasks: () => tasks,
        rights: () => ({ permission: 'auto', accounts: ['a'], folder: dir }), wake: () => true, now: () => ({ repairing: false }),
        alone: (f: string, w: string, work: () => Promise<unknown>) => line.turn(f, w, work), storage: () => ({ room: async (r: { at: string }) => ({ ok: true, at: r.at, done: () => {} }), keeper: () => {} }),
        sendBack: async (_c: string, t: string, what: string) => { back.push(`${t} ${what}`); return { ok: true } },
        noted: (ch: string, t: string, since: number) => undo.noted(ch, t, since),
        bringIn: (ch: Chat, about: { task: string; agent: string }, work: () => Promise<string[] | null>) => undo.join(ch, about, work, async (f) => f),
      } as unknown as Partial<EngineHost> & Pick<EngineHost, 'dataDir'>))
      const join = new Join(engine, () => [], io)
      engine.use({ join })
      engine.parts = [join]
      engine.jobs.load()
      join.start()
      return join
    }
    let join = boot()
    const tell = (): void => {
      io.step = (s) => {
        // A look at the folder or the drive may take the same step twice: each is one place to end at.
        if (at < 0) steps.push(s)
        if (count++ !== at) return
        over = true
        join['closed'] = true
        throw new Killed()
      }
    }
    const give = async (n: number): Promise<Task> => {
      const t = { id: `t${n}`, chatId: 'chat', title: `Part ${n}`, brief: '', from: 'a', to: 'a', status: 'running', kind: 'code', createdAt: n, startedAt: n, cause: ['u'] } as unknown as Task
      tasks.push(t)
      const wt = await join.ownCopy(chat, t)
      if (typeof wt === 'string') throw new Error(wt)
      t.worktree = wt
      put(wt.path, `sub${n}/part${n}.txt`, `${n}\n`)
      if (n === 1) { put(wt.path, 'menu.txt', 'top\nmiddle, 1\nend\n'); fs.rmSync(path.join(wt.path, 'old.txt')) }
      engine.task(t)
      return t
    }
    const quiet = async (): Promise<void> => { do await c.pause(5); while (join['busy'].size) }
    const [t1, t2] = [await give(1), await give(2)]
    const jobId = engine.jobOf('chat')!.id
    tell()
    for (const t of [t1, t2]) { t.status = 'done'; engine.task(t) }
    await quiet()
    io.step = () => {}
    if (over) {
      if (meanwhile) { put(dir, 'menu.txt', `${read(dir, 'menu.txt')}and mine\n`); put(dir, 'mine.txt', 'mine, later\n') }
      engine.jobs.flush(); engine.jobs.dispose()
      join.dispose()
      join = boot()
      await join['right']
      if (foreign(dir).length) bad.push(`${at} ${meanwhile}: left behind ${foreign(dir)}`)
      join.jobChanged(engine.jobOf('chat')!)
      await quiet()
    }
    // Where the person was at the same file, the part went back to its author, who puts the two together.
    for (const b of back.splice(0)) {
      const t = tasks.find((x) => b.startsWith(`${x.id} `))!
      for (const f of ['menu.txt']) put(t.worktree!.path, f, read(t.worktree!.path, f).replace(/^(<<<<<<<|=======|>>>>>>>).*\n/gm, ''))
      t.status = 'running'; engine.task(t)
      t.status = 'done'; engine.task(t)
      await quiet()
    }
    const parts = engine.jobs.get(jobId)!.parts
    const now = all(dir)
    const mine = !over || !meanwhile || (now['mine.txt'] === 'mine, later\n' && /and mine\n/.test(now['menu.txt']))
    const whole = parts.length === 2 && parts.every((p) => p.state === 'joined') && now['sub1/part1.txt'] === '1\n' && now['sub2/part2.txt'] === '2\n' && now['menu.txt'].includes('middle, 1') && !('old.txt' in now)
    if (!mine || !whole || Object.keys(now).length !== 4 || foreign(dir).length) bad.push(`${steps[at] || 'whole'} (${at} ${meanwhile}): ${JSON.stringify([parts.map((p) => p.state), now, engine.jobs.get(jobId)!.log?.map((l) => l.text)])}`)
    // Each part is one moment, and going back to the beginning leaves the folder as it was, with the person's own.
    const tl = await undo.line('chat')
    if (tl.moments.filter((m) => m.kind === 'joined').length !== 2) bad.push(`${steps[at]} (${at} ${meanwhile}): moments ${JSON.stringify(tl.moments.map((m) => [m.kind, m.title]))}`)
    if (!meanwhile) {
      const r = await undo.go('chat', tl.moments[0].id, true, [])
      if (!r.ok || JSON.stringify(all(dir)) !== JSON.stringify(first)) bad.push(`${steps[at]} (${at}): back at the beginning ${JSON.stringify([r, all(dir)])}`)
    }
    // Everything the app kept goes, also what a cut-short one left.
    for (const s of join.plain.list()) if (!(await join.plain.drop(s.key, () => false))) bad.push(`${steps[at]} (${at}): the store stays: ${fs.readdirSync(s.dir)}`)
    undo.dispose()
    engine.dispose()
    return over
  }
  await one(-1, false)
  const total = steps.length
  const list = Array.from({ length: total }, (_, n) => [n, atWork] as [number, boolean])
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let x = list.shift(); x; x = list.shift()) if (!(await one(...x).catch((e: Error) => { bad.push(`${steps[x![0]]} (${x}): ${e.message}`); return true }))) bad.push(`step ${x[0]} was never reached`)
  }))
  c.same(`ended: the app ended at each of ${total} moments of two parts going in${atWork ? ', the person changes files before it starts again' : ''}: both are in once, nothing of the person’s is lost, each can be taken back, and nothing is left behind`, [bad, total >= 20], [[], true])
}
