// Facts about a project folder an agent can use before it looks around: what kind of project it is, which package
// manager, which checks already exist, and the top-level layout. Nothing is run, nothing is fetched, nothing is walked:
// one directory listing of the folder itself, and (for JavaScript) the script NAMES in a small package.json.
//
// Every word of the answer comes from the fixed lists below. A folder name, a file's text, a script's command or a
// path never reaches the output, so a hostile project cannot put words in an agent's briefing through this. A symbolic
// link (or a Windows junction) is never followed, and a folder that is a drive root, the home folder, a network share
// or a device name gives nothing. Empty means "nothing safe or clear to say".
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** The answer is at most this long. */
export const SIGNALS_MAX = 500
/** A package.json larger than this is not read. */
export const PACKAGE_JSON_MAX = 128 * 1024

interface Kind {
  /** Files at the root (lower case) that mark it. */
  files: string[]
  /** Extensions at the root that mark it (lower case, with the dot). */
  ext?: string[]
  label: string
  /** What its usual checks are called, when its toolchain defines them (not read from the project). */
  checks?: string
}

// Order is the order they are named in.
const KINDS: Kind[] = [
  { files: ['package.json'], label: 'JavaScript/TypeScript' },
  { files: ['deno.json', 'deno.jsonc'], label: 'Deno', checks: 'deno test, deno lint' },
  { files: ['pyproject.toml', 'requirements.txt', 'setup.py', 'setup.cfg', 'pipfile'], label: 'Python' },
  { files: ['cargo.toml'], label: 'Rust (Cargo)', checks: 'cargo test, cargo clippy' },
  { files: ['go.mod'], label: 'Go', checks: 'go test ./..., go vet ./...' },
  { files: ['pom.xml'], label: 'Java (Maven)', checks: 'mvn test' },
  { files: ['build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts'], label: 'JVM (Gradle)', checks: 'gradle test' },
  { files: [], ext: ['.sln', '.csproj', '.fsproj'], label: '.NET', checks: 'dotnet test' },
  { files: ['gemfile'], label: 'Ruby' },
  { files: ['composer.json'], label: 'PHP' },
  { files: ['mix.exs'], label: 'Elixir', checks: 'mix test' },
  { files: ['pubspec.yaml'], label: 'Dart/Flutter', checks: 'dart analyze, dart test' },
  { files: ['cmakelists.txt'], label: 'C/C++ (CMake)' },
]

/** Lock files and what manager they mean. Several different ones at once is not a clear answer. */
const JS_LOCKS: [string, string][] = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['package-lock.json', 'npm'],
  ['npm-shrinkwrap.json', 'npm'],
  ['bun.lockb', 'bun'],
  ['bun.lock', 'bun'],
]
const PY_MANAGERS: [string, string][] = [
  ['uv.lock', 'uv'],
  ['poetry.lock', 'poetry'],
  ['pipfile.lock', 'pipenv'],
]

/** Script names an agent can rely on being the project's own, when the package.json lists them. */
const SCRIPT_NAMES = ['test', 'test:unit', 'test:e2e', 'auto-test', 'lint', 'typecheck', 'type-check', 'check', 'build', 'format', 'format:check', 'dev', 'start']

/** Files at the root that tell of other tooling, by what to call it. */
const TOOLS: [string[], string][] = [
  [['tsconfig.json'], 'tsconfig'],
  [['pytest.ini', 'tox.ini', 'noxfile.py', 'conftest.py'], 'pytest/tox config'],
  [['ruff.toml', '.ruff.toml'], 'ruff'],
  [['mypy.ini', '.mypy.ini'], 'mypy'],
  [['.eslintrc', '.eslintrc.js', '.eslintrc.cjs', '.eslintrc.json', 'eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs', 'eslint.config.ts'], 'eslint'],
  [['biome.json', 'biome.jsonc'], 'biome'],
  [['.prettierrc', '.prettierrc.json', 'prettier.config.js'], 'prettier'],
  [['vitest.config.ts', 'vitest.config.js', 'vitest.config.mjs'], 'vitest'],
  [['jest.config.js', 'jest.config.ts', 'jest.config.cjs', 'jest.config.mjs'], 'jest'],
  [['playwright.config.ts', 'playwright.config.js'], 'playwright'],
  [['makefile', 'gnumakefile'], 'Makefile'],
  [['justfile'], 'justfile'],
  [['taskfile.yml', 'taskfile.yaml'], 'Taskfile'],
  [['dockerfile', 'docker-compose.yml', 'docker-compose.yaml', 'compose.yaml'], 'Docker'],
  [['turbo.json'], 'turbo'],
  [['nx.json'], 'nx'],
  [['lerna.json'], 'lerna'],
  [['pnpm-workspace.yaml'], 'pnpm workspace'],
]

/** Folders at the root worth naming (lower case). */
const DIRS = ['src', 'app', 'lib', 'packages', 'apps', 'crates', 'cmd', 'internal', 'pkg', 'tests', 'test', 'spec', '__tests__', 'e2e', 'scripts', 'docs', 'examples', 'tools']

const DEVICE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

/** Whether this is a folder this module will look in at all. */
export function isUsableRoot(root: unknown): root is string {
  if (typeof root !== 'string' || !root || root.length > 1024 || root.includes('\0')) return false
  // Network shares and device paths: \\server\share, //server/share, \\.\COM1, \\?\C:\...
  if (/^[\\/]{2}/.test(root)) return false
  if (!path.isAbsolute(root)) return false
  const resolved = path.resolve(root)
  const parsed = path.parse(resolved)
  if (resolved === parsed.root) return false
  if (/^[a-z]:$/i.test(resolved)) return false
  if (DEVICE.test(path.basename(resolved).replace(/\..*$/, ''))) return false
  const same = (a: string, b: string): boolean => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b)
  let home = ''
  try {
    home = path.resolve(os.homedir())
  } catch {
    /* no home known */
  }
  if (home && same(resolved, home)) return false
  return true
}

/** The names of the scripts a package.json lists, from the fixed list only; null when it cannot be read safely. */
async function scriptNames(file: string): Promise<{ scripts: string[]; manager: string | null; workspaces: boolean } | null> {
  let handle: fs.promises.FileHandle | null = null
  try {
    const before = await fs.promises.lstat(file)
    if (!before.isFile() || before.isSymbolicLink() || before.size > PACKAGE_JSON_MAX) return null
    handle = await fs.promises.open(file, 'r')
    const st = await handle.stat()
    // The file must still be the regular file looked at: not swapped for something else in between.
    if (!st.isFile() || st.size > PACKAGE_JSON_MAX || st.size !== before.size || st.ino !== before.ino || st.dev !== before.dev) return null
    const bytes = Buffer.alloc(st.size + 1)
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0)
    if (bytesRead !== st.size) return null
    const text = bytes.toString('utf8', 0, bytesRead)
    const json = JSON.parse(text) as unknown
    if (!json || typeof json !== 'object' || Array.isArray(json)) return null
    const o = json as Record<string, unknown>
    const scripts = o.scripts && typeof o.scripts === 'object' && !Array.isArray(o.scripts) ? o.scripts as Record<string, unknown> : {}
    const have = new Set(Object.keys(scripts).filter(n => typeof scripts[n] === 'string' && scripts[n].trim()))
    // "packageManager": "pnpm@9.1.0": only the manager's name, matched against the fixed four.
    const pm = typeof o.packageManager === 'string' ? /^(pnpm|yarn|npm|bun)@/.exec(o.packageManager)?.[1] ?? null : null
    return { scripts: SCRIPT_NAMES.filter((n) => have.has(n)), manager: pm, workspaces: Array.isArray(o.workspaces) || (!!o.workspaces && typeof o.workspaces === 'object') }
  } catch {
    return null
  } finally {
    await handle?.close().catch(() => undefined)
  }
}

/**
 * Concise, factual hints about the project folder `root` for an agent's briefing (at most SIGNALS_MAX characters), or ''
 * when the folder is not one to look in or nothing clear can be said. Reads one directory listing and, for a JavaScript
 * project, the script names of a small regular package.json at the root. Never runs anything, never follows a link.
 */
export async function projectSignals(root: string): Promise<string> {
  try {
    if (!isUsableRoot(root)) return ''
    const dir = path.resolve(root)
    const top = await fs.promises.lstat(dir)
    if (!top.isDirectory() || top.isSymbolicLink()) return ''
    const entries = await fs.promises.readdir(dir, { withFileTypes: true })
    const files = new Set<string>()
    const dirs = new Set<string>()
    const exts = new Set<string>()
    for (const e of entries) {
      // A link or junction is not followed, and does not count as a file or a folder.
      if (e.isSymbolicLink()) continue
      const name = e.name.toLowerCase()
      if (e.isFile()) {
        files.add(name)
        const x = path.extname(name)
        if (x) exts.add(x)
      } else if (e.isDirectory()) dirs.add(name)
    }
    const kinds = KINDS.filter((k) => k.files.some((f) => files.has(f)) || (k.ext ?? []).some((x) => exts.has(x)))
    // Folders alone say nothing clear.
    if (!kinds.length) return ''

    const parts: string[] = []
    const js = kinds.some((k) => k.label === 'JavaScript/TypeScript')
    const pkg = js && files.has('package.json') ? await scriptNames(path.join(dir, 'package.json')) : null

    const labels = kinds.map((k) => k.label)
    parts.push(`Project: ${labels.join(' + ')}.`)

    // Package manager: the lock files, or package.json's own word, and only when they agree.
    const mgrs = new Set<string>()
    if (js) {
      for (const [f, m] of JS_LOCKS) if (files.has(f)) mgrs.add(m)
      if (pkg?.manager) mgrs.add(pkg.manager)
    }
    if (kinds.some((k) => k.label === 'Python')) for (const [f, m] of PY_MANAGERS) if (files.has(f)) mgrs.add(m)
    if (mgrs.size === 1) parts.push(`Package manager: ${[...mgrs][0]}.`)

    if (pkg?.scripts.length) parts.push(`Declared package.json scripts ${pkg.scripts.join(', ')}.`)
    const checks = kinds.map(k => k.checks).filter(Boolean)
    if (checks.length) parts.push(`Typical checks (unverified): ${checks.join('; ')}.`)

    const tools: string[] = []
    for (const [names, label] of TOOLS) if (names.some((n) => files.has(n))) tools.push(label)
    if (pkg?.workspaces && !tools.includes('pnpm workspace')) tools.push('workspaces')
    if (tools.length) parts.push(`Tooling: ${tools.join(', ')}.`)

    const layout = DIRS.filter((d) => dirs.has(d))
    if (layout.length) parts.push(`Top-level folders: ${layout.join(', ')}.`)
    if (dirs.has('.github')) parts.push('GitHub folder: .github.')

    // Whole sentences only, most important first.
    let out = ''
    for (const p of parts) {
      const next = out ? `${out} ${p}` : p
      if (next.length > SIGNALS_MAX) break
      out = next
    }
    return out
  } catch {
    return ''
  }
}
