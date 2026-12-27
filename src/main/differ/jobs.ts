// What the thread for differences can do. Everything here only reads what it is handed.
import { sheetsOf, word } from '../docs/office'
import { Zip } from '../docs/zip'
import { blocksOf, type Block } from '../../shared/differ/blocks'
import { compare, restless } from '../../shared/differ/compare'
import { table, words, type View } from '../../shared/differ/shown'
import { gridOf, type Grid } from '../../shared/differ/table'
import type { Snap } from '../../shared/differ/snap'
import type { Thing } from '../../shared/differ/things'

/** Kinds that are read here. A note in Markdown is compared as the window draws it. */
export const READ = /\.(?:txt|docx|docm|csv|tsv|xlsx|xlsm)$/i

export function grids(name: string, b: Buffer): Grid[] {
  if (/\.xls[xm]$/i.test(name)) return sheetsOf(new Zip(b)).map((s) => ({ name: s.name, rows: s.rows.map((r) => r.cells), n: s.rows.map((r) => r.n), calc: new Set(s.rows.flatMap((r, i) => (r.calc || []).map((c) => `${i},${c}`))) }))
  return [gridOf(b.toString('utf8'))]
}
export function blocks(name: string, b: Buffer): Block[] {
  if (!/\.doc[xm]$/i.test(name)) return blocksOf(b.toString('utf8'))
  const out: Block[] = []
  word(b, (x) => out.push(x))
  return out
}

export const jobs = {
  file: (name: string, then: Uint8Array, now: Uint8Array): { things: Thing[]; view: View } => {
    const [a, b] = [then, now].map((x) => Buffer.from(x.buffer, x.byteOffset, x.byteLength))
    return /\.(?:csv|tsv|xls[xm])$/i.test(name) ? table(grids(name, a), grids(name, b)) : words(blocks(name, a), blocks(name, b))
  },
  page: (then: [Snap, Snap], now: [Snap, Snap]): { things: Thing[] } => ({ things: compare(then[0], now[0], { then: restless(then[0], then[1]), now: restless(now[0], now[1]) }) }),
}
export type Jobs = typeof jobs
