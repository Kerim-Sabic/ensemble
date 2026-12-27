// What is known of a project's tests: how long each file takes, which fail now and then, and which went red when a file
// was changed. One small file in the app's data folder, read when tests are first looked at. It stays on this computer.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const TESTS_FILE = 'project-tests.json'
const PROJECTS = 30, FILES = 3000, KEPT_MS = 90 * 24 * 3600_000
export interface Sometimes { file: string; name: string; times: number; at: number }
interface Known { used: number; ms: Record<string, number>; sometimes: Sometimes[]; went: Record<string, string[]>; /** Runs seen, to say "3 of 20". */ runs: number }
const fresh = (): Known => ({ used: 0, ms: {}, sometimes: [], went: {}, runs: 0 })

export class TestBook {
  private all: Record<string, Known> | null = null
  private timer: NodeJS.Timeout | null = null
  constructor(private readonly dir: string) {}

  private file(): string { return path.join(this.dir, TESTS_FILE) }
  private load(): Record<string, Known> {
    if (this.all) return this.all
    this.all = {}
    try {
      if (fs.statSync(this.file()).size < 4 * 1024 * 1024) {
        const r = JSON.parse(fs.readFileSync(this.file(), 'utf8')) as { v: number; projects: Record<string, Partial<Known>> }
        if (r.v === 1) for (const [id, k] of Object.entries(r.projects)) if (k && typeof k === 'object' && Date.now() - (k.used || 0) < KEPT_MS) this.all[id] = { ...fresh(), ...k }
      }
    } catch { /* none yet, or damaged: start again */ }
    return this.all
  }
  of(dir: string): Known {
    const all = this.load(), id = createHash('sha256').update(process.platform === 'win32' ? path.resolve(dir).toLowerCase() : path.resolve(dir)).digest('hex').slice(0, 24)
    const k = (all[id] ||= fresh())
    k.used = Date.now()
    const ids = Object.keys(all)
    if (ids.length > PROJECTS) delete all[ids.sort((a, b) => all[a]!.used - all[b]!.used)[0]!]
    return k
  }
  took(dir: string, file: string, ms: number): void {
    const k = this.of(dir), had = k.ms[file]
    if (Object.keys(k.ms).length >= FILES && had === undefined) return
    k.ms[file] = Math.round(had === undefined ? ms : had * 0.6 + ms * 0.4)
    k.runs++
    this.save()
  }
  /** It failed with others and passed alone on the same files. */
  sometimes(dir: string, file: string, name: string): Sometimes {
    const k = this.of(dir)
    let s = k.sometimes.find((x) => x.file === file && x.name === name)
    if (!s) { s = { file, name, times: 0, at: 0 }; k.sometimes = [...k.sometimes, s].slice(-200) }
    s.times++
    s.at = Date.now()
    this.save()
    return s
  }
  /** Changing `file` made these red: they go first the next time. */
  went(dir: string, file: string, tests: string[]): void {
    const k = this.of(dir)
    k.went[file] = [...new Set([...tests, ...(k.went[file] || [])])].slice(0, 8)
    const keys = Object.keys(k.went)
    if (keys.length > 500) delete k.went[keys[0]!]
    this.save()
  }
  private save(): void {
    this.timer ??= setTimeout(() => this.flush(), 3000)
    this.timer.unref?.()
  }
  flush(): void {
    if (!this.timer) return
    clearTimeout(this.timer)
    this.timer = null
    try {
      fs.mkdirSync(this.dir, { recursive: true })
      const tmp = `${this.file()}.tmp`
      fs.writeFileSync(tmp, JSON.stringify({ v: 1, projects: this.all }))
      fs.renameSync(tmp, this.file())
    } catch (e) { console.error('[tests]', (e as Error).message) }
  }
  /** "Know my projects" was turned off. */
  forget(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.all = null
    try { fs.rmSync(this.file(), { force: true }) } catch { /* looked at again when it is next read */ }
  }
}
