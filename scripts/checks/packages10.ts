// The package you really have (src/main/code/packages*.ts): find_code answers from the installed types and files, and an
// error that says a name does not exist gets the right one. Made-up packages, and nothing of them is ever run: each of
// them would leave a mark if it were.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { aboutPackage, namesFor, packagesIn } from '../../src/main/code/packages-say'
import { closest, splitName } from '../../src/main/code/packages'
import { namesPart } from '../../src/main/code/covers'
import { findCodeTool } from '../../src/main/code/tool'
import { program } from '../../src/main/buttons/programs'

export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ens-packages-')))
  const root = path.join(tmp, 'shop')
  const put = (f: string, t: string): string => { const at = path.join(root, f); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, t); return at }
  const mark = path.join(tmp, 'was-run')
  const bomb = `require('node:fs').writeFileSync(${JSON.stringify(mark)}, 'x')\n`

  put('package.json', JSON.stringify({ name: 'shop', dependencies: { paint: '3', plain: '1', gone: '2' } }))
  // paint 3: `blend` became `mix`, `new Brush().paintLine` became `strokeLine`, no default export any more.
  put('node_modules/paint/package.json', JSON.stringify({ name: 'paint', version: '3.1.4', exports: { '.': { types: './d/index.d.ts', default: './index.js' }, './filters': { types: './d/filters.d.ts', default: './filters.js' }, './package.json': './package.json' } }))
  for (const f of ['index.js', 'filters.js', 'postinstall.js']) put(`node_modules/paint/${f}`, bomb)
  put('node_modules/paint/d/index.d.ts', [
    "export * from './colour'", "export { Brush, type BrushOptions } from './brush'", "import * as shapes from './shapes'", 'export { shapes }', '',
  ].join('\n'))
  put('node_modules/paint/d/colour.d.ts', '/** Mixes two colours.\n * @param share how much of the second */\nexport declare function mixColours(a: string, b: string, share?: number): string;\nexport declare const PALETTE: readonly string[];\n')
  put('node_modules/paint/d/brush.d.ts', 'export interface BrushOptions { width?: number; roundCap?: boolean }\ndeclare class Base { clearAll(): void }\nexport declare class Brush extends Base {\n  constructor(options?: BrushOptions);\n  /** Draws a line. */\n  strokeLine(from: number, to: number): this;\n  /** @deprecated use `width` */\n  size: number;\n  private secret;\n}\n')
  put('node_modules/paint/d/shapes.d.ts', 'export declare function circle(radius: number): string;\nexport declare function square(side: number): string;\n')
  put('node_modules/paint/d/filters.d.ts', 'export declare function blurEdges(px: number): void;\n')
  put('node_modules/paint/CHANGELOG.md', '# 3.0.0\n\n- `smudge` was removed, use `mixColours` with a share instead.\n')
  // plain: a script without types of its own. Its folder has them under @types, one version behind the way they are written.
  put('node_modules/plain/package.json', JSON.stringify({ name: 'plain', version: '1.2.0', main: 'main.js' }))
  put('node_modules/plain/main.js', `${bomb}exports.readAll = () => 1\nexports.writeAll = () => 2\n`)

  // ───────────── find_code ─────────────
  const all = await aboutPackage(root, 'paint')
  check('packages: a package of exactly the installed version, with its parts and names', /^paint 3\.1\.4 /.test(all) && /filters/.test(all) && ['mixColours', 'PALETTE', 'Brush', 'shapes', 'BrushOptions'].every((n) => all.includes(n)), all)
  const fn = await aboutPackage(root, 'paint.mixColours')
  check('packages: a function with how it is called, its note and its place', /mixColours\(a: string, b: string, share\?: number\): string/.test(fn) && /Mixes two colours/.test(fn) && /node_modules\/paint\/d\/colour\.d\.ts:3/.test(fn), fn)
  const cls = await aboutPackage(root, 'Brush from paint')
  check('packages: a class with what it has, also from its parent, and nothing private', /strokeLine\(from/.test(cls) && /clearAll/.test(cls) && /size[^\n]*deprecated/.test(cls) && !/secret/.test(cls), cls)
  check('packages: a part, a group, and a name in it', /blurEdges/.test(await aboutPackage(root, 'paint/filters')) && /circle/.test(await aboutPackage(root, 'paint.shapes')) && /side: number/.test(await aboutPackage(root, 'paint.shapes.square')))
  const gone = await aboutPackage(root, 'paint.smudge')
  check('packages: a name that is gone is said to be, with what its notes tell', /has no "smudge"/.test(gone) && /use `mixColours`/.test(gone), gone)
  check('packages: a script without types is read, not run', /readAll, writeAll/.test(await aboutPackage(root, 'plain')))
  same('packages: nothing for what is no package here', [await aboutPackage(root, 'src/main.ts'), await aboutPackage(root, './paint'), await aboutPackage(root, 'createChat'), await aboutPackage(root, 'gone'), await aboutPackage(root, '../../etc/passwd'), await aboutPackage(root, '')], ['', '', '', '', '', ''])
  const q = await packagesIn(root, 'Where do we mix colours with paint?')
  check('packages: a question that names one gets its fitting names', /paint 3\.1\.4/.test(q) && /mixColours/.test(q) && !/strokeLine/.test(q), q)
  same('packages: a question that names none gets nothing', [await packagesIn(root, 'where is the total worked out'), await packagesIn(root, 'the painting of the wall')], ['', ''])
  check('packages: named and not installed is said', /gone is named in package\.json and not installed/.test(await packagesIn(root, 'how do we call gone')))
  const tool = findCodeTool({ usable: () => true, find: async () => '' } as never, () => root)
  check('packages: the tool says a package can be asked, and is no longer for it', /package/.test(JSON.stringify((tool.schema.about as { description?: string }).description)) && ((tool.schema.about as { description?: string }).description || '').length <= 118)

  // ───────────── an error ─────────────
  const js = async (file: string, text: string, error: (at: string) => string): Promise<string[]> => namesFor(root, error(put(file, text)))
  const missing = (name: string, from = 'paint') => (): string => `import { ${name} } from '${from}'\n         ^\nSyntaxError: The requested module '${from}' does not provide an export named '${name}'\n    at ModuleJob._instantiate`
  let r = await js('a.mjs', '', missing('mixColors'))
  check('names: an export that is written another way', r.length === 1 && /paint 3\.1\.4 is installed, and it has no "mixColors"\. Nearest there: mixColours/.test(r[0]!), r)
  r = await js('b.mjs', '', missing('smudge'))
  check('names: one that is gone, by the package’s own notes', /use `mixColours`/.test(r[0] || ''), r)
  r = await js('c.mjs', '', missing('default'))
  check('names: no default export', /has no default export\. It gives out: .*mixColours/.test(r[0] || '') && !/BrushOptions/.test(r[0] || ''), r)
  r = await js('d.mjs', "import * as P from 'paint'\nconst brush = new P.Brush({ width: 2 })\nbrush.strokeLines(1, 2)\n", (at) => `TypeError: brush.strokeLines is not a function\n    at file:///${at.replace(/\\/g, '/')}:3:7\n    at ModuleJob.run`)
  check('names: a method, through what the variable was made of', /its Brush has no "strokeLines"\. Nearest there: strokeLine/.test(r[0] || ''), r)
  r = await js('d2.mjs', "import { Brush } from 'paint'\nconst brush = new Brush()\nbrush.ellipse(1, 2)\n", (at) => `TypeError: brush.ellipse is not a function\n    at file:///${at.replace(/\\/g, '/')}:3:7`)
  check('names: nothing near in a small type: what it has', /has no "ellipse"\. It has: .*strokeLine.*clearAll/.test(r[0] || ''), r)
  r = await js('d3.mjs', "import * as P from 'paint'\nconst brush = new P.Brush({ width: 2 })\nbrush.strokeLines(1, 2)\n", (at) => `not ok 1 - draws\n  ---\n  error: 'brush.strokeLines is not a function'\n  code: 'ERR_TEST_FAILURE'\n  name: 'TypeError'\n  stack: |-\n    draw (file:///${at.replace(/\\/g, '/')}:3:7)\n    Test.run (node:internal/test_runner/test:1047:25)`)
  check('names: the same out of Node’s test report', /strokeLine/.test(r[0] || ''), r)
  r = await js('e.mjs', "import { shapes } from 'paint'\nshapes.circel(2)\n", (at) => `TypeError: shapes.circel is not a function\n    at file:///${at.replace(/\\/g, '/')}:2:8`)
  check('names: a name in a group', /circle\(radius: number\)|circle/.test(r[0] || ''), r)
  r = await js('src/f.ts', "import { Brush } from 'paint'\nnew Brush().strokeLin(1, 2)\n", () => `src/f.ts(2,13): error TS2339: Property 'strokeLin' does not exist on type 'Brush'.`)
  check('names: TypeScript says a type has no such name', /strokeLine/.test(r[0] || ''), r)
  r = await js('src/g.ts', '', () => `src/g.ts(1,10): error TS2305: Module '"paint"' has no exported member 'Palette'.`)
  check('names: TypeScript says a module has no such name', /PALETTE/.test(r[0] || ''), r)
  r = await js('h.mjs', "import { blurEdges } from 'paint/filter'\n", () => `Error [ERR_PACKAGE_PATH_NOT_EXPORTED]: Package subpath './filter' is not defined by "exports" in ${path.join(root, 'node_modules', 'paint', 'package.json')} imported from ${path.join(root, 'h.mjs')}`)
  check('names: a part that is not there', /has no part "filter"\. Nearest: filters/.test(r[0] || ''), r)

  // Silence where it is not sure.
  same('names: nothing for own things, for what is there, and for plain objects', [
    await js('i.mjs', 'const a = { b: 1 }\na.map((x) => x)\n', (at) => `TypeError: a.map is not a function\n    at file:///${at.replace(/\\/g, '/')}:2:3`),
    await js('j.mjs', "import { total } from './total.mjs'\ntotal.summ()\n", (at) => `TypeError: total.summ is not a function\n    at file:///${at.replace(/\\/g, '/')}:2:7`),
    await js('k.mjs', '', missing('mixColours')),
    await js('l.mjs', '', missing('x', './own.mjs')),
    await js('m.mjs', '', missing('readFil', 'node:fs')),
    await js('n.mjs', '', missing('anything', 'not-installed')),
    await js('src/o.ts', "import { Brush } from 'paint'\ninterface Cart { rows: number[] }\n", () => `src/o.ts(3,1): error TS2339: Property 'strokeLine' does not exist on type 'Cart'.`),
    await namesFor(root, 'ok 12 tests passed'),
  ], [[], [], [], [], [], [], [], []])
  const far = await js('p.mjs', "import { shapes } from 'paint'\nshapes.exportPdf()\n", (at) => `TypeError: shapes.exportPdf is not a function\n    at file:///${at.replace(/\\/g, '/')}:2:8`)
  check('names: with nothing near, no wrong name is offered', far.length === 1 && !/Nearest/.test(far[0]!) && /find_code with about/.test(far[0]!), far)
  // A type that something unknown is added to: a missing name is not sure.
  put('node_modules/loose/package.json', JSON.stringify({ name: 'loose', version: '1.0.0', types: 'i.d.ts' }))
  put('node_modules/loose/i.d.ts', "export * from 'not-here'\nexport declare const known: number;\n")
  same('names: a package whose types lead to something that is not installed is left alone', await js('q.mjs', '', missing('knwon', 'loose')), [])

  // Long and hostile lines do not hold the worker up.
  const start = performance.now()
  await js('r.mjs', `import { z } from 'paint'\nz${'.a((((((('.repeat(400)}\nz${'  .  a()'.repeat(4000)}\nz.bad()\n`, (at) => `TypeError: z.bad is not a function\n    at file:///${at.replace(/\\/g, '/')}:3:3`)
  await namesFor(root, `TypeError: ${'a.b('.repeat(20_000)} is not a function\n`)
  await namesFor(root, `Property 'x' does not exist on type '${'A<'.repeat(30_000)}`)
  check('names: a hostile error is read in no time', performance.now() - start < 1500, Math.round(performance.now() - start))

  // Beside the step: only for a command that failed, once in a reply.
  const say = namesPart(() => ({ names: async (_r: string, t: string) => (/broken/.test(t) ? ['the right name'] : []) }) as never)
  const turn = {}, step = (failed: boolean | undefined, output: string) => ({ chatId: 'c', agentId: 'a', root, turn, team: false, edits: [], commands: [{ command: 'x', cwd: root, output, failed }] })
  const sig = new AbortController().signal
  same('names: once in a reply, and never for a command that went well', [await say(step(false, 'broken') as never, sig), await say(step(undefined, 'broken') as never, sig), await say(step(true, 'broken') as never, sig)], [[], ['the right name'], []])

  same('packages: what is asked for is taken apart', [splitName('@a/b/c.d'), splitName('three.Vector3'), closest(['setAttribute', 'getIndex'], 'addAttribute', 1, 0.6)], [{ name: '@a/b', rest: '/c.d' }, { name: 'three', rest: '.Vector3' }, ['setAttribute']])

  // ───────────── Python ─────────────
  if (program('python')) {
    put('requirements.txt', 'crate')
    const site = process.platform === 'win32' ? '.venv/Lib/site-packages' : '.venv/lib/python3.12/site-packages'
    const pyBomb = `open(${JSON.stringify(mark)}, 'w').write('x')\n`
    put(`${site}/crate/__init__.py`, `${pyBomb}from .frame import Frame\nfrom .tools import join_rows as join\n__version__ = '2.1.0'\n`)
    put(`${site}/crate/frame.py`, 'class Base:\n    def close(self): ...\n\nclass Frame(Base):\n    """Rows and columns."""\n    def group_by(self, name): ...\n    def to_text(self, path, line_end="\\n", header=True): ...\n')
    put(`${site}/crate/tools.py`, 'def join_rows(a, b, how="left"):\n    """Joins."""\n')
    put(`${site}/crate-2.1.0.dist-info/METADATA`, 'Metadata-Version: 2.1\nName: crate\nVersion: 2.1.0\n')
    put(`${site}/crate-2.1.0.dist-info/top_level.txt`, 'crate\n')
    const pf = await aboutPackage(root, 'crate.Frame')
    check('python: a class with what it has', /crate 2\.1\.0/.test(pf) && /group_by/.test(pf) && /close/.test(pf), pf)
    check('python: a function behind another name', /how="?'?left/.test(await aboutPackage(root, 'crate.join')))
    const at = put('run.py', 'import crate\nf = crate.Frame()\nf.groupby("a")\n')
    const trace = (e: string): string => `Traceback (most recent call last):\n  File "${at}", line 3, in <module>\n    x\n${e}\n`
    const errors = ["AttributeError: 'Frame' object has no attribute 'groupby'", "ImportError: cannot import name 'join_row' from 'crate'", "TypeError: Frame.to_text() got an unexpected keyword argument 'line_ends'", "AttributeError: 'Frame' object has no attribute 'close'", "AttributeError: 'dict' object has no attribute 'foo'"]
    const [a, b, k, there, plain] = await Promise.all(errors.map((e) => namesFor(root, trace(e))))
    check('python: a method, an import, an argument', /group_by/.test(a![0] || '') && /crate 2\.1\.0 is installed/.test(b![0] || '') && /Nearest: line_end/.test(k![0] || ''), [a, b, k])
    same('python: nothing for what is there and for plain objects', [there, plain], [[], []])
  }
  check('packages: nothing of them was run', !fs.existsSync(mark))
  fs.rmSync(tmp, { recursive: true, force: true })
}
