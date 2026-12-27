// A fault is named the second it is written (src/main/faults). Made-up projects only. The attacks: a file that was wrong
// before, dialects and templates that only look wrong, an edit across files, a cold start, a server that dies.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { Faults, filesNamed, type FaultsOptions } from '../../src/main/faults'
import { cssFaults, htmlFaults, jsonFaults, yamlFaults } from '../../src/main/faults/forms'
import { AfterStep, ORDER } from '../../src/main/after-step'
import { program } from '../../src/main/buttons/programs'

export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ens-faults-')))
  const n = (list: { line: number }[]): number[] => list.map((f) => f.line)

  // ───────────── forms ─────────────
  same('faults: JSON, where it is wrong', [n(jsonFaults('a.json', '{\n "a": 1,\n "b": [1, 2\n}')), n(jsonFaults('a.json', '{\n "a": 1,\n}')), /does not allow/.test(jsonFaults('a.json', '{"a": 1,}')[0]!.text)], [[4], [3], true])
  same('faults: JSON with comments is right where programs allow it', [jsonFaults('tsconfig.json', '{\n // a "note"\n "a": "// no, }", /* x */\n}'), jsonFaults('.vscode/settings.json', '{"a": [1,],}'), jsonFaults('a.json', ''), jsonFaults('a.json', '\ufeff{}')], [[], [], [], []])
  same('faults: YAML', [n(yamlFaults('a.yml', 'a: 1\nb: [1, 2\nc: 3\n')).length, n(yamlFaults('a.yml', 'a: 1\n b: 2\n')).length, yamlFaults('a.yml', 'a: !Ref B\nb: !Sub\n  - x\n---\nc: ${{ secrets.X }}\n'), yamlFaults('a.yaml', '{{- if .Values.x }}\na: 1\n{{- end }}\n')], [1, 1, [], []])
  same('faults: CSS', [n(cssFaults('', 'a { color: red;\n\nb { color: blue }\n')), n(cssFaults('', 'a {}\n}\n')), n(cssFaults('', '/* x\n')), n(cssFaults('', 'a::before { content: "x\n }')), cssFaults('', 'a { background: url(data:image/svg+xml;utf8,<svg>{</svg>); content: "}" } /* { */\n@media (x) { b { c: d } }'), cssFaults('', '// it\'s\na { &:hover { b: c } }', true)], [[1], [2], [1], [1], [], []])
  const page = (body: string): string => `<!doctype html>\n<html><body>\n${body}\n</body></html>`
  same('faults: HTML', [n(htmlFaults('', page('<div><section>\n</div>')).list), n(htmlFaults('', page('<div></div></div>')).list), n(htmlFaults('', page('<a href="x>y</a>')).list).length, n(htmlFaults('', page('<style>\na { b: c\n</style>')).list), n(htmlFaults('', page('<script>x')).list)], [[3], [3], 1, [4], [3]])
  same('faults: HTML that only looks wrong', [htmlFaults('', page('<p>one<p>two<ul><li>a<li>b</ul><br><img src=x><svg><path d="M0"/></svg><!-- <div> --><textarea><div></textarea>')).list, htmlFaults('', '</div><div>{{ x }}').list, htmlFaults('', '</div>').list, htmlFaults('', page('<script>if (a < b && c > d) x("</div>")</script>')).list], [[], [], [], []])

  // ───────────── a project ─────────────
  const make = (name: string, files: Record<string, string>): string => {
    const dir = path.join(tmp, name)
    for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t) }
    fs.mkdirSync(path.join(dir, '.git'), { recursive: true })
    return dir
  }
  const agent = (root: string, o: Partial<FaultsOptions> = {}) => {
    const faults = new Faults({ trusted: () => true, users: async () => [], node: process.execPath, free: () => 8 * 2 ** 30, ...o })
    const list = new AfterStep((l) => console.log(l)).add({ name: 'faults', order: ORDER.faults, on: 'both', ms: 1000, say: (s) => faults.say(s) })
    const turn = {}
    const edit = async (changes: Record<string, string | null | ((t: string) => string)>): Promise<string> => {
      const files = Object.keys(changes).map((f) => path.join(root, f))
      faults.before('c', 'a', root, files)
      for (const [f, to] of Object.entries(changes)) { const at = path.join(root, f); if (to === null) fs.rmSync(at); else { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, typeof to === 'string' ? to : to(fs.readFileSync(at, 'utf8'))) } }
      return list.words({ chatId: 'c', agentId: 'a', root, turn, team: false, edits: files, commands: [] })
    }
    const next = (): Promise<string> => list.words({ chatId: 'c', agentId: 'a', root, turn, team: false, edits: [], commands: [{ command: 'x', cwd: root, output: '' }] })
    /** The first answer may be the cold start's: then it comes with the next step. */
    const said = async (first: string): Promise<string> => { for (let i = 0; i < 20 && !first; i++) { await new Promise((r) => setTimeout(r, 100)); first = await next() } return first }
    /** Changed by a command instead: what it names is looked at. */
    const shell = async (command: string, changes: Record<string, string>, output = ''): Promise<string> => {
      faults.command('c', 'a', root, command)
      for (const [f, t] of Object.entries(changes)) fs.writeFileSync(path.join(root, f), t)
      return list.words({ chatId: 'c', agentId: 'a', root, turn, team: false, edits: [], commands: [{ command, cwd: root, output }] })
    }
    return { faults, edit, next, said, shell }
  }

  // Plain scripts and data: no program of the project, so no trust is needed.
  const web = make('web', { 'package.json': '{"name":"web"}', 'a.js': 'const a = 1\nmodule.exports = a\n', 'b.js': 'export const b = 1\n', 'old.json': '{"a": 1,}', 'index.html': page('<script>\nlet a = 1\n</script>') })
  const w = agent(web, { trusted: () => false })
  let one = await w.edit({ 'a.js': 'const a = 1\nfunction f( {\n}\n', 'index.html': page('<div></div>\n<script>\nlet a = = 1\n</script>') })
  // On a busy computer the second may come with the next step.
  for (let i = 0; i < 20 && !(/a\.js/.test(one) && /index/.test(one)); i++) one += `\n${await w.next()}`
  check('faults: a script and a page with a broken script are named with the edit itself', /a\.js:\d+ Not valid JavaScript/.test(one) && /index\.html:5 Not valid JavaScript/.test(one), one)
  same('faults: said once, and nothing about what is right or was wrong before', [await w.next(), await w.edit({ 'a.js': 'module.exports = 2\n', 'b.js': 'import x from "./a.js"\nexport const b = await x\n', 'old.json': '{"a": 2,}' }), await w.edit({ 'notes.md': '{', 'node_modules/x/a.json': '{' })], ['', '', ''])

  const at = (f: string): string => path.join(web, f)
  same('faults: the files a command may write', [filesNamed("sed -i 's/a/b/' a.js src/x.ts && npm test", web), filesNamed('cat a.js b.js', web), filesNamed('sed -n 1,5p a.js 2>/dev/null', web), filesNamed("cat > new.json <<'EOF'\n{}\nEOF", web), filesNamed("perl -pi -e 's/a/b/' *.js", web).sort(), filesNamed('grep x a.js | wc -l', web)], [[at('a.js'), at('src/x.ts')], [], [], [at('new.json')], [at('a.js'), at('b.js')], []])
  const sh = agent(make('sh', { 'package.json': '{"type":"module"}', 'b.js': 'export const b = 1\n' }))
  const bySed = await sh.said(await sh.shell("sed -i 's/1/(1/' b.js", { 'b.js': 'export const b = (1\n' }))
  await sh.shell("sed -i 's/(1/1/' b.js", { 'b.js': 'export const b = 1\n' })
  await sh.next()
  const known = await sh.shell("sed -i 's/1/(1/' b.js && node b.js", { 'b.js': 'export const b = (1\n' }, 'file:///x/b.js:1\nexport const b = (1\n\nSyntaxError: Unexpected end of input\n')
  check('faults: an edit by a command is judged too, and what the command printed itself is not said again', /b\.js:\d Not valid JavaScript/.test(bySed) && known === '', [bySed, known])

  // ───────────── Python ─────────────
  if (program('python')) {
    const shop = make('shop', { 'shop/__init__.py': '', 'shop/price.py': 'RATE = 2\n\ndef total(rows):\n    return sum(r * RATE for r in rows)\n', 'shop/cart.py': 'from shop.price import total\nfrom . import price\n\ndef cart(rows):\n    return total(rows) + price.RATE\n', 'main.py': 'import os\nfrom shop.cart import cart\nprint(cart([1]), os.getcwd())\n' })
    const p = agent(shop, { trusted: () => false, users: async (_r, f) => (f.endsWith('price.py') ? [path.join(shop, 'shop', 'cart.py')] : []) })
    const syntax = await p.edit({ 'main.py': 'def f(:\n    pass\n' })
    const names = await p.edit({ 'main.py': 'import os\nfrom shop.cart import cart, basket\n\ndef show(rows):\n    for r in rows:\n        print(r, tottal)\n    return [x for x in rows if (y := x)] and y\n' })
    const across = await p.edit({ 'shop/price.py': (t) => t.replace('def total', 'def total_of').replace('RATE', 'TAX').replace('* RATE', '* TAX') })
    check('faults: Python: the form, a name nobody defined, a name another file does not have', /main\.py:1 Not valid Python/.test(syntax) && names === "New since this edit (go on if your next one mends it): main.py:2 'shop.cart' has no 'basket'.\nmain.py:6 The name 'tottal' is not defined.", [syntax, names])
    check('faults: Python: a name that others still use', /cart\.py:1 'shop\.price' has no 'total'/.test(across) && /cart\.py:5 'price' has no 'RATE'/.test(across), across)
    const fine = await p.edit({ 'other.py': '"""x"""\nfrom __future__ import annotations\nimport typing as t\ntry:\n    import tomllib\nexcept ImportError as e:\n    tomllib = None\n    print(e)\nif t.TYPE_CHECKING:\n    from shop.price import Nope\nclass A:\n    x = 1\n    y = [x for _ in range(3)]\n    def f(self, *a, **k):\n        global made\n        made = lambda z: z\n        nonsense = locals()\n        def g():\n            nonlocal nonsense\n            nonsense = 1\n        return __class__, a, k, g\ndef late():\n    return defined_later()\ndef defined_later():\n    return made\nmatch 1:\n    case {"a": q, **rest}:\n        print(q, rest)\n    case [f, *others] | (f, others):\n        print(f, others)\nprint(__file__, tomllib)\n' })
    check('faults: Python that only looks wrong stays unsaid', /^New[^\n]+other\.py:10 'shop\.price' has no 'Nope'\.$/.test(fine), fine)
  }

  // ───────────── TypeScript ─────────────
  const ts = path.resolve('node_modules/typescript')
  const native = path.resolve(`node_modules/@typescript/typescript-${process.platform}-${process.arch}`)
  if (fs.existsSync(native)) {
    const app = make('app', {
      'tsconfig.json': '{"compilerOptions":{"strict":true,"noEmit":true,"noUnusedLocals":true,"module":"esnext","moduleResolution":"bundler","target":"es2022","types":[]},"include":["src"]}',
      'src/price.ts': 'export interface Row { price: number; count: number }\nexport function total(rows: Row[]): number {\n  return rows.reduce((a, r) => a + r.price * r.count, 0)\n}\n',
      'src/index.ts': "export * from './price'\n", 'src/cart.ts': "import { total, type Row } from './index'\nexport const cart = (rows: Row[]): string => total(rows).toFixed(2)\n",
      'src/old.ts': 'export const wrong: number = "a"\nexport const fine = 1\n',
    })
    fs.mkdirSync(path.join(app, 'node_modules', '@typescript'), { recursive: true })
    fs.symlinkSync(ts, path.join(app, 'node_modules', 'typescript'), 'junction')
    fs.symlinkSync(native, path.join(app, 'node_modules', '@typescript', path.basename(native)), 'junction')
    const users = async (_r: string, f: string): Promise<string[]> => ({ 'price.ts': ['src/index.ts'], 'index.ts': ['src/cart.ts'] } as Record<string, string[]>)[path.basename(f)]?.map((x) => path.join(app, x)) || []
    const no = agent(app, { users, trusted: () => false })
    same('faults: the project’s own TypeScript is not started before the project is trusted', [await no.edit({ 'src/old.ts': (t) => t.replace('fine = 1', 'fine: string = 1') }), no.faults.running.length], ['', 0])
    const low = agent(app, { users, free: () => 2 ** 29 })
    same('faults: nor when memory is short', [await low.edit({ 'src/old.ts': (t) => `${t}\n` }), low.faults.running.length], ['', 0])
    fs.writeFileSync(path.join(app, 'src/old.ts'), 'export const wrong: number = "a"\nexport const fine = 1\n')

    const t = agent(app, { users })
    const cold = await t.said(await t.edit({ 'src/price.ts': (x) => x.replace('r.price *', 'r.prize *') }))
    check('faults: TypeScript: a fault the edit made, at the latest with the step after a cold start', /src\/price\.ts:3 Property 'prize' does not exist on type 'Row'\. Did you mean 'price'\?/.test(cold), cold)
    const began = performance.now()
    same('faults: TypeScript: mended, and nothing is said', await t.edit({ 'src/price.ts': (x) => x.replace('r.prize *', 'r.price *') }), '')
    check('faults: TypeScript: warm, the answer is there in a moment', performance.now() - began < 1000, performance.now() - began)
    const across = await t.edit({ 'src/price.ts': (x) => x.replace('function total', 'function totalOf') })
    check('faults: TypeScript: who still uses the old name, through a file that only passes it on', /src\/cart\.ts:1 .*'total'/.test(across), across)
    same('faults: TypeScript: several files in one go are judged after the last', await t.edit({ 'src/price.ts': (x) => x.replace('totalOf', 'sum'), 'src/cart.ts': (x) => x.replace(/total/g, 'sum'), 'src/new.ts': "import { sum } from './price'\nexport const n = sum([])\n" }), '')
    same('faults: TypeScript: what was wrong before, and what is only not used yet, stays unsaid', [await t.edit({ 'src/old.ts': (x) => x.replace('fine = 1', 'fine = 2') }), await t.edit({ 'src/new.ts': (x) => `import { cart } from './cart'\n${x}` })], ['', ''])
    const other = await t.edit({ 'src/old.ts': (x) => `const pad = 1\nvoid pad\n${x}export const more: number = "b"\n` })
    check('faults: TypeScript: a new one beside the old one, though the old one moved', /old\.ts:5 /.test(other) && !/old\.ts:3 /.test(other), other)
    // Something else changes a file on the disk.
    fs.writeFileSync(path.join(app, 'src/cart.ts'), "import { sum, type Row } from './index'\nexport const cart = (rows: Row[]): string => sum(rows).toFixed(2)\nexport const late = 1\n")
    await new Promise((r) => setTimeout(r, 300))
    same('faults: TypeScript: what others changed meanwhile is known', await t.edit({ 'src/new.ts': "import { sum } from './price'\nimport { late } from './cart'\nexport const n = sum([]) + late\n" }), '')
    const gone = await t.edit({ 'src/price.ts': null })
    check('faults: TypeScript: a file taken away that others need', /price/.test(gone), gone)
    fs.writeFileSync(path.join(app, 'src/price.ts'), 'export interface Row { price: number; count: number }\nexport const sum = (rows: Row[]): number => rows.length\n')
    // It dies: work goes on, and the next edit starts another.
    const pid = t.faults.running[0]!.pid!
    process.kill(pid)
    await c.until('the dead server is noticed', () => !t.faults.running.length)
    const again = await t.said(await t.edit({ 'src/price.ts': (x) => x.replace('rows.length', 'rows.lenght') }))
    check('faults: TypeScript: ended from outside it starts again with the next edit', /lenght/.test(again) && t.faults.running[0]?.pid !== pid, again)
    const last = t.faults.running[0]!.pid!
    t.faults.close()
    const alive = (): boolean => { try { process.kill(last, 0); return true } catch { return false } }
    await c.until('its process is gone with the app', () => !alive())
    const rest = agent(app, { users, restMs: 300 })
    await rest.edit({ 'src/price.ts': (x) => x.replace('lenght', 'length') })
    const its = rest.faults.running[0]!.pid!
    await c.until('let go at rest', () => !rest.faults.running.length)
    await c.until('and its process ends', () => { try { process.kill(its, 0); return false } catch { return true } })
    check('faults: TypeScript: let go at rest', true)
  }
}
