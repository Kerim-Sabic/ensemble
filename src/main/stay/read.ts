// Results and sources as text.
import fs from 'node:fs'
import path from 'node:path'
import { filesUnder } from '../buttons/same'
import { tablesIn } from './look'

/** A result as text. The cells of a table stand apart, or 4.20,3.10 would be one number. */
export function read(f: string): string {
  if (/\.(?:csv|tsv)$/i.test(f)) return tablesIn(f).flatMap((t) => [t.head, ...t.rows]).map((r) => r.join(' | ')).join('\n')
  return /\.(?:html?|md|txt|json|xml|svg)$/i.test(f) ? fs.readFileSync(f, 'utf8') : ''
}
/** Every file of the sources, for looking inside. */
export const filesOf = (inputs: Record<string, string>): string[] => Object.values(inputs).flatMap((p) => (fs.statSync(p).isDirectory() ? filesUnder(p).map((f) => path.join(p, f)) : [p]))
