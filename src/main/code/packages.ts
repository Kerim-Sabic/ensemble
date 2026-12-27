// The packages a project really has: names, forms and notes of exactly the installed version, read from its types and
// texts. Nothing of a package is run. Lives in the project map's own thread (worker.ts), loaded when first asked.
//
//   node_modules     here, from .d.ts files (its own, or @types), names only where there are none
//   site-packages    in packages-py.ts, read by the computer's own Python
import fs from 'node:fs'
import path from 'node:path'

const BIG = 4 * 1024 * 1024
const MOST_FILES = 500

export interface Decl { name: string; kind: string; sig: string; doc: string; file: string; line: number; body?: [number, number] }
/** Somewhere a name leads: a declaration, or all of a file (`import * as z`). */
type Lead = { decl: Decl } | { all: string }

const readText = (f: string): string | null => { try { return fs.statSync(f).size > BIG ? null : fs.readFileSync(f, 'utf8') } catch { return null } }
/** Folders as they were a moment ago: following a package's types asks for thousands of names that are not there. */
let folders = new Map<string, Set<string>>(), since = 0
function isFile(f: string): boolean {
  if (Date.now() - since > 10_000 || folders.size > 5000) { folders = new Map(); since = Date.now() }
  const dir = path.dirname(f)
  let names = folders.get(dir)
  if (!names) {
    names = new Set()
    try { for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (!e.isDirectory()) names.add(e.name) } catch { /* no such folder */ }
    folders.set(dir, names)
  }
  return names.has(path.basename(f))
}
const json = (f: string): any => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return null } }

/** `@scope/name/sub.path` and what stands behind it: the package, a part of it, and a name in it. */
export function splitName(what: string): { name: string; rest: string } | null {
  const m = /^((?:@[a-z0-9~-][\w.~-]*\/)?[a-zA-Z0-9~_-][\w~-]*(?:\.js)?)(.*)$/.exec(what.trim())
  return m ? { name: m[1]!, rest: m[2]! } : null
}

/** The nearest installed one, as Node would find it from `from`. */
export function installed(from: string, name: string): string | null {
  for (let dir = path.resolve(from), i = 0; i < 40; i++) {
    const at = path.join(dir, 'node_modules', name)
    if (isFile(path.join(at, 'package.json'))) return at
    const up = path.dirname(dir)
    if (up === dir) return null
    dir = up
  }
  return null
}

const dts = (f: string): string[] => {
  const bare = f.replace(/\.d\.([cm]?)ts$/, '').replace(/\.([cm]?)[jt]sx?$/, '')
  const kind = /\.([cm])[jt]s$/.exec(f)?.[1] || ''
  return [...(/\.d\.[cm]?ts$/.test(f) ? [f] : []), `${bare}.d.${kind}ts`, `${bare}.d.ts`, `${bare}.d.mts`, `${bare}.d.cts`, path.join(f, 'index.d.ts'), path.join(f, 'index.d.mts')]
}
const firstOf = (list: string[]): string | null => list.find(isFile) ?? null

/** What an `exports` entry gives for types: its `types`, or the declaration beside the script. */
function typesIn(dir: string, x: unknown): string | null {
  if (typeof x === 'string') return x.includes('*') ? null : firstOf(dts(path.join(dir, x)))
  if (Array.isArray(x)) { for (const y of x) { const t = typesIn(dir, y); if (t) return t } return null }
  if (!x || typeof x !== 'object') return null
  const o = x as Record<string, unknown>
  for (const k of ['types', 'typings', 'import', 'node', 'module', 'require', 'default', 'browser']) if (k in o) { const t = typesIn(dir, o[k]); if (t) return t }
  return null
}

export class JsPackage {
  readonly version: string
  readonly name: string
  private readonly pkg: any
  private readonly files = new Map<string, FileFacts | null>()
  private typesDir: string
  constructor(readonly dir: string) {
    this.pkg = json(path.join(dir, 'package.json')) || {}
    this.version = String(this.pkg.version || '?')
    this.name = String(this.pkg.name || path.basename(dir))
    this.typesDir = dir
  }

  /** The parts that can be imported beside the whole: `pkg/part`. */
  parts(): string[] {
    const x = this.pkg.exports
    if (!x || typeof x !== 'object' || Array.isArray(x)) return []
    return [...new Set(Object.entries(x).filter(([k]) => k.startsWith('./') && k !== './package.json').flatMap(([k, v]) => {
      if (!k.includes('*')) return [k.slice(2)]
      // `./*`: what lies there.
      const to = /"(\.\/[^"*]*)\*([^"]*)"/.exec(JSON.stringify(v))
      if (!to) return []
      try { return fs.readdirSync(path.join(this.dir, to[1]!)).filter((f) => f.endsWith(to[2]!) && !/^(?:package\.json|index\.)/.test(f) && f.includes('.')).map((f) => k.slice(2).replace('*', to[2] ? f.slice(0, -to[2]!.length) : f)).filter((n) => !n.includes('.')) } catch { return [] }
    }))]
  }

  /** The declarations for the package or a part of it. */
  entry(part = ''): string | null {
    const x = this.pkg.exports
    const key = part ? `./${part}` : '.'
    if (x && typeof x === 'object' && !Array.isArray(x)) {
      const own = part || Object.keys(x).some((k) => k.startsWith('.')) ? x[key] : x
      const t = typesIn(this.dir, own)
      if (t) return t
      if (part) for (const [k, v] of Object.entries(x)) {
        if (!k.includes('*')) continue
        const [a, b] = k.slice(2).split('*') as [string, string]
        if (!part.startsWith(a) || !part.endsWith(b)) continue
        const star = part.slice(a.length, part.length - b.length)
        const t2 = typesIn(this.dir, JSON.parse(JSON.stringify(v).split('*').join(star)))
        if (t2) return t2
      }
    }
    if (!part && (this.pkg.types || this.pkg.typings)) { const t = firstOf(dts(path.join(this.dir, this.pkg.types || this.pkg.typings))); if (t) return t }
    const main = firstOf(dts(path.join(this.dir, part || this.pkg.module || this.pkg.main || 'index.js')))
    if (main) return main
    const types = installed(path.dirname(path.dirname(this.name.startsWith('@') ? path.dirname(this.dir) : this.dir)), `@types/${this.name.replace(/^@(.+?)\//, '$1__')}`)
    if (!types) return null
    this.typesDir = types
    return firstOf(dts(path.join(types, part || json(path.join(types, 'package.json'))?.types || 'index.d.ts')))
  }

  private facts(file: string): FileFacts | null {
    if (!this.files.has(file)) {
      const text = this.files.size < MOST_FILES ? readText(file) : null
      this.files.set(file, text === null ? null : factsOf(text, file, this.name))
    }
    return this.files.get(file)!
  }

  private follow(from: string, to: string): string | null {
    if (to.startsWith('.')) return firstOf(dts(path.resolve(path.dirname(from), to)))
    const s = splitName(to)
    // Its own parts by name, and a package it hands on (radix-ui, motion).
    if (s?.name === this.name) return this.entry(s.rest.replace(/^\//, ''))
    const dir = s && installed(path.dirname(real(from)), s.name)
    return dir ? new JsPackage(dir).entry(s!.rest.replace(/^\//, '')) : null
  }

  /** Every name a file gives out, and where each leads. `whole` false: something could not be followed. */
  names(file: string, seen = new Set<string>()): { map: Map<string, Lead>; whole: boolean } {
    const map = new Map<string, Lead>()
    const f = seen.has(file) ? null : this.facts(file)
    if (!f) return { map, whole: seen.has(file) }
    seen.add(file)
    let whole = true
    const local = (name: string): Lead | null => {
      const d = f.decls.get(name)
      if (d) return { decl: d }
      const i = f.imports.get(name)
      if (!i) return null
      const at = this.follow(file, i.from)
      if (!at) return null
      if (i.name === '*') return { all: at }
      return this.names(at, new Set(seen)).map.get(i.name) ?? null
    }
    for (const name of f.given) { const d = f.decls.get(name); if (d) map.set(name, { decl: d }) }
    for (const x of f.exports) {
      const at = x.from ? this.follow(file, x.from) : null
      if (x.from && !at) { if (x.as) map.set(x.as, { decl: bare(x.as, file) }); else whole = false; continue }
      if (x.name === '*' && !x.as) {
        const r = this.names(at!, seen)
        whole &&= r.whole
        for (const [k, v] of r.map) if (k !== 'default' && !map.has(k)) map.set(k, v)
      } else if (x.name === '*') map.set(x.as!, { all: at! })
      else map.set(x.as!, (at ? this.names(at, new Set(seen)).map.get(x.name) : local(x.name)) ?? { decl: bare(x.as!, file) })
    }
    if (f.equals) {
      const [head, ...inside] = f.equals.split('.')
      if (inside.length) {
        let at = f.spaces.get(head!) || []
        for (const n of inside) at = at.flatMap((d) => this.members(d, file)).filter((d) => d.name === n)
        for (const d of at) for (const m of this.members(d, file)) if (!map.has(m.name)) map.set(m.name, { decl: m })
        return { map, whole: map.size > 0 }
      }
      const lead = local(f.equals)
      if (lead) map.set('default', lead)
      const inner = f.decls.get(f.equals)
      for (const d of f.spaces.get(f.equals) || []) for (const m of this.members(d, file)) if (!map.has(m.name)) map.set(m.name, { decl: m })
      if (inner && !/^(?:namespace|module)$/.test(inner.kind)) whole = false
    }
    return { map, whole }
  }

  /** What a class, an interface, an object type or a namespace holds, with what it takes over from others here. */
  members(d: Decl, file = d.file, seen = new Set<string>()): Decl[] {
    const f = this.facts(file)
    if (!f || !d.body || seen.has(`${file}:${d.name}:${d.line}`)) return []
    seen.add(`${file}:${d.name}:${d.line}`)
    const own = membersOf(f.text, d, file)
    const above = /\b(?:extends|implements)\s+([^{]+)/.exec(d.sig)?.[1]
    const up = [...new Set((above || '').match(/[A-Za-z_$][\w$.]*/g) || [])].slice(0, 8).flatMap((n) => {
      const x = this.lookUp(file, n)
      return x ? this.members(x, x.file, seen) : []
    })
    const names = new Set(own.map((m) => m.name))
    return [...own, ...up.filter((m) => !names.has(m.name))]
  }

  /** A type as it is known inside a file: declared there, or brought in. */
  private lookUp(file: string, name: string): Decl | null {
    const [head, ...rest] = name.split('.')
    const f = this.facts(file)
    let lead: Lead | null = f?.decls.has(head!) ? { decl: f.decls.get(head!)! } : null
    const i = !lead && f?.imports.get(head!)
    if (i) { const at = this.follow(file, i.from); if (at) lead = i.name === '*' ? { all: at } : this.names(at).map.get(i.name) ?? null }
    for (const r of rest) { if (!lead) return null; lead = 'all' in lead ? this.names(lead.all).map.get(r) ?? null : null }
    return lead && 'decl' in lead ? lead.decl : null
  }

  /** Any type of the package by its name, given out or not. */
  typeCalled(name: string): Decl | null {
    const entry = this.entry()
    if (!entry) return null
    const { map } = this.names(entry)
    const lead = map.get(name)
    if (lead && 'decl' in lead && lead.decl.body) return lead.decl
    for (const f of this.files.values()) { const d = f?.decls.get(name); if (d?.body) return d }
    return null
  }

  /** Follows `a.b.c` from what a file gives out. */
  at(entry: string, way: string[]): { lead: Lead | null; missing?: string; in?: Decl | null; names: string[]; whole: boolean } {
    let { map, whole } = this.names(entry)
    let lead: Lead | null = null
    let holder: Decl | null = null
    for (const [n, step] of way.entries()) {
      const next: Lead | undefined = map.get(step)
      if (!next) return { lead: null, missing: way.slice(n).join('.'), in: holder, names: [...map.keys()], whole }
      lead = next
      if ('all' in next) ({ map, whole } = this.names(next.all))
      else {
        holder = next.decl
        const type = next.decl.body ? next.decl : this.typeOf(next.decl)
        map = new Map((type ? this.members(type) : []).map((m) => [m.name, { decl: m }]))
        whole = !!type
      }
    }
    return { lead, names: [...map.keys()], whole }
  }
  private typeOf(d: Decl): Decl | null {
    const t = /^(?:[^(]*?):\s*(?:typeof\s+)?([A-Za-z_$][\w$.]*)/.exec(d.sig)?.[1]
    return t ? this.lookUp(d.file, t) : null
  }

  /** Names a script gives out, for a package without types. */
  scriptNames(part = ''): string[] {
    const main = firstOf([part, this.pkg.main, this.pkg.module, 'index.js', 'index.mjs', 'index.cjs'].filter((x): x is string => typeof x === 'string' && !!x).flatMap((x) => [path.join(this.dir, x), path.join(this.dir, `${x}.js`), path.join(this.dir, x, 'index.js')]))
    const text = main && readText(main)
    if (!text) return []
    const out = new Set<string>()
    for (const m of text.matchAll(/(?:^|[;\s,(])(?:module\.)?exports\.([A-Za-z_$][\w$]*)\s*=|^export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)|defineProperty\(exports,\s*["']([\w$]+)["']/gm)) out.add((m[1] || m[2] || m[3])!)
    for (const m of text.matchAll(/^export\s*\{([\s\S]*?)\}/gm)) for (const [, as] of listed(`{${m[1]}}`)) out.add(as)
    const object = /module\.exports\s*=\s*\{([^}]*)\}/.exec(text)?.[1]
    for (const m of (object || '').matchAll(/(?:^|,)\s*([\w$]+)\s*(?=[,:\n]|$)/g)) out.add(m[1]!)
    return [...out].filter((n) => n !== '__esModule')
  }

  get folders(): string[] { return this.typesDir === this.dir ? [this.dir] : [this.dir, this.typesDir] }
}
const real = (f: string): string => { try { return fs.realpathSync.native(f) } catch { return f } }
const bare = (name: string, file: string): Decl => ({ name, kind: '', sig: name, doc: '', file, line: 1 })

// ───────────── one declaration file ─────────────

interface FileFacts {
  text: string
  decls: Map<string, Decl>
  /** Declared and given out in one: `export declare function x`. In a file without any export: all. */
  given: Set<string>
  exports: { name: string; as?: string; from?: string }[]
  imports: Map<string, { name: string; from: string }>
  equals?: string
  spaces: Map<string, Decl[]>
}
interface Piece { doc: string; from: number; to: number }

/** Statements of a file or a body: cut at `;`, after a closing brace, or where a line is complete. */
function pieces(text: string, from: number, to: number): Piece[] {
  const out: Piece[] = []
  let depth = 0, start = -1, doc = '', last = ''
  const end = (at: number): void => { if (start >= 0) out.push({ doc, from: start, to: at }); start = -1; doc = ''; last = '' }
  for (let i = from; i < to; i++) {
    const c = text[i]!
    if (c === '/' && text[i + 1] === '*') {
      const e = text.indexOf('*/', i + 2)
      const stop = e < 0 ? to : e + 2
      if (start < 0 && text[i + 2] === '*') doc = text.slice(i, stop)
      i = stop - 1
      continue
    }
    if (c === '/' && text[i + 1] === '/') { const e = text.indexOf('\n', i); i = e < 0 ? to : e - 1; continue }
    if (c === '"' || c === "'" || c === '`') {
      if (start < 0) start = i
      for (i++; i < to && text[i] !== c; i++) if (text[i] === '\\') i++
      last = c
      continue
    }
    if (c === '\n' && depth === 0 && start >= 0) {
      let k = i
      while (k < to && (text[k] === '\n' || text[k] === ' ' || text[k] === '\r' || text[k] === '\t')) k++
      const next = k < to ? text[k]! : ''
      if (last && !/[=|&:,(<{[?]/.test(last) && !/[|&=?:.,>)}\]]/.test(next)) end(i)
      continue
    }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\n') continue
    if (start < 0) { if (c === ';' || c === ',') continue; start = i }
    if (c === '{' || c === '(' || c === '[') depth++
    else if (c === '}' || c === ')' || c === ']') { depth--; if (c === '}' && depth === 0 && !/^\s*(?:\[|=>|[|&?:.,)>]|as\b|from\b)/.test(text.slice(i + 1, i + 40)) && !/^(?:[\w$?]+\s*:|(?:export\s+)?(?:declare\s+)?(?:type|const|let|var)\b)/.test(text.slice(start, start + 60))) { end(i + 1); continue } }
    else if ((c === ';' || (c === ',' && from > 0)) && depth === 0) { end(i); continue }
    last = c
  }
  end(to)
  return out
}

let lined: { text: string; at: number[] } = { text: '', at: [] }
function lineOf(text: string, at: number): number {
  if (lined.text !== text) { const rows: number[] = []; for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) rows.push(i); lined = { text, at: rows } }
  let lo = 0, hi = lined.at.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (lined.at[mid]! < at) lo = mid + 1; else hi = mid }
  return lo + 1
}
const plainDoc = (d: string): string => d.replace(/^\/\*\*?|\*\/$/g, '').replace(/^\s*\* ?/gm, '').replace(/\{@link(?:code|plain)?\s+([^}|]+?)(?:\s*\|[^}]*)?\}/g, '$1').trim()
const tidy = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ').replace(/\s+/g, ' ').trim()

function factsOf(text: string, file: string, pkg: string): FileFacts {
  const f: FileFacts = { text, decls: new Map(), given: new Set(), exports: [], imports: new Map(), spaces: new Map() }
  let any = false
  // `declare module 'name' { … }`: the older way to write a package's types down.
  const all = pieces(text, 0, text.length).flatMap((p) => {
    const m = /^(?:declare\s+)?module\s+["']([^"']+)["']\s*\{/.exec(text.slice(p.from, Math.min(p.to, p.from + 300)))
    return !m ? [p] : m[1] === pkg ? pieces(text, p.from + m[0].length, text.lastIndexOf('}', p.to)) : []
  })
  for (const p of all) {
    const s = text.slice(p.from, p.to)
    const head = s.slice(0, 200)
    let m = /^import\s+(?:type\s+)?([\s\S]+?)\s+from\s*["']([^"']+)["']/.exec(s)
    if (m) { for (const [n, as] of listed(m[1]!)) f.imports.set(as, { name: n, from: m[2]! }); continue }
    if ((m = /^(?:export\s+)?import\s+([\w$]+)\s*=\s*require\(["']([^"']+)["']\)/.exec(s))) { f.imports.set(m[1]!, { name: '*', from: m[2]! }); continue }
    if (/^export\b/.test(head)) any = true
    if ((m = /^export\s*=\s*([\w$.]+)/.exec(s))) { f.equals = m[1]!; continue }
    if ((m = /^export\s+(?:type\s+)?\*\s*(?:as\s+([\w$]+)\s*)?from\s*["']([^"']+)["']/.exec(s))) { f.exports.push({ name: '*', as: m[1], from: m[2]! }); continue }
    if ((m = /^export\s+(?:type\s+)?\{([\s\S]*?)\}\s*(?:from\s*["']([^"']+)["'])?/.exec(s))) { for (const [n, as] of listed(`{${m[1]}}`)) f.exports.push({ name: n, as, from: m[2] }); continue }
    if ((m = /^export\s+default\s+([\w$]+)\s*$/.exec(s.replace(/;$/, ''))) && !/^(?:class|function|abstract|async|interface)$/.test(m[1]!)) { f.exports.push({ name: m[1]!, as: 'default' }); continue }
    m = /^(export\s+)?(default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(function\*?|class|interface|type|const enum|enum|const|let|var|namespace|module)\s*([\w$]+)?/.exec(s)
    if (!m) continue
    const name = m[4] || (m[2] ? 'default' : '')
    if (!name || (m[3] === 'module' && !m[4])) continue
    const kind = m[3]!.replace('*', '')
    const d = declOf(text, p, file, name, kind)
    // Several forms of one function are one name.
    const had = f.decls.get(name)
    if (/^(?:namespace|module)$/.test(kind)) f.spaces.set(name, [...(f.spaces.get(name) || []), d])
    if (had && had.kind === 'function' && kind === 'function') { if (had.sig.length < 700) had.sig += `\n${d.sig}`; had.doc ||= d.doc }
    else if (!had || (!had.body && d.body) || (had.kind === 'type' && kind !== 'type')) f.decls.set(name, had ? { ...d, doc: d.doc || had.doc } : d)
    if (m[1]) f.given.add(m[2] ? 'default' : name)
    if (m[2] && name !== 'default') f.exports.push({ name, as: 'default' })
  }
  if (!any && !f.equals) for (const n of f.decls.keys()) f.given.add(n)
  return f
}

function declOf(text: string, p: Piece, file: string, name: string, kind: string): Decl {
  const s = text.slice(p.from, p.to)
  // The body of a type: from the first brace that is not inside brackets or generics to the end.
  let body: [number, number] | undefined
  if (/^(?:class|interface|enum|const enum|namespace|module|type)$/.test(kind)) {
    let depth = 0, angle = 0
    const from = kind === 'type' ? s.indexOf('=') : 0
    for (let i = Math.max(0, from); i < s.length; i++) {
      const c = s[i]
      if (c === '(' || c === '[') depth++
      else if (c === ')' || c === ']') depth--
      else if (c === '<') angle++
      else if (c === '>' && s[i - 1] !== '=') angle--
      else if (c === '{' && !depth && angle <= 0) { const e = kind === 'type' ? closing(s, i) : s.lastIndexOf('}'); if (e > i) body = [p.from + i + 1, p.from + e]; break }
    }
  }
  const cut = body && kind !== 'type' ? s.slice(0, body[0] - p.from - 1) : s
  const sig = tidy(cut).replace(/^(?:export\s+|default\s+|declare\s+|abstract\s+)+/, '')
  return { name, kind, sig: sig.length > 600 ? `${sig.slice(0, 600)}…` : sig, doc: plainDoc(p.doc), file, line: lineOf(text, p.from), ...(body ? { body } : {}) }
}
function closing(s: string, at: number): number {
  let depth = 0
  for (let i = at; i < s.length; i++) { if (s[i] === '{') depth++; else if (s[i] === '}' && !--depth) return i }
  return -1
}

function membersOf(text: string, d: Decl, file: string): Decl[] {
  const out = new Map<string, Decl>()
  for (const p of pieces(text, d.body![0], d.body![1])) {
    const s = text.slice(p.from, p.to)
    if (/^(?:namespace|module)$/.test(d.kind)) {
      const m = /^(?:export\s+)?(?:declare\s+)?(?:abstract\s+)?(function|class|interface|type|const|let|var|enum|namespace)\s+([\w$]+)/.exec(s)
      if (m && !out.has(m[2]!)) out.set(m[2]!, declOf(text, p, file, m[2]!, m[1]!))
      continue
    }
    const m = /^(?:(?:public|static|readonly|abstract|declare|override|async|get|set|accessor)\s+)*(?:\[?["']?([\w$]+)["']?\]?)\s*[?!]?\s*(?=[(:<=]|$)/.exec(s)
    if (!m || /^(?:private|protected|new|constructor)\b/.test(s) || !m[1] || m[1].startsWith('_')) continue
    const had = out.get(m[1])
    const sig = tidy(s)
    if (had) { if (had.sig.length < 500) had.sig += `\n${sig}` } else out.set(m[1], { name: m[1], kind: 'member', sig: sig.length > 400 ? `${sig.slice(0, 400)}…` : sig, doc: plainDoc(p.doc), file, line: lineOf(text, p.from) })
  }
  return [...out.values()]
}

/** `{ a, type b as c }`, `* as x`, `x, { y }` as pairs of the name there and the name here. */
export function listed(s: string): [string, string][] {
  const out: [string, string][] = []
  const braces = /\{([\s\S]*?)\}/.exec(s)
  for (const part of (braces?.[1] || '').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '').split(',')) {
    const m = /^(?:type\s+)?([\w$]+|"[^"]+")(?:\s+as\s+([\w$]+|"[^"]+"))?$/.exec(part.trim())
    if (m) out.push([m[1]!, m[2] || m[1]!])
  }
  const rest = s.replace(/\{[\s\S]*?\}/, '')
  const star = /\*\s*as\s+([\w$]+)/.exec(rest)
  if (star) out.push(['*', star[1]!])
  const def = /^\s*([\w$]+)\s*(?:,|$)/.exec(rest)
  if (def) out.push(['default', def[1]!])
  return out
}

// ───────────── the right name ─────────────

export const words = (s: string): string[] => (s.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/g) || []).map((w) => w.toLowerCase())
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i), above: number[] = []
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
      // Two letters the wrong way round are one slip.
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j]!, above[j - 2]! + 1)
    }
    above = row
    row = next
  }
  return row[b.length]!
}
/** 0 to 1: how like two names are, by their letters and by their words. */
export function alike(a: string, b: string): number {
  const x = a.toLowerCase().replace(/[^a-z0-9]/g, ''), y = b.toLowerCase().replace(/[^a-z0-9]/g, '')
  if (!x || !y) return 0
  if (x === y) return 1
  const letters = Math.abs(x.length - y.length) > 12 ? 0 : 1 - distance(x, y) / Math.max(x.length, y.length)
  const [p, q] = [new Set(words(a)), new Set(words(b))]
  const both = [...p].filter((w) => q.has(w)).reduce((n, w) => n + w.length, 0)
  const share = (2 * both) / ([...p].join('').length + [...q].join('').length || 1)
  // Begins the same: sRGBEncoding, SRGBColorSpace.
  let same = 0
  while (same < x.length && x[same] === y[same]) same++
  return Math.max(letters, share, same >= 4 ? 0.5 + Math.min(0.2, same / 40) : 0)
}
export const closest = (names: string[], wanted: string, most = 5, from = 0.5): string[] =>
  [...new Set(names)].filter((n) => n !== 'default' && n !== wanted).map((n) => ({ n, s: alike(n, wanted) })).filter((x) => x.s >= from).sort((a, b) => b.s - a.s || a.n.length - b.n.length).slice(0, most).map((x) => x.n)

const TELLS = /\b(?:renam|remov|replac|deprecat|instead|no longer|moved|now called|use\b|superseded|dropped)|→|->|=>/i
/** What the package itself says about a name it no longer has: its notes, its types, its messages. */
export function notesOn(dirs: string[], wanted: string): string {
  // A plain word stands for itself nearly everywhere.
  const plain = /^[a-z]+$/.test(wanted)
  const named = new RegExp(`["'\`][\\w.]*${wanted.replace(/[$.*+?^{}()|[\]\\]/g, '\\$&')}(?:\\(\\))?["'\`]`)
  const word = new RegExp(`(?<![\\w$])${wanted.replace(/[$.*+?^{}()|[\]\\]/g, '\\$&')}(?![\\w$])`)
  let bytes = 0, files = 0, best: { s: number; t: string } | null = null
  const queue = dirs.map((d) => ({ d, deep: 0 }))
  while (queue.length && files < 1500 && bytes < 24 * 1024 * 1024) {
    const { d, deep } = queue.shift()!
    let list: fs.Dirent[]
    try { list = fs.readdirSync(d, { withFileTypes: true }) } catch { continue }
    for (const e of list) {
      if (e.isDirectory()) { if (deep < 6 && !/^(?:node_modules|tests?|__pycache__|esm|umd|locales?)$/.test(e.name)) queue.push({ d: path.join(d, e.name), deep: deep + 1 }); continue }
      const kind = /\.md$|\.txt$/i.test(e.name) && /change|migrat|upgrad|history|readme|release/i.test(e.name) ? 2 : /\.d\.[cm]?ts$|\.pyi?$/.test(e.name) ? 1 : 0
      if (!kind) continue
      const t = readText(path.join(d, e.name))
      if (!t) continue
      files++; bytes += t.length
      if (!word.test(t)) continue
      const rows = t.split('\n')
      for (const [i, row] of rows.entries()) {
        if (!word.test(row)) continue
        const near = kind === 2 ? row : [rows[i - 1], row, rows[i + 1]].join(' ')
        // In code it has to be spoken of (in quotes), not used.
        if (!TELLS.test(near) || ((kind === 1 || plain) && !named.test(near))) continue
        // A line that names it and says what became of it, short, in the notes rather than in code.
        const said = tidy(near.replace(/^[\s*#/>+-]+/, '')).replace(/\s*\*\s+/g, ' ')
        const s = kind * 2 + (/`[^`]*`[\s\S]*`[^`]*`/.test(near) ? 1 : 0) + (/\binstead|renam|replaced (?:by|with)|now called|→|->/i.test(near) ? 2 : 0) - (said.length > 240 ? 2 : 0)
        if (s >= 3 && (!best || s > best.s)) best = { s, t: said }
      }
    }
  }
  return best ? (best.t.length > 220 ? `${best.t.slice(0, 220)}…` : best.t) : ''
}
