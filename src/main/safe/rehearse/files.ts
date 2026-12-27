import fs from 'node:fs'
import path from 'node:path'
import { ONE, PATTERN, STAR, COMMA, Unsure, type Shell } from './read'
import { fold, Tree, type Node } from './tree'

// What the everyday programs do to files, played on the picture. Each takes only the options written here; any other,
// or a case in which two versions of a program differ, and there is no rehearsal.

export interface Play {
  tree: Tree
  /** The folder the shell stands in. */
  at: string
  shell: Shell
  /** Throws once the time is over or the question is answered. */
  go(): void
}
/** Whether it said that all went well. Undefined: not known, so nothing may depend on it. */
export type Went = boolean | undefined

const win = process.platform === 'win32'
/** Its programs are others: an option after a name is a name, and a folder with a stroke at its end is what is in it. */
const mac = process.platform === 'darwin'
const options = (args: string[], known: RegExp, more: (o: string) => void): string[] => {
  const of: string[] = []
  let rest = false
  for (const a of args) {
    if (rest || !a.startsWith('-') || a === '-') of.push(a)
    else if (a === '--') rest = true
    else if (mac && of.length) throw new Unsure('an option after a name')
    else if (known.test(a)) more(a)
    else throw new Unsure(`the option ${a}`)
  }
  return of
}

/** Where a word of the command leads. */
export function placed(p: Pick<Play, 'at' | 'shell' | 'tree'>, word: string): string {
  const s = word.replace(/\\/g, win ? '/' : '\\')
  if (!s || /[\0-\x1f]/.test(s)) throw new Unsure('an empty name')
  // Not on a Mac either: what stands behind two strokes is the system's to say, and PowerShell's HKCU: is no folder anywhere.
  if (/^\/\//.test(s) || (p.shell === 'ps' && /^[^\\/]{2,}:/.test(word))) throw new Unsure('a place that is no folder here')
  if (win) {
    if (/^\/\//.test(s) || (/^\//.test(s) && (p.shell !== 'sh' || !/^\/[a-z](?:\/|$)/i.test(s))) || /^[a-z]:(?!\/)/i.test(s) || /[<>|"]|^..+:/.test(s)) throw new Unsure('a place that is not named in full')
    if (s.split('/').some((x) => /[. ]$/.test(x) && x !== '.' && x !== '..') || s.split('/').some((x) => /^(?:nul|con|prn|aux|com\d|lpt\d)(?:\.|$)/i.test(x))) throw new Unsure('a name Windows changes')
  }
  if (p.shell !== 'sh' && /^~/.test(s)) throw new Unsure('the home folder, by its sign')
  // Up again from a folder: with a link on the way that is somewhere else than it looks.
  if (/(?:^|\/)(?!\.{1,2}\/)[^/]+\/\.\.(?:\/|$)/.test(s)) throw new Unsure('a way that goes back on itself')
  const full = path.resolve(p.at, win ? s.replace(/^\/([a-z])(?=\/|$)/i, '$1:/') : s)
  if (/^\.\.(?:\/|$)/.test(s.replace(/^(?:\.\/)+/, '')) && p.tree.above(full)) throw new Unsure('a way up through a link')
  return full
}

const matcher = (pattern: string, folds: boolean): RegExp => new RegExp(`^${[...pattern].map((c) => (c === STAR ? '.*' : c === ONE ? '.' : c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('')}$`, folds ? 'iu' : 'u')

/** The names a word with signs of a pattern stands for, as the shell gives them on. */
export async function spread(p: Play, word: string): Promise<string[]> {
  if (!PATTERN.test(word)) return [word]
  const loose = p.shell !== 'sh'
  if (!loose && word.includes('\\')) throw new Unsure('a pattern with a stroke in it')
  const parts = word.replace(/\\/g, '/').split('/')
  let have = ['']
  let first = true
  for (const [i, part] of parts.entries()) {
    const last = i === parts.length - 1
    const next: string[] = []
    for (const h of have) {
      const join = (n: string): string => (first ? n : `${h}/${n}`)
      if (!PATTERN.test(part)) {
        if (last && !part && !(await kindAt(p, h))?.startsWith('dir')) continue
        next.push(join(part))
        continue
      }
      const dir = await p.tree.at(first ? p.at : placed(p, h || '/'))
      if (dir?.kind === 'link') throw new Unsure('a pattern behind a link')
      if (dir?.kind !== 'dir') continue
      const is = matcher(part, loose)
      for (const k of await p.tree.kids(dir)) if (is.test(k.name) && (loose || !k.name.startsWith('.') || part.startsWith('.'))) next.push(join(k.name))
    }
    have = next
    first = false
  }
  // What came after the pattern has to be there too.
  const real: string[] = []
  for (const h of have) if (await kindAt(p, h.replace(/\/$/, ''))) real.push(h)
  if (real.some((h) => h.startsWith('-'))) throw new Unsure('a file whose name looks like an option')
  if (real.length || loose) return real.sort()
  return [word.replaceAll(STAR, '*').replaceAll(ONE, '?')]
}
const kindAt = async (p: Play, word: string): Promise<string | undefined> => (await p.tree.at(placed(p, word || '/')))?.kind
export const spreadAll = async (p: Play, words: string[]): Promise<string[]> => (await Promise.all(words.map((w) => spread(p, w)))).flat()

/** Everything in it goes with it. What stands in the way of that is not known here. */
async function doomed(p: Play, n: Node, o: { links: boolean; long?: boolean }): Promise<void> {
  for (const x of await p.tree.all(n)) {
    if (x.kind === 'link' && !o.links) throw new Unsure('links in what is deleted')
    if (o.long && win && (x.was?.length || 0) >= 248) throw new Unsure('a path longer than this shell can take')
  }
}

export async function rm(p: Play, args: string[]): Promise<Went> {
  let deep = false
  let force = false
  let empty = false
  const of = await spreadAll(p, options(args, /^(?:-[rRfvd]+|--recursive|--force|--verbose|--dir)$/, (o) => {
    deep ||= /^-[^-]*[rR]|^--r/.test(o)
    force ||= /^-[^-]*f|^--f/.test(o)
    empty ||= /^-[^-]*d|^--d/.test(o)
  }))
  let went: Went = of.length > 0 || force
  for (const w of of) {
    p.go()
    const name = w.replace(/[\\/]+$/, '')
    if (/(?:^|[\\/])\.{1,2}$/.test(name)) { went = false; continue }
    const n = await p.tree.at(placed(p, name))
    if (!n) { if (!force) went = false; continue }
    if (n.kind !== 'dir') { if (name !== w) throw new Unsure('a file or a link, named as a folder'); p.tree.drop(n); continue }
    if (!deep && !(empty && !(await p.tree.kids(n)).length)) { went = false; continue }
    await doomed(p, n, { links: true })
    // The folder a program stands in stays on Windows, empty.
    if (win && Tree.holds(n, await p.tree.at(p.at))) { for (const k of await p.tree.kids(n)) p.tree.drop(k); went = went && undefined } else p.tree.drop(n)
  }
  return went
}

/** `find … -delete`, and `-exec rm`. */
export async function find(p: Play, args: string[]): Promise<Went> {
  const first = args.findIndex((a) => a.startsWith('-'))
  if (first < 0) return undefined
  if (mac && !first) throw new Unsure('where it looks')
  const dirs = await spreadAll(p, first ? args.slice(0, first) : ['.'])
  const tests: ((n: Node) => boolean)[] = []
  let [min, max] = [0, Infinity]
  let does: 'delete' | 'rm' | 'deep' | null = null
  for (let i = first; i < args.length; i++) {
    const a = args[i]
    const v = args[i + 1]
    if (does) throw new Unsure('something after the deletion')
    if (/^-i?name$/.test(a) && v && !/[\\/[]/.test(v)) { const is = matcher(v.replace(/\*/g, STAR).replace(/\?/g, ONE), a === '-iname'); tests.push((n) => is.test(n.name)); i++ } else if (a === '-type' && /^[fd]$/.test(v || '')) { tests.push((n) => n.kind === (v === 'f' ? 'file' : 'dir')); i++ } else if (/^-m(?:in|ax)depth$/.test(a) && /^\d+$/.test(v || '')) { if (a === '-mindepth') min = Number(v); else max = Number(v); i++ } else if (a === '-delete') does = 'delete'
    else if (a === '-exec' && v === 'rm') {
      const rest = args.slice(i + 2)
      const end = rest.pop()
      if (rest.pop() !== '{}' || !/^[;+]$/.test(end || '') || rest.some((x) => !/^-[rRf]+$|^--$/.test(x))) throw new Unsure('what it runs for each file')
      does = rest.some((x) => /^-[f]*[rR]/.test(x)) ? 'deep' : 'rm'
      break
    } else throw new Unsure(`the option ${a}`)
  }
  if (!does) return undefined
  // The pattern of a name is read by find itself: unquoted, the shell may have put names there.
  if (args.some((a) => PATTERN.test(a))) throw new Unsure('a pattern without quotes')
  let went: Went = true
  const visit = async (n: Node, depth: number): Promise<void> => {
    p.go()
    const mine = depth >= min && tests.every((t) => t(n))
    if (n.kind === 'dir' && depth < max && !(does === 'deep' && mine)) for (const k of await p.tree.kids(n)) await visit(k, depth + 1)
    if (!mine) return
    if (!depth) throw new Unsure('the folder it looks in itself')
    if (n.kind !== 'dir') return p.tree.drop(n)
    if (does === 'deep') { await doomed(p, n, { links: true }); return p.tree.drop(n) }
    if (does === 'delete' && !(await p.tree.kids(n)).length) return p.tree.drop(n)
    went = false
  }
  for (const d of dirs) {
    const n = await p.tree.at(placed(p, d))
    if (!n) { went = false; continue }
    if (n.kind !== 'dir') throw new Unsure('a place to look in that is no folder')
    if (does !== 'delete' && !tests.length) throw new Unsure('everything it finds')
    await visit(n, 0)
  }
  return went
}

/** The folder something goes into, and under which name. */
async function target(p: Play, of: string[]): Promise<{ into: Node; name?: string } | null> {
  const last = of.at(-1)!
  const full = placed(p, last)
  const to = await p.tree.at(full.replace(/[\\/]+$/, ''))
  if (to?.kind === 'link') throw new Unsure('a target that is a link')
  if (to?.kind === 'dir') { await p.tree.kids(to); return { into: to } }
  if (of.length > 2 || /[\\/]$/.test(last)) return null
  const up = await p.tree.at(path.dirname(full))
  if (up?.kind !== 'dir') return null
  await p.tree.kids(up)
  return { into: up, name: path.basename(full) }
}

export async function mv(p: Play, args: string[]): Promise<Went> {
  let keep = false
  const of = await spreadAll(p, options(args, /^(?:-[fvn]+|--force|--verbose|--no-clobber)$/, (o) => { keep ||= /^-[^-]*n|^--no/.test(o) }))
  if (of.length < 2) return false
  const to = await target(p, of)
  if (!to) return false
  let went = true
  for (const w of of.slice(0, -1)) {
    p.go()
    const bare = w.replace(/[\\/]+$/, '')
    if (/(?:^|[\\/])\.{1,2}$/.test(bare)) { went = false; continue }
    const n = await p.tree.at(placed(p, bare))
    if (!n) { went = false; continue }
    if (n.kind !== 'dir' && bare !== w) throw new Unsure('a file or a link, named as a folder')
    const name = to.name ?? n.name
    const there = to.into.kids!.get(fold(name))
    if (there === n) { if (n.name === name) { went = false; continue } throw new Unsure('only the capitals change') }
    if (Tree.holds(n, to.into)) { went = false; continue }
    if (there && keep) continue
    if (there && (there.kind === 'link' || n.kind === 'link')) throw new Unsure('a link in its place')
    if (there && (there.kind !== n.kind || (there.kind === 'dir' && (await p.tree.kids(there)).length))) { went = false; continue }
    if (n.kind === 'dir' && Tree.holds(n, await p.tree.at(p.at))) throw new Unsure('the folder it stands in')
    p.tree.put(to.into, name, n)
  }
  return went
}

/** The same bytes in a second place. */
export async function copy(p: Play, n: Node, into: Node, name: string): Promise<boolean> {
  p.go()
  if (n.kind === 'link') throw new Unsure('a link that is copied')
  const there = into.kids!.get(fold(name))
  if (there?.kind === 'link') throw new Unsure('a link in its place')
  if (n.kind === 'file') {
    if (there?.kind === 'dir') return false
    if (there !== n) p.tree.put(into, name, { name, kind: 'file', parent: null, src: n.src })
    return there !== n
  }
  if (there?.kind === 'file') return false
  if (Tree.holds(n, into)) throw new Unsure('a folder copied into itself')
  const to = there ?? p.tree.put(into, name, { name, kind: 'dir', parent: null, kids: new Map(), whole: true })
  await p.tree.kids(to)
  let went = true
  for (const k of await p.tree.kids(n)) went = (await copy(p, k, to, k.name)) && went
  return went
}
export async function cp(p: Play, args: string[]): Promise<Went> {
  let deep = false
  const of = await spreadAll(p, options(args, /^(?:-[rRafpv]+|--recursive|--force|--archive|--verbose)$/, (o) => { deep ||= /^-[^-]*[rRa]|^--[ra]/.test(o) }))
  if (of.length < 2) return false
  if (mac && of.slice(0, -1).some((w) => /\/$/.test(w))) throw new Unsure('what is in a folder, by its stroke')
  const to = await target(p, of)
  if (!to) return false
  let went = true
  for (const w of of.slice(0, -1)) {
    const full = placed(p, w.replace(/[\\/]+$/, '') || w)
    const n = await p.tree.at(full)
    if (!n || (n.kind === 'dir' && !deep)) { went = false; continue }
    if (/(?:^|[\\/])\.{1,2}[\\/]*$/.test(w)) throw new Unsure('what is in a folder, by its dot')
    went = (await copy(p, n, to.into, to.name ?? n.name)) && went
  }
  return went
}

export async function mkdir(p: Play, args: string[]): Promise<Went> {
  let all = false
  const of = await spreadAll(p, options(args, /^(?:-[pv]+|--parents|--verbose)$/, (o) => { all ||= /^-[^-]*p|^--p/.test(o) }))
  let went = of.length > 0
  for (const w of of) {
    const full = placed(p, w)
    if ((!all && ((await p.tree.at(full)) || (await p.tree.at(path.dirname(full)))?.kind !== 'dir')) || !(await p.tree.dir(full))) went = false
  }
  return went
}

const SWITCHES = ['recurse', 'force', 'path', 'literalpath', 'pspath', 'lp', 'erroraction', 'ea', 'verbose', 'confirm:$false', 'filter', 'include', 'exclude', 'credential', 'whatif', 'confirm', 'usetransaction', 'stream', 'errorvariable', 'ev', 'debug', 'warningaction', 'outvariable', 'outbuffer', 'pipelinevariable', 'informationaction']
/** PowerShell's Remove-Item. Without -Force it leaves hidden and read-only files, which cannot be told from here. */
export async function removeItem(p: Play, args: string[]): Promise<Went> {
  let deep = false
  let force = false
  let of: string[] | null = null
  let literal = false
  const paths = (i: number): number => {
    if (of || args[i] === undefined || args[i] === COMMA) throw new Unsure('which paths it means')
    of = [args[i]]
    while (args[i + 1] === COMMA) { if (args[i + 2] === undefined) throw new Unsure('which paths it means'); of.push(args[i + 2]); i += 2 }
    return i
  }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (!a.startsWith('-')) { i = paths(i); continue }
    const said = a.slice(1).toLowerCase()
    const is = SWITCHES.includes(said) ? [said] : SWITCHES.filter((s) => s.startsWith(said))
    if (is.length !== 1) throw new Unsure(`the option ${a}`)
    if (is[0] === 'recurse') deep = true
    else if (is[0] === 'force') force = true
    else if (/^(?:path|literalpath|pspath|lp)$/.test(is[0])) { literal = is[0] !== 'path'; i = paths(i + 1) } else if (/^(?:erroraction|ea)$/.test(is[0]) && /^(?:silentlycontinue|ignore|continue)$/i.test(args[i + 1] || '')) i++
    else if (is[0] !== 'verbose' && is[0] !== 'confirm:$false') throw new Unsure(`the option ${a}`)
  }
  if (!of) throw new Unsure('which paths it means')
  if (!force) throw new Unsure('hidden or read-only files may stay')
  for (const w of of as string[]) {
    p.go()
    if (literal && PATTERN.test(w)) throw new Unsure('a name with signs of a pattern in it')
    for (const one of await spread(p, w)) {
      const n = await p.tree.at(placed(p, one.replace(/[\\/]+$/, '')))
      if (!n) continue
      if (n.kind === 'link') throw new Unsure('a link')
      if (n.kind === 'dir' && !deep && (await p.tree.kids(n)).length) throw new Unsure('it would ask first')
      if (Tree.holds(n, await p.tree.at(p.at))) throw new Unsure('the folder it stands in')
      await doomed(p, n, { links: false, long: true })
      p.tree.drop(n)
    }
  }
  return undefined
}

/** `rd /s /q` of Windows' old shell. */
export async function rd(p: Play, args: string[]): Promise<Went> {
  const on = args.filter((a) => a.startsWith('/')).map((a) => a.toLowerCase())
  const of = args.filter((a) => !a.startsWith('/'))
  if (!of.length || on.some((a) => a !== '/s' && a !== '/q') || (on.includes('/s') && !on.includes('/q'))) throw new Unsure('its options')
  let went = true
  for (const w of of) {
    const n = await p.tree.at(placed(p, w.replace(/[\\/]+$/, '')))
    if (n?.kind === 'link') throw new Unsure('a link')
    if (n?.kind !== 'dir' || (!on.includes('/s') && (await p.tree.kids(n)).length)) { went = false; continue }
    if (Tree.holds(n, await p.tree.at(p.at))) throw new Unsure('the folder it stands in')
    await doomed(p, n, { links: true, long: true })
    p.tree.drop(n)
  }
  return went
}

/** Two dates and sizes as robocopy compares them. */
const stamp = async (n: Node): Promise<string> => { const s = await fs.promises.lstat(n.src!, { bigint: true }).catch(() => { throw new Unsure('a file that cannot be looked at') }); return `${s.size} ${s.mtimeNs}` }
export async function robocopy(p: Play, args: string[]): Promise<Went> {
  const on = args.filter((a) => a.startsWith('/')).map((a) => a.toLowerCase())
  const of = args.filter((a) => !a.startsWith('/'))
  if (of.length !== 2 || of.some((x) => PATTERN.test(x) || x === COMMA) || on.some((a) => !/^\/(?:mir|e|purge|nfl|ndl|njh|njs|np|ns|nc|[rw]:\d+|mt(?::\d+)?)$/.test(a))) throw new Unsure('its options')
  const deep = on.includes('/mir') || on.includes('/e')
  const purge = on.includes('/mir') || on.includes('/purge')
  if (!deep) throw new Unsure('only the top folder')
  const [a, b] = of.map((x) => placed(p, x))
  const from = await p.tree.at(a)
  if (from?.kind !== 'dir') return undefined
  const to = await p.tree.dir(b)
  if (!to) throw new Unsure('a file where the copy goes')
  if (Tree.holds(from, to) || Tree.holds(to, from)) throw new Unsure('one of the two lies in the other')
  const same = async (s: Node, d: Node): Promise<void> => {
    p.go()
    const has = new Map((await p.tree.kids(s)).map((k) => [fold(k.name), k]))
    for (const k of await p.tree.kids(d)) {
      if (k.kind === 'link') throw new Unsure('links in the copy')
      if (has.has(fold(k.name)) || !purge) continue
      await doomed(p, k, { links: false })
      p.tree.drop(k)
    }
    for (const [key, k] of has) {
      const there = d.kids!.get(key)
      if (k.kind === 'link' || (there && there.kind !== k.kind)) throw new Unsure('links, or a folder where a file goes')
      if (k.kind === 'dir') await same(k, there ?? p.tree.put(d, k.name, { name: '', kind: 'dir', parent: null, kids: new Map(), whole: true }))
      else if (!there || (await stamp(k)) !== (await stamp(there))) await copy(p, k, d, k.name)
    }
  }
  await same(from, to)
  return undefined
}
