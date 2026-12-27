import { execFile, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { shareOf } from '../../guard'
import { online } from '../../storage/guard'
import { placed, spreadAll, type Play, type Went } from './files'
import { COMMA, ONE, PATTERN, STAR, Unsure } from './read'
import { Tree, type Node } from './tree'

// Git is not imitated: it runs, in a copy. The copy is made file by file and has settings of its own; of the project's
// only those are taken over that change what the few commands here do. Nothing that starts a program comes along: no
// hooks, no filters, no helpers. The only server is another copy. Where one of those would have had a part, no rehearsal.

const P = fs.promises
/** Copied at most, for one command: the same as for a copy of a folder (engine/plain.ts). */
export const MOST = { files: 5_000, bytes: 200 * 1024 * 1024 }
/** Installed or built: made again by a program, so not looked into. A build only beside the file that says so. */
const INSTALLED = new Set(['node_modules', 'bower_components', '.venv', 'venv', '__pycache__', '.gradle', '.next', '.nuxt', '.turbo', '.cache', '.parcel-cache', '.pytest_cache', '.mypy_cache', '.svelte-kit'])
const BUILT = new Set(['dist', 'build', 'out', 'coverage', 'target', 'bin', 'obj'])
const RECIPE = /^(?:package\.json|cargo\.toml|pom\.xml|build\.gradle(?:\.kts)?|.+\.(?:cs|fs|vb)proj)$/i
export const madeAgain = (dir: string, beside: (dir: string) => string[]): boolean => {
  const name = path.basename(dir).toLowerCase()
  return INSTALLED.has(name) || (BUILT.has(name) && beside(path.dirname(dir)).some((n) => RECIPE.test(n)))
}

export interface Repo {
  /** The folder its files lie in. */
  root: string
  /** HEAD and the list of what is staged. */
  own: string
  /** Branches and contents. The same as `own` except in a second work copy. */
  common: string
  node: Node
}
interface Laid { node: Node; size: number; at: number }
/** A repository as it is played: `dir` holds its files, `git` its history. */
export interface Stage {
  repo: Repo
  dir: string
  git: string
  /** What was laid there, by its place in it; null: a folder that only stands for one. */
  files?: Map<string, Laid | null>
  history: boolean
  me: string
  tracked: Map<string, string>
  set: Map<string, string[]>
  /** Commits only the record of where a branch was still leads to, since Git worked in the copy. */
  loose: string[]
}
export interface Lost { sha: string; other: boolean }
/** What a branch lost: on a server, or here when it was set back. `here`: this project still has every one of them. */
export interface Served { branch: string; gone: boolean; commits: Lost[]; here: boolean }

const clean = (): NodeJS.ProcessEnv => { const e = { ...process.env }; for (const k of Object.keys(e)) if (/^GIT_/i.test(k)) delete e[k]; return e }
const slash = (p: string): string => p.replace(/\\/g, '/')
const lines = (s: string): string[] => s.split('\n').map((l) => l.trim()).filter(Boolean)

export class GitPlay {
  readonly stages = new Map<string, Stage>()
  readonly served: Served[] = []
  /** Commits that were in a project's store and are gone from it, or that nothing leads to any more. */
  readonly forgotten: { gone: Lost[]; loose: Lost[] }[] = []
  private n = 0
  private files = 0
  private bytes = 0
  private readonly running = new Set<ChildProcess>()
  constructor(private readonly tree: Tree, private readonly room: string, private readonly go: () => void, private readonly left: () => number) {}

  stop(): void { for (const c of this.running) c.kill() }

  /** `at`: a folder of the copy, or for reading its settings only, the project's. */
  run(at: string, args: string[], more: Record<string, string> = {}, input?: string): Promise<{ ok: boolean; out: string }> {
    this.go()
    return new Promise((done) => {
      const c = execFile('git', args, {
        cwd: at, windowsHide: true, timeout: Math.max(1, this.left()), maxBuffer: 256 * 1024 * 1024,
        env: { ...clean(), GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'file', GIT_PAGER: 'cat', GIT_EDITOR: 'true', GIT_SSH_COMMAND: 'false', GIT_ASKPASS: 'false', LC_ALL: 'C', ...more },
      }, (e, out) => { this.running.delete(c); done({ ok: !e, out: String(out) }) })
      this.running.add(c)
      c.stdin?.on('error', () => undefined)
      c.stdin?.end(input ?? '')
    })
  }
  /** Git in a copy: none of this computer's settings, and none of the project's that were not written into it. */
  private in(s: { git: string }, at: string, args: string[], input?: string): Promise<{ ok: boolean; out: string }> {
    return this.run(at, args, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(this.room, 'none'), GIT_ATTR_NOSYSTEM: '1', XDG_CONFIG_HOME: path.join(this.room, 'none'), HOME: this.room, GIT_CEILING_DIRECTORIES: this.room, ...(at === s.git ? { GIT_DIR: s.git } : {}) }, input)
  }

  /** The project a folder belongs to, by what the picture holds of it. */
  async repo(dir: string, tree = this.tree): Promise<Repo | null> {
    for (let at = dir; ; at = path.dirname(at)) {
      const n = await tree.at(path.join(at, '.git'))
      if (n?.kind === 'link') throw new Unsure('a history behind a link')
      if (n) {
        const root = (await tree.at(at))!
        if (n.kind === 'dir') return { root: at, own: n.src!, common: n.src!, node: root }
        const own = /^gitdir:\s*(.+?)\s*$/m.exec(await P.readFile(n.src!, 'utf8'))?.[1]
        if (!own) throw new Unsure('a project whose history cannot be found')
        const full = path.resolve(n.src!, '..', own)
        const to = await P.readFile(path.join(full, 'commondir'), 'utf8').catch(() => '')
        const common = to.trim() ? path.resolve(full, to.trim()) : full
        if (shareOf(full) || shareOf(common)) throw new Unsure('a history on another computer')
        return { root: at, own: full, common, node: root }
      }
      if (path.dirname(at) === at) return null
    }
  }

  private async lay(from: string, to: string): Promise<Laid | null> {
    this.go()
    const s = await P.lstat(from).catch(() => null)
    if (!s) return null
    if (!s.isFile()) throw new Unsure('something in the project that is no file')
    if (online(s)) throw new Unsure('files that are only online')
    this.files++
    this.bytes += s.size
    if (this.files > MOST.files || this.bytes > MOST.bytes) throw new Unsure('too much to copy')
    await P.mkdir(path.dirname(to), { recursive: true })
    await P.copyFile(from, to).catch(() => { throw new Unsure('a file that cannot be read') })
    await P.utimes(to, s.atime, s.mtime)
    return { node: null as never, size: s.size, at: s.mtimeMs }
  }
  private async layAll(list: [from: string, to: string][]): Promise<void> {
    let i = 0
    await Promise.all(Array.from({ length: 24 }, async () => { while (i < list.length) { const x = list[i++]; await this.lay(...x) } }))
  }
  private async below(dir: string): Promise<string[]> {
    const list = await P.readdir(dir, { withFileTypes: true }).catch(() => [])
    const out: string[] = []
    for (const e of list) {
      if (e.isSymbolicLink()) throw new Unsure('links in the history')
      if (e.isDirectory()) out.push(...(await this.below(path.join(dir, e.name))).map((f) => `${e.name}/${f}`))
      else if (e.isFile()) out.push(e.name)
      if (out.length > MOST.files) throw new Unsure('too much to copy')
    }
    return out
  }

  /** The settings that count, as Git itself puts them together for this folder. Reading them starts nothing. */
  private async settings(own: string): Promise<Map<string, string[]>> {
    // Started from the copy's side: a program standing in the project's folder would keep it from being deleted.
    const r = await this.run(this.room, ['config', '--list', '-z', '--includes'], { GIT_DIR: own })
    if (!r.ok) throw new Unsure('settings that cannot be read')
    const out = new Map<string, string[]>()
    for (const l of r.out.split('\0')) if (l) { const i = l.indexOf('\n'); const k = i < 0 ? l : l.slice(0, i); out.set(k, [...(out.get(k) || []), i < 0 ? 'true' : l.slice(i + 1)]) }
    const last = (k: string): string => (out.get(k)?.at(-1) || '').toLowerCase()
    for (const k of out.keys()) if (/^extensions\.(?!worktreeconfig$)/.test(k) || (k === 'extensions.worktreeconfig' && last(k) === 'true')) throw new Unsure('a kind of history not known here')
    // Settings that name a program, or take other projects along: what comes of them is not known here.
    for (const k of out.keys()) if (/^hook\.|^gc\.recentobjectshook$|^core\.alternaterefscommand$/.test(k) || (/^(?:submodule\.recurse|push\.recursesubmodules|push\.gpgsign)$/.test(k) && !/^(?:false|no|off|0)$/.test(last(k)))) throw new Unsure('settings that start something of their own')
    if (last('core.sparsecheckout') === 'true') throw new Unsure('a project of which only a part is here')
    return out
  }
  private async write(git: string, set: Map<string, string[]>, more: [string, string][]): Promise<void> {
    const keep = /^(?:core\.(?:autocrlf|eol|safecrlf|ignorecase|filemode|symlinks|longpaths|precomposeunicode|protecthfs|protectntfs|bare|logallrefupdates|abbrev|bigfilethreshold)|clean\.requireforce|user\.(?:name|email)|push\.(?:default|followtags)|branch\..+\.(?:remote|merge|pushremote)|remote\.pushdefault|remote\..+\.(?:fetch|push|mirror)|gc\.(?:.+\.)?(?:reflogexpire|reflogexpireunreachable|pruneexpire|packrefs|cruftpacks)|receive\.(?:deny\w+|maxinputsize|unpacklimit|fsckobjects|procreceiverefs)|transfer\.(?:hiderefs|unpacklimit|fsckobjects))$/
    const all: [string, string][] = [...[...set].filter(([k]) => keep.test(k)).flatMap(([k, v]) => v.map((x): [string, string] => [k, x])), ['core.fsmonitor', 'false'], ['core.checkstat', 'minimal'], ['core.trustctime', 'false'], ['gc.auto', '0'], ['maintenance.auto', 'false'], ['gc.autodetach', 'false'], ['protocol.allow', 'never'], ['protocol.file.allow', 'always'], ['receive.autogc', 'false'], ...more]
    const q = (v: string): string => `"${v.replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\n')}"`
    await P.writeFile(path.join(git, 'config'), `[core]\n\trepositoryformatversion = 0\n${all.map(([k, v]) => { const m = /^([^.]+)\.(?:(.+)\.)?([^.]+)$/.exec(k)!; return `[${m[1]}${m[2] === undefined ? '' : ` ${q(m[2])}`}]\n\t${m[3]} = ${q(v)}\n` }).join('')}`)
  }
  /** A program of the project's would run at this: what it does is not known. */
  private async hooks(repo: Repo, set: Map<string, string[]>, names: RegExp): Promise<void> {
    const at = set.get('core.hookspath')?.at(-1)
    const dirs = at === undefined ? [path.join(repo.common, 'hooks')] : [path.resolve(repo.root, at.replace(/^~(?=\/)/, process.env.HOME || process.env.USERPROFILE || '~'))]
    for (const d of dirs) for (const n of await P.readdir(d).catch(() => [] as string[])) if (names.test(n)) throw new Unsure(`a program of the project’s that runs with it (${n})`)
  }

  /** Copies of the branches and of what is staged. With `objects` also of every version of every file. */
  private async history(repo: Repo, to: string, objects: boolean): Promise<void> {
    await P.mkdir(path.join(to, 'objects'), { recursive: true })
    await P.mkdir(path.join(to, 'refs'), { recursive: true })
    for (const f of ['shallow', 'info/grafts', 'info/sparse-checkout', 'objects/info/alternates', 'reftable']) if (fs.existsSync(path.join(repo.common, f))) throw new Unsure('a history that is not all here')
    const own = (await P.readdir(repo.own)).filter((f) => /^(?:HEAD|ORIG_HEAD|index|sharedindex\..+)$/.test(f))
    if ((await P.readdir(repo.own)).some((f) => /^(?:MERGE_HEAD|CHERRY_PICK_HEAD|REVERT_HEAD|BISECT_LOG|rebase-merge|rebase-apply)$/.test(f) || /\.lock$/.test(f))) throw new Unsure('Git is in the middle of something there')
    const parts = await Promise.all(['refs', ...(objects ? ['logs', 'objects'] : [])].map(async (d) => (await this.below(path.join(repo.common, d))).filter((f) => !/\.lock$|^tmp_|\/tmp_/.test(f)).map((f): [string, string] => [path.join(repo.common, d, f), path.join(to, d, f)])))
    await this.layAll([
      ...own.map((f): [string, string] => [path.join(repo.own, f), path.join(to, f)]),
      ...['packed-refs', 'info/exclude', 'info/attributes'].map((f): [string, string] => [path.join(repo.common, f), path.join(to, f)]),
      ...parts.flat(),
    ])
    // A second work copy has a record of its own of where it was.
    if (objects && repo.own !== repo.common) await this.lay(path.join(repo.own, 'logs', 'HEAD'), path.join(to, 'logs', 'HEAD'))
  }

  private async listed(git: string): Promise<Map<string, string>> {
    const r = await this.in({ git }, git, ['ls-files', '-s', '-z'])
    if (!r.ok) throw new Unsure('what is staged cannot be read')
    const out = new Map<string, string>()
    for (const l of r.out.split('\0')) { const m = /^(\d+) (\w+) \d\t([\s\S]+)$/.exec(l); if (m) out.set(m[3], m[1] === '160000' ? 'project' : m[2]) }
    return out
  }

  /** A second copy only for looking things up: the contents are read where they are, and never written. */
  private readers = new Map<string, Promise<Stage>>()
  reader(repo: Repo): Promise<Stage> {
    const have = this.stages.get(repo.common)
    if (have) return Promise.resolve(have)
    let r = this.readers.get(repo.own)
    if (!r) this.readers.set(repo.own, (r = this.make(repo, { work: false, objects: false })))
    return r
  }

  private async make(repo: Repo, o: { work: boolean; objects: boolean; settings?: Map<string, string[]>; more?: [string, string][] }): Promise<Stage> {
    const dir = path.join(this.room, `p${++this.n}`)
    const git = path.join(dir, '.git')
    await P.mkdir(git, { recursive: true })
    const [set] = await Promise.all([o.settings ?? this.settings(repo.own), this.history(repo, git, o.objects)])
    const more = [...(o.more || [])]
    if (o.work) {
      // What the person has Git leave alone everywhere counts for "what Git does not know" too.
      const home = process.env.HOME || process.env.USERPROFILE || ''
      const at = set.get('core.excludesfile')?.at(-1)?.replace(/^~(?=\/)/, home) || path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'git', 'ignore')
      const text = await P.readFile(at, 'utf8').catch(() => '')
      if (text) { await P.writeFile(path.join(this.room, `ignore${this.n}`), text); more.push(['core.excludesfile', slash(path.join(this.room, `ignore${this.n}`))]) }
      if (set.get('core.attributesfile') || set.get('core.worktree')) throw new Unsure('settings that lead elsewhere')
    }
    await this.write(git, set, more)
    return { repo, dir, git, history: o.objects, me: (set.get('user.email')?.at(-1) || '').toLowerCase(), tracked: await this.listed(git), set, loose: [] }
  }

  /** The project with its files. */
  private async full(repo: Repo, o: { objects: boolean; hooks: RegExp; whole: boolean }): Promise<Stage> {
    const have = this.stages.get(repo.common)
    if (have) {
      if (!have.files || (o.objects && !have.history)) throw new Unsure('two different things in one project')
      if (have.repo.root !== repo.root) throw new Unsure('two copies of one project')
      await this.hooks(repo, have.set, o.hooks)
      return have
    }
    const set = await this.settings(repo.own)
    await this.hooks(repo, set, o.hooks)
    const s = await this.make(repo, { work: true, objects: o.objects, settings: set })
    this.stages.set(repo.common, s)
    s.files = new Map()
    const heavy: string[] = []
    const list: [Node, string][] = []
    const walk = async (n: Node, rel: string): Promise<void> => {
      for (const k of await this.tree.kids(n)) {
        this.go()
        if (!rel && k.name === '.git') continue
        const r = rel ? `${rel}/${k.name}` : k.name
        if (k.kind === 'link') throw new Unsure('links in the project')
        if (k.name === '.git') throw new Unsure('a project inside the project')
        if (k.kind === 'file') {
          if (k.name === '.gitattributes') await this.plain(k.src!)
          list.push([k, r])
        } else if (!o.whole && madeAgain(k.src || r, () => [...(n.kids?.values() || [])].flatMap((x) => (x ? [x.name] : []))) && ![...s.tracked.keys()].some((f) => f.toLowerCase().startsWith(`${r.toLowerCase()}/`))) {
          // Thousands of files of which none is anybody's work: one stands for all. It goes as a whole or not at all.
          if ((await this.tree.all(k)).some((x) => x.name === '.git' || x.kind === 'link')) throw new Unsure('a project or a link in what is installed')
          heavy.push(r)
          s.files!.set(r, null)
          await P.mkdir(path.join(s.dir, r), { recursive: true })
          await P.writeFile(path.join(s.dir, r, 'stands-for-all'), '')
        } else { await P.mkdir(path.join(s.dir, r), { recursive: true }); await walk(k, r) }
      }
    }
    await this.plain(path.join(s.git, 'info', 'attributes'))
    await walk(repo.node, '')
    // Taken away here, and back again with the next step.
    for (const f of s.tracked.keys()) if (/(?:^|\/)\.gitattributes$/.test(f) && !list.some(([, r]) => r === f)) throw new Unsure('rules for its files that are not there now')
    let i = 0
    await Promise.all(Array.from({ length: 24 }, async () => { while (i < list.length) { const [n, r] = list[i++]; const l = await this.lay(n.src!, path.join(s.dir, r)); if (!l) throw new Unsure('files that change meanwhile'); s.files!.set(r, { ...l, node: n }) } }))
    if (heavy.length && !o.whole) this.heavy.set(s, heavy)
    return s
  }
  private readonly heavy = new Map<Stage, string[]>()
  /** Rules by which a program changes files on their way in and out: that program is not in the copy. */
  private async plain(file: string): Promise<void> {
    const text = await P.readFile(file, 'utf8').catch((e: NodeJS.ErrnoException) => (e.code === 'ENOENT' ? '' : 'filter='))
    if (/\b(?:filter|working-tree-encoding)\s*=/.test(text)) throw new Unsure('programs of the project’s that change files on the way')
  }

  /** What Git did in the copy, done to the picture. */
  private async sync(s: Stage, verb: string): Promise<void> {
    const now = new Set<string>()
    const news: [string, fs.Stats][] = []
    const dirs = new Set<string>()
    const walk = async (rel: string): Promise<void> => {
      for (const e of await P.readdir(path.join(s.dir, rel), { withFileTypes: true })) {
        const r = rel ? `${rel}/${e.name}` : e.name
        if (r === '.git') continue
        if (e.isSymbolicLink()) throw new Unsure('links in the project')
        if (e.isDirectory()) {
          dirs.add(r)
          if (s.files!.get(r) === null) { if (!fs.existsSync(path.join(s.dir, r, 'stands-for-all'))) throw new Unsure('a part of what is installed') } else await walk(r)
          continue
        }
        now.add(r)
        const st = await P.lstat(path.join(s.dir, r))
        const had = s.files!.get(r)
        if (!had || had.size !== st.size || Math.abs(had.at - st.mtimeMs) > 2) news.push([r, st])
      }
    }
    await walk('')
    for (const [r, had] of [...s.files!]) {
      if (had ? now.has(r) : dirs.has(r)) continue
      const n = had ? had.node : await this.tree.at(path.join(s.repo.root, r))
      if (n?.parent) { this.tree.drop(n); n.state = verb !== 'clean' }
      s.files!.delete(r)
    }
    for (const [r, st] of news) {
      if (path.basename(r) === '.gitattributes') await this.plain(path.join(s.dir, r))
      const up = await this.tree.dir(path.join(s.repo.root, path.dirname(r)))
      if (!up) throw new Unsure('a file where a folder goes')
      const node: Node = { name: path.basename(r), kind: 'file', parent: null, src: path.join(s.dir, r), git: true }
      this.tree.put(up, node.name, node)
      s.files!.set(r, { node, size: st.size, at: st.mtimeMs })
    }
    // Folders Git took away with the last file in them.
    const empty = async (n: Node, rel: string): Promise<void> => {
      for (const k of await this.tree.kids(n)) {
        const r = rel ? `${rel}/${k.name}` : k.name
        if (k.kind !== 'dir' || r === '.git' || s.files!.get(r) === null) continue
        await empty(k, r)
        if (!dirs.has(r) && !(await this.tree.kids(k)).length) this.tree.drop(k)
      }
    }
    await empty(s.repo.node, '')
    s.tracked = await this.listed(s.git)
  }

  /** What was changed in the picture since Git last worked in the copy. */
  private async fresh(s: Stage): Promise<void> {
    for (const [r, had] of s.files!) {
      const n = await this.tree.at(path.join(s.repo.root, r))
      if (had ? n !== had.node : !n) throw new Unsure('files that were changed between two steps of Git')
    }
  }

  async play(p: Play, words: string[]): Promise<Went> {
    let i = 0
    let at = p.at
    while (words[i] === '-C' && words[i + 1]) { at = placed({ ...p, at }, words[i + 1]); i += 2 }
    const verb = words[i]
    // Only a real shell puts names in place of a pattern; to PowerShell's programs it goes as it is.
    if (p.shell !== 'sh' && words.some((w) => !w || /[",]/.test(w) || w === COMMA)) throw new Unsure('words PowerShell hands on in another way')
    const args = p.shell === 'sh' ? await spreadAll({ ...p, at }, words.slice(i + 1)) : words.slice(i + 1).map((w) => w.replaceAll(STAR, '*').replaceAll(ONE, '?'))
    if (!verb || args.some((a) => PATTERN.test(a))) throw new Unsure('which part of Git it is')
    if ((await this.tree.at(at))?.kind !== 'dir') return false
    const repo = await this.repo(at)
    if (!repo) return false
    const known = (is: RegExp): string[] => { const [flags, rest]: string[][] = [[], []]; let end = false; for (const a of args) { if (!end && a === '--') { end = true; continue } if (!end && a.startsWith('-')) { if (!is.test(a)) throw new Unsure(`the option ${a}`); flags.push(a) } else rest.push(a) } return rest }
    const inside = (list: string[]): void => { for (const a of list) if (/^:|^[/\\]|^[a-z]:|(?:^|[\\/])\.\.(?:[\\/]|$)|\\/i.test(a)) throw new Unsure('a place given in a way of Git’s own') }
    const work = async (o: { objects: boolean; hooks: RegExp; whole: boolean }): Promise<Went> => {
      const s = await this.full(repo, o)
      await this.fresh(s)
      const cwd = path.join(s.dir, path.relative(repo.root, at))
      if (!fs.existsSync(cwd)) throw new Unsure('the folder it stands in')
      const heavy = this.heavy.get(s)
      // Whether what stands for all goes with the rest hangs on whether Git leaves it alone.
      if (heavy && verb === 'clean' && !args.some((a) => /^-[a-z]*x/.test(a))) {
        for (const h of heavy) if (!(await this.in(s, s.dir, ['check-ignore', '-q', '--no-index', `${h}/`])).ok) throw new Unsure('installed things that Git does not leave alone')
      }
      const goes = o.objects && !args.includes('--') && args.some((a) => !a.startsWith('-') && a !== 'HEAD' && a !== '.')
      const head = async (): Promise<string> => (await this.in(s, s.dir, ['rev-parse', '--verify', '-q', 'HEAD'])).out.trim()
      const old = goes ? await head() : ''
      const branch = /^ref: refs\/heads\/(.+)$/m.exec(await P.readFile(path.join(s.git, 'HEAD'), 'utf8'))?.[1]
      const r = await this.in(s, cwd, [verb, ...args])
      await this.sync(s, verb)
      if (old && old !== (await head())) {
        // The branch stands somewhere else now: which commits does nothing lead to any more?
        const l = await this.in(s, s.git, ['log', '--format=%H %ae', '--stdin'], [old, '--not', '--all', 'HEAD'].join('\n'))
        if (!l.ok) throw new Unsure('commits that cannot be read')
        const commits = lines(l.out).map((x): Lost => ({ sha: x.slice(0, 40), other: !!s.me && x.slice(41).trim().toLowerCase() !== s.me }))
        s.loose.push(...commits.map((c) => c.sha))
        // Still found by the record of where the branch was, if Git keeps one here.
        if (commits.length) this.served.push({ branch: branch || 'HEAD', gone: false, commits, here: fs.existsSync(path.join(s.git, 'logs', 'HEAD')) })
      }
      return r.ok
    }
    const any = /^(?:post-checkout|post-index-change|reference-transaction|pre-auto-gc)$/
    if (verb === 'clean') { inside(known(/^(?:-[fdxXq]+|--force|--quiet)$/)); return work({ objects: false, hooks: /^post-index-change$/, whole: false }) }
    if (verb === 'reset') {
      const rest = known(/^(?:--hard|-q|--quiet)$/)
      if (!args.includes('--hard') || rest.length > 1) throw new Unsure('a reset that keeps the files')
      inside(rest)
      return work({ objects: true, hooks: any, whole: false })
    }
    if (verb === 'checkout' || verb === 'restore') {
      inside(known(verb === 'checkout' ? /^(?:-[fq]+|--force|--quiet)$/ : /^(?:-[qW]+|--quiet|--worktree|--source=[\w./~^@-]+)$/))
      return work({ objects: true, hooks: any, whole: false })
    }
    if (verb === 'reflog' || verb === 'gc') {
      if (verb === 'reflog' ? args[0] !== 'expire' || args.slice(1).some((a) => !/^--(?:all|rewrite|updateref|expire=[\w.]+|expire-unreachable=[\w.]+)$/.test(a)) : args.some((a) => !/^(?:--prune(?:=[\w.]+)?|--quiet|-q|--aggressive)$/.test(a))) throw new Unsure('its options')
      return this.forget(repo, [verb, ...args])
    }
    if (verb === 'push') return this.push(repo, args)
    throw new Unsure(`git ${verb}`)
  }

  private async alone(repo: Repo): Promise<void> {
    if (repo.own !== repo.common || (await P.readdir(path.join(repo.common, 'worktrees')).catch(() => [])).length) throw new Unsure('a project with more than one work copy')
  }
  private async commits(s: Stage, args: string[]): Promise<Map<string, boolean>> {
    const r = await this.in(s, s.git, ['log', '--no-walk=unsorted', '--format=%H %ae', '--stdin'], args.join('\n'))
    if (!r.ok) throw new Unsure('commits that cannot be read')
    return new Map(lines(r.out).map((l) => [l.slice(0, 40), !!s.me && l.slice(41).trim().toLowerCase() !== s.me]))
  }

  private async forget(repo: Repo, args: string[]): Promise<Went> {
    let s = this.stages.get(repo.common)
    if (s && (s.files || !s.history)) throw new Unsure('two different things in one project')
    if (!s) {
      await this.alone(repo)
      const set = await this.settings(repo.own)
      await this.hooks(repo, set, /^(?:reference-transaction|pre-auto-gc)$/)
      s = await this.make(repo, { work: false, objects: true, settings: set })
      this.stages.set(repo.common, s)
    }
    const kept = async (): Promise<Map<string, string>> => new Map(lines((await this.in(s, s.git, ['cat-file', '--batch-all-objects', '--batch-check=%(objectname) %(objecttype)'])).out).map((l) => l.split(' ') as [string, string]))
    const found = async (): Promise<Set<string>> => new Set(lines((await this.in(s, s.git, ['rev-list', '--all', '--reflog', 'HEAD', '--'])).out))
    const [all, led] = await Promise.all([kept(), found()])
    const were = await this.commits(s, [...all].filter(([, t]) => t === 'commit').map(([x]) => x))
    const r = await this.in(s, s.git, args)
    if (!r.ok) throw new Unsure('Git says no to it')
    const [left, leads] = await Promise.all([kept(), found()])
    const one = (sha: string): Lost => ({ sha, other: !!were.get(sha) })
    const gone = [...were.keys()].filter((x) => !left.has(x)).map(one)
    // Versions of files that were in no commit: nobody can say what they were.
    if (!gone.length && [...all].some(([x, t]) => t === 'blob' && !left.has(x))) throw new Unsure('versions of files that are in no commit')
    this.forgotten.push({ gone, loose: [...led].filter((x) => left.has(x) && !leads.has(x)).map(one) })
    return true
  }

  private async push(repo: Repo, args: string[]): Promise<Went> {
    const flags = args.filter((a) => a.startsWith('-'))
    const rest = args.filter((a) => !a.startsWith('-'))
    if (flags.some((a) => !/^(?:-[fduq]+|--force|--force-with-lease|--delete|--set-upstream|--quiet|--prune|--mirror|--all|--tags|--no-verify|--porcelain)$/.test(a))) throw new Unsure('its options')
    if (this.stages.get(repo.common)) throw new Unsure('two different things in one project')
    const set = await this.settings(repo.own)
    if (!flags.includes('--no-verify')) await this.hooks(repo, set, /^pre-push$/)
    await this.hooks(repo, set, /^reference-transaction$/)
    if ([...set.keys()].some((k) => /^url\./.test(k))) throw new Unsure('names of servers that stand for others')
    const head = /^ref: refs\/heads\/(.+)$/m.exec(await P.readFile(path.join(repo.own, 'HEAD'), 'utf8').catch(() => ''))?.[1]
    const remote = rest[0] ?? (head && (set.get(`branch.${head}.pushremote`) ?? set.get('remote.pushdefault') ?? set.get(`branch.${head}.remote`))?.at(-1)) ?? 'origin'
    const urls = set.get(`remote.${remote}.pushurl`) ?? set.get(`remote.${remote}.url`)
    if (urls?.length !== 1 || set.get(`remote.${remote}.receivepack`) || set.get(`remote.${remote}.vcs`)) throw new Unsure('which server it is')
    const url = urls[0].replace(/^file:\/\/(?:localhost)?(?=\/)/i, '').replace(/^\/(?=[a-z]:)/i, '')
    // A server is not on this computer, and what is on it now is not known here.
    if (/:\/\//.test(url) || (/^[^/\\]+:/.test(url) && !(process.platform === 'win32' && /^[a-z]:[\\/]/i.test(url)))) throw new Unsure('a server')
    if (process.platform === 'win32' && /^[\\/]/.test(url)) throw new Unsure('a server')
    const at = path.resolve(repo.root, url)
    if (shareOf(at)) throw new Unsure('a server')
    let far: Repo | null = null
    for (const d of [at, path.join(at, '.git'), `${at}.git`]) if (!far && fs.existsSync(path.join(d, 'HEAD')) && fs.existsSync(path.join(d, 'objects'))) far = { root: path.basename(d) === '.git' ? path.dirname(d) : d, own: d, common: d, node: repo.node }
    if (!far) throw new Unsure('a server that is not there')
    if ((await P.readdir(path.join(far.common, 'worktrees')).catch(() => [])).length) throw new Unsure('a server with more than one work copy')
    const theirs = await this.settings(far.own)
    await this.hooks(far, theirs, /^(?:pre-receive|update|proc-receive|post-receive|post-update|push-to-checkout|reference-transaction)$/)
    const server = await this.make(far, { work: false, objects: true, settings: theirs })
    const s = await this.make(repo, { work: false, objects: true, settings: set, more: [[`remote.${remote}.url`, slash(server.git)]] })
    this.stages.set(repo.common, s)
    const refs = async (): Promise<Map<string, string>> => new Map(lines((await this.in(server, server.git, ['for-each-ref', '--format=%(refname) %(objectname)'])).out).map((l) => l.split(' ') as [string, string]))
    const before = await refs()
    const went = (await this.in(s, s.dir, ['push', ...args])).ok
    const after = await refs()
    const moved = [...before].filter(([n, sha]) => after.get(n) !== sha)
    if (!moved.length) return went
    const r = await this.in(server, server.git, ['log', '--format=%H %ae', '--stdin'], [...moved.map(([, sha]) => sha), ...[...after.values()].map((x) => `^${x}`)].join('\n'))
    if (!r.ok) throw new Unsure('commits that cannot be read')
    const lost = lines(r.out).map((l): Lost => ({ sha: l.slice(0, 40), other: !!s.me && l.slice(41).trim().toLowerCase() !== s.me }))
    const here = lost.length ? await this.in(s, s.git, ['rev-list', '--stdin'], [...lost.map((l) => l.sha), '--not', '--all'].join('\n')) : null
    for (const [n] of moved) if (!/^refs\/(?:heads|tags)\//.test(n)) throw new Unsure('something on the server that is no branch')
    if (moved.length > 1 && lost.length) {
      // Which commit left with which branch is only plain when one branch lost any.
      const by = await Promise.all(moved.map(([n, sha]) => this.in(server, server.git, ['rev-list', '--stdin'], [sha, ...[...after.values()].map((x) => `^${x}`)].join('\n')).then((x) => [n, new Set(lines(x.out))] as const)))
      if (by.filter(([, x]) => x.size).length > 1) throw new Unsure('several branches at once')
      for (const [n, mine] of by) this.served.push({ branch: n.replace(/^refs\/\w+\//, ''), gone: !after.has(n), commits: lost.filter((l) => mine.has(l.sha)), here: !!here?.ok && !here.out.trim() })
    } else for (const [n] of moved) this.served.push({ branch: n.replace(/^refs\/\w+\//, ''), gone: !after.has(n), commits: lost, here: !lost.length || (!!here?.ok && !here.out.trim()) })
    return went
  }

  /** The commits of a history that is deleted, and how many of them no server had when it was last asked. */
  async whole(repo: Repo): Promise<{ commits: number; nowhere: number }> {
    const s = await this.reader(repo)
    const count = async (more: string[]): Promise<number> => {
      const r = await this.reading(s, ['rev-list', '--count', '--all', 'HEAD', ...more, '--'])
      if (!r.ok) throw new Unsure('a history that cannot be read')
      return Number(r.out)
    }
    const [commits, nowhere] = await Promise.all([count([]), count(['--not', '--remotes'])])
    return { commits, nowhere }
  }
  /** Reads versions where they lie. */
  private reading(s: Stage, args: string[], input?: string): Promise<{ ok: boolean; out: string }> {
    if (!s.history && s.repo.common.includes(path.delimiter)) throw new Unsure('a folder whose name Git would read as two')
    return this.run(s.git, args, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(this.room, 'none'), GIT_DIR: s.git, ...(s.history ? {} : { GIT_ALTERNATE_OBJECT_DIRECTORIES: path.join(s.repo.common, 'objects') }) }, input)
  }
  /** Which of these contents a branch, a tag or what is staged still leads to. */
  async leads(s: Stage, oids: string[], servers = false): Promise<Set<string>> {
    const out = new Set<string>()
    if (!oids.length) return out
    const staged = servers ? new Set<string>() : new Set(s.tracked.values())
    const rest = oids.filter((o) => { if (staged.has(o)) { out.add(o); return false } return true })
    if (!rest.length) return out
    const there = lines((await this.reading(s, ['cat-file', '--batch-check=%(objectname) %(objecttype)'], `${rest.join('\n')}\n`)).out).filter((l) => l.endsWith(' blob')).map((l) => l.slice(0, 40))
    if (!there.length) return out
    const want = new Set(there)
    const r = await this.reading(s, ['rev-list', '--objects', servers ? '--remotes' : '--all', ...(servers ? [] : s.loose)])
    if (!r.ok) throw new Unsure('a history that cannot be read')
    for (const l of r.out.split('\n')) if (want.has(l.slice(0, 40))) out.add(l.slice(0, 40))
    return out
  }
}
