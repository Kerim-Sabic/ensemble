import { useMemo } from 'react'
import { takeAlong } from '@/lib/along'
import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { reviewKey, reviewPaths } from './components/studio/review'
import { ideaKey } from '@shared/director'
import { compareKey } from './components/studio/compare'
import type {
  Account,
  AccountStatus,
  AccountUsage,
  BraveStatus,
  Capacity,
  AgentPhase,
  AgentState,
  Attachment,
  Bootstrap,
  Chat,
  ChatPart,
  Folder,
  FolderChanges,
  GoalInput,
  HubEvent,
  Item,
  LoginProgress,
  LoopInput,
  MemoryNote,
  Pace,
  ScreenKind,
  ScreenState,
  SendRequest,
  Settings,
  Task,
  VaultInfo,
  WorkMode,
} from '@shared/types'
import type { SkillInfo } from '@shared/skills'
import type { LiveStudy, LiveSummary } from '@shared/live-study'
import type { GeminiReview } from '@shared/gemini-review'
import type { PageMarks, ResultState } from '@shared/preview'
import { api, errorText } from './lib/util'
import { forgetFrames, startFrames } from './lib/frames'
import { drafts, newSlot } from './components/chat/drafts'
import { settleMoves } from './components/chat/moves'
import { beatNow } from './lib/beat'
import { appendStream, takeStream, tell } from './lib/streams'
import { stir, takeLive } from './components/live/feed'
import { takeSide } from './components/side/thread'
import { useLiveUi } from './components/live/ui'
import { useStage } from './components/stage/state'
import { onStage } from './lib/stage'
import { settingsAt, type SettingsSpot } from './components/settings/pages'

/**
 * Where the window is. A person sees four places (lib/places.ts); these are the addresses inside them, which keep the
 * names they always had. 'flow' and 'team' are Live's page Team, as a map or side by side; 'now' and 'inbox' are Home's
 * page Running; 'library' is its page Made; 'away' is what happened while the person was gone.
 */
export type View = 'chat' | 'flow' | 'team' | 'live' | 'result' | 'sources' | 'memory' | 'library' | 'now' | 'inbox' | 'away'

/** Views that are not about one chat, and so stay up whichever chat is open. */
export const isGlobalView = (v: View): boolean => v === 'memory' || v === 'library' || v === 'now' || v === 'inbox' || v === 'away'
/** The open chat's own words are on screen: alone, or with the work beside them. */
export const chatShown = (s: { view: View }): boolean => s.view === 'chat' || (onStage(s.view) && useStage.getState().both)
/** What stands beside a chat is kept for when it is opened again. */
const leaving = (s: { chatId: string | null; view: View }): void => {
  if (s.chatId && !isGlobalView(s.view)) useStage.getState().set({ last: { ...useStage.getState().last, [s.chatId]: s.view } })
}

/** One thing an agent was seen doing, for the trail of its recent steps. */
export interface Step {
  text: string
  ts: number
}

/** How a screen is named everywhere: whose it is, in which chat, and whether it is a browser or the computer. */
export const screenKey = (chatId: string, accountId: string, kind: ScreenKind): string => `${chatId}:${accountId}:${kind}`

export type Modal =
  | null
  /** `at`: a page or a part of one (settings/pages.ts); `find`: a setting, looked up by these words. */
  | { kind: 'settings'; at?: SettingsSpot; find?: string }
  | { kind: 'browser-setup' }
  | { kind: 'add-account' }
  | { kind: 'account'; id: string }
  /** The search for everything, with words already in it when it was asked for from another search. */
  | { kind: 'palette'; words?: string }
  | { kind: 'history'; chatId: string }
  | { kind: 'deliverables'; chatId: string }
  | { kind: 'studio'; chatId: string; path?: string }
  | { kind: 'director'; chatId: string | null; path?: string }
  | { kind: 'preview'; chatId: string; path: string }
  | { kind: 'task'; taskId: string }
  | { kind: 'diff'; chatId: string; path: string }
  /** Two changes in one place the app joined by itself. */
  | { kind: 'joined'; chatId: string; id: string }
  | { kind: 'review'; chatId: string; taskId: string }
  | { kind: 'shortcuts' }
  | { kind: 'whats-new' }
  /** A message sent to the wrong chat: where it should go instead. */
  | { kind: 'move'; chatId: string; accountId: string; itemId: string }
  | { kind: 'import' }
  | { kind: 'folder'; id: string }
  /** Settings, Connected apps: they had a window of their own before 10.0. */
  | { kind: 'connectors' }
  /** What waits to go out. */
  | { kind: 'outbox' }
  /** What can wait until there is room. */
  | { kind: 'wishes' }
  /** Work for the person's Grok Bot, with words to start from. */
  | { kind: 'grok-bot'; text?: string }
  | { kind: 'confirm'; title: string; body: string; action: string; safe?: boolean; /** The dialog this was asked from, which comes back after either answer. */ back?: Modal; run(): void }

export interface Toast {
  id: number
  level: 'info' | 'warn' | 'error'
  text: string
  action?: { label: string; run(): void }
}

export interface State {
  ready: boolean
  env: Bootstrap['env']
  settings: Settings
  accounts: Account[]
  statuses: Record<string, AccountStatus>
  usage: Record<string, AccountUsage>
  /** How many more agents this computer can carry now, as measured by the engine. Null until the first measurement. */
  capacity: Capacity | null
  /** The person's own browser through the Ensemble extension. Null until the window has asked once (or heard an event). */
  brave: BraveStatus | null
  chats: Chat[]
  folders: Folder[]
  /** Everyone who can appear in a chat, by id: the accounts, and the agents that were started inside chats. */
  members: Record<string, Account>
  memory: MemoryNote[]
  skills: SkillInfo[]
  /** Studies, newest first, and the whole record of the ones that moved or were opened in this window. */
  studies: LiveSummary[]
  studyRecords: Record<string, LiveStudy>
  /** Keyed by `${chatId}:${accountId}`. */
  agents: Record<string, AgentState>
  /** The last few things each agent was seen doing in its current reply. Keyed like `agents`. */
  trail: Record<string, Step[]>
  items: Record<string, Item[]>
  tasks: Record<string, Task[]>
  /** The job of each chat that was looked at (src/main/engine). null: it has none. */
  jobs: Record<string, import('@shared/job').JobView | null>
  /** What is different on disk in each chat's folder. */
  changes: Record<string, FolderChanges>
  /** Browsers agents have open, and the computer's screen while one controls it. Keyed by screenKey. */
  screens: Record<string, ScreenState>
  /** What each chat has to show beside the conversation (src/shared/preview.ts). */
  /** What can still be taken back, by chat (src/shared/undo.ts). */
  undos: Record<string, import('@shared/undo').UndoRequest[]>
  /** What the team wants to send, and what went (src/shared/outbox.ts). */
  outbox: import('@shared/outbox').OutboxView | null
  /** The list of what can wait (src/shared/wishes.ts). null: nothing here has asked for it yet. */
  wishes: import('@shared/wishes').WishesView | null
  results: Record<string, ResultState>
  /** What each chat's job made, the one thing to put in front of the person (src/shared/thing.ts). Null: asked, and there is none. */
  things: Record<string, import('@shared/thing').Thing | null>
  /** Which screen the Live view is showing, and which step of its replay (null means live). */
  live: { key: string | null; step: string | null; control?: boolean }
  vault: VaultInfo | null
  loaded: Record<string, boolean>
  unread: Record<string, number>
  logins: Record<string, LoginProgress>
  /** A newer version of Ensemble, once one is found. */
  update: NonNullable<Bootstrap['update']> | null
  /** Installing Claude Code from the first-run screen. */
  setup: { stage: 'download' | 'install' | 'done' | 'failed'; pct?: number; message?: string } | null
  /** Bumped when connectors change in the background, so an open Connectors window re-reads them. */
  connectorsTick: number
  copiesTick: number
  storageTick: number
  /** Bumped when something changed in the safe for keys. What is in it stays there. */
  keysTick: number
  /** null means the blank "new chat" screen. */
  chatId: string | null
  /** Which teammate each chat is showing. */
  focus: Record<string, string>
  /** Teammate chosen on the new-chat screen, before the chat exists. */
  draftTo: string | null
  draftCwd: string | null
  /** The folder a chat that has not been started yet will be filed under. */
  draftFolder: string | null
  /** The last folder the person picked for a new chat's message: that message moves with it (drafts.ts). */
  draftCarry: { seq: number; from: string | null; to: string | null } | null
  /** Who will lead the chat that has not been started yet, when it is not the usual lead. */
  draftLead: string | null
  view: View
  modal: Modal
  /** The picture and video viewer, open on one of `paths`. */
  viewer: { paths: string[]; index: number } | null
  toasts: Toast[]
  dark: boolean

  init(): Promise<void>
  openChat(id: string, accountId?: string): Promise<void>
  /** Reads a chat's transcripts and tasks without opening it on screen. */
  ensureLoaded(id: string): Promise<void>
  /** `folderId` starts the new chat inside a folder. */
  newChat(folderId?: string | null): void
  setView(v: View): void
  /** Brings the open chat into view. Beside the stage it already is, and the stage stays as it is. */
  showChat(): void
  /** Opens the Live view on a screen, optionally at one step of what was done there. */
  /** `control` hands you the mouse straight away, for signing in. */
  watch(key: string, step?: string | null, control?: boolean): void
  setLive(patch: Partial<State['live']>): void
  setFocus(accountId: string): void
  setModal(m: Modal): void
  openViewer(paths: string[], index: number): void
  closeViewer(): void
  /** The person picked a folder for the new chat: the message being written goes with it. */
  setDraftCwd(cwd: string | null): void
  /** Back to a new chat's unsent draft for a project, without carrying the one in the box there. */
  openDraft(cwd: string | null): void
  setDraftLead(accountId: string | null): void
  /** `opts` makes the message a goal or a loop, or asks for a way of working other than the usual. */
  send(text: string, attachments?: Attachment[], to?: string, opts?: SendOptions): Promise<boolean>
  refreshChanges(chatId: string): void
  toggleInspector(): void
  toast(text: string, level?: Toast['level'], action?: Toast['action']): void
  dismissToast(id: number): void
  run<T>(p: Promise<T>): Promise<T | undefined>
  /** Turns a chat's Ultra on or off. Shows at once, and goes back if the app says no. */
  setUltra(chatId: string, on: boolean): Promise<boolean>
  /**
   * Takes back a message that is waiting its turn. Resolves with the message when it was taken
   * back (it leaves the transcript), or null when it had already started or could not be.
   */
  dequeue(chatId: string, accountId: string, itemId: string, quiet?: boolean): Promise<Extract<Item, { kind: 'user' }> | null>
  /** Takes one event from the hub. Events are applied together, once per drawn frame. */
  receive(ev: HubEvent): void
}

/** What can go with a message besides its text: a way of working, or making it a goal or a loop. */
export interface SendOptions {
  mode?: WorkMode
  goal?: Partial<GoalInput>
  loop?: Partial<LoopInput>
  /** Turn Ultra on for the chat this message starts (Ultra picked before the chat existed). */
  ultra?: boolean
  /** The speed of the chat this message starts, picked before it existed. */
  pace?: Pace
  /** "You decide" for the chat this message starts, switched on before it existed. */
  youDecide?: boolean
  /** The part of the message the person typed themselves (SendRequest.typed). */
  typed?: string
  /** Ready in about so many minutes (SendRequest.readyIn). */
  readyIn?: number
  /** Three versions to choose from, or one (SendRequest.ways). */
  ways?: boolean
  /** What the person pointed at in a page of this chat (SendRequest.marks). */
  marks?: PageMarks
  /** A new person's very first request (SendRequest.first). */
  first?: true
  /** A Live answers control sent this (a choice, a form, a mini app's offer), not the person typing. */
  fromControl?: boolean
  /** For an agent at work: reach the work under way now instead of waiting for the reply to end. */
  steer?: boolean
  liveGemini?: true
  /** Told the id of the chat this message started, as soon as it exists (before the message itself is sent). */
  onCreated?: (chatId: string) => void
  /** Messages moved here from other chats whose draft this was (SendRequest.moves). */
  moves?: string[]
  /** The person picked media for Gemini review on this message. Sent once with it; never steers the reply under way. */
  geminiReview?: GeminiReview
  scope?: SendRequest['scope']
  /** Sent from a Work move: the request it follows up (SendRequest.work). */
  work?: { requestId: string }
  /** "Think longer" on a quick reply (SendRequest.thorough). */
  thorough?: boolean
}

const key = (chatId: string, accountId: string): string => `${chatId}:${accountId}`

let toastSeq = 1

/**
 * Who leads: the chat's own lead when it has one, otherwise the team's usual lead. On the
 * new-chat screen it is whoever was picked to lead the chat about to start; `usual` skips that.
 */
export function leadOf(s: Pick<State, 'accounts' | 'settings' | 'chats' | 'chatId' | 'draftLead'>, chatId: string | null = s.chatId, usual = false): Account | undefined {
  const usable = s.accounts.filter((a) => a.enabled)
  const own = chatId ? s.chats.find((c) => c.id === chatId)?.leadId : usual ? null : s.draftLead
  return (
    (own ? usable.find((a) => a.id === own) : undefined) ||
    usable.find((a) => a.id === s.settings.leadId) ||
    usable.find((a) => a.provider === 'claude' && a.configDir === null) ||
    usable.find((a) => a.provider === 'claude') ||
    usable[0]
  )
}

/** The teammate the current screen is talking to. */
export function focusOf(s: State): string | undefined {
  const lead = leadOf(s)?.id
  if (!s.chatId) return s.draftTo && s.accounts.some((a) => a.id === s.draftTo) ? s.draftTo : lead
  const f = s.focus[s.chatId]
  // An agent that was started inside a chat can be looked at in that chat only.
  const m = f ? s.members[f] : undefined
  return m && (!m.spawned || m.spawned.chatId === s.chatId) ? f : lead
}

/** Where a chat stands in the list: by when the person last wrote in it, so rows do not trade places while agents work. */
export const placedAt = (c: Chat): number => c.askedAt ?? c.updatedAt

function sortChats(chats: Chat[]): Chat[] {
  return [...chats].sort((a, b) => placedAt(b) - placedAt(a))
}

function membersOf(accounts: Account[], chats: Chat[]): Record<string, Account> {
  const out: Record<string, Account> = {}
  for (const a of accounts) out[a.id] = a
  for (const c of chats) for (const a of c.agents || []) out[a.id] = a
  return out
}

/**
 * An agent started inside a chat has no sign-in or allowance of its own, so what is known
 * about its account (status, allowance) is made to answer under its id too.
 */
function withAgents<T>(rec: Record<string, T>, chats: Chat[]): Record<string, T> {
  let out = rec
  for (const c of chats) {
    for (const a of c.agents || []) {
      const v = a.spawned ? rec[a.spawned.base] : undefined
      if (v === undefined || out[a.id] === v) continue
      if (out === rec) out = { ...rec }
      out[a.id] = v
    }
  }
  return out
}

const sameJson = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b)

/**
 * The chat as it came from the app, with its agents, goal and loops replaced by the ones already
 * held wherever they did not change (exported for scripts/checks/speed.ts).
 */
export function keepSameParts(was: Chat | undefined, next: Chat): Chat {
  if (!was) return next
  const out = { ...next }
  if (next.agents && was.agents) {
    const old = new Map(was.agents.map((a) => [a.id, a]))
    let same = next.agents.length === was.agents.length
    const agents = next.agents.map((a, i) => {
      const o = old.get(a.id)
      const keep = o && sameJson(o, a) ? o : a
      if (keep !== was.agents?.[i]) same = false
      return keep
    })
    out.agents = same ? was.agents : agents
  }
  if (next.goal && was.goal && sameJson(was.goal, next.goal)) out.goal = was.goal
  if (next.loops && was.loops && sameJson(was.loops, next.loops)) out.loops = was.loops
  return out
}

/** Lines that say nothing about what an agent is doing, and so are left out of its trail. */
const DULL = new Set(['Starting', 'Thinking', 'Writing', 'Waking up', 'Working'])
/** Which reply each trail belongs to, so a new reply starts a new trail. */
const trailTurn = new Map<string, number>()

/** Lets the window ask the message box for attention from outside React. */
export const uiBus = new EventTarget()

const changeTimers = new Map<string, ReturnType<typeof setTimeout>>()
/** Chats being read right now, so two askers share one read. */
const loading = new Map<string, Promise<void>>()
/** Changes to a chat's rows that came while it was being read, to be played over it once it is in. */
const held = new Map<string, HubEvent[]>()
/** Agents whose rows are all in, of a chat that is still being read. */
const arrived = new Set<string>()
/** Chats in the order they were last looked at, the latest last. */
let looked: string[] = []
/** How many chats that nobody works in keep their rows in the window after you leave them. */
const CHATS_KEPT = 4

/** A message taken back before it started: it is no longer part of the conversation. */
const withdrawn = (i: Item): boolean => i.kind === 'user' && !!i.withdrawn && !i.moved

export const useStore = create<State>((set, get) => {
  /**
   * What one event from the hub changes, worked out against `s` (the state as it stands after the
   * events before it in the same batch). Anything that is not a change to the state, such as a
   * toast or opening a chat, goes into `later` and happens once the batch is in.
   */
  const reduce = (ev: HubEvent, s: State, later: (() => void)[]): Partial<State> | null => {
    switch (ev.type) {
      case 'settings':
        return { settings: ev.settings }
      case 'accounts':
        return { accounts: ev.accounts, members: membersOf(ev.accounts, s.chats) }
      case 'account-status':
        // Told again with nothing new in it: nobody has to redraw for that.
        if (sameJson(s.statuses[ev.status.accountId], ev.status)) return null
        return { statuses: withAgents({ ...s.statuses, [ev.status.accountId]: ev.status }, s.chats) }
      case 'account-usage':
        if (sameJson(s.usage[ev.usage.accountId], ev.usage)) return null
        return { usage: withAgents({ ...s.usage, [ev.usage.accountId]: ev.usage }, s.chats) }
      case 'capacity':
        return { capacity: ev.capacity }
      case 'brave':
        return { brave: ev.status }
      case 'job':
        return { jobs: { ...s.jobs, [ev.chatId]: ev.job } }
      case 'login':
        return { logins: { ...s.logins, [ev.progress.accountId]: ev.progress } }
      case 'chat': {
        const was = s.chats.find((c) => c.id === ev.chat.id)
        // Everything arrives as new objects; what did not change is kept as it was, so the parts
        // of the window that show the team do not all redraw on every update to the chat.
        const chat = keepSameParts(was, ev.chat)
        const chats = sortChats([...s.chats.filter((c) => c.id !== chat.id), chat])
        // The app handed the lead over by itself: whoever was looking at the old lead now follows the new one.
        const cover = chat.cover
        const follow = cover && was?.cover?.itemId !== cover.itemId && s.focus[chat.id] === cover.from
        const focus = follow ? { ...s.focus, [chat.id]: cover.to } : s.focus
        // Only a chat with agents of its own changes who can be looked up, and only when they changed.
        if (!chat.agents?.length || chat.agents === was?.agents) return { chats, focus }
        return { chats, focus, members: membersOf(s.accounts, chats), statuses: withAgents(s.statuses, chats), usage: withAgents(s.usage, chats) }
      }
      case 'outbox':
        return { outbox: ev.view }
      case 'undo':
        return { undos: { ...s.undos, [ev.chatId]: ev.requests } }
      case 'chat-removed':
        try {
          localStorage.removeItem(ideaKey(ev.chatId))
          localStorage.removeItem(compareKey(ev.chatId))
          for (const path of reviewPaths(ev.chatId, Object.keys(localStorage))) localStorage.removeItem(reviewKey(ev.chatId, path))
        } catch { /* Local storage may be unavailable. */ }
        // A message that was moved there and never sent is not lost with the chat.
        drafts.chatGone(ev.chatId, (cwd) => newSlot(cwd, s.env.platform === 'win32'))
        return {
          chats: s.chats.filter((c) => c.id !== ev.chatId),
          chatId: s.chatId === ev.chatId ? null : s.chatId,
          modal: (s.modal?.kind === 'studio' || s.modal?.kind === 'director') && s.modal.chatId === ev.chatId ? null : s.modal,
        }
      case 'folders':
        return { folders: ev.folders }
      case 'agent': {
        const k = key(ev.state.chatId, ev.state.accountId)
        const patch: Partial<State> = { agents: { ...s.agents, [k]: ev.state } }
        // Keep the last few things it did, so its work can be followed without opening its chat.
        const st = ev.state
        const turn = st.turnStartedAt || 0
        const fresh = !!turn && trailTurn.get(k) !== turn
        if (fresh) trailTurn.set(k, turn)
        const was = fresh ? [] : s.trail[k] || []
        const text = st.activity?.trim()
        if (text && !DULL.has(text) && st.phase !== 'idle' && st.phase !== 'error' && was[was.length - 1]?.text !== text) {
          patch.trail = { ...s.trail, [k]: [...was.slice(-5), { text, ts: Date.now() }] }
        } else if (fresh) patch.trail = { ...s.trail, [k]: was }
        return patch
      }
      case 'item':
      case 'item-patch':
      case 'item-delta':
        // The chat is being read right now: what happens meanwhile is kept and played over it once it is in.
        if (!s.loaded[ev.chatId] && loading.has(ev.chatId) && !arrived.has(key(ev.chatId, ev.accountId))) {
          held.set(ev.chatId, [...(held.get(ev.chatId) || []), ev])
          return null
        }
        return reduceItem(ev, s, later)
      case 'task': {
        const list = s.tasks[ev.task.chatId] || []
        const i = list.findIndex((t) => t.id === ev.task.id)
        const next = i < 0 ? [...list, ev.task] : list.map((t) => (t.id === ev.task.id ? ev.task : t))
        return { tasks: { ...s.tasks, [ev.task.chatId]: next } }
      }
      case 'memory':
        return { memory: ev.notes }
      case 'skills':
        return { skills: ev.skills }
      case 'study':
        return {
          studies: s.studies.some((x) => x.id === ev.study.id) ? s.studies.map((x) => (x.id === ev.study.id ? ev.study : x)) : [ev.study, ...s.studies],
          studyRecords: { ...s.studyRecords, [ev.study.id]: ev.record },
        }
      case 'study-gone': {
        const { [ev.id]: _gone, ...studyRecords } = s.studyRecords
        return { studies: s.studies.filter((x) => x.id !== ev.id), studyRecords }
      }
      case 'step-live':
        takeLive(ev)
        return null
      case 'side':
      case 'side-text':
      case 'side-cleared':
        takeSide(ev)
        return null
      case 'screen':
        return { screens: { ...s.screens, [screenKey(ev.screen.chatId, ev.screen.accountId, ev.screen.kind)]: ev.screen } }
      case 'result':
        return { results: { ...s.results, [ev.result.chatId]: ev.result } }
      case 'thing':
        return { things: { ...s.things, [ev.chatId]: ev.thing } }
      case 'screen-closed': {
        const k = screenKey(ev.chatId, ev.accountId, ev.kind)
        forgetFrames(k)
        const screens = { ...s.screens }
        delete screens[k]
        return { screens }
      }
      case 'vault':
        return { vault: ev.vault }
      case 'update':
        return { update: ev }
      case 'setup':
        return { setup: { stage: ev.stage, pct: ev.pct, message: ev.message } }
      case 'connectors':
        return { connectorsTick: s.connectorsTick + 1 }
      case 'storage':
        return { storageTick: s.storageTick + 1 }
      case 'copies':
        return { copiesTick: s.copiesTick + 1 }
      case 'keys':
        return { keysTick: s.keysTick + 1 }
      case 'crazy-launch':
        // Presentation only. Never replay a launch from a transcript.
        later.push(() => {
          if (get().chatId === ev.chatId && !document.hidden)
            window.dispatchEvent(new CustomEvent('ensemble-launch', { detail: ev.chatId }))
        })
        return null
      case 'wishes':
        // Read again only where something shows it.
        later.push(() => get().wishes && void api.wishes().then((wishes) => set({ wishes }), () => undefined))
        return null
      case 'toast':
        later.push(() => get().toast(ev.text, ev.level))
        return null
      case 'focus-chat':
        // A notice for an inbox item that has no chat of its own (chatId '') opens the inbox.
        later.push(() => (ev.chatId ? void get().openChat(ev.chatId, ev.accountId) : get().setView('inbox')))
        return null
      case 'key':
        later.push(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: ev.key, ctrlKey: ev.ctrl, altKey: ev.alt, bubbles: true, cancelable: true })))
        return null
      case 'summon':
        later.push(() => {
          if (ev.fresh) get().newChat()
          else get().showChat()
          uiBus.dispatchEvent(new Event('focus-composer'))
        })
        return null
    }
    return null
  }

  const reduceItem = (ev: Extract<HubEvent, { type: 'item' | 'item-patch' | 'item-delta' }>, s: State, later: (() => void)[]): Partial<State> | null => {
    const k = key(ev.chatId, ev.accountId)
    if (ev.type === 'item-delta') {
      // Text being written goes straight to the row that shows it, not through the store:
      // putting it here would redraw the whole chat a dozen times a second per agent.
      if ((s.loaded[ev.chatId] || arrived.has(k)) && appendStream(ev.id, ev.text)) stir(k)
      return null
    }
    if (ev.type === 'item') {
      const patch: Partial<State> = {}
      if ((s.loaded[ev.chatId] || arrived.has(k)) && !withdrawn(ev.item)) {
        const list = s.items[k] || []
        if (!list.some((i) => i.id === ev.item.id)) patch.items = { ...s.items, [k]: [...list, ev.item] }
      }
      // A finished turn somewhere you are not looking is worth a dot.
      const watching = s.chatId === ev.chatId && chatShown(s) && focusOf(s) === ev.accountId
      if (ev.item.kind === 'turn' && !watching) patch.unread = { ...s.unread, [k]: (s.unread[k] || 0) + 1 }
      // A reply just ended: the files on disk may have changed.
      if (ev.item.kind === 'turn') later.push(() => get().chatId === ev.chatId && get().refreshChanges(ev.chatId))
      return patch
    }
    // Whatever was still arriving for this row is settled by the change, or folded into it.
    const more = takeStream(ev.id)
    const list = s.items[k]
    if (!list) return null
    // Changes are nearly always to something recent: look from the end.
    let i = list.length - 1
    while (i >= 0 && list[i].id !== ev.id) i--
    if (i < 0) return null
    // A message taken back before it started leaves the transcript.
    if ('withdrawn' in ev.patch && ev.patch.withdrawn && !('moved' in ev.patch)) return { items: { ...s.items, [k]: list.filter((x) => x.id !== ev.id) } }
    const was = list[i]
    const next = list.slice()
    next[i] = { ...was, ...(more && 'text' in was && !('text' in ev.patch) ? { text: was.text + more } : null), ...ev.patch } as Item
    return { items: { ...s.items, [k]: next } }
  }

  // Events wait here for the next drawn frame and then go in together, with one change to the
  // store: with a whole team at work there are hundreds a second, and each change would otherwise
  // make every part of the window that looks at the store check itself again.
  let queue: HubEvent[] = []
  let frame = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  const flush = (): void => {
    if (frame) cancelAnimationFrame(frame)
    if (timer) clearTimeout(timer)
    frame = 0
    timer = null
    if (!queue.length) return
    const batch = queue
    queue = []
    const later: (() => void)[] = []
    let s = get()
    let out: Partial<State> | null = null
    for (const ev of batch) {
      const p = reduce(ev, s, later)
      if (!p) continue
      s = { ...s, ...p }
      out = out ? Object.assign(out, p) : { ...p }
    }
    if (out) set(out)
    // Changes, words and movement go into one picture. Nothing is drawn for a window nobody can see.
    if (!document.hidden) tell()
    if (out) beatNow()
    for (const f of later) f()
  }
  /** Rows of chats left some time ago go, as they are read again when such a chat is opened. A window that stays open for
   *  days otherwise ends up holding every chat it ever showed. Chats with somebody at work in them stay. */
  const forgetOthers = (id: string): void => {
    const s = get()
    if (s.chatId !== id || isGlobalView(s.view) || s.modal) return
    const stay = new Set([id, ...looked.slice(-1 - CHATS_KEPT), ...Object.values(s.agents).filter(isBusy).map((a) => a.chatId)])
    const go = Object.keys(s.loaded).filter((x) => s.loaded[x] && !stay.has(x) && !loading.has(x))
    if (!go.length) return
    const items = { ...s.items }
    const loaded = { ...s.loaded }
    for (const x of go) {
      delete loaded[x]
      for (const k in items) if (k.startsWith(`${x}:`)) delete items[k]
    }
    set({ items, loaded })
  }
  const receive = (ev: HubEvent): void => {
    queue.push(ev)
    // Only for measuring what the batching saves: every event on its own, as before.
    if ((window as { __ensembleNoBatch?: boolean }).__ensembleNoBatch) return flush()
    if (!frame) frame = requestAnimationFrame(flush)
    // A window nobody can see draws no frames; the timer keeps the store up to date all the same.
    if (!timer) timer = setTimeout(flush, 100)
  }

  return {
    ready: false,
    env: { platform: 'win32', mica: false, home: '', version: '', demo: false, canBrowse: false, canControl: false },
    settings: {
      theme: 'system',
      leadId: null,
      defaultPermission: 'auto',
      defaultCwd: null,
      claudePath: null,
      onboarded: true,
      memoryEnabled: true,
      smartTitles: true,
      notifications: true,
      sidebarCollapsed: false,
      suggestions: true,
      inspector: true,
      keepRunning: false,
      globalHotkey: true,
      launchAtLogin: false,
      browser: true,
      computer: 'ask',
      yourBrowser: 'ask',
      vaultPath: null,
      vaultNotes: 'auto',
      lightTalk: true,
      smartModels: true,
      maxAgents: -1,
      maxPerAgent: 4,
      economy: 'auto',
      recall: true,
      chatNotes: true,
      goalRounds: 12,
      goalCheck: 'fresh',
      handover: true,
      remote: false,
    },
    accounts: [],
    statuses: {},
    usage: {},
    capacity: null,
    brave: null,
    chats: [],
    folders: [],
    members: {},
    memory: [],
    skills: [],
    studies: [],
    studyRecords: {},
    agents: {},
    trail: {},
    items: {},
    tasks: {},
    jobs: {},
    changes: {},
    undos: {},
    outbox: null,
    wishes: null,
    results: {},
    things: {},
    screens: {},
    live: { key: null, step: null },
    vault: null,
    loaded: {},
    unread: {},
    logins: {},
    chatId: null,
    focus: {},
    draftTo: null,
    draftCwd: null,
    draftFolder: null,
    draftCarry: null,
    draftLead: null,
    update: null,
    setup: null,
    connectorsTick: 0,
    copiesTick: 0,
    storageTick: 0,
    keysTick: 0,
    view: 'chat',
    modal: null,
    viewer: null,
    toasts: [],
    // The store is also loaded outside a window (scripts/checks import modules that use ui.tsx), where there is no theme to read.
    dark: typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches,

    receive,

    async init() {
      api.onEvent(receive)
      startFrames()
      const b = await api.bootstrap()
      void api.outboxView().then((outbox) => set((st) => (st.outbox ? {} : { outbox })), () => undefined)
      await settleMoves(b.env.platform === 'win32')
      const mq = window.matchMedia('(prefers-color-scheme: dark)')
      mq.addEventListener('change', (e) => set({ dark: e.matches }))
      set({
        ready: true,
        env: b.env,
        update: b.update ?? null,
        settings: b.settings,
        accounts: b.accounts,
        statuses: withAgents(Object.fromEntries(b.statuses.map((s) => [s.accountId, s])), b.chats),
        usage: withAgents(Object.fromEntries(b.usage.map((u) => [u.accountId, u])), b.chats),
        capacity: b.capacity || null,
        chats: sortChats(b.chats),
        folders: b.folders || [],
        members: membersOf(b.accounts, b.chats),
        memory: b.memory,
        skills: b.skills || [],
        studies: b.studies || [],
        agents: Object.fromEntries(b.states.map((s) => [key(s.chatId, s.accountId), s])),
        screens: Object.fromEntries(b.screens.map((sc) => [screenKey(sc.chatId, sc.accountId, sc.kind), sc])),
        vault: b.vault,
        draftCwd: b.settings.defaultCwd || b.chats[0]?.cwd || b.env.home,
        dark: mq.matches,
      })

      // Come back to where things were. A chat that was cut short comes first, so the offer
      // to continue is the first thing on screen; otherwise the chat that was open, when the
      // window is coming back from a reload or the team is still at work in it.
      if (location.hash === '#open-empty') {
        history.replaceState(null, '', location.href.split('#')[0])
        remember()
        return
      }
      const last = recall()
      const cut = sortChats(b.chats.filter((c) => c.recovery))[0]
      const busy = (id: string): boolean => b.states.some((st) => st.chatId === id && st.phase !== 'idle' && st.phase !== 'error')
      const back = last && b.chats.some((c) => c.id === last.chatId) && (Date.now() - last.at < 3 * 60 * 1000 || busy(last.chatId)) ? last : null
      const open = cut?.id || back?.chatId
      if (open) {
        if (back && back.chatId === open && !isGlobalView(back.view)) set({ view: back.view })
        void get().openChat(open)
      }
      remember()
    },

    async ensureLoaded(id) {
      if (get().loaded[id] || loading.has(id)) return loading.get(id)
      const read = async (): Promise<void> => {
        const first = focusOf({ ...get(), chatId: id })
        const { key: more, tasks, part: begun } = await api.openChat(id, first)
        const rows: Record<string, Item[]> = {}
        const take = (part: ChatPart): void => {
          // Whatever arrived before the transcript goes in first, in the order it came.
          flush()
          set((st) => ({
            agents: { ...st.agents, ...Object.fromEntries(part.states.map((a) => [key(a.chatId, a.accountId), a])) },
            ...(part === begun ? { tasks: { ...st.tasks, [id]: tasks } } : null),
          }))
          for (const [aid, list] of part.rows) {
            const have = (rows[aid] ??= [])
            for (const i of list) if (!withdrawn(i)) have.push(i)
          }
        }
        /** Puts the agents whose rows are complete on screen, and plays over them what happened meanwhile. */
        const show = (who: string[], all: boolean): void => {
          flush()
          const seen = new Set<string>()
          for (const aid of who) for (const i of rows[aid]) seen.add(i.id)
          set((st) => ({
            items: { ...st.items, ...Object.fromEntries(who.map((aid) => [key(id, aid), rows[aid]])) },
            ...(all ? { loaded: { ...st.loaded, [id]: true } } : null),
          }))
          for (const aid of who) arrived.add(key(id, aid))
          // New rows and changes are safe to apply again; text for a row the transcript already has may be in it
          // already, and the row's final change brings the whole text anyway, so only rows it did not have get theirs.
          const mine = (ev: HubEvent): boolean => all || ('accountId' in ev && who.includes(ev.accountId as string))
          const waiting = held.get(id) || []
          const missed = waiting.filter((ev) => mine(ev) && (ev.type !== 'item-delta' || !seen.has(ev.id)))
          held.set(id, waiting.filter((ev) => !mine(ev)))
          if (missed.length) {
            queue.unshift(...missed)
            flush()
          }
        }
        let part = begun
        take(part)
        while (!part.end) {
          // The agent on screen is complete: draw it now.
          if (first && part.done.includes(first)) show([first], false)
          part = await api.openChatPart(more)
          take(part)
        }
        show(Object.keys(rows).filter((aid) => !arrived.has(key(id, aid))), true)
      }
      const job = read()
        .finally(() => {
          loading.delete(id)
          held.delete(id)
          for (const k of [...arrived]) if (k.startsWith(`${id}:`)) arrived.delete(k)
        })
      loading.set(id, job)
      return job
    },

    async openChat(id, accountId) {
      const s = get()
      looked = [...looked.filter((x) => x !== id), id]
      setTimeout(() => forgetOthers(id), 5000)
      // With room for both, each chat has beside it what stood there last. Without, the view stays, as it always did.
      if (s.chatId !== id) leaving(s)
      const stage = useStage.getState()
      const kept = stage.room && (s.chatId !== id || isGlobalView(s.view)) ? (stage.last[id] ?? 'chat') : s.view
      set({
        chatId: id,
        view: isGlobalView(kept) ? 'chat' : kept,
        focus: accountId ? { ...s.focus, [id]: accountId } : s.focus,
      })
      try {
        await get().ensureLoaded(id)
      } catch (e) {
        get().toast(errorText(e), 'error')
        return
      }
      const f = focusOf(get())
      if (f) set((st) => ({ unread: { ...st.unread, [key(id, f)]: 0 } }))
      get().refreshChanges(id)
      if (!get().undos[id]) void api.undoList(id).then((r) => set((st) => (st.undos[id] ? {} : { undos: { ...st.undos, [id]: r } })), () => undefined)
      if (get().things[id] === undefined)
        void api.things([id]).then(([t]) => set((st) => (st.things[id] !== undefined ? {} : { things: { ...st.things, [id]: t || null } })), () => undefined)
      if (!get().results[id])
        void api.result(id).then(
          (r) => set((st) => (st.results[id] || !r ? {} : { results: { ...st.results, [id]: r } })),
          () => undefined,
        )
    },

    newChat(folderId = null) {
      const s = get()
      leaving(s)
      const current = s.chats.find((c) => c.id === s.chatId)
      // A chat started from inside a folder begins where that folder's last chat was working.
      const sibling = folderId ? s.chats.find((c) => c.folderId === folderId) : undefined
      set({ chatId: null, view: 'chat', draftTo: null, draftLead: null, draftFolder: folderId, draftCwd: sibling?.cwd || current?.cwd || s.draftCwd || s.settings.defaultCwd || s.env.home })
    },

    watch(k, step = null, control = false) {
      useLiveUi.getState().set({ tab: 'screens' })
      set({ view: 'live', live: { key: k, step, control } })
    },

    setLive(patch) {
      set((s) => ({ live: { ...s.live, ...patch } }))
    },

    setView(view) {
      if (isGlobalView(view)) leaving(get())
      set({ view })
      const s = get()
      const f = focusOf(s)
      if (chatShown(s) && s.chatId && f) set({ unread: { ...s.unread, [key(s.chatId, f)]: 0 } })
    },

    showChat() {
      const s = get()
      if (!chatShown(s)) return s.setView('chat')
      const f = focusOf(s)
      if (s.chatId && f) set({ unread: { ...s.unread, [key(s.chatId, f)]: 0 } })
    },

    setFocus(accountId) {
      const s = get()
      if (!s.chatId) {
        set({ draftTo: accountId })
        return
      }
      set({ focus: { ...s.focus, [s.chatId]: accountId }, unread: { ...s.unread, [key(s.chatId, accountId)]: 0 } })
    },

    setModal(modal) {
      set({ modal: modal?.kind === 'connectors' ? { kind: 'settings', at: settingsAt('Connectors') } : modal })
    },

    openViewer(paths, index) {
      if (paths.length) set({ viewer: { paths, index: Math.min(Math.max(0, index), paths.length - 1) } })
    },

    closeViewer() {
      set({ viewer: null })
    },

    setDraftCwd(draftCwd) {
      const s = get()
      // A pick on the new-chat screen carries the message being written; anywhere else there is no message to carry.
      set(s.chatId === null ? { draftCwd, draftCarry: { seq: (s.draftCarry?.seq || 0) + 1, from: s.draftCwd, to: draftCwd } } : { draftCwd })
    },

    openDraft(draftCwd) {
      set({ chatId: null, view: 'chat', draftTo: null, draftLead: null, draftFolder: null, draftCwd })
      uiBus.dispatchEvent(new Event('focus-composer'))
    },

    setDraftLead(draftLead) {
      // Picking who leads the next chat also makes them the one you are about to write to.
      set({ draftLead, draftTo: null })
    },

    async send(text, attachments, to, opts) {
      const s = get()
      const target = to || focusOf(s)
      if (!target) {
        s.toast('Add an account first.', 'warn')
        return false
      }
      let along: ReturnType<typeof takeAlong> | undefined
      try {
        let chatId = s.chatId
        if (!chatId) {
          const startedIn = s.draftCwd
          const chat = await api.createChat({ cwd: s.draftCwd, folderId: s.draftFolder })
          chatId = chat.id
          opts?.onCreated?.(chat.id)
          // Someone other than the usual lead was picked to lead this one.
          if (s.draftLead && s.draftLead === target) await api.setChatLead(chat.id, target).then((c) => Object.assign(chat, c))
          if (opts?.ultra) await api.setUltra(chat.id, true).then((c) => Object.assign(chat, c))
          if (opts?.pace) await api.setPace(chat.id, opts.pace).then((c) => Object.assign(chat, c))
          if (opts?.youDecide) await api.setYouDecide(chat.id, true).then((c) => Object.assign(chat, c))
          set((st) => {
            // The person may have moved on while the chat was being made (another chat, another project, another
            // view): the new chat is added where it belongs, and the screen stays where they are.
            const still = st.chatId === null && st.view === 'chat' && st.draftCwd === startedIn
            return {
              ...(still ? { chatId, draftFolder: null, draftLead: null } : {}),
              loaded: { ...st.loaded, [chat.id]: true },
              focus: { ...st.focus, [chat.id]: target },
              chats: sortChats([...st.chats.filter((c) => c.id !== chat.id), chat]),
              tasks: { ...st.tasks, [chat.id]: [] },
            }
          })
          // An answer given in a teammate's card leaves the person where they are.
        } else if (to && !opts?.fromControl && s.focus[chatId] !== to) {
          set((st) => ({ focus: { ...st.focus, [chatId as string]: to } }))
        }
        // A new request: the stage may choose again what it shows. Closed, it stays closed in this chat.
        const stage = useStage.getState()
        if (stage.held[chatId] === 'picked') stage.set({ held: Object.fromEntries(Object.entries(stage.held).filter(([id]) => id !== chatId)) })
        const req: SendRequest = { chatId, to: target, text, attachments }
        if (opts?.moves?.length) req.moves = opts.moves
        if (opts?.marks?.marks.length) req.marks = opts.marks
        if (opts?.mode && opts.mode !== 'chat') req.mode = opts.mode
        if (opts?.goal) req.goal = opts.goal
        else if (opts?.loop) req.loop = opts.loop
        if (opts?.marks?.marks.length) req.marks = opts.marks
        if (opts?.fromControl) req.fromControl = true
        if (opts?.typed?.trim() && !req.fromControl) req.typed = opts.typed
        if (opts?.thorough) req.thorough = true
        if (opts?.first) req.first = true
        if (opts?.readyIn && !req.fromControl) req.readyIn = opts.readyIn
        if (opts?.ways !== undefined && !req.fromControl) req.ways = opts.ways
        if (opts?.geminiReview && !req.mode && !req.goal && !req.loop && !req.fromControl) req.geminiReview = opts.geminiReview
        if (opts?.work && !req.mode && !req.goal && !req.loop && !req.fromControl) req.work = opts.work
        if (opts?.scope && !req.mode && !req.goal && !req.loop && !req.fromControl && !req.work) req.scope = opts.scope
        // What they set in live answers since they last wrote (lib/along.ts). An app command is no message to the team.
        if (req.fromControl || !/^\s*\//.test(text)) {
          along = takeAlong(chatId)
          if (along.lines.length) req.along = along.lines
        }
        // Steering goes only as plain words: anything with a way of working, a goal or a loop is sent as usual.
        if (opts?.steer && !req.mode && !req.goal && !req.loop && !req.fromControl && !req.geminiReview && !req.scope) {
          if (opts.liveGemini) req.liveGemini = true
          // The time is the work's, so it is set on the work under way before the words reach it.
          if (req.readyIn) {
            await api.setTimeBox(chatId, req.readyIn)
            delete req.readyIn
          }
          const how = await api.steer(req)
          if (how === 'sent' && req.liveGemini && isBusy(get().agents[key(chatId, target)]))
            get().toast('Gemini could not take this mid-reply. It is queued.')
          // Approved clips that could not join the reply under way wait for it: said, so "Steer" never misleads.
          if (how === 'sent' && attachments?.some((a) => a.nativeVideoFor) && isBusy(get().agents[key(chatId, target)]))
            get().toast('The native review waits for the current reply. Choose Send now on the queued message to start it at once.')
        } else await api.send(req)
        // Their own words go on screen, wherever they were reading. An answer given in a card moves nothing.
        if (!opts?.fromControl) uiBus.dispatchEvent(new CustomEvent('sent', { detail: key(chatId, target) }))
        return true
      } catch (e) {
        along?.back()
        s.toast(errorText(e), 'error')
        return false
      }
    },

    refreshChanges(chatId) {
      // Several agents finishing together should cost one look at the folder, not four.
      const pending = changeTimers.get(chatId)
      if (pending) clearTimeout(pending)
      changeTimers.set(
        chatId,
        setTimeout(() => {
          changeTimers.delete(chatId)
          void api.folderChanges(chatId).then(
            (c) => set((s) => ({ changes: { ...s.changes, [chatId]: c } })),
            () => undefined,
          )
        }, 350),
      )
    },

    toggleInspector() {
      void api.updateSettings({ inspector: !get().settings.inspector })
    },

    toast(text, level = 'info', action) {
      const id = toastSeq++
      set((s) => ({ toasts: [...s.toasts.slice(-3), { id, level, text, action }] }))
      // One that offers something stays long enough to be taken up.
      setTimeout(() => get().dismissToast(id), action ? 12_000 : level === 'error' ? 8000 : 4500)
    },

    dismissToast(id) {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
    },

    async dequeue(chatId, accountId, itemId, quiet = false) {
      const item = (get().items[key(chatId, accountId)] || []).find((i) => i.id === itemId)
      if (!item || item.kind !== 'user' || !(item.queued || item.unsent)) return null
      try {
        if (!(await api.dequeue(chatId, accountId, itemId))) {
          if (!quiet) get().toast('It has already started, so it can no longer be taken back.')
          return null
        }
      } catch (e) {
        if (!quiet) get().toast(errorText(e), 'error')
        return null
      }
      // The app also says so with a change to the row; taking it out here makes it go at once.
      set((st) => {
        const k = key(chatId, accountId)
        const list = st.items[k]
        return list ? { items: { ...st.items, [k]: list.filter((i) => i.id !== itemId) } } : {}
      })
      return item
    },

    async setUltra(chatId, on) {
      const flip = (v: boolean): void => set((st) => ({ chats: st.chats.map((c) => (c.id === chatId ? { ...c, ultra: v } : c)) }))
      const was = !!get().chats.find((c) => c.id === chatId)?.ultra
      flip(on)
      try {
        await api.setUltra(chatId, on)
        return true
      } catch (e) {
        flip(was)
        get().toast(errorText(e), 'error')
        return false
      }
    },

    async run(p) {
      try {
        return await p
      } catch (e) {
        get().toast(errorText(e), 'error')
        return undefined
      }
    },
  }
})

export const agentKey = key

// Which chat and view were on screen, kept so a reload or a relaunch can come back to them.
const PLACE = 'ensemble.place'

function recall(): { chatId: string; view: View; at: number } | null {
  try {
    const p = JSON.parse(localStorage.getItem(PLACE) || 'null') as { chatId?: unknown; view?: unknown; at?: unknown } | null
    if (!p || typeof p.chatId !== 'string' || typeof p.at !== 'number') return null
    const view = (['chat', 'flow', 'team', 'live', 'result', 'now'] as const).find((v) => v === p.view) || 'chat'
    return { chatId: p.chatId, view, at: p.at }
  } catch {
    return null
  }
}

let remembering = false
function remember(): void {
  if (remembering) return
  remembering = true
  const save = (): void => {
    const s = useStore.getState()
    try {
      if (s.chatId) localStorage.setItem(PLACE, JSON.stringify({ chatId: s.chatId, view: s.view, at: Date.now() }))
      else localStorage.removeItem(PLACE)
    } catch {
      /* nowhere to keep it: the app simply opens on a new chat next time */
    }
  }
  let was = ''
  useStore.subscribe((s) => {
    const now = `${s.chatId}:${s.view}`
    if (now === was) return
    was = now
    save()
  })
  // The time is what says the app was open a moment ago.
  setInterval(save, 60_000)
  save()
}

const NO_AGENTS: Account[] = []

/**
 * The team in this chat: its lead first, then the other accounts in the order they were
 * added, then the agents that were started inside the chat, each after whoever started it.
 */
export function useTeam(withGone = false): Account[] {
  const accounts = useStore((s) => s.accounts)
  const leadId = useStore((s) => leadOf(s)?.id)
  const agents = useStore((s) => (s.chatId ? s.chats.find((c) => c.id === s.chatId)?.agents : undefined) || NO_AGENTS)
  return useMemo(() => teamOf(accounts, leadId, agents, withGone), [accounts, leadId, agents, withGone])
}

/** `withGone` keeps agents that were sent home, so what they did can still be seen. */
export function teamOf(accounts: Account[], leadId: string | undefined, agents: Account[] = NO_AGENTS, withGone = false): Account[] {
  const on = accounts.filter((a) => a.enabled)
  const here = agents.filter((a) => withGone || !a.spawned?.gone)
  const out: Account[] = []
  // Everyone is followed by the agents they started, so a sub-agent sits next to its starter.
  const add = (a: Account): void => {
    out.push(a)
    for (const x of here) if (x.spawned?.by === a.id && !out.includes(x)) add(x)
  }
  for (const a of [...on.filter((a) => a.id === leadId), ...on.filter((a) => a.id !== leadId)]) add(a)
  for (const x of here) if (!out.includes(x)) add(x)
  return out
}

/** The accounts on the team, lead first. Agents started inside chats are not accounts and are left out. */
export function useAccounts(): Account[] {
  const accounts = useStore((s) => s.accounts)
  const leadId = useStore((s) => leadOf(s)?.id)
  return useMemo(() => teamOf(accounts, leadId), [accounts, leadId])
}

export const isBusy = (st: AgentState | undefined): boolean => !!st && st.phase !== 'idle' && st.phase !== 'error'
/** Its reply has ended, but it goes on by itself once something it left running (a command, a helper) ends. */
export const isWaiting = (st: AgentState | undefined): boolean => !!st?.waitsFor?.length && !isBusy(st)
/** Work of its is under way, in a reply or in something it waits for. */
export const atWork = (st: AgentState | undefined): boolean => isBusy(st) || !!st?.waitsFor?.length

// ───────────── narrow looks at the agents ─────────────
// `s.agents` is replaced on every move any agent makes, dozens of times a second with a big team.
// A part of the window that selects the whole map redraws each time; these select only what it
// shows, so it redraws only when that changes.

const SEP = '\u0001'
const ROW = '\u0002'

/** Who is at work in each chat, as text that changes only when that does. Exported for measuring. */
export function liveSignature(s: Pick<State, 'agents'>): string {
  const out: string[] = []
  for (const st of Object.values(s.agents)) if (atWork(st)) out.push(`${st.chatId}${SEP}${st.accountId}${SEP}${st.phase === 'waiting' ? 1 : 0}`)
  return out.join(ROW)
}

/** For each chat with work going on: the agents at work in it, and whether one of them waits for you. */
export function useLiveByChat(): Map<string, { live: Account[]; waiting: boolean }> {
  const sig = useStore(liveSignature)
  const members = useStore((s) => s.members)
  return useMemo(() => {
    const map = new Map<string, { live: Account[]; waiting: boolean }>()
    if (!sig) return map
    for (const row of sig.split(ROW)) {
      const [chatId, accountId, waiting] = row.split(SEP)
      const a = members[accountId]
      if (!a) continue
      const e = map.get(chatId) || { live: [], waiting: false }
      if (waiting === '1') e.waiting = true
      else e.live.push(a)
      map.set(chatId, e)
    }
    return map
  }, [sig, members])
}

/** How much is going on across every chat. Exported for measuring. */
export function workSummary(s: Pick<State, 'agents'>): { working: number; chats: number; waiting: number } {
  let working = 0
  let waiting = 0
  const chats = new Set<string>()
  for (const st of Object.values(s.agents)) {
    if (!atWork(st)) continue
    working++
    chats.add(st.chatId)
    if (st.phase === 'waiting') waiting++
  }
  return { working, chats: chats.size, waiting }
}

/** How much is going on across every chat: agents at work, in how many chats, and how many of them wait for you. */
export const useWorkSummary = (): { working: number; chats: number; waiting: number } => useStore(useShallow(workSummary))

/** What each sign-in is doing, as text. Exported for measuring. */
export function accountWorkSignature(s: Pick<State, 'agents' | 'members'>): string {
  const out: string[] = []
  for (const st of Object.values(s.agents)) {
    if (!isBusy(st)) continue
    const base = s.members[st.accountId]?.spawned?.base || st.accountId
    out.push([base, st.accountId === base ? 1 : 0, st.phase, st.activity || ''].join(SEP))
  }
  return out.join(ROW)
}

/**
 * What each account's sign-in is doing right now: how many agents work on it (its own, and those
 * started on it), and what the first of them is doing, its own first.
 */
export function workByAccount(sig: string): Record<string, { count: number; phase: AgentPhase; activity?: string }> {
  const out: Record<string, { count: number; phase: AgentPhase; activity?: string; own: boolean }> = {}
  if (!sig) return out
  for (const row of sig.split(ROW)) {
    const [base, own, phase, activity] = row.split(SEP)
    const e = out[base]
    if (!e) out[base] = { count: 1, phase: phase as AgentPhase, activity: activity || undefined, own: own === '1' }
    else {
      e.count++
      if (own === '1' && !e.own) Object.assign(e, { phase: phase as AgentPhase, activity: activity || undefined, own: true })
    }
  }
  return out
}

/** The agents of one chat, by account id. A new object only when one of them changes. */
export function chatAgents(s: Pick<State, 'agents'>, chatId: string | null | undefined): Record<string, AgentState> {
  const out: Record<string, AgentState> = {}
  if (!chatId) return out
  for (const st of Object.values(s.agents)) if (st.chatId === chatId) out[st.accountId] = st
  return out
}

export const useChatAgents = (chatId: string | null | undefined): Record<string, AgentState> => useStore(useShallow((s: State) => chatAgents(s, chatId)))

/** How many agents are at work in a chat. */
export const workingIn = (s: Pick<State, 'agents'>, chatId: string | null | undefined): number => {
  if (!chatId) return 0
  let n = 0
  for (const st of Object.values(s.agents)) if (st.chatId === chatId && isBusy(st)) n++
  return n
}

/** An account, or an agent that was started inside a chat, by id. */
export function useAccount(id: string | undefined): Account | undefined {
  return useStore((s) => (id ? s.members[id] : undefined))
}
