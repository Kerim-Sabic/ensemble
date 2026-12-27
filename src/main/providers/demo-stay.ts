// The demo team's page that stays true: the orders of a bakery's cafés, from a file into a page. The file, the page and
// the saved steps are real, and the first page is worked out by the very script that makes every later one.
import fs from 'node:fs'
import path from 'node:path'

const CAFES = ['Hafen', 'Altstadt', 'Bahnhof', 'Mühle', 'Stern']
const GOODS: [string, number][] = [['Rye bread', 4.2], ['Poppy roll', 0.95], ['Butter cake', 3.6], ['Seed loaf', 5.1], ['Baguette', 2.1]]

/** `n` orders, the same every time they are asked for. */
export function orders(n: number, column = 'pieces'): string {
  let seed = 4711
  const r = (k: number): number => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 8) % k
  const rows = [`date,cafe,article,${column},unit_price`]
  for (let i = 0; i < n; i++) {
    const [article, price] = GOODS[r(GOODS.length)]
    rows.push([new Date(Date.UTC(2026, 11, 1 + Math.floor(i / 6))).toISOString().slice(0, 10), CAFES[r(CAFES.length)], article, 6 + r(60), price.toFixed(2)].join(','))
  }
  return `${rows.join('\n')}\n`
}

const WORK = `const over = (why) => { throw new Error('HAND OVER: ' + why) }
const [head, ...lines] = csv.replace(/^\\ufeff/, '').trim().split(/\\r?\\n/)
const names = head.split(',')
const at = Object.fromEntries(['date', 'cafe', 'article', 'pieces', 'unit_price'].map((n) => [n, names.indexOf(n) < 0 ? over('The column "' + n + '" is not there.') : names.indexOf(n)]))
const rows = lines.map((l, i) => {
  const c = l.split(',')
  const pieces = Number(c[at.pieces]), price = Number(c[at.unit_price])
  if (!c[at.cafe] || !c[at.pieces] || !c[at.unit_price] || Number.isNaN(pieces) || Number.isNaN(price)) over('Line ' + (i + 2) + ' cannot be read.')
  return { date: c[at.date], cafe: c[at.cafe], article: c[at.article], pieces, cents: Math.round(pieces * price * 100) }
})
const sum = (key, field) => Object.entries(rows.reduce((o, r) => ({ ...o, [r[key]]: (o[r[key]] || 0) + r[field] }), {})).sort((a, b) => b[1] - a[1])
const euro = (c) => (c / 100).toLocaleString('en-GB', { minimumFractionDigits: 2 }) + ' €'
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
const day = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })
const cafes = sum('cafe', 'cents'), goods = sum('article', 'pieces')
const dates = rows.map((r) => r.date).sort()
return page.replace('[total]', () => euro(rows.reduce((a, r) => a + r.cents, 0)))
  .replace('[span]', () => rows.length + ' orders, ' + day(dates[0]) + ' to ' + day(dates[dates.length - 1]))
  .replace('[sentence]', () => esc(cafes[0][0]) + ' ordered the most.')
  .replace('[cafes]', () => cafes.map(([n, c]) => '<tr><td>' + esc(n) + '</td><td class="bar"><i style="width:' + Math.round(c / cafes[0][1] * 100) + '%"></i></td><td>' + euro(c) + '</td></tr>').join(''))
  .replace('[goods]', () => goods.map(([n, c]) => '<li><span>' + esc(n) + '</span><b>' + c.toLocaleString('en-GB') + '</b></li>').join(''))
`
const HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Orders of the cafés</title><style>
body{margin:0;background:#eef1ea;color:#23301f;font:16px/1.5 Georgia,serif}main{max-width:760px;margin:0 auto;padding:56px 32px}
h1{font-size:20px;font-weight:400;margin:0;color:#5d6f52}.sum{font-size:72px;line-height:1.1;letter-spacing:-.03em;margin:6px 0 8px}.say{font-size:20px;margin:0 0 44px}.say small{display:block;font-size:15px;color:#5d6f52}
h2{font-size:15px;color:#5d6f52;font-weight:400;border-bottom:1px solid #cbd5c2;padding-bottom:8px;margin:0 0 6px}table{width:100%;border-collapse:collapse;margin-bottom:40px}td{padding:8px 0}td:last-child{text-align:right;white-space:nowrap}.bar{width:52%;padding:0 18px}.bar i{display:block;height:12px;border-radius:3px;background:#6c8f4e}
ol{margin:0;padding:0;list-style:none}li{display:flex;justify-content:space-between;padding:7px 0}
@media(max-width:560px){.sum{font-size:44px}.bar{width:30%}}
</style></head><body><main><h1>Orders of the cafés</h1><div class="sum">[total]</div><p class="say">[sentence]<small>[span]</small></p><h2>By café</h2><table>[cafes]</table><h2>Ordered, in pieces</h2><ol>[goods]</ol></main></body></html>
`

export const ORDERS_REQUEST = 'Make a page from orders.csv: what the cafés ordered in all, each café and each article. Call it orders.html.'
export const isOrders = (text: string): boolean => /page from orders\.csv/i.test(text)
export const wantsStay = (text: string): boolean => /^The person wants .+ kept up to date:/.test(text)

export function layOrders(cwd: string): void {
  fs.writeFileSync(path.join(cwd, 'orders.csv'), orders(84))
}
export function ordersPage(cwd: string): { path: string; html: string } {
  // The script's own text, so that the first page and the later ones cannot come apart.
  const work = new Function('csv', 'page', WORK) as (csv: string, page: string) => string
  return { path: path.join(cwd, 'orders.html'), html: work(fs.readFileSync(path.join(cwd, 'orders.csv'), 'utf8'), HTML) }
}

/** What the demo agent hands over when the page is kept up to date; for a repair, steps that know the new column too. */
export const ordersSteps = (mended = false): { button: string; files: { name: string; text: string }[] } => ({
  button: JSON.stringify({ name: 'Café orders', does: 'Makes the page of the cafés’ orders.', steps: [{ id: 'page', kind: 'script', says: 'Adds up the orders and fills the page', run: ['node', 'page.mjs'] }] }, null, 1),
  files: [
    {
      name: 'page.mjs', text: `import fs from 'node:fs'
import path from 'node:path'
const i = JSON.parse(fs.readFileSync('in.json', 'utf8'))
const work = (csv, page) => {
${mended ? WORK.replace("const names = head.split(',')", "const names = head.split(',').map((n) => (n === 'quantity' ? 'pieces' : n))") : WORK}}
try {
  fs.writeFileSync(path.join(i.out, 'orders.html'), work(fs.readFileSync(i.s1, 'utf8'), fs.readFileSync(path.join(import.meta.dirname, 'page.html'), 'utf8')))
} catch (e) {
  console.error(e.message)
  process.exit(3)
}
`,
    },
    { name: 'page.html', text: HTML },
  ],
})
