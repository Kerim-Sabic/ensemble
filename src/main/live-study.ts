// The live record of every study ("/learn X"), one file per study, made only from things that happened:
// a page an agent's program says it opened, a note a tool really returned, a proposal, the check's answer.
// It asks no model, opens no page and keeps no page contents. See src/shared/live-study.ts for the shape.
import fs from 'node:fs'
import path from 'node:path'
import type { HubEvent } from '@shared/types'
import type { SkillCheck, SkillFile } from '@shared/skills'
import {
  LIVE_MAX, checked, latestDrafts, linked, log, newStudy, opened, pageAddress, pageCameBack, person, plain, proposed, resultTitles, running, searchPage,
  summary, type LiveDraft, type LivePerson, type LiveStudy, type LiveSummary,
} from '../shared/live-study'
import { relatedStudies, skillTitle, studyAddresses } from '../shared/study-map'
import { saveStudy, studyDigest, studySnapshot, undoStudy } from './cortex/study'
import type { Library } from './cortex/library'
import type { SkillLibrary } from './skills'
import { toolText, type RuntimeEvent, type TeamTool } from './providers/types'
import { readJson, removeJson, uid, writeJson } from './util'

export type LiveWho = Pick<LivePerson, 'id' | 'name' | 'provider'>
type Skills = Pick<SkillLibrary, 'scan' | 'list' | 'studyRevisions'>
export type LiveResult = { ok: true; path?: string } | { ok: false; error: string }

export interface LiveHost {
  dataDir: string
  emit(ev: HubEvent): void
  skills(): Skills
  /** The library the team uses, and whether it writes there by itself. Null: there is none. */
  library(): { lib: Library; auto: boolean } | null
  /** The user asked for a library from the study: makes one and leaves it open. */
  makeLibrary(): boolean
  /** A note was written or removed, for the search index. */
  noted(rel: string): void
  /** Whether anything of this study is still to come: an agent at work or lined up, or held back by an allowance. */
  ahead(s: LiveStudy): 'working' | 'waiting' | null
  now?(): number
}

/** One turn of one agent that belongs to a study. Whatever arrives after it ended has no turn, so it is not recorded. */
interface Turn {
  study: LiveStudy
  who: LivePerson
  /** The piece of work this turn is, so that only its own end closes it. */
  work?: object
  tools: Map<string, { name: string; input: Record<string, unknown> }>
  /** The page this agent's browser showed last. */
  page?: string
}

/** What the hub knows about a turn when it starts. */
export interface TurnFacts {
  chatId: string
  who: LiveWho
  study?: string
  itemIds: string[]
  taskId?: string
  /** The task's title: the angle this agent was given. */
  angle?: string
  /** Tasks whose reports this turn brings back. */
  reports: string[]
  /** The chat is picking up after Ensemble was closed. */
  recovered: boolean
}

const EMIT_MS = 160
const SAVE_MS = 700
const SWEEP_MS = 15_000
const CLOSED = 'Ensemble was closed while this study was running.'

/** The part of the study in a task's title, without the words every one of its tasks shares. */
const angleOf = (title: string | undefined, topic: string): string | undefined => {
  const own = title?.replace(/^\s*study\s*[:·-]\s*/i, '').trim() || ''
  const rest = own.toLowerCase().endsWith(topic.toLowerCase()) ? own.slice(0, -topic.length).replace(/[\s·:,-]+$/, '') : own
  return rest || own || undefined
}

export class LiveStudies {
  private all = new Map<string, LiveStudy>()
  private turns = new Map<string, Turn>()
  private titles = new Map<string, Map<string, string>>()
  private emits = new Map<string, ReturnType<typeof setTimeout>>()
  private saves = new Map<string, ReturnType<typeof setTimeout>>()
  private saving = new Set<string>()
  private lone = new Map<string, number>()
  private sweeper: ReturnType<typeof setInterval> | null = null
  private closing = false
  private root: string

  constructor(private host: LiveHost) {
    this.root = path.join(host.dataDir, 'studies')
    let files: string[] = []
    try {
      files = fs.readdirSync(this.root).filter((f) => /^st[\w-]+\.json$/.test(f))
    } catch {
      /* none yet */
    }
    for (const f of files) {
      const s = readJson<LiveStudy | null>(path.join(this.root, f), null)
      if (!s || s.v !== 1 || !Array.isArray(s.events) || !Array.isArray(s.sources) || s.id + '.json' !== f) continue
      this.all.set(s.id, s)
      if (running(s)) {
        // Nothing is working on it now, whatever the file says. It carries on if its chat does.
        s.cut = true
        this.end(s, 'stopped', CLOSED)
      }
    }
    this.trim()
  }

  private now(): number {
    return this.host.now ? this.host.now() : Date.now()
  }

  // ───────────── reading ─────────────

  list(): LiveSummary[] {
    return [...this.all.values()].sort((a, b) => b.startedAt - a.startedAt).map(summary)
  }

  get(id: string): LiveStudy | null {
    return this.all.get(id) || null
  }

  /** The study an agent is working on right now. */
  of(key: string): string | undefined {
    return this.turns.get(key)?.study.id
  }

  // ───────────── the study and its turns ─────────────

  start(o: { chatId: string; itemId: string; topic: string; lead: LiveWho }): string {
    const s = newStudy({ id: uid('st'), at: this.now(), ...o })
    this.all.set(s.id, s)
    this.trim()
    this.changed(s)
    this.sweeper ??= setInterval(() => this.sweep(), SWEEP_MS)
    this.sweeper.unref?.()
    return s.id
  }

  private find(t: TurnFacts): LiveStudy | null {
    const mine = [...this.all.values()].filter((s) => s.chatId === t.chatId).sort((a, b) => b.startedAt - a.startedAt)
    const s = mine.find((x) => x.id === t.study || t.itemIds.includes(x.itemId) || (!!t.taskId && x.tasks.includes(t.taskId)) || t.reports.some((r) => x.tasks.includes(r)))
    // After a restart the app words the turn itself. The newest study of the chat is what it is about, if that was cut short.
    return s || (t.recovered && mine[0]?.cut ? mine[0] : null)
  }

  turnStart(key: string, t: TurnFacts, work?: object): void {
    this.turns.delete(key)
    const s = this.find(t)
    // A study that ended stays ended, unless a restart cut it short or its own message is sent again after a stop.
    const again = !!s && s.state === 'stopped' && t.itemIds.includes(s.itemId)
    if (!s || (!running(s) && !s.cut && !again)) return
    const at = this.now()
    if (s.cut || again) {
      delete s.cut
      this.reopen(s, at)
    } else if (s.state === 'waiting') {
      s.state = 'running'
      log(s, 'resume', at)
    }
    const known = s.people.some((p) => p.id === t.who.id && (p.angle || p.id === s.lead))
    const who = person(s, t.who, s.seq + 1, t.who.id === s.lead ? undefined : angleOf(t.angle, s.topic))
    if (!known && t.who.id !== s.lead) log(s, 'join', at, { by: who.id, text: who.angle })
    this.turns.set(key, { study: s, who, work, tools: new Map() })
    this.changed(s)
  }

  /** A turn ended, or work that was lined up will not start (then it never had a turn, and `facts` says whose it was). */
  turnEnd(key: string, how: { status: 'done' | 'interrupted' | 'error'; error?: string }, facts: TurnFacts, work?: object): void {
    const t = this.turns.get(key)
    const own = !!t && (!work || !t.work || t.work === work)
    if (own) this.turns.delete(key)
    const s = own ? t.study : this.find(facts)
    if (!s) return
    // The follow-up (a report handed back, a retry, a wait for allowance) is lined up by the hub as this returns.
    setTimeout(() => this.settle(s, how), 0)
  }

  /** The user stopped the chat: a study of it that nothing is left to do for ends here, also one that never got its turn. */
  stopped(chatId: string): void {
    for (const s of this.all.values()) if (s.chatId === chatId && running(s)) setTimeout(() => this.settle(s, { status: 'interrupted' }), 0)
  }

  /** A task handed out by someone at work on a study belongs to it. */
  taskMade(key: string, taskId: string): void {
    const s = this.turns.get(key)?.study
    if (!s || s.tasks.includes(taskId) || s.tasks.length >= 400) return
    s.tasks.push(taskId)
    this.save(s)
  }

  private settle(s: LiveStudy, how: { status: 'done' | 'interrupted' | 'error'; error?: string }): void {
    if (this.closing || !running(s) || !this.all.has(s.id)) return
    const working = [...this.turns.values()].some((t) => t.study === s)
    const drafts = latestDrafts(s)
    const passed = drafts.length > 0 && drafts.every((d) => d.check?.ok)
    const ahead = working ? 'working' : this.host.ahead(s)
    if (ahead === 'waiting' && how.status !== 'interrupted' && !(passed && how.status === 'done')) {
      if (s.state !== 'waiting') {
        s.state = 'waiting'
        log(s, 'pause', this.now(), { text: 'Waiting for an allowance to refill' })
        this.changed(s)
      }
      return
    }
    if (ahead === 'working') return
    if (how.status === 'interrupted') return this.finish(s, 'stopped', passed ? 'You stopped it after the check had passed.' : 'You stopped it before it was done.')
    if (passed) return this.finish(s, 'finished')
    const last = drafts.find((d) => !d.check?.ok)
    if (how.status === 'error') return this.finish(s, 'failed', plain(how.error || 'The agent stopped with an error.', 200))
    this.finish(s, 'failed', !drafts.length ? 'It ended without proposing a skill.' : last?.check ? 'The last version did not pass the check, so the team does not use it.' : 'The proposal was never checked.')
  }

  /** A study nobody is on any more (its agent was sent home, a task was called off) does not run for ever. */
  private sweep(): void {
    let live = false
    for (const s of this.all.values()) {
      if (!running(s)) continue
      live = true
      if ([...this.turns.values()].some((t) => t.study === s) || this.host.ahead(s)) this.lone.delete(s.id)
      else if ((this.lone.get(s.id) || 0) >= 1) this.settle(s, { status: 'done' })
      else this.lone.set(s.id, (this.lone.get(s.id) || 0) + 1)
    }
    if (!live && this.sweeper) {
      clearInterval(this.sweeper)
      this.sweeper = null
    }
  }

  private reopen(s: LiveStudy, at: number): void {
    s.state = 'running'
    delete s.why
    delete s.endedAt
    log(s, 'resume', at)
    this.sweeper ??= setInterval(() => this.sweep(), SWEEP_MS)
    this.sweeper.unref?.()
  }

  private end(s: LiveStudy, state: 'finished' | 'stopped' | 'failed', why?: string): void {
    s.state = state
    s.why = why
    s.endedAt = this.now()
    log(s, 'end', s.endedAt, { text: why })
    this.titles.delete(s.id)
    this.lone.delete(s.id)
  }

  private finish(s: LiveStudy, state: 'finished' | 'stopped' | 'failed', why?: string): void {
    this.end(s, state, why)
    this.changed(s)
    this.saveNow(s)
  }

  // ───────────── what the agents did ─────────────

  /** Every step of an agent's program while its turn runs (AgentSession drops anything later). */
  step(key: string, ev: RuntimeEvent): void {
    const t = this.turns.get(key)
    if (!t) return
    if (ev.type === 'tool-start') {
      // The team's own tools are watched where they run (tool below), which every program reports the same way.
      if (/^mcp__team__/.test(ev.name)) return
      if (!/^(?:WebSearch|WebFetch|web_search|web_fetch|Read)$/.test(ev.name)) return
      t.tools.set(ev.id, { name: ev.name, input: fields(ev.input) })
    } else if (ev.type === 'tool-input') {
      const open = t.tools.get(ev.id)
      if (open) open.input = fields(ev.input)
    } else if (ev.type === 'tool-end') {
      const call = t.tools.get(ev.id)
      t.tools.delete(ev.id)
      if (call) this.webStep(t, call, ev.output, ev.isError)
    }
  }

  private webStep(t: Turn, call: { name: string; input: Record<string, unknown> }, output: string, isError: boolean): void {
    const { study: s, who } = t
    const at = this.now()
    if (call.name === 'Read') {
      const file = call.input.file_path
      const lib = !isError && typeof file === 'string' && /\.md$/i.test(file) ? this.host.library()?.lib : null
      if (!lib) return
      const rel = path.relative(lib.root, path.resolve(String(file)))
      if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) this.readNote(t, rel.split(path.sep).join('/'))
      return
    }
    const search = /search/i.test(call.name)
    // ChatGPT opens pages with the same tool it searches with, and says which of the two it was (providers/codex.ts).
    const reported = search && typeof call.input.opened === 'string' ? call.input.opened : null
    if (search && !reported) {
      if (isError) return
      this.searched(t, call.input.query, output)
      return
    }
    const raw = reported ?? addressIn(call.input)
    const url = pageAddress(raw)
    if (!url) {
      // Gemini's program can read a page without naming it. Said as it is, never guessed from the words around it.
      if (raw === null && !isError && output.trim()) {
        who.unnamed = (who.unnamed || 0) + 1
        log(s, 'unnamed', at, { by: who.id })
        this.changed(s)
      }
      return
    }
    if (isError || (!reported && !pageCameBack(output))) {
      log(s, 'missed', at, { by: who.id, text: plain(new URL(url).hostname.replace(/^www\./, ''), 80) })
      this.changed(s)
      return
    }
    opened(s, who, url, at, { title: this.titles.get(s.id)?.get(url), unconfirmed: !!reported })
    this.changed(s)
  }

  private searched(t: Turn, query: unknown, output = ''): void {
    const { study: s, who } = t
    const words = plain(query, 140)
    if (words) {
      who.searches++
      log(s, 'search', this.now(), { by: who.id, text: words })
    }
    const names = this.titles.get(s.id) || new Map<string, string>()
    for (const [url, title] of resultTitles(output)) if (names.size < 1000) names.set(url, title)
    this.titles.set(s.id, names)
    if (words) this.changed(s)
  }

  private readNote(t: Turn, rel: string): void {
    const title = rel.replace(/\.md$/i, '').split('/').pop() || rel
    if (linked(t.study, { kind: 'note', ref: rel, title, why: 'read', by: t.who.id }, this.now())) this.changed(t.study)
  }

  /** A team tool that also tells the study what it gave back. */
  watch(key: string, tool: TeamTool): TeamTool {
    if (!/^(?:vault_read|vault_context|skill_read|watch_video|browser|your_browser)$/.test(tool.name)) return tool
    return {
      ...tool,
      run: async (args, signal) => {
        const turn = this.turns.get(key)
        const out = await tool.run(args, signal)
        // The reply may have been stopped, and another begun, while a page was loading.
        if (turn && this.turns.get(key) === turn) this.tool(key, tool.name, args, toolText(out), typeof out !== 'string' && out.isError === true)
        return out
      },
    }
  }

  /** One of the team's own tools, after it ran. `text` is what the agent was given back. */
  tool(key: string, name: string, args: Record<string, unknown>, text: string, isError: boolean): void {
    const t = this.turns.get(key)
    if (!t || isError) return
    const s = t.study
    if (name === 'vault_read') {
      const m = /^<note path="([^"\r\n]+)"/.exec(text)
      if (m) this.readNote(t, m[1])
    } else if (name === 'vault_context') {
      for (const m of [...text.matchAll(/^(.+?\.md)(?: › .*)? \(lines \d+-\d+\)$/gm)].slice(0, 12)) this.readNote(t, m[1])
    } else if (name === 'skill_read') {
      const m = /^<skill name="([a-z0-9-]+)"/.exec(text)
      if (m && linked(s, { kind: 'skill', ref: m[1], title: skillTitle(m[1]), why: 'read', by: t.who.id }, this.now())) this.changed(s)
    } else if (name === 'watch_video') {
      const url = pageAddress(args.url)
      if (url) {
        opened(s, t.who, url, this.now(), { how: 'video' })
        this.changed(s)
      }
    } else if (name === 'browser' || name === 'your_browser') {
      // Only the page that really stood in the browser counts, by its own address. In the person's own browser, only pages the agent opened itself.
      if (name === 'your_browser' && !/^(?:open|new_tab)$/.test(String(args.action))) return
      if (!/^(?:open|new_tab|click|type|press|back|forward|look|read)$/.test(String(args.action))) return
      const m = /^<page title="([^\r\n]*)" address="([^"\r\n]+)">$/m.exec(text)
      const url = m && pageAddress(m[2])
      if (!m || !url || t.page === url) return
      t.page = url
      const query = searchPage(url)
      if (query) return this.searched(t, query)
      opened(s, t.who, url, this.now(), { title: m[1] })
      this.changed(s)
    }
  }

  /**
   * What skill_propose tells as it goes: the skill as it was written, then the check's answer. The study is the one
   * the call was made in. After a failed study, the same skill proposed again in that chat carries it on.
   */
  proposing(key: string, chatId: string, who: LiveWho, name: string): { draft(file: SkillFile): void; checked(file: SkillFile, c: SkillCheck): void } {
    let study = this.turns.get(key)?.study
    const carryOn = (): void => {
      if (study) return
      study = [...this.all.values()].filter((x) => x.chatId === chatId && x.state === 'failed' && x.drafts.some((d) => d.name === name)).sort((a, b) => b.startedAt - a.startedAt)[0]
      if (!study) return
      this.reopen(study, this.now())
      this.turns.set(key, { study, who: person(study, who), tools: new Map() })
    }
    let draft: LiveDraft | undefined
    return {
      draft: (file) => {
        carryOn()
        // Stopped while the call was on its way: nothing was proposed as far as this study goes.
        if (!study || !running(study)) return
        draft = proposed(study, person(study, who), file, this.now())
        this.changed(study)
      },
      checked: (file, c) => {
        if (!study || !draft || !this.all.has(study.id)) return
        const late = !running(study)
        // A check cannot be called back. When it passes after Stop, the skill is in use, so that is what is said.
        checked(study, draft, file, c, late)
        this.changed(study)
        if (c.ok) void this.keep(study, file.meta.name, late)
        else if (late) this.saveNow(study)
      },
    }
  }

  // ───────────── the note ─────────────

  private async keep(s: LiveStudy, skill: string, late: boolean): Promise<void> {
    const lib = this.host.library()
    await this.links(s, skill, lib?.lib || null)
    if (!lib) s.offer = 'library'
    else if (!lib.auto || late) s.offer = 'save'
    else {
      const r = await this.write(s, skill)
      if (!r.ok) s.offer = 'save'
    }
    this.changed(s)
    if (!running(s)) this.saveNow(s)
  }

  /** Notes and skills that cite a source this skill lists: the exact address on both sides, nothing looser. */
  private async links(s: LiveStudy, skill: string, lib: Library | null): Promise<void> {
    try {
      await lib?.prepareStudyLinks()
      const snap = studySnapshot(this.host.skills(), lib, skill)
      const now = snap?.revisions.find((r) => r.role === 'current')
      const draft = s.drafts.filter((d) => d.name === skill).pop()
      if (!snap || !now || !draft) return
      for (const n of relatedStudies(now, snap.neighbors).slice(0, 24)) {
        if (n.copy) continue
        const sources = [...new Set(n.refs.map((r) => draft.listed[r - 1]?.source).filter((x): x is string => !!x))]
        if (sources.length) linked(s, { kind: n.kind, ref: n.ref, title: n.title, why: 'shared', sources }, this.now())
      }
    } catch {
      /* The library cannot be read right now: the study is no less true without the links. */
    }
  }

  /** The note itself, through the one safe way a study is ever written (cortex/study.ts): it never replaces anything. */
  private async write(s: LiveStudy, skill: string): Promise<LiveResult> {
    const busy = s.id + skill
    if (this.saving.has(busy)) return { ok: false, error: 'It is being saved.' }
    this.saving.add(busy)
    try {
      const lib = this.host.library()?.lib
      if (!lib) return { ok: false, error: 'There is no library open.' }
      let error = 'The skill is no longer in use, so there is nothing to save.'
      // A file changed between the look and the write is an ordinary thing while a team works. Once more, then it is said.
      for (let go = 0; go < 2; go++) {
        await lib.prepareStudyLinks()
        const preview = studySnapshot(this.host.skills(), lib, skill)?.preview
        if (!preview) break
        const r = saveStudy(this.host.skills(), lib, skill, preview.fingerprint)
        if (r.ok) {
          const title = 'Study: ' + skillTitle(skill)
          for (const n of s.notes) if (n.path === r.path) n.undone = true
          s.notes.push({ skill, path: r.path, title, library: fs.realpathSync(lib.root), hash: studyDigest(preview.content), made: !r.existing })
          linked(s, { kind: 'note', ref: r.path, title, why: 'saved' }, this.now())
          delete s.offer
          if (!r.existing) this.host.noted(r.path)
          return { ok: true, path: r.path }
        }
        error = r.error
        if (!/changed/.test(error)) break
      }
      log(s, 'unsaved', this.now(), { text: error })
      return { ok: false, error }
    } catch {
      return { ok: false, error: 'The note could not be saved. Check the library folder.' }
    } finally {
      this.saving.delete(busy)
    }
  }

  /** The user asks for the note: into the library there is, or into a new one when there is none and they said so. */
  async saveNote(id: string, makeLibrary = false): Promise<LiveResult> {
    const s = this.all.get(String(id))
    if (!s) return { ok: false, error: 'That study is no longer here.' }
    const ready = latestDrafts(s).filter((d) => d.check?.ok && !s.notes.some((n) => n.skill === d.name && !n.undone))
    if (!ready.length) return { ok: false, error: 'Only a skill that passed its check is saved as a note.' }
    if (!this.host.library() && !(makeLibrary && this.host.makeLibrary())) return { ok: false, error: 'There is no library yet.' }
    let last: LiveResult = { ok: false, error: 'There was nothing to save.' }
    for (const d of ready) {
      await this.links(s, d.name, this.host.library()?.lib || null)
      last = await this.write(s, d.name)
      if (!last.ok) break
    }
    if (!last.ok) s.offer = this.host.library() ? 'save' : 'library'
    this.changed(s)
    this.saveNow(s)
    return last
  }

  undoNote(id: string): LiveResult {
    const s = this.all.get(String(id))
    const note = s && [...s.notes].reverse().find((n) => !n.undone && n.made)
    if (!s || !note) return { ok: false, error: 'There is no note of this study to remove.' }
    const r = undoStudy(this.host.library()?.lib || null, note)
    if (!r.ok) return r
    note.undone = true
    s.offer = 'save'
    const link = s.links.find((l) => l.why === 'saved' && l.ref === note.path)
    const seq = log(s, 'undone', this.now(), { ref: link?.id })
    if (link) link.gone = seq
    this.host.noted(note.path)
    this.changed(s)
    this.saveNow(s)
    return { ok: true }
  }

  // ───────────── keeping it ─────────────

  /** The chat was deleted: what was asked and read in it goes too. The skill and the note are the user's and stay. */
  drop(chatId: string): void {
    for (const [k, t] of this.turns) if (t.study.chatId === chatId) this.turns.delete(k)
    for (const s of [...this.all.values()]) if (s.chatId === chatId) this.forget(s)
  }

  private forget(s: LiveStudy): void {
    this.all.delete(s.id)
    clearTimeout(this.saves.get(s.id))
    this.saves.delete(s.id)
    clearTimeout(this.emits.get(s.id))
    this.emits.delete(s.id)
    this.titles.delete(s.id)
    removeJson(this.file(s))
    this.host.emit({ type: 'study-gone', id: s.id })
  }

  private trim(): void {
    const old = [...this.all.values()].filter((s) => !running(s) && !s.cut).sort((a, b) => b.startedAt - a.startedAt)
    for (const s of old.slice(LIVE_MAX.kept)) this.forget(s)
  }

  private file(s: LiveStudy): string {
    return path.join(this.root, s.id + '.json')
  }

  private save(s: LiveStudy): void {
    if (this.saves.has(s.id) || !this.all.has(s.id)) return
    const t = setTimeout(() => this.saveNow(s), SAVE_MS)
    t.unref?.()
    this.saves.set(s.id, t)
  }

  private saveNow(s: LiveStudy): void {
    clearTimeout(this.saves.get(s.id))
    this.saves.delete(s.id)
    if (this.all.has(s.id)) writeJson(this.file(s), s)
  }

  /** A busy team is a few updates a second to the window and one write, however much it reads. */
  private changed(s: LiveStudy): void {
    this.save(s)
    if (this.emits.has(s.id)) return
    const t = setTimeout(() => {
      this.emits.delete(s.id)
      if (this.all.has(s.id)) this.host.emit({ type: 'study', study: summary(s), record: structuredClone(s) })
    }, EMIT_MS)
    t.unref?.()
    this.emits.set(s.id, t)
  }

  /** Before the app closes: written as running, so the next start says it was cut short rather than that someone stopped it. */
  flush(): void {
    for (const id of [...this.saves.keys()]) {
      const s = this.all.get(id)
      if (s) this.saveNow(s)
    }
  }

  close(): void {
    this.closing = true
    this.flush()
    if (this.sweeper) clearInterval(this.sweeper)
    for (const t of this.emits.values()) clearTimeout(t)
    this.emits.clear()
    this.turns.clear()
  }
}

const fields = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

/** The address in a web-read call: named as one, or the only link in what was asked. Null when there is none. */
function addressIn(input: Record<string, unknown>): string | null {
  for (const [k, v] of Object.entries(input)) if (/^(?:url|uri|link|address|target_?url)$/i.test(k) && typeof v === 'string' && v.trim()) return v
  const links = Object.values(input).flatMap((v) => (typeof v === 'string' ? studyAddresses(v) : []))
  return new Set(links).size === 1 ? links[0] : null
}
