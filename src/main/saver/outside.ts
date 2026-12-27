// Long output stays outside the conversation: the agent is given its short form (shorten.ts), the whole is a file it
// can look into. Nothing is shortened unless the whole is safely on the disk.
//
// Kept in <data>/outside/<chat>/<agent>/<step>.txt, at most a week and 300 MB. The disk budget of the whole app decides
// what goes earlier (src/main/storage), and on a full drive nothing is written here: long output is then given whole.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Kept, Level } from '@shared/storage'
import type { Keeper } from '../storage/storage'
import { agesOf, surely } from '../sure-time'
import { readJson, writeJson } from '../util'
import { kindOf, LIMITS, shorten, tidy, type Kind } from './shorten'

/** Saves a whole text and says where, or null when it could not be saved. */
export type KeepText = (name: string, text: string) => string | null

export interface Outside {
  /** The result in the tool's own shape: the program drops a replacement that has another. */
  output: unknown
  n: number
  before: number
  after: number
}

const SHELLS = new Set(['Bash', 'PowerShell', 'BashOutput', 'TaskOutput'])
/** The program cuts a shell's output here by itself and keeps the whole in a file of its own. */
const LARGEST = 4 * 1024 * 1024
/** What is written here without asking the disk budget first (its rule); a longer text is given as the program gives it. */
const UNASKED = 1024 * 1024

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const wayTo = (file: string): string => `The whole output is in ${file} (line numbers as here). To see more, read those lines there instead of running the command again.`

/**
 * A tool's result with its long text in short form, or null when it is given as it is: short enough, a tool that is not
 * touched (editing, Read with its own pages, the team's own tools), or a whole text that could not be kept.
 */
export function outsideOf(tool: string, input: unknown, response: unknown, keep: KeepText): Outside | null {
  let n = 0
  let before = 0
  let after = 0
  const short = (whole: unknown, name: string, kind: Kind, kept?: string): string | undefined => {
    if (typeof whole !== 'string') return undefined
    const t = tidy(whole)
    if (!shorten(t, wayTo('x'.repeat(100)), kind)) {
      // Repeats and overwritten progress alone made it long: without them all of it is given.
      if (whole.length <= LIMITS[kind].over || whole.length - t.length < 2000) return undefined
      const file = kept || keep(name, whole)
      if (!file) return undefined
      const all = `${t}\n[Lines that repeat and progress written over were put together. The output as it was is in ${file}.]`
      n++
      before += whole.length
      after += all.length
      return all
    }
    // Line numbers in the short form are those of this text. The program's own file is used where it has the same lines.
    const file = kept && t === whole ? kept : keep(name, t)
    const s = file ? shorten(t, wayTo(file), kind) : null
    if (!s) return undefined
    n++
    before += whole.length
    after += s.after
    return s.text
  }
  const done = (output: unknown): Outside | null => (n ? { output, n, before, after } : null)

  if (SHELLS.has(tool)) {
    if (!isObject(response) || response.isImage === true) return null
    const command = isObject(input) && typeof input.command === 'string' ? input.command : ''
    const kind = command ? kindOf(command) : 'text'
    const out = { ...response }
    let stdout = response.stdout
    let kept: string | undefined
    if (typeof response.persistedOutputPath === 'string') {
      // Over 30,000 characters the program itself gives only the first 2,000, without the end and the errors. The file has it all.
      stdout = whole(response.persistedOutputPath)
      if (stdout === undefined) return null
      kept = response.persistedOutputPath
    }
    const s = short(stdout, 'out', kind, kept)
    if (kept && s === undefined) return null
    if (s !== undefined) out.stdout = s
    if (kept) {
      // What the agent would have been given is the program's 2,000 characters: nothing is counted as saved here.
      delete out.persistedOutputPath
      delete out.persistedOutputSize
      before = after
    }
    const e = short(response.stderr, 'err', kind === 'text' ? 'print' : kind)
    if (e !== undefined) out.stderr = e
    return done(out)
  }
  if (tool.startsWith('mcp__') && !tool.startsWith('mcp__team__')) {
    // An outside service answers with words, a list of blocks, or an object that holds one. Only words are shortened.
    const blocks = (list: unknown[]): unknown[] => list.map((b, i) => (isObject(b) && b.type === 'text' ? { ...b, text: short(b.text, `text-${i}`, 'text') ?? b.text } : b))
    if (typeof response === 'string') return done(short(response, 'text', 'text') ?? response)
    if (Array.isArray(response)) return done(blocks(response))
    if (isObject(response) && Array.isArray(response.content)) return done({ ...response, content: blocks(response.content) })
  }
  return null
}

function whole(file: string): string | undefined {
  try {
    if (fs.statSync(file).size > LARGEST) return undefined
    return fs.readFileSync(file, 'utf8')
  } catch {
    return undefined
  }
}

// ───────────── where the whole texts are ─────────────

const SAFE = /[^A-Za-z0-9._-]+/g
const WEEK = 7 * 86_400_000
/** Three days nothing here is thrown away for room: a conversation may still point at it. */
const SURE = 3 * 86_400_000
const MOST = 300 * 1024 * 1024

export class OutsideStore {
  private root: string
  private level: (folder: string) => Level = () => 'ok'
  constructor(dataDir: string) {
    this.root = path.join(dataDir, 'outside')
  }

  /** Joins the disk budget of the app, and tidies up once the start is over. */
  attach(storage: { keeper(k: Keeper): unknown; level(folder: string): Level }): void {
    this.level = (folder) => storage.level(folder)
    storage.keeper({ id: 'outside', what: 'long output of commands', list: () => this.list(), drop: (key) => this.drop(key) })
    setTimeout(() => void this.tidyUp(), 45_000).unref?.()
  }

  folder(chatId: string, agentId: string): string {
    return path.join(this.root, chatId.replace(SAFE, '_'), agentId.replace(SAFE, '_'))
  }

  keepFor(chatId: string, agentId: string): KeepText {
    const dir = this.folder(chatId, agentId)
    return (name, text) => {
      try {
        // Characters are at most three bytes here.
        if (text.length * 3 > UNASKED && Buffer.byteLength(text) > UNASKED) return null
        if (this.level(dir) === 'full') return null
        fs.mkdirSync(dir, { recursive: true })
        const file = path.join(dir, `${name.replace(SAFE, '_').slice(-120)}.txt`)
        fs.writeFileSync(file, text, 'utf8')
        return file
      } catch {
        return null
      }
    }
  }

  /** What is kept, for the app's disk budget (Storage contract, `list`). */
  async list(): Promise<(Kept & { chatId: string })[]> {
    const out: (Kept & { chatId: string })[] = []
    const names = async (dir: string, kind: 'dir' | 'file'): Promise<string[]> => {
      try {
        return (await fs.promises.readdir(dir, { withFileTypes: true })).filter((e) => (kind === 'dir' ? e.isDirectory() : e.isFile() && e.name.endsWith('.txt'))).map((e) => e.name)
      } catch {
        return []
      }
    }
    for (const chat of await names(this.root, 'dir'))
      for (const agent of await names(path.join(this.root, chat), 'dir'))
        for (const f of await names(path.join(this.root, chat, agent), 'file')) {
          const at = path.join(this.root, chat, agent, f)
          try {
            const st = await fs.promises.stat(at)
            out.push({ key: `${chat}/${agent}/${f}`, at, bytes: st.size, used: st.mtimeMs, until: st.mtimeMs + SURE, again: 'costly', chatId: chat })
          } catch {
            /* gone meanwhile */
          }
        }
    return out
  }

  /** Deletes one of them. True only when it is gone. A key that does not name a file of ours is refused. */
  async drop(key: string): Promise<boolean> {
    const parts = key.split('/')
    if (parts.length !== 3 || parts.some((p) => !p || p !== p.replace(SAFE, '_') || /^\.+$/.test(p)) || !parts[2].endsWith('.txt')) return false
    const at = path.join(this.root, ...parts)
    try {
      await fs.promises.rm(at, { force: true })
      // The folders go with their last file; one that still holds something refuses.
      await fs.promises.rmdir(path.dirname(at)).then(() => fs.promises.rmdir(path.dirname(path.dirname(at)))).catch(() => {})
      return !fs.existsSync(at)
    } catch {
      return false
    }
  }

  /**
   * What is over a week old goes, then the oldest over the limit, and nothing within the days the budget promises. How old
   * is counted here: a clock that is wrong makes nothing old.
   */
  async tidyUp(now = Date.now(), most = MOST, up = os.uptime() * 1000): Promise<number> {
    const all = (await this.list()).sort((a, b) => a.used - b.used)
    if (!all.length) return 0
    const file = path.join(this.root, 'ages.json')
    const is = agesOf(readJson<unknown>(file, null), all, now, up)
    writeJson(file, is)
    let total = all.reduce((t, k) => t + k.bytes, 0)
    let gone = 0
    for (const k of all) {
      if (!surely(is.of[k.key], total > most ? SURE : WEEK)) continue
      if (await this.drop(k.key)) {
        gone++
        total -= k.bytes
      }
    }
    return gone
  }

  /** A chat was deleted: so are the texts it pointed at. */
  async forget(chatId: string): Promise<void> {
    const mine = chatId.replace(SAFE, '_')
    for (const k of await this.list()) if (k.chatId === mine) await this.drop(k.key)
  }
}
