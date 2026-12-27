/**
 * Just enough of TOML to see what Grok's config.toml says about `claude_compat`, and to change that one line without
 * touching the rest: where each table and each value begins and ends. Anything it cannot follow is null, and then
 * nothing is written.
 */
interface Said {
  /** `[a.b]`, `[[a.b]]` or `a.b = …` */
  kind: 'table' | 'list' | 'value'
  key: string[]
  start: number
  /** A table: the end of its line. A value: where it stops, before a note behind it. */
  end: number
  value: string
}

const NAMED: Record<string, string> = { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', '"': '"', '\\': '\\', e: '\u001b' }

function read(text: string): Said[] | null {
  let at = text.startsWith('\ufeff') ? 1 : 0
  const fail = (): never => { throw new Error('not followed') }
  const take = (what: RegExp): string | undefined => {
    what.lastIndex = at
    const m = what.exec(text)
    if (m) at += m[0].length
    return m?.[0]
  }
  const blank = (): void => { take(/[ \t]*/y) }
  /** To the end of the line, which holds nothing more than a note. */
  const line = (): void => { if (take(/[ \t]*(?:#[^\r\n]*)?(?:\r?\n|$)/y) === undefined) fail() }
  const string = (): string => {
    if (take(/"""/y)) return take(/(?:[^"\\]|\\[\s\S]|"{1,2}(?!"))*"{3,5}/y) ?? fail()
    if (take(/'''/y)) return take(/(?:[^']|'{1,2}(?!'))*'{3,5}/y) ?? fail()
    const got = take(/"(?:[^"\\\r\n]|\\[^\r\n])*"|'[^'\r\n]*'/y) ?? fail()
    if (got[0] === "'") return got.slice(1, -1)
    return got.slice(1, -1).replace(/\\(?:u([0-9a-f]{4})|U([0-9a-f]{8})|x([0-9a-f]{2})|(.))/gi, (_m, u, U, x, c) => {
      const code = parseInt(u || U || x || '', 16)
      return c ? NAMED[c] ?? fail() : code <= 0x10ffff ? String.fromCodePoint(code) : fail()
    })
  }
  const key = (): string[] => {
    const parts: string[] = []
    do {
      blank()
      parts.push(take(/[\w-]+/y) ?? (/["']/.test(text[at] || '') && !/^(?:"""|''')/.test(text.slice(at, at + 3)) ? string() : fail()))
      blank()
    } while (take(/\./y))
    return parts
  }
  const value = (deep = 0): void => {
    if (deep > 60) fail()
    const c = text[at]
    if (c === '"' || c === "'") string()
    else if (c === '[' || c === '{') {
      const end = c === '[' ? ']' : '}'
      const gap = (): void => { take(/(?:\s|#[^\r\n]*)*/y) }
      at++
      for (gap(); text[at] !== end; gap()) {
        if (c === '{') { key(); if (!take(/=/y)) fail(); blank() }
        value(deep + 1)
        gap()
        if (!take(/,/y) && text[at] !== end) fail()
      }
      at++
    } else if (!take(/(?:true|false|[+-]?(?:inf|nan)|[+-]?\d[\w+.:-]*(?: \d\d:\d\d[\w+.:-]*)?)(?![\w+.:-])/y)) fail()
  }
  const all: Said[] = []
  try {
    while (at < text.length) {
      if (take(/[ \t]*(?:#[^\r\n]*)?(?:\r?\n|$)/y)) continue
      blank()
      const start = at
      const open = take(/\[\[?/y)
      const name = key()
      if (open) {
        if (!(open === '[' ? take(/\]/y) : take(/\]\]/y))) fail()
        line()
        all.push({ kind: open === '[' ? 'table' : 'list', key: name, start, end: at, value: '' })
        continue
      }
      if (!take(/=/y)) fail()
      blank()
      const from = at
      value()
      const end = at
      line()
      all.push({ kind: 'value', key: name, start, end, value: text.slice(from, end) })
    }
  } catch {
    return null
  }
  return all
}

/** Where the mark stands. Null: the file cannot be followed, or says it in a way that cannot be put right by one line. */
function find(text: string): { all: Said[]; table?: Said; mark?: Said } | null {
  const all = read(text)
  if (!all) return null
  let table: Said | undefined, mark: Said | undefined, inside = ''
  for (const s of all) {
    if (s.kind !== 'value') {
      inside = s.key.join('\0')
      if (s.key[0] !== 'claude_compat') continue
      if (s.kind === 'list' || s.key[1] === 'imported' || (s.key.length === 1 && table)) return null
      if (s.key.length === 1) table = s
    } else if (!inside && s.key[0] === 'claude_compat') return null
    else if (table && inside === 'claude_compat' && s.key[0] === 'imported') {
      if (mark || s.key.length > 1) return null
      mark = s
    }
  }
  return { all, table, mark }
}

/**
 * The mark in Grok's config.toml after which it leaves Claude's settings alone. Without it Grok takes over the permission
 * rules and the "never ask" mode of ~/.claude/settings.json, whatever a session is told (its permission-rules/resolution.rs).
 * Null: the file says something about it that cannot be put right here, or cannot be followed. It is then left as it is.
 */
export function markApart(text: string): string | null {
  const was = find(text)
  if (!was) return null
  if (was.mark?.value === 'true') return text
  const nl = text.includes('\r\n') ? '\r\n' : '\n'
  const cut = (from: number, to: number, put: string): string => text.slice(0, from) + put + text.slice(to)
  const next = was.mark ? cut(was.mark.start, was.mark.end, 'imported = true')
    : was.table ? cut(was.table.end, was.table.end, `${/\n$/.test(text.slice(0, was.table.end)) ? '' : nl}imported = true${nl}`)
      : text.replace(/\s*$/, text.trim() ? nl + nl : '') + `[claude_compat]${nl}imported = true${nl}`
  // Read once more: the mark is there, and everything else says what it said.
  const now = find(next)
  const rest = (f: { all: Said[]; table?: Said; mark?: Said }): string => JSON.stringify(f.all.filter((s) => s !== f.mark && s !== f.table).map((s) => [s.kind, s.key, s.value]))
  return now?.mark?.value === 'true' && rest(now) === rest(was) ? next : null
}
