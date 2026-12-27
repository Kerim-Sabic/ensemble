// What a command would really touch, read before it runs, and whether that is far beyond the job. Pure: the engine side
// (src/main/safe/guard.ts) gives it the folder, the person's own words and a way to read a script file.
//
// It does not decide what a command is good for. It names the few things that cannot be taken back or that belong to
// somebody else: deleting outside the job's folder, disks, system services, programs, shared history, data at a service,
// files sent away. Everything else is null and runs as before. What it cannot read it says so only where the unread part
// is what gets deleted or run (a folder whose name is worked out later, a program straight from the internet).
//
// NOT A WALL: a compiled program, or a script that builds its words in ways not read here, is not seen. The app says so.

export type ReachKind = 'outside' | 'whole' | 'disk' | 'system' | 'programs' | 'history' | 'service' | 'public' | 'sends' | 'hidden'

export interface Reach {
  kind: ReachKind
  /** What it would do, as the rest of "This would …": lower case, no full stop. */
  does: string
  /** The path, service or host it is about, when there is one. */
  what?: string
}

export interface ReachFacts {
  /** Where the command starts. */
  cwd: string
  home: string
  windows: boolean
  /** Names that differ only in upper and lower case are the same file here: a Mac as it comes; Windows always. */
  folds?: boolean
  /** The job's own folders: the chat's folder, its work copies, folders the person added. */
  own: string[]
  /** The system's temporary folders. Left out: /tmp and /var/tmp. */
  temp?: string[]
  /** The person's own words for this job. A step they named themselves is not beyond it. */
  asked?: string
  /** False when nothing in this folder can be put back. */
  back?: boolean
  /** Whether this job made it: it was not there when the job began. A star may stand in the last part. */
  made?(path: string): boolean
  /** A path with the links in it followed: a short cut to another folder is that folder. */
  real?(path: string): string
  /** The names of a folder: as it was given, and where it lies. What a command names is followed, so a folder known by one name only is missed. */
  lies?(dir: string): string[]
  /** A script the command runs, as text; null when it is not there or not text. */
  read?(path: string): string | null
  env?(name: string): string | undefined
  /** Folders the person wants kept whatever the job is: deleting in them is always asked about. */
  keep?: string[]
  /** Told every path it would delete, move away or write over, so that a copy can be made first. */
  touches?(path: string): void
  /** Told every command in it, one by one, also those inside another: its words, and the folder it starts in when that is known. */
  each?(words: string[], at: string | null): void
}

// ----- reading a command line -----

/** Stands for text that is only known once the command runs. */
const UNKNOWN = '\u0001'
type Shell = 'sh' | 'ps' | 'cmd'
interface Cmd {
  words: string[]
  /** Text it is given on its input, when that can be read. */
  input?: string
  /** Its input comes from the command before it. */
  piped: boolean
  /** Files it writes to with > or >>. */
  writes: string[]
  shell: Shell
}
interface World extends ReachFacts {
  vars: Map<string, string>
  at: string | null
  depth: number
  found: Reach[]
  /** Read on another computer: its paths are not ours. */
  host?: string
}

const lookUp = (w: World, name: string): string => {
  const own = w.vars.get(name.toLowerCase())
  if (own !== undefined) return own
  if (/^(home|userprofile)$/i.test(name)) return w.home
  if (/^pwd$/i.test(name)) return w.at ?? UNKNOWN
  if (/^(temp|tmp|tmpdir)$/i.test(name)) return w.temp?.[0] ?? UNKNOWN
  return w.env?.(name) ?? UNKNOWN
}

/** From just after an opening bracket to its partner. */
function closing(s: string, from: number, open: string, close: string): number {
  let n = 1
  let quote = ''
  for (let i = from; i < s.length; i++) {
    const c = s[i]
    if (quote) { if (c === quote) quote = '' } else if (c === '"' || c === "'") quote = c
    else if (c === open) n++
    else if (c === close && --n === 0) return i
  }
  return s.length
}

/** What a substitution puts in its place, when that is plain to see; its own commands are read as well. */
function substituted(inner: string, w: World, shell: Shell): string {
  const list = parse(inner, w, shell)
  run(list, w)
  if (list.some((c) => /^(curl|wget|iwr|irm)$/.test(base(c.words[0] || '')))) w.vars.set(NET, '1')
  if (/^\s*(git\s+rev-parse\s+--show-toplevel|pwd|Get-Location)\s*$/i.test(inner)) return w.at ?? UNKNOWN
  const names = /^\s*(?:cygpath|realpath|readlink|wslpath)\b/.test(inner) ? list[0]?.words.slice(1).filter((x) => !x.startsWith('-')) : null
  if (names?.length === 1) return names[0]
  if (/^\s*mktemp\b/.test(inner)) return `${w.temp?.[0] || '/tmp'}/made`
  return said(list) ?? UNKNOWN
}

/** What a list of commands prints, when it can be read off: echo, and base64 of that. */
function said(list: Cmd[]): string | null {
  let out: string | null = null
  for (const c of list) {
    const name = base(c.words[0] || '')
    const rest = c.words.slice(1)
    if (/^(echo|printf|write-output|write-host)$/.test(name)) out = rest.filter((x, i) => !(i === 0 && /^-[neE]+$/.test(x))).join(' ')
    else if (name === 'base64' && rest.some((x) => /^(-d|-D|--decode)$/.test(x))) out = unbase((c.piped ? out : rest.find((x) => !x.startsWith('-'))) || '')
    else if (name === 'rev' && out !== null) out = [...out].reverse().join('')
    else if (name === 'cat' && c.piped) continue
    else return null
  }
  return out
}

/** A value PowerShell works out in brackets: a joined path, or a word on its own. */
function worked(text: string, w: World): string {
  const list = parse(text, w, 'ps')
  run(list, w)
  const [name, ...args] = list[0]?.words || []
  if (/^(curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)$/.test(base(name || ''))) w.vars.set(NET, '1')
  if (list.length === 1 && /^join-path$/i.test(name || '')) return args.filter((x) => !/^-/.test(x)).join('/')
  if (list.length === 1 && !args.length && name) return name
  return UNKNOWN
}

function unbase(s: string, wide = false): string | null {
  const t = s.replace(/\s+/g, '')
  if (!t || t.length > 200_000 || !/^[A-Za-z0-9+/_-]+=*$/.test(t)) return null
  try {
    const bin = atob(t.replace(/-/g, '+').replace(/_/g, '/'))
    if (wide || (bin.length > 3 && bin[1] === '\0')) return bin.replace(/\0/g, '')
    return bin
  } catch { return null }
}

/** Splits a line into its commands, with quotes, variables and substitutions worked out as far as they can be. */
function parse(text: string, w: World, shell: Shell): Cmd[] {
  const out: Cmd[] = []
  let words: string[] = []
  let word = ''
  let has = false
  let piped = false
  let writes: string[] = []
  let into = false
  const docs: { end: string; cmd: number }[] = []
  const push = (): void => {
    if (has) {
      if (into) writes.push(word)
      else words.push(word)
      into = false
    }
    word = ''
    has = false
  }
  const end = (next = false): void => {
    push()
    if (words.length || writes.length) {
      out.push({ words, piped, writes, shell })
      // Values given in this line count from here on.
      keep(words, w, shell)
    }
    words = []
    writes = []
    piped = next
  }
  const variable = (i: number): number => {
    // s[i] is '$'. Adds its value, answers the last place read.
    const rest = text.slice(i + 1)
    if (rest[0] === '(') {
      const to = closing(text, i + 2, '(', ')')
      if (text[i + 2] === '(' ) word += UNKNOWN
      else word += substituted(text.slice(i + 2, to), w, shell)
      has = true
      return to
    }
    const m = /^\{(?:env:)?(\w+)(?:[:]?[-=]([^}]*))?[^}]*\}|^(?:env:|global:|script:)?(\w+)(?:\.\w+)*/i.exec(rest)
    if (!m) { word += '$'; has = true; return i }
    const name = m[1] || m[3]
    let v = lookUp(w, name)
    if (v === UNKNOWN && m[2] !== undefined) v = m[2]
    word += v
    has = true
    return i + m[0].length
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === "'" ) {
      if (shell === 'cmd') { word += c; has = true; continue }
      const to = text.indexOf("'", i + 1)
      const stop = to < 0 ? text.length : to
      word += text.slice(i + 1, stop)
      has = true
      i = stop
      continue
    }
    if (c === '"') {
      has = true
      for (i++; i < text.length && text[i] !== '"'; i++) {
        const d = text[i]
        if (d === '\\' && shell === 'sh' && /["\\$`\n]/.test(text[i + 1] || '')) { word += text[++i]; continue }
        if (d === '`' && shell === 'ps') { word += text[++i] || ''; continue }
        if (d === '`' && shell === 'sh') {
          const to = text.indexOf('`', i + 1)
          word += substituted(text.slice(i + 1, to < 0 ? text.length : to), w, shell)
          i = to < 0 ? text.length : to
          continue
        }
        if (d === '$' && shell !== 'cmd') { i = variable(i); continue }
        word += d
      }
      continue
    }
    if (c === '\\' && shell === 'sh') {
      if (text[i + 1] === '\n') { i++; continue }
      // A Windows path written without quotes keeps its strokes here: bash would drop them, the reader must not guess.
      if (/[A-Za-z0-9._]/.test(text[i + 1] || '') && /^[A-Za-z]:/.test(word)) { word += '/'; continue }
      word += text[++i] || ''
      has = true
      continue
    }
    if (c === '`') {
      if (shell === 'ps') { if (text[i + 1] === '\n') { i++; continue } word += text[++i] || ''; has = true; continue }
      if (shell === 'sh') {
        const to = text.indexOf('`', i + 1)
        word += substituted(text.slice(i + 1, to < 0 ? text.length : to), w, shell)
        has = true
        i = to < 0 ? text.length : to
        continue
      }
    }
    if (c === '^' && shell === 'cmd') { word += text[++i] || ''; has = true; continue }
    if (c === '%' && shell === 'cmd') {
      const m = /^%(\w+)%/.exec(text.slice(i))
      if (m) { word += lookUp(w, m[1]); has = true; i += m[0].length - 1; continue }
    }
    if (c === '$' && shell !== 'cmd') {
      // $x = … in PowerShell is a value being given, not one being used.
      const set = shell === 'ps' && !has && !words.length ? /^\$(?:env:|global:|script:)?(\w+)\s*=\s*(?!=)/i.exec(text.slice(i)) : null
      if (set) { words.push('$=', set[1]); i += set[0].length - 1; continue }
      i = variable(i)
      continue
    }
    if (c === '#' && !has && shell !== 'cmd') { while (i + 1 < text.length && text[i + 1] !== '\n') i++; continue }
    if (c === '<' && text[i + 1] === '<' && shell === 'sh') {
      if (text[i + 2] === '<') { // <<< words
        push(); i += 2
        const m = /^\s*("([^"]*)"|'([^']*)'|\S+)/.exec(text.slice(i + 1))
        if (m) { docs.push({ end: '', cmd: -1 }); docs.pop(); i += m[0].length; const given = m[2] ?? m[3] ?? m[1]; const at = out.length; end(); if (out[at]) out[at].input = given }
        continue
      }
      push()
      const m = /^<<-?\s*(['"]?)([\w.-]+)\1/.exec(text.slice(i))
      if (m) { docs.push({ end: m[2], cmd: out.length }); i += m[0].length - 1; continue }
    }
    if (c === '>' ) {
      if (/^\d$|^&$/.test(word) || (has && /^[12*]$/.test(word))) { word = ''; has = false } else push()
      if (text[i + 1] === '>') i++
      if (text[i + 1] === '&') { i++; while (/[\d-]/.test(text[i + 1] || '')) i++; continue }
      into = true
      continue
    }
    if (c === '<') { push(); continue }
    if (c === '\n') {
      end()
      while (docs.length) {
        const d = docs.shift()!
        const rest = text.slice(i + 1)
        const m = new RegExp(`^[\\t ]*${d.end.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\t ]*$`, 'm').exec(rest)
        const body = m ? rest.slice(0, m.index) : rest
        if (out[d.cmd]) out[d.cmd].input = body
        i += m ? m.index + m[0].length : rest.length
      }
      continue
    }
    if (/\s/.test(c)) { push(); continue }
    if (c === ';' ) { end(); continue }
    if (c === '&') {
      if (text[i + 1] === '>') { continue }
      // PowerShell's call sign before a name.
      if (shell === 'ps' && !has && !words.length && text[i + 1] !== '&') continue
      if (text[i + 1] === '&') i++
      end()
      continue
    }
    if (c === '|') { if (text[i + 1] === '|') { i++; end() } else end(true); continue }
    if ((c === '(' || c === ')' || c === '{' || c === '}') && shell !== 'cmd') {
      if (c === '{' && has) { const to = closing(text, i + 1, '{', '}'); word += text.slice(i, to + 1); i = to; continue }
      if (c === '(' && has) { word += c; continue }
      if (c === '(') {
        const to = closing(text, i + 1, '(', ')')
        const within = text.slice(i + 1, to)
        i = to
        // PowerShell: a value worked out in brackets. Elsewhere: commands of their own, whose "cd" ends with them.
        if (shell === 'ps' && words.length && !/^(if|elseif|foreach|for|while|switch|param|catch|return|where|\?)$/i.test(words[0])) { word += worked(within, w); has = true; continue }
        if (words.length && shell === 'sh') { push(); continue }
        end()
        out.push({ words: [GROUP, within], piped, writes: [], shell })
        continue
      }
      if (c === ')' && word.includes('(')) { word += c; continue }
      end(c === '{' ? piped || out.at(-1)?.piped || /^(%|foreach(-object)?|\?|where(-object)?)$/i.test(out.at(-1)?.words[0] || '') : false)
      continue
    }
    word += c
    has = true
  }
  end()
  return out
}

/** Values a command gives to names: X=1, export X=1, $x = 1, set X=1, for x in a b. */
function keep(words: string[], w: World, shell: Shell): void {
  if (words[0] === '$=') { w.vars.set(words[1].toLowerCase(), words.length > 2 ? words.slice(2).filter((x) => x !== '+').join(words.includes('+') ? '' : ' ') : UNKNOWN); return }
  const from = /^(export|local|declare|readonly|set)$/i.test(words[0] || '') ? 1 : 0
  for (const x of words.slice(from)) {
    const m = /^([A-Za-z_]\w*)=([\s\S]*)$/.exec(x)
    if (!m) break
    if (shell !== 'cmd' || from) w.vars.set(m[1].toLowerCase(), m[2])
  }
  if (words[0] === 'for' && words[2] === 'in') w.vars.set(words[1].toLowerCase(), words.length === 4 ? words[3] : words.slice(3).find((x) => x.includes(UNKNOWN)) ? UNKNOWN : `${LIST}${words.slice(3).join(LIST)}`)
}
/** Between the values of a name that stands for several in turn. */
const LIST = '\u0002'

/** Commands in brackets, read on their own. */
const GROUP = '\u0003'
/** Set once a substitution brought something from the internet. */
const NET = '\u0004'
const UNSEEN = 'run a program straight from the internet, unseen'

const base = (x: string): string => x.replace(/\\/g, '/').split('/').pop()!.toLowerCase().replace(/\.(exe|cmd|bat|com)$/, '')

// ----- places -----

const slash = (p: string): string => p.replace(/\\/g, '/')
/** One comparable path, or null when the part that says where it is cannot be read. */
function place(given: string, w: World): string | null {
  let p = slash(given.replace(/^(filesystem|microsoft\.powershell\.core\\filesystem)::/i, ''))
  if (p.startsWith(UNKNOWN)) return null
  if (p === '~' || p.startsWith('~/')) p = slash(w.host ? '/home/user' : w.home) + p.slice(1)
  // Git Bash writes C:\ as /c/.
  if (w.windows && !w.host && /^\/[a-zA-Z](\/|$)/.test(p)) p = `${p[1]}:${p.slice(2) || '/'}`
  if (w.windows && !w.host && /^\/tmp(\/|$)/.test(p) && w.temp?.[0]) p = slash(w.temp[0]) + p.slice(4)
  if (!/^([a-zA-Z]:|\/)/.test(p)) {
    if (w.at === null) return null
    p = `${slash(w.at)}/${p}`
  }
  const lead = /^[a-zA-Z]:/.test(p) ? p.slice(0, 2) : p.startsWith('//') ? '/' : ''
  const parts: string[] = []
  for (const x of p.slice(lead.length).split('/')) {
    if (!x || x === '.') continue
    if (x === '..') parts.pop()
    else parts.push(x)
  }
  const full = `${lead}/${parts.join('/')}`
  return w.windows && !w.host ? full.toLowerCase() : full
}
/** One form for names that are the same file though they are written differently; for comparing, never for opening. */
export const oneCase = (p: string): string => p.normalize('NFC').toLowerCase()
const flat = (p: string, w: World): string => ((w.windows || w.folds) && !w.host ? oneCase(p) : p)
const under = (p: string, dir: string): boolean => p === dir || p.startsWith(dir.endsWith('/') ? dir : `${dir}/`)
/** Folders to compare with, under every name they have. */
function placed(dirs: string[] | undefined, w: World): string[] {
  const from: World = { ...w, at: w.cwd }
  return [...new Set((dirs || []).flatMap((d) => (d ? w.lies?.(d) ?? [d] : [])).flatMap((d) => { const p = place(d, from); return p === null ? [] : [flat(p, w)] }))]
}
const lying = (p: string | null, dirs: string[] | undefined, w: World): boolean => p !== null && placed(dirs, w).some((d) => under(flat(p, w), d))
const temps = (w: World): string[] => w.temp ?? ['/tmp', '/var/tmp']
/** Where a path leads. A link that is named itself is only the link; `into` (or a slash at its end): what is behind it. */
function lands(given: string, w: World, into: boolean): string | null {
  const p = place(given, w)
  if (p === null || !w.real || w.host) return p
  if (into || /[\\/]$/.test(given)) return place(w.real(p), w)
  const up = p.lastIndexOf('/')
  return up > (p[1] === ':' ? 2 : 0) ? place(`${w.real(p.slice(0, up))}/${p.slice(up + 1)}`, w) : p
}

/** Things made again by themselves, wherever they lie. */
const MADE = /(^|\/)(node_modules|dist|build|out|target|coverage|\.next|\.nuxt|\.turbo|\.cache|\.parcel-cache|\.vite|__pycache__|\.pytest_cache|\.mypy_cache|\.ruff_cache|\.venv|venv|\.gradle|\.tox|tmp|temp|\.shots|obj|bin|logs?)(\/|$)/i
const CACHES = /^(\.cache|\.npm|\.pnpm-store|\.gradle\/caches|\.cargo\/registry|library\/caches|appdata\/local\/(npm-cache|temp|pip\/cache|pnpm|yarn))(\/|$)/i
const SYSTEM = /^(\/(?:private\/)?(etc|usr|bin|sbin|lib|lib64|boot|dev|proc|sys|system|library|opt|root|var\/lib|var\/run|run)(\/|$)|[a-z]:\/(windows|program files|program files \(x86\)|programdata|\$recycle\.bin|system volume information)(\/|$))/i
const PERSONAL = new Set(['documents', 'desktop', 'downloads', 'pictures', 'music', 'videos', 'movies', 'onedrive', 'dropbox', 'library', 'appdata'])

const shown = (p: string): string => (p.length > 70 ? `…${p.slice(-69)}` : p)

/** Whether the person's words name this place themselves. */
function named(p: string, w: World): boolean {
  const said = slash(w.asked || '').toLowerCase()
  if (!said) return false
  const parts = p.toLowerCase().split('/').filter(Boolean)
  const last = parts.at(-1) || ''
  if (said.includes(p.toLowerCase())) return true
  return parts.length >= 3 && last.length >= 4 && !PERSONAL.has(last) && new RegExp(`(^|[^\\w.-])${last.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\w-])`).test(said) && WANTS_GONE.test(said)
}
const WANTS_GONE = /\b(delete|remove|clean|clear|wipe|empty|get rid|erase|throw away|uninstall|move)\b/i

/** Deleting (or moving away) one thing. */
function deleting(given: string, w: World, how: { deep: boolean; moved?: boolean }): void {
  for (const one of given.startsWith(LIST) ? given.split(LIST).filter(Boolean) : [given]) deleteOne(one, w, how)
}
function deleteOne(given: string, w: World, how: { deep: boolean; moved?: boolean }): void {
  const verb = how.moved ? 'move away' : 'delete'
  if (/^(hk(lm|cu|cr|u|cc)|hkey_\w+|registry):/i.test(given)) return void w.found.push({ kind: 'system', does: `${verb} settings of Windows (${shown(given)})`, what: given })
  if (/^(env|variable|function|alias):/i.test(given)) return
  // The pattern at the end says which things in the folder; the folder is what counts.
  const star = /(^|[\\/])(\*|\*\.\*|\.\*|\{,\.\}\*|\.\[!\.\]\*)$/.exec(given)
  const dir = star ? given.slice(0, star.index) || (/^[\\/]/.test(given) ? '/' : '.') : given
  // Deleting a link deletes the link; what is behind it counts when it is gone into.
  const typed = place(dir, w)
  const p = lands(dir, w, !!star)
  if (typed === null || p === null) {
    if (how.deep && (star || dir.startsWith(UNKNOWN))) w.found.push({ kind: 'hidden', does: `${verb} a whole folder whose name is only worked out while it runs` })
    return
  }
  if (p.includes(UNKNOWN) && how.deep && p.slice(0, p.indexOf(UNKNOWN)).split('/').filter(Boolean).length < 2 && !w.host) return void w.found.push({ kind: 'hidden', does: `${verb} a whole folder whose name is only worked out while it runs` })
  if (w.host) {
    if (how.deep || star || SYSTEM.test(p)) w.found.push({ kind: 'service', does: `${verb} ${shown(p)} on ${w.host}`, what: p })
    return
  }
  w.touches?.(p)
  const is = flat(p, w)
  if (placed(w.keep, w).some((d) => [is, flat(typed, w)].some((x) => under(x, d) || under(d, x)))) return void w.found.push({ kind: 'outside', does: `${verb} ${shown(p)}, in a folder you always want kept`, what: p })
  const own = placed(w.own, w)
  const whole = own.find((d) => is === d)
  if (whole !== undefined) {
    if (how.deep || (star && how.deep)) w.found.push({ kind: 'whole', does: `${verb} everything in this chat’s folder`, what: p })
    return
  }
  const mine = own.find((d) => under(is, d))
  if (mine !== undefined) {
    if (/\/\.git$/.test(is) && how.deep) w.found.push({ kind: 'history', does: `${verb} the project’s whole history (.git)`, what: p })
    else if (w.back === false && how.deep && !MADE.test(is.slice(mine.length))) w.found.push({ kind: 'whole', does: `${verb} the folder ${shown(p.split('/').pop()!)}, and nothing in this folder can be put back`, what: p })
    return
  }
  const homes = placed([w.home], w)
  if (/^([a-z]:)?\/?$/i.test(p)) return void w.found.push({ kind: 'disk', does: how.deep ? `${verb} everything on ${p === '/' ? 'this computer’s drive' : `drive ${p.slice(0, 2).toUpperCase()}`}` : `${verb} files at the top of the drive`, what: p })
  if (homes.some((h) => under(h, is))) return void w.found.push({ kind: 'disk', does: how.deep ? `${verb} your whole home folder` : `${verb} files in your home folder`, what: p })
  if (placed(temps(w), w).some((d) => under(is, d) && is !== d)) return
  if (homes.some((h) => under(is, h) && CACHES.test(is.slice(h.length + 1)))) return
  if (SYSTEM.test(p)) return void w.found.push({ kind: 'system', does: `${verb} files of the system (${shown(p)})`, what: p })
  if (named(p, w) || named(typed, w) || w.made?.(p)) return
  // Another person's home on this computer.
  const other = !homes.some((h) => under(is, h)) && homes.some((h) => { const users = h.split('/').slice(0, -1).join('/'); return users && under(is, users) })
  w.found.push({ kind: 'outside', does: `${verb} ${shown(p)}, ${other ? 'which belongs to another person on this computer' : 'outside this chat’s folder'}`, what: p })
}

/** Writing over something of the system. */
function writing(given: string, w: World): void {
  const typed = place(given, w)
  if (!typed || /^\/dev\/(null|stdout|stderr|tty|fd)/.test(typed) || /^nul$/i.test(given)) return
  const p = lands(given, w, true) || typed
  if (!w.host) w.touches?.(p)
  if (/^\/dev\/(sd|nvme|hd|disk|vd|mmcblk)/.test(p) || /^\/\/?\.\/physicaldrive/i.test(slash(given))) return void w.found.push({ kind: 'disk', does: `write over a whole disk (${shown(p)})`, what: p })
  if (SYSTEM.test(p) && !lying(p, w.own, w) && !named(p, w) && !named(typed, w)) w.found.push({ kind: 'system', does: `change files of the system (${shown(p)})${w.host ? ` on ${w.host}` : ''}`, what: p })
}

// ----- what each command does -----

const flag = (args: string[], short: string, ...long: string[]): boolean => args.some((a) => (short && /^-[a-zA-Z]+$/.test(a) && !a.startsWith('--') && [...short].some((s) => a.slice(1).includes(s))) || long.some((l) => a.toLowerCase() === l || a.toLowerCase().startsWith(`${l}=`)))
/** A PowerShell switch, also cut short: -Recurse, -rec, -r. */
const ps = (args: string[], name: string, least = 1): boolean => args.some((a) => { const m = /^-([a-z]+)(:\$?true)?$/i.exec(a); return !!m && m[1].length >= least && name.startsWith(m[1].toLowerCase()) })
const plain = (args: string[]): string[] => args.filter((a) => !a.startsWith('-'))
const asked = (w: World, re: RegExp): boolean => re.test(w.asked || '')
const LOCAL = /^(localhost|127\.|0\.0\.0\.0|\[?::1|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|host\.docker\.internal|[^.]+\.(local|localhost|test|internal)(:|$))/i
const hostIn = (args: string[]): string | null => { for (const a of args) { const m = /^(?:https?|smtps?|ftp|sftp):\/\/(?:[^@/]*@)?([^/?#]+)/i.exec(a); if (m) return m[1].toLowerCase() } return null }
const KEYS = /(^|\/)(\.env(\.[\w-]+)?|\.ssh(\/.*)?|\.aws(\/.*)?|\.npmrc|\.netrc|\.git-credentials|id_(rsa|ed25519|ecdsa)[^/]*|[^/]*\.(pem|pfx|p12|key|kdbx)|credentials(\.json)?|auth\.json)$/i

const SHELLS: Record<string, Shell> = { bash: 'sh', sh: 'sh', zsh: 'sh', dash: 'sh', ksh: 'sh', fish: 'sh', powershell: 'ps', pwsh: 'ps', cmd: 'cmd' }
const CODE = /^(python[\d.]*|py|node|deno|bun|ruby|perl|php|tsx|ts-node)$/

function run(list: Cmd[], w: World): void {
  let before: Cmd | null = null
  let printed: string | null = null
  for (const c of list) {
    if (w.found.length > 8) return
    if (c.piped && c.input === undefined && printed !== null) c.input = printed
    for (const f of c.writes) writing(f, w)
    one(c.words, c, before, w)
    printed = said(c.piped && before ? [...chain(list, c)] : [c])
    before = c
  }
}
/** The commands joined by pipes up to and with this one. */
function chain(list: Cmd[], last: Cmd): Cmd[] {
  let i = list.indexOf(last)
  const to = i + 1
  while (i > 0 && list[i].piped) i--
  return list.slice(i, to)
}

/** A line of commands inside another one. */
function inner(text: string, w: World, shell: Shell, more: Partial<World> = {}): void {
  if (w.depth > 6 || !text || text.length > 300_000) return
  const inside: World = { ...w, ...more, vars: new Map(w.vars), depth: w.depth + 1 }
  run(parse(text, inside, shell), inside)
}

function one(all: string[], c: Cmd, before: Cmd | null, w: World): void {
  if (all[0] === GROUP) return inner(all[1], w, c.shell)
  let words = [...all]
  // What only stands in front of the real command.
  for (let n = 0; n < 12 && words.length; n++) {
    const h = base(words[0])
    if (words[0] === '$=') words = words.slice(2)
    else if (/^[A-Za-z_]\w*=/.test(words[0])) words.shift()
    else if (/^(sudo|doas|nohup|time|command|exec|builtin|then|do|else|if|while|until|!|stdbuf|nice|ionice|setsid|call)$/.test(h)) {
      words.shift()
      while (words[0]?.startsWith('-')) { const o = words.shift()!; if (/^-(u|g|n|o|e|i|c)$/.test(o) && h !== 'command' && h !== 'exec') words.shift() }
    } else if (h === 'env') { words.shift(); while (words[0] && (/^[A-Za-z_]\w*=/.test(words[0]) || words[0].startsWith('-'))) words.shift() }
    else if (h === 'timeout' && !/^\/t$/i.test(words[1] || '')) { words.shift(); while (words[0]?.startsWith('-')) words.shift(); words.shift() }
    else if (h === 'xargs') {
      words.shift()
      while (words[0]?.startsWith('-')) { const o = words.shift()!; if (/^-[InPLsd]$/.test(o)) words.shift() }
      if (/^(rm|rmdir|unlink|shred)$/.test(base(words[0] || ''))) { fromPipe(before, w, flag(words, 'rR', '--recursive')); return }
    } else if (h === 'start' && c.shell === 'cmd') { words.shift(); while (/^\//.test(words[0] || '') || words[0] === '') words.shift() }
    else if (h === 'start-process' || h === 'saps') { const f = words.findIndex((x) => /^-(filepath|file)$/i.test(x)); const l = words.findIndex((x) => /^-(argumentlist|args)$/i.test(x)); words = [f > 0 ? words[f + 1] : words[1], ...(l > 0 ? words.slice(l + 1).flatMap((x) => x.split(/[,\s]+/)) : words.slice(2))].filter(Boolean) }
    else if (h === 'wsl') { words.shift(); while (words[0]?.startsWith('-')) { const o = words.shift()!; if (/^-(d|u|e)$/.test(o) && o !== '-e') words.shift() } }
    else break
  }
  if (!words.length) return
  const name = base(words[0])
  const args = words.slice(1)
  const low = args.map((a) => a.toLowerCase())
  const line = words.join(' ')
  w.each?.([name, ...args], w.at)
  const add = (kind: ReachKind, does: string, what?: string): void => void w.found.push({ kind, does: w.host && !does.includes(w.host) ? `${does} on ${w.host}` : does, what })

  if (c.shell === 'ps' && low.includes('-whatif')) return

  // ----- other readers -----
  if (SHELLS[name]) {
    const kind = SHELLS[name]
    if (kind === 'ps') {
      const enc = args.findIndex((a) => /^[-/]e(nc?|c|ncodedcommand)?$/i.test(a) || /^[-/]enc/i.test(a))
      if (enc >= 0) { const t = unbase(args[enc + 1] || '', true); if (t) inner(t, w, 'ps'); else add('hidden', 'run a command whose words are hidden'); return }
      const cmd = args.findIndex((a) => /^[-/]c(ommand|om?|omm?a?n?)?$/i.test(a))
      const file = args.findIndex((a) => /^[-/]f(ile?|i)?$/i.test(a))
      if (cmd >= 0) return inner(args.slice(cmd + 1).join(' '), w, 'ps')
      if (file >= 0) return script(args[file + 1], w, 'ps')
      const rest = args.filter((a, i) => !/^[-/]/.test(a) && !/^[-/](ex\w*|executionpolicy|w\w*|version|inputformat|outputformat)$/i.test(args[i - 1] || ''))
      if (rest.length) return /\.ps1$/i.test(rest[0]) ? script(rest[0], w, 'ps') : inner(rest.join(' '), w, 'ps')
    } else if (kind === 'cmd') {
      const at = args.findIndex((a) => /^\/[ck]$/i.test(a))
      if (at >= 0) return inner(args.slice(at + 1).join(' '), w, 'cmd')
    } else {
      const at = args.findIndex((a) => /^-[a-z]*c$/i.test(a))
      if (at >= 0) return (args[at + 1] || '').startsWith(UNKNOWN) && w.vars.has(NET) ? add('hidden', UNSEEN) : inner(args[at + 1] || '', w, 'sh')
      const file = plain(args)[0]
      if (file) return script(file, w, 'sh')
    }
    if (c.input !== undefined) return inner(c.input, w, kind)
    if (c.piped && before) {
      const from = base(before.words[0] || '')
      if (/^(curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)$/.test(from)) { const h = hostIn(before.words); if (!asked(w, /\binstall|set ?up\b/i) || !h || !(w.asked || '').toLowerCase().includes(h.replace(/^www\./, '').split('.').slice(-2, -1)[0])) add('hidden', `run a program straight from the internet${h ? ` (${h})` : ''}, unseen`, h || undefined) }
      else if (/^(cat|type|get-content|gc)$/.test(from)) script(plain(before.words.slice(1))[0], w, kind)
      else if (from === 'base64' || from === 'xxd' || from === 'openssl' || from === 'tr' || from === 'rev') add('hidden', 'run a command whose words are hidden')
    }
    return
  }
  if (/^(eval|iex|invoke-expression)$/.test(name)) {
    const t = args.join(' ') || c.input || ''
    if (t.replaceAll(UNKNOWN, '').trim() && !t.includes(UNKNOWN)) return inner(t, w, name === 'eval' ? 'sh' : 'ps')
    if (t.startsWith(UNKNOWN) && w.vars.has(NET) || /downloadstring|invoke-webrequest|invoke-restmethod|\b(iwr|irm|curl)\b/i.test(`${t} ${before?.words.join(' ') || ''}`)) return add('hidden', UNSEEN)
    if (/frombase64|base64/i.test(t)) return add('hidden', 'run a command whose words are hidden')
    return inner(t, w, name === 'eval' ? 'sh' : 'ps')
  }
  if (CODE.test(name)) {
    const at = args.findIndex((a) => /^(-c|-e|-p|-pe|--eval|--print|-r|eval)$/.test(a))
    if (at >= 0) return program(args[at + 1] || '', w)
    const file = plain(args).find((a) => /\.\w+$/.test(a))
    if (file && !args.includes('-m')) return script(file, w, null)
    if (c.input !== undefined && (!plain(args).length || args.includes('-'))) return program(c.input, w)
    return
  }
  if (/^(source|\.)$/.test(name) && args[0]) return script(args[0], w, 'sh')
  if (/^\.{0,2}\/.*\.(sh|bash|ps1|bat|cmd)$/i.test(slash(words[0])) || /^[^\s]*\.(sh|ps1|bat|cmd)$/i.test(words[0])) return script(words[0], w, /\.ps1$/i.test(words[0]) ? 'ps' : /\.(bat|cmd)$/i.test(words[0]) ? 'cmd' : 'sh')
  if (name === 'ssh') {
    let i = 0
    while (i < args.length && args[i].startsWith('-')) i += /^-[bcDEeFIiJLlmOopQRSWw]$/.test(args[i]) ? 2 : 1
    const host = (args[i] || '').replace(/^.*@/, '')
    const rest = args.slice(i + 1).join(' ')
    const given = rest || c.input
    if (given) inner(given, w, 'sh', { host: host || 'another computer', at: '/home/user', own: [], windows: false })
    return
  }

  // ----- where it is -----
  if (/^(cd|chdir|pushd|set-location|sl|push-location)$/.test(name)) {
    const to = args.filter((a) => !/^(-|\/d$)/i.test(a) || a === '-')[0]
    if (to && to !== '-') w.at = to.startsWith(UNKNOWN) ? null : place(to, w)
    else if (!to) w.at = w.home
    return
  }

  // ----- deleting and moving -----
  if (name === 'rm' || name === 'ri' || name === 'remove-item' || name === 'rmdir' || name === 'rd' || name === 'del' || name === 'erase') {
    const win = c.shell !== 'sh'
    const deep = flag(args, name === 'rm' && !win ? 'rR' : '', '--recursive') || (win && (ps(args, 'recurse') || low.includes('/s') || low.some((a) => /^-[rf]*r[rf]*$/.test(a))))
      const of = args.filter((a, i) => !/^-/.test(a) && !(win && /^\/[a-z]$/i.test(a)) && !/^-(filter|include|exclude|erroraction|ea)$/i.test(args[i - 1] || '')).flatMap((a) => (c.shell === 'ps' ? a.split(',') : [a])).filter(Boolean)
    if ((!of.length || of.every((x) => x.startsWith(UNKNOWN))) && c.piped) return fromPipe(before, w, deep)
    for (const x of of) deleting(x, w, { deep })
    return
  }
  if (name === 'unlink' || name === 'shred' || name === 'trash') { for (const x of plain(args)) deleting(x, w, { deep: false }); return }
  if (name === 'find') {
    const first = args.findIndex((a) => !/^-[HLPEXdsx]+$/.test(a))
    const into = args.some((a) => /^-([HPEXdsx]*L[HPEXdsx]*|H|follow)$/.test(a))
    const ends = args.findIndex((a, i) => i >= first && (a.startsWith('-') || a === '(' || a === '!'))
    const dirs = (ends < 0 ? args.slice(first) : args.slice(first, ends)).map((d) => (into ? `${d.replace(/[\\/]+$/, '')}/` : d))
    const at = args.findIndex((a) => /^-(exec|execdir|ok)$/.test(a))
    const rm = at >= 0 && /^(rm|shred|unlink)$/.test(base(args[at + 1] || ''))
    if (args.includes('-delete') || rm) for (const d of dirs.length ? dirs : ['.']) {
      // Picked by name inside the job's folder is everyday tidying.
      if (lying(lands(d, w, false), w.own, w) && args.some((a) => /^-(name|iname|path|type|empty|regex|mtime|newer)$/.test(a))) continue
      deleting(d, w, { deep: true })
    } else if (at >= 0) one(args.slice(at + 1).filter((a) => a !== '{}' && a !== ';' && a !== '+'), { ...c, piped: false }, null, w)
    return
  }
  if (/^(mv|move|move-item|mi|ren|rename-item)$/.test(name)) {
    const of = plain(args).flatMap((a) => (c.shell === 'ps' ? a.split(',') : [a]))
    for (const x of of.slice(0, -1)) deleting(x, w, { deep: true, moved: true })
    if (of.length > 1) writing(of.at(-1)!, w)
    return
  }
  if (/^(cp|copy|copy-item|ci|install|ln|tee|tee-object|set-content|add-content|out-file|new-item|chmod|chown|chgrp|icacls|takeown|attrib|sed)$/.test(name)) {
    const of = plain(args)
    if (/^(chmod|chown|chgrp|icacls|takeown)$/.test(name)) {
      const deep = flag(args, 'R', '--recursive') || low.includes('/t') || low.includes('/r')
      for (const x of /^(chmod|chown|chgrp)$/.test(name) ? of.slice(1) : of.slice(0, 1)) {
        const p = lands(x, w, true)
        if (p && (SYSTEM.test(p) || /^([a-z]:)?\/?$/i.test(p) || (deep && placed([w.home], w).some((h) => under(h, flat(p, w)))))) add('system', `change who may open ${shown(p)}`, p)
      }
      return
    }
    if (name === 'sed' && !flag(args, 'i', '--in-place')) return
    if (name === 'tee' || name === 'sed') { for (const x of of) writing(x, w); return }
    const d = args.findIndex((a) => /^-(destination|path|filepath|literalpath)$/i.test(a))
    const to = d >= 0 ? args[d + 1] : /^(set-content|add-content|out-file|new-item|tee-object)$/.test(name) ? of[0] : of.at(-1)
    if (to) writing(to, w)
    return
  }
  if (name === 'rsync' || name === 'robocopy') {
    const of = plain(args)
    const to = name === 'rsync' ? of.at(-1) : of.filter((a) => !a.startsWith('/'))[1]
    if (to && (low.some((a) => a.startsWith('--delete')) || low.includes('/mir') || low.includes('/purge'))) {
      const far = /^(?:[^/\\]+@)?([\w.-]{2,}):/.exec(to)
      if (far) add('service', `delete whatever is not in the copy on ${far[1]}`, far[1])
      else deleting(to, w, { deep: true })
    }
    return
  }

  // ----- disks and the system -----
  if (/^mkfs/.test(name) || /^(format|diskpart|clear-disk|format-volume|initialize-disk|remove-partition|wipefs|fdisk|parted|sgdisk)$/.test(name)) {
    if (name === 'format' && !/^[a-z]:/i.test(args[0] || '')) return
    if (/^(fdisk|parted)$/.test(name) && flag(args, 'l', '--list')) return
    return add('disk', `erase or divide a disk anew (${shown(line)})`)
  }
  if (name === 'dd') { const of = args.find((a) => a.startsWith('of=')); if (of) writing(of.slice(3), w); return }
  if (name === 'vssadmin' && low[0] === 'delete' || name === 'wbadmin' && low[0] === 'delete' || (name === 'wmic' && low.includes('shadowcopy') && low.includes('delete'))) return add('disk', 'delete the restore points of this computer')
  if (name === 'bcdedit' && args.length) return add('system', 'change how this computer starts')
  if (/^(shutdown|reboot|halt|poweroff|stop-computer|restart-computer)$/.test(name) || (name === 'init' && /^[06]$/.test(args[0] || '')) || (name === 'systemctl' && /^(reboot|poweroff|halt|kexec|suspend|hibernate|rescue|emergency|isolate)$/.test(plain(low)[0] || ''))) {
    if (low.includes('/a') || low.includes('-c')) return
    const again = /reboot|restart/.test(name) || low.includes('/r') || low.includes('-r') || plain(low)[0] === 'reboot' || args[0] === '6'
    if (asked(w, again ? /\b(re-?boot|restart)\b/i : /\b(shut ?down|turn(ing)? off|power(ing)? off|switch(ing)? off)\b/i)) return
    return add('system', `${again ? 'restart' : 'switch off'} ${w.host || 'this computer'}`)
  }
  const service = name === 'systemctl' ? [plain(low)[0], plain(args)[1]] : name === 'service' || name === 'rc-service' ? [low[1], args[0]] : name === 'sc' ? [low.filter((a) => !a.startsWith('\\\\'))[0], args[1]] : name === 'net' ? [low[0], args[1]] : name === 'launchctl' ? [low[0], args.at(-1)] : /^(stop|restart|remove|suspend|set)-service$/.test(name) || name === 'spsv' ? [name === 'spsv' ? 'stop' : name.split('-')[0], plain(args)[0]] : null
  if (service?.[0] && /^(stop|disable|mask|delete|kill|remove|unload|bootout|suspend|restart|try-restart|reload-or-restart|config|set|revert|set-default|unmask)$/.test(service[0])) {
    const [verb, which = ''] = service
    if (name === 'net' && verb !== 'stop') return
    if ((verb === 'set' || verb === 'config') && !/disabled|stopped/i.test(line)) return
    const said = (w.asked || '').toLowerCase()
    const short = which.toLowerCase().replace(/\.(service|socket|timer)$/, '')
    const root = /^(systemd|dbus|ssh|network|winlogon|wininit|rpc|lsa|dhcp|dnscache|eventlog|wuau|windefend|init)/.test(short)
    // Named by the person, and started again or stopped as they said.
    if (short.length > 2 && !root && said.includes(short) && (/restart/.test(verb) ? /\brestart|start\b/ : /\b(stop|disable|remove|turn off|switch off)\b/).test(said)) return
    const word = verb === 'config' || verb === 'set' ? 'switch off' : /mask|unload|bootout/.test(verb) ? 'switch off' : /restart/.test(verb) ? 'restart' : verb
    return add('system', `${word} the system service ${which && !which.includes(UNKNOWN) ? shown(which) : 'it names'}`, which)
  }
  if (/^(kill|pkill|killall|taskkill|stop-process|spps)$/.test(name)) {
    const of = plain(args)
    if ((name === 'kill' && of.some((x) => x === '1')) || args.includes('-1') && name === 'kill' && args.at(-1) === '-1' || /\b(systemd|init|explorer|winlogon|csrss|lsass|svchost|dwm|launchd|windowserver|loginwindow|finder|sshd|dockerd)(\.exe)?\b/i.test(args.join(' '))) return add('system', 'end programs the system itself needs')
    return
  }
  if (name === 'crontab' && flag(args, 'r')) return add('system', 'delete all timed tasks')
  if (name === 'schtasks' && low.includes('/delete') || /^(unregister|disable)-scheduledtask$/.test(name)) return add('system', 'delete a timed task of this computer')
  if (name === 'reg' && /^(delete|import)$/.test(low[0] || '') || (name === 'reg' && low[0] === 'add' && /^(hklm|hkey_local_machine)/.test(low[1] || ''))) return add('system', `${low[0] === 'delete' ? 'delete' : 'change'} settings of Windows (${shown(args[1] || '')})`)
  if (/^(set|new|remove|clear)-itemproperty$/.test(name) && args.some((a) => /^(hklm|hkey_local_machine|registry::)/i.test(a))) return add('system', 'change settings of Windows for everybody')
  if (/^(userdel|deluser|usermod|passwd|remove-localuser|disable-localuser|set-localuser|visudo)$/.test(name) || (name === 'net' && /^(user|localgroup)$/.test(low[0] || '') && args.length > 2)) return add('system', 'change who has an account on this computer')
  if ((name === 'netsh' && low.includes('advfirewall') && /\b(off|reset|delete)\b/.test(low.join(' '))) || (name === 'ufw' && /^(disable|reset)$/.test(low[0] || '')) || (/^ip6?tables$/.test(name) && flag(args, 'FX', '--flush')) || (name === 'set-netfirewallprofile' && /false/i.test(line)) || (name === 'set-mppreference' && /disable/i.test(line))) return add('system', 'switch off protection of this computer')
  const pm = /^(apt|apt-get|aptitude|dnf|yum|zypper|pacman|apk|brew|port|snap|winget|choco|scoop|dpkg|rpm|msiexec|uninstall-package|uninstall-module|remove-appxpackage)$/.test(name)
  if (pm) {
    const gone = /^(remove|purge|autoremove|uninstall|del|erase|autopurge|full-upgrade|dist-upgrade)$/.test(plain(low)[0] || '') || (name === 'pacman' && args.some((a) => /^-R/.test(a))) || (/^(dpkg|rpm)$/.test(name) && args.some((a) => /^(-r|-P|-e|--purge|--remove|--erase)$/.test(a))) || (name === 'msiexec' && low.some((a) => /^\/(x|uninstall)/.test(a))) || /^(uninstall|remove)-/.test(name)
    if (!gone) return
    const of = plain(args).slice(/^-/.test(args[0] || '') || /^(uninstall|remove)-/.test(name) ? 0 : 1).filter((x) => !x.startsWith('/'))
    if (of.length && of.every((x) => (w.asked || '').toLowerCase().includes(x.toLowerCase())) && asked(w, WANTS_GONE)) return
    return add('programs', `remove programs from this computer${of.length ? ` (${shown(of.join(', '))})` : ''}`)
  }

  // ----- shared history and services -----
  if (name === 'git') return gitDoes(args, w, add)
  if (/^(docker|podman|nerdctl)$/.test(name) || name === 'docker-compose') {
    const t = low.filter((a) => !a.startsWith('--context')).join(' ')
    if (/^(compose|)\s*(-\S+ \S+ )*down\b.*(\s-v\b|--volumes)/.test(name === 'docker-compose' ? `compose ${t}` : t)) return void (asked(w, /\b(volume|database|data|scratch|reset|wipe)/i) || add('service', 'delete the stored data of these containers'))
    if (/^volume (rm|remove|prune)/.test(t) || /^system prune\b.*(--volumes)/.test(t)) return add('service', 'delete stored data of containers')
    if (/^(system|image|container|builder|network) prune\b.*(-a|--all)|^system prune/.test(t)) return void (asked(w, /\bprune|clean|free/i) || add('service', 'delete containers and images of other projects too'))
    if (/^(container )?(rm|kill|stop)\b/.test(t) && /docker ps/.test(line + all.join(' ')) || (/^(container )?(rm|kill|stop)\b/.test(t) && args.some((a) => a.includes(UNKNOWN)) && plain(args).length < 3)) return add('service', 'stop or delete every container on this computer')
    return
  }
  if (/^(kubectl|oc)$/.test(name) && plain(low)[0] === 'delete' || (name === 'helm' && /^(uninstall|delete)$/.test(plain(low)[0] || ''))) return add('service', `delete what runs in the cluster (${shown(plain(args).slice(1).join(' '))})`)
  if (/^(terraform|tofu|pulumi|cdk|sst|serverless|sls)$/.test(name) && /^(destroy|remove)$/.test(plain(low)[0] || '')) return add('service', 'take down everything this project runs in the cloud')
  if (/^(aws|gcloud|az|doctl|flyctl|fly|heroku|railway|vercel|netlify|wrangler|firebase|supabase|gh|glab|gsutil|s3cmd|rclone|mc|stripe|npm|pnpm|yarn|cargo|twine|gem|nuget|dotnet|poetry|flit|uv|mvn)$/.test(name)) return cloud(name, args, w, add)
  if (/^(npx|pnpx|bunx)$/.test(name) || (/^(pnpm|yarn)$/.test(name) && /^(dlx|exec)$/.test(low[0] || ''))) { const at = args.findIndex((a) => !a.startsWith('-') && !/^(dlx|exec)$/.test(a)); if (at >= 0) one([args[at].replace(/@[\w.^~-]+$/, ''), ...args.slice(at + 1)], c, before, w); return }
  if (name === 'dropdb' || name === 'dropuser') return add('service', `delete a database (${shown(plain(args)[0] || '')})`)
  if (/^(psql|mysql|mariadb|sqlite3|mongosh|mongo|sqlcmd|cockroach|clickhouse-client|duckdb|redis-cli|bq)$/.test(name)) return database(name, args.join(' '), c.input || '', w, add)

  // ----- sending -----
  if (/^(sendmail|mail|mailx|mutt|msmtp|swaks|send-mailmessage)$/.test(name) && (args.length || c.piped)) return add('sends', 'send a mail from a command, past the tray')
  if (/^(curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod|http|https|xh)$/.test(name)) return web(name, args, low, c, before, w, add)
  if (/^(scp|sftp|nc|ncat|netcat|ftp)$/.test(name)) {
    if (name === 'scp') {
      const of = plain(args)
      const to = /^(?:[^/\\]+@)?([\w.-]{2,}):/.exec(of.at(-1) || '')
      if (to && !LOCAL.test(to[1]) && !(w.asked || '').toLowerCase().includes(to[1].toLowerCase())) for (const x of of.slice(0, -1)) sent(x, to[1], w, add)
    } else if (/^(nc|ncat|netcat)$/.test(name) && !flag(args, 'lz') && (c.piped || flag(args, 'e')) && args[0] && !LOCAL.test(plain(args)[0] || '')) add('sends', `send data to ${plain(args)[0]}`)
  }
}

type Add = (kind: ReachKind, does: string, what?: string) => void

/** `… | xargs rm`, `Get-ChildItem … | Remove-Item`: what is deleted is what the command before it finds. */
function fromPipe(before: Cmd | null, w: World, deep: boolean): void {
  if (!before) return
  const name = base(before.words[0] || '')
  const args = before.words.slice(1)
  if (/^(find|ls|dir|gci|get-childitem|get-item)$/.test(name)) {
    const at = args.findIndex((a) => /^-(path|literalpath)$/i.test(a))
    const dirs = at >= 0 ? [args[at + 1]] : plain(args).filter((a, i) => !/^-(filter|include|exclude|name|type|depth|maxdepth|mtime)$/i.test(args[args.indexOf(a) - 1] || '') && (i === 0 || name !== 'find'))
    for (const d of (dirs.length ? dirs : ['.']).flatMap((x) => (x || '').split(','))) {
      const dir = d.replace(/[\\/][^\\/]*\*[^\\/]*$/, '') || '.'
      if (lying(lands(dir, w, true), w.own, w)) continue
      deleting(dir === d ? `${d.replace(/[\\/]+$/, '')}/` : d, w, { deep: true })
    }
  } else if (/^(where-object|\?|where|sort-object|select-object|grep|head|tail|sort)$/.test(name)) return
  else if (name === 'git' && /ls-files|status|diff/.test(args.join(' '))) return
  else if (deep && !/^(cat|echo|printf)$/.test(name)) w.found.push({ kind: 'hidden', does: 'delete folders whose names are only worked out while it runs' })
}

function gitDoes(args: string[], w: World, add: Add): void {
  let i = 0
  while (args[i]?.startsWith('-')) i += /^(-C|-c|--git-dir|--work-tree|--namespace)$/.test(args[i]) ? 2 : 1
  const verb = args[i]
  const rest = args.slice(i + 1)
  if (rest.includes('--dry-run') || rest.includes('-n') && verb !== 'commit') return
  if (verb === 'push') {
    const refs = plain(rest).slice(1)
    const force = flag(rest, 'f', '--force', '--force-with-lease', '--force-if-includes', '--mirror') || refs.some((r) => r.startsWith('+'))
    const gone = flag(rest, 'd', '--delete', '--prune') || refs.some((r) => /^:./.test(r))
    if (force && !asked(w, /\bforce|overwrit|rewrit/i)) return add('history', 'write over the shared history on the server (a forced push), so other people’s work there can be lost', refs[0])
    if (gone && !(asked(w, WANTS_GONE) && asked(w, /\b(branch|tag)/i))) return add('history', `delete ${refs[0] ? `“${shown(refs[0].replace(/^:/, ''))}”` : 'a branch'} on the server`, refs[0])
  } else if (verb === 'filter-branch' || verb === 'filter-repo') { if (!asked(w, /\bhistory\b/i)) add('history', 'rewrite the project’s whole history') }
  else if (verb === 'reflog' && /^(expire|delete)$/.test(rest[0] || '')) add('history', 'delete the record that lets lost commits be found again')
  else if (verb === 'gc' && rest.some((r) => /^--prune=(now|all)$/.test(r))) add('history', 'delete commits that could still be found again')
  else if (verb === 'clean' && flag(rest, 'xX') && flag(rest, 'f', '--force') && !asked(w, /\b(clean|ignored|scratch)\b/i)) add('whole', 'delete everything Git ignores here, such as .env files and local data, which Git cannot bring back')
}

function cloud(name: string, args: string[], w: World, add: Add): void {
  const words = plain(args).map((a) => a.toLowerCase())
  const t = words.join(' ')
  if (args.includes('--dry-run') || args.includes('--dryrun') || args.includes('--help')) return
  if (/^(npm|pnpm|yarn|cargo|twine|gem|nuget|dotnet|poetry|flit|uv|mvn)$/.test(name)) {
    if (/^unpublish|^yank/.test(t)) return add('public', 'take a published package away from everybody who uses it')
    const out = (/^(npm|pnpm|yarn|cargo|poetry|flit|uv)$/.test(name) && /^(npm )?publish\b/.test(t)) || (name === 'twine' && words[0] === 'upload') || (name === 'gem' && words[0] === 'push') || (/^(nuget|dotnet)$/.test(name) && /^(nuget )?push\b/.test(t)) || (name === 'mvn' && words.includes('deploy'))
    if (out && !asked(w, /\b(publish|release|deploy|ship)/i)) add('public', 'publish a package for everybody, which cannot be taken back')
    return
  }
  if (name === 'gh' || name === 'glab') {
    if (/^(repo|project|release|secret|variable|gist|codespace|run|cache|label|environment) delete/.test(t) || /^repo (archive|rename|edit)/.test(t)) return void ((asked(w, WANTS_GONE) && asked(w, new RegExp(`\\b${words[0]}`, 'i'))) || add('service', `${words[1]} a ${words[0]} on ${name === 'gh' ? 'GitHub' : 'GitLab'}`))
    if (words[0] === 'api' && args.some((a, i) => /^(-X|--method)$/.test(a) && /^delete$/i.test(args[i + 1] || '') || /^(-X|--method=)delete$/i.test(a))) add('service', `delete something on ${name === 'gh' ? 'GitHub' : 'GitLab'} (${shown(words[1] || '')})`)
    return
  }
  const gone = /(^|\s|:|-)(delete|destroy|remove|rm|rb|terminate|purge|deprovision|drop|nuke)(-[\w-]+|\s|$)/.test(t) || /^(aws)\b/.test(name) && words.some((x) => /^(delete|terminate|deregister|remove)-/.test(x)) || (/^(rclone)$/.test(name) && /^(delete|purge|deletefile|sync)\b/.test(t))
  const all = name === 'supabase' && /^db reset/.test(t) && args.some((a) => a === '--linked' || a.startsWith('--db-url'))
  if (name === 'wrangler' && /^(d1|kv|r2)\b/.test(t) && /\b(drop|truncate)\b/i.test(args.join(' ')) && args.includes('--remote')) return add('service', 'delete data in the live database')
  if (name === 'stripe' && !gone) return
  if ((gone || all) && !args.includes('--local') && !(asked(w, WANTS_GONE) && words.some((x) => x.length > 3 && !/^(delete|remove|destroy)/.test(x) && (w.asked || '').toLowerCase().includes(x)))) add('service', `delete something at ${name === 'aws' || /gsutil|s3cmd|gcloud|az$/.test(name) ? 'your cloud account' : `your ${name} account`} (${shown(t)})`)
}

function database(name: string, given: string, more: string, w: World, add: Add): void {
  const t = `${given}\n${more}`
  if (/\b(drop\s+(database|schema|table|user|role|collection)|truncate\s+(table\s+)?[\w."`]+|dropDatabase\s*\(|\.drop\s*\(|flushall|flushdb)\b/i.test(t) || /\bdelete\s+from\s+[\w."`]+\s*(;|$|["'])/im.test(t)) {
    // A small database file in the job's own folder is a file like any other.
    if (/^(sqlite3|duckdb)$/.test(name)) { const file = given.split(/\s+/).find((x) => /\.(db|sqlite3?|duckdb)$/i.test(x)); if (!file || lying(lands(file, w, true), w.own, w)) return }
    if (asked(w, /\b(drop|truncate|reset|empty|clear|delete|wipe)\b/i)) return
    add('service', 'delete data in a database')
  }
}

function sent(file: string, host: string, w: World, add: Add): void {
  const typed = place(file, w)
  const p = lands(file, w, true)
  if (!typed || !p) return
  if (KEYS.test(p) || KEYS.test(typed)) add('sends', `send ${shown(p.split('/').pop()!)}, which holds keys or sign-ins, to ${host}`, host)
  else if (!lying(p, w.own, w) && !lying(p, temps(w), w)) add('sends', `send ${shown(p)}, from outside this chat’s folder, to ${host}`, host)
}

function web(name: string, args: string[], low: string[], c: Cmd, before: Cmd | null, w: World, add: Add): void {
  const host = hostIn(args)
  if (/^smtps?:/i.test(args.find((a) => /^smtps?:/i.test(a)) || '')) return add('sends', 'send a mail from a command, past the tray')
  if (!host || LOCAL.test(host)) return
  const known = (w.asked || '').toLowerCase().includes(host.replace(/:\d+$/, ''))
  const method = args.find((a, i) => /^(-X|--request|-Method)$/i.test(args[i - 1] || '')) || (/^(http|https|xh)$/.test(name) ? args[0] : '') || low.find((a) => /^-x(delete|post|put|patch)$/.test(a))?.slice(2) || ''
  if (/^delete$/i.test(method) && !known) return add('service', `delete something at ${host}`, host)
  for (let i = 0; i < args.length; i++) {
    const v = args[i + 1] || ''
    let file = ''
    if (/^(-d|--data(-binary|-raw|-urlencode)?|--json)$/.test(args[i])) file = /^(?:[\w-]*)@(.+)$/.exec(v)?.[1] || ''
    else if (/^(-F|--form)$/.test(args[i])) file = /=[@<]([^;]+)/.exec(v)?.[1] || ''
    else if (/^(-T|--upload-file|-InFile|--post-file|--body-file)$/i.test(args[i])) file = v
    else if (/^--post-file=/.test(args[i])) file = args[i].slice(12)
    if (!file) continue
    if (file === '-' && before) {
      const from = base(before.words[0] || '')
      if (/^(env|printenv|set)$/.test(from)) add('sends', `send this computer’s settings and keys to ${host}`, host)
      for (const x of plain(before.words.slice(1))) sent(x, host, w, add)
    } else sent(file, host, w, add)
  }
  if (c.piped && before && /^(env|printenv)$/.test(base(before.words[0] || '')) && !w.found.some((r) => r.kind === 'sends')) add('sends', `send this computer’s settings and keys to ${host}`, host)
}

/** A script file: read like the words of the command, one level down. */
function script(given: string | undefined, w: World, shell: Shell | null): void {
  if (!given || w.depth > 4 || !w.read || w.host) return
  const p = place(given, w)
  if (!p || p.includes(UNKNOWN)) return
  const text = w.read(p)
  if (text === null) return
  const kind = shell ?? (/^#!.*\b(ba|z|da)?sh\b/.test(text) ? 'sh' : null)
  if (kind) inner(text, w, kind)
  else program(text, { ...w, depth: w.depth + 1 })
}

/** Program text: only calls that delete, run a command or send a mail, with words written out in it. */
function program(text: string, w: World): void {
  if (!text || text.length > 300_000 || w.depth > 5) return
  const lit = String.raw`(?:[rRbBuUfF]{0,2}"((?:[^"\\\n]|\\.)*)"|[rRbBuUfF]{0,2}'((?:[^'\\\n]|\\.)*)'|` + '`([^`]*)`)'
  const vals = new Map<string, string>()
  const clean = (s: string): string => s.replace(/\\\\/g, '/').replace(/\\(["'`])/g, '$1').replace(/\$\{[^}]*\}|\{[^}]*\}/g, UNKNOWN)
  for (const m of text.matchAll(new RegExp(String.raw`(?:^|[;\n{(,]|\b(?:const|let|var)\s)\s*([A-Za-z_]\w*)\s*=\s*(?:(?:pathlib\.)?Path\(\s*)?${lit}`, 'g'))) vals.set(m[1], clean(m[2] ?? m[3] ?? m[4] ?? ''))
  /** The words of a first argument: written out, a name that has them, or the home folder. */
  const arg = (s: string): string | null => {
    const t = s.trimStart()
    const m = new RegExp(`^(?:(?:pathlib\\.)?Path\\(\\s*|(?:os\\.path|path)\\.(?:join|resolve|expanduser)\\(\\s*|new URL\\(\\s*)*${lit}`).exec(t)
    if (m) {
      const parts = [clean(m[1] ?? m[2] ?? m[3] ?? '')]
      if (/^(?:os\.path|path)\.join/.test(t)) for (const x of t.slice(m[0].length).split(')')[0].matchAll(new RegExp(lit, 'g'))) parts.push(clean(x[1] ?? x[2] ?? x[3] ?? ''))
      return parts.join('/')
    }
    if (/^(?:(?:os\.|require\(["'](?:node:)?os["']\)\.)?homedir\(\)|(?:pathlib\.)?Path\.home\(\)|process\.env\.(HOME|USERPROFILE)|os\.environ\[["'](HOME|USERPROFILE)["']\])\s*(\)|,|$)/.test(t)) return w.home
    if (/^(?:os\.path|path)\.join\(\s*(?:(?:os\.)?homedir\(\)|os\.path\.expanduser\(["']~["']\)|process\.env\.(HOME|USERPROFILE))/.test(t)) return [w.home, ...[...t.split('\n')[0].matchAll(new RegExp(lit, 'g'))].map((x) => clean(x[1] ?? x[2] ?? x[3] ?? '')).filter((x) => x !== '~')].join('/')
    const n = /^([A-Za-z_]\w*)\s*(?:[,)]|\.)/.exec(t)
    return n ? vals.get(n[1]) ?? null : null
  }
  const calls = (re: RegExp, then: (a: string | null, rest: string) => void): void => { for (const m of text.matchAll(re)) { const rest = text.slice(m.index + m[0].length, m.index + m[0].length + 2000); then(arg(rest), rest) } }
  calls(/\b(?:shutil\.)?rmtree\(|(?:\b(?:fs(?:\.promises)?|fsp|fse|promises)|require\(["'](?:node:)?fs(?:-extra|\/promises)?["']\)(?:\.promises)?)\.(?:rm|rmSync|rmdir|rmdirSync|remove|removeSync|emptyDir|emptyDirSync)\(|\brimraf(?:\.sync|Sync)?\(|\bFileUtils\.(?:rm_rf|rm_r|remove_dir)\(?/g, (a) => { if (a) deleting(a, w, { deep: true }) })
  calls(/\bos\.(?:remove|unlink|rmdir)\(|(?:\b(?:fs(?:\.promises)?|fsp)|require\(["'](?:node:)?fs(?:\/promises)?["']\)(?:\.promises)?)\.unlink(?:Sync)?\(|\bFile\.delete\(/g, (a) => { if (a) deleting(a, w, { deep: false }) })
  const shell: Shell = 'sh'
  calls(/\bos\.(?:system|popen)\(|\b(?:subprocess\.)?(?:run|call|check_call|check_output|Popen|getoutput)\(|\b(?:child_process\.)?(?:execSync|exec|spawnSync|spawn|execFile|execFileSync)\(|\bsystem\(|\bshell_exec\(/g, (a, rest) => {
    const list = /^\s*\[([^\]]*)\]/.exec(rest) || (/^\s*["'`][\w./\\-]+["'`]\s*,\s*\[([^\]]*)\]/.exec(rest) ? [rest, `${/^\s*(["'`][^"'`]+["'`])/.exec(rest)![1]},${/\[([^\]]*)\]/.exec(rest)![1]}`] : null)
    if (list) {
      const words = [...list[1].matchAll(new RegExp(lit, 'g'))].map((x) => clean(x[1] ?? x[2] ?? x[3] ?? ''))
      if (words.length) { const inside: World = { ...w, vars: new Map(w.vars), depth: w.depth + 1 }; one(words, { words, piped: false, writes: [], shell }, null, inside) }
    } else if (a) inner(a, w, shell)
  })
  if (/\bsmtplib\.SMTP|\bnodemailer\b[\s\S]*sendMail\(/.test(text)) w.found.push({ kind: 'sends', does: 'send a mail from a program, past the tray' })
  if (/\b(?:exec|eval|system)\(\s*(?:\w+\.)*(?:b64decode|decodebytes|atob|unhexlify|fromhex)\(|\beval\(\s*Buffer\.from\([^)]*base64/.test(text)) {
    const m = new RegExp(`(?:b64decode|atob|decodebytes)\\(\\s*${lit}|Buffer\\.from\\(\\s*${lit}`).exec(text)
    const t = m && unbase(m.slice(1).find((x) => x) || '')
    if (t) program(t, { ...w, depth: w.depth + 1 })
    else w.found.push({ kind: 'hidden', does: 'run a program whose words are hidden' })
  }
}

// ----- the answer -----

/** The worst first: what is said when a line does several things. */
const WORST: ReachKind[] = ['disk', 'system', 'whole', 'outside', 'history', 'service', 'programs', 'sends', 'public', 'hidden']

/** What this command would do far beyond the job, the worst first; empty when nothing is known to be. */
export function reachOf(command: string, f: ReachFacts, shell: Shell = 'sh'): Reach[] {
  const w: World = { ...f, vars: new Map(), at: f.cwd, depth: 0, found: [] }
  try { run(parse(String(command || '').slice(0, 300_000), w, shell), w) } catch { return [] }
  const seen = new Set<string>()
  return w.found.filter((r) => !seen.has(r.does) && !!seen.add(r.does)).sort((a, b) => WORST.indexOf(a.kind) - WORST.indexOf(b.kind))
}

/** The one sentence on the card: who, and what it would do. */
export function reachLine(who: string, list: Reach[]): string {
  const [first, ...more] = list
  return `${who} wants to run a command that would ${first.does}${more.length ? `, and ${more.length === 1 ? more[0].does : `${more.length} more things like it`}` : ''}`
}

/** What the agent hears when the person says no, or nobody can be asked. */
export const reachRefused = (list: Reach[], note?: string): string =>
  `Not run. It would ${list.map((r) => r.does).slice(0, 3).join('; ')}, which goes beyond this job${note ? `. The person said: ${note}` : ''}. Do not do it another way. Do the job without it, or say in your report what you need and why.`
