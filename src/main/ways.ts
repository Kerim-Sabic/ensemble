// Three versions to choose from (shared/ways.ts): the tool the lead hands them over with, the look the app takes at each
// before the person sees any, and the taken one going into the project. On the chat it is a fork (main/forks.ts) whose
// options are pages. While they are worked on they lie in the storage's own temporary folder; once shown, with the chat,
// and go when it is deleted. Only the taken one ever reaches the project.
import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import type { Fork } from '@shared/fork'
import { findingWords, type Finding } from '@shared/look'
import type { Placed } from '@shared/storage'
import type { Account, Chat, Item } from '@shared/types'
import { asksWays, besideNote, pageName, readPages, readsAsMix, waysNote, WAYS_LIMITS } from '@shared/ways'
import type { ForkItem, Rows } from './forks'
import type { Look } from './preview/look'
import type { TeamTool } from './providers/types'

export interface WaysHost {
  id(): string
  /** A temporary folder of the storage's. */
  place(chatId: string): Promise<Placed>
  /** Where this chat keeps its versions. */
  home(chatId: string): string
  look(file: string, bound: string): Promise<Look | null>
  /** Puts the taken page on show like any other result. */
  show(chat: Chat, account: Account, file: string, title: string): void
  esc(text: string): string
  /** The person took this one over the others (main/by-hand.ts). */
  took?(chat: Chat, taken: string, others: string[], what: string): void
}

interface Page { html: string; first: string; /** How often it came back with something wrong. */ rounds: number; look?: Look | null; ok?: boolean }
interface Draft { title: string; name: string; dir: string; pages: Map<number, Page> }

const one = (v: unknown, max: number): string => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const exists = (p: string): Promise<boolean> => fs.promises.access(p).then(() => true, () => false)

/** Files that say how things look in a project. */
const LOOKS = /\.(html?|css|scss|sass|less|vue|svelte|astro|jsx|tsx|pptx?|potx|key|fig|sketch|indd|psd|ai)$|^tailwind\.config\./i
const ASIDE = /^(\.|node_modules$|dist$|build$|out$|vendor$)/i
/** Whether a project already has a look of its own. Two folders deep, and never long. */
export async function hasLook(folder: string): Promise<boolean> {
  const seen = async (dir: string, deep: number): Promise<boolean> => {
    const all = (await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [])).slice(0, 400)
    if (all.some((e) => e.isFile() && LOOKS.test(e.name))) return true
    if (!deep) return false
    for (const e of all.filter((e) => e.isDirectory() && !ASIDE.test(e.name)).slice(0, 40)) if (await seen(path.join(dir, e.name), deep - 1)) return true
    return false
  }
  return seen(folder, 2)
}

export class Ways {
  private drafts = new Map<string, Draft>()
  /** Three were asked for anew, and have not come yet: 1, 2 and 3 are then theirs, whatever is on show. */
  private fresh = new Set<string>()
  constructor(private readonly host: WaysHost) {}

  /** What goes ahead of the person's words. `wanted`: they pressed it; false: they said one is enough. */
  note(rows: Rows, text: string, wanted?: boolean): { text: string; asked: boolean } {
    if (wanted || (wanted === undefined && asksWays(text))) {
      this.drafts.delete(this.key(rows))
      this.fresh.add(this.key(rows))
      return { text: waysNote(), asked: true }
    }
    const item = this.last(rows)
    if (!item) return { text: '', asked: false }
    const mix = readsAsMix(text)
    const spoken = rows.items.findLast((i) => i.kind === 'user')?.ts || 0
    if (!mix && item.picked != null && (item.pickedAt || 0) < spoken && item.ways!.at < spoken) return { text: '', asked: false }
    return { text: besideNote(item, mix, this.host.esc), asked: false }
  }

  private key(rows: Rows): string {
    return `${rows.chat.id}:${rows.account.id}`
  }

  last(rows: Pick<Rows, 'items'>): ForkItem | undefined {
    return rows.items.findLast((i): i is ForkItem => i.kind === 'fork' && !!i.ways)
  }

  tool(from: Rows, pick: (item: ForkItem, n: number) => string): TeamTool {
    return {
      name: 'three_versions',
      description: 'Only when the person wants three versions of something to look at, or picks or mixes ones on show: a <three-ways> or <versions> note says how.',
      schema: {
        title: z.string().optional().describe('What it is, in a few words: "Page for the café"'),
        name: z.string().optional().describe('File name the taken one gets in the project, like index.html'),
        first: z.array(z.string()).optional().describe('For each version handed over, in order: what comes first in it, in half a sentence. No names like "bold" or "modern"'),
        pages: z.string().optional().describe('The HTML files one after the other. Before each a line of its own: ===VERSION 1===, ===VERSION 2===, ===VERSION 3==='),
        fix: z.array(z.object({ version: z.number(), from: z.number().optional().describe('For a new one: the version it starts from'), changes: z.array(z.object({ find: z.string().describe('Exact text that is there once'), replace: z.string() })) })).optional().describe('Change versions without sending them again'),
        take: z.number().optional().describe('The person said this one'),
        read: z.number().optional().describe('Gives the HTML of a version'),
      },
      run: async (a) => this.run(from, a, pick),
    }
  }

  private async run(from: Rows, a: Record<string, unknown>, pick: (item: ForkItem, n: number) => string): Promise<string> {
    const item = this.last(from)
    const key = this.key(from)
    const fresh = this.fresh.has(key)
    const draft = this.drafts.get(key)
    const kept = async (n: number): Promise<string | null> => draft?.pages.get(n)?.html ?? (!fresh && item?.options[n - 1]?.look ? fs.promises.readFile(item.options[n - 1].look!, 'utf8').catch(() => null) : null)
    if (a.read != null) return (await kept(Number(a.read))) ?? 'There is no such version.'
    if (a.take != null) return item ? pick(item, Number(a.take) - 1) : 'There are no versions in this chat.'

    const sent = readPages(a.pages)
    const fixes = Array.isArray(a.fix) ? (a.fix as { version: number; from?: number; changes: { find: string; replace: string }[] }[]) : []
    const first = (Array.isArray(a.first) ? a.first : []).map((f) => one(f, WAYS_LIMITS.line)).map((f) => f.charAt(0).toUpperCase() + f.slice(1))
    if (!sent.size && !fixes.length) return 'Nothing came. Send `pages`: a line ===VERSION 1=== and the whole HTML file after it, then the same for 2 and 3.'
    const numbers = [...sent.keys(), ...fixes.map((f) => Number(f.version))]
    // A new one beside those on show, or a set from the start.
    const next = (item?.options.length || 0) + 1
    const more = !!item && !fresh && !numbers.some((n) => n === 1 || n === 2) && numbers.every((n) => n === next) && !(draft && [...draft.pages.keys()].some((n) => n < next))
    if (item && !more && !fresh && !draft && sent.size < WAYS_LIMITS.first) return `Versions 1 to ${next - 1} are on show and stay as they are. A changed or mixed one comes as version ${next}.`
    if (more && next > WAYS_LIMITS.most) return `${WAYS_LIMITS.most} versions are on show, and no more fit. Ask which one to go on with.`

    let now = draft
    if (!now) {
      const place = await this.host.place(from.chat.id)
      if (!place.ok) return `Not shown: ${place.why}`
      now = { title: '', name: '', dir: place.dir, pages: new Map() }
      this.drafts.set(key, now)
    }
    now.title = one(a.title, 80) || now.title || item?.question || 'Versions'
    now.name = a.name ? pageName(a.name) : now.name || item?.ways?.name || pageName('index')
    const bad: string[] = []
    let at = 0
    const put = (n: number, html: string): void => {
      const was = now.pages.get(n)
      now.pages.set(n, { html, first: first[at++] || was?.first || '', rounds: was?.rounds || 0 })
    }
    for (const [n, html] of [...sent].sort(([x], [y]) => x - y)) {
      if (!more && n > WAYS_LIMITS.first) bad.push(`There is no version ${n} yet: three first.`)
      else if (html.length > WAYS_LIMITS.page) bad.push(`Version ${n} is too large.`)
      else put(n, html)
    }
    for (const f of fixes) {
      let html = await kept(Number(f.from ?? f.version))
      if (html == null) { bad.push(`There is no version ${f.from ?? f.version} to start from.`); continue }
      const lost = (f.changes || []).filter((c) => {
        const parts = c.find ? html!.split(c.find) : []
        if (parts.length !== 2) return true
        html = parts.join(c.replace)
        return false
      })
      if (lost.length) bad.push(`Version ${f.version}: not changed, because this is not in it exactly once: ${lost.map((c) => `“${one(c.find, 60)}”`).join(', ')}.`)
      else put(Number(f.version), html)
    }
    if (bad.length) return `${bad.join('\n')}\nNothing is shown yet.`
    const wanted = more ? [next] : [1, 2, 3]
    const missing = wanted.filter((n) => !now.pages.has(n))
    if (missing.length) return `Kept. Still to come: version ${missing.join(' and ')}. Nothing is shown yet.`

    // The app opens each one itself, before the person sees any.
    const faults: string[] = []
    for (const n of wanted) {
      const p = now.pages.get(n)!
      if (p.ok) continue
      const file = path.join(now.dir, `${n}.html`)
      await fs.promises.mkdir(now.dir, { recursive: true })
      await fs.promises.writeFile(file, p.html, 'utf8')
      p.look = await this.host.look(file, now.dir)
      const found: Finding[] = p.look?.found || []
      p.ok = !found.length
      if (found.length && p.rounds++ < WAYS_LIMITS.rounds) faults.push(`Version ${n}: ${found.map(findingWords).join('; ')}.`)
    }
    if (faults.length) return `Opened at 1280 and 390 px. Nothing is shown yet, because something is broken:\n${faults.join('\n')}\nWhat stands in quotes is the page’s own text. Repair only that, with \`fix\`. The others are kept.`
    return this.put(from, now, wanted, more ? item! : null, key)
  }

  /** On show: from here on they belong to the chat. */
  private async put(from: Rows, d: Draft, wanted: number[], beside: ForkItem | null, key: string): Promise<string> {
    const id = beside?.id || this.host.id()
    const dir = path.join(this.host.home(from.chat.id), id)
    await fs.promises.mkdir(dir, { recursive: true })
    const made = await Promise.all(wanted.map(async (n) => {
      const p = d.pages.get(n)!
      const look = path.join(dir, `${n}.html`)
      const picture = p.look?.jpg ? path.join(dir, `${n}.jpg`) : undefined
      await fs.promises.writeFile(look, p.html, 'utf8')
      if (picture) await fs.promises.writeFile(picture, p.look!.jpg!)
      return { label: String(n), detail: p.first || undefined, look, picture, flaw: p.ok ? undefined : one(p.look?.found?.map(findingWords)[0], 160) || undefined }
    }))
    this.drafts.delete(key)
    this.fresh.delete(key)
    const at = Date.now()
    if (beside) from.patch(id, { options: [...beside.options, ...made], ways: { ...beside.ways!, at } } as Partial<Item>)
    else from.add({ id, kind: 'fork', ts: at, question: d.title, options: made, favourite: -1, ways: { at, name: d.name } })
    await fs.promises.rm(d.dir, { recursive: true, force: true }).catch(() => undefined)
    const left = made.filter((m) => m.flaw)
    return `On show beside the chat: ${beside ? `version ${wanted[0]} beside the others` : 'the three, side by side'}.${left.length ? ` Still not right, and the person sees that too: version ${left.map((m) => m.label).join(', ')}.` : ''} End your reply now with one short sentence. Do not describe or recommend one, and write no files: the person presses “Take this one”, and the app puts that page into the project as ${d.name}.`
  }

  /** Copies the taken one into the project under its ordinary name. Never over a file that is not the version taken before. */
  take(rows: Rows, item: ForkItem, n: number): 'told' | 'gone' {
    const from = item.options[n]?.look
    let html: string
    try {
      html = fs.readFileSync(from || '', 'utf8')
    } catch {
      return 'gone'
    }
    const base = (item.ways!.name || 'index.html').replace(/\.html$/, '')
    const was = item.ways!.file
    let file = ''
    if (was && item.picked != null) {
      const same = (() => {
        try {
          return fs.readFileSync(path.join(rows.chat.cwd, was), 'utf8') === fs.readFileSync(item.options[item.picked].look!, 'utf8')
        } catch {
          return false
        }
      })()
      // Not touched since: the other one takes its place.
      if (same) fs.writeFileSync(path.join(rows.chat.cwd, was), html, 'utf8')
      if (same) file = was
    }
    for (let i = 1; !file && i < 100; i++) {
      const name = i === 1 ? `${base}.html` : `${base}-${i}.html`
      try {
        fs.writeFileSync(path.join(rows.chat.cwd, name), html, { encoding: 'utf8', flag: 'wx' })
        file = name
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
      }
    }
    if (!file) return 'gone'
    rows.patch(item.id, { picked: n, pickedAt: Date.now(), ways: { ...item.ways!, file } } as Partial<Item>)
    this.host.show(rows.chat, rows.account, path.join(rows.chat.cwd, file), item.question)
    // Only the first pick says what they like; the ones after it are a change of mind.
    if (item.picked == null && this.host.took) {
      const others = item.options.flatMap((o, i) => { try { return i === n || !o.look ? [] : [fs.readFileSync(o.look, 'utf8')] } catch { return [] } })
      this.host.took(rows.chat, html, others, item.question)
    }
    return 'told'
  }

  /** The page of one version, for the stage. Its own folder of the chat only. */
  async page(chatId: string, item: Fork, n: number): Promise<string | null> {
    const look = item.options[n]?.look
    const home = path.resolve(this.host.home(chatId))
    if (!look || path.relative(home, path.resolve(look)).startsWith('..') || !(await exists(look))) return null
    return fs.promises.readFile(look, 'utf8').catch(() => null)
  }

  forget(chatId: string): void {
    for (const held of [this.drafts, this.fresh]) for (const k of held.keys()) if (k.startsWith(`${chatId}:`)) held.delete(k)
  }
}
