// Twelve made-up projects with one planted fault each, for the search for the change that broke a check (G8). Written,
// with the right answers, before the search was. Nothing in a change says that it is the bad one: the others change the
// same kinds of lines, and their words come from the same list.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

export type Files = Record<string, string | null>
export interface Planted {
  name: string
  command: string
  /** git: commits, then what is open. plain: a folder without Git, with moments of the line of time. */
  kind: 'git' | 'plain'
  start: Files
  /** One after the other. In git each is a commit, but for the last `open`. */
  changes: { files: Files; at: number; title: string }[]
  /** How many of the last changes are not committed. */
  open: number
  /** When the check was last seen green. */
  passedAt: number
  /** The right answer. */
  file: string
  line: number
  /** The text of the line that is wrong now. */
  wrong: string
  /** How many changes there are to choose from. */
  among: number
}

/** A small, even stream of numbers: the same on every computer. */
function dice(seed: number): (n: number) => number {
  let s = seed >>> 0
  return (n) => {
    s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0
    return ((s ^ (s >>> 13)) >>> 0) % n
  }
}

const WORDS = ['price', 'stock', 'order', 'basket', 'coupon', 'parcel', 'refund', 'ledger', 'invoice', 'voucher', 'supplier', 'shelf', 'region', 'customer', 'season', 'gift', 'bundle', 'return', 'credit', 'tariff', 'warehouse', 'courier', 'receipt', 'catalog']
const mod = (w: string, k: number): string => `// What the shop knows about a ${w}.
const factor = ${k}

export function ${w}Of(x) {
  const base = x * factor
  return base + 1
}

export function ${w}Name(x) {
  const text = String(x).trim()
  return '${w} ' + text
}

export function ${w}List(xs) {
  const out = []
  for (const x of xs) out.push(${w}Of(x))
  return out
}
`
const cap = (w: string): string => w[0].toUpperCase() + w.slice(1)

function shop(words: string[], onlyTotal: boolean): Files {
  const f: Files = { 'package.json': JSON.stringify({ name: 'northwind', type: 'module', scripts: { test: 'node --test' } }, null, 2) + '\n', 'README.md': '# Northwind\n\nA made-up shop.\n' }
  words.forEach((w, i) => { f[`src/${w}.js`] = mod(w, i + 2) })
  f['src/total.js'] = `${words.map((w) => `import { ${w}Of } from './${w}.js'`).join('\n')}\n\nexport function total(x) {\n  return ${words.map((w) => `${w}Of(x)`).join(' + ')}\n}\n`
  const sum = words.reduce((a, _, i) => a + 2 * (i + 2) + 1, 0)
  f['test/total.test.js'] = `import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { total } from '../src/total.js'\n\ntest('the total of everything', () => {\n  assert.equal(total(2), ${sum})\n})\n`
  if (!onlyTotal) words.forEach((w, i) => { f[`test/${w}.test.js`] = `import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { ${w}Of, ${w}Name, ${w}List } from '../src/${w}.js'\n\ntest('${w}: the sum', () => assert.equal(${w}Of(2), ${2 * (i + 2) + 1}))\ntest('${w}: the name', () => assert.equal(${w}Name(' a '), '${w} a'))\ntest('${w}: the list', () => assert.deepEqual(${w}List([0, 1]), [1, ${i + 3}]))\n` })
  return f
}

/** A change that leaves everything working. Each is used once per file, so that later ones find what they look for. */
function harmless(now: Files, words: string[], used: Set<string>, d: (n: number) => number): { files: Files; title: string } {
  for (;;) {
    const w = words[d(words.length)]
    const kind = d(9)
    const key = `${w}:${kind}`
    const p = `src/${w}.js`
    const s = now[p]!
    const put = (a: string, b: string, title: string): { files: Files; title: string } | null => (s.includes(a) ? { files: { [p]: s.replace(a, b) }, title } : null)
    if (used.has(key) && kind < 7) continue
    used.add(key)
    const r = kind === 0 ? put('const base = x * factor', 'const base = factor * x', `Tidy ${w}`)
      : kind === 1 ? put('return base + 1', 'return 1 + base', `${cap(w)} reads better`)
        : kind === 2 ? put("  const text = String(x).trim()\n  return '" + w + " ' + text", "  return '" + w + " ' + String(x).trim()", `Shorter ${w} name`)
          : kind === 3 ? put(`  const out = []\n  for (const x of xs) out.push(${w}Of(x))\n  return out`, `  return xs.map((x) => ${w}Of(x))`, `${cap(w)} list in one line`)
            : kind === 4 ? put(`// What the shop knows about a ${w}.`, `// What the shop knows about one ${w}, and what it costs.`, `Say more about ${w}`)
              : kind === 5 ? { files: { [p]: `${s}\nexport function ${w}Twice(x) {\n  return ${w}Of(x) * 2\n}\n` }, title: `Twice for ${w}` }
                : kind === 6 ? { files: { [p]: `${s}\nexport const ${w}Limit = ${10 + d(80)}\n` }, title: `A limit for ${w}` }
                  : kind === 7 ? { files: { 'README.md': `${now['README.md']}\nMore about ${w}, part ${d(1000)}.\n` }, title: `Notes on ${w}` }
                    : { files: { [`docs/${w}-${d(100000)}.md`]: `# ${cap(w)}\n\nHow it is counted.\n` }, title: `Write down ${w}` }
    if (r) return r
  }
}

/** The planted fault: one of the numbers or signs the tests count on. */
function fault(now: Files, w: string, kind: number): { files: Files; title: string; file: string; wrong: string } {
  const file = `src/${w}.js`
  const s = now[file]!
  const [re, to, title] = ([
    [/const factor = (\d+)/, (_: string, n: string) => `const factor = ${Number(n) + 1}`, `Tidy ${w}`],
    [/return base \+ 1|return 1 \+ base/, () => 'return base + 2', `${cap(w)} reads better`],
    [/const base = .*/, () => 'const base = x + factor', `Say more about ${w}`],
  ] as [RegExp, (...a: string[]) => string, string][])[kind]
  const next = s.replace(re, to as never)
  if (next === s) throw new Error('The fault did not go in.')
  const wrong = next.split('\n').find((l, i) => l !== s.split('\n')[i])!
  return { files: { [file]: next }, title, file, wrong: wrong.trim() }
}

const START = Date.UTC(2026, 11, 1, 8)
const MIN = 60_000

let seeds = 0
interface Ask { name: string; seed: number; words: number; n: number; at: number; open?: number; kind?: 'git' | 'plain'; onlyTotal?: boolean; fault?: number; passed?: number; before?: (now: Files, i: number, words: string[]) => { files: Files; title: string } | null }

function make(a: Ask): Planted {
  const d = dice(a.seed + seeds)
  if (seeds && a.at >= 0) a = { ...a, at: d(a.n), fault: d(3) }
  const words = WORDS.slice(0, a.words)
  const start = shop(words, !!a.onlyTotal)
  const now: Files = { ...start }
  const used = new Set<string>()
  const changes: Planted['changes'] = []
  let file = ''
  let wrong = ''
  for (let i = 0; i < a.n; i++) {
    let c = a.before?.(now, i, words) || null
    if (i === a.at) {
      const f = fault(now, words[d(words.length)], a.fault ?? d(3))
      file = f.file
      wrong = f.wrong
      // Later changes leave this line as it is.
      const w = path.basename(file, '.js')
      for (const k of [0, 1]) used.add(`${w}:${k}`)
      c = f
    }
    c ??= harmless(now, words, used, d)
    Object.assign(now, c.files)
    changes.push({ files: c.files, title: c.title, at: START + (i + 1) * 7 * MIN })
  }
  const line = file ? now[file]!.split('\n').findIndex((l) => l.trim() === wrong) + 1 : 0
  if (file && !line) throw new Error(`${a.name}: the fault was changed again`)
  return { name: a.name, command: 'npm test', kind: a.kind || 'git', start, changes, open: a.open || 0, passedAt: START + ((a.passed ?? 0) * 7 + 3) * MIN, file, line, wrong, among: a.n - (a.passed ?? 0) }
}

/** All of one stretch of work at once: many places in many files, in one piece. */
function together(p: Planted, name: string): Planted {
  const files: Files = {}
  for (const c of p.changes) Object.assign(files, c.files)
  return { ...p, name, changes: [{ files, title: 'Tidy the shop up', at: p.changes.at(-1)!.at }], open: p.kind === 'git' ? 1 : 0, among: p.changes.length }
}

/** A function gets another name in one file, and everybody who calls it follows: half of that is broken in another way. */
const renames = (now: Files, i: number, words: string[]): { files: Files; title: string } | null => {
  if (i % 4) return null
  const w = words[(i / 4) % words.length]
  if (!now[`src/${w}.js`]!.includes(`${w}Of`)) return null
  const files: Files = {}
  for (const [p, s] of Object.entries(now)) if (s?.includes(`${w}Of`)) files[p] = s.replaceAll(`${w}Of`, `${w}For`)
  return { files, title: `${cap(w)} gets a better name` }
}

/** Two commits in the middle where nothing starts at all, put right by the one after them. */
const halts = (now: Files, i: number, words: string[]): { files: Files; title: string } | null => {
  const p = `src/${words[1]}.js`
  if (i === 29) return { files: { [p]: `${now[p]}\nexport const half = (\n` }, title: 'Start on halves' }
  if (i === 32) return { files: { [p]: now[p]!.replace('\nexport const half = (\n', '\nexport const half = 0.5\n') }, title: 'Finish halves' }
  return null
}

function python(): Planted {
  const names = ['tax', 'rate', 'fee', 'tip', 'rent', 'wage', 'loan', 'toll']
  const start: Files = { 'shop/__init__.py': '' }
  names.forEach((w, i) => { start[`shop/${w}.py`] = `"""The ${w}."""\n\nSHARE = ${i + 2}\n\n\ndef ${w}(x):\n    amount = x * SHARE\n    return amount - 1\n` })
  start['tests/__init__.py'] = ''
  start['tests/test_sum.py'] = `import unittest\n\n${names.map((w) => `from shop.${w} import ${w}`).join('\n')}\n\n\nclass Sum(unittest.TestCase):\n    def test_everything(self):\n        self.assertEqual(${names.map((w) => `${w}(3)`).join(' + ')}, ${names.reduce((a, _, i) => a + 3 * (i + 2) - 1, 0)})\n`
  const now: Files = { ...start }
  const changes: Planted['changes'] = []
  const d = dice(77)
  for (let i = 0; i < 24; i++) {
    const w = names[i % names.length]
    const p = `shop/${w}.py`
    const s = now[p]!
    const next = i === 13 ? s.replace('return amount - 1', 'return amount - 2')
      : i < 8 ? s.replace(`"""The ${w}."""`, `"""The ${w}, as the shop counts it."""`)
        : i < 16 ? s.replace('x * SHARE', 'SHARE * x') : `${s}\n\nLIMIT = ${d(90)}\n`
    now[p] = next
    changes.push({ files: { [p]: next }, title: `Work on ${w}`, at: START + (i + 1) * 7 * MIN })
  }
  const file = 'shop/wage.py'
  return { name: '11 Python, 24 commits', command: 'python -m unittest', kind: 'git', start, changes, open: 0, passedAt: START + 3 * MIN, file, line: now[file]!.split('\n').findIndex((l) => l.includes('- 2')) + 1, wrong: 'return amount - 2', among: 24 }
}

/** A number in a settings file that no message names. */
function settings(): Planted {
  const p = make({ name: '', seed: 121, words: 8, n: 18, at: -1, open: 18, onlyTotal: true })
  const add = (f: Files): Files => ({ ...f, 'config/shop.json': '{\n  "currency": "EUR",\n  "extra": 0,\n  "rounding": 2\n}\n', 'src/total.js': `import fs from 'node:fs'\n${f['src/total.js']!.replace('  return ', "  const { extra } = JSON.parse(fs.readFileSync(new URL('../config/shop.json', import.meta.url), 'utf8'))\n  return extra + ")}` })
  p.changes[10].files = { ...p.changes[10].files, 'config/shop.json': '{\n  "currency": "EUR",\n  "extra": 5,\n  "rounding": 2\n}\n' }
  return { ...together({ ...p, start: add(p.start) }, '12 One request, a number in a settings file'), file: 'config/shop.json', line: 3, wrong: '"extra": 5,', among: 19 }
}

/** `other`: the same kinds with other numbers, for a second look at projects nobody has seen while building. */
export function projects(other = 0): Planted[] {
  seeds = other
  return [
    make({ name: '1 Five commits', seed: 11, words: 5, n: 5, at: 2 }),
    make({ name: '2 Forty commits', seed: 21, words: 10, n: 40, at: 17 }),
    make({ name: '3 120 commits, only the total is tested', seed: 31, words: 24, n: 120, at: 88, onlyTotal: true }),
    make({ name: '4 200 commits', seed: 41, words: 24, n: 200, at: 61 }),
    together(make({ name: '', seed: 51, words: 5, n: 6, at: 3 }), '5 Six places, not committed'),
    together(make({ name: '', seed: 61, words: 12, n: 30, at: 21, onlyTotal: true }), '6 Thirty places, not committed, only the total is tested'),
    together(make({ name: '', seed: 71, words: 20, n: 80, at: 50, fault: 1, before: renames }), '7 Eighty places with functions renamed'),
    make({ name: '8 Without Git, eight requests', seed: 81, words: 8, n: 8, at: 4, kind: 'plain' }),
    together(make({ name: '', seed: 91, words: 10, n: 25, at: 9, kind: 'plain', onlyTotal: true }), '9 Without Git, one request, 25 places'),
    make({ name: '10 Sixty commits, some of which start nothing', seed: 101, words: 12, n: 60, at: 44, onlyTotal: true, before: halts }),
    python(),
    settings(),
  ]
}

const git = (cwd: string, args: string[], input?: string): string =>
  execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'core.hooksPath=', ...args], { cwd, input: input ?? '', encoding: 'utf8', windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })

export function write(root: string, files: Files): void {
  for (const [p, s] of Object.entries(files)) {
    const at = path.join(root, p)
    if (s === null) { fs.rmSync(at, { force: true }); continue }
    fs.mkdirSync(path.dirname(at), { recursive: true })
    fs.writeFileSync(at, s)
  }
}

/** Puts the project in a folder, as it is after all its changes. The commits go in with one start of git. */
export function lay(p: Planted, root: string): void {
  fs.mkdirSync(root, { recursive: true })
  write(root, p.start)
  p.changes.forEach((c) => write(root, c.files))
  if (p.kind === 'plain') return
  const data = (s: string): string => `data ${Buffer.byteLength(s)}\n${s}\n`
  const commit = (files: Files, at: number, title: string): string =>
    `commit refs/heads/main\ncommitter Mira <mira@example.invalid> ${at / 1000} +0000\n${data(title)}${Object.entries(files).map(([f, s]) => (s === null ? `D ${f}\n` : `M 100644 inline ${f}\n${data(s)}`)).join('')}\n`
  git(root, ['init', '-q', '-b', 'main'])
  git(root, ['fast-import', '--quiet'], commit(p.start, START, 'Start') + p.changes.slice(0, p.changes.length - p.open).map((c) => commit(c.files, c.at, c.title)).join(''))
  git(root, ['reset', '-q', '--mixed'])
}
