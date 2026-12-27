// What the list of wishes needs of the app, kept out of hub.ts: which accounts have something to lose, whether anybody
// is here, how a wish's chat begins, is put aside and goes on, and what "Take it" and "Throw away" do.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { costOf } from '@shared/prices'
import { lowerLevel } from '@shared/job'
import { projectNameOf } from '@shared/storage'
import type { Account, Chat, HubEvent, Item } from '@shared/types'
import type { LedgerRow } from '@shared/usage-report'
import { fenceWords, wishLook, wishMay, wishStart } from '@shared/wish-fence'
import { wishTitle, type Seat, type Spent, type Wish } from '@shared/wishes'
import type { Hub } from '../hub'
import type { BeforeCall, TeamTool } from '../providers/types'
import type { AgentSession } from '../session'
import { copyNeeds } from '../storage/copy-needs'
import { uid } from '../util'
import { dropMerged } from '../worktree-clean'
import { broughtIn, mergeWorktree } from '../worktrees'
import { changedIn, inCopy, linkMods, looseIn, makeCopy, planCopy, unlinkMods } from './copy'
import { fenced } from './fence'
import type { Stands, WishHost } from './index'

export interface Needs {
  hub: Hub
  dataDir: string
  chats: Map<string, Chat>
  emit(ev: HubEvent): void
  saveChats: { (): void; flush(): void }
  lead(chat: Chat): Account | null | undefined
  session(chat: Chat, a: Account): AgentSession
  /** Everybody at work in any chat. */
  sessions(): Iterable<AgentSession>
  ledger(days: number): LedgerRow[]
  /** The last moment the person wrote to a chat, from here or from their phone. */
  spokeAt(): number
  outside(): { battery?: boolean }
  closing(): boolean
  /** The first message of a wish: sent by the app, so it does not count as the person writing in the chat. */
  first(chat: Chat, lead: Account, text: string, note: string): void
  putAside(chatId: string, why: string): Promise<void>
  trash?(at: string): Promise<void>
}

const MIN = 60_000
/** What was used in the weeks before is read again after this long. */
const SPENT_FOR = 20 * MIN
/** Busy for this share, over this long, by something that is not the wish. */
const LOAD = { over: 0.75, span: 30_000, step: 45_000, memory: 0.1 }

/** How busy the computer was since the last time this was asked, at least half a minute ago. */
class Load {
  private last?: { at: number; idle: number; all: number }
  private share = 0
  read(now = Date.now()): number {
    const t = os.cpus().reduce((n, c) => ({ idle: n.idle + c.times.idle, all: n.all + c.times.user + c.times.nice + c.times.sys + c.times.irq + c.times.idle }), { idle: 0, all: 0 })
    if (this.last && now - this.last.at < LOAD.span) return this.share
    // Not asked for long: the time in between says nothing about now.
    this.share = this.last && now - this.last.at < LOAD.span * 4 && t.all > this.last.all ? 1 - (t.idle - this.last.idle) / (t.all - this.last.all) : 0
    this.last = { at: now, ...t }
    return this.share
  }
}

export function wishHost(n: Needs): WishHost {
  const { hub } = n
  const load = new Load()
  const spent = new Map<string, { at: number; rows: Spent[] }>()
  const now = (): number => hub.wishWith.now?.() ?? Date.now()
  const chatOf = (w: Wish): Chat | undefined => (w.chatId ? n.chats.get(w.chatId) : undefined)

  const spentOf = (id: string): Spent[] => {
    const had = spent.get(id)
    if (had && Math.abs(now() - had.at) < SPENT_FOR) return had.rows
    spent.clear()
    for (const r of n.ledger(36)) {
      const base = r.base || r.accountId
      const usd = r.usage.usd ?? costOf(r.usage, r.model) ?? 0
      if (!usd) continue
      const e = spent.get(base) ?? { at: now(), rows: [] }
      e.rows.push({ at: r.ts, usd, ...(hub.wishes.list().some((w) => w.chatId === r.chatId) ? { wish: true } : {}) })
      spent.set(base, e)
    }
    if (!spent.has(id)) spent.set(id, { at: now(), rows: [] })
    return spent.get(id)!.rows
  }

  const seats = (but?: string): Seat[] =>
    hub.accounts.accounts.filter((a) => a.enabled && (a.provider === 'claude' || a.provider === 'chatgpt')).map((a) => ({
      id: a.id,
      usage: hub.accounts.usage.get(a.id),
      ready: hub.accounts.isReady(a.id) && !hub.accounts.limitedUntil(a.id),
      plan: hub.accounts.statuses.get(a.id)?.pays === 'plan',
      busy: [...n.sessions()].some((s) => s.chat.id !== but && hub.accounts.baseId(s.account.id) === a.id && (s.busy || s.state.queued > 0)),
      ...(!a.model ? { top: 'usual' as const } : /fable|mythos/i.test(a.model) ? { top: 'chosen' as const } : {}),
      get spent() { return spentOf(a.id) },
    }))

  /** Its folder: the place in the copy that the person's own folder has in the project. */
  const folderOf = (w: Wish): string | undefined => (w.copy && w.cwd ? inCopy(w.copy, w.cwd) : w.folder)

  /** The chat is an ordinary one from here on, in the project itself. */
  const home = (w: Wish, chat: Chat | undefined): void => {
    if (!chat) return
    delete chat.wish
    if (w.cwd && fs.existsSync(w.cwd)) hub.updateChat(chat.id, { cwd: w.cwd })
    n.saveChats()
    n.saveChats.flush()
    n.emit({ type: 'chat', chat })
  }

  /** What was said to the person in a chat, in the order it was said. Agents a chat started are not heard here. */
  const replies = (chat: Chat): Extract<Item, { kind: 'assistant' }>[] => {
    hub.openChat(chat.id)
    return [...n.sessions()].filter((s) => s.chat.id === chat.id && !s.account.spawned).flatMap((s) => s.items.filter((i): i is Extract<Item, { kind: 'assistant' }> => i.kind === 'assistant' && !!i.text.trim())).sort((a, b) => a.ts - b.ts)
  }

  const busy = (w: Wish): boolean => !!w.chatId && [...n.sessions()].some((s) => s.chat.id === w.chatId && (s.busy || s.state.queued > 0))

  return {
    dataDir: n.dataDir,
    now,
    world: (going) => {
      const at = now()
      const share = load.read()
      // What a wish's own step uses says nothing about the person's work.
      const own = !!going?.chatId && [...n.sessions()].some((s) => s.chat.id === going.chatId && s.items.slice(-12).some((i) => i.kind === 'tool' && (i.status === 'running' || Date.now() - i.ts - (i.durationMs || 0) < LOAD.step)))
      return {
        away: at - Math.max(hub.away.inputAt, n.spokeAt()),
        battery: n.outside().battery === true,
        loaded: hub.wishWith.loaded ? hub.wishWith.loaded() : !own && (share > LOAD.over || os.freemem() / os.totalmem() < LOAD.memory),
        closing: n.closing(),
      }
    },
    seats,
    read: (id) => hub.accounts.refresh(id),
    chatOf: (id) => [...n.chats.values()].find((c) => c.wish === id)?.id,
    lastSaid: (chatId) => {
      const chat = n.chats.get(chatId)
      if (!chat) return undefined
      const last = replies(chat).at(-1)
      return { chatId, ...(last ? { item: last.id } : {}) }
    },

    place: async (w, save) => {
      if (!w.cwd) {
        if (w.folder && fs.existsSync(w.folder)) return null
        const name = projectNameOf(w.text.slice(0, 4000)) || 'Wish'
        let r = await hub.storage.project({ name })
        // A project of the person's that has this name already is theirs.
        if (r.ok && r.existed && fs.readdirSync(r.dir).length) r = await hub.storage.project({ name: `${name} ${w.id.slice(-4)}` })
        if (!r.ok) return r.why
        w.folder = r.dir
        return save() ? null : 'The list could not be saved. Is the drive full?'
      }
      if (!fs.existsSync(w.cwd)) return 'Its folder is not there right now.'
      // Nobody worked in it yet. In a folder without Git it is made from what is there now, not from what was there then.
      if (w.copy?.plain) delete w.copy
      if (!w.copy) {
        const { join } = hub.engine
        const plan = await planCopy(w.cwd, w.id, wishTitle(w.text), hub.settings.worktreeRoot, join && ((folder, about) => join.sideCopy(folder, about)))
        if (typeof plan === 'string') return plan
        w.copy = plan
        if (!save()) return 'The list could not be saved. Is the drive full?'
      }
      if (w.copy.plain) {
        linkMods(w.copy, w.cwd)
        return null
      }
      const room = await hub.storage.room({ at: path.dirname(w.copy.path), bytes: await copyNeeds(w.cwd), what: `the copy for “${wishTitle(w.text)}”` })
      if (!room.ok) return room.why
      try {
        const no = await makeCopy(w.copy)
        return no ?? (save() ? null : 'The list could not be saved. Is the drive full?')
      } finally {
        room.done()
      }
    },

    work: async (w, account, save) => {
      const lead = hub.accounts.get(account)
      const folder = folderOf(w)
      let chat = chatOf(w)
      if (!lead || !folder || !fs.existsSync(folder) || (w.chatId && !chat)) return false
      if (!chat) {
        chat = hub.createChat({ cwd: folder, title: wishTitle(w.text) })
        // Without anybody here to ask, more than "Auto" is never given, and with less than "Edits" nothing could be made.
        const level = lowerLevel('auto', hub.settings.defaultPermission)
        Object.assign(chat, { wish: w.id, leadId: account, worktrees: false, youDecide: true, permission: level === 'ask' ? 'edits' : level } satisfies Partial<Chat>)
        n.saveChats()
        n.saveChats.flush()
        w.chatId = chat.id
        if (!save()) return false
        n.emit({ type: 'chat', chat })
      }
      const asked = [...n.sessions()].some((s) => s.chat.id === chat.id && s.items.some((i) => i.kind === 'user')) || (hub.openChat(chat.id), [...n.sessions()].some((s) => s.chat.id === chat.id && s.items.some((i) => i.kind === 'user')))
      if (!asked) {
        chat.leadId = account
        if (!hub.engine.spare(chat.id)) return false
        // Cut off between the two: the job was put aside before its first word was said.
        if (hub.engine.jobOf(chat.id)?.state === 'paused' && !(await hub.engine.goOnAtRest(chat.id))) return false
        const loose = w.copy && !w.copy.plain ? await looseIn(w.copy.repo) : []
        if (loose.length) n.session(chat, lead).add({ id: uid('n'), kind: 'notice', ts: Date.now(), level: 'info', text: `This copy holds what was saved in Git. What you had changed since in ${loose.length === 1 ? 'one file' : `${loose.length} files`} is not in it.` })
        const at = w.from && n.chats.get(w.from.chatId)
        const said = at && w.from?.item ? replies(at).find((i) => i.id === w.from!.item) : undefined
        n.first(chat, lead, w.text, wishStart({ loose, ...(at && said ? { from: { title: at.title, said: said.text } } : {}) }))
        return true
      }
      if (n.lead(chat)?.id !== account) await hub.setChatLead(chat.id, account, false, undefined, 'room')
      return hub.engine.goOnAtRest(chat.id)
    },

    hold: async (w, why) => {
      if (w.chatId) await n.putAside(w.chatId, why)
    },

    stands: (w): Stands => {
      const chat = chatOf(w)
      if (!chat) return 'gone'
      const job = hub.engine.standsAt(chat.id)
      if (!job) return 'resting'
      if (job.state === 'ready' || job.state === 'taken' || job.state === 'stopped') return job.state
      if (!job.spare) return 'theirs'
      if (job.state === 'paused') return job.rest ? 'resting' : { needs: job.why || 'It waits for you.' }
      // An open question is set aside by the app in a moment: that is not the end of it.
      return job.state === 'waiting' && job.waiting?.on === 'person' && !hub.engine.host.now(chat).asks.length ? { needs: job.waiting.what } : 'working'
    },

    result: async (w) => {
      const files = w.copy && fs.existsSync(w.copy.path) ? await changedIn(w.copy) : undefined
      const says = chatOf(w)?.snippet
      return { ...(files !== undefined ? { files } : {}), ...(says ? { says } : {}) }
    },

    take: async (w) => {
      const chat = chatOf(w)
      if (busy(w)) return 'It is being worked on right now.'
      const wt = w.copy
      if (wt && w.cwd && wt.state === 'active') {
        if (!fs.existsSync(wt.path)) return 'Its copy is not there any more.'
        const words = wishTitle(w.text)
        if (wt.plain) {
          const r = await hub.engine.join?.bringCopy(wt, { id: chat?.id || w.id, cwd: w.cwd }, { task: w.id, agent: 'Ensemble', title: words })
          if (!r?.ok) return !r ? 'This is not ready yet.' : r.conflicts ? `${r.error} Nothing was put in. Open its chat and ask for the two to be put together: its copy holds both.` : r.error
          Object.assign(wt, { state: 'merged', closedAt: Date.now(), ...(r.sha ? { mergeSha: r.sha } : {}) })
        } else {
          const r = await hub.undo.join({ id: chat?.id || w.id, cwd: w.cwd }, { task: w.id, agent: 'Ensemble' }, async () => {
            unlinkMods(wt)
            return mergeWorktree(wt, words)
          }, async (m) => (m.ok ? broughtIn(w.cwd!, m.sha) : null))
          if (!r.ok) {
            linkMods(wt)
            return r.error
          }
          Object.assign(wt, { state: 'merged', closedAt: Date.now(), mergeSha: r.sha })
        }
      }
      home(w, chat)
      const job = chat && hub.engine.jobs.lastOf(chat.id)
      if (job && job.state !== 'taken') {
        hub.engine.jobs.go(job.id, 'taken', 'person')
        hub.engine.jobs.note(job.id, 'You took it.')
      }
      // All of it is in. The copy goes when nothing in it is unsaved, and what Git does not have is kept for 30 days.
      if (wt?.plain) {
        // One that is still held open goes with what the app keeps of the folder (Join.sweep).
        if (await hub.engine.join?.dropCopy(wt)) wt.cleanedAt = Date.now()
      } else if (wt) {
        const gone = await hub.copies.settle(wt)
        if (!gone.ok) console.error('[wishes] the copy stays:', gone.why)
        if (gone.ok || !fs.existsSync(wt.path)) await dropMerged(wt)
      }
      return null
    },

    throwAway: async (w) => {
      const chat = chatOf(w)
      if (chat) {
        await hub.stop(chat.id)
        const job = hub.engine.jobs.lastOf(chat.id)
        if (job && job.state !== 'stopped' && job.state !== 'taken') await hub.engine.api.jobStop(job.id)
      }
      const wt = w.copy
      if (wt?.state === 'active' && fs.existsSync(wt.path)) {
        // Nobody works in it any more, or it would not be let go.
        home(w, chat)
        if (wt.plain) {
          if (!(await hub.engine.join?.dropCopy(wt, n.trash))) {
            if (chat) { chat.wish = w.id; hub.updateChat(chat.id, { cwd: folderOf(w)! }) }
            linkMods(wt, w.cwd!)
            return 'Its copy could not be put away. Is a file of it open?'
          }
          Object.assign(wt, { state: 'discarded', closedAt: Date.now(), cleanedAt: Date.now() })
          return null
        }
        unlinkMods(wt)
        const loss = await hub.copies.loss(wt)
        const r = await hub.copies.discard(wt, loss.stamp, { chatId: chat?.id, title: wishTitle(w.text) })
        if (!r.ok) {
          if (chat) { chat.wish = w.id; hub.updateChat(chat.id, { cwd: folderOf(w)! }) }
          linkMods(wt)
          return r.error || 'Its copy could not be put away.'
        }
        Object.assign(wt, { state: 'discarded', closedAt: Date.now() })
      } else {
        home(w, chat)
        // A folder made for this wish alone goes where the person can get it back from.
        if (w.folder && fs.existsSync(w.folder) && n.trash) {
          if (chat) hub.updateChat(chat.id, { cwd: hub.settings.defaultCwd || os.homedir() })
          await n.trash(w.folder)
        }
      }
      return null
    },

    changed: () => n.emit({ type: 'wishes' }),
  }
}

/** Before a step of an agent in a wish's chat. Words: it is not done. */
export function wishFence(w: Wish | undefined, call: BeforeCall): string | null {
  const folder = w && (w.copy?.path ?? w.folder)
  if (!w || !folder) return fenceWords('work outside a copy of its own')
  return fenced(call, { copy: folder, ...(w.copy ? { project: w.copy.plain ? w.cwd! : w.copy.repo } : {}) })
}

/** The team's tools in a wish's chat: the same names and words as everywhere, and asked at each use whether a wish may. */
export function wishTools(tools: TeamTool[], chat: Chat, page: () => string | undefined): TeamTool[] {
  return tools.map((t) => ({
    ...t,
    run: (a, ...more) => {
      if (!chat.wish) return t.run(a, ...more)
      const no = t.name === 'browser' ? wishLook(a, page()) : wishMay(t.name) ? null : `use “${t.name}”`
      return no ? Promise.resolve(fenceWords(no)) : t.run(a, ...more)
    },
  }))
}
