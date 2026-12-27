// The computer's own text recognition as one lasting helper process: a page goes in, its words come out with their places.
// It is started with the first picture, reads one after another at low priority, goes after a moment of rest, and ends by
// itself when this thread does, because its input ends then.
import { spawn, type ChildProcess } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { MAC } from './mac'
import { join, straight, type Word } from './rows'
import { WINDOWS } from './windows'

/** away: it lies in the cloud and would have to be fetched first. none: this computer has no text recognition. */
export type NoWords = 'away' | 'large' | 'locked' | 'kind' | 'broken' | 'none'
export interface Seen { w: number; h: number; words: Word[]; no?: undefined }
interface Said { id: number; w?: number; h?: number; full?: number; angle?: number; corners?: 1; words?: string; jpg?: string; no?: NoWords; why?: string }

const START_MS = 30_000, PAGE_MS = 40_000, REST_MS = 25_000
const FALLS = 3
/** The longer side of the first look, and how much a small picture may be blown up for it. */
const LONG = 3000, UP = 2
/** The height of a word the recognition reads best, and from where on a second look at that size is worth it. */
const BEST = 27, TOO_LOW = 15, TOO_HIGH = 44

function command(): { file: string; args: string[] } | null {
  if (process.platform === 'win32') return { file: path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', WINDOWS] }
  if (process.platform === 'darwin') return { file: '/usr/bin/osascript', args: ['-l', 'JavaScript', '-e', MAC] }
  return null
}
/** What a system program needs, and nothing an agent or a key put there. */
const env = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(?:SystemRoot|windir|SystemDrive|ComSpec|PATH|PATHEXT|PSModulePath|TEMP|TMP|TMPDIR|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMDATA|ProgramFiles.*|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE|OS|USER|LANG|__CF_USER_TEXT_ENCODING)$/i.test(k)))

export class Eyes {
  private child: ChildProcess | null = null
  private ready: Promise<boolean> | null = null
  private waits = new Map<number, (a: Said) => void>()
  private next = 1
  private falls = 0
  private rest?: NodeJS.Timeout
  private closed = false
  /** The languages this computer reads, once it has been asked. */
  langs: string[] = []
  use = ''

  constructor(private o: { command?: typeof command; pageMs?: number; restMs?: number } = {}) {}

  get able(): boolean { return !this.closed && this.falls < FALLS && !!(this.o.command ?? command)() }
  get pid(): number | undefined { return this.child?.pid }

  /** Whether there is a recognition here at all. */
  async open(): Promise<boolean> { return this.able && await (this.ready ??= this.start()) }

  private start(): Promise<boolean> {
    const c = (this.o.command ?? command)()
    if (!c) return Promise.resolve(false)
    return new Promise((done) => {
      let p: ChildProcess
      try { p = spawn(c.file, c.args, { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: env() }) } catch { this.falls = FALLS; return done(false) }
      this.child = p
      const late = setTimeout(() => p.kill(), START_MS)
      let held = ''
      const gone = (): void => {
        clearTimeout(late)
        done(false)
        if (this.child !== p) return
        this.child = null
        this.ready = null
        this.falls++
        for (const [id, x] of [...this.waits]) x({ id, no: 'broken' })
      }
      p.on('error', gone)
      p.on('exit', gone)
      p.stdin!.on('error', () => undefined)
      p.stdout!.setEncoding('utf8')
      p.stdout!.on('data', (d: string) => {
        held += d
        for (let i; (i = held.indexOf('\n')) >= 0; held = held.slice(i + 1)) {
          let a: Said & { ready?: 1; langs?: string; use?: string }
          try { a = JSON.parse(held.slice(0, i)) } catch { continue }
          if (!a.ready) { this.waits.get(a.id)?.(a); continue }
          clearTimeout(late)
          this.langs = (a.langs || '').split(' ').filter(Boolean)
          this.use = a.use || ''
          if (!this.use) { this.falls = FALLS; this.let() } else try { os.setPriority(p.pid!, os.constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* it reads all the same */ }
          done(!!this.use)
        }
      })
    })
  }

  private async ask(q: { f: string; page?: number; max: number; up: number; turn?: number; lang?: string; jpg?: 1 }): Promise<Said> {
    // The rest is over before the start: it must not end a helper that is only just coming.
    clearTimeout(this.rest)
    if (!(await this.open()) || !this.child) return { id: 0, no: this.able ? 'broken' : 'none' }
    clearTimeout(this.rest)
    const id = this.next++, p = this.child
    // Plain letters only: what the console makes of others depends on the computer.
    p.stdin!.write(`${JSON.stringify({ id, ...q }).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}\n`)
    return new Promise((done) => {
      const timer = setTimeout(() => { end({ id, no: 'broken' }); p.kill() }, this.o.pageMs ?? PAGE_MS)
      const end = (a: Said): void => {
        if (!this.waits.delete(id)) return
        clearTimeout(timer)
        if (!a.no) this.falls = 0
        if (!this.waits.size) { this.rest = setTimeout(() => this.let(), this.o.restMs ?? REST_MS); this.rest.unref() }
        done(a)
      }
      this.waits.set(id, end)
    })
  }

  /** The words of a picture, or of one page of a PDF, from 1. */
  async read(f: string, page?: number, lang?: string): Promise<Seen | { no: NoWords }> {
    const at = { f, ...(page ? { page } : {}), ...(lang ? { lang } : {}) }
    const one = await this.ask({ ...at, max: LONG, up: UP })
    if (one.no) return { no: one.no }
    let words = wordsOf(one)
    // A page that lies on its side gives scraps at best.
    if (words.length && scraps(words)) {
      for (const turn of [90, 270, 180]) {
        const a = await this.ask({ ...at, max: 1600, up: UP, turn })
        const w = a.no ? [] : wordsOf(a)
        if (w.length > 5 && !scraps(w) && letters(w) > letters(words) * 1.5) {
          const b = await this.ask({ ...at, max: LONG, up: UP, turn })
          words = back(b.no ? w : wordsOf(b), turn)
          return { w: one.w!, h: one.h!, words: straight(words, one.w!, one.h!) }
        }
      }
    }
    if (words.length && !one.corners) {
      const tall = words.map((w) => height(w, one.w!, one.h!)).sort((a, b) => a - b)
      const mid = tall[tall.length >> 1], long = Math.max(one.w!, one.h!)
      if (mid > TOO_HIGH || mid < TOO_LOW) {
        const two = await this.ask({ ...at, max: Math.round(Math.min(6000, Math.max(700, (long * BEST) / mid))), up: 4 })
        if (!two.no) words = join(words, wordsOf(two), one.w!, one.h!)
      }
    }
    return { w: one.w!, h: one.h!, words: straight(words, one.w!, one.h!) }
  }

  /** A picture the window cannot draw itself, as a JPEG. */
  async picture(f: string): Promise<Buffer | null> {
    const a = await this.ask({ f, max: 2600, up: 1, jpg: 1 })
    return a.jpg ? Buffer.from(a.jpg, 'base64') : null
  }

  /** The helper is let go; the next picture starts a new one. */
  private let(): void {
    clearTimeout(this.rest)
    const p = this.child
    this.child = null
    this.ready = null
    if (!p) return
    p.stdin?.end()
    setTimeout(() => { if (p.exitCode === null) p.kill() }, 4000).unref()
  }

  close(): void { this.closed = true; const p = this.child; this.let(); p?.kill() }
}

export const height = (w: Word, W: number, H: number): number => Math.hypot((w.q[6] - w.q[0]) * W, (w.q[7] - w.q[1]) * H)
const letters = (l: Word[]): number => l.reduce((n, w) => n + (w.t.match(/\p{L}{2,}/gu)?.join('').length || 0), 0)
/** Hardly a word among them that is one. */
const scraps = (l: Word[]): boolean => l.length < 4 || l.filter((w) => /\p{L}{3,}|\d{2,}/u.test(w.t)).length < l.length * 0.35

/** Turned back to how the picture lies: it was read a quarter, half or three quarters round. */
function back(l: Word[], turn: number): Word[] {
  const one = (x: number, y: number): [number, number] => (turn === 90 ? [y, 1 - x] : turn === 180 ? [1 - x, 1 - y] : [1 - y, x])
  return l.map((w) => ({ ...w, q: [0, 2, 4, 6].flatMap((i) => one(w.q[i], w.q[i + 1])) }))
}

/** The noughts of an amount are often read as letters: "46.OO". Which sign stood before it cannot be told again (a £ is read as E, or as 2). */
export const noughts = (t: string): string => t.replace(/^(\D?)(\d[\dOoØø]*(?:[.,][\dOoØø]{2,3})+)(?=[.,;:)]*$)/, (_, sign: string, n: string) => sign + n.replace(/[OoØø]/g, '0'))

/** What the helper said, as words with the corners they have in the picture, in shares of it. */
export function wordsOf(a: Said): Word[] {
  const W = a.w!, H = a.h!, t = ((a.angle || 0) * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t)
  return (a.words || '').split('\n').flatMap((l) => {
    const x = l.split('\t')
    if (a.corners) return x.length > 9 ? [{ l: Number(x[0]), q: x.slice(1, 9).map(Number), t: noughts(x.slice(9).join(' ')) }] : []
    if (x.length < 6) return []
    // Windows gives places on the page as it would lie straight: turned round the middle of the picture by its lean.
    const [n, X, Y, w, h] = x.map(Number)
    const at = (px: number, py: number): number[] => [(W / 2 + (px - W / 2) * c - (py - H / 2) * s) / W, (H / 2 + (px - W / 2) * s + (py - H / 2) * c) / H]
    return [{ l: n, q: [...at(X, Y), ...at(X + w, Y), ...at(X + w, Y + h), ...at(X, Y + h)], t: noughts(x.slice(5).join(' ')) }]
  })
}
