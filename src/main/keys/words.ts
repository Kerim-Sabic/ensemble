// Which keys a command means, and who would get them: the programs in it, and the addresses it goes to.

const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The names of these that a command reads from its environment: $NAME, ${NAME}, %NAME%, $env:NAME, process.env.NAME, os.environ["NAME"]. */
export function namesIn(command: string, known: readonly string[]): string[] {
  return known.filter((n) => command.includes(n) && new RegExp(`\\$\\{?${escaped(n)}\\b|%${escaped(n)}%|\\$env:${escaped(n)}\\b|\\benv(?:iron)?(?:\\.get)?\\s*[.\\[(]\\s*['"]?${escaped(n)}\\b|getenv\\(\\s*['"]${escaped(n)}\\b|\\bENV(?:\\.fetch)?[\\[(]\\s*['"]${escaped(n)}\\b`, 'i').test(command))
}

/** Words of the shell itself, and programs that do nothing with a key but pass it on to the next. */
const SHELL = /^(?:cd|echo|printf|export|set|unset|true|false|test|\[|\[\[|sleep|mkdir|rm|cat|exit|source|\.|if|then|else|fi|for|do|done|while|case|esac|local|read|trap|wait|pwd|ls|tee|grep|head|tail|cut|tr|sed|awk|sort|wc|jq|base64|xargs)$/
/** Programs whose words are addresses, also without http:// before them. */
const NET = /^(?:curl|wget|https?|xh|nc|ncat|netcat|ssh|scp|sftp|ftp|rsync|telnet|psql|mysql|redis-cli|mongosh|websocat)$/
const HOST = /^(?:[\w.-]+@)?((?:[\w-]+\.)+[a-z]{2,}|\d{1,3}(?:\.\d{1,3}){3}|localhost)(:\d+)?(?:[/:?].*)?$/i
/** The next word says which program it really is. */
const LEADS = /^(?:sudo|env|time|nohup|exec|command|npx|bunx|cross-env|dotenv|winpty|stdbuf|timeout|nice)$/
/** What they run is in the word after them. */
const RUNS = /^(?:node|python3?|py|ruby|perl|php|bash|sh|zsh|pwsh|powershell|deno|bun|npm|pnpm|yarn|make|cargo|go|dotnet|gradlew?|mvn|terraform|docker|docker-compose|kubectl|gh|git|aws|gcloud|az|vercel|netlify|wrangler|heroku|fly|flyctl|stripe|supabase|firebase|composer|artisan|rake|bundle|uv|poetry|tsx|ts-node)$/

function split(command: string): string[][] {
  const out: string[][] = [[]]
  let word = ''
  let quote = ''
  let had = false
  const end = (): void => { if (word || had) out.at(-1)!.push(word); word = ''; had = false }
  for (let i = 0; i < command.length; i++) {
    const c = command[i]!
    if (quote) { if (c === quote) quote = ''; else if (c === '\\' && quote === '"') word += command[++i] ?? ''; else word += c; continue }
    if (c === '"' || c === "'") { quote = c; had = true } else if (c === '\\') word += command[++i] ?? ''
    else if (/\s/.test(c)) { end(); if (c === '\n') out.push([]) } else if (/[;&|()`]/.test(c)) { end(); out.push([]) } else word += c
  }
  end()
  return out.filter((w) => w.length)
}

/** "npm run deploy", "curl api.example.com", "node scripts/pay.js": what a person allows a key for. */
export function forOf(command: string): string[] {
  const out: string[] = []
  const plain: string[] = []
  for (const words of split(command)) {
    let i = 0
    while (i < words.length && (/^\w+=/.test(words[i]!) || LEADS.test(base(words[i]!)) || (i > 0 && /^-/.test(words[i]!)))) i++
    if (i >= words.length) continue
    const name = base(words[i]!)
    const rest = words.slice(i + 1)
    const hosts = [...new Set(words.flatMap((w) => [...w.matchAll(/\b(?:https?|wss?|ftp|postgres(?:ql)?|mysql|redis|mongodb(?:\+srv)?|amqps?):\/\/(?:[^\s/@'"]*@)?([\w.-]+(?::\d+)?)|\/dev\/(?:tcp|udp)\/([\w.-]+)/gi)].map((m) => (m[1] ?? m[2]!).toLowerCase())))]
    if (NET.test(name) && !hosts.length) for (const w of rest) { const m = HOST.exec(w); if (m && !/^-/.test(w)) hosts.push(`${m[1]!.toLowerCase()}${m[2] ?? ''}`) }
    // An address that only the shell knows: as it stands.
    if (NET.test(name) && !hosts.length) hosts.push(...rest.filter((w) => /^["']?\$/.test(w)).slice(0, 2))
    if (SHELL.test(name) && !hosts.length) { if (name !== 'cd') plain.push(name); continue }
    const what = RUNS.test(name) ? next(name, rest) : ''
    const said = [name, what, ...hosts].filter(Boolean).join(' ')
    if (!out.includes(said)) out.push(said)
  }
  return (out.length ? out : [...new Set(plain)]).slice(0, 12)
}
const base = (w: string): string => w.replace(/\\/g, '/').split('/').pop()!.replace(/\.(?:exe|cmd|bat|ps1)$/i, '')
function next(name: string, rest: string[]): string {
  if (/^(?:node|python3?|py|ruby|perl|php|bash|sh|zsh|pwsh|powershell|deno|bun)$/.test(name) && rest.some((w) => /^-(?:e|c|p|r|Command|-eval|-print)$/i.test(w))) return 'with code the agent writes'
  const words = rest.filter((w) => !/^-/.test(w))
  const n = /^(?:npm|pnpm|yarn|bun|docker|kubectl|gh|git|aws|gcloud|az|uv|poetry|bundle)$/.test(name) && /^(?:run|exec|compose|x)$/.test(words[0] ?? '') ? 2 : 1
  return words.slice(0, n).join(' ').slice(0, 80)
}

/** A program says that a name it reads from its environment is not there. */
const GONE = /\b([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)\b["'`]?[^\n]{0,60}?\b(?:(?:is|was|are) (?:not (?:set|defined|provided|configured|found)|missing|required|undefined|empty|unset)|not set|not found|missing|must be (?:set|provided|defined)|unset|undefined|required)\b|\b(?:missing|required|undefined|set|provide|export|KeyError)\b[^\n]{0,40}?["'`$]?\b([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)\b/g
const LIKE_KEY = /KEY|TOKEN|SECRET|PASSWORD|PASSWD|_PASS$|_PWD$|CREDENTIAL|_DSN$|DATABASE_URL|_DB_URL$|WEBHOOK/

/** The keys a program missed, by what it said: those in the safe, and others that look like one. */
export function missedIn(output: string, known: readonly string[]): { there: string[]; other: string[] } {
  const there = new Set<string>()
  const other = new Set<string>()
  if (output.length < 400_000) for (const m of output.matchAll(GONE)) {
    const name = m[1] ?? m[2]!
    if (known.includes(name)) there.add(name)
    else if (LIKE_KEY.test(name) && name.length < 64) other.add(name)
  }
  return { there: [...there].slice(0, 4), other: [...other].slice(0, 4) }
}
