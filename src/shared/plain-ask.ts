// What an approval will do, in plain words (10.0). The words are the app's own, read from the call itself, never the
// agent's: an agent that was talked into something by a page it read would describe it nicely.
//
// The app is sure only of a short list of things, each with the options it knows. One sign it does not know (another
// command behind a pipe, a variable, a wildcard, an option not on the list, a path outside the project) and it is not
// sure: then the exact command stands first and in full, and the words over it promise nothing. Nothing here decides
// what is asked for or who may allow it. Pure, so scripts/checks/calm10.ts can check it.

import { keyAskOf, keyAskWords, keysMissing, missingWords } from './key-words'

export interface PlainAsk {
  /** What will happen: "Run the project's tests". Empty when the app cannot say. */
  says: string
  /** What goes with it that one should know: "It downloads from the internet." */
  note?: string
  /** Every part of the call is known. Otherwise the exact call is shown before anything else. */
  sure: boolean
  /** The call as it is: the command, the whole path, or the input. */
  exact: string
  /** What `exact` is, for the words that open it. */
  of: 'command' | 'path' | 'address' | 'words' | 'call'
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
/** The chat keeps a very long input shortened, and says so in these words. Nobody can be sure of what is not there. */
const SHORTENED = /… \d+ more characters/

// ───────────── reading a command ─────────────

/** The words of one simple command, or null when there is anything in it that a shell could make more of. */
function words(part: string): string[] | null {
  const out: string[] = []
  let i = 0
  while (i < part.length) {
    if (/\s/.test(part[i])) {
      i++
      continue
    }
    let w = ''
    while (i < part.length && !/\s/.test(part[i])) {
      const c = part[i]
      if (c === '"' || c === "'") {
        const end = part.indexOf(c, i + 1)
        if (end < 0) return null
        const inside = part.slice(i + 1, end)
        // Inside double quotes a shell still puts in values and runs what stands in backticks.
        if (/[\r\n]/.test(inside) || (c === '"' && /[$`%!]/.test(inside)) || (c === "'" && /[%!]/.test(inside))) return null
        w += inside
        i = end + 1
        continue
      }
      if (!/[\p{L}\p{N}_.,:/@=+\\-]/u.test(c)) return null
      w += c
      i++
    }
    out.push(w)
  }
  return out
}

/** Behind a pipe: something that reads what the command said and changes nothing. A file named there could be read, or written. */
function reads(w: string[]): boolean {
  if (!/^(?:tail|head|wc|sort|uniq|cat|grep|findstr|select-object|select-string|out-string)$/i.test(w[0])) return false
  const args = w.slice(1)
  const free = args.filter((a) => !a.startsWith('-') && !/^\d+$/.test(a))
  return !args.some((a) => /^--?[of]/i.test(a) && !/^-first$/i.test(a)) && free.length <= (/^(?:grep|findstr|select-string)$/i.test(w[0]) ? 1 : 0)
}

/** A command line as its simple commands, one after the other. null: there is more in it than that. */
function commands(line: string): string[][] | null {
  // What a tool says about its errors, sent to where its words go or to nowhere.
  const text = line.trim().replace(/\s+2>&1(?=\s|$)/g, ' ').replace(/\s+2>\s*(?:\/dev\/null|\$null|nul)(?=\s|$)/gi, ' ')
  if (!text || text.length > 600 || /[\r\n;`]/.test(text)) return null
  const out: string[][] = []
  for (const step of splitOutside(text, '&&')) {
    const pipe = splitOutside(step, '|')
    const first = words(pipe[0])
    if (!first?.length) return null
    for (const p of pipe.slice(1)) {
      const w = words(p)
      if (!w?.length || !reads(w)) return null
    }
    out.push(first)
  }
  return out
}

/** Split at a sign that stands outside of quotes. */
function splitOutside(text: string, at: string): string[] {
  const out: string[] = []
  let quote = ''
  let from = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quote) {
      if (c === quote) quote = ''
    } else if (c === '"' || c === "'") quote = c
    else if (text.startsWith(at, i) && !(at === '|' && text[i + 1] === '|')) {
      out.push(text.slice(from, i))
      from = i + at.length
      i = from - 1
    }
  }
  return [...out, text.slice(from)]
}

// ───────────── what is known ─────────────

type Said = { says: string; note?: string } | null
/** Options that only choose what is run or how much is said about it. */
const onlyFlags = (args: string[], known: RegExp): boolean => args.every((a) => !a.startsWith('-') || known.test(a))
const inside = (p: string): boolean => !!p && !/^(?:[a-z]:|[\\/~]|\\\\)/i.test(p) && !p.split(/[\\/]/).includes('..')
const listed = (names: string[]): string => (names.length < 2 ? names[0] || '' : names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)
const base = (p: string): string => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p

const TESTS = 'Run the project’s tests'
const BUILD = 'Build the project'
const CHECK = 'Check the project’s code for mistakes'
const TEST_FLAGS = /^--$|^--?(?:run|coverage|silent|reporter(?:=[\w-]+)?|verbose|watch=false|watchAll=false|ci|v|q|vv|x|s|t|k|m|testNamePattern|testPathPattern|bail|passWithNoTests|if-present|workspace|w|p|project|filter)$/
const PLAIN_FLAGS = /^--?(?:noEmit|p|project|pretty|silent|max-warnings(?:=\d+)?|ext|check|c|b|build|mode|release|workspace|w|if-present|filter|quiet|cache)$/

function script(name: string): Said {
  if (/^(?:test|tests|t|test:[\w:-]+)$/.test(name)) return { says: TESTS }
  if (/^(?:build|build:[\w:-]+)$/.test(name) && !/deploy|publish|release/.test(name)) return { says: BUILD }
  if (/^(?:lint|typecheck|type-check|check|check:types|types|format:check)$/.test(name)) return { says: CHECK }
  if (/^(?:dev|start|serve|preview)$/.test(name)) return { says: 'Start the project on this computer', note: 'It keeps running until somebody stops it.' }
  return null
}

const PACKAGE = /^(?:@[\w.-]+\/)?[\w.-]+(?:@[\w.^~-]+)?$/
const DOWNLOADS = 'It downloads from the internet, and what it downloads can run on this computer.'

function node(tool: string, args: string[]): Said {
  const [sub = '', ...rest] = args
  if (sub === 'run' || sub === 'run-script') return rest[0] && onlyFlags(rest.slice(1), TEST_FLAGS) && !rest.slice(1).some((a) => /^(?:--)?.*(?:publish|deploy)/.test(a)) ? script(rest[0]) : null
  if (sub === 'test' || sub === 't') return onlyFlags(rest, TEST_FLAGS) ? { says: TESTS } : null
  if (sub === 'install' || sub === 'i' || sub === 'add' || sub === 'ci' || (tool !== 'npm' && !sub)) {
    const flags = rest.filter((a) => a.startsWith('-'))
    const packs = rest.filter((a) => !a.startsWith('-'))
    if (!flags.every((f) => /^(?:-D|--save-dev|--save|-S|--dev|--no-audit|--no-fund|--frozen-lockfile|--prefer-offline|--silent|--legacy-peer-deps)$/.test(f)) || !packs.every((p) => PACKAGE.test(p))) return null
    return { says: packs.length ? `Add ${listed(packs)} to the project` : 'Install the packages the project uses', note: DOWNLOADS }
  }
  if (sub === 'publish') return rest.length ? null : { says: 'Publish this package, for everybody to download', note: 'This cannot be fully taken back.' }
  if (tool !== 'npm' && onlyFlags(rest, TEST_FLAGS)) return script(sub)
  return null
}

function runner(tool: string, args: string[]): Said {
  if (/^(?:vitest|jest|mocha|ava)$/.test(tool)) return onlyFlags(args, TEST_FLAGS) ? { says: TESTS } : null
  if (tool === 'playwright') return args[0] === 'test' && onlyFlags(args.slice(1), TEST_FLAGS) ? { says: TESTS } : null
  if (tool === 'tsc') return args.includes('--noEmit') && onlyFlags(args, PLAIN_FLAGS) ? { says: CHECK } : args.every((a) => PLAIN_FLAGS.test(a)) ? { says: BUILD } : null
  if (tool === 'eslint') return onlyFlags(args, PLAIN_FLAGS) ? { says: CHECK } : null
  if (tool === 'prettier') return args[0] === '--check' && onlyFlags(args, PLAIN_FLAGS) ? { says: CHECK } : null
  if (tool === 'vite' || tool === 'next' || tool === 'astro') return args[0] === 'build' && args.length === 1 ? { says: BUILD } : null
  return null
}

const GIT_LOOKS = new Set(['status', 'log', 'diff', 'show', 'blame', 'rev-parse', 'ls-files', 'shortlog', 'describe'])
const LOOK_FLAGS = /^--?(?:oneline|stat|s|short|porcelain|b|branch|name-only|name-status|cached|staged|n|\d+|graph|all|decorate|p|patch|abbrev-ref|show-toplevel|format=[\w%:, -]*|since=[\w:. -]*|no-pager|tags)$/

function git(args: string[]): Said {
  const [sub = '', ...rest] = args[0] === '--no-pager' ? args.slice(1) : args
  // `git show HEAD:.env` prints a file as it was.
  if (GIT_LOOKS.has(sub)) return onlyFlags(rest, LOOK_FLAGS) && !rest.some((a) => SECRET.test(a.replace(':', '/'))) ? { says: 'Look at what has changed in the project' } : null
  if (sub === 'add') return onlyFlags(rest, /^(?:-A|--all|-u)$/) && rest.length && rest.every((a) => a.startsWith('-') || mine(a, [])) ? { says: 'Mark the changes to be kept in the project’s history' } : null
  if (sub === 'commit') {
    const ok = rest.every((a, i) => /^(?:-m|-am|-a|--message)$/.test(a) || (i > 0 && /^(?:-m|-am|--message)$/.test(rest[i - 1])))
    return ok && rest.some((a) => /m$|message/.test(a)) ? { says: 'Keep the changes in the project’s history, on this computer' } : null
  }
  if (sub === 'push') {
    const ok = rest.every((a) => /^(?:-u|--set-upstream|origin|HEAD|[\w][\w./-]*)$/.test(a)) && rest.filter((a) => !a.startsWith('-')).length <= 2 && (!rest.some((a) => !a.startsWith('-')) || rest.find((a) => !a.startsWith('-')) === 'origin')
    return ok ? { says: 'Send the project’s changes to where it is kept online', note: 'Others who have access can see them there.' } : null
  }
  if (sub === 'pull' || sub === 'fetch') return rest.length === 0 || (rest.length === 1 && rest[0] === 'origin') ? { says: 'Get the newest changes of the project from where it is kept online' } : null
  return null
}

const LOOKS = /^(?:ls|dir|cat|type|head|tail|wc|pwd|get-content|gc|get-childitem|gci|rg|grep|findstr|select-string|sls|which|where|tree|stat|file)$/i
/** Options that make one of those do more than look. */
const NOT_LOOKS = /^--?(?:pre|f|follow|wait|exec|delete|recurse:force|stream|encoding|o|output|O)(?:=|$)/i

function one(w: string[], cwd: Roots): Said {
  const tool = base(w[0]).replace(/\.(?:exe|cmd|bat)$/i, '').toLowerCase()
  // A program from somewhere on the disk can be anything, whatever it is called.
  if (/[\\/]/.test(w[0]) && !/^(?:\.\/)?node_modules[\\/]\.bin[\\/][\w-]+(?:\.cmd)?$/.test(w[0])) return null
  const args = w.slice(1)
  if (/^(?:npm|pnpm|yarn|bun)$/.test(tool)) return node(tool, args)
  if (tool === 'npx' || tool === 'bunx') {
    const at = args[0] === '--no-install' || args[0] === '--no' ? 1 : 0
    return args[at] ? runner(args[at], args.slice(at + 1)) : null
  }
  if (tool === 'git') return git(args)
  if (tool === 'pytest') return onlyFlags(args, TEST_FLAGS) ? { says: TESTS } : null
  if ((tool === 'python' || tool === 'python3' || tool === 'py') && args[0] === '-m' && args[1] === 'pytest') return onlyFlags(args.slice(2), TEST_FLAGS) ? { says: TESTS } : null
  if (tool === 'cargo' || tool === 'go' || tool === 'dotnet') {
    const said: Record<string, string> = { test: TESTS, build: BUILD, check: CHECK, vet: CHECK, clippy: CHECK }
    return said[args[0]] && onlyFlags(args.slice(1), PLAIN_FLAGS) ? { says: said[args[0]] } : null
  }
  if (/^(?:pip|pip3)$/.test(tool)) return args[0] === 'install' && args.length > 1 && args.slice(1).every((a) => PACKAGE.test(a) && !a.startsWith('-')) ? { says: `Add ${listed(args.slice(1))} to this computer`, note: DOWNLOADS } : null
  const paths = args.filter((a) => !a.startsWith('-'))
  if (LOOKS.test(tool)) return args.some((a) => NOT_LOOKS.test(a)) || !paths.every((p) => mine(p, cwd)) ? null : { says: 'Look at files in the project' }
  if (tool === 'mkdir') return paths.length && paths.every((p) => mine(p, cwd)) && onlyFlags(args, /^-p$/) ? { says: `Make the folder ${listed(paths.map(base))}` } : null
  // Without options and without a wildcard: these files, and nothing else.
  if (/^(?:rm|del|erase)$/.test(tool)) return args.length && args.every((p) => !p.startsWith('-') && !/^\/[a-z]$/i.test(p) && mine(p, cwd) && /\.[\w]+$/.test(p)) ? { says: `Delete ${listed(args.map(base))}`, note: 'It does not go to the recycle bin.' } : null
  return runner(tool, args)
}

/** Where the project is: the chat's folder, and the copy of it a teammate works in. */
export type Roots = readonly string[]

/** Inside the project, and none of the files that hold keys. */
function mine(p: string, roots: Roots): boolean {
  if (SECRET.test(p)) return false
  if (inside(p)) return true
  const flat = (x: string): string => x.replace(/\\/g, '/').replace(/^\/([a-z])\//i, '$1:/').replace(/\/+$/, '').toLowerCase()
  return !p.split(/[\\/]/).includes('..') && roots.some((r) => !!r && (flat(p) === flat(r) || flat(p).startsWith(`${flat(r)}/`)))
}

/** Several known steps as one sentence. */
function together(said: { says: string; note?: string }[]): { says: string; note?: string } {
  const each = [...new Set(said.map((s) => s.says))]
  const low = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1)
  const note = [...new Set(said.flatMap((s) => (s.note ? [s.note] : [])))].join(' ')
  return { says: each.map((s, i) => (i ? low(s) : s)).join(', then '), ...(note ? { note } : {}) }
}

export function plainCommand(command: string, cwd: Roots = []): { says: string; note?: string } | null {
  const steps = commands(command)
  if (!steps) return null
  const said: { says: string; note?: string }[] = []
  for (const w of steps) {
    // Going to a folder does nothing by itself. Outside of the project, what follows is about something else.
    if (w[0] === 'cd' || w[0].toLowerCase() === 'set-location') {
      if (w.length !== 2 || !mine(w[1], cwd)) return null
      continue
    }
    const s = one(w, cwd)
    if (!s) return null
    said.push(s)
  }
  return said.length && said.length <= 4 ? together(said) : null
}

// ───────────── the whole call ─────────────

/** Files that hold keys, passwords or what starts by itself. */
const SECRET = /(?:^|[\\/])(?:\.env(?:\.[\w.-]+)?|\.npmrc|\.netrc|\.pypirc|id_(?:rsa|ed25519|ecdsa)[\w.]*|credentials(?:\.\w+)?|secrets?(?:\.\w+)?|[\w.-]+\.(?:pem|key|pfx|p12|kdbx))$|(?:^|[\\/])(?:\.ssh|\.aws|\.gnupg|\.git|\.github[\\/]workflows)(?:[\\/]|$)/i
const PROGRAM = /\.(?:exe|bat|cmd|ps1|vbs|lnk|reg|msi|dll|scr)$/i

export function plainAsk(toolName: string, input: unknown, cwd: Roots = []): PlainAsk {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const command = str(i.command)
  // A key: the app itself found out which programs would get it, so it can say so.
  const key = keyAskOf(toolName, i)
  if (key) {
    const none = missingWords(key)
    return { says: `Use ${keyAskWords(key)}`, note: none ? `${none} ${keysMissing(key).length > 1 ? 'They are' : 'It is'} typed in on the card in the chat.` : `${key.keys.length < 2 ? 'The key goes' : 'The keys go'} to the program${key.for.length > 1 ? 's' : ''}, not to the agent.`, sure: !SHORTENED.test(command), exact: command || keyAskWords(key), of: 'command' }
  }
  if (/^(?:Bash|PowerShell|Shell)$/.test(toolName) || (command && toolName !== 'mcp__team__computer')) {
    // Anything else that was sent along could change what it does.
    const plain = Object.entries(i).every(([k, v]) => /^(?:command|description|timeout|run_in_background|reason)$/.test(k) || (/^(?:cwd|workdir)$/.test(k) && mine(str(v), cwd)))
    const known = plain ? plainCommand(command, cwd) : null
    return known && !SHORTENED.test(command) ? { ...known, sure: true, exact: command, of: 'command' } : { says: '', sure: false, exact: command, of: 'command' }
  }
  if (toolName === 'FileChange') {
    const files = (Array.isArray(i.changes) ? i.changes : []).map((c) => ({ path: str((c as Record<string, unknown>)?.path), gone: str((c as Record<string, unknown>)?.kind) === 'delete' }))
    const names = (gone: boolean): string => listed([...new Set(files.filter((f) => f.gone === gone).map((f) => base(f.path)))])
    const changed = names(false)
    const gone = names(true)
    // A folder it may write to from then on is more than these files.
    const sure = files.length > 0 && !i.folder && files.every((f) => f.path && mine(f.path, cwd) && !PROGRAM.test(f.path))
    return { says: changed && gone ? `Change ${changed}, and delete ${gone}` : changed ? `Change ${changed}` : gone ? `Delete ${gone}` : '', sure, exact: [...files.map((f) => `${f.gone ? 'delete ' : ''}${f.path}`), ...(i.folder ? [`and from then on anything in ${str(i.folder)}`] : [])].join('\n'), of: 'path' }
  }
  const file = str(i.file_path) || str(i.notebook_path)
  if (file) {
    const verb = toolName === 'Read' ? 'Read' : toolName === 'Write' ? 'Write' : /^(?:Edit|MultiEdit|NotebookEdit)$/.test(toolName) ? 'Change' : ''
    const note = SECRET.test(file) ? 'Files like this can hold keys, passwords or settings.' : !mine(file, cwd) ? 'This file is outside of the project.' : PROGRAM.test(file) ? 'A file like this can run by itself.' : ''
    return { says: verb ? `${verb} ${base(file)}` : '', sure: !!verb && !note, exact: file, of: 'path', ...(note ? { note } : {}) }
  }
  const url = str(i.url)
  // An address can carry things out of here: only a short plain one is a page to read.
  if (toolName === 'WebFetch' && url) return /^https:\/\/[a-z0-9.-]+(?:\/[\w./-]{0,100})?$/i.test(url) ? { says: `Read a page on ${url.split('/')[2].replace(/^www\./, '')}`, sure: true, exact: url, of: 'address' } : { says: '', sure: false, exact: url, of: 'address' }
  if (toolName === 'WebSearch' && str(i.query)) return { says: `Search the web for “${str(i.query).replace(/\s+/g, ' ').slice(0, 90)}”`, sure: true, exact: str(i.query), of: 'words' }
  return { says: '', sure: false, exact: Object.keys(i).length ? JSON.stringify(i, null, 2) : '', of: 'call' }
}
