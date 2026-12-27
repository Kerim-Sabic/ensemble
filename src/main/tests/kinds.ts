// How a project tests itself: which program, which files, how some of them are run alone and what they say. Read out of
// the project's own files; nothing is started here.
import fs from 'node:fs'
import path from 'node:path'

export type Kind = 'vitest' | 'jest' | 'node' | 'pytest' | 'go' | 'own'
/** `runner`: a program of the project's packages, asked through Node. */
export interface Tool { kind: Kind; dir: string; flags: string[]; runner?: string; wanted: (rel: string) => boolean }
export interface Told { file: string; ms?: number; failed: { name: string; why: string }[] }

const read = (f: string): string => { try { return fs.statSync(f).size < 4 * 1024 * 1024 ? fs.readFileSync(f, 'utf8') : '' } catch { return '' } }
const slash = (p: string): string => p.split(path.sep).join('/')
/** Tests that reach outside, or need something that has to run first: only when somebody starts them. */
const OUTSIDE = /(?:^|[/._-])(?:e2e|smoke|live|integration|playwright|cypress|acceptance|bench(?:mark)?s?)(?:[/._-]|$)/i
const JS_TEST = /(?:\.|-|_)(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)__tests__\/.+\.[cm]?[jt]sx?$/
const LEAVE = /^(?:node_modules|\.git|\.venv|venv|env|dist|out|build|coverage|__pycache__|vendor|target|\.next|\.cache|site-packages)$/

/** `test/**\/*.test.{js,ts}` as a rule. Only what test scripts use. */
export function globRule(glob: string): RegExp {
  let out = ''
  const g = glob.replace(/^\.\//, '')
  for (let i = 0; i < g.length; i++) {
    const c = g[i]!
    if (c === '*' && g[i + 1] === '*') { i++; if (g[i + 1] === '/') { i++; out += '(?:[^/]+/)*' } else out += '.*' }
    else if (c === '*') out += '[^/]*'
    else if (c === '?') out += '[^/]'
    else if (c === '{') out += '(?:'
    else if (c === '}') out += ')'
    else if (c === ',') out += '|'
    else out += /[\w/-]/.test(c) ? c : `\\${c}`
  }
  try { return new RegExp(`^${out}$`) } catch { return /^$/ }
}

/** The words of one plain command. Null when more than one thing happens in it. */
function plain(script: string): string[] | null {
  const s = script.trim().replace(/^(?:cross-env\s+)?(?:[A-Z_][A-Z0-9_]*=[^\s"']*\s+)+/, '')
  if (/[;&|<>`$\n]/.test(s)) return null
  return (s.match(/"[^"]*"|'[^']*'|[^\s"']+/g) || []).map((w) => w.replace(/^["']|["']$/g, ''))
}

/** What tests the project at `root`. Null: nothing the app knows. */
export function toolOf(root: string): Tool | null {
  const text = read(path.join(root, 'package.json'))
  if (text) {
    try {
      const pkg = JSON.parse(text) as { scripts?: Record<string, string>; dependencies?: object; devDependencies?: object }
      const words = plain(pkg.scripts?.test || '')
      // A project with a runner of its own can say how some files are tested.
      const some = plain(pkg.scripts?.['test:files'] || '')
      if (some?.[0] === 'node' && some[1]) return { kind: 'own', dir: root, flags: some.slice(1), wanted: (f) => JS_TEST.test(f) || /(?:^|\/)(?:tests?|checks)\/[^/]+\.[cm]?[jt]sx?$/.test(f) }
      const has = { ...pkg.dependencies, ...pkg.devDependencies } as Record<string, string>
      const at = words?.findIndex((w) => /^(?:vitest|jest)$/.test(w)) ?? -1
      const name = at >= 0 ? words![at]! : words?.[0] === 'node' && words.includes('--test') ? 'node' : !pkg.scripts?.test ? (has.vitest ? 'vitest' : has.jest ? 'jest' : '') : ''
      if (name === 'node') {
        const flags: string[] = [], globs: string[] = []
        for (let i = 1; i < words!.length; i++) {
          const w = words![i]!
          if (w === '--test' || /^--(?:watch|test-reporter|test-reporter-destination|experimental-test-coverage|test-coverage|test-concurrency|test-only|test-name-pattern|test-shard|test-global-setup)/.test(w)) { if (/^--(?:test-reporter|test-reporter-destination|test-concurrency|test-name-pattern|test-shard)$/.test(w)) i++; if (/^--test-global-setup/.test(w)) return null; continue }
          if (/^(?:-r|--import|--require|--loader|--experimental-loader|--env-file|-C|--conditions)$/.test(w)) { flags.push(w, words![++i] || ''); continue }
          if (w.startsWith('-')) flags.push(w); else globs.push(w)
        }
        const rules = globs.map((g) => (/[*?{]/.test(g) ? globRule(g) : /\.[cm]?[jt]s$/.test(g) ? globRule(g) : globRule(`${g.replace(/\/$/, '')}/**/*`)))
        return { kind: 'node', dir: root, flags, wanted: (f) => /\.[cm]?[jt]s$/.test(f) && (rules.length ? rules.some((r) => r.test(f)) : JS_TEST.test(f) || /(?:^|\/)test\/.+\.[cm]?[jt]s$/.test(f) || /(?:^|\/)test-[^/]+\.[cm]?js$/.test(f)) }
      }
      if (name) {
        const runner = path.join(root, 'node_modules', name, name === 'jest' ? 'bin/jest.js' : 'vitest.mjs')
        // What the script says beside the name (a config, an environment) goes along; its files and its watching do not.
        const more = at >= 0 ? words!.slice(at + 1).filter((w, i, a) => /^--(?:config|root|dir|environment|env|globals|project|passWithNoTests)(?:=|$)|^-c$/.test(w) || /^(?:--(?:config|root|dir|environment|env|project)|-c)$/.test(a[i - 1] || '')) : []
        if (fs.existsSync(runner)) return { kind: name as Kind, dir: root, runner, flags: more, wanted: (f) => JS_TEST.test(f) }
      }
    } catch { /* not readable: no tests of this kind */ }
  }
  if (fs.existsSync(path.join(root, 'go.mod'))) return { kind: 'go', dir: root, flags: [], wanted: (f) => f.endsWith('_test.go') }
  const py = (f: string): boolean => /(?:^|\/)(?:test_[^/]*|[^/]*_test)\.py$/.test(f)
  if (['pytest.ini', 'conftest.py', 'tests/conftest.py', '.pytest.ini'].some((f) => fs.existsSync(path.join(root, f))) || /\[tool\.pytest|\bpytest\b/.test(read(path.join(root, 'pyproject.toml'))) || /^pytest\b/m.test(`${read(path.join(root, 'requirements.txt'))}\n${read(path.join(root, 'requirements-dev.txt'))}`) || /\[(?:tool:)?pytest\]/.test(`${read(path.join(root, 'setup.cfg'))}${read(path.join(root, 'tox.ini'))}`)) return { kind: 'pytest', dir: root, flags: [], wanted: py }
  return null
}

/** All its test files, from the project's folder on. Those that reach outside are left out. */
export async function testFiles(tool: Tool, most = 4000): Promise<string[]> {
  const out: string[] = [], todo = [tool.dir]
  let seen = 0
  while (todo.length && out.length < most && seen < 60_000) {
    const dir = todo.shift()!
    const list = await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [])
    seen += list.length
    for (const e of list) {
      if (e.isDirectory()) { if (!LEAVE.test(e.name)) todo.push(path.join(dir, e.name)); continue }
      if (!e.isFile()) continue
      const rel = slash(path.relative(tool.dir, path.join(dir, e.name)))
      if (tool.wanted(rel) && !OUTSIDE.test(rel)) out.push(rel)
    }
  }
  return out
}

/** What to start for these files, beginning after the program itself, and where it writes what it found. */
export function argsFor(tool: Tool, files: string[], report: string): { program: 'node' | 'python' | 'go'; args: string[]; report: boolean } {
  switch (tool.kind) {
    case 'vitest': return { program: 'node', args: [tool.runner!, 'run', ...tool.flags, '--reporter=json', `--outputFile=${report}`, ...files], report: true }
    case 'jest': return { program: 'node', args: [tool.runner!, '--ci', '--json', `--outputFile=${report}`, ...tool.flags, '--runTestsByPath', ...files], report: true }
    case 'node': return { program: 'node', args: [...tool.flags, '--test', '--test-reporter=tap', ...files], report: false }
    case 'own': return { program: 'node', args: [...tool.flags, ...files], report: false }
    case 'pytest': return { program: 'python', args: ['-m', 'pytest', '-q', '--maxfail=20', '-p', 'no:cacheprovider', `--junitxml=${report}`, ...files], report: true }
    case 'go': return { program: 'go', args: ['test', '-json', ...new Set(files.map((f) => `./${path.posix.dirname(f)}`))], report: false }
  }
}
/** Files of one process: starting one costs little for Node, much for the others. Go tests whole packages. */
export const alone = (kind: Kind): boolean => kind === 'node' || kind === 'own'

const first = (s: string): string => (s.replace(/\u001b\[[0-9;]*m/g, '').split('\n').map((l) => l.trim()).find((l) => l && !/^at /.test(l)) || '').slice(0, 200)
const unxml = (s: string): string => s.replace(/&#10;/g, '\n').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')

/** What a run of `files` found. Null: it did not get as far as testing, which says nothing about the project. */
export function readReport(tool: Tool, files: string[], out: { report: string; text: string; code: number | null; ms: number }): Told[] | null {
  const rel = (f: string): string => slash(path.isAbsolute(f) ? path.relative(real(tool.dir), real(f)) : f)
  if (tool.kind === 'vitest' || tool.kind === 'jest') {
    try {
      const r = JSON.parse(out.report) as { testResults: { name: string; status: string; message?: string; startTime?: number; endTime?: number; assertionResults: { fullName?: string; title?: string; status: string; failureMessages?: string[] | null }[] }[] }
      const list = r.testResults.map((t): Told => {
        const failed = t.assertionResults.filter((a) => a.status === 'failed').map((a) => ({ name: (a.fullName || a.title || '').trim(), why: first((a.failureMessages || []).join('\n')) }))
        if (!failed.length && t.status === 'failed') failed.push({ name: '', why: first(t.message || '') })
        return { file: rel(t.name), ms: t.startTime && t.endTime ? Math.max(0, t.endTime - t.startTime) : undefined, failed }
      })
      return list.length ? list : null
    } catch { return null }
  }
  if (tool.kind === 'pytest') {
    if (!/<testsuite/.test(out.report) || out.code === null || out.code > 1 && !/<testcase/.test(out.report)) return null
    const by = new Map(files.map((f) => [f, { file: f, ms: 0, failed: [] } as Told]))
    for (const m of out.report.matchAll(/<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g)) {
      const at = (n: string): string => unxml(new RegExp(`(?:^|\\s)${n}="([^"]*)"`).exec(m[1]!)?.[1] || '')
      const cls = at('classname') || at('name')
      const file = files.filter((f) => { const mod = f.replace(/\.py$/, '').replace(/\//g, '.'); return cls === mod || cls.startsWith(`${mod}.`) || at('name') === mod || mod.endsWith(`.${cls}`) || mod.endsWith(`.${cls.split('.')[0]}`) }).sort((a, b) => b.length - a.length)[0]
      const t = file && by.get(file)
      if (!t) continue
      t.ms = (t.ms || 0) + Number(at('time') || 0) * 1000
      const bad = /<(?:failure|error)\b[^>]*?message="([^"]*)"/.exec(m[3] || '')
      if (bad) t.failed.push({ name: cls === at('name') ? '' : at('name'), why: first(unxml(bad[1]!)) })
    }
    return [...by.values()]
  }
  if (tool.kind === 'go') {
    const by = new Map<string, Told>(), said = new Map<string, string>()
    let any = false
    for (const row of out.text.split('\n')) {
      let e: { Action?: string; Package?: string; Test?: string; Elapsed?: number; Output?: string }
      try { e = JSON.parse(row) } catch { continue }
      any = true
      const key = `${e.Package}\0${e.Test || ''}`
      if (e.Action === 'output' && e.Test && !/^\s*(?:===|---)/.test(e.Output || '')) said.set(key, (said.get(key) || '') + e.Output)
      // The folder of a package is the end of its name.
      const dirs = [...new Set(files.map((f) => path.posix.dirname(f)))]
      const dir = dirs.filter((d) => d === '.' || e.Package?.endsWith(`/${d}`)).sort((a, b) => b.length - a.length)[0]
      if (dir === undefined) continue
      const file = files.find((f) => path.posix.dirname(f) === dir)!
      const t = by.get(file) || { file, failed: [] }
      by.set(file, t)
      if (!e.Test && (e.Action === 'pass' || e.Action === 'fail')) t.ms = (e.Elapsed || 0) * 1000
      if (e.Action === 'fail' && (e.Test || !t.failed.length)) t.failed.push({ name: e.Test || '', why: first(said.get(key) || 'it does not build') })
    }
    return any ? [...by.values()] : null
  }
  // One file, one process.
  const file = files[0]!
  if (out.code === 0) return [{ file, ms: out.ms, failed: [] }]
  if (out.code === null) return null
  const failed: Told['failed'] = []
  if (tool.kind === 'node') {
    // The innermost ones only: a suite fails because something in it does.
    const rows = out.text.split('\n')
    for (const [i, row] of rows.entries()) {
      const m = /^(\s*)not ok \d+ - (.*?)(?:\s+# .*)?$/.exec(row)
      if (!m || /\s# (?:TODO|SKIP)\b/i.test(row)) continue
      const block = rows.slice(i + 1, i + 40)
      const end = block.findIndex((r) => r.trim() === '...')
      const body = block.slice(0, end < 0 ? 40 : end).join('\n')
      if (/failureType: '(?:subtestsFailed|testCodeFailure)'/.test(body) && /subtest(?:s)? failed/.test(body)) continue
      const why = /^\s*error: (?:\|-?\s*\n\s*)?(.*)$/m.exec(body)?.[1]?.replace(/^'|'$/g, '') || ''
      const name = m[2]!.replace(/\\(.)/g, '$1')
      failed.push({ name: slash(name).endsWith(file) ? '' : name, why: first(why) })
    }
  }
  if (!failed.length) failed.push({ name: '', why: first(out.text.split('\n').filter((l) => /error|fail|expected/i.test(l) && !/^#/.test(l)).join('\n')) })
  return [{ file, ms: out.ms, failed }]
}
const real = (p: string): string => { try { return fs.realpathSync.native(p) } catch { return p } }

/** The test files a run of somebody else says failed, read from what it printed. */
export function failedIn(text: string, dir: string, known: (rel: string) => boolean): Map<string, string[]> {
  const out = new Map<string, string[]>()
  const t = text.replace(/\u001b\[[0-9;]*m/g, '').slice(-200_000)
  const add = (file: string, name = ''): void => {
    const rel = slash(path.isAbsolute(file) ? path.relative(real(dir), real(file)) : path.posix.normalize(slash(file)))
    if (rel.startsWith('..') || !known(rel)) return
    const l = out.get(rel) || []
    if (name.trim() && !l.includes(name.trim())) l.push(name.trim())
    out.set(rel, l)
  }
  for (const m of t.matchAll(/^\s*(?:FAIL|❯)\s+(?:\|[^|]*\|\s*)?([^\s>]+\.[cm]?[jt]sx?)(?:\s+>\s+(.+))?/gm)) add(m[1]!, (m[2] || '').replace(/\s+\d+m?s$/, ''))
  for (const m of t.matchAll(/^(?:FAILED|ERROR) (\S+?\.py)(?:::(\S+))?/gm)) add(m[1]!, (m[2] || '').split('::').at(-1))
  // node --test: `test at test\a.test.mjs:5:1` above each failure, or a location in the block under it.
  for (const m of t.matchAll(/^test at (.+?\.[cm]?[jt]s):\d+:\d+\r?\n✖ (.+?)(?: \([\d.]+ms\))?\r?$/gm)) add(m[1]!, m[2])
  for (const m of t.matchAll(/^\s*not ok \d+ - (.*?)\r?\n\s+---[\s\S]{0,300}?location: '(.+?\.[cm]?[jt]s):\d+:\d+'/gm)) add(m[2]!.replace(/\\\\/g, '\\'), m[1])
  return out
}
