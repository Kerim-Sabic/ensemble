// Copies made before something is changed that the chat's own way back does not cover: a file outside its folder, a
// folder where nothing can be put back, a folder the person always wants kept. One file each, within the app's disk
// budget (src/main/storage), and put back with one press.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { KeptCopy } from '@shared/safe'
import type { Level } from '@shared/storage'
import type { Keeper } from '../storage/storage'
import { type Ages, agesOf, surely } from '../sure-time'
import { readJson, uid, writeJson } from '../util'

const DAY = 86_400_000
/** At least this long, unless the drive runs full. */
const SURE = 14 * DAY
const LONG = 60 * DAY
export const KEPT_FILE = 25 * 1024 * 1024
/** Of one step: a command that names a folder of thousands of files is asked about, not copied. */
export const STEP_FILES = 300
export const STEP_BYTES = 60 * 1024 * 1024

export class KeptCopies {
  private readonly dir: string
  private list: KeptCopy[]
  constructor(dataDir: string, private readonly level: (folder: string) => Level = () => 'ok', private readonly changed: () => void = () => undefined) {
    this.dir = path.join(dataDir, 'kept')
    const kept = readJson<KeptCopy[]>(path.join(this.dir, 'index.json'), [])
    this.list = Array.isArray(kept) ? kept.filter((k) => k && /^k[\w-]+$/.test(k.id) && typeof k.path === 'string') : []
  }

  private save(): boolean {
    try { fs.mkdirSync(this.dir, { recursive: true }) } catch { return false }
    const ok = writeJson(path.join(this.dir, 'index.json'), this.list)
    this.changed()
    return ok
  }
  private file(id: string): string { return path.join(this.dir, `${id}.bin`) }

  now = (): number => Date.now()
  /** Milliseconds since the computer started: a clock that is wrong makes no copy old. */
  up = (): number => os.uptime() * 1000
  private ages(): (id: string, ms: number) => boolean {
    const file = path.join(this.dir, 'ages.json')
    const is: Ages = agesOf(readJson<unknown>(file, null), this.list.map((k) => ({ key: k.id, used: k.at })), this.now(), this.up())
    if (this.list.length) writeJson(file, is)
    return (id, ms) => surely(is.of[id] ?? {}, ms)
  }

  /** The newest first: the last steps whole, each of up to STEP_FILES. */
  view(chatId?: string): KeptCopy[] { return this.list.filter((k) => !chatId || k.chatId === chatId).slice(-4 * STEP_FILES).reverse() }

  /** The files behind these paths, one by one, within the limits of a step. `each`: the bytes it took, or null when it could not be kept. What is left over comes back. */
  private walk(paths: string[], each: (full: string, size: number) => number | null): string[] {
    const left: string[] = []
    let bytes = 0
    let files = 0
    const one = (full: string, depth: number): void => {
      let st: fs.Stats
      try { st = fs.lstatSync(full) } catch { return }
      if (st.isSymbolicLink()) return
      if (st.isDirectory()) {
        if (depth > 12 || /^(?:node_modules|\.git)$/i.test(path.basename(full))) return
        let names: string[] = []
        try { names = fs.readdirSync(full) } catch { left.push(full); return }
        for (const n of names) {
          if (files >= STEP_FILES || bytes >= STEP_BYTES) { left.push(full); return }
          one(path.join(full, n), depth + 1)
        }
        return
      }
      if (!st.isFile()) return
      if (st.size > KEPT_FILE || files >= STEP_FILES || bytes + st.size > STEP_BYTES || this.level(this.dir) === 'full') { left.push(full); return }
      const n = each(full, st.size)
      if (n === null) { left.push(full); return }
      files++
      bytes += n
    }
    for (const p of new Set(paths.map((x) => path.resolve(x)))) one(p, 0)
    return left
  }

  /** The files `take` would copy now. Nothing is read or written. */
  would(paths: string[]): string[] {
    const out: string[] = []
    this.walk(paths, (full, size) => { out.push(full); return size })
    return out
  }

  /** The files behind these paths, as they are now. How many could not be kept, so that the app can say it. */
  take(chatId: string, paths: string[]): { kept: number; left: string[] } {
    const out = { kept: 0, left: [] as string[] }
    if (!paths.length) return out
    const add: KeptCopy[] = []
    out.left = this.walk(paths, (full, size) => {
      try {
        const data = fs.readFileSync(full)
        const hash = createHash('sha256').update(data).digest('hex')
        // The newest copy of this file is the same: one is enough.
        if (this.list.findLast((k) => k.path === full)?.hash === hash) { out.kept++; return 0 }
        const id = uid('k')
        fs.mkdirSync(this.dir, { recursive: true })
        fs.writeFileSync(this.file(id), data)
        add.push({ id, chatId, path: full, at: Date.now(), bytes: size, hash })
        out.kept++
        return size
      } catch { return null }
    })
    if (add.length) {
      this.list.push(...add)
      if (!this.save()) {
        this.list = this.list.filter((k) => !add.includes(k))
        for (const k of add) { this.gone(k.id); out.left.push(k.path) }
        out.kept -= add.length
      }
    }
    return out
  }

  /** Puts one back where it was. What stands there now is kept first, so this can be undone as well. */
  putBack(id: string): { ok: boolean; error?: string } {
    const k = this.list.find((x) => x.id === id)
    if (!k) return { ok: false, error: 'This copy is not there any more.' }
    try {
      const data = fs.readFileSync(this.file(id))
      if (createHash('sha256').update(data).digest('hex') !== k.hash) return { ok: false, error: 'This copy is damaged, so it was not put back.' }
      if (fs.existsSync(k.path)) {
        if (!fs.lstatSync(k.path).isFile()) return { ok: false, error: 'Something else stands in its place now.' }
        if (this.take(k.chatId, [k.path]).left.length) return { ok: false, error: 'What stands there now could not be kept first, so nothing was changed.' }
      }
      fs.mkdirSync(path.dirname(k.path), { recursive: true })
      const next = `${k.path}.~ensemble-${id}`
      fs.writeFileSync(next, data)
      fs.renameSync(next, k.path)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: `It could not be put back: ${(e as NodeJS.ErrnoException).code || (e as Error).message}` }
    }
  }

  private gone(id: string): boolean {
    try { fs.rmSync(this.file(id), { force: true }); return true } catch { return false }
  }
  private drop(id: string): boolean {
    if (!this.list.some((k) => k.id === id) || !this.gone(id)) return false
    this.list = this.list.filter((k) => k.id !== id)
    this.save()
    return true
  }

  keeper(): Keeper {
    return {
      id: 'kept', what: 'copies of files outside a chat’s folder',
      list: async () => this.list.map((k) => ({ key: k.id, at: this.file(k.id), bytes: k.bytes, used: k.at, until: k.at + SURE, again: 'no' as const, chatId: k.chatId })),
      drop: async (key) => this.ages()(key, SURE) && this.drop(key),
    }
  }

  /** Those past their time. */
  tidy(): void {
    const old = this.ages()
    for (const k of [...this.list]) if (old(k.id, LONG)) this.drop(k.id)
  }
}
