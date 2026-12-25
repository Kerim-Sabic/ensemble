// The answer to find_code: the lines that matter from several files at once, with their numbers, or what a file or a
// name is tied to. Text comes from the files as they are now.
import type { Sym } from './scan'
import type { Asked, CodeIndex } from './rank'
import { isSyntax } from './words'

/** About 6,000 tokens. */
export const FIND_MAX = 22_000
const LINE_MAX = 220

const KEYED = /((?:api[_-]?key|secret|token|passw(?:or)?d|private[_-]?key|client[_-]?secret|access[_-]?key)\w*["']?\s*[:=]\s*["'`])([^"'`\s]{12,})/gi
const KEYS = /\b(?:sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|AKIA[0-9A-Z]{12,}|AIza[\w-]{20,}|xox[abprs]-[\w-]{10,}|eyJ[\w-]{16,}\.[\w-]{10,}\.[\w-]+)/g
/** A key somebody left in the code is not handed on. */
export const unkeyed = (s: string): string => s.replace(KEYED, '$1[hidden]').replace(KEYS, '[hidden]').replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----.*/, '[hidden]')

const NAME = /[\p{L}_$][\p{L}\p{N}_$]*/gu

interface Stretch { from: number; to: number; score: number; name?: string }

/** The stretches of a file that hold the most of what was asked, best first. */
export function stretches(rows: string[], syms: Sym[], weights: Map<number, number>, index: CodeIndex, asked: Asked, at: number[] = [], most = 3): Stretch[] {
  const span = 22
  const per: number[][] = rows.map((row) => {
    if (row.length > 2000) row = row.slice(0, 2000)
    const ids = new Set<number>()
    for (const w of row.match(NAME) || []) if (!isSyntax(w)) for (const id of index.lex.of(w)) if (weights.has(id)) ids.add(id)
    return [...ids]
  })
  // The best mark each line can get: every word asked for counts once in the lines around it, and a second time a little.
  const seen = new Map<number, number>()
  let sum = 0
  const gain = new Float64Array(rows.length)
  for (let l = 0; l < rows.length; l++) {
    for (const id of per[l]!) { const n = seen.get(id) || 0; sum += weights.get(id)! / (1 + n * 3); seen.set(id, n + 1) }
    if (l >= span) for (const id of per[l - span]!) { const n = seen.get(id)! - 1; sum -= weights.get(id)! / (1 + n * 3); seen.set(id, n) }
    gain[Math.max(0, l - span + 1)] = sum
  }
  const names = new Set(asked.names)
  const starts = syms.filter((s) => s.k !== 'value' || s.x)
  for (const s of syms) {
    let by = names.has(s.n) ? 14 : 0
    for (const id of index.lex.of(s.n)) by += (weights.get(id) || 0) * 0.8
    if (by) { const l = Math.min(rows.length - 1, s.l - 1); gain[l] = Math.max(gain[l]!, 0) + by }
  }
  const out: Stretch[] = at.map((l) => ({ from: Math.max(0, l - 12), to: Math.min(rows.length, l + 10), score: 100 }))
  const order = [...gain.keys()].filter((l) => gain[l]! > 0).sort((a, b) => gain[b]! - gain[a]! || a - b)
  const top = order.length ? gain[order[0]!]! : 0
  for (const l of order) {
    if (out.length >= most || gain[l]! < top * 0.45) break
    // From the start of the function it stands in, when that is near.
    let from = l
    const own = starts.filter((s) => s.l - 1 <= l + 2 && s.l - 1 >= l - 14).pop()
    if (own) from = Math.min(l, own.l - 1)
    while (from > 0 && /^\s*(?:\/\/|\*|\/\*|#(?!include|define|if)|@\w)/.test(rows[from - 1]!) && l - from < 8) from--
    while (from < l && !rows[from]!.trim()) from++
    let to = Math.min(rows.length, Math.max(l + span, from + 12))
    while (to > from + 1 && !rows[to - 1]!.trim()) to--
    if (out.some((s) => from < s.to + 3 && to > s.from - 3)) continue
    out.push({ from, to, score: gain[l]!, name: (own || starts.filter((s) => s.l - 1 <= l).pop())?.n })
  }
  return out
}

const numbered = (rows: string[], from: number, to: number): string =>
  rows.slice(from, to).map((r, i) => `${from + i + 1}\t${unkeyed(r.length > LINE_MAX ? r.slice(0, LINE_MAX) + '…' : r)}`).join('\n')

export type ReadText = (path: string) => string | null

export function answer(index: CodeIndex, text: ReadText, question: string, budget = FIND_MAX): string {
  const a = index.ask(question, { places: 8, near: 6 })
  if (!a.places.length) return 'Nothing in this folder matches that. Try the names or words the code itself would use, or a part of a file name.'
  const weights = index.weigh(a.asked)
  const out: string[] = []
  let left = Math.min(budget, FIND_MAX) - 600
  const best = a.places[0]!.score
  const shown: string[] = []
  for (const [n, p] of a.places.entries()) {
    if (left < 500 || (n > 2 && p.score < best * 0.3)) break
    const body = text(p.path)
    if (body === null) continue
    const rows = body.split(/\r?\n/)
    const parts: string[] = []
    // The first files get the most room, and no file more than a third of it.
    let room = Math.min(left, n < 2 ? budget / 3 : budget / 6)
    for (const s of stretches(rows, index.facts(p.path)?.syms || [], weights, index, a.asked, p.at, n < 2 ? 3 : n < 5 ? 2 : 1)) {
      const block = `${p.path}:${s.from + 1}-${s.to}${s.name ? ` (${s.name})` : ''}\n${numbered(rows, s.from, s.to)}`
      if (block.length > room) continue
      parts.push(block)
      room -= block.length
      left -= block.length
    }
    if (parts.length) { out.push(parts.join('\n…\n')); shown.push(p.path) }
  }
  const more = [...a.places, ...a.near].map((p) => p.path).filter((p) => !shown.includes(p))
  return `${out.join('\n\n')}${more.length ? `\n\nAlso worth a look: ${more.slice(0, 8).join(', ')}` : ''}\n\nLines are as they are on disk now.${a.sure < 0.4 ? ' The match is weak: check it before you build on it.' : ''}`
}

/** What a file or a name is tied to: where it is, who uses it, what it uses, the tests that cover it. */
export function about(index: CodeIndex, text: ReadText, what: string, budget = FIND_MAX): string {
  const asked = what.trim().replace(/^[`'"]|[`'"]$/g, '').replace(/\(\)$/, '').replace(/\\/g, '/').replace(/^\.\//, '')
  const files = index.has(asked) ? [asked] : /[./]/.test(asked) ? index.paths().filter((p) => p.toLowerCase().endsWith('/' + asked.toLowerCase())) : []
  if (files.length > 1) return `Several files are called that: ${files.slice(0, 12).join(', ')}. Ask again with the whole path.`
  const file = files[0]
  const out: string[] = []
  const list = (label: string, all: string[], most = 40): void => { if (all.length) out.push(`${label} (${all.length}): ${all.slice(0, most).join(', ')}${all.length > most ? ', …' : ''}`) }
  if (file) {
    const f = index.facts(file)!
    out.push(`${file}, ${f.lines} lines`)
    const outer = f.syms.filter((s) => s.x), rest = f.syms.filter((s) => !s.x)
    list('Exports', outer.map((s) => `${s.n}:${s.l}`), 60)
    list('Declares', rest.map((s) => `${s.n}:${s.l}`), outer.length ? 60 : 120)
    list('Uses', index.uses(file))
    list('Used by', index.usedBy(file), 60)
    list('Tests that cover it', index.testsOf(file), 12)
    list('Often changed together with it', index.together(file).filter((t) => t.share > 0.08).map((t) => t.path), 8)
    return out.join('\n').slice(0, budget)
  }
  const name = asked.split(/\.|::|#|->/).pop()!
  const at = index.declaring(name)
  const users = index.mentioning(name)
  if (!at.length && !users.length) return `Nothing in this folder is called "${asked.slice(0, 80)}". Ask a question in words instead, or give a file name.`
  let left = budget
  const add = (s: string): boolean => { if (s.length > left) return false; out.push(s); left -= s.length + 1; return true }
  for (const d of at.slice(0, 4)) {
    const rows = text(d.path)?.split(/\r?\n/)
    if (!rows) continue
    const next = index.facts(d.path)!.syms.find((s) => s.l > d.sym.l && s.k === d.sym.k)?.l ?? rows.length + 1
    add(`Declared in ${d.path}:${d.sym.l} (${d.sym.k})\n${numbered(rows, d.sym.l - 1, Math.min(rows.length, d.sym.l - 1 + (at.length > 1 ? 12 : 40), next - 1))}`)
  }
  if (at.length > 4) add(`Also declared in ${at.slice(4, 20).map((d) => `${d.path}:${d.sym.l}`).join(', ')}`)
  const word = new RegExp(`(?<![\\p{L}\\p{N}_$])${name.replace(/[$.*+?^{}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_$])`, 'u')
  const uses: string[] = []
  let total = 0
  for (const p of users.slice(0, 120)) {
    const rows = text(p)?.split(/\r?\n/) || []
    const hits: string[] = []
    for (let l = 0; l < rows.length; l++) {
      if (!word.test(rows[l]!) || at.some((d) => d.path === p && d.sym.l === l + 1)) continue
      total++
      if (hits.length < 6) hits.push(`${l + 1}\t${unkeyed(rows[l]!.trim().slice(0, 160))}`)
    }
    if (hits.length) uses.push(`${p}\n${hits.join('\n')}`)
  }
  if (uses.length) {
    add(`\nUsed on ${total} lines in ${uses.length} files:`)
    let shown = 0
    for (const u of uses) { if (!add(u)) break; shown++ }
    if (shown < uses.length) out.push(`… and in ${uses.length - shown} more files`)
  }
  const tests = [...new Set(at.slice(0, 3).flatMap((d) => index.testsOf(d.path).slice(0, 5)))]
  if (tests.length) out.push(`\nTests that cover ${at.length > 1 ? 'those files' : 'that file'}: ${tests.join(', ')}`)
  return out.join('\n')
}
