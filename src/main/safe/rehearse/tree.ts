import fs from 'node:fs'
import path from 'node:path'
import { oneCase } from '@shared/reach'
import { shareOf } from '../../guard'
import { FOLDS } from '../lies'
import { Unsure } from './read'

// The files a command names, as a picture in memory. What is deleted, moved or written over is done to the picture alone:
// the folders themselves are only ever listed. A link is one entry here, and nothing behind it is looked at.

export interface Node {
  name: string
  kind: 'file' | 'dir' | 'link'
  parent: Node | null
  /** Where its bytes lie: its own place, where it was copied from, or the copy Git worked in. */
  src?: string
  /** Its place before anything was played. */
  was?: string
  kids?: Map<string, Node | null>
  /** Everything in it is known. */
  whole?: boolean
  /** Git put it there. */
  git?: boolean
  /** Git took it away in going to another state of the project. */
  state?: boolean
  /** A database that was worked on: `src` is its copy. */
  data?: boolean
}

export const fold = (name: string): string => (FOLDS ? oneCase(name) : name)
/** Another name the project lies under (a Mac's /var, a folder moved to another drive, a short name such as RUNNER~1): where it seems to be, and where it is. */
export interface Lead { from: string; to: string }
const under = (dir: string, full: string): boolean => { const [d, f] = [fold(dir), fold(full)]; return f === d || f.startsWith(d.endsWith(path.sep) ? d : d + path.sep) }

/** The link on the way to a folder, if there is one. The folder itself being a link is left as it is: a way up from it means two things. */
export function leadTo(dir: string): Lead | null {
  if (shareOf(dir)) return null
  const real = fs.realpathSync.native(dir)
  if (fold(real) === fold(dir)) return null
  let [from, to] = [dir, real]
  // Up to the link itself. It can have the name of what it leads to (/var and /private/var): so its folder is asked, not its name.
  while (path.dirname(from) !== from && fold(path.basename(from)) === fold(path.basename(to)) && fold(fs.realpathSync.native(path.dirname(from))) === fold(path.dirname(to))) [from, to] = [path.dirname(from), path.dirname(to)]
  return from === dir ? null : { from, to }
}

/** So many names are looked at, at most. A name costs next to nothing; time ends it sooner. */
const MOST = 250_000

export class Tree {
  /** Everything that was found on the disk. */
  readonly found: Node[] = []
  /** What was copied to a second place. */
  readonly copies: Node[] = []
  private readonly drives = new Map<string, Node>()
  constructor(private readonly go: () => void, private readonly lead: Lead | null = null) {}

  /** The same place without that link. */
  real(full: string): string {
    return this.lead && under(this.lead.from, full) ? path.join(this.lead.to, full.slice(this.lead.from.length)) : full
  }
  /** Whether a way up left what is known to lie behind the link: from there the shell and its programs go on differently. */
  above(full: string): boolean { return !!this.lead && !under(this.lead.to, full) }

  private made(parent: Node, name: string, e: fs.Stats | fs.Dirent): Node {
    const kind = e.isSymbolicLink() ? 'link' : e.isDirectory() ? 'dir' : e.isFile() ? 'file' : null
    if (!kind) throw new Unsure('something that is neither a file nor a folder')
    const at = path.join(parent.src!, name)
    const n: Node = { name, kind, parent, src: at, ...(parent.was ? { was: path.join(parent.was, name) } : {}) }
    // Copied before it was looked into: what it holds was never anywhere else.
    if (n.was) this.found.push(n)
    parent.kids!.set(fold(name), n)
    if (this.found.length > MOST) throw new Unsure('too many files')
    return n
  }

  /** What is at a place now. Null: nothing. */
  async at(named: string): Promise<Node | null> {
    if (shareOf(named)) throw new Unsure('a place on another computer')
    const full = this.real(named)
    const { root } = path.parse(full)
    let n = this.drives.get(fold(root))
    if (!n) this.drives.set(fold(root), (n = { name: root, kind: 'dir', parent: null, src: root, was: root, kids: new Map() }))
    for (const name of full.slice(root.length).split(path.sep).filter(Boolean)) {
      this.go()
      if (n.kind === 'link') throw new Unsure('a place behind a link')
      if (n.kind === 'file') return null
      let k: Node | null | undefined = n.kids!.get(fold(name))
      if (k === undefined) {
        if (n.whole || !n.src) return null
        const st = await fs.promises.lstat(path.join(n.src, name)).catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null; throw new Unsure('a place that cannot be looked at') })
        if (st) k = this.made(n, name, st)
        else n.kids!.set(fold(name), (k = null))
      }
      if (!k) return null
      if (k.kind === 'dir') k.kids ??= new Map()
      n = k
    }
    return n
  }

  async kids(n: Node): Promise<Node[]> {
    n.kids ??= new Map()
    if (!n.whole && n.src) {
      this.go()
      const list = await fs.promises.readdir(n.src, { withFileTypes: true }).catch(() => { throw new Unsure('a folder that cannot be read') })
      for (const e of list) if (n.kids.get(fold(e.name)) === undefined) this.made(n, e.name, e)
      n.whole = true
    }
    return [...n.kids.values()].filter((k): k is Node => !!k)
  }

  /** Everything below, itself included; a folder before what is in it. */
  async all(n: Node): Promise<Node[]> {
    const out = [n]
    for (let i = 0; i < out.length;) {
      const some = out.slice(i, i + 48)
      i += some.length
      for (const list of await Promise.all(some.map((x) => (x.kind === 'dir' ? this.kids(x) : [])))) out.push(...list)
    }
    return out
  }

  drop(n: Node): void {
    if (!n.parent) throw new Unsure('a whole drive')
    n.parent.kids!.set(fold(n.name), null)
    n.parent = null
  }

  /** Puts something into a folder, in place of what has that name there. */
  put(dir: Node, name: string, n: Node): Node {
    const was = dir.kids!.get(fold(name))
    if (was === n) throw new Unsure('moved onto itself')
    if (was) this.drop(was)
    if (n.parent) this.drop(n)
    if (!n.was && n.src) this.copies.push(n)
    n.name = name
    n.parent = dir
    dir.kids!.set(fold(name), n)
    return n
  }

  /** The folder at a place, made when it is not there. Null: something else is in the way. */
  async dir(full: string): Promise<Node | null> {
    const have = await this.at(full)
    if (have) return have.kind === 'dir' ? have : null
    const up = await this.dir(path.dirname(full))
    return up && this.put(up, path.basename(full), { name: '', kind: 'dir', parent: null, kids: new Map(), whole: true })
  }

  /** Where it is now. Null: nowhere. */
  static place(n: Node): string | null {
    const names: string[] = []
    let x = n
    for (; x.parent; x = x.parent) names.push(x.name)
    return x.src && x.src === x.was && path.parse(x.src).root === x.src ? path.join(x.src, ...names.reverse()) : null
  }
  static holds(dir: Node, n: Node | null): boolean {
    for (let x = n; x; x = x.parent) if (x === dir) return true
    return false
  }
}
