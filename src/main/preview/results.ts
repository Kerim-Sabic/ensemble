// What the hub keeps about results: what each chat has to show, which pages are open and what the project can start.
// No Electron here: the frame's side (pointing, pictures, reloading) is in frame.ts and is handed in.
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { runGit } from '../worktrees'
import { createHash, randomBytes } from 'node:crypto'
import { z } from 'zod'
import { cleanFindings, lookAnswer, PRESSED, type Finding } from '@shared/look'
import { untagged } from '@shared/tags'
import { pointedWords, type BackResult, type OpenPreview, type ResultState, type Shown, type ShownVersion } from '@shared/preview'
import type { HubEvent, Item, SendRequest } from '@shared/types'
import type { TeamTool, ToolOutput } from '../providers/types'
import { SITE_SCHEME, siteFolder, siteUrl, type Site } from './site'
import { Drafts } from './draft'
import { filesWritten, localAddress, localUrl, needsBuilding, order, ShownStore, shownKind, stylesNamed, titleOf, worthShowing } from './shown'
import { DevRuns } from './dev'
import { listening } from './who'
import { cleanMarks, lookupOf, marksNote, plainName, searchPlaces, type Places } from './marks'
import { Kept, placeOf, planBack, putBack, within } from './keep'
import { watchSite } from './watch'
import type { Eye, Look, LookFor } from './look'
import { Phones } from './phones'

/** `tried`: how many buttons, links and fields were tried, and whether that is all there are. `found`: absent when nothing certain can be said. */
export interface Pressed { found?: Finding[]; tried: number; whole?: boolean; ms: number }

export interface ResultsHost {
  dataDir: string
  emit(ev: HubEvent): void
  /** The chat's folder and the work copies its agents have, or null when the chat is gone. */
  folders(chatId: string): string[] | null
  /** Every row of the chat, for a chat from before it had a list. */
  rows(chatId: string): Item[]
  name(accountId: string): string
  /** Where a file of a work copy is once that copy was merged or cleaned up, when it is anywhere. */
  settled?(chatId: string, file: string): string | null
  /** Somebody is at work in this chat right now. */
  busy?(chatId: string): boolean
  /** The person brought these files back to an older version: what stood there, and what stands there now. */
  broughtBack?(chatId: string, files: { file: string; newer: Buffer; older: Buffer }[]): void
}

/** What the window does for an open page; absent in checks. */
export interface FrameSide {
  /** A frame with this page is still in the window. */
  shows(id: string): boolean
  /** Files of the page changed: the page is read again, or only its styles when nothing else changed. */
  changed(id: string, files: string[]): void
  reload(id: string): void
  closed(id: string): void
}

/** A file an agent made. `row`: a picture or sound with a row of its own in the chat, wherever it is kept. */
interface Made { by: string; at: number; row?: boolean }

export interface Open extends OpenPreview {
  /** The program's origin, for a running program. */
  origin?: string
  site?: Site
  stop?: () => void
  /** The files its page has loaded. */
  used?: Set<string>
}

const CLOSE_AFTER = 1_000
/** How long a new page waits for the style files it names, while somebody is still writing them. */
const DRESS = 12_000
/** How many of a chat's things get a picture. */
const DRAWN = 6
/** How long show_result waits to hear what is wrong with the page. */
const LOOK_WAIT = 3_500
/** And for its pictures, those of the pages it leads to with them: they save it a program of its own that takes them. */
const EYES_WAIT = 16_000
/** And for its buttons, counted from the call: they are tried while the pictures are made. What takes longer is heard before the work is called done. */
const PRESS_WAIT = 8_000
/** And this long for a second look, when the first one was not sure. */
const AGAIN_WAIT = 3_000
/** A document that can be read through: Word, Excel, PowerPoint, PDF. */
const isPaper = (s: Shown): boolean => (s.kind === 'document' || s.kind === 'table') && /\.(?:pdf|docx|docm|pptx|pptm|xlsx|xlsm)$/i.test(s.full || '')

/** What this version has wrong that the one before this work did not: a fault that was there is not this work's. */
function news(f: Finding, was: ShownVersion | undefined, older: boolean): Finding[] {
  if (!was) return older && (f.kind === 'viewport' || f.kind === 'wide' || f.kind === 'paper' || f.after || PRESSED.has(f.kind)) ? [] : [f]
  // It was never tried before this work: then nobody knows since when.
  if ((f.after || PRESSED.has(f.kind)) && !was.pressed) return []
  const same = (was.found || []).filter((x) => x.kind === f.kind && x.page === f.page && x.of === f.of)
  if (!f.spots) return same.some((x) => x.file === f.file && x.text === f.text) ? [] : [f]
  const spots = f.spots.filter((s) => !same.some((x) => x.spots?.some((y) => y.text === s.text && y.to === s.to && y.at === s.at)))
  return spots.length ? [{ ...f, spots }] : []
}
const COMMAND = /^(Bash|Shell|PowerShell|BashOutput|Command)$/i

export class Results {
  readonly store: ShownStore
  readonly kept: Kept
  readonly dev: DevRuns
  readonly open = new Map<string, Open>()
  frames: FrameSide | null = null
  /** Where an element likely is in the project's files. A better way to find it can be put in its place. */
  places: Places = searchPlaces
  private notes = new WeakMap<object, string>()
  private secret = randomBytes(16).toString('hex')
  private closing = new Map<string, NodeJS.Timeout>()
  private queued = new Map<string, Map<string, Made>>()
  /** What is on its way to the list: from a run that just ended, and from files just written. */
  private ending = new Map<string, Promise<unknown>>()
  private taking = new Map<string, Promise<unknown>>()
  /** Steps under way, by chat and row. */
  private begun = new Map<string, Item>()
  private timers = new Map<string, NodeJS.Timeout>()
  private telling = new Map<string, NodeJS.Timeout>()
  private asking = new Map<string, number>()
  /** Chats whose agents changed files since their running programs were last looked at. */
  private touched = new Set<string>()
  private changing = new Map<string, NodeJS.Timeout>()
  /** New pages whose style files are not there yet, since when. */
  private bare = new Map<string, number>()
  /** Programs on the list that are known to be up, by chat and address: hearing of one again is not news. */
  private up = new Set<string>()
  private first = new Map<string, Promise<void>>()
  /** Chats in which a command ran in the turn under way, since when: commands make files without saying which. */
  private ran = new Map<string, number>()
  /** Who waited at which port when the first command of a chat began: those programs are none of its work. */
  private before = new Map<string, ReturnType<typeof listening>>()
  private over = false
  /** Opens a page, a program or a picture file out of sight: its small picture, and what is wrong with it (look.ts). Null in checks. */
  draw: ((kind: 'page' | 'app' | 'picture', target: string, bound: string, how?: LookFor) => Promise<Look | null>) | null = null
  /** Tries everything on a page or program that can be pressed (press.ts). Null in checks. */
  press: ((kind: 'page' | 'app', target: string, bound: string) => Promise<Pressed | null>) | null = null
  /** What is wrong with a document, read from its file (main/docs/over). */
  papers: ((file: string) => Promise<{ of: string; at: string; text?: string }[] | null>) | null = null
  private pressing = new Map<string, Promise<void>>()
  private drawing = new Map<string, NodeJS.Timeout>()
  private tried = new Set<string>()
  /** What waits to be opened out of sight. One at a time, over all chats. */
  private line: (() => Promise<void>)[] = []
  private looking = false
  /** What an agent has had the pictures of, as it stood then. */
  private eyed = new Map<string, number>()
  /** The checks shorten this. */
  eyesWait = EYES_WAIT

  /** New pages, drawn while they are written. */
  readonly drafts = new Drafts({
    folders: (chatId) => this.host.folders(chatId),
    tell: (chatId) => this.tell(chatId),
    open: (site, chatId) => void this.open.set(site.id, { id: site.id, chatId, shownId: 'draft', src: siteUrl(site), kind: 'page', asked: [], online: false, site }),
    close: (id) => this.end(id),
  })

  /** The one result that is open for a phone in the same network. */
  readonly phones = new Phones({
    shown: (chatId, shownId) => {
      const folders = this.host.folders(chatId)
      const shown = folders && this.store.list(chatId).find((s) => s.id === shownId)
      if (!shown) return null
      return { shown, bound: (shown.full && holder(folders, shown.full)) || null, online: [...this.open.values()].some((o) => o.shownId === shownId && !o.v && o.online) }
    },
    used: (shownId) => [...this.open.values()].find((o) => o.shownId === shownId && !o.v)?.used || [],
    tell: (phone, ended) => this.host.emit({ type: 'phone', phone, ...(ended ? { ended } : {}) }),
  })

  constructor(private host: ResultsHost) {
    this.store = new ShownStore((id) => path.join(host.dataDir, 'chats', id, 'result'))
    this.kept = new Kept((id) => this.shotDir(id))
    this.dev = new DevRuns({
      changed: (chatId) => {
        const run = this.dev.get(chatId)
        if (run?.url && (run.state === 'stopped' || run.state === 'failed')) this.down(chatId, run.url)
        this.tell(chatId)
      },
      answers: (chatId, url, script) => void this.found(chatId, url, '', script),
      file: path.join(host.dataDir, 'dev-runs.json'),
    })
    // What a crash left running is found again, once the window can hear of it.
    setTimeout(() => { if (!this.over) void this.dev.recall((id) => !!this.host.folders(id)).catch(() => undefined) }, 1_500).unref?.()
  }

  // ----- what there is to show -----

  async state(chatId: string): Promise<ResultState> {
    const folders = this.host.folders(chatId)
    if (!folders) return { chatId, shown: [], scripts: [] }
    await this.fill(chatId)
    const list = this.store.list(chatId)
    const gone = new Set<string>()
    const away = new Set<string>()
    await Promise.all(list.map(async (s) => {
      if (!s.full) return
      const there = await isFile(s.full)
      // A build that empties its folder, another branch, a drive that is off: it comes back with all its versions.
      if (this.store.seen(chatId, s, there, there || (await isFolder(holder(folders, s.full) || path.parse(s.full).root)))) gone.add(s.id)
      if (there) return
      away.add(s.id)
      // The work copy it was in is merged: the same page stands in the project now.
      const now = this.host.settled?.(chatId, s.full)
      if (now && holder(folders, now) && (await isFile(now)))
        this.store.put(chatId, { kind: s.kind, title: s.title, full: now, path: within(folders[0], now) ? path.relative(folders[0], now) : undefined, by: s.by, note: s.note, from: s.from, at: s.at, was: s })
      else return
      gone.add(s.id)
    }))
    if (gone.size) this.store.drop(chatId, gone)
    const run = this.dev.get(chatId)
    let draft = this.drafts.of(chatId)
    if (draft && this.store.list(chatId).some((s) => s.full && path.resolve(s.full) === draft!.full)) {
      this.drafts.drop(chatId)
      draft = undefined
    }
    return { chatId, ...(draft ? { draft } : {}), shown: order(this.store.list(chatId).filter((s) => !away.has(s.id))), scripts: await this.dev.scripts(folders[0]), kept: this.kept.folder(chatId), ...(run ? { run } : {}) }
  }

  /**
   * What is on the list and still there, newest first, with nothing else asked: cheap enough for a page that lists many
   * chats. Null for a chat from before there was a list; state() makes one, which reads the whole chat.
   */
  async made(chatId: string): Promise<Shown[] | null> {
    if (!/^[\w-]+$/.test(chatId) || !this.store.known(chatId)) return null
    const there = await Promise.all(this.store.list(chatId).map(async (s) => (!s.away && (!s.full || (await isFile(s.full))) ? s : null)))
    return order(there.filter((s): s is Shown => !!s))
  }

  /** A chat from before 9.0: what its agents wrote is read from its rows, once. */
  private fill(chatId: string): Promise<void> {
    if (this.store.known(chatId)) return Promise.resolve()
    let going = this.first.get(chatId)
    if (!going) {
      going = (async () => {
        const files = new Map<string, Made>()
        for (const it of this.host.rows(chatId)) {
          if (it.kind === 'image') files.set(it.path, { by: '', at: it.ts, row: true })
          if (it.kind !== 'tool' || it.status !== 'done') continue
          for (const f of filesWritten(it.name, it.input)) files.set(f, { by: '', at: it.ts })
        }
        await this.take(chatId, files)
        // Its folder is not there now (a drive that is off): asked again next time.
        const home = this.host.folders(chatId)?.[0]
        if (home && (await isFolder(home))) this.store.filled(chatId)
      })().finally(() => this.first.delete(chatId))
      this.first.set(chatId, going)
    }
    return going
  }

  /** Tells the window, at most a few times a second. */
  tell(chatId: string): void {
    this.phones.check(chatId)
    this.picture(chatId)
    if (this.over || this.telling.has(chatId)) return
    const t = setTimeout(() => {
      this.telling.delete(chatId)
      void this.state(chatId).then((result) => { if (!this.over && this.host.folders(chatId)) this.host.emit({ type: 'result', result }) })
    }, 200)
    this.telling.set(chatId, t)
  }

  /**
   * Draws a small picture of what was made, once it has been still for a moment: the newest few things of a chat, one
   * after another. Without the side that can draw (checks) there are none, and nothing else changes.
   */
  private picture(chatId: string, wait = 1_200): void {
    if (this.over || !this.draw) return
    clearTimeout(this.drawing.get(chatId))
    const t = setTimeout(() => {
      this.drawing.delete(chatId)
      void this.drawAll(chatId).catch(() => undefined)
    }, wait)
    t.unref?.()
    this.drawing.set(chatId, t)
  }

  private async drawAll(chatId: string): Promise<void> {
    let news = false
    let again = false
    for (const s of order(this.store.list(chatId)).slice(0, DRAWN)) {
      if (this.over || !this.host.folders(chatId)) return
      const was = await this.inLine(() => this.look(chatId, s.id))
      if (was === 'late') {
        // Not ready in time, on a busy computer or a slow page: a second look later, and that is it.
        again = true
      } else if (was) news = true
    }
    if (again) this.picture(chatId, 6_000)
    if (!news || this.over || !this.host.folders(chatId)) return
    await this.sweep(chatId)
    this.tell(chatId)
  }

  /** Looks over a page that is not on show, a version to choose from (main/ways.ts). Null when nothing can be drawn here. */
  async lookOver(file: string, bound: string): Promise<Look | null> {
    const go = (): Promise<Look | null> => this.inLine(async () => (this.draw ? this.draw('page', file, bound, { version: true }) : null), true)
    return go().catch(go).catch(() => null)
  }

  /** What the last look at a page said, if it has not changed since. Nothing is opened for this. */
  lastLook(chatId: string, file: string): 'good' | 'bad' | undefined {
    const same = (f: string): string => path.resolve(f).toLowerCase()
    const v = this.store.list(chatId).find((s) => s.kind === 'page' && s.full && same(s.full) === same(file))?.versions?.at(-1)
    if (!v?.looked || !v.found) return undefined
    try { if (fs.statSync(file).mtimeMs > v.looked) return undefined } catch { return undefined }
    return v.found.length ? 'bad' : 'good'
  }

  /** Runs one look after the other. What an agent waits for goes before pictures that only the person will see. */
  private inLine<T>(job: () => Promise<T>, first = false): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const go = (): Promise<void> => job().then(resolve, reject)
      if (first) this.line.unshift(go)
      else this.line.push(go)
      void this.next()
    })
  }

  private async next(): Promise<void> {
    if (this.looking) return
    this.looking = true
    try {
      for (let go = this.line.shift(); go; go = this.line.shift()) await go()
    } finally {
      this.looking = false
    }
  }

  /**
   * Opens one thing out of sight, unless that was done since it last changed. True when there is something new to show,
   * 'late' when it was not ready and is to be tried again.
   */
  private async look(chatId: string, id: string, eyes?: Eye[]): Promise<boolean | 'late'> {
    const s = this.store.list(chatId).find((x) => x.id === id)
    const folders = this.host.folders(chatId)
    const now = s?.versions?.at(-1)
    if (this.over || (!this.draw && !(s && isPaper(s) && this.papers)) || !folders || !s || s.away || ((now?.drawn || 0) >= s.at && !(eyes && this.eyed.get(s.id) !== s.at))) return false
    const app = s.kind === 'app' && !!s.url
    if (isPaper(s)) return this.readOver(chatId, s)
    if (!app && (!s.full || (s.kind !== 'page' && s.kind !== 'picture'))) return false
    // A program that is not known to run has nothing to show, and is not asked.
    if (app && (own(s.url!) || !this.up.has(programKey(chatId, s.url!)))) return false
    const begun = Date.now()
    const base = app ? folders[0] : holder(folders, s.full!)
    if (s.kind === 'page' && !base) return false
    const seen = await this.draw!(s.kind as 'page' | 'app' | 'picture', app ? s.url! : s.full!, base || path.dirname(s.full!), eyes && { eyes: true }).catch(() => undefined)
    if (seen?.eyes) eyes?.push(...seen.eyes)
    if (this.over || !this.host.folders(chatId)) return false
    if (seen === undefined) {
      const key = `${s.id}|${s.version}`
      if (!this.tried.has(key)) {
        this.tried.add(key)
        return 'late'
      }
    }
    let file = ''
    if (seen?.jpg) {
      const dir = this.shotDir(chatId)
      file = path.join(dir, `look-${s.id}-${s.version}-${begun.toString(36)}.jpg`)
      await fs.promises.mkdir(dir, { recursive: true })
      await fs.promises.writeFile(file, seen.jpg)
    }
    // Its files as they are, so this version can be opened again when a newer one has taken its place.
    const kept = seen?.used?.length && s.full ? await this.kept.take(chatId, s.full, seen.used, begun).catch(() => null) : null
    // A page that shows nothing is written down as looked at, so it is not opened again until it changes.
    return this.store.drawn(chatId, s.id, s.version, file, begun, seen?.found, kept || undefined) && !!(file || seen?.found || kept)
  }

  /** A document is read, not drawn: what is wrong with it is in the file. */
  private async readOver(chatId: string, s: Shown): Promise<boolean> {
    if (!this.papers) return false
    const begun = Date.now(), faults = await this.papers(s.full!).catch(() => null)
    if (this.over || !this.host.folders(chatId)) return false
    return this.store.drawn(chatId, s.id, s.version, '', begun, faults ? cleanFindings([...new Set(faults.map((f) => f.of))].map((of) => { const all = faults.filter((f) => f.of === of); return { kind: 'paper', of, spots: all.slice(0, 20), rest: all.length - 20 } })) : undefined) && !!faults
  }

  /** What is wrong with the pages that were made or changed since then, once each has been opened. Used before work is called done (src/main/repair.ts). */
  async broken(chatId: string, since: number): Promise<{ id: string; title: string; found: Finding[]; paper?: boolean }[]> {
    if (!this.draw && !this.papers) return []
    await this.upToDate(chatId)
    const pages = (): Shown[] => order(this.store.list(chatId)).filter((s) => (s.kind === 'page' || isPaper(s)) && !s.away && (s.versions?.at(-1)?.at ?? 0) >= since).slice(0, 4)
    for (const s of pages()) if (!s.versions?.at(-1)?.looked) await this.lookNow(chatId, s)
    // A page that opens with an error is mended first: what its buttons do says nothing before that.
    for (const s of pages()) if (!s.versions?.at(-1)?.pressed && !s.versions?.at(-1)?.found?.some((f) => f.kind === 'error' && !f.after)) await this.pressNow(chatId, s)
    return Promise.all(pages().map(async (s) => {
      const found = s.versions?.at(-1)?.found || []
      if (!found.length) return { id: s.id, title: s.title, found }
      // What was wrong with it before this work is not this work's: seen on the version before, or by how it looks on a phone in a page that was there already.
      const was = s.versions?.findLast((v) => v.at < since && !!v.looked)
      // Editors and commands write a file anew, so its age says little; that the project has it in its history says enough.
      const older = !was && !!s.full && ((await fs.promises.stat(s.full).then((st) => st.birthtimeMs < since - 1000, () => false)) || (await runGit(path.dirname(s.full), ['cat-file', '-e', `HEAD:./${path.basename(s.full)}`], 5_000)).ok)
      return { id: s.id, title: s.title, ...(isPaper(s) ? { paper: true } : {}), found: found.flatMap((f) => news(f, was, older)) }
    }))
  }

  /** Tries its buttons, unless that was done since it last changed. Never throws; what came of it is with the version. */
  private pressNow(chatId: string, s: Shown): Promise<void> {
    const folders = this.host.folders(chatId)
    const app = s.kind === 'app' && !!s.url
    const base = app ? folders?.[0] : folders && s.full && holder(folders, s.full)
    if (this.over || !this.press || !folders || !base || (!app && s.kind !== 'page') || (s.versions?.at(-1)?.pressed || 0) >= s.at) return Promise.resolve()
    const key = `${s.id}|${s.version}|${s.at}`
    let job = this.pressing.get(key)
    if (!job) {
      const begun = Date.now()
      job = this.press(app ? 'app' : 'page', app ? s.url! : s.full!, base).then((p) => {
        if (this.over || !p || !this.host.folders(chatId)) return
        if (this.store.pressed(chatId, s.id, s.version, begun, p.found, p.whole === false ? 0 : p.tried)) this.tell(chatId)
      }).catch(() => undefined).finally(() => void this.pressing.delete(key))
      this.pressing.set(key, job)
    }
    return job
  }

  /** What was written a moment ago is on the list now, and not only when the next look at it is due. */
  async upToDate(chatId: string): Promise<void> {
    await this.ending.get(chatId)
    const t = this.timers.get(chatId)
    if (t) {
      clearTimeout(t)
      this.takeNow(chatId)
    }
    await this.taking.get(chatId)
  }

  /** What an agent hears about what it just put on show: a sentence, or nothing when it was not ready in time. */
  private async lookNow(chatId: string, s: Shown, eyes?: Eye[], tried?: Promise<unknown>): Promise<string> {
    const paper = isPaper(s)
    if (paper ? !this.papers : !this.draw || (s.kind !== 'page' && s.kind !== 'app')) return ''
    if (s.kind === 'app') this.touched.delete(chatId)
    let t: NodeJS.Timeout | undefined
    let ready = false
    const begun = Date.now()
    const done = this.inLine(() => this.look(chatId, s.id, eyes), true).then((news) => {
      if (news === 'late') this.picture(chatId, 6_000)
      else if (news) {
        this.tell(chatId)
        void this.sweep(chatId)
      }
      ready = true
    }, () => undefined)
    await Promise.race([done, new Promise<void>((r) => { t = setTimeout(r, eyes ? this.eyesWait : LOOK_WAIT) })]).finally(() => clearTimeout(t))
    // What came while its buttons were still being tried is said too.
    await tried
    const of = (): ShownVersion[] => this.store.list(chatId).find((x) => x.id === s.id)?.versions || []
    // Six windows at once make a page slow to open, and then nothing is certain about it. It is alone now: once more.
    if (this.press && tried && eyes && ready && !of().find((v) => v.v === s.version)?.found && Date.now() - begun < PRESS_WAIT - AGAIN_WAIT) {
      const more: Eye[] = []
      const again = this.inLine(() => this.look(chatId, s.id, more), true).then((news) => { if (news === true) { this.tell(chatId); void this.sweep(chatId) } if (more.length) eyes.splice(0, eyes.length, ...more) }, () => undefined)
      await Promise.race([again, new Promise<void>((r) => { t = setTimeout(r, AGAIN_WAIT) })]).finally(() => clearTimeout(t))
    }
    const versions = of()
    const now = versions.find((v) => v.v === s.version)
    // Not opened in time, and its buttons were tried: what that found is said, and that the rest is fine is not.
    return (ready && now?.looked) || (now?.pressed && now.found?.length) ? lookAnswer(now.found, versions.findLast((v) => v.v < s.version)?.found, now.tried, paper) : ''
  }

  /** Pictures no version has any more. */
  private async sweep(chatId: string): Promise<void> {
    const dir = this.shotDir(chatId)
    const kept = new Set(this.store.list(chatId).flatMap((s) => s.versions?.map((v) => path.basename(v.look || '')) || []))
    for (const f of await fs.promises.readdir(dir).catch(() => [] as string[]))
      if (/^look-[0-9a-f]+-\d+-[a-z0-9]+\.jpg$/.test(f) && !kept.has(f)) await fs.promises.rm(path.join(dir, f), { force: true }).catch(() => undefined)
    if (await this.kept.sweep(chatId, this.store.list(chatId))) this.store.save(chatId)
  }

  // ----- an older version, brought back -----

  /**
   * Puts the files of an older version back where they were, as a new version: the one that stood there stays on the
   * list. Without `go` nothing is written, and it says what would be. Never while somebody is at work in the chat.
   */
  async bringBack(chatId: string, shownId: string, v: number, go: boolean): Promise<BackResult> {
    const no = (why: BackResult['why']): BackResult => ({ ok: false, why, files: [] })
    const folders = this.host.folders(chatId)
    const s = folders && this.store.list(chatId).find((x) => x.id === shownId)
    const old = s && s.versions?.find((x) => x.v === v && x.v !== s.version)
    const base = s?.full && holder(folders!, s.full)
    if (!s || !old?.files?.length || !base) return no('gone')
    const steps = await planBack(this.kept, chatId, s.full!, base, old.files).catch(() => null)
    if (!steps) return no('gone')
    if (!steps.length) return no('same')
    const files = steps.map((x) => path.basename(x.p))
    // The same css or picture may stand in another page too.
    const touched = new Set(steps.map((x) => path.resolve(x.to).toLowerCase()))
    const also = this.store.list(chatId).filter((x) => x.id !== s.id && x.full && (touched.has(path.resolve(x.full).toLowerCase()) || x.versions?.at(-1)?.files?.some((f) => touched.has(placeOf(x.full!, f.p).toLowerCase())))).map((x) => x.title)
    const plan: BackResult = { ok: true, files, ...(also.length ? { also } : {}) }
    if (this.host.busy?.(chatId)) return { ...plan, ok: false, why: 'busy' }
    if (!go) return plan
    // What stands there now is kept first, also what was changed by hand since: this step can be taken back the same way.
    const all = [...new Set([...steps.map((x) => x.to), ...(s.versions?.at(-1)?.files || []).map((f) => placeOf(s.full!, f.p))])]
    const now = await this.kept.take(chatId, s.full!, all).catch(() => null)
    if (!now || now.left) return { ...plan, ok: false, why: 'failed' }
    this.store.keep(chatId, s.id, now.files)
    const were = this.host.broughtBack ? await Promise.all(steps.slice(0, 6).map(async (x) => ({ file: x.to, newer: await fs.promises.readFile(x.to).catch(() => null), older: await this.kept.read(chatId, x.h) }))) : []
    try {
      await putBack(this.kept, chatId, steps)
    } catch {
      return { ...plan, ok: false, why: 'failed' }
    }
    const next = this.store.back(chatId, s.id, v, 'You', old.files)
    for (const x of this.store.list(chatId)) if (x.id !== s.id && also.includes(x.title)) this.store.bump(chatId, x.id, Date.now(), 'You')
    this.store.settle(chatId)
    this.tell(chatId)
    this.host.broughtBack?.(chatId, were.flatMap((x) => (x.newer && x.older ? [{ file: x.file, newer: x.newer, older: x.older }] : [])))
    return { ...plan, version: next?.version }
  }

  /**
   * What an agent has not heard yet: the person brought versions back since it last spoke. Its next message starts with it.
   * `since`: when that was, 0 when it has not worked here.
   */
  backNote(chatId: string, since: number): string {
    if (!since) return ''
    const said: string[] = []
    for (const s of this.store.list(chatId)) {
      const last = s.versions?.findLast((x) => x.back && x.at > since)
      if (last) said.push(`${plainName(s.full || '') || 'The page on show'}: the files are as they were in version ${last.back} again: ${(last.files || []).map((f) => plainName(f.p)).filter(Boolean).slice(0, 12).join(', ') || 'all it was made of'}.`)
    }
    return said.length ? `<brought-back>\nThe person put an older version of what is on show back. Go on from there, and read these files again before you change them.\n${untagged(said.join('\n'))}\n</brought-back>` : ''
  }

  /** A picture of the newest page the chat made since a moment, for the places that list chats. */
  lookSince(chatId: string, since: number): string | undefined {
    if (!/^[\w-]+$/.test(chatId)) return undefined
    for (const s of order(this.store.list(chatId))) {
      const v = s.versions?.at(-1)
      if (s.kind === 'page' && !s.away && v?.look && v.at >= since && fs.existsSync(v.look)) return v.look
    }
    return undefined
  }

  /** Every event of the hub passes here: a look at its kind, and nothing more unless a step ended or a command printed an address. */
  observe(ev: HubEvent): void {
    if (this.over) return
    // A step is told of when it begins, and its end comes as a change to the same row.
    if (ev.type === 'item-patch') {
      const key = `${ev.chatId}|${ev.id}`
      const it = this.begun.get(key)
      if (!it || !('status' in ev.patch) || ev.patch.status === 'running') return
      this.begun.delete(key)
      if (ev.patch.status === 'done') this.observe({ type: 'item', chatId: ev.chatId, accountId: ev.accountId, item: { ...it, ...ev.patch } as Item })
      return
    }
    if (ev.type === 'item') {
      const it = ev.item
      if ((it.kind === 'tool' || it.kind === 'screen') && it.status === 'running') this.begun.set(`${ev.chatId}|${it.id}`, it)
      // What the person says, and the end of a run, close the versions under way: the next change starts a new one.
      if (it.kind === 'user' && !it.queued) return this.store.settle(ev.chatId)
      if (it.kind === 'image') return this.queue(ev.chatId, [it.path], ev.accountId, it.ts, true)
      if (it.kind === 'screen' && it.status === 'done' && it.surface === 'browser' && it.action === 'open' && it.url) return void this.opened(ev.chatId, it.url, ev.accountId)
      if (it.kind === 'turn') {
        const draft = this.drafts.of(ev.chatId)
        if (!draft || draft.by === ev.accountId) this.drafts.over(ev.chatId)
        for (const [key, step] of this.begun) if (key.startsWith(`${ev.chatId}|`) && (step as { status?: string }).status !== 'running') this.begun.delete(key)
        const made = this.madeByCommands(ev.chatId, ev.accountId).catch(() => undefined)
        this.ending.set(ev.chatId, made)
        return void made.then(() => {
          if (this.ending.get(ev.chatId) === made) this.ending.delete(ev.chatId)
          this.ended(ev.chatId, ev.accountId)
        })
      }
      if (it.kind !== 'tool') return
      if (COMMAND.test(it.name) && !this.ran.has(ev.chatId)) this.ran.set(ev.chatId, it.ts)
      if (COMMAND.test(it.name) && !this.before.has(ev.chatId)) this.before.set(ev.chatId, listening())
      if (it.status !== 'done') return
      const files = filesWritten(it.name, it.input)
      if (files.length) {
        this.touch(ev.chatId)
        this.queue(ev.chatId, files, ev.accountId, Date.now())
      }
      else if (it.output && COMMAND.test(it.name)) this.heard(ev.chatId, it.output.slice(-8_000), ev.accountId)
    } else if (ev.type === 'step-live' && ev.live?.kind === 'output') this.heard(ev.chatId, ev.live.text.slice(-4_000), ev.accountId)
  }

  /** At the end of a turn in which commands ran: what they left in the chat's folder that is worth looking at. */
  private async madeByCommands(chatId: string, accountId: string): Promise<void> {
    const since = this.ran.get(chatId)
    const folders = this.host.folders(chatId)
    if (since === undefined || !folders) return
    this.ran.delete(chatId)
    const files: string[] = []
    for (const f of folders) files.push(...(await freshFiles(f, since)))
    // What an agent wrote itself is among them and on the list already: take() leaves it as it is.
    if (!this.over) this.queue(chatId, files.slice(0, 60), accountId, Date.now())
  }

  /**
   * The files of a page that is open changed. An agent's change is a version of its own a moment later. When none comes,
   * somebody else changed them, and what is said about the page has to be about what stands there now.
   */
  private byHand(chatId: string, id: string): void {
    const now = (): Shown | undefined => this.store.list(chatId).find((s) => s.id === id)
    const was = now()
    clearTimeout(this.changing.get(id))
    if (!was || !this.draw) return
    const t = setTimeout(() => {
      this.changing.delete(id)
      const s = now()
      if (this.over || s?.version !== was.version || s.at !== was.at) return
      if (this.store.stale(chatId, id, true)) this.tell(chatId)
      else this.picture(chatId)
    }, 1_000)
    t.unref?.()
    this.changing.set(id, t)
  }

  /** The app made it anew itself (src/main/stay): the same thing, looked at again as it stands now. */
  async remade(chatId: string, full: string): Promise<void> {
    if (this.over || !this.host.folders(chatId)) return
    await this.fill(chatId)
    const s = this.store.of(chatId, { full })
    if (s && this.store.stale(chatId, s.id, true)) this.tell(chatId)
    else if (s) this.picture(chatId)
  }

  /** An agent changed files: a running program is not what it was. It is opened again once the agent is done, not at every step. */
  private touch(chatId: string): void {
    if (!this.draw || this.touched.has(chatId)) return
    this.touched.add(chatId)
    let news = false
    for (const s of this.store.list(chatId)) if (s.kind === 'app') news = this.store.stale(chatId, s.id, false) || news
    if (news) this.tell(chatId)
  }

  /** The run is over. What it wrote last may still be on its way to the list, so that goes first. */
  private ended(chatId: string, accountId: string): void {
    if (this.touched.delete(chatId)) {
      for (const s of this.store.list(chatId)) if (s.kind === 'app') this.store.stale(chatId, s.id, true)
      this.picture(chatId)
    }
    const by = this.host.name(accountId)
    const t = setTimeout(() => this.store.settle(chatId, by), 600)
    t.unref?.()
  }

  private heard(chatId: string, text: string, accountId: string): void {
    const url = localAddress(text)
    if (!url) return
    // A command may print any address: a manual's, or another program's of the person. Only one that came up since
    // the chat began to run commands is its work, and what follows "?" is never asked for.
    void Promise.resolve(this.before.get(chatId)).then((before) => {
      const u = new URL(url)
      if (!before?.has(Number(u.port) || 80)) return this.found(chatId, u.origin + u.pathname, this.host.name(accountId))
    })
  }

  private opened(chatId: string, url: string, accountId: string): void {
    const local = localUrl(url)
    if (local) return void this.found(chatId, local, this.host.name(accountId))
    if (!/^file:/i.test(url)) return
    try {
      const u = new URL(url)
      this.queue(chatId, [decodeURIComponent(process.platform === 'win32' ? u.pathname.replace(/^\//, '') : u.pathname)], accountId, Date.now())
    } catch {
      /* not an address */
    }
  }

  /** A program named an address. It is put on show once it answers with a page. */
  private async found(chatId: string, url: string, by: string, script?: string): Promise<void> {
    if (own(url)) return
    const key = programKey(chatId, url)
    const old = this.store.list(chatId).find((s) => s.url && programKey(chatId, s.url) === key)
    // It is up and on the list: its output only named it once more, or an agent opened it. That changes nothing.
    if (old && !script && this.up.has(key)) return
    // One address is tried once in a while, however often a program prints it.
    if ((this.asking.get(key) || 0) > Date.now()) return
    this.asking.set(key, Date.now() + 15_000)
    for (const wait of [0, 700, 2_000, 5_000]) {
      if (wait) await new Promise((r) => setTimeout(r, wait).unref?.())
      if (this.over || !this.host.folders(chatId)) return
      // Its front first, which asks nothing of it. The page it named only when that says nothing.
      let page = await answers(script ? url : new URL(url).origin + '/')
      if (!page) continue
      if (!page.html && !script && new URL(url).pathname !== '/') page = await answers(url)
      if (!page?.html) return
      await this.fill(chatId)
      this.store.put(chatId, { kind: 'app', url: old?.url || url, title: titleOf(script || 'Running program', page.html), by, from: 'found' })
      this.up.add(key)
      return this.tell(chatId)
    }
    this.asking.delete(key)
  }

  /** A program was found ended: started again, it is news again. */
  private down(chatId: string, url: string): void {
    this.up.delete(programKey(chatId, url))
    this.asking.delete(programKey(chatId, url))
  }

  private queue(chatId: string, files: string[], accountId: string, at: number, row = false): void {
    let q = this.queued.get(chatId)
    if (!q) this.queued.set(chatId, (q = new Map()))
    const by = this.host.name(accountId)
    for (const f of files) q.set(f, { by, at, row })
    if (this.timers.has(chatId)) return
    this.timers.set(chatId, setTimeout(() => this.takeNow(chatId), 250))
  }

  private takeNow(chatId: string): void {
    this.timers.delete(chatId)
    const files = this.queued.get(chatId)
    this.queued.delete(chatId)
    if (!files || this.over) return
    const before = this.taking.get(chatId)
    const taken = this.fill(chatId).then(() => this.take(chatId, files)).then((news) => { if (news) this.tell(chatId) }).catch((e) => console.error('[results]', (e as Error).message))
    const all = before ? Promise.all([before, taken]) : taken
    this.taking.set(chatId, all)
    void all.then(() => { if (this.taking.get(chatId) === all) this.taking.delete(chatId) })
  }

  /** The files agents wrote: the ones worth looking at go on the list. True when that changed anything. */
  private async take(chatId: string, files: Map<string, Made>): Promise<boolean> {
    const folders = this.host.folders(chatId)
    if (!folders) return false
    let news = false
    for (const [name, { by, at, row }] of [...files].slice(-400)) {
      const full = path.resolve(folders[0], name)
      const base = holder(folders, full)
      if (!base && !row) continue
      // Told of again, but written before the thing was put on show: not news.
      const since = await fs.promises.stat(full).then((s) => Math.floor(s.mtimeMs), () => 0)
      if (base && !worthShowing(path.relative(base, full))) {
        // Part of a page on show: that page is newer now.
        if (/\.(css|m?js|json|svg|png|jpe?g|webp|avif|gif|woff2?)$/i.test(full)) {
          for (const s of this.store.list(chatId)) {
            if (s.kind !== 'page' || !s.full || s.at >= at || s.at >= since || !within(path.dirname(s.full), full)) continue
            this.store.bump(chatId, s.id, at, by)
            news = true
          }
        }
        continue
      }
      const st = await fs.promises.stat(full).catch(() => null)
      if (!st?.isFile() || !st.size) continue
      const kind = shownKind(full)
      if (!kind) continue
      // On the list and not written since, an agent only opened it, say: it stays as it is.
      if ((this.store.of(chatId, { full })?.at ?? -1) >= since) continue
      const head = kind === 'page' ? await start(full) : ''
      if (kind === 'page' && (!head.trim() || needsBuilding(head))) continue
      if (kind === 'page' && !this.store.of(chatId, { full }) && (await this.undressed(chatId, full, head, { by, at, row }))) continue
      const list = this.store.list(chatId)
      if (kind === 'picture' && !row) {
        // A picture that stands in a page on show is seen there: the page is newer, and the list stays short.
        const page = (await Promise.all(list.filter((s) => s.kind === 'page' && s.full && within(path.dirname(s.full), full)).map(async (s) => ((await start(s.full!)).includes(path.basename(full)) ? s : null)))).find(Boolean)
        if (page) {
          if (since > page.at) this.store.bump(chatId, page.id, at, by)
          news ||= since > page.at
          continue
        }
      }
      if (kind === 'page') this.store.drop(chatId, new Set(list.filter((s) => s.kind === 'picture' && s.from === 'found' && s.full && within(path.dirname(full), s.full) && head.includes(path.basename(s.full))).map((s) => s.id)))
      this.store.put(chatId, { kind, title: titleOf(full, head), full, path: within(folders[0], full) ? path.relative(folders[0], full) : undefined, by, at, from: 'found' })
      news = true
    }
    return news
  }

  /**
   * An agent writes a page before the style files the page names. Put on show at that moment it is bare text, and that
   * would be the first thing a person sees of the work. So it comes a moment later, dressed. One whose styles never come
   * is shown as it is: after a while, or as soon as nobody is at work any more.
   */
  private async undressed(chatId: string, full: string, head: string, made: Made): Promise<boolean> {
    const since = this.bare.get(full) ?? Date.now()
    const waits = !!this.host.busy?.(chatId) && Date.now() - since < DRESS
      && !(await Promise.all(stylesNamed(head).map((f) => isFile(path.resolve(path.dirname(full), f))))).every(Boolean)
    if (!waits) {
      this.bare.delete(full)
      return false
    }
    this.bare.set(full, since)
    const t = setTimeout(() => {
      if (this.over) return
      let q = this.queued.get(chatId)
      if (!q) this.queued.set(chatId, (q = new Map()))
      if (!q.has(full)) q.set(full, made)
      if (!this.timers.has(chatId)) this.timers.set(chatId, setTimeout(() => this.takeNow(chatId), 50))
    }, 350)
    t.unref?.()
    return true
  }

  // ----- an agent puts something on show -----

  tool(chatId: string, by: string): TeamTool {
    return {
      name: 'show_result',
      description:
        "Put what you made beside the chat: a page, a program running on this computer, a picture, a video, sound, a document or a table. Call it as soon as a first version can be looked at, and again with the same path or url each time it is clearly better. The person can point at anything in it and say what should change, and that reaches you as a message with the exact element. A page opens with its own css, scripts and pictures, and reloads by itself when you change its files, so small edits need no new call. The answer has pictures of it and of the pages it links to, at desktop and phone size, so take none yourself, and it names what is broken: fix that first. A page that needs a build or a server is shown by the address where it runs.",
      schema: {
        title: z.string().describe('What it is, in a few plain words: "Pricing page"'),
        path: z.string().optional().describe("The file, inside this chat's folder or your work copy. One of path or url"),
        url: z.string().optional().describe('Where a running program answers on this computer, for example http://localhost:5173'),
        note: z.string().optional().describe('One line for the person: what to look at, or what is not finished yet'),
      },
      run: async (a) => this.show(chatId, by, a as { title?: string; path?: string; url?: string; note?: string }),
    }
  }

  async show(chatId: string, by: string, a: { title?: string; path?: string; url?: string; note?: string }): Promise<string | ToolOutput> {
    const folders = this.host.folders(chatId)
    if (!folders) return 'This chat is gone.'
    if (!a.path === !a.url) return 'Not shown. Give either path (a file) or url (a program running on this computer).'
    await this.fill(chatId)
    let shown: Shown
    if (a.url) {
      const url = localUrl(a.url)
      if (!url || own(url)) return 'Not shown. The address has to be on this computer, for example http://localhost:5173. For a page on the web, give its link in your reply.'
      const page = await answers(url)
      if (!page) return `Not shown. Nothing answers at ${url}. Start the program first, wait until it says it is ready, then call this again.`
      shown = this.store.put(chatId, { kind: 'app', url, title: a.title || titleOf('Running program', page.html), note: a.note, by, from: 'shown' })
      this.up.add(programKey(chatId, url))
    } else {
      const full = path.resolve(folders[0], String(a.path).replace(/^file:\/\/\/?/i, ''))
      const base = holder(folders, full)
      if (!base) return "Not shown. The file has to be inside this chat's folder or a work copy of this chat."
      const kind = shownKind(full)
      if (!kind) return 'Not shown. It has to be something a person can look at: a page (.html), a picture, a video, sound, a document or a table. For a program, give its url.'
      const st = await fs.promises.stat(full).catch(() => null)
      const real = await fs.promises.realpath(full).catch(() => '')
      if (!st?.isFile() || !real) return `Not shown. There is no file at ${full}.`
      if (!(await reals(folders)).some((f) => within(f, real))) return "Not shown. The file has to be inside this chat's folder or a work copy of this chat."
      const head = kind === 'page' ? await start(full) : ''
      if (kind === 'page' && needsBuilding(head)) return 'Not shown. This page needs its project built or running before it shows anything. Start the project and give the url, or give the built page.'
      shown = this.store.put(chatId, { kind, title: a.title || titleOf(full, head), full, path: within(folders[0], full) ? path.relative(folders[0], full) : undefined, note: a.note, by, from: 'shown' })
    }
    this.tell(chatId)
    const eyes: Eye[] = []
    const tried = Promise.race([this.pressNow(chatId, shown), new Promise((r) => { setTimeout(r, PRESS_WAIT).unref?.() })])
    const seen = await this.lookNow(chatId, shown, eyes, tried)
    const text = `On show beside the chat: "${shown.title}", version ${shown.version}.${seen && ` ${seen}`}${shown.kind === 'page' ? ' It is kept offline unless the person allows the web, so use files of its own rather than links to other hosts. It reloads by itself when its files change.' : ''}`
    if (!eyes.length) return text
    this.eyed.set(shown.id, shown.at)
    return { text: `${text} The pictures, in this order: ${eyes.map((e) => e.name).join('; ')}.`, images: eyes.map((e) => ({ data: e.jpg.toString('base64'), mime: 'image/jpeg' })) }
  }

  // ----- what the person pointed at -----

  /** A message with marks, before it goes: they are cleaned, and the files are searched for what was pointed at. */
  async marked(req: SendRequest): Promise<SendRequest> {
    if (!req?.marks) return req
    const chatId = String(req.chatId)
    const folders = this.host.folders(chatId)
    const marks = folders && !req.fromControl ? cleanMarks(req.marks, this.shotDir(chatId)) : null
    if (!marks) return { ...req, marks: undefined }
    const shown = this.store.list(chatId).find((s) => s.id === marks.shownId)
    // A page is looked for in the copy it is in, a program in the project.
    const base = shown?.full && holder(folders!, shown.full)
    const places = await this.places([base || folders![0]], shown?.full, marks.marks.map(lookupOf)).catch(() => [])
    this.notes.set(marks, marksNote(marks, shown, places))
    return { ...req, marks, text: String(req.text || '').trim() || pointedWords(marks.marks.length) }
  }

  /** What goes to the agent with a message's marks. Empty for marks that did not come through marked(). */
  noteOf(marks: SendRequest['marks']): string {
    return (marks && this.notes.get(marks)) || ''
  }

  // ----- open pages -----

  /** `v`: an older version, from its kept files. */
  async openPreview(chatId: string, shownId: string, v?: number): Promise<OpenPreview | { error: string }> {
    const folders = this.host.folders(chatId)
    const shown = folders && this.store.list(chatId).find((s) => s.id === shownId)
    if (!folders || !shown) return { error: 'This is no longer on show.' }
    if (v !== undefined && v !== shown.version) return this.openOld(chatId, shown, v, folders)
    const id = createHash('sha256').update(`${this.secret}|${shownId}`).digest('hex').slice(0, 24)
    clearTimeout(this.closing.get(id))
    this.closing.delete(id)
    const now = this.open.get(id)
    if (shown.kind === 'app' && shown.url && !own(shown.url)) {
      if (!(await answers(shown.url))) {
        this.down(chatId, shown.url)
        return { error: 'The program is not running any more. Start it again, or ask the team to.' }
      }
      const o: Open = now || { id, chatId, shownId, src: shown.url, kind: 'app', asked: [], online: true, origin: new URL(shown.url).origin }
      this.open.set(id, o)
      return pub(o)
    }
    if (shown.kind !== 'page' || !shown.full) return { error: 'This does not open as a page.' }
    if (now?.site && (await fs.promises.stat(shown.full).catch(() => null))) return pub(now)
    let from: Awaited<ReturnType<typeof siteFolder>> = null
    const base = holder(folders, shown.full)
    if (base) from = await siteFolder(shown.full, base)
    if (!from) return { error: 'The page is not there any more. It may have been moved or deleted.' }
    const site: Site = { id, ...from, online: false, asked: new Set() }
    const o: Open = { id, chatId, shownId, src: siteUrl(site), kind: 'page', asked: [], online: false, site }
    o.stop = watchSite(site.root, (files) => {
      this.frames?.changed(id, files)
      this.byHand(chatId, shownId)
    })
    this.open.get(id)?.stop?.()
    this.open.set(id, o)
    return pub(o)
  }

  private async openOld(chatId: string, shown: Shown, v: number, folders: string[]): Promise<OpenPreview | { error: string }> {
    const files = shown.versions?.find((x) => x.v === v)?.files
    const base = shown.full && holder(folders, shown.full)
    const none = { error: 'Only a picture of this version was kept.' }
    if (shown.kind !== 'page' || !files?.length || !base || !(await this.kept.whole(chatId, files))) return none
    // The folder it is served from has to hold every one of its files, as it did then.
    const now = await siteFolder(shown.full!, base)
    if (!now) return none
    let root = now.root
    const page = path.join(now.root, now.page)
    const places = files.map((f) => ({ at: placeOf(page, f.p), h: f.h }))
    while (places.some((f) => !within(root, f.at)) && path.dirname(root) !== root) root = path.dirname(root)
    const rel = (f: string): string => path.relative(root, f).split(path.sep).join('/')
    const id = createHash('sha256').update(`${this.secret}|${shown.id}|${v}`).digest('hex').slice(0, 24)
    clearTimeout(this.closing.get(id))
    this.closing.delete(id)
    const online = [...this.open.values()].some((o) => o.shownId === shown.id && !o.v && o.online)
    const site: Site = { id, root, page: rel(page), online, asked: new Set(), kept: new Map(places.map((f) => [rel(f.at).toLowerCase(), this.kept.copy(chatId, f.h)!])) }
    const o: Open = { id, chatId, shownId: shown.id, src: siteUrl(site), kind: 'page', asked: [], online, site, v }
    this.open.set(id, o)
    return pub(o)
  }

  /** A page as it was at a moment of the line of time: `then` has the files that were otherwise, by their place below `root`. */
  openThen(chatId: string, shown: Shown, moment: string, root: string, page: string, then: NonNullable<Site['then']>): OpenPreview {
    const id = createHash('sha256').update(`${this.secret}|${shown.id}|${moment}`).digest('hex').slice(0, 24)
    clearTimeout(this.closing.get(id))
    this.closing.delete(id)
    const online = [...this.open.values()].some((o) => o.shownId === shown.id && !o.v && o.online)
    const site: Site = { id, root, page, online, asked: new Set(), then }
    const o: Open = { id, chatId, shownId: shown.id, src: siteUrl(site), kind: 'page', asked: [], online, site, v: -1 }
    this.open.set(id, o)
    return pub(o)
  }

  /** The window left the page. It goes a moment later, unless a frame with it is still there or it is opened again. */
  closePreview(id: string): void {
    if (!this.open.has(id) || this.closing.has(id)) return
    const t = setTimeout(() => {
      this.closing.delete(id)
      if (!this.frames?.shows(id)) this.end(id)
    }, CLOSE_AFTER)
    t.unref?.()
    this.closing.set(id, t)
  }

  private end(id: string): void {
    const o = this.open.get(id)
    if (!o) return
    this.open.delete(id)
    o.stop?.()
    this.frames?.closed(id)
  }

  /** The page asked for something from the web: the window hears of it, and reads it with previewOpen. */
  asked(id: string): void {
    const o = this.open.get(id)
    if (o) this.tell(o.chatId)
  }

  online(id: string, on: boolean): OpenPreview {
    const o = this.open.get(id)
    if (!o) throw new Error('This page is not open any more.')
    if (o.site) {
      o.site.online = !!on
      o.online = !!on
      this.frames?.reload(id)
      if (!o.v) this.phones.online(o.shownId, o.online)
    }
    return pub(o)
  }

  /** The folder an open page or a new picture belongs to. */
  shotDir(chatId: string): string {
    return path.join(this.host.dataDir, 'chats', chatId, 'result')
  }

  // ----- the project's own scripts -----

  devStart(chatId: string, script: string) {
    const folders = this.host.folders(chatId)
    if (!folders) throw new Error('This chat is gone.')
    return this.dev.start(chatId, folders[0], script)
  }

  /** The chat is being deleted. */
  async forget(chatId: string): Promise<void> {
    for (const m of [this.timers, this.telling, this.drawing]) {
      clearTimeout(m.get(chatId))
      m.delete(chatId)
    }
    this.queued.delete(chatId)
    this.ran.delete(chatId)
    this.before.delete(chatId)
    for (const k of this.up) if (k.startsWith(`${chatId}|`)) this.up.delete(k)
    for (const o of [...this.open.values()]) if (o.chatId === chatId) this.end(o.id)
    this.store.forget(chatId)
    this.phones.check(chatId)
    for (const key of [...this.begun.keys()]) if (key.startsWith(`${chatId}|`)) this.begun.delete(key)
    await this.dev.stop(chatId, true)
  }

  async dispose(): Promise<void> {
    this.over = true
    this.phones.off('app')
    for (const m of [this.timers, this.telling, this.closing, this.drawing]) for (const t of m.values()) clearTimeout(t)
    for (const id of [...this.open.keys()]) this.end(id)
    this.store.flush()
    await this.dev.dispose()
  }
}

/** One program of a chat, whichever of its pages an address names. */
const programKey = (chatId: string, url: string): string => `${chatId}|${new URL(url).host.replace('127.0.0.1', 'localhost')}`

const pub = ({ id, chatId, shownId, src, kind, online, site, v }: Open): OpenPreview => ({ id, chatId, shownId, src, kind, online, asked: site ? [...site.asked] : [], ...(v ? { v } : {}) })

export { within }
const holder = (folders: string[], file: string): string | undefined => folders.filter((f) => within(f, file)).sort((a, b) => b.length - a.length)[0]
const reals = async (folders: string[]): Promise<string[]> => (await Promise.all(folders.map((f) => fs.promises.realpath(f).catch(() => '')))).filter(Boolean)

const isFile = (f: string): Promise<boolean> => fs.promises.stat(f).then((s) => s.isFile(), () => false)
const isFolder = (f: string): Promise<boolean> => fs.promises.stat(f).then((s) => s.isDirectory(), () => false)

/** The app's own window while it is being developed: a frame with it would be the app itself. */
const own = (url: string): boolean => {
  const dev = process.env.ELECTRON_RENDERER_URL
  try {
    return !!dev && alike(new URL(dev).origin) === alike(new URL(url).origin)
  } catch {
    return false
  }
}
export const alike = (origin: string): string => origin.replace('//127.0.0.1', '//localhost')

/** Files to look at that changed since a moment, a few folders deep. A home folder or a whole drive is not gone through. */
async function freshFiles(root: string, since: number): Promise<string[]> {
  if (path.dirname(root) === root || !path.relative(root, os.homedir()).startsWith('..') && !path.isAbsolute(path.relative(root, os.homedir()))) return []
  const out: string[] = []
  let seen = 0
  const walk = async (dir: string, depth: number): Promise<void> => {
    const list = await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [])
    const files = list.filter((d) => d.isFile() && worthShowing(path.relative(root, path.join(dir, d.name)))).slice(0, 200)
    await Promise.all(files.map(async (d) => {
      const f = path.join(dir, d.name)
      const st = await fs.promises.stat(f).catch(() => null)
      if (st && Math.max(st.mtimeMs, st.birthtimeMs) >= since) out.push(f)
    }))
    if (depth < 3) for (const d of list) if (d.isDirectory() && seen++ < 400 && !/^(\..*|node_modules|bower_components|vendor|venv|target|coverage|__pycache__)$/i.test(d.name)) await walk(path.join(dir, d.name), depth + 1)
  }
  await walk(root, 0)
  return out
}

async function start(file: string): Promise<string> {
  try {
    const h = await fs.promises.open(file, 'r')
    try {
      const b = Buffer.alloc(64 * 1024)
      return b.toString('utf8', 0, (await h.read(b, 0, b.length, 0)).bytesRead)
    } finally {
      await h.close()
    }
  } catch {
    return ''
  }
}

/** One request to a program on this computer: null when nothing answers, and its page when it has one. */
export function answers(url: string, ms = 2_500): Promise<{ html: string } | null> {
  return new Promise((resolve) => {
    let done = false
    const end = (v: { html: string } | null): void => {
      if (done) return
      done = true
      clearTimeout(t)
      req.destroy()
      resolve(v)
    }
    const req = http.get(url, { headers: { accept: 'text/html,*/*' }, agent: false }, (res) => {
      const html = /html/i.test(String(res.headers['content-type'] || '')) || (res.statusCode || 0) >= 300 && (res.statusCode || 0) < 400
      if (!html) return end({ html: '' })
      let text = ' '
      res.setEncoding('utf8')
      res.on('data', (d: string) => { if ((text += d).length > 32_000) end({ html: text }) })
      res.on('end', () => end({ html: text }))
      res.on('error', () => end({ html: text }))
    })
    req.on('error', () => end(null))
    const t = setTimeout(() => end(null), ms)
  })
}

export { SITE_SCHEME }
