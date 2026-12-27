// The Git side of a space. Two kinds of place:
//   - the project: the person's own folder. Its Git is only ever read. Not one object, ref, branch,
//     setting or line of its history is written; files change only in take(), through Git's own
//     careful checkout, which stops rather than write over anything it did not expect.
//   - the box: a bare repository of ours in the app's data. Every object we make or fetch lives here,
//     and it reads the project's objects beside its own.
// Nothing here runs a program of the project: hooks, file watchers and foreign transports are off. Git goes to other
// places over https and SSH only. A folder others can write to is never opened as a repository: see folder.ts.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { DUO_LIMITS, badPath, folderRemote, plainRemote, secretName, secretText, type ClashWhy, type LeftOut } from '@shared/duo'
import { readJson, writeJson } from '../util'
import { Folder, type Lying } from './folder'
import type { JoinedFile } from '@shared/joins'

export interface GitRun {
  ok: boolean
  code: number
  out: Buffer
  text: string
  err: string
}
interface Opts {
  env?: Record<string, string>
  input?: Buffer | string
  timeout?: number
  max?: number
  /** Somebody is at the screen and pressed for this: a sign-in window of Git's own may open. */
  asked?: boolean
}

const NEVER = ['core.hooksPath=/dev/null/none', 'core.fsmonitor=false', 'core.quotepath=false', 'core.longpaths=true', 'gc.auto=0', 'maintenance.auto=false', 'commit.gpgsign=false', 'protocol.allow=never', 'protocol.https.allow=always', 'protocol.ssh.allow=always', 'submodule.recurse=false', 'fetch.recurseSubmodules=false', 'push.gpgSign=false', 'advice.detachedHead=false', 'merge.renames=false', 'diff.renames=false']
const FLAGS = NEVER.flatMap((c) => ['-c', c])

function environment(o: Opts): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  // Git settings of whoever started the app (a folder, an index) must not reach these commands. How it signs in may.
  for (const [k, v] of Object.entries(process.env)) if (!/^GIT_/i.test(k) || /^GIT_(SSH|SSH_COMMAND|SSH_VARIANT|ASKPASS|SSL_.*|HTTP_.*|EXEC_PATH|CONFIG_GLOBAL|CONFIG_SYSTEM|CONFIG_NOSYSTEM)$/i.test(k)) env[k] = v
  env.GIT_TERMINAL_PROMPT = '0'
  env.GIT_OPTIONAL_LOCKS = '0'
  env.LC_ALL = 'C'
  if (!o.asked) env.GCM_INTERACTIVE = 'never'
  for (const [k, v] of Object.entries(o.env || {})) env[k] = v
  return env
}

export function git(cwd: string, args: string[], o: Opts = {}): Promise<GitRun> {
  return new Promise((resolve) => {
    const child = spawn('git', [...FLAGS, ...args], { cwd, windowsHide: true, env: environment(o), stdio: ['pipe', 'pipe', 'pipe'] })
    const out: Buffer[] = []
    let err = ''
    let size = 0
    let over = ''
    const stop = (why: string): void => {
      over ||= why
      child.kill()
    }
    const timer = setTimeout(() => stop('It took too long.'), o.timeout ?? 120_000)
    child.stdout.on('data', (c: Buffer) => {
      size += c.length
      if (size > (o.max ?? 256 * 1024 * 1024)) stop('It was larger than allowed.')
      else out.push(c)
    })
    child.stderr.on('data', (c: Buffer) => {
      if (err.length < 20_000) err += c.toString('utf8')
    })
    const end = (code: number, extra = ''): void => {
      clearTimeout(timer)
      const all = Buffer.concat(out)
      let text: string | null = null
      resolve({ ok: code === 0 && !over, code: over ? -1 : code, out: all, get text() { return (text ??= all.toString('utf8')) }, err: over || (extra + err).replace(/(https?:\/\/)[^/@\s]*@/gi, '$1') })
    }
    child.on('error', (e) => end(-1, e.message))
    child.on('close', (code) => end(code ?? -1))
    child.stdin.on('error', () => {})
    child.stdin.end(o.input ?? '')
  })
}

const need = async (r: Promise<GitRun>, what: string): Promise<GitRun> => {
  const v = await r
  if (!v.ok) throw new Error(`${what}: ${v.err.trim().split('\n').slice(-2).join(' ') || `Git answered ${v.code}`}`)
  return v
}
const zlist = (text: string): string[] => text.split('\0').filter(Boolean)

/**
 * A folder of ours is taken away with everything in it. Git writes its objects read-only, and inside
 * the app Node's own recursive delete stops at those on Windows: they are made writable first. Links are
 * removed, never followed. False when something is still held.
 */
export async function clear(dir: string): Promise<boolean> {
  const gone = (): Promise<boolean> => fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 2 }).then(() => true, () => false)
  if (await gone()) return true
  const free = async (d: string): Promise<void> => {
    for (const e of await fs.promises.readdir(d, { withFileTypes: true }).catch(() => [])) {
      const at = path.join(d, e.name)
      if (e.isDirectory()) await free(at)
      else if (e.isFile()) await fs.promises.chmod(at, 0o600).catch(() => {})
    }
  }
  await free(dir)
  return gone()
}

export interface Project {
  /** The checkout's top folder, and the part of it the chat works in ("" for all of it). */
  top: string
  prefix: string
  objects: string
  index: string
  format: string
  head: string | null
  branch: string | null
  remote: { name: string; url: string; push: string } | null
  /** How this project signs in at its remote, when it has settings of its own for that: handed on by environment, never written anywhere. */
  signIn: Record<string, string>
}

/** A project as it is right now. Three short questions to Git, side by side. */
export async function projectAt(folder: string): Promise<Project | null> {
  if (!folder || !fs.existsSync(folder)) return null
  const [r, conf, name] = await Promise.all([
    // The last two have no answer in a project without a commit; what stands before them is printed all the same.
    git(folder, ['rev-parse', '--path-format=absolute', '--show-toplevel', '--show-prefix', '--show-object-format', '--git-path', 'objects', '--git-path', 'index', '--verify', '-q', 'HEAD^{commit}']),
    git(folder, ['config', '-z', '--show-scope', '--get-regexp', '^(remote\\..*\\.(url|pushurl)|branch\\..*\\.remote|credential\\..*|http\\..*|url\\..*|core\\.sshcommand|ssh\\.variant)$']),
    git(folder, ['symbolic-ref', '-q', '--short', 'HEAD']),
  ])
  const [top, prefix, format, objects, index, head] = r.text.split('\n')
  if (!top || !index) return null
  const branch = name.ok ? name.text.trim() : null
  const words = conf.text.split('\0')
  const urls = new Map<string, { url?: string; push?: string }>()
  const signIn: Record<string, string> = {}
  let own = ''
  let n = 0
  for (let i = 0; i + 1 < words.length; i += 2) {
    const cut = words[i + 1].indexOf('\n')
    const [key, value] = cut < 0 ? [words[i + 1], 'true'] : [words[i + 1].slice(0, cut), words[i + 1].slice(cut + 1)]
    const m = /^remote\.([\s\S]+)\.(url|pushurl)$/i.exec(key)
    if (m) {
      const u = urls.get(m[1]) || {}
      if (m[2].toLowerCase() === 'url') u.url ??= value
      else u.push ??= value
      urls.set(m[1], u)
    } else if (branch && key === `branch.${branch}.remote`) own = value
    else if (words[i] === 'local' && !/^(branch|remote)\./i.test(key)) {
      signIn[`GIT_CONFIG_KEY_${n}`] = key
      signIn[`GIT_CONFIG_VALUE_${n++}`] = value
    }
  }
  if (n) signIn.GIT_CONFIG_COUNT = String(n)
  const root = path.resolve(top)
  const full = (u: string): string => (/^\.{1,2}([\\/]|$)/.test(u) ? path.resolve(root, u) : /^file:\/\//i.test(u) ? u.replace(/^file:\/\/\/(?=[A-Za-z]:)/i, '').replace(/^file:\/\//i, '') : u)
  // The branch's own remote, else origin, else the first there is.
  const pick = [own, 'origin', ...urls.keys()].find((k) => urls.get(k)?.url)
  const at = pick ? urls.get(pick)! : null
  return {
    top: root,
    prefix: (prefix || '').replace(/\/$/, ''),
    objects: path.resolve(objects),
    index: path.resolve(index),
    format: format || 'sha1',
    head: /^[0-9a-f]{40,64}$/.test(head || '') ? head : null,
    branch,
    remote: at ? { name: pick!, url: full(at.url!), push: full(at.push || at.url!) } : null,
    signIn,
  }
}

export interface Entry {
  path: string
  mode: string
  oid: string
}
export interface Change {
  path: string
  how: 'new' | 'changed' | 'gone'
  from: Entry
  to: Entry
}
const NONE = /^0+$/

/** An answer in Git's shape where Git was not asked. */
const said = (err = ''): GitRun => ({ ok: !err, code: err ? 1 : 0, out: Buffer.alloc(0), text: '', err })

export class Box {
  readonly dir: string
  constructor(
    readonly home: string,
    public project: Project | null,
  ) {
    this.dir = path.join(home, 'box.git')
  }

  format = 'sha1'
  async make(format = this.project?.format || 'sha1'): Promise<void> {
    this.format = format
    if (fs.existsSync(path.join(this.dir, 'HEAD'))) return
    fs.mkdirSync(this.home, { recursive: true })
    // What `git init --bare` writes, without starting a program for it. HEAD last: with it, the box is whole.
    for (const d of ['objects/info', 'objects/pack', 'refs/heads', 'refs/tags']) fs.mkdirSync(path.join(this.dir, d), { recursive: true })
    fs.writeFileSync(path.join(this.dir, 'config'), `[core]\n\trepositoryformatversion = ${format === 'sha1' ? 0 : 1}\n\tfilemode = false\n\tbare = true\n${format === 'sha1' ? '' : `[extensions]\n\tobjectformat = ${format}\n`}`)
    fs.writeFileSync(path.join(this.dir, 'HEAD'), 'ref: refs/heads/main\n')
  }

  private env(more: Record<string, string> = {}): Record<string, string> {
    return { GIT_DIR: this.dir, ...(this.project ? { GIT_ALTERNATE_OBJECT_DIRECTORIES: this.project.objects } : {}), ...more }
  }
  /** On our own objects, with the project's readable beside them. */
  run(args: string[], o: Opts = {}): Promise<GitRun> {
    return git(this.home, args, { ...o, env: this.env(o.env) })
  }
  /** In the project's folder, with an index and an object store of ours. */
  private inside(args: string[], o: Opts = {}): Promise<GitRun> {
    const p = this.project!
    return git(p.top, args, { ...o, env: { GIT_INDEX_FILE: this.index, GIT_OBJECT_DIRECTORY: path.join(this.dir, 'objects'), GIT_ALTERNATE_OBJECT_DIRECTORIES: p.objects, ...o.env } })
  }
  get index(): string {
    return path.join(this.home, 'index')
  }

  // ----- the project as it stands -----

  /** The project's files as a tree of ours, without what never travels. The person's own index is not touched. */
  async snapshot(): Promise<{ tree: string; left: LeftOut[] }> {
    const p = this.project!
    const left: LeftOut[] = []
    fs.rmSync(`${this.index}.lock`, { force: true })
    if (!fs.existsSync(this.index) && fs.existsSync(p.index)) fs.copyFileSync(p.index, this.index)
    const spec = p.prefix ? [`:(top,literal)${p.prefix}`] : [':(top)']
    // What is new here: keys and very large files are not even read into the box.
    const [others, known, ignoredHere, ignoredNow] = await Promise.all([
      need(this.inside(['ls-files', '-z', '-o', '--exclude-standard', '--full-name', '--', ...spec]), 'Reading the project'),
      need(this.inside(['ls-files', '-z', '-c', '--full-name', '--', ...spec]), 'Reading the project'),
      this.inside(['ls-files', '-z', '-c', '-i', '--exclude-standard', '--full-name', '--', ':(top)']),
      need(this.inside(['ls-files', '-z', '-o', '-i', '--exclude-standard', '--directory', '--full-name', '--', ':(top)']), 'Reading the project'),
    ])
    const fresh = zlist(others.text)
    const stay = await this.held(fresh, zlist(ignoredNow.text))
    const out: string[] = []
    // Git on Windows walks through linked folders (junctions) as if they were the project's own. What is behind
    // one is not in the project: it is neither read nor taken for a change.
    const linked = new Map<string, string | null>()
    const behind = (f: string): string | null => {
      const cut = f.lastIndexOf('/')
      if (cut < 0) return null
      const dir = f.slice(0, cut)
      let at = linked.get(dir)
      if (at === undefined) linked.set(dir, (at = behind(dir) || (fs.lstatSync(path.join(p.top, dir), { throwIfNoEntry: false })?.isSymbolicLink() ? dir : null)))
      return at
    }
    for (const f of [...fresh, ...zlist(known.text)]) behind(f)
    for (const dir of new Set([...linked.values()].filter((x): x is string => !!x))) {
      left.push({ path: dir, why: 'link' })
      out.push(dir)
    }
    for (const f of fresh) {
      if (behind(f)) continue
      let why: LeftOut['why'] | null = secretName(f) ? 'secret' : stay.has(f) ? 'ignored' : null
      if (!why) {
        try {
          const st = fs.lstatSync(path.join(p.top, f))
          if (st.isSymbolicLink() || st.isDirectory()) why = 'link'
          else if (st.size > DUO_LIMITS.fileBytes) why = 'large'
        } catch {
          continue
        }
      }
      if (why) {
        left.push({ path: f.replace(/\/$/, ''), why })
        out.push(f.replace(/\/$/, ''))
      }
    }
    const not = path.join(this.home, 'leave-out')
    fs.writeFileSync(not, [...spec, ...out.map((f) => `:(top,exclude,literal)${f}`)].join('\0'))
    await need(this.inside(['add', '-A', '--ignore-errors', `--pathspec-from-file=${not}`, '--pathspec-file-nul'], { timeout: 300_000 }), 'Reading the project')
    // Taken out of the person's own Git and ignored since: it stays here from now on.
    const ignored = zlist(ignoredHere.text)
    if (ignored.length) {
      const own = new Set(zlist((await git(p.top, ['ls-files', '-z', '-c', '-i', '--exclude-standard', '--full-name', '--', ':(top)'])).text))
      const drop = ignored.filter((f) => !own.has(f))
      if (drop.length) await need(this.inside(['update-index', '-z', '--force-remove', '--stdin'], { input: drop.join('\0') }), 'Reading the project')
    }
    return { tree: (await need(this.inside(['write-tree']), 'Reading the project')).text.trim(), left }
  }

  // ----- what Git ignored here once -----

  private get staysFile(): string {
    return path.join(this.home, 'stays.json')
  }
  private stays(): { held: string[]; may: string[]; rules: string[] } {
    const s = readJson<Partial<{ held: string[]; may: string[]; rules: string[] }> | null>(this.staysFile, null)
    return { held: s?.held || [], may: s?.may || [], rules: s?.rules || [] }
  }
  /**
   * Which of these new files stay here because Git ignored them when sharing began, or at any look since. A .gitignore
   * is a file like any other: the other side can change it, and that must not send something the person kept to themselves.
   */
  private async held(fresh: string[], ignored: string[]): Promise<Set<string>> {
    const s = this.stays()
    const low = (f: string): string => f.toLowerCase()
    const held = new Set(s.held)
    const inHeld = (f: string): boolean => {
      if (held.has(f)) return true
      for (let i = f.indexOf('/'); i >= 0; i = f.indexOf('/', i + 1)) if (held.has(f.slice(0, i + 1))) return true
      return false
    }
    const more = ignored.map(low).filter((f) => !inHeld(f))
    if (more.length) {
      for (const f of more) held.add(f)
      writeJson(this.staysFile, { ...s, held: [...held] })
    }
    const out = new Set(fresh.filter((f) => inHeld(low(f))))
    for (const [i, text] of s.rules.entries()) {
      const file = path.join(this.home, `rules-${i}`)
      fs.writeFileSync(file, text)
      const hit = new Set(zlist((await need(this.inside(['ls-files', '-z', '-o', '-i', `--exclude-from=${file}`, '--full-name', '--', ':(top)']), 'Reading the project')).text))
      for (const f of fresh) if (hit.has(f)) out.add(f)
    }
    for (const f of [...out]) if (s.may.includes(low(f))) out.delete(f)
    // What the person put into the project's own Git is no secret of theirs any more.
    if (out.size) for (const f of zlist((await git(this.project!.top, ['ls-files', '-z', '-c', '--full-name', '--', ':(top)'])).text)) out.delete(f)
    return out
  }
  /** The person's yes for one file. */
  letGo(file: string): void {
    const s = this.stays()
    writeJson(this.staysFile, { ...s, may: [...new Set([...s.may, file.toLowerCase()])] })
  }
  /** Before a piece changes what Git ignores: the rules as they were go on holding here, also for files that come later. */
  async keepRules(tree: string): Promise<void> {
    const files = zlist((await need(this.run(['ls-tree', '-r', '-z', '--name-only', '--full-tree', tree]), 'Reading a state')).text).filter((f) => /(^|\/)\.gitignore$/.test(f)).sort((a, b) => a.split('/').length - b.split('/').length)
    const at = await this.entries(tree, files)
    const lines: string[] = []
    for (const f of files) {
      const dir = f.slice(0, -'.gitignore'.length)
      for (const l of ((await this.blob(at.get(f)!.oid, 1024 * 1024))?.toString('utf8') || '').split(/\r?\n/)) {
        if (!l.trim() || l.startsWith('#')) continue
        const [not, rule] = l.startsWith('!') ? ['!', l.slice(1)] : ['', l]
        // A rule with a slash in it counts from its own folder, one without anywhere below it.
        lines.push(!dir ? l : /\/(?=.*\S)/.test(rule.replace(/\/\s*$/, '')) ? `${not}/${dir}${rule.replace(/^\//, '')}` : `${not}/${dir}**/${rule}`)
      }
    }
    const s = this.stays()
    const text = `${lines.join('\n')}\n`
    if (lines.length && !s.rules.includes(text)) writeJson(this.staysFile, { ...s, rules: [...s.rules, text].slice(-20) })
  }

  /** Puts `to` where `from` stands, in the person's folder. Git refuses the whole step when a file is not as `from` has it. */
  async checkout(from: string, to: string): Promise<GitRun> {
    return this.inside(['read-tree', '-m', '-u', from, to], { timeout: 300_000 })
  }

  // ----- trees and commits -----

  async treeOf(commit: string): Promise<string> {
    return (await need(this.run(['rev-parse', '--verify', '-q', `${commit}^{tree}`]), 'Reading a state')).text.trim()
  }
  async has(oid: string): Promise<boolean> {
    return /^[0-9a-f]{40,64}$/.test(oid) && (await this.run(['cat-file', '-e', oid])).ok
  }
  async empty(): Promise<string> {
    return (await need(this.run(['mktree'], { input: '' }), 'Making a state')).text.trim()
  }
  /** Always the same for the same content: no name, no time, nothing about the person. */
  async commit(tree: string, parents: string[] = [], say = 'A sealed Ensemble space. It is not part of the project.'): Promise<string> {
    const who = { GIT_AUTHOR_NAME: 'Ensemble', GIT_AUTHOR_EMAIL: 'space@localhost', GIT_COMMITTER_NAME: 'Ensemble', GIT_COMMITTER_EMAIL: 'space@localhost', GIT_AUTHOR_DATE: '1000000000 +0000', GIT_COMMITTER_DATE: '1000000000 +0000' }
    return (await need(this.run(['commit-tree', tree, ...parents.flatMap((p) => ['-p', p])], { input: say, env: who }), 'Making a state')).text.trim()
  }
  async changes(from: string, to: string): Promise<Change[]> {
    if (from === to) return []
    const parts = (await need(this.run(['diff-tree', '-r', '-z', '--no-renames', '--no-ext-diff', from, to]), 'Comparing')).text.split('\0')
    const out: Change[] = []
    for (let i = 0; i + 1 < parts.length; i += 2) {
      const m = /^:(\d+) (\d+) ([0-9a-f]+) ([0-9a-f]+) ([A-Z])/.exec(parts[i])
      if (!m) continue
      const p = parts[i + 1]
      out.push({ path: p, how: NONE.test(m[3]) ? 'new' : NONE.test(m[4]) ? 'gone' : 'changed', from: { path: p, mode: m[1], oid: m[3] }, to: { path: p, mode: m[2], oid: m[4] } })
    }
    return out
  }
  /** A tree with some of its entries set to others (or taken out). */
  async withEntries(tree: string, set: Entry[]): Promise<string> {
    if (!set.length) return tree
    const file = path.join(this.home, 'index-made')
    fs.rmSync(file, { force: true })
    const env = { GIT_INDEX_FILE: file }
    try {
      await need(this.run(['read-tree', tree], { env }), 'Making a state')
      const zero = '0'.repeat(tree.length)
      // Out first: a file may make way for a folder of its name.
      const rows = [...set].sort((a, b) => Number(!NONE.test(a.oid)) - Number(!NONE.test(b.oid))).map((e) => (NONE.test(e.oid) ? `0 ${zero}\t${e.path}` : `${e.mode} ${e.oid}\t${e.path}`))
      await need(this.run(['update-index', '-z', '--add', '--replace', '--index-info'], { env, input: `${rows.join('\0')}\0` }), 'Making a state')
      return (await need(this.run(['write-tree'], { env }), 'Making a state')).text.trim()
    } finally {
      fs.rmSync(file, { force: true })
    }
  }
  async entries(tree: string, files: string[]): Promise<Map<string, Entry>> {
    const out = new Map<string, Entry>()
    for (let i = 0; i < files.length; i += 100) {
      const r = await need(this.run(['--literal-pathspecs', 'ls-tree', '-r', '-z', '--full-tree', tree, '--', ...files.slice(i, i + 100)]), 'Reading a state')
      for (const row of zlist(r.text)) {
        const m = /^(\d+) \w+ ([0-9a-f]+)\t([\s\S]+)$/.exec(row)
        if (m) out.set(m[3], { path: m[3], mode: m[1], oid: m[2] })
      }
    }
    return out
  }
  async blob(oid: string, max = 64 * 1024 * 1024): Promise<Buffer | null> {
    if (NONE.test(oid)) return null
    const r = await this.run(['cat-file', 'blob', oid], { max })
    return r.ok ? r.out : null
  }
  async sizes(oids: string[]): Promise<Map<string, number>> {
    const r = await need(this.run(['cat-file', '--batch-check=%(objectname) %(objecttype) %(objectsize)'], { input: `${oids.join('\n')}\n` }), 'Reading a state')
    return new Map(r.text.split('\n').filter(Boolean).map((l) => { const [o, , s] = l.split(' '); return [o, Number(s)] }))
  }
  /** Many files in one go, in blocks that fit in memory. */
  async each(oids: string[], sizes: Map<string, number>, look: (oid: string, data: Buffer) => void): Promise<void> {
    for (let i = 0; i < oids.length; ) {
      const part: string[] = []
      for (let sum = 0; i < oids.length && (!part.length || sum + (sizes.get(oids[i]) || 0) < 64 * 1024 * 1024); i++) {
        sum += sizes.get(oids[i]) || 0
        part.push(oids[i])
      }
      const out = (await need(this.run(['cat-file', '--batch'], { input: `${part.join('\n')}\n` }), 'Reading a state')).out
      for (let at = 0; at < out.length; ) {
        const line = out.indexOf(10, at)
        const [oid, , size] = out.subarray(at, line).toString('utf8').split(' ')
        if (size === undefined) {
          at = line + 1
          continue
        }
        look(oid, out.subarray(line + 1, line + 1 + Number(size)))
        at = line + 2 + Number(size)
      }
    }
  }
  async keep(data: Buffer): Promise<string> {
    return (await need(this.run(['hash-object', '-w', '--stdin'], { input: data }), 'Writing')).text.trim()
  }

  /** Which contents hold a key: the same content is not read twice. */
  private keyed = new Map<string, boolean>()
  /** The changes that may travel, and the ones that never do. */
  async allowed(all: Change[]): Promise<{ go: Change[]; left: LeftOut[] }> {
    const prefix = this.project?.prefix || ''
    const go: Change[] = []
    const left: LeftOut[] = []
    const unknown = [...new Set(all.filter((c) => c.how !== 'gone' && !/^1[26]0000$/.test(c.to.mode) && !secretName(c.path) && !this.keyed.has(c.to.oid)).map((c) => c.to.oid))]
    const sizes = unknown.length ? await this.sizes(unknown) : new Map<string, number>()
    await this.each(unknown.filter((o) => (sizes.get(o) ?? Infinity) <= DUO_LIMITS.fileBytes), sizes, (oid, data) => void this.keyed.set(oid, secretText(data.toString('latin1'))))
    for (const c of all) {
      if (badPath(c.path, prefix)) continue
      if (c.how === 'gone') {
        // That a key was deleted here is nobody's business, and its loss there nobody's wish.
        if (!secretName(c.path) && !/^1[26]0000$/.test(c.from.mode)) go.push(c)
        continue
      }
      if (secretName(c.path)) left.push({ path: c.path, why: 'secret' })
      else if (/^1[26]0000$/.test(c.to.mode)) left.push({ path: c.path, why: 'link' })
      else if (!this.keyed.has(c.to.oid)) left.push({ path: c.path, why: 'large' })
      else if (this.keyed.get(c.to.oid)) left.push({ path: c.path, why: 'secret' })
      else go.push(c)
    }
    return { go, left }
  }

  /** Newest commit of this checkout that the remote has as well. Null when it has none. */
  async root(remote: string): Promise<string | null> {
    const p = this.project!
    if (!p.head) return null
    const mine = (await git(p.top, ['rev-list', '--first-parent', 'HEAD', '--not', `--remotes=${remote}`])).text.split('\n').filter(Boolean)
    if (!mine.length) return p.head
    const below = await git(p.top, ['rev-parse', '--verify', '-q', `${mine[mine.length - 1]}^1`])
    return below.ok ? below.text.trim() : null
  }

  // ----- going together -----

  /**
   * What `mine` becomes when the step from `base` to `theirs` (commits, the second standing on the first)
   * is added. Clean: the new tree. Not clean: which files do not go together; for those `solved` may hold an answer.
   */
  async together(mine: string, base: string, theirs: string, join = false): Promise<{ tree: string; clashes: { file: string; why: ClashWhy }[]; joined?: JoinedFile[] }> {
    const ours = await this.commit(mine, [base])
    const r = await this.run(['merge-tree', '--write-tree', '--name-only', '--no-messages', '-z', ours, theirs])
    const parts = zlist(r.text)
    if ((r.code !== 0 && r.code !== 1) || !/^[0-9a-f]{40,64}$/.test(parts[0] || '')) throw new Error(`Comparing the two versions: ${r.err.trim().slice(0, 300) || `Git answered ${r.code}`}`)
    if (r.code === 0) return { tree: parts[0], clashes: [] }
    if (join) {
      // Where the two do not contradict each other nobody has to be asked (src/main/joins).
      const two = await (await import('../joins')).meet((args, o) => this.run(args, o), ours, theirs)
      if (two?.is === 'joined') return { tree: two.tree, clashes: [], joined: two.files }
    }
    const files = [...new Set(parts.slice(1))]
    const [b, m, t] = [await this.entries(base, files), await this.entries(mine, files), await this.entries(theirs, files)]
    return { tree: parts[0], clashes: files.map((file) => ({ file, why: !m.has(file) ? 'mine-gone' : !t.has(file) ? 'theirs-gone' : !b.has(file) ? 'both-new' : 'both' })) }
  }

  // ----- a piece as one file -----

  async pack(root: string | null, head: string): Promise<Buffer> {
    return (await need(this.run(['pack-objects', '--revs', '--thin', '--stdout', '--delta-base-offset', '-q'], { input: `${head}\n${root ? `^${root}\n` : ''}`, max: DUO_LIMITS.pieceBytes * 2 }), 'Packing')).out
  }
  /** Reads a pack into the box. Git checks every object in it; one with a name that could reach outside is refused. */
  async unpack(pack: Buffer): Promise<string | null> {
    const r = await this.run(['index-pack', '--stdin', '--fix-thin', '--strict', `--max-input-size=${DUO_LIMITS.pieceBytes + 1024}`], { input: pack })
    return r.ok ? null : r.err.trim().split('\n').pop() || 'Git could not read it.'
  }

  // ----- the remote -----

  /** Everything of this space on the remote, into refs/in/ of the box. */
  fetch(url: string, space: string, env: Record<string, string>, asked = false): Promise<GitRun> {
    this.refs = null
    if (folderRemote(url)) return this.fromFolder(new Folder(url, space))
    return this.run(['fetch', '-q', '--no-tags', '--no-write-fetch-head', '--prune', '--refmap=', '--', url, `+refs/ensemble/${space}/*:refs/in/*`], { env, asked, timeout: 180_000 })
  }
  /** What lies in a shared folder, as if it had been fetched: read as bytes, and made into states in our own box. */
  private async fromFolder(f: Folder): Promise<GitRun> {
    if (!f.there) return said('no such file or directory')
    try {
      const had = await this.arrived()
      for (const one of await f.read()) {
        const now = await this.stateOf(f, one)
        if (had.get(one.person) !== now) await this.run(['update-ref', `refs/in/${one.person}`, now])
        had.delete(one.person)
      }
      for (const gone of had.keys()) await this.run(['update-ref', '-d', `refs/in/${gone}`])
      this.refs = null
      return said()
    } catch (e) {
      return said((e as Error).message)
    }
  }
  private lay = new Map<string, string>()
  private async stateOf(f: Folder, one: Lying): Promise<string> {
    const rows = [`100644 blob ${await this.keep(one.record)}\trecord`]
    for (const p of one.pieces) {
      let oid = this.lay.get(p.mark)
      if (!oid) {
        const data = await f.piece(one.person, p.name)
        if (!data) continue
        this.lay.set(p.mark, (oid = await this.keep(data)))
      }
      rows.push(`100644 blob ${oid}\t${p.name}`)
    }
    return this.commit((await need(this.run(['mktree'], { input: `${rows.join('\n')}\n` }), 'Making a state')).text.trim())
  }
  private async toFolder(f: Folder, moves: { ref: string; to: string | null; was: string | null }[]): Promise<GitRun> {
    if (!f.there) return said('no such file or directory')
    try {
      for (const m of moves) {
        const person = m.ref.split('/').pop()!
        const lies = await f.person(person)
        if ((lies && (await this.stateOf(f, lies))) !== m.was) return said('stale info')
        if (!m.to) {
          await f.remove(person)
          continue
        }
        const rows = zlist((await need(this.run(['ls-tree', '-z', m.to]), 'Reading a state')).text).map((r) => /^\d+ blob ([0-9a-f]+)\t(.+)$/.exec(r)!)
        const here = new Set(lies?.pieces.map((p) => `${this.lay.get(p.mark)} ${p.name}`))
        await f.write(person, rows.map(([, oid, name]) => ({ name, data: () => this.blob(oid), have: here.has(`${oid} ${name}`) })))
      }
      return said()
    } catch (e) {
      return said((e as Error).message)
    }
  }
  private refs: Map<string, string> | null = null
  async arrived(): Promise<Map<string, string>> {
    if (this.refs) return new Map(this.refs)
    const r = await this.run(['for-each-ref', '--format=%(refname) %(objectname)', 'refs/in/'])
    this.refs = new Map(r.text.split('\n').filter(Boolean).map((l) => { const [n, o] = l.split(' '); return [n.slice('refs/in/'.length), o] }))
    return new Map(this.refs)
  }
  /** What we just did there ourselves, without asking again. */
  async know(person: string, to: string | null): Promise<void> {
    this.refs = null
    await this.run(to ? ['update-ref', `refs/in/${person}`, to] : ['update-ref', '-d', `refs/in/${person}`])
  }
  /** One write of our own ref (or its removal), only when it still is what we last saw there. */
  push(url: string, moves: { ref: string; to: string | null; was: string | null }[], env: Record<string, string>, asked = false): Promise<GitRun> {
    if (folderRemote(url)) return this.toFolder(new Folder(url, moves[0].ref.split('/')[2]), moves)
    return this.run(['push', '-q', '--no-verify', '--porcelain', ...moves.map((m) => `--force-with-lease=${m.ref}:${m.was || ''}`), '--', url, ...moves.map((m) => `${m.to || ''}:${m.ref}`)], { env, asked, timeout: 300_000 })
  }
  /** A commit the other side stands on and this computer does not have yet. It is asked for by name, from the project's own remote. */
  async bring(url: string, commit: string, env: Record<string, string>): Promise<boolean> {
    if (await this.has(commit)) return true
    const p = this.project
    if (!p || !/^[0-9a-f]{40,64}$/.test(commit)) return false
    await git(p.top, ['fetch', '-q', '--no-tags', '--no-write-fetch-head', '--refmap=', '--', url, commit], { timeout: 300_000, env: { GIT_OBJECT_DIRECTORY: path.join(this.dir, 'objects'), GIT_ALTERNATE_OBJECT_DIRECTORIES: p.objects, ...env } })
    return this.has(commit)
  }
}

/** Git's own words about a remote, turned into something a person can act on. */
export function remoteTrouble(err: string, url: string): { why: 'offline' | 'denied' | 'missing' | 'refused' | 'other'; said: string } {
  const at = plainRemote(url).replace(/^https?:\/\//, '')
  if (folderRemote(url)) {
    if (/no such file/i.test(err)) return { why: 'offline', said: `The folder ${at} is not there on this computer right now. Ensemble keeps trying; what you do here is kept.` }
    return { why: 'denied', said: `Nothing could be written or read in ${at}: ${err.trim().split('\n').pop()?.slice(0, 160)}` }
  }
  if (/could not resolve|timed out|took too long|unable to access.*(connect|resolve|timed)|connection (was |refused|reset)|network is unreachable|could not connect|early EOF|unexpected disconnect|hung up/i.test(err) && !/permission denied|authentication failed|repository not found/i.test(err)) return { why: 'offline', said: `${at} cannot be reached right now. Ensemble keeps trying; what you do here is kept.` }
  if (/permission.*denied|authentication failed|could not read (username|password)|403|401|access denied|publickey|not allowed to|terminal prompts disabled|user interaction/i.test(err)) return { why: 'denied', said: `${at} did not let this computer in. Whoever owns the project there has to give you the right to write, and Git on this computer has to be signed in.` }
  if (/not found|does not appear to be a git repository|no such file|does not exist/i.test(err)) return { why: 'missing', said: `Nothing was found at ${at}. Either the project moved, or you were not given access to it there.` }
  if (/declined|rejected|protected|ruleset|pre-receive/i.test(err)) return { why: 'refused', said: `${at} does not accept what Ensemble keeps there. Its rules have to allow refs under refs/ensemble.` }
  return { why: 'other', said: `Git could not finish at ${at}: ${err.trim().split('\n').pop()?.slice(0, 200) || 'no reason given'}` }
}
