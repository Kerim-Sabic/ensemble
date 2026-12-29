import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Chat, MemoryNote } from '@shared/types'
import type { Vault } from './vault'

/** Either record is enough. A joined room can be offline or still starting up. */
export function privateContext(chat: Pick<Chat, 'shared'>, room: { name: string } | null | undefined): boolean {
  return !chat.shared && !room
}

/** Recheck tools issued before a change of room, including after an asynchronous read. */
export function privateTool(name: string): boolean {
  return name === 'chat_history_search' || name.startsWith('memory_') || name.startsWith('vault_')
}

type ExportVault = Pick<Vault, 'root' | 'exists' | 'noted'>
type ExportChat = Pick<Chat, 'id' | 'memoryNote'>
const TEAM = 'Ensemble/Team memory.md'
const INTRO = '\n# Team memory\n\nStanding facts the Ensemble team keeps between chats. Edit them in Ensemble (Knowledge); changes here are overwritten.\n\n'
const CHAT_PATH = /^Ensemble\/Chats\/\d{4}-\d{2}-\d{2} [^\\/:*?"<>|\x00-\x1f]+\.md$/
const LIMIT = 8 * 1024 * 1024

// Only a known chat's own file or the single team mirror. Never traverse the vault or
// follow a redirect in Ensemble/, Chats/ or the destination, even for a normal refresh.
function location(v: ExportVault, rel: string, id: string | undefined, create: boolean): string | null {
  if (id === undefined ? rel !== TEAM : !/^[\w-]+$/.test(id) || !CHAT_PATH.test(rel)) throw Error('Unexpected export path')
  let dir = v.root
  if (!fs.lstatSync(dir).isDirectory()) throw Error('Unexpected vault root')
  const parts = rel.split('/')
  for (const part of parts.slice(0, -1)) {
    dir = path.join(dir, part)
    const stat = fs.lstatSync(dir, { throwIfNoEntry: false })
    if (!stat) {
      if (!create) return null
      fs.mkdirSync(dir)
    } else if (!stat.isDirectory()) throw Error('Unexpected export directory')
  }
  return path.join(dir, parts.at(-1)!)
}

function read(file: string): string | null {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return null
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > LIMIT) throw Error('Unexpected export file')
  return fs.readFileSync(file, 'utf8')
}

// A content checksum distinguishes untouched exports from files someone edited in the vault.
function stamped(rel: string, body: string): string {
  const digest = createHash('sha256').update(rel).update('\0').update(body).digest('hex')
  return body.replace('\n---\n', `\nensemble-export: ${digest}\n---\n`)
}

function heading(id?: string): string {
  return id ? `---\ntype: chat\nsource: ensemble\nchat: ${id}\n` : '---\ntype: memory\nsource: ensemble\n'
}

function original(rel: string, raw: string, id?: string): string | null {
  const prefix = heading(id)
  if (!raw.startsWith(prefix)) return null
  const end = raw.indexOf('\n---\n')
  if (end < 0) return null
  const header = raw.slice(0, end)
  const rest = raw.slice(end + 5)
  if (header.includes('\nensemble-export:')) {
    const body = header.replace(/\nensemble-export: [a-f0-9]{64}$/, '') + raw.slice(end)
    return stamped(rel, body) === raw ? body : null
  }
  // Legacy mirrors have no checksum. Require the old writer's complete header and
  // section structure. A matching filename or a "source: ensemble" line alone is insufficient.
  const fields = header.slice(prefix.length)
  if (id) {
    const meta = /^(?:folder: ".*"\n)?project: ".*"\nteam: \[.*\]\ncreated: \d{4}-\d{2}-\d{2}\nupdated: \d{4}-\d{2}-\d{2}$/
    const summary = /^\n# .+\n\nWorked in `.+`.*\.\n\n## What was asked\n(?:- .+\n){1,10}\n## Where it ended\n/
    return meta.test(fields) && summary.test(rest) && raw.endsWith('\n') ? raw : null
  }
  if (!/^updated: \d{4}-\d{2}-\d{2}$/.test(fields) || !rest.startsWith(INTRO) || !raw.endsWith('\n')) return null
  const rows = rest.slice(INTRO.length).split('\n').slice(0, -1)
  return rows.every((row) => /^- \*\*.+\*\*: .* _\(.+, \d{4}-\d{2}-\d{2}\)_$/.test(row)) ? raw : null
}

/** Write a new file exclusively, or swap an existing mirror only if it is still the one we read. */
function commit(v: ExportVault, rel: string, file: string, old: string | null, body: string): void {
  const next = stamped(rel, body)
  if (old === next) return
  if (Buffer.byteLength(next) > LIMIT) throw Error('Oversized export')
  if (old === null) {
    fs.writeFileSync(file, next, { flag: 'wx', mode: 0o600 })
  } else {
    const tmp = path.join(path.dirname(file), `.${randomUUID()}.tmp`)
    const fd = fs.openSync(tmp, 'wx', 0o600)
    try {
      try {
        fs.writeFileSync(fd, next)
      } finally {
        fs.closeSync(fd)
      }
      if (read(file) !== old) throw Error('Export changed while writing')
      fs.renameSync(tmp, file)
    } catch (e) {
      fs.unlinkSync(tmp)
      throw e
    }
  }
  v.noted(rel)
}

/** Normal export. A title collision, mismatched chat or edited copy is left alone. */
export function writeMemoryExport(v: ExportVault, rel: string, body: string, id?: string, existingOnly = false): boolean {
  if (!v.exists || !body.startsWith(heading(id)) || !body.includes('\n---\n')) return false
  const file = location(v, rel, id, !existingOnly)
  if (!file) return false
  const old = read(file)
  if (old === null && existingOnly) return false
  if (old !== null && original(rel, old, id) === null) return false
  commit(v, rel, file, old, body)
  return true
}

function redact(text: string, words: string[]): string {
  for (const word of words) {
    text = text.replaceAll(word, '(forgotten)')
    // Questions, answers and board notes may end with truncate()'s ellipsis.
    if (word.length <= 40 || !text.includes('…')) continue
    const prefix = word.slice(0, 40)
    for (let i = text.indexOf(prefix); i >= 0; i = text.indexOf(prefix, i + 1)) {
      const cut = text.indexOf('…', i + prefix.length)
      if (cut < 0) break
      if (cut - i < word.length && word.startsWith(text.slice(i, cut))) text = text.slice(0, i) + '(forgotten)' + text.slice(cut + 1)
    }
  }
  return text
}

/**
 * Called only by Forget, even with chat notes switched off. No directory enumeration,
 * new exports or backups. Update the search index before the hub purges old index pages.
 */
export function forgetMemoryExports(
  v: ExportVault | null,
  chats: Iterable<ExportChat>,
  gone: string[],
  before?: Pick<MemoryNote, 'title' | 'body' | 'versions'>,
): { changed: number; skipped: number } {
  const result = { changed: 0, skipped: 0 }
  if (!v || (!before && !gone.length)) return result
  if (!v.exists) return { changed: 0, skipped: 1 }
  const flat = (s: string): string => s.replace(/\s+/g, ' ')
  const words = [...new Set(gone.flatMap((s) => [s, flat(s)]))].filter((s) => s.length >= 6).sort((a, b) => b.length - a.length)
  // Even a two-letter note has an identifiable row. Never erase tiny words throughout a chat.
  const rows = before ? [before, ...(before.versions || [])].map((n) => `- **${n.title}**: ${flat(n.body)} _(`) : []
  const scrub = (rel: string, id?: string): void => {
    try {
      const file = location(v, rel, id, false)
      if (!file) return
      const raw = read(file)
      if (raw === null) return
      const body = original(rel, raw, id)
      if (body === null) {
        result.skipped++
        return
      }
      let at = body.indexOf('\n---\n') + 5
      if (!id && body.startsWith(INTRO, at)) at += INTRO.length
      let content = body.slice(at)
      if (!id) content = content.split('\n').filter((line) => !rows.some((row) => line.startsWith(row))).join('\n')
      const next = body.slice(0, at) + redact(content, words)
      if (next !== body) {
        commit(v, rel, file, raw, next)
        result.changed++
      }
    } catch {
      result.skipped++
    }
  }
  scrub(TEAM)
  if (words.length) for (const chat of chats) if (chat.memoryNote) scrub(chat.memoryNote, chat.id)
  return result
}
