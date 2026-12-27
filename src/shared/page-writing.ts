// A page while the model still writes it (10.0). Its text arrives with the step's input, long before there is a file: a
// page of forty kilobytes is under way for a minute or two. What is written so far can be drawn all the same, the way a
// browser draws a page that comes over a slow line. This finds the page in the input: the content of a file, or what a
// command puts into one ("cat > index.html <<'E'").

/** Its styles too: they are often written in the same step, and on the disk only when that has run. */
const PAGE = /\.(?:x?html?|css)$/i
export const isStyle = (file: string): boolean => /\.css$/i.test(file)
const PATHS = new Set(['file_path', 'path', 'filePath'])
const CONTENTS = new Set(['content', 'contents', 'file_text'])
/** `cat > "a.html" <<'E'` and `cat <<'E' > a.html`. */
const HERE = [
  /(?:^|[\n;&({])\s*cat\s*>\s*(?:"([^"\n]+)"|'([^'\n]+)'|([^\s"'<>|;&]+))\s*<<-?\s*(["']?)([A-Za-z_]\w*)\4[^\n]*\n/,
  /(?:^|[\n;&({])\s*cat\s*<<-?\s*(["']?)([A-Za-z_]\w*)\1\s*>\s*(?:"([^"\n]+)"|'([^'\n]+)'|([^\s"'<>|;&]+))[^\n]*\n/,
]
/** A command this long without a page in it is looked at from its end only. */
const KEEP = 2_000

export interface PageText { path: string; text: string; /** The first of this page. */ first?: true; /** Nothing more comes. */ end?: true }

export class PageWriting {
  private path = ''
  private held = ''
  private stop = ''
  private out: PageText[] = []
  private on = false

  /** A piece of one of the input's own texts, decoded. */
  hear(key: string, text: string): void {
    if (PATHS.has(key)) this.path += text
    else if (CONTENTS.has(key)) {
      if (!PAGE.test(this.path)) return
      this.add(text)
    } else if (key === 'command') this.command(text)
  }

  private add(text: string): void {
    if (!text && this.on) return
    const last = this.out.at(-1)
    if (this.on && last && !last.end && last.path === this.path) last.text += text
    else this.out.push({ path: this.path, text, ...(this.on ? {} : { first: true as const }) })
    this.on = true
  }

  private command(text: string): void {
    this.held += text
    for (;;) {
      if (!this.stop) {
        const m = HERE[0].exec(this.held)
        const n = HERE[1].exec(this.held)
        const hit = m && (!n || m.index <= n.index) ? { m, to: m[1] || m[2] || m[3], word: m[5] } : n ? { m: n, to: n[3] || n[4] || n[5], word: n[2] } : null
        if (!hit) {
          if (this.held.length > KEEP * 2) this.held = this.held.slice(-KEEP)
          return
        }
        this.held = this.held.slice(hit.m.index + hit.m[0].length)
        this.stop = hit.word
        this.path = PAGE.test(hit.to) && !/[$`~]/.test(hit.to) ? hit.to : ''
        if (this.path) this.add('')
      }
      // The word alone at the end of what is there may still go on ("E" of "Every"): it counts with its line's end.
      const end = new RegExp(`(?:^|\\n)[\\t]*${this.stop}[ \\t]*\\n`).exec(this.held)
      if (!end) {
        // A line that could still become the word waits for the rest of itself.
        const line = this.held.lastIndexOf('\n') + 1
        const wait = this.stop.startsWith(this.held.slice(line).trim()) ? Math.max(0, line - 1) : this.held.length
        if (this.path) this.add(this.held.slice(0, wait))
        this.held = this.held.slice(wait)
        return
      }
      if (this.path) {
        this.add(this.held.slice(0, end.index) + '\n')
        this.close()
      }
      this.held = this.held.slice(end.index + end[0].length - 1)
      this.stop = ''
    }
  }

  private close(): void {
    if (!this.on) return
    this.out.push({ path: this.path, text: '', end: true })
    this.on = false
  }

  /** The step's input is complete. */
  done(): void {
    if (this.stop && this.path) {
      const rest = this.held.replace(new RegExp(`\\n?[\\t]*${this.stop}[ \\t]*$`), '\n')
      if (rest) this.add(rest)
    }
    this.close()
    this.held = this.stop = ''
  }

  /** What came since it was last asked. */
  take(): PageText[] {
    const got = this.out
    this.out = []
    return got
  }
}

/** Enough of the page is there to be looked at: words in its body, not only its styles. */
export function showsAlready(html: string): boolean {
  const body = /<body\b[^>]*>/i.exec(html)
  if (!body) return false
  const seen = html.slice(body.index + body[0].length, body.index + 60_000).replace(/<(script|style|svg|template)\b[\s\S]*?(?:<\/\1>|$)/gi, ' ').replace(/<!--[\s\S]*?(?:-->|$)/g, ' ').replace(/<[^>]*(?:>|$)/g, ' ')
  return seen.replace(/\s+/g, ' ').trim().length >= 60
}

/** The style files beside it that a page asks for in its head. */
export function ownStyles(html: string): string[] {
  const head = html.slice(0, /<body\b/i.exec(html)?.index ?? html.length)
  return [...head.matchAll(/<link\b[^>]*>/gi)].filter(([l]) => /\brel\s*=\s*["']?stylesheet\b/i.test(l)).flatMap(([l]) => {
    const href = (/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(l) || []).slice(1).find(Boolean)?.replace(/[?#].*$/, '')
    return href && !/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href) ? [href] : []
  })
}
