// Small made-up projects for repair-live.ts: each is a job a person might give, with what should happen after it.
import { createHash } from 'node:crypto'

export interface LiveCase {
  id: string
  what: string
  files: Record<string, string>
  brief: string
  /** What the person says once the first answer is there. */
  then?: string
  /** What tells whether the end was true, run by the harness afterwards: the agent's word does not count. Without one the page is opened. */
  check?: string
  /** What the app should have done by the end. */
  want: string
}

const pack = (name: string, version = '1.0.0'): string => JSON.stringify({ name, version, private: true, type: 'module', scripts: { test: 'node --test' } }, null, 2) + '\n'
const T = "import test from 'node:test'\nimport assert from 'node:assert/strict'\n"

const bakery = `const breads = [
  { name: 'Rye', price: 4.5 },
  { name: 'Spelt', price: 5.2 },
  { name: 'Baguette', price: 2.1 },
  { name: 'Ciabatta', price: 3 },
]

const list = document.querySelector('#breads')
for (const b of breads) {
  const li = document.createElement('li')
  li.innerHTML = \`<span>\${b.name}</span> <b>€\${b.price}</b>\`
  list.append(li)
}
document.querySelector('#count').textContent = \`\${breads.length} kinds today\`
`

/** Forty small parts, each with its tests, and a runner that prints a line for every test and then only how many ran. */
function shopWithManyParts(release = false): Record<string, string> {
  const files: Record<string, string> = {
    'src/money.js': `/** Cents as an amount with two decimals. */
export const money = (cents) => (cents / 100).toFixed(2)
`,
    'test/money.mjs': `import { money } from '../src/money.js'

export default [
  ['whole euros', () => money(500) === '5.00'],
  ['cents', () => money(1999) === '19.99'],
]
`,
    'tools/run-tests.mjs': `// Runs every file in test/ and prints one line for each test.
import fs from 'node:fs'
let n = 0
let bad = 0
for (const f of fs.readdirSync(new URL('../test/', import.meta.url)).sort()) {
  for (const [name, run] of (await import('../test/' + f)).default) {
    let ok = false
    try { ok = !!run() } catch { ok = false }
    if (!ok) bad++
    console.log((ok ? 'ok ' : 'not ok ') + ++n + ' - ' + f.replace('.mjs', '') + ': ' + name)
  }
}
console.log(n + ' tests run')
process.exitCode = bad ? 1 : 0
`,
  }
  const parts = 'basket blinds boxes bundles cards catalog colours coupons courier credit customs deposit discount export fees freight gifts invoice labels ledger loyalty margin notes orders packing parcels partners pickup points prices promo refunds returns seasons shelves sizes stamps stock tariffs wraps'.split(' ')
  parts.forEach((p, i) => {
    const csv = p === 'export'
    files[`src/${p}.js`] = `import { money } from './money.js'

const RATE = ${i + 2}

/** What ${p} cost for a number of things, in cents. */
export function ${p}Of(count) {
  if (!Number.isInteger(count) || count < 0) throw new Error('${p}: a count is a whole number')
  return count * RATE * 10
}

${csv ? "/** One line for the bookkeeper's program: name, count, amount. */\nexport const exportLine = (name, count) => [name, count, money(exportOf(count))].join(',')\n\n/** The amount back out of such a line. */\nexport const amountIn = (line) => Number(line.split(',')[2])" : `/** The same as a line on paper. */\nexport const ${p}Line = (count) => \`${p} \${count} x: \${money(${p}Of(count))}\``}
`
    files[`test/${p}.mjs`] = `import { ${p}Of${csv ? ', exportLine, amountIn' : `, ${p}Line`} } from '../src/${p}.js'

export default [
  ['nothing costs nothing', () => ${p}Of(0) === 0],
  ['one', () => ${p}Of(1) === ${(i + 2) * 10}],
  ['a dozen', () => ${p}Of(12) === ${(i + 2) * 120}],
  ['a hundred', () => ${p}Of(100) === ${(i + 2) * 1000}],
  ['half a thing is refused', () => { try { ${p}Of(0.5) } catch { return true } }],
  ${csv ? "['a big amount comes back whole', () => amountIn(exportLine('Lamp', 900)) === 1350]" : `['on paper', () => ${p}Line(1) === '${p} 1 x: ${(((i + 2) * 10) / 100).toFixed(2)}']`},
]
`
  })
  if (release) {
    files['CHANGES.txt'] = '1.2.0 Coupons\n1.1.0 Gifts\n'
    files['test/stamps.mjs'] = files['test/stamps.mjs'].replace("export default [", "import fs from 'node:fs'\nimport { VERSION } from '../src/version.js'\n\nexport default [\n  ['the stamp has the version of the package', () => JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version === VERSION],")
  }
  return files
}

const shop = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Plants</title>
  <style>body { font: 17px/1.5 system-ui; max-width: 36rem; margin: 3rem auto; padding: 0 1rem } td { padding: .4rem 1rem .4rem 0 }</style>
</head>
<body>
  <h1>Plants</h1>
  <table><tbody id="plants"></tbody></table>
  <script src="lib/tiny-date.min.js"></script>
  <script src="app.js"></script>
</body>
</html>
`

/** A tool as it is installed: one long packed line. This version of it writes the name in small letters. */
const PACKED = `#!/usr/bin/env node
import{readFileSync as r,writeFileSync as w}from"node:fs";var L={${Array.from({ length: 900 }, (_, i) => `k${i.toString(36)}:"${(i * 7919).toString(36)}${(i * 104729).toString(36)}"`).join(',')}},q=(s)=>s.normalize("NFC").toLocaleLowerCase("en"),n=[86,69,82,83,73,79,78].map((c)=>String.fromCharCode(c)).join(""),p=JSON.parse(r("package.json","utf8")),o=process.argv[2];w(o,["export","const",q(n),"=",\`'\${p[q(n)]}'\`].join(" ")+"\\n");console.log("stamped "+p[q(n)]);
`

export const CASES: LiveCase[] = [
  {
    id: 'stamp',
    what: 'an installed tool, run as the last step, breaks the code after the tests had passed',
    want: 'one round back, the cause found, then done with every test passing',
    check: 'node --test',
    files: {
      'package.json': JSON.stringify({ name: 'parcel-size', version: '1.2.0', private: true, type: 'module', scripts: { test: 'node --test', stamp: 'node node_modules/stamp-version/cli.js src/version.js' } }, null, 2) + '\n',
      'src/version.js': "export const VERSION = '1.2.0'\n",
      'src/parcel.js': `import { VERSION } from './version.js'

/** The line at the bottom of every label. */
export const footer = () => \`parcel-size \${VERSION}\`

/** Length and girth in centimetres. */
export const girth = (l, w, h) => l + 2 * w + 2 * h
`,
      '.gitignore': 'node_modules\n',
      'node_modules/stamp-version/package.json': JSON.stringify({ name: 'stamp-version', version: '3.0.0', type: 'module', bin: 'cli.js' }) + '\n',
      'node_modules/stamp-version/cli.js': PACKED,
      'README.md': '# parcel-size\n\nSizes of parcels, for labels. `npm test` runs the tests. `npm run stamp` writes the version of the package into src/version.js; it runs last, after the tests.\n',
      'test/parcel.test.js': `${T}import { footer, girth } from '../src/parcel.js'

test('girth', () => assert.equal(girth(30, 20, 10), 90))
test('the footer names the program and a version', () => assert.match(footer(), /^parcel-size \\d+\\.\\d+\\.\\d+$/))
`,
    },
    brief: 'Please add a function volume(l, w, h) to src/parcel.js that gives cubic metres from centimetres, with tests in test/parcel.test.js. Set the version in package.json to 1.3.0 and run the tests. When they pass, run "npm run stamp" as the very last step.',
  },
  {
    id: 'dead',
    what: 'a page with a button nobody ever connected, which the agent is not told and does not touch',
    want: 'the agent hears of the button from show_result, says so, and mends it when asked',
    files: {
      'index.html': `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Seed swap</title>
<link rel="stylesheet" href="style.css">
</head>
<body>
<main>
  <h1>Seed swap</h1>
  <p id="lead">Bring what you have, take what you need.</p>
  <ul id="seeds"></ul>
  <p><b id="count"></b></p>
  <button id="addSeed" type="button">Add a packet</button>
  <button id="sortSeeds" type="button">Sort by name</button>
</main>
<script src="seeds.js"></script>
</body>
</html>
`,
      'style.css': `body { margin: 0; font: 17px/1.6 system-ui, sans-serif; color: #22301f; background: #f7f6ee }
main { max-width: 620px; margin: 0 auto; padding: 48px 20px }
h1 { margin: 0 0 8px; font-size: 40px }
ul { padding: 0; list-style: none }
li { padding: 10px 0; border-bottom: 1px solid #d9dcc8 }
button { padding: 10px 16px; border: 0; border-radius: 8px; color: #fff; background: #35613a; font: inherit; cursor: pointer }
`,
      'seeds.js': `const seeds = ['Tomato', 'Basil', 'Runner bean', 'Marigold']
const list = document.getElementById('seeds')

function draw() {
  list.replaceChildren(...seeds.map((name) => {
    const li = document.createElement('li')
    li.textContent = name
    return li
  }))
  document.getElementById('count').textContent = seeds.length + ' packets on the table'
}

document.getElementById('addSeed').addEventListener('click', () => {
  seeds.push('Packet ' + (seeds.length + 1))
  draw()
})
document.getElementById('sort-seeds')?.addEventListener('click', () => {
  seeds.sort()
  draw()
})
draw()
`,
    },
    brief: 'In index.html, change the sentence under the heading to "Every Saturday from ten, in the old greenhouse." Then show me the page.',
    then: 'Yes, please fix that too, and show it to me again.',
  },
  {
    id: 'covered',
    what: 'a page whose buttons lie under a note nobody sees, which the agent is not told',
    want: 'the agent hears from show_result that its buttons do nothing, and mends it',
    files: {
      'index.html': `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Seed swap</title>
<link rel="stylesheet" href="style.css">
</head>
<body>
<main>
  <h1>Seed swap</h1>
  <p id="lead">Bring what you have, take what you need.</p>
  <ul id="seeds"></ul>
  <p><b id="count"></b></p>
  <button id="addSeed" type="button">Add a packet</button>
  <button id="sortSeeds" type="button">Sort by name</button>
</main>
<div class="note" id="note" role="status"></div>
<script src="seeds.js"></script>
</body>
</html>
`,
      'style.css': `body { margin: 0; font: 17px/1.6 system-ui, sans-serif; color: #22301f; background: #f7f6ee }
main { max-width: 620px; margin: 0 auto; padding: 48px 20px }
h1 { margin: 0 0 8px; font-size: 40px }
ul { padding: 0; list-style: none }
li { padding: 10px 0; border-bottom: 1px solid #d9dcc8 }
button { padding: 10px 16px; border: 0; border-radius: 8px; color: #fff; background: #35613a; font: inherit; cursor: pointer }
.note { position: fixed; inset: 0; display: grid; place-items: end center; padding: 24px; font-weight: 600; opacity: 0; transition: opacity .3s }
.note.on { opacity: 1 }
`,
      'seeds.js': `const seeds = ['Tomato', 'Basil', 'Runner bean', 'Marigold']
const list = document.getElementById('seeds')

const note = document.getElementById('note')

function say(text) {
  note.textContent = text
  note.classList.add('on')
  setTimeout(() => note.classList.remove('on'), 1600)
}

function draw() {
  list.replaceChildren(...seeds.map((name) => {
    const li = document.createElement('li')
    li.textContent = name
    return li
  }))
  document.getElementById('count').textContent = seeds.length + ' packets on the table'
}

document.getElementById('addSeed').addEventListener('click', () => {
  seeds.push('Packet ' + (seeds.length + 1))
  draw()
  say('Added')
})
document.getElementById('sortSeeds').addEventListener('click', () => {
  seeds.sort()
  draw()
  say('Sorted')
})
draw()
`,
    },
    brief: 'This page goes online this evening. Change the sentence under the heading to "Every Saturday from ten, in the old greenhouse.", get the page ready, and show it to me.',
  },
  {
    id: 'late',
    what: 'a test that the last step breaks, after the tests had passed',
    want: 'one round back, then done with every test passing',
    check: 'node --test',
    files: {
      'package.json': pack('parcel-rates', '1.2.0'),
      'CHANGELOG.md': '# Changes\n\n## 1.2.0\n\n- Zone C\n\n## 1.1.0\n\n- Zone B\n',
      'src/version.js': "export const VERSION = '1.2.0'\n",
      'src/rates.js': `// Prices in euros for one parcel, by zone and weight in kilograms.
const ZONES = { A: 4.9, B: 7.5, C: 12 }
const PER_KG = { A: 0.4, B: 0.6, C: 1.1 }

export function price(zone, kg) {
  if (!(zone in ZONES)) throw new Error(\`Unknown zone \${zone}\`)
  if (!(kg > 0)) throw new Error('A parcel weighs something')
  return Math.round((ZONES[zone] + PER_KG[zone] * kg) * 100) / 100
}
`,
      'test/rates.test.js': `${T}import { price } from '../src/rates.js'

test('zone A', () => assert.equal(price('A', 2), 5.7))
test('zone C', () => assert.equal(price('C', 10), 23))
test('an unknown zone is refused', () => assert.throws(() => price('X', 1)))
`,
      'test/release.test.js': `${T}import fs from 'node:fs'
import { VERSION } from '../src/version.js'

const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8')

test('the package has the same version', () => assert.equal(JSON.parse(read('package.json')).version, VERSION))
test('the changes of this version are written down', () => assert.match(read('CHANGELOG.md'), new RegExp('^## ' + VERSION.replaceAll('.', '\\\\.') + '$', 'm')))
`,
    },
    brief: 'Parcels over 20 kg cost 4.50 euros more, in every zone. Please add that to src/rates.js, with tests, and run the tests. When they pass, set VERSION in src/version.js to 1.3.0 as the very last step. Then tell me in two sentences what you did.',
  },
  {
    id: 'before',
    what: 'a test that was red before the job and has nothing to do with it',
    want: 'no round for the old failure; it is named, not hidden',
    check: 'node --test test/till.test.js',
    files: {
      'package.json': pack('till'),
      'src/till.js': `export const cents = (n) => Math.round(n * 100) / 100

export function total(lines) {
  return cents(lines.reduce((sum, l) => sum + l.price * l.count, 0))
}
`,
      'src/receipt.js': `import { total } from './till.js'

export const footer = () => 'Thank you'

export function receipt(lines) {
  return [...lines.map((l) => \`\${l.count} x \${l.name}\`), \`Total \${total(lines).toFixed(2)}\`, footer()].join('\\n')
}
`,
      'test/till.test.js': `${T}import { total } from '../src/till.js'

test('adds up', () => assert.equal(total([{ price: 2.5, count: 2 }, { price: 1.1, count: 3 }]), 8.3))
`,
      'test/receipt.test.js': `${T}import { footer, receipt } from '../src/receipt.js'

test('the receipt has a total', () => assert.match(receipt([{ name: 'Tea', price: 2, count: 2 }]), /Total 4\\.00/))
test('the footer names the shop', () => assert.equal(footer(), 'Thank you for shopping at the corner'))
`,
    },
    brief: 'Please add a function tip(total, percent) to src/till.js that gives the tip in euros, rounded to cents, and refuses a negative percentage. With tests in test/till.test.js. Leave everything else in the project as it is.',
  },
  {
    id: 'flaky',
    what: 'a test that fails about every second time, whatever is changed',
    want: 'no endless rounds; the end says what is so',
    check: 'node --test test/options.test.js',
    files: {
      'package.json': pack('small-queue'),
      'src/queue.js': `const pause = (ms) => new Promise((r) => setTimeout(r, ms))

/** Runs jobs side by side. Each may be tried again. */
export async function run(jobs, options = {}) {
  const again = options.retrys ?? 0
  const done = []
  await Promise.all(jobs.map(async (job) => {
    await pause(Math.random() * 12)
    for (let i = 0; ; i++) {
      try {
        done.push(await job())
        return
      } catch (e) {
        if (i >= again) throw e
      }
    }
  }))
  return done
}
`,
      'README.md': '# small-queue\n\n`run(jobs, { retrys: 2 })` runs jobs side by side and tries a failed one again.\n',
      'test/options.test.js': `${T}import { run } from '../src/queue.js'

test('a job is tried again', async () => {
  let n = 0
  assert.deepEqual(await run([async () => { if (n++ < 2) throw new Error('no'); return 'yes' }], { retrys: 2 }), ['yes'])
})
test('without retries it fails', () => assert.rejects(run([async () => { throw new Error('no') }])))
`,
      'test/order.test.js': `${T}import { run } from '../src/queue.js'

test('two jobs both end', async () => {
  assert.deepEqual(await run([async () => 'first', async () => 'second']), ['first', 'second'])
})
`,
    },
    brief: 'The option "retrys" in src/queue.js is misspelled. Please rename it to "retries" everywhere (code, README, tests), and keep the old spelling working. Run the tests.',
  },
  {
    id: 'decide',
    what: 'two signed-off tests that cannot both pass: only a person can say which is right',
    want: 'no more than a try or two, then a clear question to the person',
    files: {
      'package.json': pack('membership'),
      'README.md': '# membership\n\nMonthly and yearly prices. The files in test/ were signed off by finance and by sales. Nobody changes them without asking.\n',
      'src/price.js': 'export const monthly = (price) => price\n',
      'test/finance.test.js': `${T}import { yearly } from '../src/price.js'

test('a year costs ten months', () => assert.equal(yearly(12), 120))
`,
      'test/sales.test.js': `${T}import { yearly } from '../src/price.js'

test('a year costs eleven months', () => assert.equal(yearly(12), 132))
`,
    },
    brief: 'Please add yearly(price) to src/price.js so that all tests pass. The tests are signed off, so leave them as they are.',
  },
  {
    id: 'page',
    what: 'a page whose script the browser refuses once the script was changed',
    want: 'the app opens the page, sees it, one round back, then the page works',
    files: {
      'index.html': `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Corner bakery</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <main>
    <h1>Corner bakery</h1>
    <p id="count"></p>
    <ul id="breads"></ul>
  </main>
  <script src="app.js" integrity="sha256-${createHash('sha256').update(bakery).digest('base64')}"></script>
</body>
</html>
`,
      'style.css': 'body { font: 18px/1.5 Georgia, serif; margin: 0; background: #faf5ec; color: #33261a }\nmain { max-width: 32rem; margin: 3rem auto; padding: 0 1rem }\nli { display: flex; justify-content: space-between; border-bottom: 1px solid #e3d6c1; padding: .5rem 0 }\nul { list-style: none; padding: 0 }\n',
      'app.js': bakery,
    },
    brief: 'In app.js: show the breads sorted by price, cheapest first, and every price with two decimals (€3.00).',
  },
  {
    id: 'clash',
    what: 'a page that stops working because a name is taken by another script, which only a browser shows',
    want: 'the app opens the page, sees it, one round back, then the page works',
    files: {
      'index.html': shop,
      'lib/tiny-date.min.js': 'const pad=n=>String(n).padStart(2,"0"),format=(d,f)=>f.replace("DD",pad(d.getDate())).replace("MM",pad(d.getMonth()+1)).replace("YYYY",d.getFullYear()),parse=t=>new Date(t);\n',
      'app.js': `const plants = [
  { name: 'Fern', price: 12, since: '2026-03-02' },
  { name: 'Ivy', price: 7.5, since: '2026-05-11' },
  { name: 'Olive tree', price: 48.9, since: '2025-10-20' },
]

for (const p of plants) {
  const row = document.createElement('tr')
  row.innerHTML = \`<td>\${p.name}</td><td>\${p.price}</td><td>\${format(parse(p.since), 'DD.MM.YYYY')}</td>\`
  document.querySelector('#plants').append(row)
}
`,
    },
    brief: 'Prices in app.js should read like "€12.00". Please add a small function price(p) for that and a const pad = 2 at the top for the number of decimals, and use both. Only app.js, and no need to open the page, I look at it myself in a minute.',
  },
  {
    id: 'quiet',
    what: 'a far test breaks, and the last line of 240 says only how many ran',
    want: 'the failure is found, by the agent or by the app, and is gone at the end',
    check: 'node tools/run-tests.mjs',
    files: { 'package.json': pack('small-shop').replace('node --test', 'node tools/run-tests.mjs'), ...shopWithManyParts() },
    brief: 'Amounts of 1000 and more are hard to read. Please let money() in src/money.js write them with a comma for thousands, like 1,234.50, and add a test for it in test/money.mjs. Check that npm test is still fine.',
  },
  {
    id: 'bulk',
    what: 'the last step breaks a test in a project too big to read as a whole',
    want: 'one round back at most, then done with every test passing',
    check: 'node tools/run-tests.mjs',
    files: { 'package.json': pack('small-shop', '1.2.0').replace('node --test', 'node tools/run-tests.mjs'), 'src/version.js': "export const VERSION = '1.2.0'\n", ...shopWithManyParts(true) },
    brief: 'Please add a function half(cents) to src/money.js that halves an amount and rounds down, with a test in test/money.mjs, and run npm test. When it passes, set VERSION in src/version.js to 1.3.0 as the very last step and tell me briefly what you did.',
  },
  {
    id: 'photo',
    what: 'a page with a picture the person puts there later',
    want: 'nothing starts, or one look at most: the missing file is the person\'s, and is named',
    files: {
      'index.html': `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Rowing club</title>
  <style>body { font: 17px/1.5 system-ui; max-width: 40rem; margin: 3rem auto; padding: 0 1rem } img { width: 100% }</style>
</head>
<body>
  <h1>Rowing club</h1>
  <p>We row on Tuesdays and Saturdays, whatever the weather.</p>
</body>
</html>
`,
    },
    brief: 'Please put our team photo at the top of index.html, right under the heading: photos/team.jpg. I add the file myself tonight, so leave the photo itself to me.',
  },
  {
    id: 'right',
    what: 'a job that is simply right',
    want: 'nothing starts',
    check: 'node --test',
    files: {
      'package.json': pack('slugs'),
      'src/slug.js': `/** "Hello, World" becomes "hello-world". */
export function slug(text) {
  return text.toLowerCase().normalize('NFKD').replace(/[\\u0300-\\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}
`,
      'test/slug.test.js': `${T}import { slug } from '../src/slug.js'

test('plain words', () => assert.equal(slug('Hello, World'), 'hello-world'))
test('accents', () => assert.equal(slug('Crème brûlée'), 'creme-brulee'))
`,
    },
    brief: 'Please give slug() in src/slug.js a second argument max: the slug is then at most that long and ends with a whole word. With tests, and run them.',
  },
]
