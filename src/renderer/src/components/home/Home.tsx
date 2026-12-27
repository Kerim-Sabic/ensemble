import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { ArrowRight, ArrowUpFromLine, ArrowUpRight, Check, ChevronDown, Clapperboard, FileDiff, FolderInput, GitMerge, History, LayoutGrid, ListChecks, MessageCircleQuestion, MessageSquareText, PenLine, RotateCcw, Square, StickyNote, TriangleAlert, X } from 'lucide-react'
import type { Account, Chat, Item } from '@shared/types'
import { finishedLine, type Finished, type NextKind, type NextStep } from '@shared/next-steps'
import { agentKey, leadOf, useLiveByChat, useStore, useTeam } from '@/store'
import { accentVars, api, cn, errorText, folderLabel, relative, tildify } from '@/lib/util'
import { goWant, openReviews, type Want } from '@/lib/goto'
import { listCount, needCount } from '@/lib/travel'
import { labelOf, type Scene } from '@/lib/scene'
import { useStreamed } from '@/lib/streams'
import { NeedsYouRow } from '../NeedsYou'
import { InboxAsk } from '../watches/InboxList'
import { useWatches } from '../watches/state'
import { needRows } from '../watches/words'
import { Orb, OrbStack } from '../Orb'
import { Kbd, Tip } from '../ui'
import { Overture } from '../chat/Overture'
import { seedComposer } from '../chat/Composer'
import { recentWork } from '../chat/continue'
import { draftLine, drafts, holdsMoved, isNewSlot, newSlot } from '../chat/drafts'
import { PermissionCard, QuestionCard } from '../chat/Cards'
import { GithubStarter } from '../github/FromGithub'
import { JoinStarter } from '../rooms/Rooms'
import { LabelIcon, Tile, useScene } from '../live/AgentWindow'
import { TimeLeft } from '../live/TimeLeft'
import { useStanding } from '@/lib/standing'
import { stopEverything } from '@/lib/stop-all'
import { farShort, farWords } from '@shared/standing'
import '../live/live.css'
import { WhereLine } from '../chat/composer/Where'
import { DraftFolder } from './FolderPicker'
import { FIRST, FIRST_EMPTY, MODE_STARTERS, RESEARCH_FILED, STARTERS } from './starters'
import { firstSteps, firstTime, MOST, pageOf, ROOM, type Part } from './order'
import { forgetStep, useHomeFacts } from './facts'
import { useAtWork, useNeeds, useReady } from './needs'
import { firstSentence, heldUp, sayNow } from './say'
import { HomeButtons } from '../buttons/HomeButtons'
import { Here } from './Here'
import { WishButton } from '../wishes/WishButton'
import { WishLine } from '../wishes/Done'
import { frontOf } from './front'
import { About, Also, Lead, isShort } from './Lead'
import { useThing, useThings } from './things'
import './home.css'
import './front.css'

// The start page (9.0): the page of a new chat. Above the message box, the one sentence that matters most right now,
// with the one step it leads to (say.ts). Under the box, only what is true and useful, in this order, each part absent
// when it has nothing (order.ts):
//   what needs the person      from every chat, answerable or openable here
//   what is being worked on    a live window for each chat at work
//   good next steps            for the chosen folder, from facts on this computer (src/main/next-steps.ts)
//   what was finished lately   with a real picture where there is one, replies nobody has read first
// On a wide window what goes on by itself (at work, finished) has a column of its own on the right.
// Someone with no chats sees three ways to start instead. Nothing here sends anything by itself.

const NO_ITEMS: Item[] = []

export function EmptyState() {
  const team = useTeam()
  const setModal = useStore((s) => s.setModal)
  if (!team.length) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-8 text-center">
        <h1 className="text-[26px] font-semibold tracking-[-0.025em]">Bring your accounts together</h1>
        <p className="mt-2 max-w-[400px] text-[14px] leading-relaxed text-balance text-ink-2">Add the accounts you already use. One leads, the rest pitch in.</p>
        <button onClick={() => setModal({ kind: 'add-account' })} className="mt-6 h-10 rounded-[11px] bg-ink px-5 text-[14px] font-medium text-inverse hover:opacity-90">
          Add an account
        </button>
      </div>
    )
  }

  return <Welcome />
}

function Welcome() {
  const fresh = useStore((s) => s.chats.length === 0)
  if (!fresh) return <Greeting />
  return (
    <div className="welcome">
      <Overture />
      <h1>What are we working on?</h1>
      <DraftFolder />
    </div>
  )
}

/** Once there is history: one line for what matters most, and the one step it leads to. Its height never changes. */
function Greeting() {
  const chats = useStore((s) => s.chats)
  const needs = useNeeds()
  const ready = useReady()
  const working = useAtWork()
  const said = useMemo(() => {
    const byId = new Map(chats.map((c) => [c.id, c.title]))
    const last = chats.filter((c) => !!c.snippet && !c.watchId).reduce<Chat | undefined>((a, c) => (!a || c.updatedAt > a.updatedAt ? c : a), undefined)
    return sayNow({ needs, ready, working, last: last?.id, title: (id) => byId.get(id) || 'A chat', hour: new Date().getHours() })
  }, [chats, needs, ready, working])
  const act = said.act
  const go = (): void => {
    const s = useStore.getState()
    if (act?.want) return goWant(act.want)
    if (act?.watch) return void s.openChat(act.watch).then(() => useStore.getState().setView('live'))
    if (act?.open) void s.openChat(act.open)
  }
  return (
    <div className="welcome hello" data-says={said.kind} data-needs={needCount(needs)}>
      <div className="hello-row">
        <Overture />
        <div className="min-w-0 flex-1">
          <h1 title={said.title}>{said.title}</h1>
          {/* How long is left stands once on this page: on the tile of the chat it is about. */}
          <p>{said.sub}</p>
        </div>
        {act && (
          <button type="button" className="hello-act" onClick={go}>
            {act.label} {said.kind === 'needs' ? <Kbd>Alt J</Kbd> : <ArrowRight aria-hidden className="size-3.5" />}
          </button>
        )}
      </div>
      <DraftFolder />
    </div>
  )
}

/** Whether the list of recent chats is folded away. Unreadable storage keeps it open. */
function readCollapsed(): boolean {
  try { return localStorage.getItem('ensemble.continue.collapsed') === '1' } catch { return false }
}

// ───────────── what needs the person ─────────────

/** A row, and under it the question itself with its buttons: answered here, nobody has to go and look. */
function NeedHere({ want, front }: { want: Want; /** With the thing it is about (10.0). */ front?: boolean }) {
  const chatId = want.kind === 'chat' && want.why === 'ok' ? want.chatId : ''
  const thing = useThing(front ? chatId : '')
  const only = want.kind === 'chat' ? want.accountId : undefined
  const loaded = useStore((s) => !chatId || !!s.loaded[chatId])
  useEffect(() => {
    if (chatId && !loaded) void useStore.getState().ensureLoaded(chatId).catch(() => undefined)
  }, [chatId, loaded])
  const pending = useStore((s) => {
    if (!chatId) return ''
    for (const a of Object.values(s.agents)) if (a.chatId === chatId && a.phase === 'waiting' && a.pendingItemId && (!only || a.accountId === only)) return `${a.accountId}\u0001${a.pendingItemId}`
    return ''
  })
  const [accountId, itemId] = pending.split('\u0001')
  const item = useStore((s) => (pending ? s.items[agentKey(chatId, accountId)]?.find((i) => i.id === itemId) : undefined))
  // Its place is kept while the chat is read, so that nothing under it moves.
  const waits = !!chatId && !loaded
  const card = item?.kind === 'permission' ? <PermissionCard item={item} chatId={chatId} about={!front} /> : item?.kind === 'question' ? <QuestionCard item={item} accountId={accountId} /> : null
  return (
    <>
      <NeedsYouRow want={want} dense named={(waits || !!card) && !(want.kind === 'chat' && want.more)} />
      <div className={front && chatId ? 'front-ask' : 'contents'}>
        {front && !!chatId && (thing !== null || item?.kind === 'permission') && <About thing={thing} onOpen={() => goWant(want)} />}
        {waits ? <div className="home-answer home-answer-wait" aria-hidden /> : card && <div className="home-answer">{card}</div>}
      </div>
    </>
  )
}

/**
 * The one list of what needs the person (10.0): every chat, every question of a watch, what waits to go out. Each is
 * answered here or leads to where it is. Every other place says the number and leads to this list (lib/goto.ts).
 */
function NeedsPart({ wants, all = wants, show, front }: { wants: Want[]; /** Every one there is, where one of them stands large beside this list. */ all?: Want[]; show: number; front?: boolean }) {
  const items = useWatches((w) => w.inbox)
  const chats = useStore((s) => s.chats)
  const known = useMemo(() => new Set(chats.map((c) => c.id)), [chats])
  // A teammate who waits has its card here, with the thing it is about: not the Inbox's row for the same question too.
  const rows = useMemo(() => needRows(wants, items, known).map((r) => {
    const ok = wants.find((w) => w.kind === 'chat' && w.why === 'ok' && w.chatId === r.key)
    return ok ? { key: r.key, want: ok, items: [] } : r
  }), [wants, items, known])
  const [whole, setWhole] = useState(false)
  const count = needCount(wants)
  const said = listCount(all, wants)
  return (
    <section className="home-part continue-needs" data-part="needs" data-count={count} aria-label="Needs you" tabIndex={-1}>
      <h2 className="home-label">Needs you{said > 0 && <span className="home-count">{said}</span>}</h2>
      <ul className="home-card home-needs" aria-label="Needs you">
        {rows.slice(0, whole ? rows.length : show).map((r, i) => (
          <li key={r.key} data-need={r.key}>
            {r.want && (r.want.kind === 'chat' && (i === 0 || (front && r.want.why === 'ok')) ? <NeedHere want={r.want} front={front} /> : <NeedsYouRow want={r.want} dense />)}
            {r.items.map((x) => <InboxAsk key={x.id} item={x} />)}
          </li>
        ))}
      </ul>
      {rows.length > show && <button type="button" className="home-more" aria-expanded={whole} onClick={() => setWhole(!whole)}>{whole ? 'Show fewer' : `Show all ${count}`}</button>}
    </section>
  )
}

// ───────────── what is being worked on ─────────────

type Words = Extract<Scene, { kind: 'words' | 'note' }>

/** What was said, in its first sentence. Once that is whole nothing here listens to the words that follow. */
function FirstWords({ scene }: { scene: Words }) {
  const on = scene.kind === 'words' ? scene.streaming : scene.writing
  const whole = useRef('')
  const text = useStreamed(scene.id, scene.text, scene.kind === 'words' && on && whole.current !== scene.id)
  const says = useMemo(() => firstSentence(text, on), [text, on])
  if (says) whole.current = scene.id
  return <span className="home-words">{says || (on ? <span className="shimmer-text">Writing</span> : 'It is in the chat.')}</span>
}

/** The live window of a chat at work. Words are said in one sentence: a table or a list has no room in it. */
function WorkWindow({ chatId, account, lead, task, cwd, onPick }: { chatId: string; account: Account; lead: boolean; task?: string; cwd: string; onPick(id: string): void }) {
  const { scene } = useScene(chatId, account.id, null, true)
  if (!scene || !(scene.kind === 'note' || (scene.kind === 'words' && scene.of === 'answer'))) return <Tile chatId={chatId} account={account} lead={lead} task={task} at={null} cwd={cwd} onPick={onPick} />
  const label = labelOf(scene, cwd, lead)
  const what = scene.kind === 'note' && label.title === task ? 'The brief' : label.title || label.word
  return (
    <button type="button" className="lv-tile" style={accentVars(account.accent)} onClick={() => onPick(account.id)} aria-label={`${[account.name, task, what].filter(Boolean).join(': ')}. Show large`}>
      <span className="lv-tile-head">
        <Orb account={account} size={16} live />
        <span className="shrink-0 font-medium text-ink">{account.name}</span>
        {lead && <span className="shrink-0 text-[11px] text-ink-3">Lead</span>}
        <span className="min-w-0 flex-1 truncate text-ink-2">{task}</span>
      </span>
      <span className="lv-tile-bar">
        <LabelIcon icon={label.icon} className="size-3 shrink-0" />
        <span className="lv-what">{what}</span>
      </span>
      <span className="lv-tile-body"><FirstWords key={scene.id} scene={scene} /></span>
    </button>
  )
}

/** One chat at work: its name, who is on it, a live window on what one of them does this second, and how far the plan is. */
const WorkCard = memo(function WorkCard({ chat, live }: { chat: Chat; live: Account[] }) {
  const open = useStore((s) => s.openChat)
  const lead = useStore((s) => leadOf(s, chat.id))
  const home = useStore((s) => s.env.home)
  useEffect(() => {
    void useStore.getState().ensureLoaded(chat.id).catch(() => undefined)
  }, [chat.id])
  const standing = useStanding(chat.id)
  const far = standing?.far
  // Whose window: someone the lead handed work to when there is one (the lead mostly waits for them), otherwise the lead.
  const shown = live.find((a) => a.id !== lead?.id) || live[0]
  const task = useStore((s) => s.tasks[chat.id]?.find((t) => t.to === shown.id && t.status === 'running')?.title)
  const who = live.length === 1 ? live[0].name : live.length === 2 ? `${live[0].name} and ${live[1].name}` : `${live[0].name}, ${live[1].name} and ${live.length - 2} more`
  const pick = useCallback((id: string) => void open(chat.id, id), [open, chat.id])
  return (
    <div className="home-work" data-work={chat.id} style={accentVars(shown.accent)}>
      <button type="button" className="home-work-head" onClick={() => void open(chat.id)} aria-label={`${chat.title}. ${who} at work. Open the chat`}>
        <span className="home-work-title">{chat.title}</span>
        {/* One agent is named by its own window below. Several stand here, by name where the card has the room for it. */}
        {live.length > 1 && (
          <span className="home-work-who" title={who}>
            <OrbStack accounts={live.map((a) => ({ ...a, live: true }))} size={13} max={3} />
            <span>{who}</span>
          </span>
        )}
      </button>
      <WorkWindow chatId={chat.id} account={shown} lead={shown.id === lead?.id} task={task} cwd={chat.cwd} onPick={pick} />
      <div className="home-work-foot">
        {standing?.wait ? (
          <span className="min-w-0 truncate" title={standing.wait.says}>{standing.wait.says}</span>
        ) : far ? (
          <span className="home-progress" title={farWords(far)}>
            <span className="home-track" aria-hidden><i style={{ width: `${(100 * far.done) / far.total}%` }} /></span>
            <span className="tabular shrink-0">{farShort(far)}</span>
            {far.now && <span className="min-w-0 truncate text-ink-4">{far.now}</span>}
          </span>
        ) : (
          <span className="min-w-0 truncate">{folderLabel(chat.cwd, home)}</span>
        )}
        <span className="ml-auto shrink-0"><TimeLeft chatId={chat.id} /></span>
      </div>
    </div>
  )
})

function WorkPart({ chats, live, show }: { chats: Chat[]; live: Map<string, { live: Account[] }>; show: number }) {
  const setView = useStore((s) => s.setView)
  return (
    <section className="home-part" data-part="work" aria-label="At work now">
      <div className="home-head">
        <h2 className="home-label">At work now {chats.length > 1 && <span className="tabular font-normal text-ink-4">{chats.length}</span>}</h2>
        <button type="button" className="home-more" data-stop-everything onClick={stopEverything}><Square aria-hidden className="mr-1.5 size-2.5 fill-current" strokeWidth={0} />{chats.length > 1 ? 'Stop everything' : 'Stop'}</button>
      </div>
      <div className="home-works" data-n={Math.min(show, chats.length)}>
        {chats.slice(0, show).map((c) => <WorkCard key={c.id} chat={c} live={live.get(c.id)!.live} />)}
      </div>
      {chats.length > show && <button type="button" className="home-more" onClick={() => setView('now')}>See all {chats.length} at work</button>}
    </section>
  )
}

// ───────────── good next steps ─────────────

const STEP_ICON: Record<NextKind, typeof History> = { resume: RotateCcw, check: TriangleAlert, review: GitMerge, asked: MessageCircleQuestion, plan: ListChecks, unpushed: ArrowUpFromLine, uncommitted: FileDiff, todo: StickyNote, elsewhere: FolderInput }

/** One press: the conversation becomes a chat here and opens, and the message box is ready for the next words. */
export async function goOnHere(talk: string): Promise<boolean> {
  const s = useStore.getState()
  try {
    const r = await api.importRun([talk], 'continue', false)
    if (!r.chatId) throw new Error('That conversation is not there any more.')
    await s.openChat(r.chatId)
    return true
  } catch (e) {
    s.toast(errorText(e))
    return false
  }
}

/** A step, taken: the chat opens, or its words go in the message box for the person to read and send. */
function take(step: NextStep): void {
  const s = useStore.getState()
  const a = step.action
  if (a.do === 'open') {
    void s.openChat(a.chatId).then(() => a.reviews && openReviews(a.chatId))
    return
  }
  if (a.do === 'bring') {
    void goOnHere(a.talk)
    return
  }
  if (!a.chatId) return seedComposer(a.text)
  const id = a.chatId
  // The box of that chat takes the words once it is on screen.
  void s.openChat(id).then(() => setTimeout(() => useStore.getState().chatId === id && seedComposer(a.text), 80))
}

function NextPart({ steps, show, where, onDismiss }: { steps: NextStep[]; show: number; where: string; onDismiss(step: NextStep): void }) {
  const [all, setAll] = useState(false)
  const list = all ? steps : steps.slice(0, show)
  return (
    <section className="home-part home-in" data-part="next" aria-label="Good next steps">
      <h2 className="home-label">Next steps{where ? <> in <span className="text-ink-2">{where}</span></> : ''}</h2>
      <ul className="home-card home-next">
        {list.map((s) => {
          const Icon = STEP_ICON[s.kind]
          return (
            <li key={s.id} className="home-step" data-step={s.kind}>
              <button type="button" className="home-step-main" onClick={() => take(s)} aria-label={`${s.title}. ${s.evidence}. ${s.action.label}.`}>
                <Icon aria-hidden className={cn('size-[15px] shrink-0', s.kind === 'check' ? 'text-bad' : s.kind === 'resume' || s.kind === 'review' ? 'text-warn' : 'text-ink-3')} strokeWidth={1.9} />
                <span className="min-w-0">
                  <span className="home-step-title">{s.title}</span>
                  <span className="home-step-why">{s.evidence}</span>
                </span>
                <span className="home-step-act">
                  {s.action.label}
                  {s.action.do !== 'write' ? <ArrowUpRight aria-hidden className="size-3.5" /> : <PenLine aria-hidden className="size-3" />}
                </span>
              </button>
              {s.action.do === 'write' && <WishButton text={s.action.text} chatId={s.action.chatId} className="home-step-x home-step-room" onDone={() => onDismiss(s)} />}
              <Tip label="Not now" side="left">
                <button type="button" className="home-step-x" aria-label={`Not now: ${s.title}`} onClick={() => onDismiss(s)}>
                  <X className="size-3.5" />
                </button>
              </Tip>
            </li>
          )
        })}
      </ul>
      {!all && steps.length > show && <button type="button" className="home-more" onClick={() => setAll(true)}>Show all {steps.length}</button>}
    </section>
  )
}

// ───────────── what was finished lately ─────────────

function DoneCard({ chat, done, fresh }: { chat: Chat; done: Finished; /** Its reply has not been read yet. */ fresh: boolean }) {
  const open = useStore((s) => s.openChat)
  const home = useStore((s) => s.env.home)
  const [broken, setBroken] = useState(false)
  const line = finishedLine(done)
  const picture = done.picture && !broken ? done.picture : undefined
  return (
    <button type="button" className="continue-row home-done" data-done={chat.id} title={chat.title + '\n' + tildify(chat.cwd, home)} onClick={() => void open(chat.id)}>
      {picture ? (
        <img className="home-done-pic" src={api.fileUrl(picture)} alt="" loading="lazy" draggable={false} onError={() => setBroken(true)} />
      ) : (
        <span className="home-done-mark" data-new={fresh || undefined} aria-hidden>{fresh ? <MessageSquareText className="size-3.5" strokeWidth={2} /> : done.status === 'done' ? <Check className="size-3.5" strokeWidth={2.4} /> : <TriangleAlert className="size-3.5" strokeWidth={2} />}</span>
      )}
      <span className="min-w-0">
        <span className="home-done-title">{chat.title}</span>
        <span className="home-done-line">{line || picture || !fresh ? line || (picture ? 'Made a picture' : 'Finished') : <span className="home-new">New reply</span>}</span>
        <span className="home-done-when">{fresh && (line || picture) && <span className="home-new">New · </span>}{folderLabel(chat.cwd, home)} · {relative(done.at)}</span>
      </span>
    </button>
  )
}

// ───────────── the first day ─────────────

/** `empty`: nothing is in the chosen folder, so nothing is asked about it. Undefined until that is known: the place is kept, and nothing moves. */
function FirstPart({ empty }: { empty: boolean | undefined }) {
  return (
    <section className={cn('home-part', empty === undefined ? 'invisible' : 'home-in')} data-part="first" data-empty={empty} aria-label="Ways to start">
      <h2 className="home-label">Three good ways to start</h2>
      <div className="home-first">
        {(empty === false ? FIRST : FIRST_EMPTY).map((f) => (
          <button key={f.title} type="button" onClick={() => seedComposer(f.says)} aria-label={`${f.title}. Puts this in the message box: ${f.says}`}>
            <f.icon aria-hidden size={16} strokeWidth={1.7} />
            <span className="t">{f.title}</span>
            <span className="d">{f.says}</span>
            <span className="a">Put it in the box <PenLine aria-hidden className="size-3" /></span>
          </button>
        ))}
      </div>
    </section>
  )
}

// ───────────── the page ─────────────

/** Whether the page has two columns: what goes on by itself then stands on the right (home.css, the same width). */
const WIDE = '(min-width: 1600px)'
const onWide = (f: () => void): (() => void) => {
  const mq = window.matchMedia(WIDE)
  mq.addEventListener('change', f)
  return () => mq.removeEventListener('change', f)
}
const useWide = (): boolean => useSyncExternalStore(onWide, () => window.matchMedia(WIDE).matches)

/** `ways`: the ways to start, while they are open. They take the place of what is under the box, not of the column beside it. */
function Parts({ ways, front }: { ways?: ReactNode; /** The page opens on what was made (10.0): the thing on the left, the rest beside it. */ front?: boolean }) {
  const chats = useStore((s) => s.chats)
  const cwd = useStore((s) => s.draftCwd)
  const folder = useStore((s) => s.draftFolder)
  const env = useStore((s) => s.env)
  const open = useStore((s) => s.openChat)
  const openDraft = useStore((s) => s.openDraft)
  const sidebar = useStore((s) => !s.settings.sidebarCollapsed)
  const live = useLiveByChat()
  const wants = useNeeds()
  const ready = useReady()
  const wide = useWide()
  // Which chats and projects hold an unsent draft; changes only when that set does, not with each key typed.
  const draftSig = useSyncExternalStore(drafts.subscribe, drafts.signature)
  const windows = env.platform === 'win32'
  const wanted = useMemo(() => new Set(wants.flatMap((w) => (w.kind === 'chat' ? [w.chatId] : []))), [wants])
  const unread = useMemo(() => new Set(ready.map((w) => w.chatId)), [ready])
  const busy = useMemo(() => new Set(chats.filter((c) => (live.get(c.id)?.live.length || 0) > 0).map((c) => c.id)), [chats, live])
  // A chat that waits for the person is said under "Needs you", and not again as a chat at work.
  const working = useMemo(() => {
    const held = heldUp(wants)
    return chats.filter((c) => busy.has(c.id) && !held.has(c.id))
  }, [chats, busy, wants])
  const { chatDrafts, elsewhere } = useMemo(() => {
    void draftSig
    const here = newSlot(cwd, windows)
    const list = drafts.list()
    return {
      chatDrafts: new Set(list.flatMap(([slot]) => (isNewSlot(slot) ? [] : [slot]))),
      // A new chat's unsent words for another project: kept there, not carried into this one. The latest two, and every
      // one that holds a message moved out of its chat: this list may be the only way to it.
      elsewhere: list.filter(([slot, d]) => isNewSlot(slot) && slot !== here && slot !== 'new:' && !!d.cwd).filter(([, d], n) => n < 2 || holdsMoved(d)),
    }
  }, [draftSig, cwd, windows])

  // The chats at rest that the engine is asked about: what each left behind when it last finished.
  // A reply nobody has read comes first, and a chat nobody has written in last: it has nothing to show.
  const rested = useMemo(() => {
    const list = chats.filter((c) => !busy.has(c.id) && !wanted.has(c.id) && !c.watchId && (!folder || c.folderId === folder))
    const rank = (c: Chat): number => (unread.has(c.id) ? 0 : c.snippet ? 1 : 2)
    return [0, 1, 2].flatMap((n) => list.filter((c) => rank(c) === n)).slice(0, 6).map((c) => c.id)
  }, [chats, busy, wanted, unread, folder])
  // Whether steps that come in late may still be added: only while nothing is drawn under them.
  const grow = useRef(true)
  const { facts, settled } = useHomeFacts(cwd, rested, `${chats.length}:${busy.size}`, grow)
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set())
  // A step for a chat that already waits for the person, or is at work, is said above: never twice.
  const steps = useMemo(() => (facts?.steps || []).filter((s) => !gone.has(s.id) && !(s.chatId && (wanted.has(s.chatId) || busy.has(s.chatId)))), [facts, gone, wanted, busy])
  const stepChats = useMemo(() => new Set(steps.flatMap((s) => (s.chatId ? [s.chatId] : []))), [steps])
  const byId = useMemo(() => new Map(chats.map((c) => [c.id, c])), [chats])
  const done = useMemo(() => {
    const at = (id: string): boolean => byId.has(id) && !wanted.has(id) && !busy.has(id) && !stepChats.has(id)
    const known = new Map((facts?.done || []).map((d) => [d.chatId, d]))
    // A reply nobody has read is always here, whatever else is known of it: the sentence above names it.
    const news = [...unread].filter(at).map((id) => known.get(id) || { chatId: id, at: byId.get(id)!.updatedAt, status: 'done' as const, files: 0, checks: [] })
    return [...news, ...[...known.values()].filter((d) => at(d.chatId) && !unread.has(d.chatId) && (!!d.picture || !!finishedLine(d)))]
  }, [facts, byId, wanted, busy, unread, stepChats])
  // Without anything to show for them, the recent chats as plain rows: where the sidebar that lists them is folded away,
  // and in the column on the right, which would be empty.
  const recent = useMemo(() => recentWork(chats.filter((c) => !wanted.has(c.id) && !busy.has(c.id)), cwd, folder, windows).slice(0, 3), [chats, wanted, busy, cwd, folder, windows])
  const rows = done.length || (sidebar && !wide) ? [] : recent
  // What is drawn under the steps. An unsent message for another folder is there at once: it comes from this window, not from the engine.
  const below = (settled && (done.length > 0 || rows.length > 0)) || elsewhere.length > 0
  grow.current = !below

  const { things, ready: thingsReady } = useThings()
  const top = useMemo(() => {
    const asks = new Set(wants.flatMap((w) => (w.kind === 'chat' && w.why === 'ok' ? [w.chatId] : [])))
    return frontOf(folder ? things.filter((t) => byId.get(t.chatId)?.folderId === folder) : things, { unread, asks, busy })
  }, [things, wants, unread, busy, folder, byId])
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const dismiss = useCallback((s: NextStep) => {
    setGone((g) => new Set([...g, s.id]))
    forgetStep(cwd, s.id)
    void api.dismissNextStep(s.id).catch(() => undefined)
  }, [cwd])

  // Two columns from the first paint on or not at all: only where something surely stands in the second one.
  const beside = useRef(false)
  beside.current = wide && (beside.current || working.length > 0 || rested.length > 0)

  if (firstTime(chats.length, elsewhere.length)) {
    const begun = firstSteps(steps)
    // Under the ways to start, and the line above them stands from the first paint on: steps that come in late move nothing.
    return (
      <div className="home-parts">
        {ways || (
          <>
            <FirstPart empty={!cwd || (facts ? facts.empty : settled || undefined)} />
            <button type="button" className="home-more home-elsewhere" onClick={() => useStore.getState().setModal({ kind: 'import' })}>Started something in another app? Go on with it here</button>
            <WishLine />
            {begun.length > 0 && <NextPart steps={begun} show={MOST.next} where={cwd ? folderLabel(cwd, env.home) : ''} onDismiss={dismiss} />}
          </>
        )}
      </div>
    )
  }

  const two = beside.current
  const page = pageOf({ needs: wants.length, work: working.length, next: steps.length, done: done.length || rows.length }, two ? ROOM + 3 : ROOM)
  const slot = (p: Part): number => page.find((x) => x.part === p)?.show || 0
  // What the sentence above the box has said in full is not said again, unless it can be answered right here.
  const said = wants.length === 1 && needCount(wants) === 1 && !(wants[0].kind === 'chat' && wants[0].why === 'ok')
  const part: Record<Part, ReactNode> = {
    needs: slot('needs') > 0 && !said && <NeedsPart key="needs" wants={wants} show={slot('needs')} />,
    work: slot('work') > 0 && <WorkPart key="work" chats={working} live={live} show={slot('work')} />,
    next: slot('next') > 0 && <NextPart key="next" steps={steps} show={slot('next')} where={cwd ? folderLabel(cwd, env.home) : ''} onDismiss={dismiss} />,
    done: below && (
        <section key="done" className="home-part home-in continue-work" data-part="done" aria-label={done.length ? 'Finished lately' : 'Recent work'}>
          <button className="continue-label" aria-expanded={!collapsed} onClick={() => {
            setCollapsed(!collapsed)
            try { localStorage.setItem('ensemble.continue.collapsed', collapsed ? '0' : '1') } catch { /* In-memory only. */ }
          }}>
            {done.length ? 'Finished lately' : 'Continue working'} <ChevronDown size={13} />
          </button>
          {!collapsed && elsewhere.map(([slotId, d]) => (
            <button key={slotId} className="continue-row" data-draft={slotId} title={'An unsent message for a new chat in ' + tildify(d.cwd!, env.home)} onClick={() => openDraft(d.cwd!)}>
              <PenLine size={15} strokeWidth={1.7} />
              <span className="truncate text-ink">{draftLine(d)}</span>
              <span className="truncate">{folderLabel(d.cwd!, env.home)}</span>
              <span className="text-right text-link">{d.at ? 'Draft · ' + relative(d.at) : 'Draft'}</span>
              <ArrowUpRight size={14} />
            </button>
          ))}
          {!collapsed && settled && done.length > 0 && (
            <div className="home-dones" data-n={Math.min(slot('done'), done.length)}>
              {done.slice(0, slot('done')).map((d) => <DoneCard key={d.chatId} chat={byId.get(d.chatId)!} done={d} fresh={unread.has(d.chatId)} />)}
            </div>
          )}
          {!collapsed && settled && rows.slice(0, slot('done')).map((c) => {
            const status = c.recovery ? 'Interrupted' : chatDrafts.has(c.id) ? 'Unsent draft' : ''
            return (
              <button key={c.id} className="continue-row" title={c.title + '\n' + tildify(c.cwd, env.home)} onClick={() => void open(c.id)}>
                <History size={15} strokeWidth={1.7} />
                <span className="truncate text-ink">{c.title}</span>
                <span className="truncate">{folderLabel(c.cwd, env.home)}</span>
                <span className={cn('text-right tabular-nums', status && (c.recovery ? 'text-warn' : 'text-link'))}>{status || relative(c.updatedAt)}</span>
                <ArrowUpRight size={14} />
              </button>
            )
          })}
        </section>
    ),
  }
  if (front) {
    if (!thingsReady) return null
    // What stands large already says that its chat has changes to look at, or a reply: its row would say it twice.
    const beside = wants.filter((w) => !(w.kind === 'chat' && w.why !== 'ok' && w.chatId === top.lead?.chatId))
    const nexts = steps.filter((s) => s.chatId !== top.lead?.chatId)
    const aside = beside.length + working.length + nexts.length > 0
    return (
      <div className="front-in" data-two={(aside && !!top.lead) || undefined} data-asks={beside.length > 0 || undefined} data-first={(beside.length > 0 && !!top.lead && isShort(top.lead)) || undefined}>
        <h1 className="sr-only">{top.lead ? 'What was made, and what needs you' : 'What needs you'}</h1>
        {(top.lead || elsewhere.length > 0 || !aside) && (
          <div className="front-main">
            {top.lead && <Lead key={top.lead.chatId} thing={top.lead} fresh={unread.has(top.lead.chatId)} />}
            <WishLine only="done" />
            {top.also.length > 0 && <Also things={top.also} unread={unread} />}
            {top.also.length > 0 && chats.length > 4 && <button type="button" className="home-more front-all" onClick={() => useStore.getState().setView('library')}>See everything that was made</button>}
            {!top.lead && !elsewhere.length && part.done}
            {elsewhere.length > 0 && <div className="mt-5">{elsewhere.map(([slotId, d]) => (
              <button key={slotId} className="continue-row" data-draft={slotId} title={'An unsent message for a new chat in ' + tildify(d.cwd!, env.home)} onClick={() => openDraft(d.cwd!)}>
                <PenLine size={15} strokeWidth={1.7} />
                <span className="truncate text-ink">{draftLine(d)}</span>
                <span className="truncate">{folderLabel(d.cwd!, env.home)}</span>
                <span className="text-right text-link">{d.at ? 'Draft · ' + relative(d.at) : 'Draft'}</span>
                <ArrowUpRight size={14} />
              </button>
            ))}</div>}
            <HomeButtons cwd={cwd} />
            <Here />
            <WishLine only="waiting" />
          </div>
        )}
        {aside && (
          <div className="front-aside" role="complementary" aria-label="What needs you, and what goes on">
            {beside.length > 0 && <NeedsPart wants={beside} all={wants} show={3} front />}
            {working.length > 0 && <WorkPart chats={working} live={live} show={2} />}
            {settled && nexts.length > 0 && <NextPart steps={nexts} show={beside.length || working.length ? 1 : 2} where="" onDismiss={dismiss} />}
            {!top.lead && !elsewhere.length && <HomeButtons cwd={cwd} />}
          </div>
        )}
      </div>
    )
  }
  if (two) {
    return (
      <>
        <div className="home-parts home-main" data-settled={settled || undefined}>{ways || <>{part.needs}<Here /><WishLine /><HomeButtons cwd={cwd} />{part.next}</>}</div>
        <div className="home-parts home-side" role="complementary" aria-label="At work and finished">{part.work}{part.done}</div>
      </>
    )
  }
  if (ways) return <div className="home-parts">{ways}</div>
  if (!page.length && !elsewhere.length) return <><Here /><WishLine /><HomeButtons cwd={cwd} /></>
  return <div className="home-parts" data-settled={settled || undefined}>{part.needs}{part.work}<Here /><WishLine /><HomeButtons cwd={cwd} />{part.next}{part.done}</div>
}

/** Whether the start page opens on what was made: from the first chat on. Before that it shows the ways to start. */
export const useFront = (): boolean => {
  const chats = useStore((s) => !s.chatId && s.chats.length > 0)
  return useTeam().length > 0 && chats
}

export function Front() {
  return <div className="front-page"><Parts front /></div>
}

export function Shortcuts({ front }: { front?: boolean } = {}) {
  const team = useTeam()
  const env = useStore((s) => s.env)
  const settings = useStore((s) => s.settings)
  const hasVault = useStore((s) => !!s.vault)
  const [more, setMore] = useState(false)
  const setModal = useStore((s) => s.setModal)
  if (!team.length) return null
  const can = { gpt: team.some((a) => a.provider === 'chatgpt'), browser: env.canBrowse && settings.browser, computer: env.canControl && settings.computer !== 'off' }
  const starters = STARTERS.filter((s) => !('needs' in s) || can[s.needs])
  const seed = (text: string): void => {
    seedComposer(text)
    setMore(false)
  }
  return (
    <div className="shortcuts">
      {front && <DraftFolder />}
      <div className="workspace-row">
        <WhereLine />
        <button className="lp-quiet ml-auto" aria-expanded={more} aria-controls="lp-starters" onClick={() => setMore(!more)}>
          <LayoutGrid className="size-3.5" strokeWidth={1.8} />
          Ways to start
          <ChevronDown className="lp-chev size-3 text-ink-4 transition-transform" />
        </button>
      </div>
      {(() => {
        const ways = more && (
          <div className="home-ways animate-rise">
            <div id="lp-starters" className="lp-starters">
              {starters.map((s) => (
                <button key={s.title} onClick={() => seed(hasVault && s.title === 'Research in parallel' ? RESEARCH_FILED : s.text)}>
                  <s.icon size={16} strokeWidth={1.7} />
                  <span className="min-w-0">
                    <span className="t">{s.title}</span>
                    <span className="d">{s.blurb}</span>
                  </span>
                </button>
              ))}
              {/* The one way that is not a message: it opens the film's own plan. */}
              <button onClick={() => setModal({ kind: 'director', chatId: null })}>
                <Clapperboard size={16} strokeWidth={1.7} />
                <span className="min-w-0">
                  <span className="t">Plan a film</span>
                  <span className="d">Script, shots and sound, agreed before anything is made</span>
                </span>
              </button>
            </div>
            <div className="lp-more">
              {MODE_STARTERS.map((m) => (
                <Tip key={m.label} label={m.tip}>
                  <button onClick={() => seed(m.text)} className="flex h-7 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--line-2)] transition-colors hover:bg-hover hover:text-ink">
                    <m.icon size={14} className="text-ink-3" />
                    {m.label}
                  </button>
                </Tip>
              ))}
              <GithubStarter />
              <JoinStarter />
            </div>
          </div>
        )
        return front ? ways || null : <Parts ways={ways} />
      })()}
    </div>
  )
}
