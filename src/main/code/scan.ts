// Reads one source file: what it declares and on which line, what it brings in, and its words, kept apart by where
// they stand (names declared, names used, words shown to a person, comments). Written by hand and forgiving: a file
// it misreads loses a name or two, never more. It runs nothing and knows no project.
import type { Lexicon } from './words'
import { alone, isSyntax } from './words'
import { hush, packed } from './hush'

export type SymKind = 'function' | 'class' | 'type' | 'value' | 'method' | 'style' | 'heading'
export interface Sym { n: string; k: SymKind; l: number; x?: 1 }

export interface Facts {
  lang: string
  lines: number
  syms: Sym[]
  /** What it brings in, as written: './hub', 'react', 'pkg.mod', 'a::b'. */
  imports: string[]
  /** In pairs: word number, and its counts packed (squeeze below). */
  post: Int32Array
  /** Words in each field: declared, used, shown, comments. */
  len: [number, number, number, number]
}

export const SYM = 0, USE = 1, SHOWN = 2, NOTE = 3
/** Counts of one word in one file, in 31 bits: declared 31, used 1023, shown 255, comments 255. */
export const squeeze = (declared: number, used: number, shown: number, notes: number): number =>
  Math.min(31, declared) | (Math.min(1023, used) << 5) | (Math.min(255, shown) << 15) | (Math.min(255, notes) << 23)
export const countIn = (packed: number, field: number): number =>
  field === SYM ? packed & 31 : field === USE ? (packed >>> 5) & 1023 : field === SHOWN ? (packed >>> 15) & 255 : (packed >>> 23) & 255

const LANGS: Record<string, string> = {
  ts: 'js', tsx: 'js', mts: 'js', cts: 'js', js: 'js', jsx: 'js', mjs: 'js', cjs: 'js', vue: 'markup', svelte: 'markup', astro: 'markup', html: 'markup', htm: 'markup',
  py: 'py', pyi: 'py', go: 'go', rs: 'rs', java: 'java', kt: 'kt', kts: 'kt', scala: 'kt', groovy: 'java', cs: 'cs',
  c: 'c', h: 'c', cc: 'c', cpp: 'c', cxx: 'c', hpp: 'c', hh: 'c', hxx: 'c', m: 'c', mm: 'c', ino: 'c',
  rb: 'rb', rake: 'rb', php: 'php', swift: 'swift', dart: 'java',
  css: 'css', scss: 'css', sass: 'css', less: 'css', md: 'md', mdx: 'md', markdown: 'md', rst: 'md', txt: 'text',
  json: 'data', jsonc: 'data', yml: 'data', yaml: 'data', toml: 'data', ini: 'data', xml: 'data',
  sh: 'sh', bash: 'sh', zsh: 'sh', ps1: 'sh', psm1: 'sh', bat: 'sh', cmd: 'sh', sql: 'sql', graphql: 'other', gql: 'other', proto: 'other', prisma: 'other',
  lua: 'other', ex: 'other', exs: 'other', erl: 'other', hs: 'other', ml: 'other', clj: 'other', r: 'other', jl: 'other', zig: 'other', nim: 'other', tf: 'other', nsh: 'other', nsi: 'other',
}

export function langOf(file: string): string | null {
  const name = file.slice(file.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  if (dot < 0) return /^(?:Makefile|Dockerfile|Rakefile|Gemfile|Justfile|Procfile)$/i.test(name) ? 'sh' : null
  return LANGS[name.slice(dot + 1).toLowerCase()] ?? null
}

/** Files of a program, as against its notes and settings. */
export const isSource = (lang: string): boolean => !['md', 'text', 'data'].includes(lang)

const HASH = new Set(['py', 'rb', 'sh', 'data', 'other'])
const SLASH = new Set(['js', 'go', 'rs', 'java', 'kt', 'cs', 'c', 'php', 'swift', 'css', 'other', 'markup'])

/** So many quotes or slashes without a partner on one line, and the rest of it is left out. */
const VAIN = 60

/** Where a value may stand without quotes. */
const BARE = new Set(['data', 'md', 'text', 'sh'])

interface Cut { code: string; shown: string[]; notes: string[] }

/**
 * Takes strings and comments out of a program. What is left keeps every line break and position,
 * so a line number found in it is the line in the file. `name` hears every name of the program on the way.
 */
export function cut(text: string, lang: string, name?: (n: string) => void): Cut {
  const out: string[] = []
  const shown: string[] = []
  const notes: string[] = []
  const n = text.length
  const hash = HASH.has(lang), slash = SLASH.has(lang), js = lang === 'js' || lang === 'markup'
  const ticks = js || lang === 'go'
  let from = 0
  let last = '' // the last thing that was not a space, to tell a division from a pattern
  const depth: number[] = [] // braces open inside each ${ } of a template
  let line = -1, lost = 0 // looks for an end on one line that found none
  /** Where to go on after a look that came to the end of the line in vain. A line that is one trap after another is given up. */
  const vain = (i: number, end: number): number => {
    if (end !== line) { line = end; lost = 0 }
    return ++lost > VAIN ? end : i + 1
  }
  const blank = (a: number, b: number): void => {
    out.push(text.slice(from, a))
    const gone = text.slice(a, b)
    out.push(gone.indexOf('\n') < 0 ? ' '.repeat(b - a) : gone.replace(/[^\n]/g, ' '))
    from = b
  }
  const template = (start: number): number => {
    let i = start
    for (; i < n; i++) {
      const c = text.charCodeAt(i)
      if (c === 92) i++
      else if (c === 96) return i + 1
      else if (c === 36 && text.charCodeAt(i + 1) === 123) { depth.push(0); return i + 2 }
    }
    return n
  }
  for (let i = 0; i < n; ) {
    const c = text.charCodeAt(i)
    if (c <= 32) { i++; continue }
    if (c === 47 && slash) { // /
      const d = text.charCodeAt(i + 1)
      if (d === 47 && lang !== 'css' && !(lang === 'markup' && last === ':')) {
        let e = text.indexOf('\n', i)
        if (e < 0) e = n
        notes.push(text.slice(i + 2, e))
        blank(i, e)
        i = e
        continue
      }
      if (d === 42) {
        let e = text.indexOf('*/', i + 2)
        e = e < 0 ? n : e + 2
        notes.push(text.slice(i + 2, e - 2))
        blank(i, e)
        i = e
        continue
      }
      if (js && (!last || '(,=:[!&|?{};+->'.includes(last) || last === 'return')) {
        // A pattern: to its closing slash on the same line, past classes and escapes.
        let e = i + 1, cls = false
        for (; e < n; e++) {
          const k = text.charCodeAt(e)
          if (k === 10) break
          if (k === 92) e++
          else if (k === 91) cls = true
          else if (k === 93) cls = false
          else if (k === 47 && !cls) break
        }
        if (text.charCodeAt(e) === 47 && last !== '>') { blank(i, e + 1); i = e + 1; last = 'x'; continue }
        if (e >= n || text.charCodeAt(e) === 10) { last = '/'; i = vain(i, Math.min(e, n)); continue }
      }
      last = '/'
      i++
      continue
    }
    if (c === 35 && (hash || (lang === 'php' && text.charCodeAt(i + 1) !== 91))) { // #
      let e = text.indexOf('\n', i)
      if (e < 0) e = n
      notes.push(text.slice(i + 1, e))
      blank(i, e)
      i = e
      continue
    }
    if (c === 45 && text.charCodeAt(i + 1) === 45 && lang === 'sql') {
      let e = text.indexOf('\n', i)
      if (e < 0) e = n
      notes.push(text.slice(i + 2, e))
      blank(i, e)
      i = e
      continue
    }
    if (c === 60 && lang === 'markup' && text.startsWith('<!--', i)) {
      let e = text.indexOf('-->', i + 4)
      e = e < 0 ? n : e + 3
      notes.push(text.slice(i + 4, e - 3))
      blank(i, e)
      i = e
      continue
    }
    if (c === 34 || c === 39) { // " '
      const ch = text[i]!
      if ((lang === 'py' || lang === 'swift' || lang === 'kt' || lang === 'java') && text.startsWith(ch.repeat(3), i)) {
        let e = text.indexOf(ch.repeat(3), i + 3)
        e = e < 0 ? n : e + 3
        // A string that stands alone in Python says what the thing above it is for.
        ;(lang === 'py' && !'(,=[+%'.includes(last || 'x') ? notes : shown).push(text.slice(i + 3, e - 3))
        blank(i, e)
        i = e
        last = 'x'
        continue
      }
      let e = i + 1
      for (; e < n; e++) {
        const k = text.charCodeAt(e)
        if (k === 92) e++
        else if (k === c || k === 10) break
      }
      // One quote with no partner on its line: an apostrophe in markup, a lifetime in Rust.
      if (e < n && text.charCodeAt(e) === c && !(lang === 'rs' && c === 39 && e - i > 4)) {
        if (e - i > 2) shown.push(text.slice(i + 1, e))
        blank(i, e + 1)
        i = e + 1
        last = 'x'
      } else i = e >= n || text.charCodeAt(e) === 10 ? vain(i, Math.min(e, n)) : i + 1
      continue
    }
    if (c === 96 && ticks) {
      const e = template(i + 1)
      shown.push(text.slice(i + 1, e - 1))
      blank(i, e)
      i = e
      last = '('
      continue
    }
    if (depth.length) {
      if (c === 123) depth[depth.length - 1]!++
      else if (c === 125) {
        if (depth[depth.length - 1]! > 0) depth[depth.length - 1]!--
        else {
          depth.pop()
          const e = template(i + 1)
          shown.push(text.slice(i + 1, e - 1))
          blank(i, e)
          i = e
          last = 'x'
          continue
        }
      }
    }
    if ((c >= 97 && c <= 122) || (c >= 65 && c <= 90) || c === 95 || c > 127) {
      let e = i + 1
      for (; e < n; e++) {
        const k = text.charCodeAt(e)
        if (!((k >= 97 && k <= 122) || (k >= 65 && k <= 90) || (k >= 48 && k <= 57) || k === 95 || k === 36 || k > 127)) break
      }
      if (name) name(text.slice(i, e))
      last = e - i === 6 && text.startsWith('return', i) ? 'return' : 'x'
      i = e
      continue
    }
    last = text[i]!
    i++
  }
  out.push(text.slice(from))
  return { code: out.join(''), shown, notes }
}

type Rule = [RegExp, SymKind | 0]
const W = '[A-Za-z_$][\\w$]*'
const NOT_METHOD = /^(?:if|for|while|switch|catch|return|function|with|do|else|try|super|await|new|typeof|constructor|foreach|using|lock|sizeof|match|when|unless|until|elif|except|and|or|not|in|print|assert|defer|go|select|case|default|guard|repeat|init|throw|throws|fixed|unsafe|checked)$/

/** A class or an id in a style sheet. It counts when a block follows, which symbolsOf looks for. */
const SELECTOR = /(?:^|[\s,}>+~])[.#]([A-Za-z_][\w-]*)/gm

/** The name is the last group that matched. Lines keep their place, so `^` is the start of a line. No rule reaches past its line. */
const RULES: Record<string, Rule[]> = {
  js: [
    [new RegExp(`^[ \\t]*(?:export[ \\t]+)?(?:default[ \\t]+)?(?:declare[ \\t]+)?(?:async[ \\t]+)?function\\*?[ \\t]+(${W})`, 'gm'), 'function'],
    [new RegExp(`^[ \\t]*(?:export[ \\t]+)?(?:default[ \\t]+)?(?:declare[ \\t]+)?(?:abstract[ \\t]+)?class[ \\t]+(${W})`, 'gm'), 'class'],
    [new RegExp(`^[ \\t]*(?:export[ \\t]+)?(?:declare[ \\t]+)?(?:const[ \\t]+)?(?:interface|type|enum|namespace)[ \\t]+(${W})(?=[ \\t]*[<={]|[ \\t]+extends|[ \\t]*$)`, 'gm'), 'type'],
    [new RegExp(`^(?:export[ \\t]+)?(?:declare[ \\t]+)?(?:const|let|var)[ \\t]+(${W})`, 'gm'), 'value'],
    [new RegExp(`^[ \\t]+(?:const|let|var)[ \\t]+(${W})[ \\t]*(?::[^=\\n]+)?=[ \\t]*(?:async[ \\t]*)?(?:function\\b|\\([^()\\n]*\\)[ \\t]*(?::[^=\\n]+)?=>|${W}[ \\t]*=>|use(?:Callback|Memo)\\()`, 'gm'), 'method'],
    [new RegExp(`^(?: {2,4}|\\t)(?:(?:public|private|protected|static|override|async|readonly|abstract|get|set)[ \\t]+)*\\*?(#?${W})[ \\t]*(?:<[^>\\n]*>)?\\((?![^\\n]*(?:=>|\\bfunction\\b)[^\\n]*\\{[ \\t]*$)[^\\n]*\\{[ \\t]*$`, 'gm'), 'method'],
    [new RegExp(`^(?: {2,4}|\\t)(?:(?:public|private|protected|static|override|async|readonly|abstract)[ \\t]+)+(${W})[ \\t]*[(<=:?]`, 'gm'), 'method'],
    [new RegExp(`^(?: {2,4}|\\t)(${W})[ \\t]*:[ \\t]*(?:async[ \\t]*)?(?:function\\b|\\([^()\\n]*\\)[ \\t]*(?::[^=\\n]+)?=>|${W}[ \\t]*=>)`, 'gm'), 'method'],
    [new RegExp(`^(?:module[ \\t]*\\.[ \\t]*)?exports[ \\t]*\\.[ \\t]*(${W})[ \\t]*=`, 'gm'), 'value'],
  ],
  py: [
    [/^(?:async[ \t]+)?def[ \t]+(\w+)/gm, 'function'],
    [/^[ \t]*class[ \t]+(\w+)/gm, 'class'],
    [/^[ \t]+(?:async[ \t]+)?def[ \t]+(\w+)/gm, 'method'],
    [/^([A-Za-z_]\w*)[ \t]*(?::[^=\n]+)?=(?!=)/gm, 'value'],
  ],
  go: [
    [/^func[ \t]+(\w+)/gm, 'function'],
    [/^func[ \t]+\([^)\n]*\)[ \t]*(\w+)/gm, 'method'],
    [/^type[ \t]+(\w+)/gm, 'type'],
    [/^(?:var|const)[ \t]+(\w+)/gm, 'value'],
    [/^\t([A-Z]\w*)[ \t]+(?:\w+[ \t]*)?=/gm, 'value'],
  ],
  rs: [
    [/^(?:pub(?:\([^)\n]*\))?[ \t]+)?(?:(?:async|unsafe|const|extern)[ \t]+)*fn[ \t]+(\w+)/gm, 'function'],
    [/^[ \t]+(?:pub(?:\([^)\n]*\))?[ \t]+)?(?:(?:async|unsafe|const|extern)[ \t]+)*fn[ \t]+(\w+)/gm, 'method'],
    [/^[ \t]*(?:pub(?:\([^)\n]*\))?[ \t]+)?(?:unsafe[ \t]+)?(?:struct|enum|trait|union)[ \t]+(\w+)/gm, 'class'],
    [/^[ \t]*(?:pub(?:\([^)\n]*\))?[ \t]+)?(?:type|mod)[ \t]+(\w+)/gm, 'type'],
    [/^(?:pub(?:\([^)\n]*\))?[ \t]+)?(?:static|const)[ \t]+(?:mut[ \t]+)?(\w+)[ \t]*:/gm, 'value'],
    [/^[ \t]*macro_rules![ \t]*(\w+)/gm, 'function'],
  ],
  java: [
    [/^[ \t]*(?:(?:public|private|protected|static|final|abstract|sealed|open|external)[ \t]+)*(?:class|interface|enum|record|mixin|extension|@interface)[ \t]+(\w+)/gm, 'class'],
    [/^[ \t]+(?:(?:public|private|protected|static|final|abstract|synchronized|native|default|override|external)[ \t]+)+(?:<[^>\n]+>[ \t]*)?[\w<>[\],.?][\w<>[\],.? ]*[ \t]+(\w+)[ \t]*\(/gm, 'method'],
    [/^[ \t]*[\w<>[\],.?]+[ \t]+(\w+)[ \t]*\([^;\n]*\)[ \t]*(?:async[ \t]*)?(?:throws[^{\n]+)?\{[ \t]*$/gm, 'method'],
    [/^[ \t]+(?:(?:public|private|protected|static|final)[ \t]+){2,}[\w<>[\],.?]+[ \t]+(\w+)[ \t]*[=;]/gm, 'value'],
  ],
  kt: [
    [/^[ \t]*(?:\w+[ \t]+)*?(?:class|interface|object|trait)[ \t]+(\w+)/gm, 'class'],
    [/^[ \t]*(?:\w+[ \t]+)*?(?:fun|def)[ \t]+(?:<[^>\n]+>[ \t]*)?(?:[\w<>?]+\.)?(\w+)/gm, 'function'],
    [/^(?:\w+[ \t]+)*?(?:val|var)[ \t]+(\w+)/gm, 'value'],
  ],
  cs: [
    [/^[ \t]*(?:\w+[ \t]+)*?(?:class|interface|struct|enum|record)[ \t]+(\w+)/gm, 'class'],
    [/^[ \t]+(?:(?:public|private|protected|internal|static|virtual|override|abstract|async|sealed|extern|partial|new|unsafe)[ \t]+)+[\w<>[\],.?][\w<>[\],.? ]*[ \t]+(\w+)[ \t]*(?:<[^>\n]+>)?\(/gm, 'method'],
    [/^[ \t]+(?:(?:public|protected|internal|static|virtual|override|abstract|required)[ \t]+)+[\w<>[\],.?]+[ \t]+(\w+)[ \t]*(?:\{|=>|=)/gm, 'value'],
  ],
  c: [
    [/^[ \t]*(?:template[ \t]*<[^\n]*>[ \t]*)?(?:typedef[ \t]+)?(?:class|struct|union|enum(?:[ \t]+class)?|namespace)[ \t]+(?:[A-Z_]+[ \t]+)?(\w+)[^;\n]*$/gm, 'class'],
    [/^(?!(?:return|else|typedef|using|if|for|while|switch)\b)[A-Za-z_][\w:*&<>,\t ~]*?[ \t*&]((?:\w+::)*~?\w+)[ \t]*\([^;\n]*$/gm, 'function'],
    [/^[ \t]*#[ \t]*define[ \t]+(\w+)/gm, 'value'],
    [/^\}[ \t]*(\w+)[ \t]*;/gm, 'type'],
    [/^@(?:interface|implementation|protocol)[ \t]+(\w+)/gm, 'class'],
    [/^[-+][ \t]*\([^)\n]*\)[ \t]*(\w+)/gm, 'method'],
  ],
  rb: [
    [/^[ \t]*(?:class|module)[ \t]+(?:\w+::)*(\w+)/gm, 'class'],
    [/^[ \t]*def[ \t]+(?:self\.)?(\w+[?!]?)/gm, 'function'],
    [/^[ \t]*([A-Z][A-Z_\d]+)[ \t]*=/gm, 'value'],
  ],
  php: [
    [/^[ \t]*(?:(?:abstract|final|readonly)[ \t]+)*(?:class|interface|trait|enum)[ \t]+(\w+)/gm, 'class'],
    [/^[ \t]*(?:(?:public|private|protected|static|final|abstract)[ \t]+)*function[ \t]+&?(\w+)/gm, 'function'],
    [/^[ \t]*(?:(?:public|private|protected|final)[ \t]+)*const[ \t]+(?:\w+[ \t]+)?(\w+)[ \t]*=/gm, 'value'],
  ],
  swift: [
    [/^[ \t]*(?:@?\w+(?:\([^)\n]*\))?[ \t]+)*?(?:class|struct|enum|protocol|extension|actor)[ \t]+(\w+)/gm, 'class'],
    [/^[ \t]*(?:@?\w+(?:\([^)\n]*\))?[ \t]+)*?func[ \t]+(\w+)/gm, 'function'],
    [/^(?: {4}|\t)?(?:\w+(?:\([^)\n]*\))?[ \t]+)*?(?:let|var)[ \t]+(\w+)/gm, 'value'],
  ],
  css: [
    [SELECTOR, 'style'],
    [/@(?:keyframes|mixin|layer)[ \t]+([\w-]+)/gm, 'style'],
    [/^[ \t]*(--[\w-]+)[ \t]*:/gm, 'style'],
  ],
  sql: [[/\bcreate[ \t]+(?:or[ \t]+replace[ \t]+)?(?:unique[ \t]+)?(?:table|view|function|procedure|index|trigger|type)[ \t]+(?:if[ \t]+not[ \t]+exists[ \t]+)?["`[]?(?:\w+\.)?(\w+)/gim, 'class']],
  sh: [
    [/^[ \t]*function[ \t]+([\w:-]+)/gim, 'function'],
    [/^([\w-]+)[ \t]*\(\)[ \t]*\{?/gm, 'function'],
    [/^([A-Za-z][\w.-]*):(?!=)/gm, 'function'],
  ],
  other: [
    [/^[ \t]*(?:local[ \t]+)?(?:def|defp|defmodule|function|func|fn|proc|message|service|model|type|enum|interface|class|struct|module|macro|resource)[ \t]+["']?([\w.]+)/gim, 'function'],
  ],
}

const EXPORT_LIST = /^[ \t]*export[ \t]*(?:type[ \t]*)?\{/gm
/** The rules see this much of a line: what is declared stands at its start, and a pattern on a line without end takes ages. */
const LINE = 500
/** They are given a file in pieces, and no more of it once they have had this long. */
const PIECE = 16_000, RULES_MS = 1500

/** What stands between each match of `open` and the next `close`. One pass, however many never close. */
function between(text: string, open: RegExp, close: string, take: (inner: string, m: RegExpExecArray) => void): void {
  open.lastIndex = 0
  for (let m = open.exec(text); m; m = open.exec(text)) {
    const end = text.indexOf(close, open.lastIndex)
    if (end < 0) return
    take(text.slice(open.lastIndex, end), m)
    open.lastIndex = end
  }
}

/** The same lines, none longer than LINE. */
function short(text: string): string {
  let out = '', from = 0
  for (let at = 0; at < text.length; ) {
    let end = text.indexOf('\n', at)
    if (end < 0) end = text.length
    if (end - at > LINE) { out += text.slice(from, at + LINE); from = end }
    at = end + 1
  }
  return from ? out + text.slice(from) : text
}

const MAX_SYMS = 1500
/** Past this, only the start of a file is read for words: a file that long is data or generated. */
const MAX_TEXT = 1_200_000

function symbolsOf(code: string, lang: string): Sym[] {
  const rules = RULES[lang] || (lang === 'markup' ? RULES.js! : [])
  // Those of a style sheet take one pass whatever the line.
  const whole = code
  if (lang !== 'css') code = short(code)
  const pieces: number[] = [0]
  while (code.length - pieces.at(-1)! > PIECE) {
    const end = code.indexOf('\n', pieces.at(-1)! + PIECE)
    if (end < 0) break
    pieces.push(end + 1)
  }
  const until = performance.now() + RULES_MS
  const found: { at: number; n: string; k: SymKind; x?: 1 }[] = []
  const seen = new Set<string>()
  for (const [re, kind] of rules) {
    let brace = -1 // the next ; { or } of a style sheet
    for (const [i, start] of pieces.entries()) {
      if (found.length >= MAX_SYMS * 2 || performance.now() > until) break
      const piece = pieces.length > 1 ? code.slice(start, pieces[i + 1]) : code
      re.lastIndex = 0
      for (let m = re.exec(piece); m && found.length < MAX_SYMS * 2; m = re.exec(piece)) {
        if (m.index === re.lastIndex) re.lastIndex++
        const n = m[1]!
        if (n.length > 80 || (kind === 'method' && NOT_METHOD.test(n)) || n === '_') continue
        const at = start + m.index + m[0].lastIndexOf(n)
        if (re === SELECTOR) {
          for (brace = Math.max(brace, at); brace < code.length; brace++) { const c = code.charCodeAt(brace); if (c === 59 || c === 123 || c === 125) break }
          if (code.charCodeAt(brace) !== 123) continue
        }
        // A name inside a function of its own name is the same thing twice.
        const key = kind === 'style' ? n : `${n}:${at}`
        if (seen.has(key)) continue
        seen.add(key)
        const line = m[0].trimStart()
        found.push({ at, n, k: kind || 'value', x: line.startsWith('export') || line.startsWith('pub') || (lang === 'go' && /^[A-Z]/.test(n)) ? 1 : undefined })
      }
    }
  }
  found.sort((a, b) => a.at - b.at)
  const syms: Sym[] = []
  let line = 1, at = 0
  let previous = ''
  for (const f of found.slice(0, MAX_SYMS)) {
    for (let next = code.indexOf('\n', at); next >= 0 && next < f.at; next = code.indexOf('\n', at)) { line++; at = next + 1 }
    const key = `${f.n}:${line}`
    if (key === previous) continue
    previous = key
    syms.push(f.x ? { n: alone(f.n), k: f.k, l: line, x: 1 } : { n: alone(f.n), k: f.k, l: line })
  }
  if (lang === 'js' && syms.length) {
    const names = new Set<string>()
    between(whole, EXPORT_LIST, '}', (list) => { for (const part of list.split(',')) names.add(part.trim().split(/\s+/)[0]!) })
    if (names.size) for (const s of syms) if (names.has(s.n)) s.x = 1
  }
  return syms
}

/** Comments are blanked out but strings are not: a module is named in a string. */
function importsOf(text: string, lang: string): string[] {
  const out = new Set<string>()
  const all = (re: RegExp, take: (m: RegExpExecArray) => void): void => {
    re.lastIndex = 0
    for (let m = re.exec(text); m && out.size < 300; m = re.exec(text)) take(m)
  }
  switch (lang) {
    case 'js': case 'markup':
      all(/(?:\bfrom|\bimport|\brequire[ \t]*\(|\bimport[ \t]*\()[ \t]*['"]([^'"\n]{1,200})['"]/g, (m) => out.add(m[1]!))
      if (lang === 'markup') all(/<(?:script|link|img|iframe)\b[^>]{0,600}?\b(?:src|href)=["']([^"'\n]{1,200})["']/g, (m) => out.add(/^\w+:|^\/\//.test(m[1]!) ? '' : m[1]!.replace(/[?#].*$/, '').replace(/^(?![./])/, './')))
      break
    case 'css': all(/@(?:import|use|forward)[ \t]+(?:url\()?['"]?([^'")\s;]{1,200})/g, (m) => out.add(m[1]!.replace(/^(?![./@~])/, './'))); break
    case 'py':
      all(/^[ \t]*from[ \t]+([.\w]+)[ \t]+import[ \t]+(?:\(([^)]{0,3000})\)|([^\n#(][^\n#]*))/gm, (m) => {
        out.add(m[1]!)
        for (const name of (m[2] || m[3] || '').split(',').slice(0, 40)) {
          const n = name.replace(/#.*$/m, '').trim().split(/\s+/)[0]
          if (n && /^\w+$/.test(n)) out.add(m[1]!.endsWith('.') ? m[1]! + n : `${m[1]!}.${n}`)
        }
      })
      all(/^[ \t]*import[ \t]+([\w., \t]+)/gm, (m) => { for (const n of m[1]!.split(',')) out.add(n.trim().split(/\s+/)[0]!) })
      break
    case 'go':
      all(/^import[ \t]+(?:[\w.]+[ \t]+)?"([^"\n]+)"/gm, (m) => out.add(m[1]!))
      between(text, /^import[ \t]*\(/gm, ')', (list) => { for (const s of list.match(/"[^"\n]+"/g) || []) out.add(s.slice(1, -1)) })
      break
    case 'rs':
      all(/^[ \t]*(?:pub(?:\([^)\n]*\))?[ \t]+)?mod[ \t]+(\w+)[ \t]*;/gm, (m) => out.add(`mod ${m[1]!}`))
      all(/^[ \t]*(?:pub(?:\([^)\n]*\))?[ \t]+)?use[ \t]+([^;]{1,600});/gm, (m) => { for (const p of useTree(m[1]!.replace(/\s+/g, ''))) out.add(p) })
      break
    case 'java': case 'kt':
      all(/^[ \t]*import[ \t]+(?:static[ \t]+)?([\w.]+)/gm, (m) => out.add(m[1]!))
      all(/^[ \t]*(?:import|part|export)[ \t]+['"]([^'"\n]+)['"]/gm, (m) => out.add(m[1]!.replace(/^package:[^/]+\//, '').replace(/^(?![./])/, './')))
      break
    case 'c': all(/^[ \t]*#[ \t]*(?:include|import)[ \t]*[<"]([^>"\n]+)[>"]/gm, (m) => out.add(m[1]!)); break
    case 'rb': all(/^[ \t]*(require|require_relative|load)[ \t(]+['"]([^'"\n]+)['"]/gm, (m) => out.add(m[1] === 'require_relative' ? './' + m[2]! : m[2]!)); break
    case 'php':
      all(/^[ \t]*use[ \t]+(?:function[ \t]+|const[ \t]+)?\\?([\w\\]+)/gm, (m) => out.add(m[1]!))
      all(/\b(?:require|include)(?:_once)?\b[^'"\n;]{0,200}['"]([^'"\n]+)['"]/g, (m) => out.add('./' + m[1]!.replace(/^\//, '')))
      break
  }
  out.delete('')
  return [...out].map(alone)
}

/** a::{b, c::{d, e}} -> a::b, a::c::d, a::c::e */
function useTree(s: string, depth = 0): string[] {
  const open = s.indexOf('{')
  if (open < 0 || depth > 4) return [s.replace(/as\w+$/, '')]
  const head = s.slice(0, open)
  const out: string[] = []
  let level = 0, from = open + 1
  for (let i = open + 1; i < s.length && out.length < 60; i++) {
    const c = s[i]
    if (c === '{') level++
    else if (c === '}' && level-- === 0) { if (i > from) out.push(...useTree(s.slice(from, i), depth + 1)); break }
    else if (c === ',' && level === 0) { if (i > from) out.push(...useTree(s.slice(from, i), depth + 1)); from = i + 1 }
  }
  return out.map((p) => head + p)
}

/** Text between tags, and the attributes a person sees or hears. */
const JSX_TEXT = />([^<>{}=;]{2,200})(?=[<{])/g
const WORD = /[A-Za-z_$][\w$]*/g
const WORD_ANY = /[\p{L}_$][\p{L}\p{N}_$]*/gu
/** Letters beyond a to z. Curly quotes, dashes, arrows and emoji are none, and are in many files. */
const LETTERS = /[\u00AA\u00B5\u00BA\u00C0-\u1FFF\u2C00-\uD7FF\uF900-\uFDFF]/
/** Counts of the file being read, four to a word, used again for the next one. */
let byWord = new Int32Array(4 * 200_000)
const roomFor = (a: Int32Array<ArrayBuffer>, at: number): Int32Array<ArrayBuffer> => {
  if (at + 4 <= a.length) return a
  const more = new Int32Array(Math.max(a.length * 2, at + 4))
  more.set(a)
  return more
}

/** The words of a heading, without its marks. Empty for any other row, and for one too long to be one. */
function headingOf(row: string): string {
  const mark = row.startsWith('#') ? /^#{1,4}(?=\s)/.exec(row) : null
  if (!mark) return ''
  const said = row.slice(mark[0].length).trim()
  let end = said.length
  while (end > 0 && said.charCodeAt(end - 1) === 35) end--
  const h = said.slice(0, end).trimEnd() || said.slice(0, 1)
  return h.length <= 120 ? h : ''
}

/** Reads a file. `text` has no byte order mark problem: a mark is no letter, so it falls away. */
export function scan(file: string, text: string, lex: Lexicon): Facts {
  const lang = langOf(file) || 'text'
  if (text.length > MAX_TEXT) text = text.slice(0, MAX_TEXT)
  text = hush(text, BARE.has(lang))
  let lines = 1
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) lines++
  const len: Facts['len'] = [0, 0, 0, 0]
  const plain = !LETTERS.test(text)
  // The same few names make up most of a file: each is counted first and cut into words once.
  const names = [new Map<string, number>(), new Map<string, number>(), new Map<string, number>(), new Map<string, number>()] as const
  const add = (name: string, field: 0 | 1 | 2 | 3): void => void names[field].set(name, (names[field].get(name) || 0) + 1)
  const words = (s: string, field: 1 | 2 | 3): void => {
    const tally = names[field]
    for (const w of s.match(plain ? WORD : WORD_ANY) || []) tally.set(w, (tally.get(w) || 0) + 1)
  }
  let syms: Sym[] = []
  let imports: string[] = []
  if (lang === 'md' || lang === 'text') {
    // A page of notes: its headings are what it is about.
    let line = 0
    let fence = false
    for (const row of text.split('\n', 20_000)) {
      line++
      if (/^\s*(?:```|~~~)/.test(row)) { fence = !fence; continue }
      const h = !fence && lang === 'md' && syms.length < 400 ? headingOf(row) : ''
      if (h) {
        syms.push({ n: alone(h), k: 'heading', l: line })
        for (const w of h.match(WORD_ANY) || []) add(w, SYM)
      } else words(row, fence ? USE : NOTE)
    }
  } else if (lang === 'data') {
    words(text.length > 200_000 ? text.slice(0, 200_000) : text, SHOWN)
  } else {
    const used = names[USE]
    const c = cut(text, lang, (n) => used.set(n, (used.get(n) || 0) + 1))
    // Only a program's own part of a page is searched for names.
    let program = c.code
    if (lang === 'markup') {
      program = c.code.replace(/[^\n]/g, ' ')
      const parts: string[] = []
      let had = 0
      for (let at = c.code.indexOf('<script'); at >= 0; at = c.code.indexOf('<script', had)) {
        const from = c.code.indexOf('>', at) + 1
        const to = from ? c.code.indexOf('</script', from) : -1
        if (to < 0) break
        parts.push(program.slice(had, from), c.code.slice(from, to))
        had = to
      }
      program = parts.join('') + program.slice(had)
      for (const m of text.matchAll(/\bid=["']([\w-]{2,60})["']/g)) c.shown.push(m[1]!)
    }
    syms = symbolsOf(program, lang)
    imports = importsOf(text, lang)
    for (const s of syms) add(s.n, SYM)
    if (lang === 'js' || lang === 'markup') for (const m of c.code.matchAll(JSX_TEXT)) if (/[A-Za-z]{2}/.test(m[1]!)) words(m[1]!, SHOWN)
    for (const s of c.shown) if (s.length < 4000 && !/^[A-Za-z0-9+/=_-]{60,}$/.test(s) && !packed(s)) words(s, SHOWN)
    for (const s of c.notes) words(hush(s, true), NOTE)
  }
  const found: number[] = []
  for (const field of [SYM, USE, SHOWN, NOTE] as const) {
    for (const [name, by] of names[field]) {
      if (field === USE && isSyntax(name)) continue
      for (const id of lex.of(name)) {
        const at = id * 4
        byWord = roomFor(byWord, at)
        if (!(byWord[at] || byWord[at + 1] || byWord[at + 2] || byWord[at + 3])) found.push(id)
        byWord[at + field]! += by
        len[field] += by
      }
    }
  }
  const post = new Int32Array(found.length * 2)
  for (let i = 0; i < found.length; i++) {
    const at = found[i]! * 4
    post[i * 2] = found[i]!
    post[i * 2 + 1] = squeeze(byWord[at]!, byWord[at + 1]!, byWord[at + 2]!, byWord[at + 3]!)
    byWord.fill(0, at, at + 4)
  }
  return { lang, lines, syms, imports, post, len }
}
