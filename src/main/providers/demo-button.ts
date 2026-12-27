// The demo team's job that comes back: last week's numbers from a file into a page. The files, the page, the saved
// steps and every later run are real; only who does it is played.
import fs from 'node:fs'
import path from 'node:path'

const GOODS: [string, number][] = [['Rye bread', 4.2], ['Poppy roll', 0.95], ['Butter cake', 3.6], ['Seed loaf', 5.1], ['Cinnamon bun', 2.4], ['Baguette', 2.1]]
const SHOPS = ['Hafen', 'Altstadt', 'Bahnhof']

/** One made-up week, the same every time it is asked for. */
function week(n: number): string {
  let seed = n * 7919
  const r = (k: number): number => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 8) % k
  const start = Date.UTC(2026, 11, 28) + (n - 53) * 7 * 864e5
  const rows = ['date,shop,article,pieces,unit_price']
  for (let d = 0; d < 7; d++) for (const s of SHOPS) for (const [i, [a, p]] of GOODS.entries()) rows.push([new Date(start + d * 864e5).toISOString().slice(0, 10), s, a, 12 + r(50) + (i === n % GOODS.length ? 25 : 0), p.toFixed(2)].join(','))
  return `${rows.join('\n')}\n`
}

const SUMS = `import fs from 'node:fs'
import path from 'node:path'
const { week } = JSON.parse(fs.readFileSync('in.json', 'utf8'))
const over = (why) => { console.error('HAND OVER: ' + why); process.exit(3) }
const [head, ...lines] = fs.readFileSync(week, 'utf8').trim().split(/\\r?\\n/)
const names = head.split(',')
const at = Object.fromEntries(['date', 'shop', 'article', 'pieces', 'unit_price'].map((n) => [n, names.indexOf(n)]))
const rows = lines.map((l, i) => {
  const c = l.split(',')
  const pieces = Number(c[at.pieces]), price = Number(c[at.unit_price])
  if (!c[at.shop] || Number.isNaN(pieces) || Number.isNaN(price)) over('Line ' + (i + 2) + ' of the file cannot be read.')
  return { date: c[at.date], shop: c[at.shop], article: c[at.article], pieces, cents: Math.round(pieces * price * 100) }
})
const sum = (key, field) => Object.entries(rows.reduce((o, r) => ({ ...o, [r[key]]: (o[r[key]] || 0) + r[field] }), {}))
const number = /w(\\d+)/i.exec(path.basename(week))?.[1]
if (!number) over('The name of the file does not say which week it is.')
fs.writeFileSync('facts.json', JSON.stringify({ week: Number(number), total: rows.reduce((a, r) => a + r.cents, 0), shops: sum('shop', 'cents'), days: sum('date', 'cents'), best: sum('article', 'pieces').map(([article, pieces]) => ({ article, pieces })).sort((a, b) => b.pieces - a.pieces).slice(0, 5) }, null, 1))
`

const PAGE = `import fs from 'node:fs'
import path from 'node:path'
const { out } = JSON.parse(fs.readFileSync('in.json', 'utf8'))
const f = JSON.parse(fs.readFileSync('facts.json', 'utf8'))
const { sentence } = JSON.parse(fs.readFileSync('words.json', 'utf8'))
const euro = (c) => (c / 100).toLocaleString('en-GB', { minimumFractionDigits: 2 }) + ' €'
const most = Math.max(...f.days.map((d) => d[1]))
const day = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })
const page = fs.readFileSync(path.join(import.meta.dirname, 'page.html'), 'utf8')
  .replaceAll('[week]', f.week).replace('[total]', euro(f.total)).replace('[sentence]', sentence)
  .replace('[shops]', f.shops.map(([n, c]) => '<tr><td>' + n + '</td><td>' + euro(c) + '</td></tr>').join(''))
  .replace('[days]', f.days.map(([d, c]) => '<div><i style="height:' + Math.round(c / most * 120) + 'px"></i><b>' + euro(c) + '</b><span>' + day(d) + '</span></div>').join(''))
  .replace('[best]', f.best.map((b) => '<li><span>' + b.article + '</span><b>' + b.pieces + '</b></li>').join(''))
fs.writeFileSync(path.join(out, 'weekly-w' + f.week + '.html'), page)
`

const HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Week [week]</title><style>
body{margin:0;background:#f6efe4;color:#3b2a1c;font:16px/1.5 Georgia,serif}main{max-width:760px;margin:0 auto;padding:56px 32px}
h1{font-size:20px;font-weight:400;margin:0;color:#8a6a4a}.sum{font-size:72px;line-height:1.1;letter-spacing:-.03em;margin:6px 0 12px}.say{font-size:20px;max-width:32em;margin:0 0 44px}
.days{display:grid;grid-template-columns:repeat(7,1fr);gap:10px;align-items:end;margin-bottom:44px}.days div{text-align:center;font:12px/1.4 system-ui;color:#8a6a4a}.days i{display:block;border-radius:8px 8px 3px 3px;background:#c8763a;margin-bottom:8px}.days b{display:block;color:#3b2a1c}
.two{display:grid;grid-template-columns:1fr 1fr;gap:44px}h2{font-size:15px;color:#8a6a4a;font-weight:400;border-bottom:1px solid #dccab2;padding-bottom:8px}table{width:100%;border-collapse:collapse}td{padding:7px 0}td+td{text-align:right}ol{margin:0;padding:0;list-style:none}li{display:flex;justify-content:space-between;padding:7px 0}
@media(max-width:560px){.two{grid-template-columns:1fr}.sum{font-size:46px}.days b{display:none}}
</style></head><body><main><h1>Takings of week [week]</h1><div class="sum">[total]</div><p class="say">[sentence]</p><div class="days">[days]</div><div class="two"><section><h2>By shop</h2><table>[shops]</table></section><section><h2>Sold most, in pieces</h2><ol>[best]</ol></section></div></main></body></html>
`

export const WEEKLY_REQUEST = 'Make a page from last week\'s sales, sales/2026-w48.csv, that I can print and hang up: the total, each day, each shop, the best sellers, and one sentence on what stands out. Call it weekly-w48.html.'
export const isWeekly = (text: string): boolean => /sales[\\/]2026-w48\.csv/i.test(text)
export const wantsButton = (text: string): boolean => /keep the job you just finished as a button/.test(text.slice(0, 300))

/** The person's files, put there before the demo team starts. Three weeks, and one the shop system writes differently. */
export function layWeeks(cwd: string): void {
  const dir = path.join(cwd, 'sales')
  fs.mkdirSync(dir, { recursive: true })
  for (const n of [48, 49, 50]) fs.writeFileSync(path.join(dir, `2026-w${n}.csv`), week(n))
  fs.writeFileSync(path.join(dir, '2026-w51.csv'), week(51).replace('pieces', 'quantity').replace(/,/g, ';'))
}

/** The page as the demo team makes it the first time: worked out from the file, like every later one. */
export function firstPage(cwd: string): { path: string; html: string } {
  const rows = fs.readFileSync(path.join(cwd, 'sales/2026-w48.csv'), 'utf8').trim().split('\n').slice(1).map((l) => l.split(','))
  const sum = (key: number, of: (r: string[]) => number): [string, number][] => {
    const m = new Map<string, number>()
    for (const r of rows) m.set(r[key], (m.get(r[key]) || 0) + of(r))
    return [...m]
  }
  const cents = (r: string[]): number => Math.round(Number(r[3]) * Number(r[4]) * 100)
  const euro = (c: number): string => `${(c / 100).toLocaleString('en-GB', { minimumFractionDigits: 2 })} €`
  const days = sum(0, cents)
  const most = Math.max(...days.map((d) => d[1]))
  const best = sum(2, (r) => Number(r[3])).sort((a, b) => b[1] - a[1]).slice(0, 5)
  const html = HTML.replaceAll('[week]', '48').replace('[total]', euro(rows.reduce((a, r) => a + cents(r), 0))).replace('[sentence]', `${best[0][0]} was the favourite of the week, with ${best[0][1]} sold.`)
    .replace('[shops]', sum(1, cents).map(([n, c]) => `<tr><td>${n}</td><td>${euro(c)}</td></tr>`).join(''))
    .replace('[days]', days.map(([d, c]) => `<div><i style="height:${Math.round((c / most) * 120)}px"></i><b>${euro(c)}</b><span>${new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })}</span></div>`).join(''))
    .replace('[best]', best.map(([a, n]) => `<li><span>${a}</span><b>${n}</b></li>`).join(''))
  return { path: path.join(cwd, 'weekly-w48.html'), html }
}

/** What the demo agent hands over when the job is kept. */
export const weeklySteps = (): { button: string; files: { name: string; text: string }[] } => ({
  button: JSON.stringify({
    name: 'Weekly shop page', does: 'Makes the printable page of a week’s takings from the sales file.',
    asks: [{ id: 'week', label: 'This week’s sales file', kind: 'file', first: 'sales/2026-w48.csv' }], uses: [],
    steps: [
      { id: 'facts', kind: 'script', says: 'Adds up the week by day, shop and article', run: ['node', 'sums.mjs'] },
      { id: 'words', kind: 'ask', says: 'Finds the one sentence that stands out', prompt: 'Write the one sentence that stands out in this week of a bakery, for a page that hangs in the shop.', about: ['facts.json'], fields: { sentence: 'one sentence of at most 20 words' } },
      { id: 'page', kind: 'script', says: 'Fills the page', run: ['node', 'page.mjs'] },
    ],
    made: ['weekly-w48.html'],
  }, null, 1),
  files: [{ name: 'sums.mjs', text: SUMS }, { name: 'page.mjs', text: PAGE }, { name: 'page.html', text: HTML }],
})
