// Live answers for 8.5: what a reader can do with a block, a reply that is still being written, broken and
// hostile blocks, large ones, answers kept through a restart, and the locks on the mini app box.
import fs from 'node:fs'
import path from 'node:path'
import { answersText, askAboutPoint, blockCsv, chartReading, changesText, csvCell, fileName, formProblem, formStart, missingWords, outline, pointFacts, prioritiesText, rankCompare, readArriving, settledJson, tableCsv, toTsv } from '../../src/shared/iui-live'
import { looseJson, parseBlock, type Block, type ChartBlock, type CompareBlock, type FormBlock, type TableBlock } from '../../src/shared/iui'
import { APP_CSP, appPage, holdApp, IUI_BRIEFING, IUI_PRIVILEGES } from '../../src/main/iui'
import { createKeep, KEEP_ALL, KEEP_KEY, KEEP_MAX, KEEP_ONE, keepKey } from '../../src/renderer/src/components/iui/keep'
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

const checks: Checks = async (c) => {
  const replies = REPLIES as Record<string, string>

  // ── blocks from before 8.5 ──
  const old: [string, unknown][] = [
    ['chart', { type: 'chart', kind: 'line', title: 'Revenue', x: ['Q1', 'Q2'], series: [{ name: 'Revenue', data: [40, 52] }] }],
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

  // ── what agents are told ──
  const taught = fences(IUI_BRIEFING).map((s) => parseBlock(s))
  c.check('the briefing teaches criteria and scores, and its examples read', /scores\?/.test(IUI_BRIEFING) && /criteria\?/.test(IUI_BRIEFING) && taught.length === 3 && taught.every((r) => r.ok))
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
  c.check('a page gets an address nobody can guess', /^ensemble-app:\/\/[0-9a-f]{24}\/$/.test(holdApp({ html: '<p>x</p>' })) && holdApp({ html: '<p>x</p>' }) !== holdApp({ html: '<p>x</p>' }))
}

export default checks
