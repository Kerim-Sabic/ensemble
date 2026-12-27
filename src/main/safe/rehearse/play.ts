import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { holds } from '../lies'
import { online } from '../../storage/guard'
import { DataPlay } from './data'
import { cp, find, mkdir, mv, placed, rd, removeItem, rm, robocopy, spreadAll, type Play, type Went } from './files'
import { GitPlay, madeAgain, type Repo, type Stage } from './git'
import { COMMA, PATTERN, read, Unsure, type Shell } from './read'
import { fold, leadTo, Tree, type Lead, type Node } from './tree'
import { words, type Loss } from './words'

// One rehearsal from beginning to end. It runs in a thread of its own (worker.ts) and leaves nothing behind but a sentence.

export interface Job { command: string; shell: 'sh' | 'ps'; cwd: string; home?: string }
export interface Trial { said?: string; /** Why there is no sentence. For the checks; nobody is told. */ why?: string; ms: number }
/** `room`: a folder only this rehearsal writes in. `kept`: files the app copies first, should the person say yes. */
export interface Given extends Job { room: string; kept: string[]; until: number }

const P = fs.promises
const NOTHING = /^(?:true|:|echo|printf|write-host|write-output)$/

class Player {
  readonly tree: Tree
  readonly git: GitPlay
  readonly data: DataPlay
  pushed = false
  constructor(private readonly job: Given, private readonly go: () => void, lead: Lead | null) {
    this.tree = new Tree(go, lead)
    this.before = new Tree(() => this.go(), lead)
    this.git = new GitPlay(this.tree, job.room, go, () => job.until - Date.now())
    this.data = new DataPlay(job.room, go)
  }

  /** Runs one text after the other the way its shell would. Where it stood at the end is the folder it ended in. */
  async run(text: string, shell: Shell, at: string, depth = 0): Promise<Went> {
    if (depth > 4) throw new Unsure('too many commands within commands')
    const home = this.job.home || (shell === 'sh' && process.env.HOME) || process.env.USERPROFILE || process.env.HOME || ''
    const p: Play = { tree: this.tree, at, shell, go: this.go }
    let last: Went = true
    let strict = false
    for (const step of read(text, shell, home)) {
      this.go()
      if (step.when !== 'always') {
        if (last === undefined) throw new Unsure('whether the next one runs at all')
        if (last !== (step.when === 'ok')) continue
      }
      const [first, ...args] = step.words
      if (shell === 'sh' && first === 'set') {
        if (args.length !== 1 || !/^-[eux]+$/.test(args[0])) throw new Unsure('a setting of the shell')
        strict ||= args[0].includes('e')
        last = true
        continue
      }
      last = await this.one(p, first, args, depth)
      // With `set -e` a script ends at what fails, unless something is made of the failure.
      if (strict && last !== true) throw new Unsure('where the script would end')
    }
    return last
  }

  private async one(p: Play, first: string, args: string[], depth: number): Promise<Went> {
    const sh = p.shell === 'sh'
    const name = first.replace(/^\/(?:usr\/)?bin\//, '').replace(/\.exe$/i, '')
    const is = sh ? name : name.toLowerCase()
    if (NOTHING.test(is)) return true
    if (is === 'cd' || (p.shell === 'ps' && /^(?:chdir|sl|set-location)$/.test(is))) {
      const of = p.shell === 'cmd' ? args.filter((a) => a.toLowerCase() !== '/d') : args
      if (of.length !== 1 || /^-/.test(of[0]) || PATTERN.test(of[0]) || (sh && process.env.CDPATH)) throw new Unsure('where it goes')
      const to = placed(p, of[0])
      const n = await p.tree.at(to)
      if (n?.kind === 'link') throw new Unsure('a folder behind a link')
      if (n?.kind !== 'dir') return false
      p.at = to
      return true
    }
    if (p.shell === 'cmd') {
      if (is === 'rd' || is === 'rmdir') return rd(p, args)
      throw new Unsure(`the program ${first}`)
    }
    if (is === 'git') { if (args.includes('push')) this.pushed = true; return this.git.play(p, args) }
    if (is === 'sqlite3') return this.data.play(p, sh ? await spreadAll(p, args) : args)
    const inner = (at: number): string => { const t = args[at]; if (!t || args.length !== at + 1 || t === COMMA || PATTERN.test(t)) throw new Unsure('a command within the command'); return t }
    if (is === 'cmd') {
      // Git's shell takes a single stroke for a drive.
      if (args[0]?.toLowerCase() !== (sh ? '//c' : '/c')) throw new Unsure('how cmd is called')
      const line = args.length === 2 ? args[1] : args.slice(1).some((a) => /\s/.test(a)) ? '' : args.slice(1).join(' ')
      if (!line || /["\ue000-\uf8ff]/.test(line)) throw new Unsure('a command within the command')
      return this.run(line, 'cmd', p.at, depth + 1)
    }
    if (/^(?:powershell|pwsh)$/.test(is)) {
      let i = 0
      while (/^-(?:noprofile|nologo|noninteractive|executionpolicy|ep)$/i.test(args[i] || '')) i += /^-e/i.test(args[i]) ? 2 : 1
      if (!/^-(?:command|c)$/i.test(args[i] || '')) throw new Unsure('how PowerShell is called')
      const t = inner(i + 1)
      if (t.includes('"')) throw new Unsure('quotes that do not arrive')
      await this.run(t, 'ps', p.at, depth + 1)
      return undefined
    }
    if (sh) {
      if ((is === 'bash' || is === 'sh') && args[0] === '-c') return this.run(inner(1), 'sh', p.at, depth + 1)
      const file = is === 'bash' || is === 'sh' ? args[0] : /^\.{1,2}\/.+\.sh$/.test(first) ? first : null
      if (file) return this.script(p, file, args.length - (file === first ? 0 : 1), file === first, depth)
      const does = ({ rm, find, mv, cp, mkdir } as Record<string, (p: Play, a: string[]) => Promise<Went>>)[is]
      if (does) return does(p, args)
    } else {
      if (/^(?:remove-item|rm|del|erase|ri|rd|rmdir)$/.test(is)) return removeItem(p, args)
      if (is === 'robocopy') return robocopy(p, args)
    }
    throw new Unsure(`the program ${first.slice(0, 40)}`)
  }

  /** A script is read like a command typed in. One sign in it that is not known here, and there is no rehearsal. */
  private async script(p: Play, file: string, more: number, itself: boolean, depth: number): Promise<Went> {
    if (more || file.startsWith('-') || PATTERN.test(file)) throw new Unsure('how the script is called')
    const n = await p.tree.at(placed(p, file))
    if (n?.kind !== 'file') throw new Unsure('a script that is not there')
    if ((await P.stat(n.src!)).size > 64 * 1024) throw new Unsure('a long script')
    const text = await P.readFile(n.src!, 'utf8')
    const by = /^#!\s*(.+?)\s*$/m.exec(text.split('\n')[0])?.[1]
    if (itself || by) if (!by || !/^\/(?:usr\/)?bin\/(?:env )?(?:ba)?sh(?: -e)?$/.test(by)) throw new Unsure('a script for another program')
    return this.run(/ -e$/.test(by || '') && itself ? `set -e\n${text}` : text, 'sh', p.at, depth + 1)
  }

  // ---- What came of it -----------------------------------------------------------------------------------------------

  private async same(a: string, b: string): Promise<boolean> {
    if (a === b) return true
    const [x, y] = await Promise.all([a, b].map((f) => P.stat(f)))
    if (x.size !== y.size) return false
    if (online(x) || online(y)) throw new Unsure('files that are only online')
    return (await this.sum(a, x.size))[0] === (await this.sum(b, y.size))[0]
  }
  /** The name Git gives these bytes, and the one it gives them with plain line ends. */
  private async sum(file: string, size: number): Promise<string[]> {
    const git = (b: Buffer): string => createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex')
    if (size <= 8 * 1024 * 1024) {
      const b = await P.readFile(file)
      const out = [git(b)]
      if (b.includes('\r\n') && !b.includes(0)) out.push(git(Buffer.from(b.toString('latin1').replace(/\r\n/g, '\n'), 'latin1')))
      return out
    }
    const h = createHash('sha1').update(`blob ${size}\0`)
    for await (const part of fs.createReadStream(file, { highWaterMark: 1024 * 1024 })) { this.go(); h.update(part as Buffer) }
    return [h.digest('hex')]
  }

  async loss(): Promise<Loss> {
    const l: Loss = { moved: 0, deleted: 0, over: 0, thrown: 0, only: 0, back: true, quiet: 0, empty: 0, links: 0, history: { projects: 0, commits: 0, nowhere: 0 }, served: this.git.served, gone: { n: 0, others: 0 }, loose: { n: 0, others: 0 }, rows: await this.data.rows(), push: this.pushed }
    const copied = new Map<string, Node>()
    for (const n of this.tree.copies) if (Tree.place(n)) copied.set(fold(n.src!), n)
    const lost: { was: string; as: 'deleted' | 'over' | 'thrown'; state: boolean }[] = []
    const histories: string[] = []
    /** Histories of which something inside is not where it was. */
    const inside = new Set<string>()
    const sizes: Node[] = []
    const { found } = this.tree
    for (let i = 0; i < found.length; i++) {
      if (!(i % 512)) this.go()
      const n = found[i]
      const was = n.was!
      const at = Tree.place(n)
      const stays = at !== null && fold(at) === fold(was)
      const deep = was.split(path.sep)
      const g = deep.findIndex((x) => fold(x) === '.git')
      if (g >= 0) {
        if (g < deep.length - 1) { if (!stays) inside.add(deep.slice(0, g + 1).join(path.sep)) }
        else if (!at && n.kind === 'dir') histories.push(was)
        else if (at && !stays && !(n.parent?.was && fold(path.join(n.parent.was, '.git')) === fold(was))) throw new Unsure('a history that is moved')
        continue
      }
      if (stays) continue
      if (n.kind === 'dir') {
        // Everything in it moved along, also what nobody has looked at yet.
        if (at) await this.tree.all(n)
        else { l.empty++; sizes.push(n) }
        continue
      }
      if (at) { l.moved++; continue }
      if (n.kind === 'link') { l.links++; continue }
      let top = n
      while (top.parent) top = top.parent
      const now = await this.tree.at(was).catch(() => null)
      if (now?.kind === 'file') { if (!(await this.same(now.src!, was))) lost.push({ was, as: now.git ? 'thrown' : 'over', state: !!now.git }) } else if (copied.has(fold(was))) l.moved++
      else lost.push({ was, as: 'deleted', state: !!top.state })
    }
    for (const x of inside) if (!histories.some((h) => fold(h) === fold(x)) && !this.along(x)) throw new Unsure('a part of the history itself')
    // A folder that is a server's history: its files are nobody's documents.
    for (const d of sizes) { const has = (k: string): boolean => !!d.kids?.get(fold(k)); if (['HEAD', 'objects', 'refs'].every(has)) throw new Unsure('the history on a server') }
    await this.sort(lost, histories, l)
    for (const f of this.git.forgotten) for (const c of f.gone) { l.gone.n++; if (c.other) l.gone.others++ }
    const gone = new Set(this.git.forgotten.flatMap((f) => f.gone.map((c) => c.sha)))
    for (const f of this.git.forgotten) for (const c of f.loose) if (!gone.has(c.sha)) { l.loose.n++; if (c.other) l.loose.others++ }
    if (histories.length > 5) throw new Unsure('many projects at once')
    for (const h of histories) {
      const repo = await this.git.repo(path.dirname(h), this.before)
      if (!repo) throw new Unsure('a history that cannot be read')
      const w = await this.git.whole(repo)
      l.history.projects++
      l.history.commits += w.commits
      l.history.nowhere += w.nowhere
    }
    return l
  }
  /** Whether a history moved with its whole project. */
  private along(git: string): boolean {
    const n = this.tree.found.find((x) => x.kind === 'dir' && x.was === git)
    return !!n && Tree.place(n) !== null
  }

  /** The world as it is on the disk: nothing was done to that. */
  private readonly before: Tree
  private readonly repos = new Map<string, Promise<Repo | null>>()
  private readonly again = new Map<string, boolean>()
  private anew(dir: string): boolean {
    let is = this.again.get(dir)
    if (is === undefined) {
      const up = path.dirname(dir)
      is = up !== dir && (madeAgain(dir, (d) => { try { return fs.readdirSync(d) } catch { return [] } }) || this.anew(up))
      this.again.set(dir, is)
    }
    return is
  }

  /** Who else has what is lost: a Git that stays, a program that makes it again, the app's own copies, or nobody. */
  private async sort(lost: { was: string; as: 'deleted' | 'over' | 'thrown'; state: boolean }[], histories: string[], l: Loss): Promise<void> {
    const kept = new Set(this.job.kept.map((f) => fold(this.tree.real(path.resolve(f)))))
    const by = new Map<Repo | null, typeof lost>()
    const seen = new Map<string, Repo>()
    for (const f of lost) {
      const dir = path.dirname(f.was)
      let r = this.repos.get(dir)
      if (!r) this.repos.set(dir, (r = this.git.repo(dir, this.before)))
      let repo = await r
      if (repo) { const one = seen.get(repo.root); if (one) repo = one; else seen.set(repo.root, repo) }
      const of = by.get(repo)
      if (of) of.push(f)
      else by.set(repo, [f])
    }
    for (const [repo, files] of by) {
      this.go()
      let stage: Stage | null = null
      const has = new Set<string>()
      const names = new Map<string, string[]>()
      const made = (f: string): boolean => this.anew(path.dirname(f))
      let anew = new Set(files.filter((f) => made(f.was)).map((f) => f.was))
      if (repo) {
        const gone = histories.some((h) => holds(h, repo.common))
        if (!(gone && anew.size === files.length)) stage = await this.git.reader(repo)
        if (stage && anew.size) {
          // A project that keeps what it built keeps it as its own.
          const own = new Set([...stage.tracked.keys()].map((t) => fold(t.split('/').slice(0, -1).join('/'))))
          anew = new Set([...anew].filter((f) => { let d = path.relative(repo.root, path.dirname(f)).replace(/\\/g, '/'); for (; d && d !== '.'; d = path.posix.dirname(d)) if (own.has(fold(d))) return false; return true }))
        }
        if (stage) {
          const look = files.filter((f) => !anew.has(f.was))
          let i = 0
          await Promise.all(Array.from({ length: 16 }, async () => {
            while (i < look.length) {
              const { was } = look[i++]
              this.go()
              const s = await P.stat(was)
              if (online(s)) throw new Unsure('files that are only online')
              names.set(was, await this.sum(was, s.size))
            }
          }))
          for (const x of await this.git.leads(stage, [...new Set([...names.values()].flat())], gone)) has.add(x)
        }
      }
      for (const f of files) {
        const saved = !!names.get(f.was)?.some((x) => has.has(x))
        if (f.state && saved) { l.quiet++; continue }
        l[f.as]++
        if (!saved && !anew.has(f.was)) l.only++
        if (!saved && !kept.has(fold(f.was))) l.back = false
      }
    }
  }
}

export async function trial(job: Given, stop: AbortSignal): Promise<Trial> {
  const start = Date.now()
  const go = (): void => {
    if (stop.aborted) throw new Unsure('it is answered')
    if (Date.now() > job.until) throw new Unsure('the time is over')
  }
  let player: Player | undefined
  const end = (): void => player?.git.stop()
  stop.addEventListener('abort', end)
  try {
    player = new Player(job, go, leadTo(path.resolve(job.cwd)))
    if ((await player.tree.at(job.cwd))?.kind !== 'dir') throw new Unsure('the folder it starts in')
    await player.run(job.command, job.shell, player.tree.real(path.resolve(job.cwd)))
    const said = words(await player.loss())
    go()
    return { said, ms: Date.now() - start }
  } catch (e) {
    // Anything unforeseen is a reason to say nothing, too.
    return { why: e instanceof Unsure ? e.message : `it did not go as thought (${(e as NodeJS.ErrnoException).code || (e as Error).message})`, ms: Date.now() - start }
  } finally { stop.removeEventListener('abort', end) }
}
