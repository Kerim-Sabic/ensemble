// Keys that lie open in the files of a project: found by the names they stand under and by their looks. Only where they
// are is passed on, never what they are. Nothing of it is written down.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { OpenKey } from '@shared/keys'
import { signOf } from './blank'

const fsp = fs.promises
const MOST_FILES = 40_000
const MOST_MS = 20_000
const LARGEST = 512 * 1024
const SKIP = /^(?:node_modules|\.git|\.hg|\.svn|dist|build|out|target|vendor|\.next|\.nuxt|\.cache|\.venv|venv|__pycache__|coverage|\.turbo|bower_components|Pods|DerivedData|\.claude|\.codex)$/i
/** Files people keep settings in, and code. */
const LOOKS = /(?:^|[\\/])\.?(?:env|envrc|npmrc|pypirc|netrc|pgpass|git-credentials|htpasswd)(?:[.\w-]*)$|\.(?:env|ini|cfg|conf|config|properties|toml|ya?ml|json5?|xml|plist|tfvars|tf|sh|bash|zsh|ps1|bat|cmd|m?[jt]sx?|cjs|py|rb|php|go|rs|java|kt|cs|swift|dart|gradle|sql|txt|md|pem|key|p8|http|rest)$/i
/** Made by programs, and full of sums. */
const NOT = /(?:^|[\\/])(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|composer\.lock|Cargo\.lock|poetry\.lock|Gemfile\.lock)$|\.min\.js$|\.map$/i
/** NAME=value, "name": "value", name: value. */
const GIVEN = /(?:^|[\s,{;(])(?:export\s+|set\s+|const\s+|let\s+|var\s+|\$env:)?["']?([A-Za-z_][\w.-]{1,60}?)["']?\s*(?::=|=>|[:=])\s*(?:"([^"\n]{4,4000})"|'([^'\n]{4,4000})'|([^\s"'`,;{}[\]()<>]{4,4000}))/gm
const NAMED = /(?:api|access|private|secret|signing|encryption|service|auth|deploy|master)[_.-]?key|token|secret|passw(?:or)?d|passphrase|_pass$|_pwd$|credential|database[_.-]?url|_dsn$|connection[_.-]?string|webhook/i
/** Names that hold something else: how long, which one, where. */
const NOT_NAMED = /(?:url|uri|endpoint|path|file|name|id|type|length|expiry|expires|ttl|count|limit|max|min|header|prefix|field|label|placeholder|hint|regex|pattern|policy|enabled|required|public[_.-]?key)$/i
const SHAPES = /\b(?:sk|pk|rk)[_-](?:live|test|proj|ant)[_-][\w-]{16,}|\bsk-[A-Za-z0-9]{32,}|\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_\w{40,}|\bxox[abprs]-[\w-]{20,}|\bAKIA[0-9A-Z]{16}\b|\bAIza[\w-]{35}|\bglpat-[\w-]{20,}|\bnpm_[A-Za-z0-9]{36}|\bSG\.[\w-]{20,}\.[\w-]{20,}|\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqps?):\/\/[^\s:/@'"]+:[^\s@'"]{4,}@[^\s'"]+/g
/** What stands where a key will be. */
const EMPTY = /^(?:x+|\*+|\.+|0+|-+|_+|<.*>|\[.*\]|\{.*\}|\$.*|%.*%|null|none|nil|undefined|true|false|todo|changeme|change[_-]me|replace.*|your.*|my.*|example.*|sample.*|dummy.*|test(?:ing)?|fake.*|secret|password|token|admin|root|user|localhost.*|process\.env.*|os\.environ.*|env\..*|import\.meta.*|config\..*|settings\..*|options\..*|this\..*|self\..*|string|number|boolean|required|optional)$/i

const looksSecret = (name: string, v: string): boolean => {
  if (EMPTY.test(v) || /\$\{|\{\{|%\(|<%/.test(v) || /\s{2,}/.test(v)) return false
  if (/^[a-z]+(?:[_.-][a-z]+)*$/.test(v) || /^\d{1,6}$/.test(v) || /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+$/.test(v)) return false
  if (/passw|_pass$|_pwd$/i.test(name)) return v.length >= 6
  if (/^https?:\/\//i.test(v)) return /hooks?\./i.test(v) || /:\/\/[^/\s]*:[^/\s]*@/.test(v)
  return v.length >= 12 && /\d/.test(v) && /[A-Za-z]/.test(v)
}
const nameOf = (raw: string, file: string): string => {
  const n = raw.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase()
  return /^\d/.test(n) || n.length < 2 ? `KEY_${n || path.basename(file).replace(/\W+/g, '_').toUpperCase()}` : n.slice(0, 60)
}

interface Hit { name: string; value: string; line: number }
/** What lies open in one text. */
export function hitsIn(text: string, file: string): Hit[] {
  const out: Hit[] = []
  const lineOf = (i: number): number => text.slice(0, i).split('\n').length
  const put = (name: string, value: string, at: number): void => { if (!out.some((h) => h.value === value || h.value.includes(value))) out.push({ name: nameOf(name, file), value, line: lineOf(at) }) }
  for (const m of text.matchAll(/-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----[\s\S]{40,8000}?-----END (?:[A-Z]+ )?PRIVATE KEY-----/g)) put(`${path.basename(file).replace(/\.\w+$/, '') || 'private'}_key`, m[0], m.index)
  for (const m of text.matchAll(GIVEN)) {
    const [name, value] = [m[1]!, (m[2] ?? m[3] ?? m[4])!]
    if (NAMED.test(name) && !(NOT_NAMED.test(name) && !/database[_.-]?url|_db_url$/i.test(name)) && looksSecret(name, value)) put(name, value, m.index + m[0].indexOf(value))
  }
  for (const m of text.matchAll(SHAPES)) {
    if (/example|xxxx|1234567890/i.test(m[0])) continue
    // The name it stands under, if the line has one.
    const before = text.slice(text.lastIndexOf('\n', m.index) + 1, m.index)
    put(/([A-Za-z_][\w.-]*)["']?\s*[:=]\s*["']?[^"'\s]*$/.exec(before)?.[1] ?? (/:\/\//.test(m[0]) ? 'database_url' : `${signOf(m[0]).replace(/[_-]+$/, '') || 'api'}_key`), m[0], m.index)
  }
  return out
}

/** Whether Git keeps this file, or would with the next `git add`. */
async function shared(root: string, files: string[]): Promise<Set<string>> {
  const { execFile } = await import('node:child_process')
  return new Promise((resolve) => {
    const p = execFile('git', ['-C', root, 'ls-files', '-z', '--', ...files.slice(0, 400)], { windowsHide: true, timeout: 10_000, maxBuffer: 8 * 1024 * 1024 }, (e, out) => resolve(new Set(e ? [] : out.split('\0').filter(Boolean).map((f) => path.normalize(f)))))
    p.on('error', () => resolve(new Set()))
  })
}

const idOf = (folder: string, file: string, name: string, value: string): string => createHash('sha256').update([folder, file, name, value].join('\0')).digest('hex').slice(0, 16)

export async function openKeys(folders: string[]): Promise<OpenKey[]> {
  const end = Date.now() + MOST_MS
  const out: OpenKey[] = []
  let n = 0
  // A folder inside another is looked through once.
  const tops = [...new Set(folders.map((f) => path.resolve(f)))].filter((f, _i, all) => !all.some((o) => o !== f && !path.relative(o, f).startsWith('..') && !path.isAbsolute(path.relative(o, f))))
  for (const folder of tops) {
    const todo = [folder]
    const here: OpenKey[] = []
    while (todo.length && n < MOST_FILES && Date.now() < end) {
      const dir = todo.shift()!
      for (const e of await fsp.readdir(dir, { withFileTypes: true }).catch(() => [] as fs.Dirent[])) {
        const p = path.join(dir, e.name)
        if (e.isDirectory()) { if (!SKIP.test(e.name)) todo.push(p); continue }
        if (!e.isFile() || !LOOKS.test(p) || NOT.test(p)) continue
        n++
        const s = await fsp.stat(p).catch(() => null)
        if (!s || s.size > LARGEST || s.size < 8) continue
        const text = await fsp.readFile(p, 'utf8').catch(() => '')
        const file = path.relative(folder, p)
        for (const h of hitsIn(text, file)) here.push({ id: idOf(folder, file, h.name, h.value), name: h.name, folder, file, line: h.line, ...(signOf(h.value).length >= 3 ? { starts: signOf(h.value) } : {}), safe: false, shared: false })
      }
    }
    if (here.length) {
      const kept = await shared(folder, [...new Set(here.map((h) => h.file))])
      for (const h of here) h.shared = kept.has(path.normalize(h.file))
    }
    out.push(...here)
  }
  return out.slice(0, 500)
}

/** What is there now, if it is still what was found. */
export async function readOpen(o: OpenKey): Promise<string | null> {
  const text = await fsp.readFile(path.join(o.folder, o.file), 'utf8').catch(() => '')
  return hitsIn(text, o.file).find((h) => idOf(o.folder, o.file, h.name, h.value) === o.id)?.value ?? null
}

/** The value goes out of the file, the name stays: a program that is given the key takes it from its environment then. */
export async function takeOut(o: OpenKey, value: string): Promise<string | null> {
  const file = path.join(o.folder, o.file)
  try {
    const text = await fsp.readFile(file, 'utf8')
    if (!text.includes(value)) return `${o.file} is different now. Look again.`
    await fsp.writeFile(file, text.split(value).join(''))
    return null
  } catch (e) {
    return `${o.file} could not be written: ${(e as Error).message}`
  }
}
