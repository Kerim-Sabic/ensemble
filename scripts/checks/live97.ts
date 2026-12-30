// Live answers for 9.7: any table of options can be chosen from, questions in an ordinary list can be answered where
// they stand, a calculator works back from a target and remembers, a comparison says why, and a form can be asked for
// in plain words. The cases themselves are in live97-cases.ts; scripts/visual/live97.mjs clicks through the same in the app.
import fs from 'node:fs'
import { parseBlock, runCalc, type CalcBlock, type CompareBlock } from '../../src/shared/iui'
import { readQuestions, repliesText, replyWords } from '../../src/shared/iui-ask'
import { choiceText, doubtText, putFirst, rankChoice, readChoice, takenAs, whatSettles, whatWouldChange, whyFirst, type Choice, type Picked } from '../../src/shared/iui-choose'
import { askedForm, FORMS, named, suits, withForm } from '../../src/shared/iui-forms'
import { calcText, tableKey } from '../../src/shared/iui-live'
import { goText, leadOf, standingOf, turnWords, whatTurns } from '../../src/shared/iui-weigh'
import { moved, numbersOf, numbersText, outside, startOf, versionName, waysTo } from '../../src/shared/iui-whatif'
import { passageAt, withPassage } from '../../src/renderer/src/components/chat/drafts'
import { canAnswer } from '../../src/renderer/src/components/iui/keep'
import type { Checks } from './ctx'
import { AMOUNTS, HEADINGS, KINDS, LISTS, TABLES } from './live97-cases'

const table = (md: string): [string[], string[][]] => {
  const rows = md.split('\n').map((l) => l.trim().replace(/^\||\|$/g, '').split('|').map((x) => x.trim()))
  return [rows[0], rows.slice(1)]
}
const names = (c: Choice, l: number[]): string => l.map((i) => c.options[i].name).join(' + ')
/** One line of a choice: which end is better, and who is ahead on it alone. */
function reading(c: Choice, k: number): string {
  const q = c.criteria[k]
  if (q.kind === 'words') return q.odd ? 'not comparable' : 'in words'
  if (q.low == null) return `${q.ends.join(' or ')}?`
  const first = names(c, rankChoice(c, { on: [k] }).first)
  return `${q.ends[q.low ? 0 : 1]}${first && ` ${first}`}`
}
const perms = (l: number[]): number[][] => (l.length < 2 ? [l] : l.flatMap((x, i) => perms([...l.slice(0, i), ...l.slice(i + 1)]).map((r) => [x, ...r])))
const block = <T>(o: object): T => {
  const r = parseBlock(JSON.stringify(o))
  if (!r.ok) throw new Error(r.reason)
  return r.block as T
}

const checks: Checks = async (c) => {
  /** Every wrong one by name, so a failure says which. */
  const all = <T>(what: string, cases: [string, T][], test: (t: T, name: string) => string | null): void => {
    const wrong = cases.map(([name, t]) => [name, test(t, name)] as const).filter(([, bad]) => bad != null)
    c.check(`${what} (${cases.length} cases)`, !wrong.length, wrong.slice(0, 6).map(([name, bad]) => `${name}: ${bad}`).join('\n      '))
  }

  // ── a table read as a decision ──
  all('tables of options are read as such, and no other table is', Object.entries(TABLES), ([md, want]) => {
    const got = readChoice(...table(md))
    const said = got ? `${got.by === 'column' ? 'columns' : 'rows'}: ${got.criteria.map((q, k) => `${q.name} ${reading(got, k)}`).join(' | ')}` : 'no options'
    return said === want ? null : said
  })
  const line = (heading: string, cells: string[]): Choice => {
    const who = ['Aspen', 'Birch', 'Elm', 'Fir'].slice(0, cells.length)
    return readChoice(['Feature', ...who], [[heading, ...cells], ['Something', ...who.map((_, i) => String(i + 1))]])!
  }
  all('which end is better is known from the heading, or asked', HEADINGS.map((h) => [`${h[1]} (${h[0]})`, h]), ([kind, heading, want]) => {
    const q = line(heading, KINDS[kind]).criteria[0]
    const got = q.low == null ? 'ask' : q.ends[q.low ? 0 : 1]
    return got === want ? null : got
  })
  all('amounts are read as they are written', AMOUNTS.map((a) => [`${a[0]}: ${a[1]}`, a]), ([heading, cells, want]) => {
    const got = line(heading, cells.split(' | '))
    if (!got) return 'no options'
    const said = reading(got, got.criteria.findIndex((q) => q.name === heading))
    return said === want ? null : said
  })

  // ── who comes first ──
  const who = ['Aspen', 'Birch', 'Elm']
  const facts: [string, string[]][] = [['Price', ['£100.60', '£100.30', '£100.00']], ['Rating', ['5', '6', '7']], ['Journey', ['3 h', '95 min', '2 h']]]
  const seen = new Set<string>()
  const turned = new Set<string>()
  for (const o of perms([0, 1, 2]))
    for (const on of [[0], [1], [2], [0, 1], [1, 0], [2, 1, 0], [0, 2]]) {
      const by = [
        readChoice(['Feature', ...o.map((i) => who[i])], facts.map(([n, v]) => [n, ...o.map((i) => v[i])]))!,
        readChoice(['Company', ...facts.map(([n]) => n)], o.map((i) => [who[i], ...facts.map(([, v]) => v[i])]))!,
      ].map((x) => rankChoice(x, { on }).order.map((i) => x.options[i].name).join(' > '))
      turned.add(`${on}: ${by[0] === by[1]}`)
      seen.add(`${on}: ${by[0]}`)
    }
  c.same('the order never depends on where an option stands, or which way the table lies', [seen.size, turned.size, [...turned].every((x) => x.endsWith('true'))], [7, 7, true])
  c.check('a price thirty pence lower is lower: the cheapest leads, in every order', [...seen].includes('0: Elm > Birch > Aspen'))

  const bare = line('Weight', ['1 kg', '2', '2.4 kg'])
  c.same('a figure without its unit is in the one the others name', bare.criteria[0].n, [1000, 2000, 2400])
  const gap = line('Price', ['£22', '£9', '—'])
  c.check('one without a figure never leads, and why is said', rankChoice(gap, { on: [0] }).first.join() === '1' && rankChoice(gap, { on: [0], out: [0, 1] }).first.length === 0)
  const range = line('Price', ['£40–60', '£51'])
  const ranged = rankChoice(range, { on: [0] })
  c.check('a range over £51 is not called the lowest: it counts by its middle, and that is said', ranged.best[0].length === 0 && names(range, ranged.maybe) === 'Birch' && takenAs(range, ranged) === '“£40–60” counts by its middle', JSON.stringify([ranged.best, ranged.maybe, takenAs(range, ranged)]))
  const plans = readChoice(['Feature', 'Small', 'Large'], [['Price', '€10', '€18'], ['Projects', '5', 'Unlimited']])!
  const many: Picked = { on: [0, 1], low: { 1: false } }
  c.check('“unlimited” is the most, and what it counts as is said', rankChoice(plans, { ...many, on: [1] }).first.join() === '1' && rankChoice(plans, many).fit.every((v) => v != null && Number.isFinite(v)) && takenAs(plans, rankChoice(plans, many)) === '“Unlimited” counts as twice the most given', JSON.stringify([rankChoice(plans, many), takenAs(plans, rankChoice(plans, many))]))

  const places = readChoice(...table(TABLES.places[0]))!
  const p: Picked = { on: [0, 2] }
  const r = rankChoice(places, p)
  c.same('what follows from two things that matter, in the table’s words', [names(places, r.first), whyFirst(places, r, r.first[0]), choiceText(places, p, r.first[0]), doubtText(places, p)], [
    'Valencia',
    'best on Rainy days in May, not on Cost per person',
    'Let’s go with Valencia. What matters to me, most important first: Cost per person (€439); Rainy days in May (5, lowest).',
    'I’m leaning towards Valencia. What matters to me, most important first: Cost per person (€439); Rainy days in May (5, lowest). What would speak against it?',
  ])
  const change = whatWouldChange(places, p)!
  c.check('what would turn it does turn it', !!change && rankChoice(places, putFirst(p, change.k)).first.join() === String(change.to) && change.to !== r.first[0], JSON.stringify(change))
  const level = readChoice(...table(TABLES.tied[0]))!
  const settle = whatSettles(level, { on: [0] })
  c.check('two that are level are both named, and only what tells them apart is offered', names(level, rankChoice(level, { on: [0] }).first) === 'Finch + Linden' && settle === 1 ? rankChoice(level, { on: [0, 1] }).first.length === 1 : settle == null, String(settle))
  c.check('what is ruled out is never first, and is named in the message', !rankChoice(places, { ...p, out: [1] }).first.includes(1) && / Ruled out: Valencia\.$/.test(choiceText(places, { ...p, out: [1] }, 0)))

  // ── a table redrawn while it is written ──
  const rows = [['Mon', '16'], ['Tue', '25'], ['Wed', '3']]
  c.check('a last figure that goes from 3 to 36 makes it another table: its order and its chart follow', tableKey(['Day', 'Orders'], rows) !== tableKey(['Day', 'Orders'], [...rows.slice(0, 2), ['Wed', '36']]) && tableKey(['Day', 'Orders'], rows) === tableKey(['Day', 'Orders'], rows.map((x) => [...x])))
  const ui = (f: string): string => fs.readFileSync(`src/renderer/src/components/iui/${f}`, 'utf8')
  const md = ui('MdTable.tsx')
  c.check('and everything worked out from a table hangs on that', /const key = tableKey\(labels, texts\)/.test(md) && (md.match(/\[(?:[\w.()]+, )*key(?:, [\w.()]+)*\]\)/g) || []).length === 4, String(md.match(/\[(?:[\w.()]+, )*key(?:, [\w.()]+)*\]\)/g)))

  // ── questions in an ordinary list ──
  const ask = (id: string): ReturnType<typeof readQuestions> => {
    const l = LISTS[id]
    return readQuestions(l.i.map((x) => (typeof x === 'string' ? { text: x, options: [] } : { text: x.t, lead: x.l, options: x.o || [] })), { before: l.b, after: l.a || '' }, l.asked)
  }
  all('a list of questions to the reader can be answered; one for others, for practice, quoted, in a letter or about secrets cannot', Object.entries(LISTS), (l, id) => (!!ask(id) === l.want ? null : l.want ? 'stays plain' : 'asks'))
  c.same('answers one click away come from the question itself', ['hotel', 'code', 'options', 'n_language', 'n_house', 'sizes'].map((id) => ask(id)!.map((q) => q.picks.join('/') || q.hint || '-').join(' | ')), [
    '- | - | - | Yes/No',
    'CSS variables/Tailwind | Yes/No | For example checkout, login | Yes/No',
    'Frankfurt/Dublin/Stockholm | -',
    'C++/Python/C# | As DD/MM/YYYY',
    'For example North End, Brightwater | Buying/Renting',
    'S/M/L | Slim/Regular | -',
  ])
  const hotel = ask('hotel')!
  c.same('the answers go under the number and the name of their question; what is open is left out', repliesText(hotel, { 0: { more: '12 to 15 May' }, 1: { pick: 'You decide', more: 'but Grace needs her own' }, 3: { pick: 'Yes' }, 2: { more: '  ' } }, { ordered: true }), '1. Dates: 12 to 15 May\n2. Rooms: You decide, but Grace needs her own\n4. Do you want me to ask for a workspace as well? Yes')
  c.same('a detail follows its pick', [replyWords({ pick: 'Yes', more: 'except on Friday' }), replyWords({ more: ' June ' }), replyWords(undefined)], ['Yes, except on Friday', 'June', ''])

  // ── a calculator ──
  const van = block<CalcBlock>({
    type: 'calc', title: 'Loan for the van',
    inputs: [{ name: 'price', label: 'Price', default: 28000, unit: '€' }, { name: 'down', label: 'Paid up front', type: 'range', min: 0, max: 20000, step: 500, default: 6000, unit: '€' }, { name: 'rate', label: 'Interest a year', type: 'range', min: 0, max: 12, step: 0.1, default: 5.4, unit: '%' }, { name: 'years', label: 'Years', type: 'select', default: 5, options: [{ label: '3', value: 3 }, { label: '5', value: 5 }, { label: '7', value: 7 }] }],
    outputs: [{ name: 'm', label: 'Each month', formula: 'rate == 0 ? (price-down)/(years*12) : (price-down)*(rate/1200)/(1-(1+rate/1200)^(-years*12))', format: 'money', unit: '€', main: true }, { label: 'Interest in total', formula: 'm*years*12-(price-down)', format: 'money', unit: '€' }],
  })
  const print = block<CalcBlock>({ type: 'calc', title: 'Print run', inputs: [{ name: 'n', label: 'Catalogues', type: 'range', min: 20, max: 220, step: 10, default: 120 }, { name: 'p', label: 'Print cost per copy', default: 3, unit: '£' }, { name: 'd', label: 'Delivery', default: 20, unit: '£' }], outputs: [{ label: 'Total', formula: 'n*p+d', format: 'money', unit: '£', main: true }, { label: 'Per copy with delivery', formula: '(n*p+d)/n', format: 'money', unit: '£' }] })
  const guests = block<CalcBlock>({ type: 'calc', inputs: [{ name: 'n', label: 'Guests', default: 40, min: 1, max: 200, step: 1 }, { name: 'c', label: 'Price of a box', default: 12, unit: '€' }, { name: 'x', label: 'Colour', default: 1 }], outputs: [{ label: 'Boxes', formula: 'ceil(n/12)', main: true }, { label: 'Cost', formula: 'ceil(n/12)*c', format: 'money', unit: '€' }] })
  const ways = (b: CalcBlock, at: number, typed: string): string => waysTo(b, startOf(b), at, typed).map((w) => `${b.inputs[w.input].label} ${w.to ?? 'cannot'}${w.beyond ? ' beyond' : ''}${w.gives != null ? ` gives ${w.gives.toFixed(2)}` : ''}`).join(', ')
  c.same('what each number would have to be: €400 a month, £500 in all, a third more than the slider holds', [ways(van, 0, '400'), ways(van, 0, '400.00'), ways(print, 0, '500'), ways(print, 0, '1000')], [
    'Price 27000, Paid up front 7000, Interest a year 3.5, Years 7 gives 315.10',
    'Price 26992, Paid up front 7008, Interest a year 3.478, Years 7 gives 315.10',
    'Catalogues 160, Print cost per copy 4, Delivery 140',
    'Print cost per copy 8.17, Delivery 640, Catalogues 327 beyond gives 1001.00',
  ])
  c.check('half a guest is never asked for, and a number the answer does not hang on is left out', ways(guests, 0, '5').startsWith('Guests 49') && !/Colour|Price of a box/.test(ways(guests, 0, '5')), ways(guests, 0, '5'))
  c.same('“not possible” is only said when it is: far past the slider is still said to be past it', [ways(print, 0, '20020'), ways(van, 0, '100')], ['Print cost per copy 166.67, Delivery 19660, Catalogues 6667 beyond gives 20021.00', 'Price 11250, Paid up front 22750 beyond, Interest a year cannot, Years cannot'])
  c.check('nothing is made of a target that is no number', waysTo(van, startOf(van), 0, 'abc').length === 0 && waysTo(van, startOf(van), 0, ' ').length === 0)
  const every = waysTo(van, startOf(van), 0, '400').filter((w) => w.to != null && w.gives == null).map((w) => runCalc(van, { ...startOf(van), [van.inputs[w.input].name]: w.to! })[0])
  c.check('each way does get there', every.length === 3 && every.every((v) => Math.abs(v - 400) <= 0.5), every.join())
  c.same('999 is kept as typed, said to be past the slider, and named in the message', [numbersOf(print, { n: '999' }).n, outside(print.inputs[0], 999), outside(print.inputs[0], 220), runCalc(print, numbersOf(print, { n: '999' }))[0]], [999, 'Past the slider’s end at 220. It counts as typed.', null, 3017])
  c.same('the message holds the numbers, the target and what they were compared with, once each', numbersText(print, { n: '999' }, [{}, { n: '200' }, { n: '200' }], { at: 0, typed: '3000' }), `${calcText(print, { ...startOf(print), n: 999 })}\n\nCatalogues is outside the range you gave (20 to 220).\n\nWhat I am aiming for: Total £3,000.\n\nWhat I compared it with:\n- Your first numbers: Total £380.00, Per copy with delivery £3.17\n- Catalogues 200: Total £620.00, Per copy with delivery £3.10`)
  c.same('a difference is the one between the figures on the screen', [moved(van.outputs[0], 419.2127, 400.1558), moved(van.outputs[1], 3152.76, 3009.35), moved(van.outputs[0], 419.21, 419.209), moved(van.outputs[0], NaN, 3)], ['€19.05 less', '€144 less', null, null])
  c.same('a version is named by what sets it apart', [versionName(van, { price: '32000', years: '7' }), versionName(van, { price: '28000' })], ['Price €32,000, Years 7', ''])

  // ── a comparison ──
  const trip = block<CompareBlock>({
    type: 'compare', title: 'Three places', criteria: [{ name: 'Cost', weight: 3 }, { name: 'Travel time', weight: 2 }, { name: 'Weather', weight: 1 }],
    options: [{ name: 'Ljubljana', scores: { Cost: 9, 'Travel time': 9, Weather: 5 }, pick: true }, { name: 'Valencia', scores: { Cost: 7, 'Travel time': 5, Weather: 9 } }, { name: 'Lisbon', scores: { Cost: 5, 'Travel time': 7, Weather: 8 } }],
  })
  const w = [3, 2, 1]
  const lead = leadOf(trip, w)!
  c.same('who leads, by how much and on what', [trip.options[lead.first].name, trip.options[lead.next].name, lead.by, lead.on.map((j) => trip.criteria![j].name), lead.against.map((j) => trip.criteria![j].name)], ['Ljubljana', 'Valencia', 1.6, ['Travel time', 'Cost'], ['Weather']])
  const even = [1, 1, 2]
  const turn = whatTurns(trip, even)
  c.check('the one change that turns it is the smallest, and does turn it', !!turn && standingOf(trip, even.map((v, j) => (j === turn.k ? turn.to : v))).best.join() === String(turn.first) && turn.first !== standingOf(trip, even).best[0], JSON.stringify([turn, turn && turnWords(trip, even, turn)]))
  c.same('what is ruled out comes last and is measured against nothing', standingOf(trip, w, [0]).order, [1, 2, 0])
  c.same('the decision goes out with what matters and what was ruled out', [goText(trip, 1, w, [2]), goText(trip, 0)], ['Three places: let’s go with Valencia. What matters to me most: Cost; also: Travel time; a little: Weather. Ruled out: Lisbon.', 'Three places: let’s go with Ljubljana.'])

  // ── the message box ──
  const draft = 'My own words.\n\nLet’s go with Valencia.\n\nMore of mine.'
  c.same('a passage changes where it stands, and goes without a trace', [withPassage(draft, 'Let’s go with Valencia.', 'Let’s go with Lisbon.'), withPassage(draft, 'Let’s go with Valencia.', '')], ['My own words.\n\nLet’s go with Lisbon.\n\nMore of mine.', 'My own words.\n\nMore of mine.'])
  const asked = '1. What is your budget? 5'
  const theirs = [`${asked}000 euros`, `${asked} thousand`, `1${asked}`, `${asked}000\n\n${asked}0`]
  c.same('words written straight on behind it make it the person’s', theirs.map((x) => withPassage(x, asked, 'x')), theirs)
  c.same('otherwise it is still the answer’s, also behind one that is not', [withPassage(`Hi! ${asked} \nThanks`, asked, 'x'), withPassage(`${asked}000\n\n${asked}`, asked, 'x'), passageAt('', asked), passageAt('a', '')], ['Hi! x \nThanks', `${asked}000\n\nx`, -1, -1])
  c.check('once a word of it is the person’s, nothing touches it', withPassage(draft.replace('go with', 'maybe go with'), 'Let’s go with Valencia.', 'x') === draft.replace('go with', 'maybe go with'))
  const composer = fs.readFileSync('src/renderer/src/components/chat/Composer.tsx', 'utf8')
  c.check('the box replaces only a passage that is there word for word; anything else is added after the draft', /const own = data\.instead && passageAt\(textRef\.current, data\.instead\) >= 0 \? data\.instead : ''/.test(composer) && /if \(own\) setText\(prev => withPassage\(prev, own, data\.text\)\)/.test(composer))
  c.check('nothing new can send: only a form’s own button, choices and a mini app the reader allowed do', ['Choose.tsx', 'Questions.tsx', 'ShowAs.tsx', 'Calc.tsx', 'Compare.tsx', 'MdTable.tsx', 'Table.tsx', 'Chart.tsx', 'asked.ts'].every((f) => !/useAnswer|\.send\(|\bsend\b\s*[:(]/.test(ui(f))))

  // ── a form of answer, asked for in plain words ──
  const one = withForm('Which van should we rent?', 'compare')
  c.same('a sentence after what is written, changed for another form and taken back out', [one, withForm(one, 'chart'), withForm(one, 'compare'), askedForm(one)?.id, withForm('', 'table')], ['Which van should we rent?\n\nAnswer as a comparison I can weigh by what matters to me.', 'Which van should we rent?\n\nAnswer with a chart of the figures.', 'Which van should we rent?', 'compare', '\n\nAnswer as a table.'])
  c.check('no form’s sentence stands in another one’s', FORMS.every((f) => FORMS.every((g) => f === g || !f.ask.includes(g.ask))))
  c.same('an earlier answer is named by its first words, without its marks', [named('## Two vans\n\nThe **Vito** is cheaper.'), named('```ui\n{}\n```\nThe Vito is [cheaper](https://example.com) this week.'), named('')], ['your answer “Two vans”', 'your answer “The Vito is cheaper this week”', 'that answer'])
  c.same('the forms that fit come first', [suits(`Three places fit, and I would recommend one.\n\n${TABLES.places[0].replace('\n', '\n| --- | --- | --- | --- |\n')}`)[0], suits('1. Open the file\n2. Make a copy\n3. Save it')[0], suits('It is sunny today.')], ['compare', 'steps', []])

  c.check('a report with a table or a list of questions keeps what is done in it', canAnswer('| A | B |\n| --- | --- |\n| 1 | 2 |') && canAnswer('1. Which day?\n2. How many?') && !canAnswer('Just words. Really?'))
}

export default checks
