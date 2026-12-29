// The live record of every study ("/learn X"), one file per study, made only from things that happened:
// a page an agent's program says it opened, a note a tool really returned, a proposal, the check's answer.
// It asks no model, opens no page and keeps no page contents. See src/shared/live-study.ts for the shape.
import fs from 'node:fs'
import path from 'node:path'
import type { HubEvent } from '@shared/types'
import type { SkillCheck, SkillFile } from '@shared/skills'
import {
  LIVE_MAX, checked, latestDrafts, linked, log, newStudy, opened, pageAt, pageCameBack, pageRefused, person, plain, proposed, resultTitles, running, searchPage,
  sharesSubject, subject, summary, type LiveDraft, type LivePerson, type LiveStudy, type LiveSummary,
} from '../shared/live-study'
import { relatedStudies, skillTitle, studyAddresses } from '../shared/study-map'
import { sampleCaptionLabel } from '../shared/youtube'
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
  library(chatId?: string): { lib: Library; auto: boolean } | null
  /** The user asked for a library from the study: makes one and leaves it open. */
  makeLibrary(): boolean
  /** A note was written or removed, for the search index. */
  noted(rel: string): void
  /** Whether anything of this study is still to come: an agent at work or lined up, or held back by an allowance. */
  ahead(s: LiveStudy): 'working' | 'waiting' | null
  now?(): number
}

/**
 * One turn of one agent that belongs to a study. It is kept after its end for the helpers it left running in the
 * agent's program, and for what the program does by itself once they report back.
 */
interface Turn {
  study: LiveStudy
  who: LivePerson
  /** The piece of work this turn is, so that only its own end closes it. */
  work?: object
  tools: Map<string, { name: string; input: Record<string, unknown> }>
  /** The steps that started helpers: what carries one of these as its parent belongs here, whenever it arrives. */
  helpers: Set<string>
  /** The helpers still at work, as the program last said, and whether it is acting on what one of them brought back. */
  open: number
  waking: boolean
  /** The program was let go: whatever was still out never comes back. */
  lost?: boolean
  /** When anything was last heard from them. */
  heard: number
  /** The page this agent's browser showed last. */
  page?: string
  /** What the person asked about in between that has nothing to do with the study. */
  aside?: string[]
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
}

const EMIT_MS = 160
const SAVE_MS = 700
const SWEEP_MS = 15_000
const CLOSED = 'Ensemble was closed while this study was running.'
/** How long nothing may be heard before something is taken for lost: a helper at work, a program acting on a report, a check. */
const QUIET = { helper: 10 * 60_000, waking: 3 * 60_000, check: 6 * 60_000 } as const
const HELPER = /^(?:Agent|Task|Workflow)$/

/** The part of the study in a task's title, without the words every one of its tasks shares. */
const angleOf = (title: string | undefined, topic: string): string | undefined => {
  const own = title?.replace(/^\s*study\s*[:·-]\s*/i, '').trim() || ''
  const rest = own.toLowerCase().endsWith(topic.toLowerCase()) ? own.slice(0, -topic.length).replace(/[\s·:,-]+$/, '') : own
  return rest || own || undefined
}

export class LiveStudies {
  private all = new Map<string, LiveStudy>()
  private turns = new Map<string, Turn>()
  /** Agents with any turn under way, also one that belongs to no study. */
  private busy = new Set<string>()
  /** The last turn of a study an agent had, after it ended by itself. */
  private past = new Map<string, Turn>()
  /** Checks that have not answered yet, and since when. */
  private checks = new Map<LiveDraft, { study: LiveStudy; since: number }>()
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
      if (!s || s.v !== 2 || !Array.isArray(s.events) || !Array.isArray(s.sources) || s.id + '.json' !== f) continue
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
    return this.on(key)?.study.id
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

  /** The turn that what an agent does now belongs to: the one under way, or the last one while its helpers are out. */
  private on(key: string): Turn | undefined {
    return this.turns.get(key) || (this.busy.has(key) ? undefined : this.past.get(key))
  }

  /** The study a turn is about: only by its own message, its tasks or their reports, never by being in the same chat. */
  private find(t: TurnFacts): LiveStudy | null {
    const mine = [...this.all.values()].filter((s) => s.chatId === t.chatId).sort((a, b) => b.startedAt - a.startedAt)
    return mine.find((x) => x.id === t.study || t.itemIds.includes(x.itemId) || (!!t.taskId && x.tasks.includes(t.taskId)) || t.reports.some((r) => x.tasks.includes(r))) || null
  }

  turnStart(key: string, t: TurnFacts, work?: object): void {
    this.turns.delete(key)
    this.busy.add(key)
    const s = this.find(t)
    // A study that ended stays ended, unless a restart cut it short or its own message is sent again after a stop.
    const again = !!s && s.state === 'stopped' && (t.itemIds.includes(s.itemId) || s.why === CLOSED)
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
    const now: Turn = { study: s, who, work, tools: new Map(), helpers: new Set(), open: 0, waking: false, heard: at }
    // A helper from the turn before is still this study's.
    const before = this.past.get(key)
    if (before?.study === s) {
      now.helpers = before.helpers
      if (!before.lost) now.open = before.open
      this.past.delete(key)
    }
    this.turns.set(key, now)
    this.changed(s)
  }

  /** A turn ended, or work that was lined up will not start (then it never had a turn, and `facts` says whose it was). */
  turnEnd(key: string, how: { status: 'done' | 'interrupted' | 'error'; error?: string }, facts: TurnFacts, work?: object): void {
    const t = this.turns.get(key)
    const own = !!t && (!work || !t.work || t.work === work)
    if (own) {
      this.turns.delete(key)
      if (how.status === 'interrupted') this.past.delete(key)
      else this.past.set(key, { ...t, heard: this.now() })
    }
    if (own || !t) this.busy.delete(key)
    const s = own ? t.study : this.find(facts)
    if (!s) return
    // The follow-up (a report handed back, a retry, a wait for allowance) is lined up by the hub as this returns.
    setTimeout(() => this.settle(s, how), 0)
  }

  /** The person went on to something else: a study a restart cut short is over, and nothing later is taken for it. */
  movedOn(chatId: string): void {
    for (const s of this.all.values()) if (s.chatId === chatId && s.cut) {
      delete s.cut
      this.changed(s)
    }
  }

  /** Words of the person's that went into the turn under way. A question about something else is not part of the study. */
  said(key: string, text: string): void {
    const t = this.turns.get(key)
    if (!t || !text.includes('?') || /\b(?:also|include|stud(?:y|ies)|sources?|skill|learn)\b/i.test(text)) return
    const asked = subject(text)
    if (!asked.length || sharesSubject(asked, this.about(t))) return
    t.aside = [...new Set([...(t.aside || []), ...asked])].slice(-60)
  }

  private about(t: Turn): string[] {
    return subject([t.study.topic, ...t.study.people.map((p) => p.angle || ''), ...t.study.drafts.map((d) => d.name)].join(' '))
  }

  /** Whether a step answers a question the person asked in between: it has that question's words and none of the study's. */
  private beside(t: Turn, ...what: string[]): boolean {
    if (!t.aside?.length) return false
    const it = subject(what.join(' ').replace(/https?:\/\/|www\.|\.(?:com|org|net|html?)\b/g, ' '))
    return sharesSubject(it, t.aside) && !sharesSubject(it, this.about(t))
  }

  /** Whether helpers this turn left behind are still at work, or its program is acting on what they brought. */
  private held(t: Turn): boolean {
    const quiet = this.now() - t.heard
    return !t.lost && (t.open > 0 && quiet < QUIET.helper) || (t.waking && quiet < QUIET.waking)
  }

  /** An agent's program is kept while a study still waits for its helpers (session.ts lets an idle one go). */
  waits(key: string): boolean {
    const t = this.past.get(key)
    return !!t && running(t.study) && this.held(t)
  }

  /** What of the study the app itself can see is still to come, besides turns: helpers in a program, a check. */
  private pending(s: LiveStudy): boolean {
    return [...this.past.values()].some((t) => t.study === s && this.held(t)) || [...this.checks.values()].some((c) => c.study === s && this.now() - c.since < QUIET.check)
  }

  /** The user stopped the chat: a study of it that nothing is left to do for ends here, also one that never got its turn. */
  stopped(chatId: string): void {
    for (const [k, t] of this.past) if (t.study.chatId === chatId) this.past.delete(k)
    for (const s of this.all.values()) if (s.chatId === chatId && running(s)) setTimeout(() => this.settle(s, { status: 'interrupted' }), 0)
  }

  /** One message has gone to another chat: only the study it asked for ends with it. */
  stoppedFor(chatId: string, itemId: string): void {
    for (const s of this.all.values()) if (s.chatId === chatId && s.itemId === itemId && running(s)) setTimeout(() => this.settle(s, { status: 'interrupted' }), 0)
  }

  /** A task handed out by someone at work on a study belongs to it. */
  taskMade(key: string, taskId: string): void {
    const s = this.on(key)?.study
    if (!s || !running(s) || s.tasks.includes(taskId) || s.tasks.length >= 400) return
    s.tasks.push(taskId)
    this.save(s)
  }

  private settle(s: LiveStudy, how: { status: 'done' | 'interrupted' | 'error'; error?: string }): void {
    if (this.closing || !running(s) || !this.all.has(s.id)) return
    const working = [...this.turns.values()].some((t) => t.study === s)
    const drafts = latestDrafts(s)
    const passed = drafts.length > 0 && drafts.every((d) => d.check?.ok)
    const ahead = working || (how.status !== 'interrupted' && this.pending(s)) ? 'working' : this.host.ahead(s)
    if (ahead === 'waiting' && how.status !== 'interrupted' && !(passed && how.status === 'done')) {
      if (s.state !== 'waiting') {
        s.state = 'waiting'
        log(s, 'pause', this.now(), { text: 'Waiting for an allowance to refill' })
        this.changed(s)
      }
      return
    }
    if (ahead === 'working') return
    if (how.status === 'interrupted') return passed ? this.finish(s, 'finished', 'You stopped it after the check had passed. The skill is in use.') : this.finish(s, 'stopped', 'You stopped it before it was done.')
    if (passed) return this.finish(s, 'finished')
    if (how.status === 'error') return this.finish(s, 'failed', plain(how.error || 'The agent stopped with an error.', 200))
    this.finish(s, 'failed', this.unlearned(s))
  }

  /** Why a study that ended by itself taught the team nothing. */
  private unlearned(s: LiveStudy): string {
    const open = latestDrafts(s).find((d) => !d.check?.ok)
    if (open) return open.check ? 'The last version did not pass the check, so the team does not use it.' : 'The check of the last version gave no answer, so the team does not use it.'
    if ([...this.past.values()].some((t) => t.study === s && (t.open || t.waking))) return 'It ended without proposing a skill. A helper it left working in the background never reported back.'
    const other = s.drafts.filter((d) => d.aside).pop()
    return other ? `It ended without proposing a skill about this. “${skillTitle(other.name)}” is about something else.` : 'It ended without proposing a skill.'
  }

  /** The check answered after the study had ended: how it ended, why, and its line in the chat are all told anew. */
  private late(s: LiveStudy): void {
    const drafts = latestDrafts(s)
    const stopped = s.state === 'stopped'
    if (drafts.every((d) => d.check?.ok)) this.end(s, 'finished', stopped ? 'You stopped it while the check was running. The check then passed, so the skill is in use.' : 'The check passed after the last reply had ended.')
    else if (stopped) this.end(s, 'stopped', 'You stopped it while the check was running. The check then did not pass, so the skill is not in use.')
    else this.end(s, 'failed', this.unlearned(s))
  }

  /** A study nobody is on any more (its agent was sent home, a task was called off) does not run for ever. */
  private sweep(): void {
    let live = false
    for (const s of this.all.values()) {
      if (!running(s)) continue
      live = true
      if ([...this.turns.values()].some((t) => t.study === s) || this.pending(s) || this.host.ahead(s)) this.lone.delete(s.id)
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

  /** Every step of an agent's program, also between its turns: a helper it left running works on after the reply. */
  step(key: string, ev: RuntimeEvent): void {
    if (ev.type === 'background') return this.background(key, ev)
    if (ev.type === 'exit') return this.background(key, { helpers: [], gone: true })
    if (ev.type !== 'tool-start' && ev.type !== 'tool-input' && ev.type !== 'tool-end' && ev.type !== 'tool-heartbeat') return
    const now = this.turns.get(key)
    const past = this.past.get(key)
    const parent = ev.type === 'tool-start' ? ev.parentId : undefined
    const t = ev.type === 'tool-start'
      ? parent ? [now, past].find((x) => x?.helpers.has(parent)) || now : this.on(key)
      : [now, past].find((x) => x?.tools.has(ev.id) || x?.helpers.has(ev.id))
    if (!t) return
    t.heard = this.now()
    if (ev.type === 'tool-start') {
      if (parent) t.helpers.add(parent)
      if (HELPER.test(ev.name)) t.helpers.add(ev.id)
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
      if (call && this.carriesOn(t)) this.webStep(t, call, ev.output, ev.isError)
    }
  }

  /** A helper nobody knew was still out brings something after the study was called over: then it was not over. */
  private carriesOn(t: Turn): boolean {
    if (!running(t.study) && t.study.state === 'failed') {
      this.reopen(t.study, this.now())
      t.open ||= 1
    }
    return running(t.study)
  }

  /** The agent's program said which helpers are still at work, or it is gone and nothing of them will come. */
  private background(key: string, ev: { helpers: string[]; waking?: string | null; gone?: boolean; stopped?: boolean }): void {
    // Stopped by the person: the hub says so for the whole study (stopped above).
    if (ev.stopped) return void this.past.delete(key)
    for (const t of [this.turns.get(key), this.past.get(key)]) {
      if (!t) continue
      const was = t.open > 0 || t.waking
      const open = ev.helpers.filter((id) => t.helpers.has(id)).length
      if (ev.gone) {
        // Still counted, as something that never came back: the reason the study ends with.
        t.lost = true
      } else {
        t.open = open
        t.lost = false
        if (ev.waking !== undefined) t.waking = !!ev.waking && t.helpers.has(ev.waking)
        if (was || open) t.heard = this.now()
      }
      if (was && this.past.get(key) === t && !this.held(t)) setTimeout(() => this.settle(t.study, { status: 'done' }), 0)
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
    const reading = search && call.input.reading === true
    const named = search ? (typeof call.input.opened === 'string' ? [call.input.opened] : []) : addressesIn(call.input)
    if (search && !reading) {
      if (isError) return
      const queries = Array.isArray(call.input.queries) ? call.input.queries.filter((q): q is string => typeof q === 'string') : []
      for (const q of new Set(queries.length ? queries : [call.input.query])) if (!this.beside(t, String(q ?? ''))) this.searched(t, q)
      this.names(s, output)
      return
    }
    if (named.some((a) => this.beside(t, decodeURI(a.replace(/%(?![0-9a-f]{2})/gi, '%25'))))) return
    const pages = named.map(pageAt).filter((x): x is NonNullable<typeof x> => !!x)
    if (!pages.length) {
      // A program can read a page without naming it. Said as it is, never guessed from the words around it.
      if (!named.length && !isError && (reading || output.trim())) {
        who.unnamed = (who.unnamed || 0) + 1
        log(s, 'unnamed', at, { by: who.id })
        this.changed(s)
      }
      return
    }
    // One answer for several addresses does not say which of them came back.
    const asked = reading || pages.length > 1
    for (const page of pages) {
      if (isError || (!asked && !pageCameBack(output))) log(s, 'missed', at, { by: who.id, text: plain(new URL(page.url).hostname.replace(/^www\./, ''), 80) })
      else opened(s, who, page, at, { title: this.titles.get(s.id)?.get(page.url + (page.mark || '')), asked })
    }
    this.changed(s)
  }

  private searched(t: Turn, query: unknown): void {
    const { study: s, who } = t
    const words = plain(query, 140)
    if (!words) return
    who.searches++
    log(s, 'search', this.now(), { by: who.id, text: words })
    this.changed(s)
  }

  private names(s: LiveStudy, output: string): void {
    const names = this.titles.get(s.id) || new Map<string, string>()
    for (const [url, title] of resultTitles(output)) if (names.size < 1000) names.set(url, title)
    this.titles.set(s.id, names)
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
        const turn = this.on(key)
        const out = await tool.run(args, signal)
        // The reply may have been stopped, and another begun, while a page was loading.
        if (turn && this.on(key)?.study === turn.study) {
          const noFrames = tool.name === 'watch_video' && (typeof out === 'string' || !out.images?.length)
          this.tool(key, tool.name, args, toolText(out), noFrames || (typeof out !== 'string' && out.isError === true))
        }
        return out
      },
    }
  }

  /** One of the team's own tools, after it ran. `text` is what the agent was given back. */
  tool(key: string, name: string, args: Record<string, unknown>, text: string, isError: boolean): void {
    const t = this.on(key)
    if (!t) return
    t.heard = this.now()
    if (isError || !this.carriesOn(t)) return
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
      const page = pageAt(args.url)
      // A successful sample names the video first. Older records have no caption status.
      const m = /^YouTube player captured pictures from "(.+?)"(?: by .*)? \(/.exec(text)
      if (page && m && !this.beside(t, m[1])) {
        const first = opened(s, t.who, page, this.now(), { how: 'video', title: m[1] })
        const event = s.events.at(-1)
        if (first && event?.seq === s.seq && event.kind === 'open') {
          // A source listed in a draft before it was sampled already had an entry without a method.
          const source = s.sources.find(x => x.id === event.ref)
          if (source) source.how = 'video'
          event.text = sampleCaptionLabel(text)
        }
        this.changed(s)
      }
    } else if (name === 'browser' || name === 'your_browser') {
      // Only the page that really stood in the browser counts, by its own address, whatever step it came with.
      const m = /^<page title="([^\r\n]*)" address="([^"\r\n]+)">$/m.exec(text)
      const page = m && pageAt(m[2])
      if (!m || !page || t.page === m[2]) return
      t.page = m[2]
      if (name === 'your_browser') {
        // The person's own browser holds their mail and their accounts: only pages the agent opened itself, and only the site.
        if (!/^(?:open|new_tab)$/.test(String(args.action)) || searchPage(m[2]) || pageRefused(m[1], m[2])) return
        opened(s, t.who, { url: new URL(page.url).origin + '/' }, this.now(), { own: true })
        this.changed(s)
        return
      }
      const query = searchPage(m[2])
      if (this.beside(t, m[1], query || page.url)) return
      if (query) return this.searched(t, query)
      if (pageRefused(m[1], m[2])) log(s, 'missed', this.now(), { by: t.who.id, text: plain(new URL(page.url).hostname.replace(/^www\./, ''), 80) })
      else opened(s, t.who, page, this.now(), { title: m[1] })
      this.changed(s)
    }
  }

  /**
   * What skill_propose tells as it goes: the skill as it was written, then the check's answer. The study is the one
   * the call was made in. After a failed study, the same skill proposed again in that chat carries it on.
   */
  proposing(key: string, chatId: string, who: LiveWho, name: string): { draft(file: SkillFile): void; checked(file: SkillFile, c: SkillCheck): void } {
    let study = this.on(key)?.study
    const carryOn = (file: SkillFile): void => {
      const about = (x: LiveStudy): boolean => sharesSubject(subject(x.topic), subject(file.meta.name + ' ' + file.meta.description))
      // A helper's work can come to its proposal while the agent is already on something else.
      study ??= [...this.all.values()].filter((x) => x.chatId === chatId && ((x.state === 'failed' && (x.drafts.some((d) => d.name === name && !d.aside) || (!latestDrafts(x).length && about(x)))) || (this.past.get(key)?.study === x && running(x) && about(x))))
        .sort((a, b) => b.startedAt - a.startedAt)[0]
      if (study?.state === 'failed') this.reopen(study, this.now())
      if (study && this.busy.has(key) && !this.turns.has(key)) this.turns.set(key, { study, who: person(study, who), tools: new Map(), helpers: new Set(), open: 0, waking: false, heard: this.now() })
    }
    let draft: LiveDraft | undefined
    return {
      draft: (file) => {
        carryOn(file)
        // Stopped while the call was on its way: nothing was proposed as far as this study goes.
        if (!study || !running(study)) return
        draft = proposed(study, person(study, who), file, this.now())
        this.checks.set(draft, { study, since: this.now() })
        this.changed(study)
      },
      checked: (file, c) => {
        if (!study || !draft) return
        this.checks.delete(draft)
        if (!this.all.has(study.id)) return
        // A check cannot be called back. When it passes after Stop, the skill is in use, so that is what is said.
        const late = !running(study)
        checked(study, draft, file, c, late)
        const s = study
        if (draft.aside) {
          this.changed(s)
          if (late) this.saveNow(s)
          else setTimeout(() => this.settle(s, { status: 'done' }), 0)
          return
        }
        if (late) this.late(s)
        this.changed(s)
        if (c.ok) void this.keep(s, file.meta.name, late).then(() => this.settle(s, { status: 'done' }))
        else {
          if (late) this.saveNow(s)
          // The agent corrects it in the same turn. With no turn left there is nobody to.
          setTimeout(() => this.settle(s, { status: 'done' }), 0)
        }
      },
    }
  }

  // ───────────── the note ─────────────

  private async keep(s: LiveStudy, skill: string, late: boolean): Promise<void> {
    const lib = this.host.library(s.chatId)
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
    for (const map of [this.turns, this.past]) for (const [k, t] of map) if (t.study.chatId === chatId) map.delete(k)
    for (const [d, c] of this.checks) if (c.study.chatId === chatId) this.checks.delete(d)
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
    this.past.clear()
  }
}

const fields = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

/** The addresses in a web-read call: the one named as such, or every link in what was asked. */
function addressesIn(input: Record<string, unknown>): string[] {
  for (const [k, v] of Object.entries(input)) if (/^(?:url|uri|link|address|target_?url)$/i.test(k) && typeof v === 'string' && v.trim()) return [v]
  return [...new Set(Object.values(input).flatMap((v) => (typeof v === 'string' ? studyAddresses(v) : Array.isArray(v) ? v.flatMap((x) => (typeof x === 'string' ? studyAddresses(x) : [])) : [])))].slice(0, 20)
}
