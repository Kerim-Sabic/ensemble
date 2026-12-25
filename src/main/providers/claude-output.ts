import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { liveTail } from '@shared/live'

// What a command of a Claude agent prints while it runs.
//
// The agent program passes a command's output on only when the command has ended. While it runs, the program keeps
// the output in a file of its own temp folder: <temp>/claude/<project>/<session>/tasks/<id>.output. This follows
// that file, read only, so the live view shows the terminal as it goes. It is best effort by design: with no such
// file (another version, another place) the view shows the command and how long it runs, as before, and the row
// still gets the real output from the program itself at the end.

const READ_BYTES = 24_000
/** A command that ends within this is over before anyone could have read it. */
const FIRST_LOOK_MS = 450

const CODES = /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]|[\u0000-\u0007\u000b\u000c\u000e-\u001a\u001c-\u001f]/g

/** Terminal text as it reads on a screen: without colour codes, and a line that was written over shows what it says last. */
export function screenText(raw: string): string {
  const text = raw.replace(CODES, '').replace(/\r\n/g, '\n')
  if (!/[\r\x08]/.test(text)) return text
  return text
    .split('\n')
    .map((line) => {
      const kept = line.endsWith('\r') ? line.slice(0, -1) : line
      return kept.slice(kept.lastIndexOf('\r') + 1).replace(/[^\x08]\x08/g, '').replace(/\x08/g, '')
    })
    .join('\n')
}

/** The folders the program may keep its temp files in, most likely first. */
export function tempRoots(env: Record<string, string | undefined> = process.env): string[] {
  const own = env.CLAUDE_CODE_TMPDIR
  const uid = typeof process.getuid === 'function' ? process.getuid() : null
  const roots = [own, os.tmpdir(), uid === null ? undefined : '/tmp'].filter((x): x is string => !!x)
  return [...new Set(roots.map((r) => path.join(r, uid === null ? 'claude' : `claude-${uid}`)))]
}

interface Step {
  id: string
  /** From when its file can be there: the moment it had its input, or the one before it ended. */
  from: number
  file?: string
  size: number
  shown?: string
}

export class CommandOutput {
  private steps: Step[] = []
  private timer: ReturnType<typeof setTimeout> | null = null
  private dir: string | null = null
  private dirOf = ''
  private looks = 0
  private busy = false
  private closed = false

  constructor(
    private session: () => string | null,
    private show: (id: string, text: string) => void,
    private roots: string[] = tempRoots(),
  ) {}

  /** A command has all of its input: it runs now, or after the ones before it. */
  start(id: string): void {
    if (this.closed || this.steps.some((s) => s.id === id)) return
    this.steps.push({ id, from: Date.now(), size: 0 })
    this.arm(FIRST_LOOK_MS)
  }

  /** The program itself says which file is this step's. */
  known(id: string, task: string): void {
    const s = this.steps.find((x) => x.id === id)
    const file = `${task}.output`
    if (!s || s.file === file || !/^[\w-]{3,40}$/.test(task)) return
    // What the program says beats what was worked out from the time.
    Object.assign(s, { file, size: 0, shown: undefined })
  }

  end(id: string): void {
    const i = this.steps.findIndex((s) => s.id === id)
    if (i < 0) return
    this.steps.splice(i, 1)
    if (this.steps.length) {
      // Commands sent together run one after the other: the next one starts now.
      if (i === 0 && !this.steps[0].file) this.steps[0].from = Date.now()
    } else this.rest()
  }

  /** Nothing is running any more. */
  rest(): void {
    this.steps = []
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  close(): void {
    this.closed = true
    this.rest()
  }

  private arm(ms: number): void {
    if (this.timer || this.closed) return
    this.timer = setTimeout(() => {
      this.timer = null
      void this.look()
    }, ms)
    this.timer.unref?.()
  }

  private async look(): Promise<void> {
    if (this.busy || this.closed || !this.steps.length) return
    this.busy = true
    try {
      const dir = await this.folder()
      if (dir) {
        const first = this.steps[0]
        if (first && !first.file) first.file = await this.find(dir, first)
        for (const s of [...this.steps]) if (s.file) await this.read(dir, s)
      }
    } catch {
      /* best effort: the row gets the real output at the end */
    }
    this.busy = false
    const first = this.steps[0]
    if (!first) return
    const ran = Date.now() - first.from
    this.arm(ran < 30_000 ? 300 : ran < 300_000 ? 700 : 1500)
  }

  private async folder(): Promise<string | null> {
    const session = this.session()
    if (!session || !/^[\w-]{8,64}$/.test(session)) return null
    if (this.dirOf === session && this.dir) return this.dir
    if (this.dirOf !== session) {
      this.dirOf = session
      this.dir = null
      this.looks = 0
    }
    // Not there after a good many looks: this version keeps it somewhere else.
    if (this.looks++ > 40) return null
    for (const root of this.roots) {
      const projects = await fs.promises.readdir(root).catch(() => [] as string[])
      for (const p of projects) {
        const dir = path.join(root, p, session, 'tasks')
        if (await fs.promises.stat(dir).then((st) => st.isDirectory(), () => false)) return (this.dir = dir)
      }
    }
    return null
  }

  /** The file that came up when this step started, and that something was written to. */
  private async find(dir: string, step: Step): Promise<string | undefined> {
    const taken = new Set(this.steps.map((s) => s.file))
    let best: { name: string; born: number } | undefined
    for (const name of await fs.promises.readdir(dir)) {
      if (!name.endsWith('.output') || taken.has(name)) continue
      const st = await fs.promises.lstat(path.join(dir, name)).catch(() => null)
      if (!st?.isFile() || !st.size || st.birthtimeMs < step.from - 400) continue
      if (!best || st.birthtimeMs < best.born) best = { name, born: st.birthtimeMs }
    }
    return best?.name
  }

  private async read(dir: string, step: Step): Promise<void> {
    const f = await fs.promises.open(path.join(dir, step.file!), 'r').catch(() => null)
    if (!f) return
    try {
      const { size } = await f.stat()
      if (size === step.size) return
      const from = Math.max(0, size - READ_BYTES)
      const buf = Buffer.alloc(size - from)
      const { bytesRead } = await f.read(buf, 0, buf.length, from)
      step.size = size
      let raw = buf.toString('utf8', 0, bytesRead)
      // The first line of a long output is most likely cut in the middle.
      if (from) raw = raw.slice(raw.indexOf('\n') + 1)
      const text = liveTail(screenText(raw))
      // It may have ended while the file was being read.
      if (text === step.shown || !text.trim() || !this.steps.includes(step)) return
      step.shown = text
      this.show(step.id, text)
    } finally {
      await f.close().catch(() => {})
    }
  }
}
