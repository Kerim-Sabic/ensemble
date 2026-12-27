// What an agent's step says about the lines it wrote, for the book of reasons (book.ts).
import type { Evidence } from '../undo/steps'
import type { StepIn } from './book'

const words = (v: unknown): string[] => (typeof v === 'string' && v && v.length < 200_000 ? [v] : [])

/** The files a step was seen to change, with the words it put in where it names them. */
export function filesOf(input: unknown, saw: Evidence): StepIn['files'] {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const said = [...words(i.new_string), ...(Array.isArray(i.edits) ? i.edits : []).flatMap((e) => words((e as { new_string?: unknown } | null)?.new_string)), ...(Array.isArray(i.changes) ? i.changes : []).flatMap((e) => words((e as { new?: unknown } | null)?.new))]
  return saw.seen.map((s) => ({ path: s.path, from: s.from, to: s.to, sure: s.sure, ...(said.length ? { words: said } : {}) }))
}
