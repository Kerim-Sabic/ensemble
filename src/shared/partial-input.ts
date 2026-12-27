import { LIVE_CHARS, liveTail, type StepLive } from './live'

// A step's input arrives as JSON in small pieces while the model writes it. This reads it as it comes, so the live
// view can show the code, the command or the brief while it is still being written. Every character is looked at
// once and only the end of a long text is kept, so a file of a megabyte costs no more to follow than a short one.

/** One text of the input as far as it is written: its end, and how many lines it has in all. */
class Grow {
  private tail = ''
  private breaks = 0
  private last = ''
  chars = 0

  add(s: string): void {
    if (!s) return
    this.chars += s.length
    for (let i = s.indexOf('\n'); i >= 0; i = s.indexOf('\n', i + 1)) this.breaks++
    this.last = s[s.length - 1]
    this.tail += s
    if (this.tail.length > LIVE_CHARS * 3) this.tail = this.tail.slice(-LIVE_CHARS * 2)
  }

  get lines(): number {
    return this.chars ? this.breaks + (this.last === '\n' ? 0 : 1) : 0
  }

  get text(): string {
    const cut = liveTail(this.tail)
    // Half of a character that takes two units shows as a box: it goes.
    const c = cut.charCodeAt(0)
    return c >= 0xdc00 && c <= 0xdfff ? cut.slice(1) : cut
  }
}

const ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '', b: '', f: '' }
const PATHS = ['file_path', 'notebook_path', 'path', 'filePath']
const OLD = new Set(['old_string', 'oldText', 'old_str'])
const NEW = new Set(['new_string', 'newText', 'new_str', 'new_source'])
/** What the model says in a step that is not a file: the first of these that is there. */
const WORDS = ['command', 'script', 'code', 'cmd', 'prompt', 'brief', 'question', 'message', 'text', 'body', 'content', 'query', 'goal']
const WRITES = /(^|_)(write|create|save|overwrite)(_|$)|^Write$/i
const EDITS = /(^|_)(edit|update|replace|str_replace)(_|$)|Edit$/i

export class PartialInput {
  private stack: { list: boolean; key: string }[] = []
  private wantKey = false
  private inText: 'key' | 'value' | null = null
  private escaped: 0 | 1 | 2 = 0
  private hex = ''
  private key = ''
  private sink: Grow | null = null
  private top = new Map<string, Grow>()
  /** The change being written, of an input that holds a list of them, and the lines of those before it. */
  private change: { old: Grow; next: Grow } | null = null
  private before = { old: 0, next: 0 }

  /** `hear`: the input's own texts as they come, piece by piece, by their name. */
  constructor(private name: string, private hear?: (key: string, text: string) => void) {}

  push(chunk: string): void {
    for (let i = 0; i < chunk.length; ) {
      if (!this.inText) {
        this.mark(chunk[i++])
      } else if (this.escaped === 1) {
        const c = chunk[i++]
        this.escaped = c === 'u' ? 2 : 0
        this.hex = ''
        if (c !== 'u') this.put(ESCAPES[c] ?? c)
      } else if (this.escaped === 2) {
        this.hex += chunk[i++]
        if (this.hex.length === 4) {
          const n = parseInt(this.hex, 16)
          this.escaped = 0
          if (n >= 32 || n === 9 || n === 10) this.put(String.fromCharCode(n))
        }
      } else {
        let j = i
        for (let c = chunk.charCodeAt(j); j < chunk.length && c !== 34 && c !== 92; c = chunk.charCodeAt(j)) j++
        if (j > i) this.put(chunk.slice(i, j))
        if (j < chunk.length) {
          if (chunk.charCodeAt(j) === 92) this.escaped = 1
          else this.close()
          j++
        }
        i = j
      }
    }
  }

  private mark(c: string): void {
    const at = this.stack[this.stack.length - 1]
    if (c === '"') {
      this.inText = this.wantKey ? 'key' : 'value'
      this.key = ''
      this.sink = this.inText === 'value' ? this.sinkFor() : null
    } else if (c === '{') {
      // One more change in a list of them.
      if (this.stack.length === 2 && at?.list) {
        if (this.change) this.before = { old: this.before.old + this.change.old.lines, next: this.before.next + this.change.next.lines }
        this.change = { old: new Grow(), next: new Grow() }
      }
      this.stack.push({ list: false, key: '' })
      this.wantKey = true
    } else if (c === '[') {
      this.stack.push({ list: true, key: '' })
      this.wantKey = false
    } else if (c === '}' || c === ']') {
      this.stack.pop()
      this.wantKey = false
    } else if (c === ',') this.wantKey = !!at && !at.list
    else if (c === ':') this.wantKey = false
  }

  private sinkFor(): Grow | null {
    const at = this.stack[this.stack.length - 1]
    if (!at || at.list) return null
    if (this.stack.length === 1) {
      let g = this.top.get(at.key)
      if (!g && this.top.size < 64) this.top.set(at.key, (g = new Grow()))
      return g || null
    }
    if (this.stack.length === 3 && this.change) return OLD.has(at.key) ? this.change.old : NEW.has(at.key) ? this.change.next : null
    return null
  }

  private put(s: string): void {
    if (this.inText === 'key') this.key += s
    else {
      this.sink?.add(s)
      if (this.hear && this.stack.length === 1 && !this.stack[0].list) this.hear(this.stack[0].key, s)
    }
  }

  private close(): void {
    if (this.inText === 'key') this.stack[this.stack.length - 1].key = this.key
    this.inText = null
    this.sink = null
  }

  /** What there is to show so far, or null while there is nothing worth showing. */
  live(): StepLive | null {
    const of = (names: Iterable<string>): Grow | undefined => {
      for (const n of names) {
        const g = this.top.get(n)
        if (g?.chars) return g
      }
      return undefined
    }
    const path = of(PATHS)?.text
    const old = this.change?.old || of(OLD)
    const next = this.change?.next || of(NEW)
    if (EDITS.test(this.name) && (old || next)) {
      return {
        kind: 'file',
        path,
        change: 'edit',
        text: next?.text || '',
        lines: this.before.next + (next?.lines || 0),
        old: old?.text || undefined,
        oldLines: this.before.old + (old?.lines || 0) || undefined,
      }
    }
    if (WRITES.test(this.name) && path) {
      const g = of(['content', 'contents', 'body', 'text', 'data'])
      return { kind: 'file', path, change: 'write', text: g?.text || '', lines: g?.lines || 0 }
    }
    const words = of(WORDS)
    const title = of(['title', 'description'])?.text
    const to = of(['to', 'name'])?.text
    return words || title ? { kind: 'input', text: words?.text || '', ...(title ? { title } : {}), ...(to ? { to } : {}) } : null
  }
}
