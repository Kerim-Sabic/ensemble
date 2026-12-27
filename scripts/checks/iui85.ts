// Live answers for 8.5: what a reader can do with a block, a reply that is still being written, broken and
// hostile blocks, large ones, answers kept through a restart, and the locks on the mini app box.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { answersText, askAboutPoint, blockCsv, chartReading, changesText, csvCell, fileName, formProblem, formStart, missingWords, outline, pointFacts, prioritiesText, rankCompare, readArriving, settledJson, tableCsv, toTsv } from '../../src/shared/iui-live'
import { looseJson, parseBlock, type Block, type ChartBlock, type CompareBlock, type FormBlock, type TableBlock } from '../../src/shared/iui'
import { APP_CSP, appPage, holdApp, IUI_BRIEFING, IUI_PRIVILEGES } from '../../src/main/iui'
import * as keeping from '../../src/renderer/src/components/iui/keep'
import * as live from '../../src/shared/iui-live'
import * as iui from '../../src/shared/iui'
import * as offers from '../../src/shared/iui-offer'
import * as firstrun from '../../src/main/firstrun'
import { REPLIES } from '../visual/iui85-replies.mjs'
import type { Checks } from './ctx'

const read = (o: unknown): Block => {
  const r = parseBlock(typeof o === 'string' ? o : JSON.stringify(o))
  if (!r.ok) throw new Error(r.reason)
  return r.block
}
const fences = (text: string): string[] => [...text.matchAll(/```ui\n([\s\S]*?)\n```/g)].map((m) => m[1])

/** Every number and every text in a value. */
function leaves(v: unknown, out: { nums: Set<number>; texts: Set<string> } = { nums: new Set(), texts: new Set() }): typeof out {
  if (typeof v === 'number') out.nums.add(v)
  else if (typeof v === 'string') out.texts.add(v)
  else if (v && typeof v === 'object') for (const q of Object.values(v)) leaves(q, out)
  return out
}

const { createKeep, KEEP_ALL, KEEP_KEY, KEEP_MAX, KEEP_ONE, keepKey } = keeping

const checks: Checks = async (c) => {
  const replies = REPLIES as Record<string, string>

  // ── blocks from before 8.5 ──
  const old: [string, unknown][] = [
    ['chart', { type: 'chart', kind: 'line', title: 'Revenue', x: ['Q1', 'Q2', 'Q3'], series: [{ name: 'Revenue', data: [40, 52, 61] }] }],
    ['compare', { type: 'compare', options: [{ name: 'Plan A', pros: ['$5 a month'], cons: ['No offline use'], score: 4 }, { name: 'Plan B', pick: true, score: 4.5 }] }],
    ['form', { type: 'form', fields: [{ name: 'size', label: 'Team size', type: 'number', required: true }] }],
    ['choices', { type: 'choices', options: ['Yes', 'No'] }],
    ['calc', { type: 'calc', inputs: [{ name: 'a', label: 'A', default: 2 }], outputs: [{ label: 'Twice', formula: 'a*2' }] }],
    ['stats', { type: 'stats', items: [{ label: 'Users', value: 12 }] }],
    ['steps', { type: 'steps', items: [{ title: 'One', status: 'done' }] }],
    ['diagram', { type: 'diagram', edges: [['a', 'b']] }],
    ['table', { type: 'table', columns: ['A'], rows: [['1']] }],
    ['checklist', { type: 'checklist', items: ['One'] }],
    ['tabs', { type: 'tabs', tabs: [{ label: 'One', content: 'text' }] }],
  ]
  c.check('old blocks of every kind still read', old.every(([t, o]) => read(o).type === t))
  const was = read(old[1][1]) as CompareBlock
  c.check('an old comparison gains no criteria, scores by row or priorities', !was.criteria && was.options.every((o) => !o.scores) && was.scale === 5 && was.options[1].pick)

  const years = read({ type: 'table', columns: ['Van', { key: 'Year', format: 'number' }, 'Price'], rows: [['Vito', 2022, 2100.5], ['Trafic', '2021', 1950]] }) as TableBlock
  c.same('a year is written as a year, an amount as an amount', years.columns.map((x) => [x.format, x.align]), [['text', 'left'], ['text', 'right'], ['number', 'right']])

  // ── a comparison by what matters to the reader ──
  const places = read(fences(replies.offsite)[1]) as CompareBlock
  const names = (order: number[]): string => order.map((i) => places.options[i].name).join(' > ')
  const start = rankCompare(places, places.criteria!.map((x) => x.weight))
  c.same('the agent’s own priorities give its own order', names(start.order), 'Ljubljana > Valencia > Lisbon')
  c.same('each total is the weighted average, nothing else', start.totals.map((t) => Number(t!.toFixed(3))), [8, 7.25, 6.125])
  c.same('sunshine first and cost ignored changes the order', names(rankCompare(places, [0, 2, 3, 2]).order), 'Valencia > Lisbon > Ljubljana')
  const none = rankCompare(places, [0, 0, 0, 0])
  c.check('with nothing that counts there is no total and the order stays', none.totals.every((t) => t === null) && names(none.order) === 'Ljubljana > Valencia > Lisbon')
  const gap = read({ type: 'compare', criteria: ['Price', 'Speed'], options: [{ name: 'A', scores: { price: 9 } }, { name: 'B', scores: [5, 6] }, { name: 'C', scores: { Price: -3 } }] }) as CompareBlock
  const g = rankCompare(gap, [2, 2])
  c.check('a missing figure is counted as missing, never as zero', g.totals[0] === 9 && g.missing[0] === 1 && g.totals[2] === null && g.order[2] === 2, JSON.stringify([gap, g]))
  c.check('scores by criterion are out of 10 unless said otherwise', gap.scale === 10 && (read({ type: 'compare', criteria: ['P'], options: [{ name: 'A', scores: [4] }] }) as CompareBlock).scale === 10 && (read({ type: 'compare', scale: 5, criteria: ['P'], options: [{ name: 'A', scores: [4] }] }) as CompareBlock).scale === 5)
  c.check('a scale too small for its scores is not believed', (read({ type: 'compare', scale: 5, criteria: ['P'], options: [{ name: 'A', scores: [8] }] }) as CompareBlock).scale === 10)
  c.check('criteria nobody was judged by are left out', !(read({ type: 'compare', criteria: ['Price'], options: [{ name: 'A' }, { name: 'B' }] }) as CompareBlock).criteria)
  c.same('the offered message says the priorities and what they lead to', prioritiesText(places, [0, 2, 3, 2]), 'What matters to me for "Three places that fit your dates": most: Weather in May; also: Travel time, Room to work; not at all: Cost. That puts Valencia first, not Ljubljana. Do you agree?')

  // ── asking about a point ──
  const cost = read(fences(replies.offsite)[0]) as ChartBlock
  c.same('a stacked bar is asked about with its total and parts', askAboutPoint(cost, 2), 'In "Cost per person, 3 nights", Lisbon is €526 (Flights and trains €186, Hotel €288, Workspace €52), 2nd highest of 4. What is behind that?')
  const months = read({ type: 'chart', kind: 'line', x: ['Jan', 'Feb', 'Mar', 'Apr'], series: [{ name: 'Sales', data: [100, 150, null, 80] }] }) as ChartBlock
  c.same('a point in time is held against the one before', pointFacts(months, 1).more, '50 more than Jan (+50%)')
  c.check('after a gap nothing is compared, and the gap itself has no figure', /no figure for Mar/.test(pointFacts(months, 3).more || '') && pointFacts(months, 2).value === 'no figure' && /there is no figure for Mar/.test(askAboutPoint(months, 2)))
  c.same('missing values are said', missingWords(months), 'No figure for Mar')
  const two = read({ type: 'chart', kind: 'line', x: ['Jan', 'Feb'], series: [{ name: 'North', data: [1, null] }, { name: 'South', data: [1, 2] }] }) as ChartBlock
  c.same('and whose they are', missingWords(two), 'North has no figure for Feb')
  c.same('the line under a chart comes from its own figures', chartReading(cost), 'Highest: Copenhagen, €699. Lowest: Ljubljana, €383')

  // ── answers: kept, sent, changed ──
  const form = read(fences(replies.offsite)[2]) as FormBlock
  const v = { ...formStart(form.fields), arrive: '2027-05-11', rooms: form.fields[2].options![1].value }
  c.same('answers go out as a list a person can read', answersText(form.fields, v), 'Answers:\n- Arriving: 2027-05-11\n- Nights: 3\n- Rooms: Shared twins')
  c.same('one or two short answers stay on a line, and a question keeps its mark', answersText([{ name: 'a', label: 'How many?', type: 'number' }, { name: 'b', label: 'Where:', type: 'text' }], { a: '4', b: 'Graz' }), 'How many? 4, Where: Graz')
  c.same('a change sends only what changed, with what it was', changesText(form.fields, v, { ...v, nights: '4' }), 'Changed answer. Nights: 4 (was 3)')
  c.same('nothing changed sends nothing', changesText(form.fields, v, { ...v }), '')
  c.check('a needed answer, a number out of range and a wrong date are said', formProblem(form.fields[0], '') === 'Needed' && formProblem(form.fields[1], '99') === 'At most 14' && formProblem(form.fields[0], '11 May') === 'Should be a date' && formProblem(form.fields[1], '3') === null)

  const disk = new Map<string, string>()
  const storage = { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, s: string) => void disk.set(k, s) }
  const now = (fn: () => void): void => fn()
  const keep = createKeep(storage, now)
  keep.set(keepKey('c1', 'form:lead:x'), { typed: { arrive: '2027-05-11' } })
  keep.set(keepKey('c2', 'form:lead:x'), { typed: { arrive: '2027-06-01' } })
  const again = createKeep(storage, now)
  c.same('what was typed is there after a restart, each chat with its own', [again.get('c1/form:lead:x'), again.get('c2/form:lead:x')], [{ typed: { arrive: '2027-05-11' } }, { typed: { arrive: '2027-06-01' } }])
  again.prune(new Set(['c2']))
  const third = createKeep(storage, now)
  c.check('answers go with a deleted chat, and only those', !third.has('c1/form:lead:x') && third.has('c2/form:lead:x'))
  for (let i = 0; i < 300; i++) third.set(`c2/k${i}`, 'y'.repeat(9_000))
  third.set('c2/big', 'y'.repeat(KEEP_ONE + 1))
  const kept = JSON.parse(disk.get(KEEP_KEY)!) as [string, unknown][]
  c.check('the store stays small: newest first, nothing huge', kept.length <= KEEP_MAX && disk.get(KEEP_KEY)!.length <= KEEP_ALL + 500 && kept[kept.length - 1][0] === 'c2/k299' && !kept.some(([k]) => k === 'c2/big'), `${kept.length} entries, ${disk.get(KEEP_KEY)!.length} characters`)
  for (const bad of ['', 'nonsense', '{"a":1}', '[1,[2],["k"]]', 'null']) {
    disk.set(KEEP_KEY, bad)
    c.check(`a damaged store is started again: ${bad || 'empty'}`, (() => { const k = createKeep(storage, now); k.set('c1/a', 1); return createKeep(storage, now).get('c1/a') === 1 })())
  }
  c.check('a full disk loses nothing while the window is open', (() => { const k = createKeep({ getItem: () => null, setItem: () => { throw new Error('full') } }, now); k.set('c1/a', 1); return k.get('c1/a') === 1 })())

  // ── a reply still being written, at every place it can stop ──
  c.same('a number that may go on is left out', settledJson('{"x":["a","b"],"d":[12, 18')?.text, '{"x":["a","b"],"d":[12]}')
  c.same('a text cut in the middle is left out', settledJson('{"a":"one","b":"tw')?.text, '{"a":"one"}')
  c.same('an unfinished entry is left out when only whole ones may show', settledJson('{"items":[{"label":"A","value":1},{"label":"B","val', true)?.text, '{"items":[{"label":"A","value":1}]}')
  let cuts = 0
  let drawn = 0
  const wrong: string[] = []
  const shrank: string[] = []
  const all = Object.entries(replies).flatMap(([id, text]) => fences(text).map((src, i) => ({ id: `${id} ${i + 1}`, src })))
  for (const { id, src } of all) {
    const whole = parseBlock(src)
    if (!whole.ok || src.length > 9_000) continue
    const truth = leaves(looseJson(src))
    let size = 0
    let last: Block | undefined
    for (let n = 0; n <= src.length; n++) {
      cuts++
      let a: ReturnType<typeof readArriving>
      try {
        a = readArriving(src.slice(0, n))
      } catch (e) {
        wrong.push(`${id} at ${n} threw ${(e as Error).message}`)
        break
      }
      if (!a.block) {
        if (last) shrank.push(`${id} at ${n} vanished`)
        last = undefined
        continue
      }
      drawn++
      if (a.block.type !== whole.block.type) wrong.push(`${id} at ${n} is a ${a.block.type}`)
      if (a.block.type === 'chart') {
        for (const s of a.block.series) for (const d of s.data) if (d != null && !truth.nums.has(d)) wrong.push(`${id} at ${n} shows ${d}`)
        const got = a.block.series.reduce((t, s) => t + s.data.filter((d) => d != null).length + (s.points?.length || 0), 0)
        if (got < size) shrank.push(`${id} at ${n}: ${size} to ${got} values`)
        size = got
      } else if (a.block.type === 'compare') for (const o of a.block.options) if (!truth.texts.has(o.name)) wrong.push(`${id} at ${n} names ${o.name}`)
      last = a.block
    }
  }
  c.check('at every cut point: no crash, no wrong kind, no value or name the finished block does not hold', !wrong.length && cuts > 5_000 && drawn > 2_000, `${cuts} cuts, ${drawn} drawn; ${wrong.slice(0, 3).join(' | ')}`)
  c.check('what is already drawn is never taken back', !shrank.length, shrank.slice(0, 3).join(' | '))
  const calcSrc = fences(replies.calc)[0]
  c.check('a calculator is not shown before its formulas are whole', !readArriving(calcSrc.slice(0, -2)).block && readArriving(calcSrc.slice(0, -2)).type === 'calc')

  // ── broken and hostile ──
  c.same('a cut-off chart lists what arrived, in plain words, without the half number', outline('{"type":"chart","kind":"bar","title":"Sales","x":["Jan","Feb"],"series":[{"name":"North","data":[12, 18').map((l) => `${'  '.repeat(l.depth)}${[l.label, l.value].filter(Boolean).join(': ')}`), ['Sales', 'Labels: Jan, Feb', 'Series', '  North', '    Figures: 12'])
  c.check('a block of an unknown kind still lists what it holds', outline('{"type":"carousel","items":["a","b"]}').some((l) => l.value === 'a, b'))
  c.check('nothing readable gives no lines, so the source is shown', !outline('<b>hi</b>').length && !outline('').length && !outline('[[[').length)
  c.check('deep nesting neither hangs nor overflows', (() => { const s = '{"type":"steps","items":' + '['.repeat(20_000); try { settledJson(s); outline(s); readArriving(s); return true } catch { return false } })())
  c.same('text a spreadsheet would run is made harmless', ['=1+1', '+cmd|x', '@SUM(A1)', '-2+3', '-4.5', '12%', 'a,b', 'say "hi"', null].map(csvCell), ["'=1+1", "'+cmd|x", "'@SUM(A1)", "'-2+3", '-4.5', '12%', '"a,b"', '"say ""hi"""', ''])
  const nasty = read({ type: 'chart', kind: 'bar', title: '../..\\<img src=x onerror=alert(1)>', x: ['=HYPERLINK("http://x")', 'b\nc'], series: [{ name: '</script>', data: [1, null] }] }) as ChartBlock
  c.check('a saved file’s name holds letters, digits and dashes only', /^[a-z0-9-]+\.png$/.test(fileName(nasty.title, 'png')) && fileName('Größe & Kosten', 'csv') === 'gro-e-kosten.csv' && fileName('///', 'csv') === 'live-answer.csv', fileName(nasty.title, 'png'))
  c.check('hostile labels stay text in what is taken along', blockCsv(nasty)!.split('\r\n')[1].startsWith('"\'=HYPERLINK') && toTsv(blockCsv(nasty)!).split('\n').length === 3, JSON.stringify(toTsv(blockCsv(nasty)!)))
  c.check('a missing value is an empty cell, not a zero', blockCsv(months)!.split('\r\n')[3] === 'Mar,')
  const ui = (f: string): string => fs.readFileSync(path.resolve('src/renderer/src/components/iui', f), 'utf8')
  const drawnBy = fs.readdirSync('src/renderer/src/components/iui').filter((f) => /\.tsx?$/.test(f))
  c.check('no block is ever put on the page as HTML', drawnBy.every((f) => !/dangerouslySetInnerHTML|\.innerHTML|insertAdjacentHTML|document\.write/.test(ui(f))))

  // ── large ──
  const t0 = performance.now()
  const wide = read({ type: 'chart', kind: 'line', x: Array.from({ length: 2_000 }, (_, i) => `d${i}`), series: Array.from({ length: 20 }, (_, s) => ({ name: `s${s}`, data: Array.from({ length: 2_000 }, (_, i) => i * s) })) })
  const table = read({ type: 'table', columns: ['A', 'B'], rows: Array.from({ length: 20_000 }, (_, i) => [`r${i}`, i]) }) as TableBlock
  const csv = tableCsv(table, table.rows)
  const took = performance.now() - t0
  const cut = parseBlock(JSON.stringify({ type: 'chart', kind: 'line', x: Array.from({ length: 300 }, (_, i) => `d${i}`), series: [{ name: 'n', data: Array.from({ length: 300 }, () => 1) }] }))
  c.check('a block past the size limit is refused with a reason, not drawn in part', (() => { const r = parseBlock(`{"type":"steps","items":["${'x'.repeat(400_100)}"]}`); return !r.ok && /too large/.test(r.reason) })())
  c.check('large blocks are cut with a word about it, and read quickly', wide.type === 'chart' && wide.x.length <= 200 && cut.ok && cut.notes.some((s) => /first 200 of 300/.test(s)) && csv.split('\r\n').length === table.rows.length + 1 && took < 3_000, `${Math.round(took)} ms, ${table.rows.length} rows kept`)
  const long = `{"type":"chart","kind":"line","x":[${Array.from({ length: 200 }, (_, i) => `"d${i}"`).join()}],"series":[{"name":"n","data":[${Array.from({ length: 200 }, (_, i) => i).join()}]}]}`
  const t1 = performance.now()
  for (let n = 0; n < 200; n++) readArriving(long.slice(0, Math.round((long.length * n) / 200)))
  const each = (performance.now() - t1) / 200
  c.check('reading a large block while it is written takes a few milliseconds a time', each < 12, `${each.toFixed(2)} ms each`)

  // ── after the second review ──
  /** One check that may also throw, so a missing piece fails its own check and not the rest. */
  const holds = (name: string, fn: () => unknown): void => {
    let got: unknown
    try {
      got = fn()
    } catch (e) {
      got = `threw ${(e as Error).message}`
    }
    c.check(name, got === true, typeof got === 'string' ? got : JSON.stringify(got))
  }
  // How values are read, whatever form they end in: from 10.0 one or two figures are said, not drawn, so a second row keeps it a chart.
  const chartOf = (o: Record<string, unknown>): { b: ChartBlock; notes: string[] } => {
    const x = o.x as unknown[] | undefined
    const few = Array.isArray(x) && x.length < 3 && (o.series as unknown[])?.length === 1
    const r = parseBlock(JSON.stringify({ type: 'chart', kind: 'bar', ...o, ...(few ? { series: [...(o.series as unknown[]), { name: 'Beside', data: x.map(() => null) }] } : {}) }))
    if (!r.ok) throw new Error(r.reason)
    return { b: r.block as ChartBlock, notes: r.notes }
  }

  // 1. Each message's block is its own.
  const twice = 'Ready.\n\n```ui\n{"type":"choices","options":["Yes","No"]}\n```\n\nAnd again:\n\n- a list\n\n  ```ui\n  {"type":"choices","options":["Yes","No"]}\n  ```\n'
  const spot = (n: number): number => [...twice.matchAll(/```ui/g)][n].index
  holds('the same question in another message, or twice in one, is kept apart', () => {
    const at = (msg: string, n: number): string => keeping.blockKey({ chat: 'c1', msg, place: keeping.placeOf(twice, spot(n)), kind: 'choices', source: 'same' })
    return new Set([at('m1', 0), at('m2', 0), at('m1', 1)]).size === 3 && at('m1', 0) === at('m1', 0)
  })
  holds('a block keeps its place while the rest of its message is still being written', () => {
    for (let n = spot(1) + 5; n <= twice.length; n++) if (keeping.placeOf(twice.slice(0, n), spot(1)) !== keeping.placeOf(twice, spot(1))) return `moved at ${n}`
    return keeping.placeOf(twice, spot(0)) !== keeping.placeOf(twice, spot(1))
  })
  holds('answers saved the old way, without a message, never attach to a message', () => {
    const d = new Map([['ensemble.iui', JSON.stringify([['c1/choices:lead:same', { sent: ['Yes'] }]])]])
    const k = createKeep({ getItem: (x) => d.get(x) ?? null, setItem: (x, y) => void d.set(x, y) }, (fn) => fn())
    return KEEP_KEY !== 'ensemble.iui' && !k.has('c1/choices:lead:same')
  })
  const md = fs.readFileSync('src/renderer/src/components/Markdown.tsx', 'utf8')
  const chatFiles = ['chat/Transcript.tsx', 'chat/Cards.tsx', 'Inspector.tsx', 'ultra/ActivityList.tsx'].map((f) => fs.readFileSync(path.resolve('src/renderer/src/components', f), 'utf8'))
  c.check('and every reply on screen says which message it is', /msg\?: string/.test(md) && chatFiles.every((s) => [...s.matchAll(/<(?:Markdown|Clamp)\b[^>]*replyTo=[^>]*>/g)].every((m) => /\smsg=/.test(m[0]))) && /blockKey\(/.test(ui('kit.tsx')))

  // 2. A number that can be read two ways is shown as written and nothing is said about it.
  holds('minutes are not millions', () => {
    const { b } = chartOf({ title: 'Time per step (minutes)', x: ['Build', 'Test', 'Ship'], series: [{ name: 'Time', data: ['45m', '90m', '12m'] }] })
    const said = `${chartReading(b)} ${askAboutPoint(b, 0)}`
    return JSON.stringify(b.series[0].data) === '[45,90,12]' && b.unit === 'm' && !/000/.test(said) && /45 m\b/.test(said) ? true : [b, said]
  })
  holds('millions still are, where the values say so', () => {
    const a = chartOf({ x: ['a', 'b'], series: [{ name: 'n', data: ['$45m', '$1.2bn'] }] }).b.series[0].data
    const e = chartOf({ x: ['a', 'b'], unit: '€', series: [{ name: 'n', data: ['45m', '90m'] }] }).b.series[0].data
    const f = chartOf({ x: ['a', 'b'], series: [{ name: 'n', data: ['900k', '1.2m'] }] }).b.series[0].data
    return JSON.stringify([a, e, f]) === '[[45000000,1200000000],[45000000,90000000],[900000,1200000]]' ? true : [a, e, f]
  })
  const km = (data: unknown[]): { b: ChartBlock; notes: string[] } => chartOf({ title: 'Cost in KM', x: ['Plan A', 'Plan B', 'Plan C'], series: [{ name: 'Cost', data }] })
  holds('"1.200" beside "950" is not plotted, ranked or put in words, and is shown as written', () => {
    const { b } = km(['1.200', '950', '2.500'])
    const all = [chartReading(b), pointFacts(b, 0).value, pointFacts(b, 0).more, pointFacts(b, 1).more, askAboutPoint(b, 0), live.leftWords(b)].join(' | ')
    return b.series[0].data[0] === null && b.series[0].data[2] === null && !chartReading(b) && !pointFacts(b, 1).more && /“1\.200”/.test(pointFacts(b, 0).value) && /1\.2 or 1,200/.test(askAboutPoint(b, 0)) && /“1\.200” for Plan A and “2\.500” for Plan C/.test(live.leftWords(b) || '') && !live.canDraw(b) ? true : all
  })
  holds('the other values settle it where they can', () => {
    const dot = km(['1.250', '2.5', '3.125']).b.series[0].data
    const comma = km(['1.200,50', '950', '2.500']).b.series[0].data
    const parts = km(['12,5', '7,25', '3']).b.series[0].data
    return JSON.stringify([dot, comma, parts]) === '[[1.25,2.5,3.125],[1200.5,950,2500],[12.5,7.25,3]]' ? true : [dot, comma, parts]
  })
  holds('kilometres are not Convertible Marks', () => {
    const t = read({ type: 'table', columns: ['Route', 'Length'], rows: [['A', '1.200 km'], ['B', '950 km'], ['C', '2.500 km']] }) as TableBlock
    const plain = read({ type: 'table', columns: ['Route', 'Length'], rows: [['A', '12 km'], ['B', '9 km']] }) as TableBlock
    return iui.num('1.200 km') === null && iui.num('1.200') === null && t.columns[1].unsure === true && t.rows[0].Length === '1.200 km' && plain.columns[1].unit === 'km' && plain.rows[0].Length === 12 ? true : [t, plain]
  })
  holds('a table column that can be read two ways stays as written, cannot be sorted, and says why', () => {
    const r = parseBlock(JSON.stringify({ type: 'table', columns: ['Supplier', { key: 'Cost', format: 'money' }], rows: [['A', '1.200'], ['B', '950'], ['C', '2.500']] }))
    const t = r.ok ? (r.block as TableBlock) : undefined
    return t?.columns[1].unsure === true && t.rows[0].Cost === '1.200' && r.ok && r.notes.some((n) => /“1\.200”/.test(n) && /1\.2 or 1,200/.test(n)) && /unsure/.test(ui('Table.tsx')) && /unsure/.test(ui('MdTable.tsx')) ? true : r
  })
  holds('a score, a default and a pie are not guessed either', () => {
    const cmp = read({ type: 'compare', criteria: ['Distance'], options: [{ name: 'A', scores: ['1.200'] }, { name: 'B', scores: [900] }] }) as CompareBlock
    const calc = parseBlock(JSON.stringify({ type: 'calc', inputs: [{ name: 'a', label: 'Price', default: '1.200' }], outputs: [{ label: 'Twice', formula: 'a*2' }] }))
    const pie = chartOf({ kind: 'pie', x: ['A', 'B', 'C'], series: [{ name: 'n', data: ['1.200', 950, 800] }] }).b
    return cmp.options[0].scores![0] === null && calc.ok && calc.notes.some((n) => /“1\.200”/.test(n)) && !live.canDraw(pie) && !chartReading(pie) ? true : [cmp, calc, pie]
  })
  holds('a word among the values is named, not passed off as missing', () => {
    const { b } = chartOf({ x: ['Jan', 'Feb', 'Mar', 'Apr'], series: [{ name: 'Sales', data: [12, 'TBD', 'n/a', 9] }] })
    return /“TBD” for Feb/.test(live.leftWords(b) || '') && missingWords(b) === 'No figure for Mar' ? true : [live.leftWords(b), missingWords(b)]
  })

  // 3. A message a mini app offers, all of it, with nothing hidden.
  holds('hidden and odd characters in an offered message are made visible', () => {
    const t = 'Fine.\u200B\u202Eterces\u202C ok\n\n\n\n\nand' + ' '.repeat(40) + 'more \u{E0068}\u{E0069} p\u0430y'
    const parts = live.inPlainSight(t)
    const marks = parts.filter((p) => p.mark).map((p) => p.mark)
    const all = marks.join(' | ')
    return /hidden/.test(all) && /direction/.test(all) && /4 empty lines/.test(all) && /40 spaces/.test(all) && /“hi”/.test(all) && /Cyrillic/.test(all) && parts.filter((p) => p.text).map((p) => p.text).join('').includes('terces') ? true : all
  })
  holds('ordinary words, accents, emoji and other alphabets carry no marks', () => {
    const t = 'Größe, čćžšđ, 日本語, Привет мир, नमस्ते क्‍ष, می‌خواهم, ❤️ 👩‍👩‍👧 and 5 × 3.\n- one\n- two\tthree'
    const p = live.inPlainSight(t)
    return p.every((x) => !x.mark || x.mark === 'line') && p.map((x) => x.text || (x.mark === 'line' ? '\n' : '')).join('') === t ? true : p.filter((x) => x.mark)
  })
  const offerUi = ui('AppFrame.tsx')
  c.check('the offered message is never cut, says the mini app wrote it, and waits until it could be read', !/line-clamp/.test(offerUi) && /inPlainSight\(/.test(offerUi) && /written by the mini app/i.test(offerUi) && /disabled=\{!read/.test(offerUi) && /scrollHeight/.test(offerUi))

  // 4. Values beyond the labels.
  holds('values without a label are named, not dropped in silence', () => {
    const { b, notes } = chartOf({ title: 'Orders', x: ['Q1', 'Q2', 'Q3'], series: [{ name: 'Orders', data: [120, 140, 160, 980] }] })
    return b.series[0].data.length === 3 && notes.some((n) => /980/.test(n) && /3 labels/.test(n)) && !/shorter or longer/.test(ui('Chart.tsx')) ? true : notes
  })

  // 5. A scale close to 100 %.
  const up = chartOf({ kind: 'line', title: 'Uptime', unit: '%', x: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], series: [{ name: 'API', data: [99.91, 99.97, null, 99.94, 99.99] }] }).b
  holds('no two marks on a scale carry the same label', () => {
    const sets: [number, number, 'percent' | 'number' | 'money'][] = [[99.91, 99.99, 'percent'], [99.5, 100, 'percent'], [1000.1, 1000.6, 'number'], [12_000, 12_040, 'money'], [0.0001, 0.0009, 'number'], [-3, 2, 'percent']]
    for (const [lo, hi, f] of sets) {
      const t = iui.niceTicks(lo, hi, 5)
      const l = iui.tickLabels(t, f)
      if (new Set(l).size !== t.length) return `${lo} to ${hi}: ${l.join(' ')}`
    }
    return JSON.stringify(iui.tickLabels([0, 50, 100], 'percent')) === '["0%","50%","100%"]'
  })
  c.same('and the words give both ends as they are', chartReading(up), 'Mon to Fri: 99.91% to 99.99%')
  holds('nothing short of 100 % is called 100 %', () => {
    const b = chartOf({ unit: '%', x: ['a', 'b', 'c'], series: [{ name: 'n', data: [99.6, 40, 20] }] }).b
    return /99\.6%/.test(chartReading(b)) ? true : chartReading(b)
  })

  // 6. One answer too long to keep.
  holds('one answer too long to keep does not take the others with it, and is named', () => {
    const d = new Map<string, string>()
    const st = { getItem: (x: string) => d.get(x) ?? null, setItem: (x: string, y: string) => void d.set(x, y) }
    const one = createKeep(st, (fn) => fn())
    const v1 = { typed: { hours: '12', notes: 'n'.repeat(KEEP_ONE + 10), ok: true } }
    one.set('c1/f', v1)
    const back = createKeep(st, (fn) => fn()).get('c1/f') as { typed: Record<string, unknown>; tooLong?: string[] }
    const now1 = (one.get('c1/f') as typeof v1).typed.notes.length
    return back?.typed.hours === '12' && back.typed.ok === true && !('notes' in back.typed) && JSON.stringify(back.tooLong) === '["notes"]' && now1 === KEEP_ONE + 10 && JSON.stringify(keeping.tooLong(v1)) === '["notes"]' && !keeping.tooLong({ typed: { hours: '1' } }).length ? true : back
  })
  c.check('and the form says so', /tooLong/.test(ui('Interactive.tsx')) && /too long to keep/i.test(ui('Interactive.tsx')))

  // 7. The best first, however many there are.
  holds('with eight options the best comes first, is marked, and none is lost', () => {
    const r = parseBlock(JSON.stringify({ type: 'compare', criteria: [{ name: 'Price', weight: 3 }, { name: 'Distance', weight: 2 }], options: Array.from({ length: 8 }, (_, i) => ({ name: `Hall ${i}`, scores: { Price: 3 + (i % 7), Distance: 10 - i } })) }))
    if (!r.ok) return r.reason
    const b = r.block as CompareBlock
    const at = live.standing(b, b.criteria!.map((x) => x.weight))
    const totals = at.order.map((i) => at.totals[i] as number)
    return b.options.length === 8 && at.order[0] === 6 && totals.every((t, i) => !i || t <= totals[i - 1]) && at.best.join() === '6' ? true : [b.options.length, at]
  })
  holds('more options than fit are named; ties share the mark; the agent’s order stands without scores', () => {
    const r = parseBlock(JSON.stringify({ type: 'compare', options: Array.from({ length: 23 }, (_, i) => ({ name: `Hall ${i}` })) }))
    const tie = read({ type: 'compare', criteria: ['P'], options: [{ name: 'A', scores: [5] }, { name: 'B', scores: [7] }, { name: 'C', scores: [7] }] }) as CompareBlock
    const old1 = read({ type: 'compare', options: [{ name: 'A', score: 6 }, { name: 'B', score: 8 }] }) as CompareBlock
    const bare1 = read({ type: 'compare', options: [{ name: 'A' }, { name: 'B', pick: true }] }) as CompareBlock
    const gapped = read({ type: 'compare', criteria: ['P', 'Q'], options: [{ name: 'A', scores: [9] }, { name: 'B', scores: [6, 6] }] }) as CompareBlock
    const s = [live.standing(tie, [2]), live.standing(old1, []), live.standing(bare1, []), live.standing(gapped, [2, 2])].map((x) => [x.order.join(), x.best.join()])
    return r.ok && r.notes.some((n) => /Hall 22/.test(n)) && JSON.stringify(s) === '[["1,2,0","1,2"],["1,0","1"],["0,1",""],["1,0","1"]]' ? true : [r.ok && r.notes, s]
  })
  c.check('and the screen uses that order and mark', /standing\(/.test(ui('Compare.tsx')) && /Highest/.test(ui('Compare.tsx')))

  // 8. A long unbroken name.
  c.check('a long unbroken name wraps instead of being cut off', /data-name[^>]*\[overflow-wrap:anywhere\]|\[overflow-wrap:anywhere\][^>]*data-name/.test(ui('Compare.tsx')) && /role="heading"[^>]*\[overflow-wrap:anywhere\]/.test(ui('kit.tsx')))

  // Also: net, a softer rule, choices that wait for Send.
  holds('money in and out adds up to a net figure, and says net', () => {
    const b = chartOf({ stacked: true, unit: '€', x: ['Jan', 'Feb', 'Mar'], series: [{ name: 'In', data: [900, 700, 1100] }, { name: 'Out', data: [-600, -800, -300] }] }).b
    const s = [pointFacts(b, 0).value, askAboutPoint(b, 1), chartReading(b)]
    return s[0] === 'net €300' && /Feb is net -€100 \(In €700, Out -€800\)/.test(s[1]) && /net €300 to net €800/.test(s[2]) && /sumName\(/.test(ui('Chart.tsx')) && !/net/.test(chartReading(cost)) ? true : s
  })
  const rule = /\.iui-sheet \{[^}]*border-top:[^;]*var\(--ink\) (\d+)%/.exec(ui('iui.css'))
  c.check('the rule above a block is a soft one', !!rule && Number(rule[1]) <= 30, rule?.[0])
  const choosing = ui('Interactive.tsx').slice(ui('Interactive.tsx').indexOf('export function Choices'), ui('Interactive.tsx').indexOf('// ───────────── form'))
  c.check('picking a choice, by click, space or arrow, only picks; one button sends', (choosing.match(/void go\(/g) || []).length === 1 && /<Button[^>]*onClick=\{\(\) => void go\(/.test(choosing.replace(/\n\s*/g, ' ')) && /ArrowDown/.test(choosing) && !/click sends the choice/.test(IUI_BRIEFING))

  // ── after the third review ──
  const tableOf = (rows: unknown[], col: unknown = 'Price'): { b: TableBlock; c: TableBlock['columns'][number]; notes: string[]; shown: string } => {
    const r = parseBlock(JSON.stringify({ type: 'table', columns: ['Item', col], rows: rows.map((v, i) => [`r${i}`, v]) }))
    if (!r.ok) throw new Error(r.reason)
    const b = r.block as TableBlock
    return { b, c: b.columns[1], notes: r.notes, shown: b.rows.map((row) => iui.showCell(row[b.columns[1].key], b.columns[1])).join(' | ') }
  }

  // 1. Money keeps its currency.
  holds('each price keeps the currency it was written in, and different ones are not put in order', () => {
    const t = tableOf(['€100', '$100', '£100'])
    return t.shown === '€100 | $100 | £100' && t.c.mixed?.join() === '€,$,£' && t.notes.some((n) => /different currencies \(€, \$ and £\)/.test(n)) && /noOrder\(c\)/.test(ui('Table.tsx')) && /read\.mixed/.test(ui('MdTable.tsx')) ? true : [t.shown, t.c, t.notes]
  })
  holds('Convertible Marks, francs and dollars written as USD stay what they are', () => {
    const s = [tableOf(['KM 1,200', 'KM 950', 'KM 2,500']).shown, tableOf(['100 CHF', '90 CHF']).shown, tableOf(['100 CHF', '$90']).shown, tableOf(['$5', '6 USD']).shown, tableOf([100, '$50'], { key: 'Price', unit: '€' }).shown, tableOf(['5%', '$3']).shown]
    return JSON.stringify(s) === JSON.stringify(['1,200 KM | 950 KM | 2,500 KM', '100 CHF | 90 CHF', '100 CHF | $90', '$5 | 6 USD', '€100 | $50', '5% | $3']) ? true : s
  })
  holds('a currency nobody wrote is not added', () => {
    const s = [tableOf([100, 90.5], { key: 'Price', format: 'money' }).shown, tableOf(['€100', 50]).shown]
    return JSON.stringify(s) === '["100.00 | 90.50","€100 | 50"]' ? true : s
  })
  holds('different currencies are never drawn, ranked, added up or put in words together', () => {
    const one = chartOf({ x: ['A', 'B'], series: [{ name: 'Price', data: ['€100', '$90'] }] }).b
    const two = chartOf({ stacked: true, x: ['A', 'B'], series: [{ name: 'Rent', data: ['€100', '€90'] }, { name: 'Food', data: ['$20', '$30'] }] }).b
    const given = chartOf({ unit: '€', x: ['A', 'B'], series: [{ name: 'Price', data: [100, '$90'] }] }).b
    const bad = [one, two, given].filter((b) => live.canDraw(b) || b.series.some((s) => s.data.some((v) => v != null)) || chartReading(b) || !/different currencies/.test(live.leftWords(b) || '') || /highest|lowest/i.test(askAboutPoint(b, 0)))
    return !bad.length && live.shownAt(given, 0, 0) === '€100' && live.shownAt(given, 0, 1) === '$90' ? true : bad
  })
  holds('one currency is still drawn, and says which', () => {
    const b = chartOf({ x: ['A', 'B', 'C'], series: [{ name: 'Cost', data: ['1,200 KM', '950 KM', 'KM 2,500'] }] }).b
    return live.canDraw(b) && /2,500 KM/.test(chartReading(b)) && JSON.stringify(b.series[0].data) === '[1200,950,2500]' ? true : b
  })
  holds('every figure in a column has the same decimals, and none is rounded away', () => {
    const s = [tableOf(['$1,201', '$950.00']).shown, tableOf([1201, 950], { key: 'Price', format: 'money', unit: '$' }).shown, tableOf([1234.56, 7, 12.5]).shown, tableOf(['12.5%', '7%']).shown]
    return JSON.stringify(s) === '["$1,201.00 | $950.00","$1,201 | $950","1,234.56 | 7.00 | 12.50","12.5% | 7.0%"]' ? true : s
  })

  // 2. One question, one answer, wherever it is shown.
  const ask = 'Ready.\n\n```ui\n{"type":"choices","options":["Yes","No"]}\n```'
  const done = { id: 't7', to: 'hello', result: ask, createdAt: 100, startedAt: 200, finishedAt: 900 }
  holds('a report is one asking: in the card, the task window, the activity list and the teammate’s own conversation', () => {
    const card = keeping.messageOf({ id: 'g1', taskId: 't7', text: ask, ts: 950 }, 'hello', [done])
    const own = keeping.messageOf({ id: 'a1', text: `${ask}\n`, ts: 890 }, 'hello', [done])
    const old = keeping.messageOf({ id: 'g1', text: ask, ts: 950 }, 'hello', [done])
    return card === 't7' && own === 't7' && old === 't7' ? true : [card, own, old]
  })
  holds('the same words from someone else, or asked again later, are another asking', () => {
    const again = { ...done, id: 't9', createdAt: 5000, startedAt: 5100, finishedAt: 5900 }
    const s = [keeping.messageOf({ id: 'a1', text: ask, ts: 890 }, 'claude', [done]), keeping.messageOf({ id: 'a2', text: ask, ts: 5890 }, 'hello', [done, again]), keeping.messageOf({ id: 'a1', text: ask, ts: 890 }, 'hello', [done, again]), keeping.messageOf({ id: 'a3', text: ask, ts: -5000 }, 'hello', [done])]
    return s.join() === 'a1,t9,t7,a3' ? true : s
  })
  holds('the words of a report sent again after its task are a new question, not one already answered', () => {
    const id = (ts: number, t: object = {}): string => keeping.messageOf({ id: 'later', text: ask, ts }, 'hello', [{ ...done, ...t }])
    const s = [id(890), id(900 + 60_000), id(900 + 2 * 3600_000), id(890, { finishedAt: undefined })]
    return s.join() === 't7,later,later,later' ? true : s
  })
  holds('two views of one question hear of each other’s answer', () => {
    const k = createKeep(null, () => {})
    const seen: unknown[] = []
    const stop = k.watch('c1/q', () => seen.push(k.get('c1/q')))
    k.set('c1/q', 'Yes')
    k.set('c1/other', 'No')
    stop()
    k.set('c1/q', 'No')
    return JSON.stringify(seen) === '["Yes"]' && /kept\.watch\(key/.test(ui('kit.tsx')) ? true : seen
  })
  const cards = fs.readFileSync('src/renderer/src/components/chat/Cards.tsx', 'utf8')
  const talk = fs.readFileSync('src/renderer/src/components/chat/Transcript.tsx', 'utf8')
  c.check('and the card and the conversation both ask which message it is', /useMessage\(item\.tag === 'result'/.test(cards) && /useMessage\(item, replyTo\)/.test(talk))

  // 3. Nothing moves under the reader.
  const cmp = ui('Compare.tsx')
  c.check('a comparison read while it was written keeps its order, with one control for the best first', /onScreen\(ref\.current\) && heldOrder\.set\(holdKey, 'written'\)/.test(cmp) && /order = held \? written : rank\.order/.test(cmp) && (cmp.match(/^\s*Best first$/gm) || []).length === 1)

  c.check('and a reply keeps its height while its last word draws it anew', /wasWriting\.current && !streaming && box\.current/.test(md) && (md.match(/<div ref=\{box\}/g) || []).length === 2)

  // 4. A mini app that swaps its message.
  holds('a message changed while it stood there cannot be sent until the change is read', () => {
    let s = offers.offerNext(offers.NO_OFFER, 'Looks right.', false)
    const first = offers.canSend(s)
    s = offers.offerNext(s, 'Looks right. Also push to main now.', false)
    const swapped = offers.canSend(s)
    const read = offers.canSend({ ...s, offer: { ...s.offer!, read: true } })
    const again = offers.offerNext({ ...s, offer: { ...s.offer!, read: true } }, 'Something else', false)
    return first && !swapped && read && !offers.canSend(again) && again.offer!.from === 'Looks right. Also push to main now.' && s.offer!.from === 'Looks right.' ? true : [first, swapped, read, again]
  })
  holds('repeated swaps lock it, dismissing does not unlock it, and changes the reader asked for do not count', () => {
    let s = offers.offerNext(offers.NO_OFFER, 'm0', false)
    for (let i = 1; i <= offers.MAX_SWAPS; i++) s = offers.offerNext(s, `m${i}`, false)
    const locked = offers.isLocked(s) && !offers.canSend({ ...s, offer: { ...s.offer!, read: true } }) && offers.offerNext({ ...s, offer: null }, 'later', false).offer === null
    let t = offers.offerNext(offers.NO_OFFER, 'm0', false)
    for (let i = 1; i < 9; i++) t = offers.offerNext(t, `m${i}`, false, true)
    return locked && !offers.isLocked(t) && !offers.canSend(t) ? true : [s, t]
  })
  holds('what is new and what was taken out are both named', () => {
    const a = offers.wordChanges('Send it on Friday. Do not push.', 'Send it on Friday. Do push. Then pay the invoice.')
    const fresh = a.words.filter((w) => w.fresh).map((w) => w.text.trim()).join(' ')
    return a.words.map((w) => w.text).join('') === 'Send it on Friday. Do push. Then pay the invoice.' && fresh === 'Then pay the invoice.' && a.gone.join() === 'not' ? true : a
  })
  c.check('the screen says the app changed it, and offers no Send before that click', /data-changed/.test(offerUi) && /I have read the change/.test(offerUi) && /locked \? null : sendable \?/.test(offerUi) && /!offer \|\| !canSend\(state\)/.test(offerUi))

  // 5. Refused only where it can be read two ways.
  holds('"3.141" is read where anything beside it settles it, and left alone where nothing does', () => {
    const d = (data: unknown[], o = {}): unknown => chartOf({ x: data.map((_, i) => `p${i}`), series: [{ name: 'n', data }], ...o }).b.series[0].data
    const s = [d(['3.141', 2.5, 1.4]), d(['3.141', '0.718', '1.414']), d(['3.141', '2.718'], { unit: '%' }), d(['3.141', '2.718']), d(['3.141', 950])]
    return JSON.stringify(s) === '[[3.141,2.5,1.4],[3.141,0.718,1.414],[3.141,2.718],[null,null],[null,950]]' ? true : s
  })

  // 6. Answering in a teammate's card does not move the person.
  const store = fs.readFileSync('src/renderer/src/store.ts', 'utf8')
  c.check('an answer given in a card leaves the person where they are, and says where it went', /to && !opts\?\.fromControl && s\.focus\[chatId\] !== to/.test(store) && /in their own conversation/.test(ui('kit.tsx')) && (ui('Interactive.tsx').match(/<SentTo to=\{to\} name=\{name\} \/>/g) || []).length === 2 && /<SentTo/.test(offerUi))

  // Also: a calculator that cannot answer says why, and the demo names no real folder.
  holds('a calculator that would divide by zero says what is zero', () => {
    const b = read({ type: 'calc', inputs: [{ name: 'price', label: 'Price', default: 0, unit: '€' }, { name: 'cost', label: 'Cost', default: 40, unit: '€' }], outputs: [{ name: 'margin', label: 'Margin', formula: '(price - cost) / price * 100', format: 'percent' }, { label: 'Twice', formula: 'margin * 2' }, { label: 'Profit', formula: 'price - cost', format: 'money' }] }) as iui.CalcBlock
    const w = [0, 1, 2].map((i) => iui.whyNoAnswer(b, { price: 0, cost: 40 }, i))
    return /^Price is 0/.test(w[0] || '') && /needs Margin/.test(w[1] || '') && w[2] === undefined && iui.whyNoAnswer(b, { price: NaN, cost: 40 }, 0) === 'Fill in Price' && b.outputs[2].unit === '€' ? true : [w, b.outputs[2].unit]
  })
  holds('a calculator’s numbers go into words as typed and as shown, each with its unit', () => {
    const b = read({ type: 'calc', title: 'Van hire', inputs: [{ name: 'd', label: 'Distance', default: 1250, unit: 'km' }, { name: 'r', label: 'Rate', default: 0.3155, unit: '€' }, { name: 'y', label: 'Year', default: 2026 }, { name: 's', label: 'Size', type: 'select', default: 2, options: [{ label: 'Small', value: 1 }, { label: 'Large', value: 2 }] }], outputs: [{ label: 'Cost', formula: 'd * r * s', format: 'money' }, { label: 'Per km', formula: 'r / (s - 1)', format: 'money' }] }) as iui.CalcBlock
    const full = live.calcText(b, { d: 1250, r: 0.3155, y: 2026, s: 2 })
    const none = live.calcText(b, { d: 125000, r: 0.3155, y: NaN, s: 1 })
    return full === 'My numbers for “Van hire”:\n- Distance: 1250 km\n- Rate: €0.3155\n- Year: 2026\n- Size: Large\n\nWhat they come to:\n- Cost: €788.75\n- Per km: €0.32' && /Distance: 125,000 km\n/.test(none) && /Year: not filled in/.test(none) && /Per km: no answer \(With these numbers it would divide by zero\)/.test(none) ? true : [full, none]
  })
  c.check('they are offered, never sent, and added after a draft already there', /onClick=\{\(\) => void offer\(calcText\(block, values\)\)\}/.test(ui('Calc.tsx')) && !/useAnswer|\.send\(/.test(ui('Calc.tsx')) && /setText\(prev => prev \? prev \+ '\\n\\n' \+ data\.text : data\.text\)/.test(fs.readFileSync('src/renderer/src/components/chat/Composer.tsx', 'utf8')))
  c.check('a table’s sticky heading stays above its own rows only, not above the message box', /\.md \.iui table \{[^}]*isolation: isolate;/.test(fs.readFileSync('src/renderer/src/components/iui/iui.css', 'utf8')))
  const real = fs.mkdtempSync(path.join(os.tmpdir(), 'iui85-home-'))
  fs.mkdirSync(path.join(real, 'secret-client', '.git'), { recursive: true })
  fs.writeFileSync(path.join(real, '.claude.json'), JSON.stringify({ projects: { [path.join(real, 'secret-client')]: {} } }))
  const listed = async (own: boolean): Promise<string[]> => (await firstrun.recentProjects(firstrun.homeToList(own, path.join(real, 'demo-data'), real), 4, '')).map((r) => r.name)
  c.same('the demo’s welcome screen lists none of this computer’s projects', [await listed(false), await listed(true)], [['secret-client'], []])
  fs.rmSync(real, { recursive: true, force: true })
  c.check('and the window asks through that', /firstFolders\(homeToList\(TESTING, dataDir, os\.homedir\(\)\)/.test(fs.readFileSync('src/main/index.ts', 'utf8')))

  // ── what agents are told ──
  const taught = fences(IUI_BRIEFING).map((s) => parseBlock(s))
  c.check('the briefing teaches criteria and scores, and its examples read', /scores\?/.test(IUI_BRIEFING) && /criteria\?/.test(IUI_BRIEFING) && taught.length >= 2 && taught.every((r) => r.ok || !!r.from))
  c.check('and still says never to make figures up', /never make up numbers or scores/.test(IUI_BRIEFING))

  // ── the mini app box is as locked as before ──
  c.same('the content policy, word for word', APP_CSP, "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'")
  c.same('the protocol has no more rights', IUI_PRIVILEGES, { scheme: 'ensemble-app', privileges: { standard: true, secure: true } })
  const main = fs.readFileSync('src/main/iui.ts', 'utf8')
  c.check('every page goes out with that policy, unstored, without a referrer or devices', /'Content-Security-Policy': APP_CSP,/.test(main) && /'Cache-Control': 'no-store'/.test(main) && /'Referrer-Policy': 'no-referrer'/.test(main) && /'X-Content-Type-Options': 'nosniff'/.test(main) && /'Cross-Origin-Resource-Policy': 'same-origin'/.test(main) && /camera=\(\), microphone=\(\), geolocation=\(\), usb=\(\), serial=\(\), hid=\(\), bluetooth=\(\), payment=\(\), clipboard-read=\(\), display-capture=\(\)/.test(main))
  const frame = ui('AppFrame.tsx')
  const boxes = [...frame.matchAll(/\ssandbox="([^"]*)"/g)].map((m) => m[1])
  c.same('one frame, scripts only', [boxes, drawnBy.filter((f) => /<iframe/.test(ui(f)))], [['allow-scripts'], ['AppFrame.tsx']])
  c.check('the window listens to its own frame only', /e\.source !== w\) return/.test(frame) && !/allow-same-origin|allow-popups|allow-top-navigation|allow-forms/.test(frame))
  c.same('and to five kinds of message, none of which sends', [...new Set([...frame.matchAll(/d\.kind === '(\w+)'/g)].map((m) => m[1]))].sort(), ['error', 'note', 'propose', 'resize', 'size'])
  const page = appPage('<p>hi</p><script>1</script>', { '--ink': '#111', '--x': 'url(http://x)', 'bad key': 'red' }, false)
  c.check('the bridge and the loss of WebRTC come before anything the agent wrote', page.indexOf('RTCPeerConnection') > 0 && page.indexOf('RTCPeerConnection') < page.indexOf('<p>hi</p>') && page.includes('--ink:#111') && !page.includes('url(http'))
  const whole = (h: string): string => appPage(h, {}, true).replace(/<html[^>]*><head>[^]*<\/script>/, '|')
  c.same('nor does a comment before a page’s own head get between', ['<!-- <head> --><!doctype html><html lang="de"><p>', '<!doctype html><!-- <head> --><html><p>', '<html data-theme="light"><p>'].map(whole), ['<!-- <head> --><!doctype html>|<html lang="de"><p>', '<!doctype html>|<!-- <head> --><html><p>', '|<html data-theme="light"><p>'])
  c.check('an app may talk to nobody, by any way: a frame inside it neither', /'Connection-Allowlist': '\(\);webrtc=block'/.test(main))
  const slow = ['<!doctype html>' + '<head '.repeat(34_000), '<!--a-->'.repeat(40) + '<html>', '<html '.repeat(34_000)].map((h) => { const t = performance.now(); appPage(h, {}, false); return performance.now() - t })
  c.check('and 200 KB made to be slow are read as fast as any app', Math.max(...slow) < 150, `${Math.max(...slow).toFixed(0)} ms`)
  c.check('a page gets an address nobody can guess', /^ensemble-app:\/\/[0-9a-f]{24}\/$/.test(holdApp({ html: '<p>x</p>' })) && holdApp({ html: '<p>x</p>' }) !== holdApp({ html: '<p>x</p>' }))
}

export default checks
