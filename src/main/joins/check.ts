// Looks at a joined file as a stranger would: does it still read as what it is, is everything either of the two wrote
// in it, is nothing in it twice, and does one of them still use what the other took away? One sentence why not, or null.
import { closes, rowsOf, says, strip, wide, type Kind, type Row } from './rows'
import { cellsOf } from './words'

interface Look { base: string; mine: string; theirs: string; out: string; kind: Kind; file: string }

export async function checkJoin(o: Look): Promise<string | null> {
  return lost(o) || twice(o) || missed(o) || (await unreadable(o))
}

// ───────────── nothing lost ─────────────

const count = (all: Iterable<string>): Map<string, number> => {
  const out = new Map<string, number>()
  for (const s of all) out.set(s, (out.get(s) || 0) + 1)
  return out
}
/** Words, without the signs that only stand between them. */
const plain = (text: string): string[] => text.match(/[\p{L}\p{N}_$]+|[^\s,;\p{L}\p{N}_$]/gu) || []

/** The rows one version has more often than another, and those it has less often. */
function apart(from: string, to: string, kind: Kind): { more: Row[]; less: Row[] } {
  const n = new Map<Row, number>()
  for (const r of rowsOf(to, kind)) n.set(r, (n.get(r) || 0) + 1)
  for (const r of rowsOf(from, kind)) n.set(r, (n.get(r) || 0) - 1)
  const more: Row[] = [], less: Row[] = []
  for (const [r, k] of n) for (let i = Math.abs(k); i > 0; i--) (k > 0 ? more : less).push(r)
  return { more, less }
}
/** How many times more a version has each word. */
function shifts(o: { more: Row[]; less: Row[] }): Map<string, number> {
  const out = new Map<string, number>()
  for (const r of o.more) for (const w of plain(r.raw)) out.set(w, (out.get(w) || 0) + 1)
  for (const r of o.less) for (const w of plain(r.raw)) out.set(w, (out.get(w) || 0) - 1)
  return out
}

export function lost(o: Look): string | null {
  const d = [o.mine, o.theirs, o.out].map((x) => apart(o.base, x, o.kind))
  const [m, t, out] = d.map(shifts)
  const md = o.kind === 'md'
  for (const w of new Set([...m.keys(), ...t.keys(), ...out.keys()])) {
    // The dashes under a table's head follow its width, and the numbers of a list count on.
    if (md && (w === '-' || w === '|' || w === ':' || /^\d+$/.test(w))) continue
    const p = m.get(w) || 0, q = t.get(w) || 0, has = out.get(w) || 0
    const [low, high] = p > 0 && q > 0 ? [Math.max(p, q), p + q] : p < 0 && q < 0 ? [p + q, Math.min(p, q)] : [p + q, p + q]
    if (has < low) return 'something of one of the two would be missing'
    if (has > high) return 'something would be in it twice'
  }
  // Row by row as well: what one of them wrote anew stands there whole, or its words stand in a row both changed.
  const there = new Set(d[2].more.map((r) => r.key))
  const words = new Set(d[2].more.flatMap((r) => plain(r.raw)))
  const flat = d[2].more.map((r) => r.raw).join('').replace(/\s+/g, '')
  for (const side of [d[0], d[1]]) for (const r of side.more) {
    if (!says(r) || there.has(r.key) || flat.includes(r.key.replace(/\s+/g, ''))) continue
    const was = new Set(side.less.flatMap((x) => plain(x.raw)))
    if (plain(r.key).some((w) => /[\p{L}\p{N}]{2}/u.test(w) && !was.has(w) && !words.has(w))) return 'something of one of the two would be missing'
  }
  return null
}

// ───────────── nothing twice ─────────────

const NAMES: Partial<Record<Kind, (s: string) => string[]>> = {
  json: (s) => one(/^("(?:\\.|[^"\\])*")\s*:/, s),
  yaml: (s) => one(/^([^\s#:-][^#:]*?)\s*:(?:\s|$)/, s),
  css: (s) => [...one(/^([\w-]+)\s*:(?!.*\{)/, s), ...(/\{/.test(s) ? one(/^([^{]+?)\s*\{/, s) : [])],
  html: (s) => [...one(/<(title|h1|main|body|head)\b/i, s), ...one(/<meta\s+name=("[^"]*")/i, s)],
  md: (s) => [...one(/^(#{1,6}\s.*)$/, s), ...one(/^(\[[^\]]+\]:)/, s)],
  py: (s) => [...one(/^(?:async\s+)?(?:def|class)\s+(\w+)/, s), ...one(/^([A-Za-z_][\w.]*|["'][^"']*["'])\s*(?::[^=]+)?=(?!=)/, s), ...one(/^("[^"]*"|'[^']*')\s*:/, s), ...imported(s, true)],
  code: (s) => [
    ...one(/^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\*?|class|interface|type|enum|const|let|var|namespace)\s+([\w$]+)/, s),
    ...one(/^(?:(?:public|private|protected|static|readonly|async|override)\s+)*([\w$]+|["'][^"']*["'])\??\s*:(?!:)/, s).map((k) => k.replace(/^["']|["']$/g, '')),
    ...one(/^(?!(?:if|for|while|switch|catch|function|return)\b)(?:(?:public|private|protected|static|async|override)\s+)*([\w$]+)\s*\([^()]*(?:\([^()]*\)[^()]*)*\)\s*(?::[^{]+)?\{/, s),
    ...one(/^(?:(?:public|private|protected|static|readonly)\s+)+([\w$]+)\s*[=;]/, s), ...one(/^([\w$]+(?:\.[\w$]+)+)\s*=(?![=>])/, s), ...one(/^(case\s.*?):/, s), ...one(/^((?:[\w$]+\.)*set[A-Z][\w$]*\((?:[^,()]*,)?)/, s), ...one(/^((?:it|test|describe)\(["'`].*?["'`])/, s), ...imported(s, false),
  ],
}
const one = (re: RegExp, s: string): string[] => { const m = re.exec(s); return m ? [m[1]] : [] }
function imported(s: string, py: boolean): string[] {
  if (py) {
    const m = /^(?:from\s+\S+\s+)?import\s+(.+)$/.exec(s)
    return m ? m[1].replace(/[()]/g, '').split(',').map((x) => x.trim().split(/\s+as\s+/).pop()!).filter(Boolean) : []
  }
  const m = /^import\s+(?:type\s+)?(.+?)\s+from\b/.exec(s)
  return m ? m[1].replace(/[{}]/g, ',').split(',').map((x) => x.trim().replace(/^type\s+/, '').split(/\s+as\s+/).pop()!).filter((x) => x && x !== '*') : []
}
const namesIn = (r: Row, kind: Kind): string[] => NAMES[kind]?.(kind === 'yaml' ? r.body.replace(/^(?:- +)+/, '') : kind === 'css' ? r.body + r.sep : r.body) || []
const over = (a: string, b: string): boolean => (b.startsWith(`${a}-`) && WHOLE.test(a)) || (a.startsWith(`${b}-`) && WHOLE.test(b))
const WHOLE = /^(margin|padding|border|border-(top|right|bottom|left|radius)|background|font|flex|grid|overflow|transition|animation|inset|outline|list-style|text-decoration|gap)$/
/** Names that stand twice under one roof. */
function doubles(text: string, kind: Kind): Set<string> {
  const out = new Set<string>()
  if (!NAMES[kind]) return out
  const roof: { at: number; key: string; has: Set<string> }[] = [{ at: -1, key: '', has: new Set() }]
  let fence = false
  for (const r of rowsOf(text, kind)) {
    if (!r.key) continue
    if (kind === 'md' && /^(```|~~~)/.test(r.body)) { fence = !fence; continue }
    if (fence) continue
    const entry = kind === 'yaml' && /^- +/.test(r.body)
    const deep = kind === 'html' || kind === 'md' ? 0 : wide(r.ind) + (entry ? /^(?:- +)+/.exec(r.body)![0].length : 0)
    while (roof.length > 1 && (roof[roof.length - 1].at > (entry ? wide(r.ind) : deep) || (roof[roof.length - 1].at === deep && entry))) roof.pop()
    // Another entry, block or bracket on the same depth is another roof.
    if (roof[roof.length - 1].at < deep) roof.push({ at: deep, key: r.key, has: new Set() })
    if (closes(r) && kind !== 'html') { while (roof.length > 1 && roof[roof.length - 1].at > deep) roof.pop() }
    const top = roof[roof.length - 1]
    for (const k of namesIn(r, kind)) {
      // `margin` and `margin-top` in one rule: which of them counts depends on which comes last.
      if (kind === 'css' && !r.sep.includes('{')) for (const h of top.has) if (over(h, k)) out.add(`${h}+${k}`)
      if (top.has.has(k)) out.add(k)
      top.has.add(k)
    }
  }
  return out
}
/** What a thing is known by in a list: two of them with one number are one thing said twice. */
function ids(text: string, kind: Kind): Map<string, number> {
  const out: string[] = []
  if (kind === 'csv' || kind === 'md') {
    for (const r of rowsOf(text, kind)) {
      if (kind === 'md' ? !/^\|.*\|/.test(r.body) || /^\|[\s:|-]+$/.test(r.body) : !r.key) continue
      const c = cellsOf(r.body, kind, kind === 'csv' && r.body.includes('\t') && !r.body.includes(','))[0].trim()
      if (c) out.push(c.toLowerCase())
    }
  } else if (kind === 'html') for (const m of text.matchAll(/\sid=("[^"]*"|'[^']*')/g)) out.push(m[1])
  else for (const m of text.matchAll(/(?:^|[\s{,(-])["']?(id|key|slug|sku|code|name|no|nr|number|title|label|path)["']?\s*:\s*("[^"\n]*"|'[^'\n]*'|[\w.-]+)/g)) out.push(`${m[1]}:${m[2].replace(/["']/g, '')}`)
  return count(out)
}
function twice(o: Look): string | null {
  const said = 'both added something under one name'
  // One row twice in a line, as none of the three had it.
  const pairs = (text: string): Set<string> => { const out = new Set<string>(); let last: Row | undefined; for (const r of rowsOf(text, o.kind)) { if (last && r.key === last.key && says(r)) out.add(r.key); if (r.key) last = r } return out }
  const now = pairs(o.out)
  if (now.size) { const had = new Set([o.base, o.mine, o.theirs].flatMap((s) => [...pairs(s)])); for (const k of now) if (!had.has(k)) return 'both added the same row' }
  // Only what both of them put in can be there twice now.
  const [x, y] = [o.mine, o.theirs].map((s) => apart(o.base, s, o.kind).more)
  const names = (rows: Row[]): Set<string> => new Set(rows.flatMap((r) => namesIn(r, o.kind)))
  const [xs, ys] = [names(x), names(y)]
  const both = [...xs].filter((k) => ys.has(k))
  if (o.kind === 'css') for (const h of xs) for (const k of ys) if (over(h, k)) both.push(`${h}+${k}`, `${k}+${h}`)
  if (both.length) {
    const [m, t, out] = [o.mine, o.theirs, o.out].map((s) => doubles(s, o.kind))
    for (const k of both) if (out.has(k) && !m.has(k) && !t.has(k)) return said
  }
  const known = (rows: Row[]): string => rows.map((r) => r.raw).join('\n')
  const second = ids(known(y), o.kind)
  if (![...ids(known(x), o.kind).keys()].some((k) => second.has(k))) return null
  const [b, p, q, all] = [o.base, o.mine, o.theirs, o.out].map((x) => ids(x, o.kind))
  for (const [k, n] of all) {
    if (n < 2 || b.has(k)) continue
    if ((p.get(k) || 0) === 1 && (q.get(k) || 0) === 1) return said
  }
  // A row known by its first cell that was there once is there once.
  if (o.kind === 'csv' || o.kind === 'md') for (const [k, n] of all) if (n > 1 && (p.get(k) || 0) < 2 && (q.get(k) || 0) < 2) return said
  return null
}

// ───────────── nobody uses what is gone ─────────────

const COMMON = new Set('abstract and any as async await bool boolean break case catch class const continue def default del delete do elif else enum except export extends false False finally float for from function get if implements import in instanceof int interface is lambda let list new None not null number object of or override pass private protected public raise readonly return self set static str string super switch this throw true True try type typeof undefined var void while with yield'.split(' '))
function made(text: string, kind: Kind): Set<string> {
  const out = new Set<string>()
  const add = (s: string): void => { if (s.length > 1 && !COMMON.has(s)) out.add(s) }
  if (kind === 'css') { for (const m of text.matchAll(/--[\w-]+(?=\s*:)|[.#][a-zA-Z][\w-]*(?=[^{};]*\{)/g)) add(m[0]) }
  else if (kind === 'yaml') { for (const m of text.matchAll(/&([\w-]+)/g)) add(m[1]); for (const m of text.matchAll(/^ {0,4}([\w-]+):\s*$/gm)) add(m[1]) }
  else if (kind === 'html') { for (const m of text.matchAll(/\bid="([\w-]+)"/g)) add(m[1]) }
  else for (const r of rowsOf(text, kind)) {
    for (const m of r.body.matchAll(/\b(?:function\*?|class|interface|type|enum|const|let|var|def)\s+([\w$]+)/g)) add(m[1])
    for (const k of imported(r.body, kind === 'py')) add(k)
    for (const m of r.body.matchAll(/\b(?:const|let|var)\s+[{[]([^}\]=]+)[}\]]\s*=/g)) for (const k of m[1].split(',')) add(k.trim().split(/\s*:\s*/).pop()!)
    if (kind === 'code') for (const m of r.body.matchAll(/^(?:(?:public|private|protected|static|async|override|readonly)\s+)*([\w$]+)\s*(?:\([^)]*\)\s*(?::[^{]+)?\{|:|=(?![=>]))/g)) add(m[1])
    if (kind === 'code' || kind === 'py') for (const m of r.body.matchAll(/(?:function\s*\w*|def \w+|^(?:async\s+)?\w+)\s*\(([^()]*)\)\s*(?:->[^:]+)?[:{]/g)) for (const k of m[1].split(',')) add(k.trim().split(/[\s:=?]/)[0].replace(/^[*.]+/, ''))
    if (kind === 'py') for (const m of r.body.matchAll(/^([A-Za-z_]\w*)\s*(?::[^=]+)?=(?!=)/g)) add(m[1])
  }
  return out
}
function used(text: string, kind: Kind): Map<string, number> {
  if (kind !== 'code' && kind !== 'py') return count(text.match(kind === 'css' ? /--[\w-]+|[.#][a-zA-Z][\w-]*/g : /[\w-]+/g) || [])
  // Notes and quotes in the order they stand, so that an apostrophe in a note opens nothing.
  const all = kind === 'py' ? /#.*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|[\p{L}_][\p{L}\p{N}_]*/gu : /\/\/.*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\$\{|[\p{L}_$][\p{L}\p{N}_$]*/gu
  return count((text.match(all) || []).filter((w) => /^[\p{L}_$]/u.test(w) && w !== '${'))
}
function missed(o: Look): string | null {
  if (o.kind === 'md' || o.kind === 'csv' || o.kind === 'json') return null
  const text = (rows: Row[]): string => rows.map((r) => r.raw).join('\n')
  const [m, t] = [o.mine, o.theirs].map((x) => apart(o.base, x, o.kind))
  for (const [here, there, whole] of [[m, t, o.mine], [t, m, o.theirs]] as const) {
    const gone = [...made(text(here.less), o.kind)]
    if (!gone.length) continue
    const [more, less] = [used(text(there.more), o.kind), used(text(there.less), o.kind)]
    const asked = gone.filter((k) => (more.get(k) || 0) > (less.get(k) || 0))
    if (!asked.length) continue
    const left = used(whole, o.kind)
    for (const k of asked) if (!left.has(k)) return `one took away ${k}, and the other uses it in a new place`
  }
  return null
}

// ───────────── it reads as what it is ─────────────

async function unreadable(o: Look): Promise<string | null> {
  const no = 'the file would not read as what it is any more'
  if (o.kind === 'json') {
    const read = (x: string): boolean => { try { JSON.parse(x); return true } catch { /* with notes in it, as some tools allow */ }
      try { JSON.parse(x.replace(/"(?:\\.|[^"\\])*"|\/\/.*|\/\*[\s\S]*?\*\//g, (s) => (s[0] === '"' ? s : '')).replace(/,(?=\s*[}\]])/g, '')); return true } catch { return false } }
    const strict = (x: string): boolean => { try { JSON.parse(x); return true } catch { return false } }
    if (strict(o.out)) return null
    if (!read(o.mine) || !read(o.theirs)) return 'one of the two does not read as what it is'
    return strict(o.mine) && strict(o.theirs) ? no : read(o.out) ? null : no
  }
  if (o.kind === 'yaml') {
    const { loadAll, DEFAULT_SCHEMA, Type } = await import('js-yaml')
    // Tags of a program's own (`!Ref`) are none of our business.
    const schema = DEFAULT_SCHEMA.extend((['scalar', 'sequence', 'mapping'] as const).map((kind) => new Type('!', { kind, multi: true })))
    const read = (x: string): unknown[] | null => { try { return loadAll(x, null, { schema }) as unknown[] } catch { return null } }
    if (read(o.out)) return null
    return read(o.mine) && read(o.theirs) ? no : 'one of the two does not read as what it is'
  }
  const faults = o.kind === 'code' ? codeFaults : o.kind === 'py' ? pyFaults : o.kind === 'css' ? cssFaults : o.kind === 'html' ? htmlFaults : o.kind === 'csv' ? csvFaults : mdFaults
  const out = faults(o.out)
  // It may have had them before.
  const had = out.length ? [o.mine, o.theirs].flatMap(faults) : []
  if (out.some((f) => !had.includes(f))) return no
  if (o.kind !== 'code') return null
  const { stripTypeScriptTypes } = (await import('node:module')) as unknown as { stripTypeScriptTypes?: (s: string, o: object) => string }
  const read = (x: string): boolean | null => {
    if (!stripTypeScriptTypes) return null
    const say = process.emitWarning
    // It says once that it is new. That is nothing for the person's log.
    process.emitWarning = () => {}
    // What it reads but cannot turn into plain JavaScript (an enum) was read all the same.
    try { stripTypeScriptTypes(x, { mode: 'strip' }); return true } catch (e) { return (e as { code?: string }).code === 'ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX' } finally { process.emitWarning = say }
  }
  const after = o.out.length > LONG && pieces(o.out).length > 1 ? fresh(o, read) || read(o.out) : read(o.out)
  if (after) return null
  // It cannot read pages written as code (JSX): then it says nothing about the two either, and brackets and quotes have to do.
  if (after === false && read(o.mine) && read(o.theirs)) return no
  return out.length ? 'one of the two does not read as what it is' : null
}

/** Reading all of a long file takes longer than joining it. */
const LONG = 60_000
/** A file cut before each thing that begins at its very edge. */
const pieces = (text: string): string[] => text.split(/\n(?=(?:export|import|const|let|var|function|async|class|interface|type|enum|declare|abstract|namespace)\b)/)
/** Of a long file only what stands like this in neither of the two is read again. No: then all of it has to be read. */
function fresh(o: Look, read: (x: string) => boolean | null): boolean {
  const known = new Set([o.mine, o.theirs].flatMap(pieces).map((x) => x.trim()))
  const now = pieces(o.out).filter((x) => !known.has(x.trim()))
  return !now.length || read(now.join('\n')) === true
}

/** Brackets, quotes and notes that do not close, in the order they stand. */
export function open(text: string, kind: Kind): string[] {
  const out: string[] = [], stack: string[] = []
  const pair: Record<string, string> = { ')': '(', ']': '[', '}': '{' }
  const py = kind === 'py', css = kind === 'css'
  let last = ''
  for (let i = 0; i < text.length; i++) {
    const at = text.charCodeAt(i)
    // Letters, digits and spaces say nothing here, and they are most of it.
    if (at === 32 || at === 10 || at === 9) continue
    if ((at >= 97 && at <= 122) || (at >= 65 && at <= 90) || (at >= 48 && at <= 57)) { last = 'a'; continue }
    const c = text[i], two = text.slice(i, i + 2)
    if (stack[stack.length - 1] === '`') {
      if (c === '\\') i++
      else if (c === '`') stack.pop()
      else if (two === '${') { stack.push('${'); i++ }
      continue
    }
    if (py ? c === '#' : !css && two === '//' && text[i - 1] !== ':') { const e = text.indexOf('\n', i); i = e < 0 ? text.length : e; continue }
    if (!py && two === '/*') { const e = text.indexOf('*/', i + 2); if (e < 0) { out.push('/*'); break } i = e + 1; continue }
    if (py && (c === '"' || c === "'") && text[i + 1] === c && text[i + 2] === c) { const e = text.indexOf(text.slice(i, i + 3), i + 3); if (e < 0) { out.push('"""'); break } i = e + 2; continue }
    if (c === '"' || c === "'") {
      let e = i + 1
      while (e < text.length && text[e] !== c && text[e] !== '\n') e += text[e] === '\\' ? 2 : 1
      // An apostrophe in the text of a page.
      if (text[e] === c) { i = e; last = c }
      continue
    }
    if (c === '`' && !py && !css) { stack.push('`'); continue }
    if (c === '/' && !py && !css && /[=(,:[!&|?{};\n]/.test(last || '\n')) {
      const m = /^\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[a-z]*/.exec(text.slice(i, i + 400))
      if (m) { i += m[0].length - 1; last = '/'; continue }
    }
    if (c === '(' || c === '[' || c === '{') stack.push(c)
    else if (pair[c]) {
      const top = stack.pop()
      if (top === '${' && c === '}') continue
      if (top !== pair[c]) out.push(`${top || ''}${c}`)
    }
    last = c
  }
  return [...out, ...stack]
}
const codeFaults = (text: string): string[] => open(text, 'code')
function pyFaults(text: string): string[] {
  const out = open(text, 'py')
  const levels = [0]
  let want = false, inside = 0
  for (const line of text.replace(/"""[\s\S]*?"""|'''[\s\S]*?'''/g, (s) => `""${'\n'.repeat(s.split('\n').length - 1)}`).split('\n')) {
    const bare = strip(line).replace(/#.*$/, '').trimEnd()
    if (!bare.trim()) continue
    if (!inside) {
      const at = wide(/^\s*/.exec(bare)![0])
      const top = levels[levels.length - 1]
      if (want ? at <= top : at > top) out.push(`in:${bare.trim()}`)
      if (at > top) levels.push(at)
      else { while (levels[levels.length - 1] > at) levels.pop(); if (levels[levels.length - 1] !== at) out.push(`out:${bare.trim()}`) }
    }
    for (const c of bare) { if ('([{'.includes(c)) inside++; else if (')]}'.includes(c)) inside = Math.max(0, inside - 1) }
    want = !inside && /:$/.test(bare)
  }
  return out
}
function cssFaults(text: string): string[] {
  const out = open(text, 'css')
  const bare = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/"[^"\n]*"|'[^'\n]*'|\([^()]*\)/g, 'x')
  let d = 0, at = ''
  for (const c of bare) {
    if (c === '{') { d++; at = '' }
    else if (c === '}' || c === ';') {
      const s = at.trim()
      // Two declarations with nothing between them, or words that declare nothing.
      if (s && d && !/^@/.test(s) && (!/^(--)?[$@\w-]+\s*:/.test(s) || /\n\s*(--)?[\w-]+\s*:\s/.test(s))) out.push(s.replace(/\s+/g, ' '))
      if (c === '}') d--
      at = ''
    } else at += c
  }
  return out
}
const LOOSE = /^(p|li|td|th|tr|thead|tbody|tfoot|option|dt|dd|colgroup)$/
function htmlFaults(text: string): string[] {
  const out: string[] = [], stack: string[] = []
  const bare = text.replace(/<!--[\s\S]*?-->/g, '').replace(/(<(script|style)\b[^>]*>)[\s\S]*?(<\/\2>)/gi, '$1$3')
  for (const m of bare.matchAll(/<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*?)(\/?)>/g)) {
    const tag = m[2].toLowerCase()
    if (/^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/.test(tag) || m[4]) continue
    if (!m[1]) { stack.push(tag); continue }
    while (stack.length && stack[stack.length - 1] !== tag && LOOSE.test(stack[stack.length - 1])) stack.pop()
    if (stack[stack.length - 1] === tag) stack.pop()
    else out.push(`</${tag}`)
  }
  for (const m of bare.matchAll(/<[a-zA-Z][^>]*$/gm)) if (/<[a-z]/i.test(m[0].slice(1))) out.push(m[0])
  for (const m of text.matchAll(/<(script|style)\b[^>]*>([\s\S]*?)<\/\1>/gi)) out.push(...(m[1].toLowerCase() === 'style' ? cssFaults(m[2]) : codeFaults(m[2])))
  return [...out, ...stack.filter((s) => !LOOSE.test(s))]
}
function csvFaults(text: string): string[] {
  const rows = rowsOf(text, 'csv').filter((r) => r.key)
  const tab = !!rows[0] && rows[0].body.includes('\t') && !rows[0].body.includes(',')
  if ((text.match(/"/g)?.length || 0) % 2) return ['"']
  const n = new Set(rows.map((r) => cellsOf(r.body, 'csv', tab).length))
  return n.size > 1 ? ['cells'] : []
}
function mdFaults(text: string): string[] {
  const out: string[] = []
  if ((text.match(/^\s*(```|~~~)/gm)?.length || 0) % 2) out.push('```')
  let cells = 0
  for (const line of text.split('\n')) {
    if (!/^\s*\|.*\|\s*$/.test(line)) { cells = 0; continue }
    const n = cellsOf(line.trim(), 'md').length
    if (cells && n !== cells) out.push(`cells:${line.trim()}`)
    cells ||= n
  }
  return out
}
