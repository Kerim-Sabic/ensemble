// What is different between two moments (src/shared/differ, src/main/differ): what a reader sees, and nothing else.
import fs from 'node:fs'
import path from 'node:path'
import { blocksOf, snapOf, type Block } from '../../src/shared/differ/blocks'
import { compare, restless } from '../../src/shared/differ/compare'
import type { Atom, Snap } from '../../src/shared/differ/snap'
import { table, words, newWords } from '../../src/shared/differ/shown'
import { gridOf, headOf, tables, worth } from '../../src/shared/differ/table'
import { countLine, howWords, type Thing } from '../../src/shared/differ/things'
import { jobs } from '../../src/main/differ/jobs'
import type { Ctx } from './ctx'

const said = (l: Thing[]): string => l.map((t) => `${t.how.join('+')}${t.of ? ` ${t.of}` : ''} x${t.places.length}`).join('; ')
const csv = (rows: (string | number)[][], sep = ','): string => rows.map((r) => r.join(sep)).join('\n') + '\n'
const LOOK = '#111111|16|400|||sans||'
const page = (list: [string, string, string?][]): Snap => ({ w: 800, h: 600, parts: [], atoms: list.map(([p, s, c], i): Atom => ({ k: 't', p, s, x: 0, y: i * 20, w: 100, h: 18, n: 'p.', c: [[s.length, c || LOOK]] })) })

export default async function differ10(c: Ctx): Promise<void> {
  let n = 0
  const eq = (got: unknown, want: unknown, name = String(want) || 'nothing is said'): void => c.same(`differ10 ${++n}: ${name}`, got, want)
  const yes = (ok: unknown, name: string): void => c.check(`differ10 ${++n}: ${name}`, ok)
  // ----- tables -----
  const head = ['Id', 'Name', 'Stock', 'Price'], rows = Array.from({ length: 30 }, (_, i) => [`A-${i + 1}`, `Part ${i * 7}`, (i * 13) % 40, 10 + i])
  const all = [head, ...rows], of = (r: (string | number)[][], sep?: string): Thing[] => tables([gridOf(csv(all))], [gridOf(csv(r, sep))])
  eq(said(of(all)), '')
  eq(said(tables([gridOf(csv(all))], [gridOf('\ufeff' + csv(all, ';').replace(/\n/g, '\r\n').replace(/Part 7;/, '"Part 7";'))])), '', 'written differently, read the same')
  eq(said(of(all.map((r) => [r[0], r[1], r[3]]))), 'gone column x1')
  eq(said(of([head, ...[...rows].sort((a, b) => Number(a[2]) - Number(b[2]))])), 'moved order x1')
  eq(said(of([head, rows[20], ...rows.slice(0, 20), ...rows.slice(21)])), 'moved row x1')
  eq(said(of([head, ...rows.slice(0, 5), ...rows.slice(8)])), 'gone row x3', 'three rows beside each other are one thing')
  eq(said(of([['Id', 'Name', 'In stock', 'Price'], ...rows])), 'reads column x1')
  eq(said(of([head, ...rows.map((r) => [r[0], r[1], r[2], (Number(r[3]) * 1.1).toFixed(2)])])), 'reads column x1')
  const more = [...all, ['', 'Total', '', rows.reduce((n, r) => n + Number(r[3]), 0)]], up = more.map((r, i) => (i === 4 ? [r[0], r[1], r[2], 90] : i === more.length - 1 ? [...r.slice(0, 3), Number(r[3]) - Number(more[4][3]) + 90] : r))
  const t = tables([gridOf(csv(more))], [gridOf(csv(up))])
  eq(said(t), 'reads cell x2', 'the total follows from the price')
  eq(['1.200,50', '1,200.50', '-3 %', '€ 12', 'A-3', '1,200'].map(worth), [1200.5, 1200.5, -3, 12, null, 1200], 'figures however they are written')
  const v = table([gridOf(csv(all))], [gridOf(csv([head, ...rows.slice(0, 4), ...rows.slice(5)]))]).view
  yes(v.kind === 'table' && v.sheets[0].rows[5].m?.how === 'gone' && v.sheets[0].rows[5].c[0].s === 'A-5', 'what is gone still stands where it was')
  const long = (now: boolean): string => csv([head, ...Array.from({ length: 10_000 }, (_, i) => [`A-${i}`, `Part ${i % 700}`, i % 90, now && i === 6_000 ? 1 : i % 300])])
  const t0 = performance.now(), big = table([gridOf(long(false))], [gridOf(long(true))])
  eq(said(big.things), 'reads cell x1')
  yes(big.view.kind === 'table' && big.view.sheets[0].rows.length < 20 && big.view.sheets[0].rows.some((r) => (r.skip || 0) > 3_000), 'a long table is folded')
  yes(performance.now() - t0 < 4_000, 'ten thousand rows are quick')

  // ----- documents -----
  const text = 'OVEN CARE\n\nLet the oven cool completely, which takes about two hours. Wipe the stone\nwith a damp cloth and never use soap on it, because it soaks it up.\n\n- Keep it dry\n- Keep it clean\n- Call us when the door sticks\n\nThe guarantee is two years.\n\nWrite to the workshop.'
  const doc = (a: string, b: string): Thing[] => words(blocksOf(a), blocksOf(b)).things
  eq(said(doc(text, text.replace('stone\nwith', 'stone with').replace('soap on it, because', 'soap\non it, because'))), '', 'the same words, broken elsewhere')
  eq(said(doc(text, text.replace('two years', 'three years').replace('- Keep it clean\n', ''))), 'gone x1; reads x1')
  eq(said(doc(text, text.replace('- Keep it dry\n- Keep it clean\n- Call us when the door sticks', '- Call us when the door sticks\n- Keep it dry\n- Keep it clean'))), 'moved x1')
  const row = (...cells: string[]): Block => ({ k: 'row', s: cells.join(' | '), cells, of: -1 })
  const sheet = [row('Work', 'Date', 'Cost'), row('Survey', '2 February', '80'), row('Boiler', '9 February', '900'), row('Paint', '12 February', '120')]
  eq(said(words(sheet, sheet.map((r) => row(...r.cells!.slice(0, 2)))).things), 'gone x4', 'a column is one thing')
  eq(said(words(sheet, [...sheet.slice(0, 2), ...sheet.slice(3)]).things), 'gone x1')
  const w = words(blocksOf(text), blocksOf(text.replace('two years', 'three years'))).view
  yes(w.kind === 'words' && w.blocks.some((b) => b.m?.was === 'The guarantee is two years.' && b.bits?.length === 1 && b.s.slice(...b.bits[0]) === 'three'), 'the word that is another stands out')
  eq(newWords('one two', 'something else entirely'), [], 'another text altogether: no word stands out')
  eq(jobs.file('a.txt', Buffer.from('one'), Buffer.from('one')).things.length, 0)

  // ----- pages -----
  const a = page([['1', 'Menu'], ['2.1', 'Bread'], ['2.2', 'Soup'], ['2.3', 'Cake'], ['3', 'Open from 7']])
  eq(said(compare(a, a)), '')
  eq(said(compare(a, page([['1', 'Menu'], ['2.1', 'Bread'], ['2.2', 'Soup'], ['2.3', 'Tea'], ['2.4', 'Cake'], ['3', 'Open from 7']]))), 'new x1', 'a list with one more is one change')
  eq(said(compare(a, page([['1', 'Menu'], ['2.1', 'Cake'], ['2.2', 'Bread'], ['2.3', 'Soup'], ['3', 'Open from 7']]))), 'moved x1', 'moved, not gone and new')
  eq(said(compare(a, page([['1', 'Menu', LOOK.replace('#111111', '#aa0000').replace('16', '24')], ['2.1', 'Bread'], ['2.2', 'Soup'], ['2.3', 'Cake'], ['3', 'Open from 8']]))), 'colour+size x1; reads x1')
  // A clock is not even like itself: it is nobody's change.
  const at = (time: string, last: string): Snap => page([['1', time], ['2', last]])
  const off = { then: restless(at('12:00', 'Hello'), at('12:01', 'Hello')), now: restless(at('12:02', 'Good day'), at('12:03', 'Good day')) }
  eq(said(compare(at('12:00', 'Hello'), at('12:02', 'Good day'), off)), 'reads x1')
  // Equal words on both sides of a new row: the whole row is new, not the end of one and the start of the next.
  const r = (n: number, ...c: string[]): [string, string][] => c.map((s, i) => [`1.${n}.${i + 1}`, s])
  eq(said(compare(page([...r(1, 'Notes', 'Yes'), ...r(2, 'Audit', 'Yes'), ...r(3, 'Help', 'Email')]), page([...r(1, 'Notes', 'Yes'), ...r(2, 'Audit', 'Yes'), ...r(3, 'Sign-on', 'Yes'), ...r(4, 'Help', 'Email')]))), 'new x1')
  // A row goes while a column comes: no cell of the old row is taken for one of the new column.
  const td = (l: [string, string][]): Snap => { const s = page(l); for (const x of s.atoms) x.n = 'td.'; return s }
  eq(said(compare(td([...r(1, 'Friday', '07:30 – 14:00'), ...r(2, 'Saturday', '09:00 – 13:00', 'closed')]), td(r(1, 'Friday', '07:30 – 14:00', 'until 13:00')))), 'new x1; gone x1')
  const marks = (x: string): string => csv([['Name', 'Voice', '12 Jan', '26 Jan'], ['Moen', 'Alto', 'present', 'present'], ['Lind', 'Bass', x, 'present']])
  const day = tables([gridOf(marks('absent'))], [gridOf(marks('excused'))])
  eq([said(day), day[0].places[0].row?.now, headOf(gridOf(marks('a')))], ['reads cell x1', 2, 0], 'days over the columns are their names')
  eq(snapOf([]).atoms.length, 0)

  eq(countLine(1), '1 thing changed')
  eq(countLine(4), '4 things changed')
  eq(howWords(['colour', 'size']), 'Colour and size')

  // ----- where it is held -----
  const root = path.resolve('.'), src = (f: string): string => fs.readFileSync(path.join(root, f), 'utf8')
  yes(/'differ-worker': resolve\('src\/main\/differ\/worker\.ts'\)/.test(src('electron.vite.config.ts')), 'the thread is built')
  yes(/import\('\.\/differ'\)/.test(src('src/main/index.ts')), 'loaded with the first question, not at the start')
  yes(/lazy\(\(\) => import\('\.\.\/differ\/Stage'\)/.test(src('src/renderer/src/components/result/ResultView.tsx')), 'the marks are loaded when they are asked for')
  for (const f of ['index.ts', 'jobs.ts', 'worker.ts']) yes(!/writeFile|rename|unlink|rmSync|mkdir/.test(src(`src/main/differ/${f}`)), `nothing is written by ${f}`)
}
