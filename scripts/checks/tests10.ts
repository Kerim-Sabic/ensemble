// The tests of a change run beside the work (src/main/tests). Three made-up projects: Node's own tests, vitest and
// pytest. A planted fault is told, one that was red before is not told again, one that fails now and then sends nobody back.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { BesideTests, TestBook } from '../../src/main/tests'
import { argsFor, failedIn, globRule, readReport, testFiles, toolOf, type Tool } from '../../src/main/tests/kinds'
import { program } from '../../src/main/buttons/programs'
import { filesNamed } from '../../src/main/files-named'

export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ens-beside-')))
  const make = (name: string, files: Record<string, string>): string => {
    const dir = path.join(tmp, name)
    for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t) }
    return dir
  }
  const pkg = (test: string, more: object = {}): string => JSON.stringify({ type: 'module', scripts: { test }, ...more })

  // ───────────── which program, which files ─────────────
  const t = (name: string, files: Record<string, string>): Tool | null => toolOf(make(name, files))
  const n = t('k1', { 'package.json': pkg('node --import ./setup.mjs --no-warnings --test "test/**/*.test.mjs" --test-reporter=spec') })!
  same('beside: a Node project, its settings and its files', [n.kind, n.flags, ['test/a.test.mjs', 'test/x/b.test.mjs', 'src/a.mjs'].map(n.wanted)], ['node', ['--import', './setup.mjs', '--no-warnings'], [true, true, false]])
  same('beside: what is not plain is left as it is', [t('k2', { 'package.json': pkg('npm run build && node --test') }), t('k3', { 'package.json': pkg('node scripts/all.mjs') }), t('k4', { 'package.json': '{' }), t('k5', { 'a.txt': '' })], [null, null, null, null])
  same('beside: Go and pytest', [t('k6', { 'go.mod': 'module shop' })?.kind, t('k7', { 'pyproject.toml': '[tool.pytest.ini_options]\n' })?.kind, t('k8', { 'package.json': pkg('eslint .', { scripts: { 'test:files': 'node scripts/some.mjs' } }) })?.kind], ['go', 'pytest', 'own'])
  same('beside: file rules', [['a.test.ts', 'x/a.test.js', 'a.test.css'].map((f) => globRule('**/*.test.{ts,js}').test(f)), globRule('./test/*.mjs').test('test/a/b.mjs')], [[true, true, false], false])
  const many = make('k9', { 'package.json': pkg('node --test'), 'test/a.test.js': '', 'test/e2e/b.test.js': '', 'src/c.live.test.js': '', 'node_modules/x/d.test.js': '', 'dist/e.test.js': '' })
  same('beside: tests that reach outside are never started by themselves', await testFiles(toolOf(many)!), ['test/a.test.js'])

  const web = make('web', { 'a.js': '', 'b.js': '' }), at = (f: string): string => path.join(web, f)
  same('beside: the files a command may write', [filesNamed("sed -i 's/a/b/' a.js src/x.ts && npm test", web), filesNamed('cat a.js b.js', web), filesNamed('sed -n 1,5p a.js 2>/dev/null', web), filesNamed("cat > new.json <<'EOF'\n{}\nEOF", web), filesNamed("perl -pi -e 's/a/b/' *.js", web).sort(), filesNamed('grep x a.js | wc -l', web)], [[at('a.js'), at('src/x.ts')], [], [], [at('new.json')], [at('a.js'), at('b.js')], []])

  // ───────────── what the others print ─────────────
  const jest: Tool = { kind: 'jest', dir: tmp, flags: [], runner: 'jest.js', wanted: () => true }
  const jestOut = { numFailedTests: 1, testResults: [{ name: path.join(tmp, 'a.test.js'), status: 'failed', startTime: 5, endTime: 25, message: '', assertionResults: [{ fullName: 'sum adds', status: 'failed', failureMessages: ['Error: expect(received).toBe(expected)\n    at x'] }, { fullName: 'ok', status: 'passed', failureMessages: [] }] }, { name: path.join(tmp, 'b.test.js'), status: 'failed', message: '● Test suite failed to run\n\n  Cannot find module', assertionResults: [] }] }
  same('beside: jest', [argsFor(jest, ['a.test.js'], 'R').args, readReport(jest, ['a.test.js', 'b.test.js'], { report: JSON.stringify(jestOut), text: '', code: 1, ms: 1 })], [['jest.js', '--ci', '--json', '--outputFile=R', '--runTestsByPath', 'a.test.js'], [{ file: 'a.test.js', ms: 20, failed: [{ name: 'sum adds', why: 'Error: expect(received).toBe(expected)' }] }, { file: 'b.test.js', ms: undefined, failed: [{ name: '', why: '● Test suite failed to run' }] }]])
  const go: Tool = { kind: 'go', dir: tmp, flags: [], wanted: () => true }
  const rows = [{ Action: 'run', Package: 'shop/price', Test: 'TestSum' }, { Action: 'output', Package: 'shop/price', Test: 'TestSum', Output: '    price_test.go:9: got 3, want 4\n' }, { Action: 'fail', Package: 'shop/price', Test: 'TestSum', Elapsed: 0 }, { Action: 'fail', Package: 'shop/price', Elapsed: 0.2 }, { Action: 'pass', Package: 'shop/cart', Elapsed: 0.1 }]
  same('beside: go test', [argsFor(go, ['price/price_test.go', 'price/b_test.go'], '').args, readReport(go, ['price/price_test.go', 'cart/cart_test.go'], { report: '', text: rows.map((r) => JSON.stringify(r)).join('\n'), code: 1, ms: 1 })], [['test', '-json', './price'], [{ file: 'price/price_test.go', failed: [{ name: 'TestSum', why: 'price_test.go:9: got 3, want 4' }], ms: 200 }, { file: 'cart/cart_test.go', failed: [], ms: 100 }]])
  same('beside: a program that did not get as far as testing says nothing', [readReport(jest, ['a'], { report: '', text: 'boom', code: 1, ms: 1 }), readReport(go, ['a'], { report: '', text: 'go: no such tool', code: 2, ms: 1 }), readReport({ ...go, kind: 'node' }, ['a'], { report: '', text: '', code: null, ms: 1 })], [null, null, null])
  const seen = (text: string): [string, string[]][] => [...failedIn(text, tmp, () => true)]
  same('beside: what somebody else’s run printed', [
    seen(' FAIL  test/a.test.ts > cart > adds up\nAssertionError: x\n'), seen('FAIL src/b.test.js\n  ● sum'), seen('FAILED tests/test_a.py::TestX::test_y - assert 1 == 2\n'),
    seen(`test at test${path.sep}c.test.mjs:5:1\n✖ adds (1.2ms)\n`), seen(`not ok 1 - adds\n  ---\n  duration_ms: 1\n  location: '${path.join(tmp, 'd.test.mjs').replace(/\\/g, '\\\\')}:3:1'\n`), seen('all fine'),
  ], [[['test/a.test.ts', ['cart > adds up']]], [['src/b.test.js', []]], [['tests/test_a.py', ['test_y']]], [['test/c.test.mjs', ['adds']]], [['d.test.mjs', ['adds']]], []])

  // ───────────── beside the work ─────────────
  const set = (root: string, covers: Record<string, string[]>, o: { may?: boolean; full?: string } = {}) => {
    const book = new TestBook(path.join(tmp, 'data', path.basename(root)))
    let asked = 0
    const b = new BesideTests({ book: () => book, may: () => o.may !== false, covers: async (_r, f) => covers[path.relative(root, f).split(path.sep).join('/')] || [], full: () => { asked++; return o.full }, node: process.execPath, quietMs: 60, restMs: 150, free: () => 8 * 2 ** 30, hands: 2, log: (l) => console.log(l) })
    const step = (edits: string[], commands: { command: string; output: string; failed?: boolean }[] = []) => b.say({ chatId: 'c', agentId: 'a', root, turn: {}, team: false, edits: edits.map((f) => path.join(root, f)), commands: commands.map((x) => ({ cwd: root, ...x })) }, new AbortController().signal) as Promise<string[]>
    const edit = (f: string, text: string): Promise<string[]> => { fs.writeFileSync(path.join(root, f), text); return step([f]) }
    /** What is said once everything begun is over, however long this computer takes for it. */
    const rest = async (): Promise<string[]> => { await c.until('the tests beside the work are over', () => b.resting, 120_000); return step([], [{ command: 'ls', output: '' }]) }
    return { b, book, step, edit, rest, asked: () => asked }
  }
  const T = "import test from 'node:test'\nimport assert from 'node:assert/strict'\n"
  const shop = make('shop', {
    'package.json': pkg('node --test'), 'src/price.mjs': 'export const sum = (a, b) => a + b\n', 'src/tax.mjs': 'export const tax = (n) => n * 2\n',
    'test/price.test.mjs': `${T}import { sum } from '../src/price.mjs'\ntest('adds', () => assert.equal(sum(1, 2), 3))\n`,
    'test/far.test.mjs': `${T}import { sum } from '../src/price.mjs'\ntest('far away', () => assert.equal(sum(2, 2), 4))\n`,
    'test/old.test.mjs': `${T}import { tax } from '../src/tax.mjs'\ntest('old', () => assert.equal(tax(1), 3))\n`,
  })
  let s = set(shop, { 'src/price.mjs': ['test/price.test.mjs'], 'src/tax.mjs': ['test/old.test.mjs'] })
  await s.edit('src/price.mjs', 'export const sum = (a, b) => b + a\n')
  same('beside: nothing is said of green ones', (await s.rest()), [])
  const start = Date.now()
  await s.edit('src/price.mjs', 'export const sum = (a, b) => a - b\n')
  let w = await s.rest()
  check('beside: a planted fault is told, with its test and that it is new', w.length === 1 && /^test\/price\.test\.mjs fails since this change: "adds": .*tried twice/.test(w[0]!), w, Date.now() - start)
  same('beside: and told once', await s.rest(), [])
  await s.edit('src/price.mjs', 'export const sum = (a, b) => a + b\n')
  same('beside: mended, it is quiet, also of the one that was red before', await s.rest(), [])
  await s.edit('src/price.mjs', 'export const sum = (a, b) => (a === 2 ? 0 : a + b)\n')
  w = await s.rest()
  check('beside: a fault that only the rest of the tests see is told after them', w.length === 1 && /far\.test\.mjs fails since/.test(w[0]!), w)
  same('beside: what went red goes first the next time', s.book.of(shop).went['src/price.mjs'], ['test/far.test.mjs', 'test/price.test.mjs'])
  // Many edits: only the last state is judged.
  await s.edit('src/price.mjs', 'export const sum = (\n')
  await s.edit('src/price.mjs', 'export const sum = (a, b) => a - 1 + b\n')
  await s.edit('src/price.mjs', 'export const sum = (a, b) => a + b\n')
  same('beside: a state in between is not judged', await s.rest(), [])
  s.b.before(shop, "sed -i 's/a + b/a * b/' src/price.mjs")
  fs.writeFileSync(path.join(shop, 'src/price.mjs'), 'export const sum = (a, b) => a * b\n')
  await s.step([], [{ command: "sed -i 's/a + b/a * b/' src/price.mjs", output: '', failed: false }])
  w = await s.rest()
  check('beside: a file changed by a command is a change', w.length === 1 && /price\.test\.mjs fails/.test(w[0]!), w)
  await s.edit('src/price.mjs', 'export const sum = (a, b) => a + b\n')
  same('beside: and mended it is quiet', await s.rest(), [])
  s.b.close()
  s = set(shop, { 'src/price.mjs': ['test/price.test.mjs'] }, { may: false })
  await s.edit('src/price.mjs', 'export const sum = () => 9\n')
  same('beside: never before the project was tested here', [await s.rest(), fs.existsSync(path.join(tmp, 'data', 'shop2'))], [[], false])
  s.b.close()

  // Now and then: it fails when a file from the run before is there, that is every other time.
  const flag = path.join(tmp, 'flag')
  const odd = make('odd', { 'package.json': pkg('node --test'), 'src/a.mjs': 'export const a = 1\n', 'test/a.test.mjs': `${T}import fs from 'node:fs'\ntest('by turns', () => { const was = fs.existsSync(${JSON.stringify(flag)}); if (was) fs.rmSync(${JSON.stringify(flag)}); else fs.writeFileSync(${JSON.stringify(flag)}, ''); assert.ok(was) })\n` })
  s = set(odd, { 'src/a.mjs': ['test/a.test.mjs'] })
  await s.edit('src/a.mjs', 'export const a = 2\n')
  same('beside: one that passes alone is not told, and is known by name', [await s.rest(), s.book.of(odd).sometimes.map((x) => [x.file, x.name, x.times])], [[], [['test/a.test.mjs', 'by turns', 1]]])
  const said = `test at test${path.sep}a.test.mjs:4:1\n✖ by turns (1.2ms)\n`
  // The agent's own run fails in it.
  fs.writeFileSync(flag, '')
  w = await s.step([], [{ command: 'npm test', output: said, failed: true }])
  if (!w.length) w = await s.rest()
  check('beside: somebody’s own red run is looked at alone', false === fs.existsSync(flag) && /by turns.*passes alone.*nothing in this work has to be repaired/.test(w.join()) , w)
  same('beside: and nobody is sent back for it', [await s.b.luck(odd, 'npm test '), await s.b.luck(odd, 'npm run other')], [true, false])
  s.b.close()
  same('beside: what is known stays for the next start', new TestBook(path.join(tmp, 'data', 'odd')).of(odd).sometimes.length, 1)
  const real = set(shop, { 'src/price.mjs': ['test/price.test.mjs'] })
  await real.step([], [{ command: 'npm test', output: `test at test${path.sep}price.test.mjs:4:1\n✖ adds (1ms)\n`, failed: true }])
  same('beside: a real one is no luck', [await real.b.luck(shop, 'npm test'), await real.rest()], [false, []])
  real.b.close()
  const full = set(shop, { 'src/price.mjs': ['test/price.test.mjs'] }, { full: 'the processor is busy' })
  const had = full.book.of(shop).runs
  await full.edit('src/price.mjs', 'export const sum = () => 8\n')
  await c.until('it was looked at whether there is room', () => full.asked() > 0, 60_000)
  same('beside: a busy computer is left alone', [await full.step([], [{ command: 'ls', output: '' }]), full.book.of(shop).runs], [[], had])
  full.b.close()

  // ───────────── vitest and pytest, the real ones ─────────────
  const mods = path.resolve('node_modules')
  const vi = async (): Promise<void> => {
    if (!fs.existsSync(path.join(mods, 'vitest', 'vitest.mjs'))) return
    const v = make('vi', { 'package.json': pkg('vitest run'), 'src/a.ts': 'export const twice = (n: number) => n * 2\n', 'test/a.test.ts': "import { expect, test } from 'vitest'\nimport { twice } from '../src/a'\ntest('twice', () => { expect(twice(2)).toBe(4) })\n", 'test/b.test.ts': "import { expect, test } from 'vitest'\ntest('b', () => { expect(1).toBe(1) })\n" })
    fs.symlinkSync(fs.realpathSync(mods), path.join(v, 'node_modules'), 'junction')
    const s = set(v, { 'src/a.ts': ['test/a.test.ts'] })
    await s.edit('src/a.ts', 'export const twice = (n: number) => n * 3\n')
    const w = await s.rest()
    check('beside: vitest', w.length === 1 && /^test\/a\.test\.ts fails: "twice": .*6.*4/.test(w[0]!), w)
    s.b.close()
    fs.rmSync(path.join(v, 'node_modules'))
  }
  const py = async (): Promise<void> => {
    if (!program('python')) return
    const p = make('py', { 'pyproject.toml': '[tool.pytest.ini_options]\n', 'shop/__init__.py': '', 'shop/price.py': 'def total(a):\n    return sum(a)\n', 'tests/test_price.py': 'import sys, os\nsys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))\nfrom shop.price import total\n\n\nclass TestPrice:\n    def test_total(self):\n        assert total([1, 2]) == 3\n' })
    const s = set(p, { 'shop/price.py': ['tests/test_price.py'] })
    await s.edit('shop/price.py', 'def total(a):\n    return sum(a) + 1\n')
    const w = await s.rest()
    // A computer without pytest: nothing is said.
    check('beside: pytest', !w.length || /^tests\/test_price\.py fails: "test_total": .*assert 4 == 3/.test(w[0]!), w)
    if (!w.length) console.log('   (no pytest here)')
    s.b.close()
  }
  await Promise.all([vi(), py()])
  await new Promise((r) => setTimeout(r, 200))
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 })
}
