// Faults that the form of a file shows: JSON, YAML, CSS, HTML. Only read, nothing of the project is started. Each
// says nothing where it cannot be sure (a template, a dialect).
import { createRequire } from 'node:module'
import path from 'node:path'

export interface Fault { file: string; line: number; text: string }
type Form = { line: number; text: string }

const lineAt = (text: string, at: number): number => { let n = 1; for (let i = 0; i < at && i < text.length; i++) if (text.charCodeAt(i) === 10) n++; return n }
/** Written by a program that fills it in later (Jinja, Handlebars, PHP, ERB, Helm). */
const TEMPLATE = /\{\{|\{%|<%|<\?(?!xml)|\$\{\{/

// ───────────── JSON ─────────────
const LOOSE = /(?:^|[\\/])(?:[tj]sconfig[^\\/]*\.json|\.vscode[\\/][^\\/]+\.json|\.eslintrc(?:\.json)?|\.swcrc|\.babelrc|devcontainer\.json|[^\\/]+\.jsonc|[^\\/]+\.code-workspace|deno\.json|wrangler\.json|api-extractor\.json|\.?renovate(?:rc)?(?:\.json)?)$/i
/** Without comments and commas before a closing bracket; every line stays where it is. */
export function strictJson(text: string): string {
  return text.replace(/"(?:[^"\\\n]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m) => (m[0] === '"' ? m : m.replace(/[^\n]/g, ' '))).replace(/"(?:[^"\\\n]|\\.)*"|,(?=\s*[}\]])/g, (m) => (m === ',' ? ' ' : m))
}
export function jsonFaults(file: string, text: string): Form[] {
  const s = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  if (!s.trim()) return []
  const body = LOOSE.test(file) ? strictJson(s) : s
  try { JSON.parse(body); return [] } catch (e) {
    const m = (e as Error).message
    const at = /position (\d+)/.exec(m)
    const why = m.replace(/,? \.{3}[\s\S]* is not valid JSON/, '').replace(/ in JSON at position.*$/s, '').replace(/ at position \d+/, '').replace(/ \(line \d+ column \d+\)/, '')
    // A trailing comma or a comment in one that may have none is the commonest slip: said as it is.
    let plain = why
    if (body === s) try { JSON.parse(strictJson(s)); plain = 'a comment or a comma before a closing bracket, which JSON does not allow' } catch { /* something else */ }
    return [{ line: at ? lineAt(body, Number(at[1])) : lineAt(body, body.length), text: `Not valid JSON: ${plain}.` }]
  }
}

// ───────────── YAML ─────────────
let yaml: { loadAll(s: string, f: null, o: object): unknown[]; Type: unknown; DEFAULT_SCHEMA: { extend(t: unknown[]): unknown } } | null | undefined
let anyTag: unknown
function yamlOf(): typeof yaml {
  if (yaml !== undefined) return yaml
  try {
    const here = createRequire(import.meta.url)
    yaml = createRequire(here.resolve('electron-updater'))('js-yaml')
    const Type = yaml!.Type as new (tag: string, o: object) => unknown
    // Tags a program gives a meaning of its own (!Ref, !vault, !reference) are no fault.
    anyTag = yaml!.DEFAULT_SCHEMA.extend(['scalar', 'sequence', 'mapping'].map((kind) => new Type('!', { kind, multi: true, representName: () => '', construct: (x: unknown) => x })))
  } catch { yaml = null }
  return yaml
}
export function yamlFaults(_file: string, text: string): Form[] {
  if (TEMPLATE.test(text.replace(/\$\{\{[^}]*\}\}/g, '')) || !text.trim()) return []
  const y = yamlOf()
  if (!y) return []
  try { y.loadAll(text, null, { schema: anyTag }); return [] } catch (e) {
    const x = e as { reason?: string; mark?: { line: number } }
    if (!x.reason || !x.mark || /unknown tag/.test(x.reason)) return []
    return [{ line: x.mark.line + 1, text: `Not valid YAML: ${x.reason}.` }]
  }
}

// ───────────── CSS ─────────────
/** Brackets, strings and comments that are never closed. `loose`: SCSS and Less, with their own comments. */
export function cssFaults(_file: string, text: string, loose = false): Form[] {
  if (TEMPLATE.test(text)) return []
  const open: number[] = []
  let line = 1
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '\n') line++
    else if (c === '\\') i++
    else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      if (end < 0) return [{ line, text: 'A comment is opened here and never closed.' }]
      line += text.slice(i, end).split('\n').length - 1
      i = end + 1
    } else if (loose && c === '/' && text[i + 1] === '/' && text[i - 1] !== ':') { while (i + 1 < text.length && text[i + 1] !== '\n') i++ }
    else if (c === '"' || c === "'") {
      const from = line
      let j = i + 1
      for (; j < text.length && text[j] !== c; j++) { if (text[j] === '\\') { if (text[j + 1] === '\n') line++; j++ } else if (text[j] === '\n') return [{ line: from, text: 'A quote is opened here and never closed.' }] }
      if (j >= text.length) return [{ line: from, text: 'A quote is opened here and never closed.' }]
      i = j
    } else if (/^url\(\s*[^"'\s]/i.test(text.slice(i, i + 12)) && !/[\w-]/.test(text[i - 1] || '')) {
      const end = text.indexOf(')', i)
      if (end < 0) return [{ line, text: 'url( is never closed.' }]
      i = end
    } else if (c === '{') open.push(line)
    else if (c === '}' && open.pop() === undefined) return [{ line, text: 'One } too many: nothing is open here.' }]
  }
  return open.length ? [{ line: open.at(-1)!, text: 'A { is opened here and never closed.' }] : []
}

// ───────────── HTML ─────────────
const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '))
/** Elements a browser never closes by itself: one left open or closed twice moves everything after it. */
const BLOCKS = new Set('div section main article header footer nav aside form table ul ol select button svg canvas dialog template'.split(' '))
export interface HtmlScript { line: number; code: string; module: boolean }
export function htmlFaults(_file: string, text: string): { list: Form[]; scripts: HtmlScript[] } {
  const scripts: HtmlScript[] = []
  if (TEMPLATE.test(text.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ''))) return { list: [], scripts }
  const list: Form[] = []
  const open: { name: string; line: number }[] = []
  // A piece to be put into another page may close what it did not open.
  const whole = /<html[\s>]|<body[\s>]/i.test(text)
  const tag = /<!--|<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^"'>])*)(>|$|["'])/g
  for (let m = tag.exec(text); m; m = tag.exec(text)) {
    const line = lineAt(text, m.index)
    if (m[0] === '<!--') {
      const end = text.indexOf('-->', m.index)
      if (end < 0) { list.push({ line, text: 'A comment is opened here and never closed.' }); break }
      tag.lastIndex = end + 3
      continue
    }
    const name = m[2]!.toLowerCase()
    if (m[4] !== '>') { list.push({ line, text: `The <${name}> tag is never finished (a quote or a > is missing).` }); break }
    if (!m[1] && /^(?:script|style|textarea|title)$/.test(name)) {
      const close = new RegExp(`</${name}\\s*>`, 'gi')
      close.lastIndex = tag.lastIndex
      const end = close.exec(text)
      if (!end) { list.push({ line, text: `<${name}> is never closed.` }); break }
      const inner = text.slice(tag.lastIndex, end.index)
      const from = lineAt(text, tag.lastIndex)
      const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(m[3]!)?.[1]?.toLowerCase()
      if (name === 'script' && !/\bsrc\s*=/i.test(m[3]!) && (!type || /^(?:module|text\/javascript|application\/javascript)$/.test(type)) && inner.trim()) scripts.push({ line: from, code: inner, module: type === 'module' })
      if (name === 'script' && (type === 'application/json' || type === 'importmap' || type === 'application/ld+json')) list.push(...jsonFaults('x.json', inner).map((f) => ({ ...f, line: f.line + from - 1 })))
      if (name === 'style') list.push(...cssFaults('', inner).map((f) => ({ ...f, line: f.line + from - 1 })))
      tag.lastIndex = close.lastIndex
      continue
    }
    if (!BLOCKS.has(name) || VOID.has(name) || !whole) continue
    if (!m[1]) { if (!/\/\s*$/.test(m[3]!)) open.push({ name, line }) }
    else {
      const at = open.findLastIndex((o) => o.name === name)
      if (at < 0) { list.push({ line, text: `One </${name}> too many: nothing is open here.` }); break }
      if (at < open.length - 1) { const o = open.at(-1)!; list.push({ line: o.line, text: `<${o.name}> is opened here and not closed before </${name}> on line ${line}.` }); break }
      open.pop()
    }
  }
  if (!list.length && open.length) list.push({ line: open.at(-1)!.line, text: `<${open.at(-1)!.name}> is opened here and never closed.` })
  return { list, scripts }
}

export const FORMS: Record<string, (file: string, text: string) => Form[]> = {
  '.json': jsonFaults, '.jsonc': (_f, t) => jsonFaults('x.jsonc', t), '.webmanifest': jsonFaults, '.map': () => [],
  '.yaml': yamlFaults, '.yml': yamlFaults,
  '.css': cssFaults, '.scss': (f, t) => cssFaults(f, t, true), '.less': (f, t) => cssFaults(f, t, true),
}
export const formOf = (file: string): ((file: string, text: string) => Form[]) | undefined => (/\.json5$/i.test(file) ? undefined : FORMS[path.extname(file).toLowerCase()])
