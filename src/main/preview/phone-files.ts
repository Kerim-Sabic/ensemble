// Which files belong to a result: those its own pages, styles, scripts and data name, and those it was seen to load on
// this computer. Everything else in its folder stays unsaid on the phone, even when it is of a kind a page could read.
import fs from 'node:fs'
import path from 'node:path'

/** Sources a file can be named in. */
const TELLS = /\.(x?html?|css|m?js|cjs|json|geojson|webmanifest|svg|xml|md|txt|csv|tsv|vtt|gltf)$/i
const MOST = 4 * 1024 * 1024
/** What a page is dressed with. A script may put its address together from a folder and a number: then the folder counts. */
const DRESS = /\.(png|jpe?g|gif|webp|avif|bmp|ico|svg|woff2?|ttf|otf|mp3|wav|og[agv]|m4[av]|aac|flac|opus|weba|mp4|webm|mov|vtt|glb|gltf|bin)$/i
const SLICE = 256 * 1024

interface Named { stamp: string; files: Map<string, string[]>; folders: Set<string>; pages: string[] }

const plain = (s: string): string => {
  let t = s
  try { t = decodeURIComponent(s) } catch { /* as it is written */ }
  return t.replace(/&amp;/g, '&').replace(/\\/g, '/').replace(/^[a-z]+:\/\/[^/]*/i, '').replace(/^(\.{0,2}\/)+/, '').replace(/\/(\.\/)+/g, '/').toLowerCase()
}
/** The same place, or that place in a folder further down. */
const ends = (at: string, name: string): boolean => at === name || at.endsWith(`/${name}`)

export class Belongs {
  private named = new Map<string, Named>()

  constructor(private root: string, private page: string, private used: () => Iterable<string> = () => []) {}

  /** `at`: a place in the folder, forward slashes. Says nothing about whether it is there. */
  has(at: string): boolean {
    const p = at.toLowerCase()
    if (p === this.page.toLowerCase()) return true
    for (const f of this.used()) if (path.relative(this.root, f).split(path.sep).join('/').toLowerCase() === p) return true
    const parts = p.split('/')
    const last = parts.at(-1)!
    const folder = parts.at(-2) || ''
    const page = /\.x?html?$/.test(last)
    for (const n of this.named.values()) {
      if (n.files.get(last)?.some((x) => ends(p, x))) return true
      if (folder && n.folders.has(folder) && (DRESS.test(last) || last === 'index.html')) return true
      if (page && n.pages.some((x) => ends(p, `${x}.html`) || ends(p, `${x.replace(/\/$/, '')}/index.html`))) return true
    }
    return false
  }

  /** Reads what a file names, before the phone can ask for it. In slices: a long script is not to hold the app up. */
  async read(file: string): Promise<void> {
    if (!TELLS.test(file)) return
    try {
      const st = await fs.promises.stat(file)
      const stamp = `${st.mtimeMs}|${st.size}`
      if (this.named.get(file)?.stamp === stamp || st.size > MOST) return
      const text = await fs.promises.readFile(file, 'utf8')
      const n: Named = { stamp, files: new Map(), folders: new Set(), pages: [] }
      const add = (raw: string): void => {
        const name = plain(raw.replace(/[?#].*$/, ''))
        const last = name.split('/').at(-1)!
        if (!last || name.length > 400) return
        const list = n.files.get(last)
        if (!list) n.files.set(last, [name])
        else if (list.length < 200 && !list.includes(name)) list.push(name)
      }
      for (let i = 0; i < text.length; i += SLICE) {
        // A little of the slice before it, so that no name is cut in two.
        const part = text.slice(Math.max(0, i - 400), i + SLICE)
        for (const m of part.matchAll(/[^\s"'`()<>{}|^,;=\\]+\.[a-z0-9]{1,11}(?![a-z0-9])/gi)) add(m[0])
        // Names with spaces in them stand in quotes.
        for (const m of part.matchAll(/["'(]([^"'()<>\n]{1,300}\.[a-z0-9]{1,11})(?:[?#][^"'()\n]{0,200})?["')]/gi)) if (m[1].includes(' ')) add(m[1])
        // `img/${n}.png`, 'img/' + n, "img/": an address that is put together, or a folder as such. Not one that is whole.
        for (const m of part.matchAll(/([\w.%@-]{1,80})\/(?:[\w.-]{0,40}(?:\$\{|["'`]\s*\+)|["'`])/g)) n.folders.add(plain(m[1]))
        for (const m of part.matchAll(/\bhref\s*=\s*["']?([^"'\s>?#]{1,300})/gi)) if (!/\.[a-z0-9]{1,11}$/i.test(m[1])) { const p = plain(m[1]); if (p) n.pages.push(p) }
        if (i + SLICE < text.length) await new Promise((r) => setImmediate(r))
      }
      if (this.named.size > 2_000) this.named.clear()
      this.named.set(file, n)
    } catch {
      /* gone meanwhile */
    }
  }
}
