// How long a project's commands take. Which two commands are the same one, what may be written about them, what their
// usual time is, and the words said about it. Pure: the store (src/main/command-times.ts), the agents' block, the
// warning before a command and the live view all stand on this.
import { redact, runOf } from './trace'

/** One command as the store knows it. */
export interface Named {
  /** What makes it this command and no other: the folder inside the project, settings that matter, every word. Hashed before it is kept. */
  key: string
  /** Program, script and plain file names only. */
  label: string
  /** A test, build, lint or type check. */
  check: boolean
  /** Only part of what it could run: one file, one test by name, one section. */
  narrow: boolean
  /** The folder it runs in, when the command moves there itself. */
  dir?: string
}

/** One measured run: `fail` ended with an error (often early), `cut` was stopped by the person or a time limit. */
export interface Timed { ms: number; at: number; how: 'ok' | 'fail' | 'cut' }

/** What a command usually takes, from its last runs. */
export interface Usual {
  mid: number
  /** Past this it is longer than usual. */
  hi: number
  n: number
  /** Every look so far was cut short or failed: it takes at least `mid`. */
  atLeast?: boolean
}

// ───────────── reading a command line ─────────────

interface Part { words: string[]; piped: boolean }

/** The statements of a command line, each with its words; redirects and comments are left out. null when it cannot be read this way. */
function parts(command: string): Part[] | null {
  // A here-document or here-string carries its own text: two of them are never one command.
  if (/<<-?\s*\\?['"]?[A-Za-z_]|@['"][ \t]*\r?\n/.test(command)) return null
  const s = command.replace(/[\\`]\r?\n/g, ' ')
  const out: Part[] = []
  let words: string[] = []
  let word = ''
  let has = false
  let piped = false
  let skip = false
  let depth = 0
  const push = (): void => {
    if (has) { if (skip) skip = false; else words.push(word) }
    word = ''
    has = false
  }
  const end = (nextPiped: boolean): void => {
    push()
    if (words.length) out.push({ words, piped })
    words = []
    piped = nextPiped
    skip = false
  }
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === "'" || c === '"') {
      has = true
      let j = i + 1
      for (; j < s.length && s[j] !== c; j++) {
        if (c === '"' && s[j] === '\\' && (s[j + 1] === '"' || s[j + 1] === '\\')) j++
        word += s[j]
      }
      if (j >= s.length) return null
      i = j
      continue
    }
    if (c === '$' && s[i + 1] === '(') { depth++; word += '$('; has = true; i++; continue }
    if (depth) {
      if (c === '(') depth++
      if (c === ')') depth--
      word += c
      continue
    }
    if (c === '#' && !has) { while (i + 1 < s.length && s[i + 1] !== '\n') i++; continue }
    if (c === ' ' || c === '\t' || c === '\r') { push(); continue }
    if (c === '>' || c === '<' || (c === '&' && s[i + 1] === '>')) {
      // The number (or "*") in front belongs to the redirect.
      if (/^(\d|\*)$/.test(word)) { word = ''; has = false } else push()
      if (c === '&') i++
      while (s[i + 1] === '>') i++
      if (s[i + 1] === '&') { i++; while (/[\d-]/.test(s[i + 1] || '')) i++ } else skip = true
      continue
    }
    if (c === '\n' || c === ';') { end(false); continue }
    if (c === '|') { if (s[i + 1] === '|') { i++; end(false) } else { if (s[i + 1] === '&') i++; end(true) } continue }
    if (c === '&') {
      if (s[i + 1] === '&') { i++; end(false); continue }
      // PowerShell's call operator stands first; anywhere else one "&" sends the command off on its own, and its time is not seen.
      if (!words.length && !has) continue
      return null
    }
    word += c
    has = true
  }
  end(false)
  return out
}

/** `bash -lc "…"` or `powershell -Command "…"`: the command inside. */
function unwrap(command: string): string {
  const m = /^\s*(?:"[^"]*[\\/])?(?:[^\s"]*[\\/])?(?:bash|sh|zsh|powershell|pwsh|cmd)(?:\.exe)?"?\s+(?:-(?:NoProfile|NoLogo|NonInteractive|ExecutionPolicy\s+\w+)\s+)*(?:-l?i?c|-Command|\/c)\s+([\s\S]+)$/i.exec(command)
  if (!m) return command
  let inner = m[1].trim()
  const q = inner[0]
  if ((q === '"' || q === "'") && inner.length > 1 && inner.endsWith(q)) inner = inner.slice(1, -1)
  return inner.replace(/\\"/g, '"')
}

/** Statements that take no time worth telling apart, and filters after a pipe. */
const NOISE = /^(echo|printf|write-host|write-output|tail|head|grep|egrep|rg|findstr|select-string|select-object|select|where-object|foreach-object|out-null|out-string|out-file|tee|tee-object|cat|type|get-content|sleep|start-sleep|true|false|exit|wc|sort|sort-object|uniq|measure-object|mkdir|new-item|rm|remove-item|cp|copy-item|mv|move-item|ls|dir|get-childitem|pwd|popd|pop-location|test-path|set|source|\.|git|clear|cls|sed|awk|cut|tr|xargs|date|get-date|which|where)$/i
/** Anything that loops or branches: what really runs cannot be told from the words. */
const CONTROL = /^(for|while|until|if|foreach|case|do|then|else|elif|fi|done|function|try|catch|\{|\}|switch)$/i
const CD = /^(cd|chdir|set-location|sl|pushd|push-location)$/i
const PREFIX = /^(time|nice|winpty|command|exec|nohup|env)$/i
/** Settings that change how a run looks, not what runs. */
const HARMLESS = /^(CI|NO_COLOR|FORCE_COLOR|TERM|COLUMNS|DEBUG|NODE_OPTIONS|PYTHONUNBUFFERED|PYTHONIOENCODING|LANG|LC_ALL|TMP|TEMP|TMPDIR|npm_config_loglevel)$/i
const SECRET_NAME = /(token|key|secret|passw|auth|credential|cookie)/i

// ───────────── what a statement runs ─────────────

interface Seen {
  /** The words that say what runs, as they are compared. */
  words: string[]
  /** How many of the first words are the program's own and are always shown. */
  own: number
  /** Positional words that are names (a script, a target), shown as they are. */
  names?: boolean
  check?: boolean
  narrow?: boolean
}

/** A command that never ends by itself: a server or a watcher. It has no usual time. */
const NEVER = 'never'

const base = (p: string): string => p.replace(/\\/g, '/').split('/').pop() || p
const program = (w: string): string => base(w).toLowerCase().replace(/\.(exe|cmd)$/, '')
const positional = (args: string[]): string[] => args.filter((a) => !a.startsWith('-'))
const SERVES = /^(dev|start|serve|preview|watch|storybook)($|[:-])|[:-](watch|dev|serve)($|:)/i
const CHECK_NAME = /^(test|tests|lint|build|typecheck|type-check|check|tsc|verify|ci|format:check|compile)($|[:_-])/i

/** A test or lint run of a part: a file, a folder, a test by name. */
const narrowed = (args: string[]): boolean =>
  args.some((a, i) => /^(-t|-k|-g|-run|--grep|--filter|--testnamepattern|--only|--test)(=|$)/i.test(a) || (!a.startsWith('-') && /[\\/]|\.[cm]?[jt]sx?$|\.py$|::/.test(a) && a !== '.' && a !== './...' && !/^-/.test(args[i - 1] || '')))

function tool(name: string, args: string[]): Seen | typeof NEVER | null {
  const watching = args.some((a) => /^(--watch|--watchAll|--ui|--serve)(=true)?$/i.test(a))
  const asking = args.some((a) => /^(--version|--help|-h)$/.test(a)) || (args.length === 1 && args[0] === '-v')
  const sub = positional(args)[0]
  const seen = (words: string[], own: number, more: Partial<Seen> = {}): Seen => ({ words, own, check: true, narrow: narrowed(args), ...more })
  switch (name) {
    case 'tsc': case 'vue-tsc': if (asking) return null; return watching || args.includes('-w') ? NEVER : seen([name, ...args], 1, { narrow: false })
    case 'vitest': {
      if (asking) return null
      if (watching || sub === 'watch' || sub === 'dev') return NEVER
      const rest = sub === 'run' ? args.filter((a) => a !== 'run') : args.filter((a) => a !== '--run')
      return { words: ['vitest', 'run', ...rest], own: 2, check: true, narrow: narrowed(rest) }
    }
    case 'jest': case 'mocha': case 'ava': case 'pytest': case 'phpunit': case 'rspec': case 'tox': case 'nox': case 'ctest':
      if (asking) return null
      return watching ? NEVER : seen([name, ...args], 1)
    case 'eslint': case 'biome': case 'stylelint': case 'ruff': case 'mypy': case 'pyright': case 'flake8': case 'pylint': case 'svelte-check': case 'knip':
      if (asking) return null
      return watching || sub === 'server' || sub === 'lsp-proxy' ? NEVER : seen([name, ...args], 1)
    case 'prettier': case 'black':
      return args.some((a) => /^(--check|--write|-w|-c)$/.test(a)) || name === 'black' ? seen([name, ...args], 1) : null
    case 'playwright': case 'cypress':
      if (sub === 'install') return { words: [name, ...args], own: 2 }
      return sub === 'test' || sub === 'run' ? (watching ? NEVER : seen([name, ...args], 2)) : null
    case 'vite': case 'electron-vite': case 'next': case 'nuxt': case 'astro':
      if (sub !== 'build') return !sub || /^(dev|start|serve|preview)$/.test(sub) ? NEVER : null
      return watching ? NEVER : seen([name, ...args], 2, { narrow: false })
    case 'webpack': case 'rollup': case 'esbuild': case 'tsup': case 'parcel':
      if (asking) return null
      return watching || sub === 'serve' || args.includes('-w') ? NEVER : seen([name, ...args], 1, { narrow: false })
    case 'electron-builder': return seen([name, ...args], 1, { narrow: false })
    case 'turbo': case 'nx': return !sub || watching || SERVES.test(sub) ? null : seen([name, ...args], 1, { names: true })
    default: return null
  }
}

const TOOLS = /^(tsc|vue-tsc|vitest|jest|mocha|ava|pytest|phpunit|rspec|tox|nox|ctest|eslint|biome|stylelint|ruff|mypy|pyright|flake8|pylint|svelte-check|knip|prettier|black|playwright|cypress|vite|electron-vite|next|nuxt|astro|webpack|rollup|esbuild|tsup|parcel|electron-builder|turbo|nx)$/

function packageManager(pm: string, args: string[]): Seen | typeof NEVER | null {
  const flags: string[] = []
  let i = 0
  // Settings of the manager itself in front of the subcommand: the ones that choose a package matter.
  for (; i < args.length && args[i].startsWith('-'); i++) {
    if (/^(--prefix|--filter|-F|--workspace|-w|-C|--dir|--cwd)$/.test(args[i]) && args[i + 1]) flags.push(args[i], args[++i])
    else if (!/^(--silent|-s)$/.test(args[i])) flags.push(args[i])
  }
  let sub = args[i]
  let rest = args.slice(i + 1).filter((a) => a !== '--' && a !== '--silent')
  const install = (word: string): Seen => ({ words: [pm, word, ...flags, ...rest], own: 2 })
  if (!sub) return pm === 'yarn' ? install('install') : null
  if (/^(exec|dlx|x)$/.test(sub)) return null
  if (sub === 'ci') return install('ci')
  if (/^(install|i|add|update|up|rebuild)$/.test(sub)) return install(sub === 'i' ? 'install' : sub)
  if (sub === 'run' || sub === 'run-script') {
    sub = rest[0]
    rest = rest.slice(1)
    if (!sub) return null
  } else if (/^(test|t|tst)$/.test(sub)) {
    // `bun test` is Bun's own runner, not the package's script.
    if (pm === 'bun') return { words: ['bun', 'test', ...flags, ...rest], own: 2, check: true, narrow: narrowed(rest) }
    sub = 'test'
  } else if (/^(start|restart|stop)$/.test(sub)) return NEVER
  else if (pm === 'npm') return null
  else if (/^(ls|list|view|info|why|config|help|version|root|bin|prefix|cache|link|unlink|init|create|whoami|login|logout|outdated|audit|publish|pack|show|search|set|get|store|env|remove|rm|uninstall)$/.test(sub)) return null
  else if (TOOLS.test(sub)) return tool(sub, rest)
  // Bun runs a file it is given.
  else if (pm === 'bun' && /\.[cm]?[jt]sx?$/.test(sub)) return { words: ['bun', sub, ...flags, ...rest], own: 1, check: false }
  else if (!/^[\w][\w:.-]*$/.test(sub)) return null
  if (SERVES.test(sub) || rest.some((a) => /^--watch(All)?(=true)?$/.test(a))) return NEVER
  const head = pm === 'npm' || pm === 'bun' ? (sub === 'test' && pm === 'npm' ? [pm, 'test'] : [pm, 'run', sub]) : [pm, sub]
  return { words: [...head, ...flags, ...rest], own: head.length, check: CHECK_NAME.test(sub), narrow: narrowed(rest) }
}

function statement(words: string[]): Seen | typeof NEVER | null {
  let name = program(words[0])
  let args = words.slice(1)
  // Runners that only find the program: the program is what runs.
  if (name === 'npx' || name === 'bunx') {
    while (args[0]?.startsWith('-')) args = args.slice(/^(-p|--package)$/.test(args[0]) ? 2 : 1)
    return args.length ? statement(args) : null
  }
  if ((name === 'pnpm' || name === 'yarn' || name === 'npm') && /^(exec|dlx)$/.test(args[0] || '')) {
    args = args.slice(1)
    while (args[0]?.startsWith('-')) args = args.slice(1)
    return args.length ? statement(args) : null
  }
  if ((name === 'uv' || name === 'poetry' || name === 'pipenv' || name === 'bundle') && /^(run|exec)$/.test(args[0] || '')) {
    const inner = args.slice(1).filter((a, i) => i > 0 || !a.startsWith('-'))
    const seen = inner.length ? statement(inner) : null
    return seen && seen !== NEVER ? { ...seen, words: [name, args[0], ...seen.words], own: seen.own + 2 } : seen
  }
  if (name === 'npm' || name === 'pnpm' || name === 'yarn' || name === 'bun') return packageManager(name, args)
  if (TOOLS.test(name)) return tool(name, args)
  if (name === 'node' || name === 'tsx' || name === 'ts-node' || name === 'deno') {
    if (name === 'deno' && /^(test|lint|check|task|compile|bundle|bench)$/.test(args[0] || '')) return SERVES.test(args[1] || '') ? NEVER : { words: ['deno', ...args], own: 2, names: args[0] === 'task', check: true, narrow: args[0] === 'test' && narrowed(args.slice(1)) }
    const first = args.findIndex((a) => !a.startsWith('-'))
    if (args.slice(0, first < 0 ? args.length : first).some((a) => /^(-e|-p|-pe|--eval|--print)(=|$)/.test(a))) return null
    if (args.some((a) => /^--watch(=|$)/.test(a))) return NEVER
    if (args.includes('--test')) return { words: [name, ...args], own: 1, check: true, narrow: narrowed(args.filter((a) => a !== '--test')) }
    const at = args.findIndex((a) => !a.startsWith('-') && !(name === 'deno' && a === 'run'))
    if (at < 0) return null
    // A tool started through its own file is that tool.
    const inside = /node_modules[\\/](?:\.bin[\\/]|)(typescript(?=[\\/]bin[\\/]tsc)|vitest|jest|eslint|electron-vite|vite|prettier|mocha|playwright|tsc)\b/.exec(args[at])
    if (inside) return tool(inside[1] === 'typescript' ? 'tsc' : inside[1], args.slice(at + 1))
    return { words: [name, ...args], own: 1, check: false }
  }
  if (name === 'python' || name === 'python3' || name === 'py') {
    args = args.filter((a) => !/^-(u|3(\.\d+)?|X|B|I)$/.test(a))
    if (args[0] === '-m') {
      const mod = args[1] || ''
      if (mod === 'pip') return /^(install|wheel|download)$/.test(args[2] || '') ? { words: ['python', '-m', ...args.slice(1)], own: 4 } : null
      if (!/^(pytest|unittest|build|mypy|ruff|pyright|flake8|pylint|black|tox|nox)$/.test(mod)) return null
      return { words: ['python', ...args], own: 3, check: true, narrow: narrowed(args.slice(2)) }
    }
    return args[0] && !args[0].startsWith('-') ? { words: ['python', ...args], own: 1, check: false } : null
  }
  if (name === 'pip' || name === 'pip3') return /^(install|wheel|download)$/.test(args[0] || '') ? { words: ['pip', ...args], own: 2 } : null
  if (name === 'uv') return args[0] === 'sync' ? { words: ['uv', ...args], own: 2 } : args[0] === 'pip' && /^(install|sync)$/.test(args[1] || '') ? { words: ['uv', ...args], own: 3 } : null
  if (name === 'poetry' || name === 'composer' || name === 'bundle') return /^(install|update|build|lock)$/.test(args[0] || '') ? { words: [name, ...args], own: 2 } : null
  if (name === 'cargo') {
    const rest = args[0]?.startsWith('+') ? args.slice(1) : args
    const short: Record<string, string> = { b: 'build', t: 'test', c: 'check', r: 'run' }
    const sub = short[rest[0]] || rest[0] || ''
    if (sub === 'watch') return NEVER
    if (!/^(build|test|check|clippy|bench|run|doc|nextest|install|fetch)$/.test(sub)) return null
    const more = rest.slice(1)
    return { words: ['cargo', ...(args[0]?.startsWith('+') ? [args[0]] : []), sub, ...more], own: 2, check: /^(build|test|check|clippy|nextest)$/.test(sub), narrow: (sub === 'test' || sub === 'nextest') && more.some((a) => !a.startsWith('-') && a !== 'run') || more.includes('--test') }
  }
  if (name === 'go') {
    if (!/^(build|test|vet|generate|install|run|mod)$/.test(args[0] || '')) return null
    const more = args.slice(1)
    return { words: ['go', ...args], own: 2, check: /^(build|test|vet)$/.test(args[0]), narrow: args[0] === 'test' && (more.includes('-run') || positional(more).some((a) => a !== './...')) }
  }
  if (name === 'dotnet') {
    if (args[0] === 'watch') return NEVER
    return /^(build|test|restore|publish|run|pack|format)$/.test(args[0] || '') ? { words: ['dotnet', ...args], own: 2, check: /^(build|test)$/.test(args[0]), narrow: args.includes('--filter') } : null
  }
  if (/^(gradle|gradlew|gradlew\.bat|mvn|mvnw|make|just|ninja|rake|mix|swift|xcodebuild|task)$/.test(name)) {
    name = name.replace(/\.bat$/, '')
    const goals = positional(args)
    if (args.some((a) => /^(--version|--help|-h)$/.test(a)) || (!goals.length && !/^(make|ninja|xcodebuild|gradle|gradlew)$/.test(name))) return null
    if (args.some((a) => /^(--continuous|-t)$/.test(a) && name.startsWith('gradle')) || goals.some((a) => SERVES.test(a) || /(^|:)(bootRun|run)$/.test(a) && name.startsWith('gradle'))) return NEVER
    return { words: [name, ...args], own: 1, names: true, check: !goals.length || goals.some((g) => CHECK_NAME.test(g.split(':').pop() || '') || /^(verify|package|assemble)$/.test(g)), narrow: args.includes('--tests') }
  }
  if (name === 'cmake') return args.includes('--build') ? { words: ['cmake', ...args], own: 1, check: true } : null
  if (name === 'docker') {
    if (args[0] === 'build' || (args[0] === 'compose' && args[1] === 'build') || (args[0] === 'buildx' && args[1] === 'build')) return { words: ['docker', ...args], own: args[0] === 'build' ? 2 : 3, check: true }
    return null
  }
  if (name === 'bash' || name === 'sh' || name === 'zsh' || name === 'powershell' || name === 'pwsh') {
    const at = args.findIndex((a) => /\.(sh|ps1)$/i.test(a))
    return at < 0 ? null : { words: [name, ...args], own: 1, check: CHECK_NAME.test(base(args[at])), names: false }
  }
  if (/\.(sh|ps1|bat)$/i.test(name) && /[\\/]/.test(words[0])) return { words, own: 1, check: CHECK_NAME.test(name) }
  return null
}

// ───────────── the name of a command ─────────────

/** A path written any of the ways a shell on Windows takes it, as one form. */
const forward = (p: string): string => p.replace(/\\/g, '/').replace(/^\/([a-zA-Z])(?=\/|$)/, (_m, d: string) => `${d}:`).replace(/(.)\/+$/, '$1')
const absolute = (p: string): boolean => /^([a-zA-Z]:|\/|~)/.test(p)

function join(from: string, to: string): string {
  const out = absolute(to) ? [] : from.split('/')
  for (const piece of to.split('/')) {
    if (piece === '..' && out.length > 1) out.pop()
    else if (piece !== '.' && (piece || !out.length)) out.push(piece)
  }
  return out.join('/') || '/'
}

/** `dir` seen from `root`, '' for the root itself, null when it is not inside. */
function within(root: string, dir: string): string | null {
  const win = /^[a-zA-Z]:/.test(root)
  const [a, b] = win ? [root.toLowerCase(), dir.toLowerCase()] : [root, dir]
  return b === a ? '' : b.startsWith(a.endsWith('/') ? a : `${a}/`) ? dir.slice(root.length).replace(/^\//, '') : null
}

const PLAIN = /^(\.[\\/])?[\w@.+-]+([\\/][\w@.+*-]+)*[\\/]?(\.\.\.)?$/
/** A file by its ending, so a host name ("db.example.com") is not taken for one. */
const FILE = /\.([cm]?[jt]sx?|py|rs|go|sh|ps1|bat|cmd|json|toml|ya?ml|md|txt|cfg|ini|xml|csproj|fsproj|sln|gradle|kts|rb|php|java|kt|swift|cpp|cc|h|html|css|ipynb|sql|proto|vue|svelte)$/i
/** Flags that may be written down whole: long words, and the short ones tools really have (not "-psecret"). */
const FLAG = /^(--[A-Za-z][A-Za-z-]{0,30}|-[A-Za-z]{1,2}|-(race|run|count|short|tags|bench|timeout|cover|release|debug|Command|File|NoProfile))$/
const NAME = /^[\w:.+@/-]{1,40}$/

/** One word as it may be written down. */
function shown(word: string, seen: Seen, index: number, rel: (p: string) => string | null): string {
  if (index === 0) return base(word)
  if (index < seen.own) return NAME.test(word) ? word : base(word)
  if (word.startsWith('-')) {
    const [flag, ...value] = word.split('=')
    return FLAG.test(flag) ? (value.length ? `${flag}=…` : flag) : '…'
  }
  if (absolute(word)) {
    // A file of the project by its place in it; one from elsewhere by its name, when it is a file at all.
    const inside = rel(word)
    if (inside !== null) return inside && PLAIN.test(inside) ? inside : '…'
    return FILE.test(word) || /\.(pem|key|env|lock|log)$/i.test(word) ? (NAME.test(base(word)) ? base(word) : '…') : '…'
  }
  if (word === '.' || word === './...') return word
  const path = word.replace(/\\/g, '/')
  // A file, or a folder path whose first part is no host name.
  if (PLAIN.test(word) && word.length <= 60 && !/^\.\.(\/|$)/.test(path) && (FILE.test(path) || (path.includes('/') && !/^[^./][^/]*\.[^/]*\//.test(path)))) return path
  return seen.names && NAME.test(word) ? word : '…'
}

const clip = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s)

/**
 * The command a line runs, when it is one whose time is worth knowing: a test, a build, an install, a script.
 * `cwd` is where the shell stands; `rootOf` finds the top folder of the project a folder belongs to.
 * null for anything else, and for what never ends by itself.
 */
export function keyOf(command: string, at: { cwd?: string; rootOf?: (dir: string) => string | undefined } = {}): Named | null {
  if (!command || command.length > 4000) return null
  const found = parts(unwrap(command))
  if (!found) return null
  const start = forward(at.cwd || '')
  let cwd = start
  let moved = false
  const env = new Map<string, string>()
  const set = (name: string, value: string): void => {
    if (!HARMLESS.test(name)) env.set(name, SECRET_NAME.test(name) ? '' : value)
  }
  const runs: { seen: Seen | null; words: string[] }[] = []
  for (const part of found) {
    let words = part.words.slice()
    words[0] = words[0].replace(/^[({]+/, '')
    words[words.length - 1] = words[words.length - 1].replace(/(?<!\$\([^)]*)\)+$/, '')
    words = words.filter(Boolean)
    // PowerShell's way to set things.
    const ps = /^\$env:(\w+)(?:=(.*))?$/i.exec(words[0] || '')
    if (ps) { set(ps[1], ps[2] ?? words.slice(words[1] === '=' ? 2 : 1).join(' ').replace(/^=/, '')); continue }
    if (/^\$[\w:]+$/.test(words[0] || '') || /^\$\w+=/.test(words[0] || '')) continue
    if (/^export$/i.test(words[0] || '')) { for (const w of words.slice(1)) { const m = /^(\w+)=([\s\S]*)$/.exec(w); if (m) set(m[1], m[2]) } continue }
    for (;;) {
      const first = words[0]
      if (!first) break
      const a = /^([A-Za-z_]\w*)=([\s\S]*)$/.exec(first)
      if (a) { set(a[1], a[2]); words.shift() }
      else if (PREFIX.test(first)) words.shift()
      else if (first === 'stdbuf') { words.shift(); while (words[0]?.startsWith('-')) words.shift() }
      else if (first === 'timeout') { words.shift(); while (words[0]?.startsWith('-')) words.shift(); if (/^\d+(\.\d+)?[smh]?$/.test(words[0] || '')) words.shift() }
      else break
    }
    const first = words[0]
    if (!first) continue
    if (CONTROL.test(first)) return null
    if (CD.test(first)) {
      const to = words.slice(1).filter((w) => !/^(\/d|-path|-literalpath|--)$/i.test(w) && !/^-/.test(w)).pop()
      if (!to || /[$%*?]/.test(to)) { if (to) return null; continue }
      cwd = join(cwd || '.', forward(to))
      moved = true
      continue
    }
    const seen = statement(words)
    if (seen === NEVER) return null
    // After a pipe only a long command counts; the rest reads what came before it.
    if (!seen && (part.piped || NOISE.test(program(first)))) continue
    runs.push({ seen, words })
  }
  if (!runs.some((r) => r.seen)) return null

  const rootFor = (dir: string): string => forward(at.rootOf?.(dir) || start || '')
  const root = cwd ? rootFor(cwd) : ''
  // Where it runs, as seen from the project's top folder: in one place the same script is another command than in the next.
  const place = !cwd ? '' : within(root, cwd) ?? cwd
  const rel = (p: string): string | null => (root ? within(root, forward(p)) : null)
  const canonical = (w: string): string => (absolute(w) ? rel(w) ?? forward(w) : w.replace(/\\/g, '/'))
  const clean = (w: string): string => w.replace(/^(--?[\w-]*(?:token|key|secret|passw|auth|cookie)[\w-]*=).*/i, '$1')
  const settings = [...env].sort(([a], [b]) => a.localeCompare(b))
  const said = runs.map((r) => (r.seen ? r.seen.words : r.words).filter((w) => !/^--?(no-)?(force-)?colou?rs?(=\w+)?$/i.test(w)))
  const key = [
    ...settings.map(([k, v]) => `${k}=${v}`),
    place,
    said.map((words) => words.map((w, i) => clean(i ? canonical(w) : base(w))).join('\u0001')).join('\u0002'),
  ].join('\u0003')

  const texts: string[] = []
  for (const [n, r] of runs.entries()) {
    const text = !r.seen ? '…' : said[n].map((w, i) => shown(w, r.seen!, i, rel)).join(' ').replace(/…( …)+/g, '…')
    if (text !== '…' || texts[texts.length - 1] !== '…') texts.push(text)
  }
  const folder = place && PLAIN.test(place) && !absolute(place) ? `cd ${place} && ` : ''
  const vars = settings.map(([k]) => `${k}=… `).join('')
  const label = clip(redact(`${folder}${vars}${texts.join(' && ')}`).replace(/\[hidden\]/g, '…'), 80)
  return {
    key,
    label,
    check: runs.some((r) => r.seen?.check) || !!runOf(command),
    narrow: settings.some(([k]) => /(ONLY|FILTER|GREP|MATCH|SUITE|SPEC|SECTION|SHARD)/i.test(k)) || runs.some((r) => r.seen?.narrow),
    ...(moved ? { dir: cwd } : {}),
  }
}

// ───────────── what it usually takes ─────────────

/** Only the newest runs count, the newest the most: a suite that got slower is followed within three runs. */
const RECENT = 8
const DECAY = 0.75
/** A failure quicker than this is a command that did not start, not a run. */
const STARTED_MS = 2000

function quantile(sorted: [number, number][], q: number): number {
  const total = sorted.reduce((n, [, w]) => n + w, 0)
  let sum = 0
  for (const [ms, w] of sorted) { sum += w; if (sum >= total * q - 1e-9) return ms }
  return sorted[sorted.length - 1][0]
}

export function usual(samples: Timed[]): Usual | null {
  const recent = samples.slice(-RECENT).filter((s) => s.how === 'ok' || s.ms >= STARTED_MS)
  if (recent.length < 2) return null
  const weighted = recent.map((s, i): [Timed, number] => [s, DECAY ** (recent.length - 1 - i)])
  const by = (list: [Timed, number][]): [number, number][] => list.map(([s, w]): [number, number] => [s.ms, w]).sort((a, b) => a[0] - b[0])
  const ok = weighted.filter(([s]) => s.how === 'ok')
  // A failed or cut run ended early, or did not: it only says "at least this long".
  let pool = ok
  let atLeast = false
  if (ok.length >= 2) {
    const mid = quantile(by(ok), 0.5)
    pool = weighted.filter(([s]) => s.how === 'ok' || s.ms > mid)
  } else {
    pool = weighted
    atLeast = true
  }
  const sorted = by(pool)
  const mid = quantile(sorted, 0.5)
  return { mid, hi: Math.max(quantile(sorted, 0.9), mid * 1.2), n: recent.length, ...(atLeast ? { atLeast } : {}) }
}

// ───────────── the words ─────────────

/** "14 s", "2 min", "1 h 20 min": round enough that it does not change from one run to the next. */
export function roughTime(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000))
  if (s < 20) return `${s} s`
  if (s < 90) return `${Math.round(s / 5) * 5} s`
  const m = Math.round(s / 60)
  if (m < 90) return `${m} min`
  const tens = Math.round(m / 10) * 10
  return tens % 60 ? `${Math.floor(tens / 60)} h ${tens % 60} min` : `${tens / 60} h`
}

/** From here a command is worth not sitting through. */
export const LONG_MS = 120_000
/** A command quicker than this is not spoken of. */
export const SHORT_MS = 10_000
/** The block's line is at most this long. */
export const TIMES_MAX = 250

export interface Known { label: string; check: boolean; narrow: boolean; uses: number; usual: Usual }

/** Which programs can go on while a command runs, and how each says it. */
const ADVICE: Record<string, string> = {
  claude: ' Start the long ones with run_in_background and go on, or run only the part you changed.',
  chatgpt: ' A long one goes on by itself after its yield time: work on meanwhile, or run only the part you changed.',
}

/**
 * The line an agent gets about this project's commands: the whole checks and the slow commands that ran at
 * least twice, the ones that have cost the most time first. '' when there is nothing to say.
 */
export function timesLine(known: Known[], provider?: string): string {
  const seen = new Set<string>()
  const list = known
    .filter((k) => !k.narrow && k.usual.mid >= 5000 && (k.check || k.usual.mid >= 60_000))
    .sort((a, b) => b.usual.mid * b.uses - a.usual.mid * a.uses)
    .filter((k) => k.label.length <= 60 && !/(^| && )…|…( && |$)/.test(k.label) && !seen.has(k.label) && !!seen.add(k.label))
  const head = 'How long commands take here: '
  const items: string[] = []
  let advice = ''
  for (const k of list) {
    const item = `\`${k.label}\` (${k.usual.atLeast ? 'at least' : 'about'} ${roughTime(k.usual.mid)})`
    const more = advice || (k.usual.mid >= LONG_MS ? ADVICE[provider || ''] || '' : '')
    if (head.length + [...items, item].join(', ').length + 1 + more.length > TIMES_MAX) continue
    items.push(item)
    advice = more
    if (items.length === 4) break
  }
  return items.length ? `${head}${items.join(', ')}.${advice}` : ''
}

/** How a refusal of ours begins: such a step did not run, so it is no failed run. */
export const HELD = 'Not run yet:'
export const heldStep = (output: string | undefined): boolean => !!output && output.slice(0, 200).includes(HELD)

/** What an agent hears before a foreground command that usually takes longer than it will wait. */
export function holdWords(u: Usual, timeoutMs: number): string {
  return `${HELD} this usually takes ${u.atLeast ? 'at least' : 'about'} ${roughTime(u.mid)} here, longer than the ${roughTime(timeoutMs)} this call waits. Start it with run_in_background and go on; you are told when it ends. Or run only the part you changed. Sent again as it is, it runs.`
}

/** Whether a command with this usual time outlasts a wait of `timeoutMs`. */
export const outlasts = (u: Usual, timeoutMs: number): boolean => (u.atLeast ? u.mid >= timeoutMs * 0.98 : u.mid > timeoutMs)
