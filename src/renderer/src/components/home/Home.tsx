import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ArrowUpFromLine, ArrowUpRight, Check, ChevronDown, Clapperboard, FileDiff, GitMerge, History, LayoutGrid, ListChecks, MessageCircleQuestion, PenLine, RotateCcw, StickyNote, TriangleAlert, X } from 'lucide-react'
import type { Account, Chat, Item } from '@shared/types'
import { finishedLine, type Finished, type NextKind, type NextStep } from '@shared/next-steps'
import { agentKey, leadOf, useLiveByChat, useStore, useTeam } from '@/store'
import { accentVars, api, cn, folderLabel, relative, tildify } from '@/lib/util'
import { openReviews, openWaiting, type Want } from '@/lib/goto'
import { planFrom } from '@/lib/derive'
import { useLazyStore } from '@/lib/lazy'
import { NeedsYouRow, wantKey } from '../NeedsYou'
import { OrbStack } from '../Orb'
import { Tip } from '../ui'
import { Overture } from '../chat/Overture'
import { seedComposer } from '../chat/Composer'
import { recentWork } from '../chat/continue'
import { draftLine, drafts, holdsMoved, isNewSlot, newSlot } from '../chat/drafts'
import { PermissionCard, QuestionCard } from '../chat/Cards'
import { GithubStarter } from '../github/FromGithub'
import { JoinStarter } from '../rooms/Rooms'
import { Tile } from '../live/AgentWindow'
import { TimeLeft } from '../live/TimeLeft'
import { PaceLeft } from '../pace/PaceLeft'
import '../live/live.css'
import { DraftFolder, FolderPicker } from './FolderPicker'
import { FIRST, MODE_STARTERS, RESEARCH_FILED, STARTERS } from './starters'
import { firstTime, pageOf, type Part } from './order'
import { forgetStep, useHomeFacts } from './facts'
import { useNeeds } from './needs'
import './home.css'

// The start page (9.0): the page of a new chat. The message box stays the centre. Under it, only what is true and
// useful now, in this order, each part absent when it has nothing (order.ts):
//   what needs the person      from every chat, answerable or openable here
//   what is being worked on    a live window for each chat at work
//   good next steps            for the chosen folder, from facts on this computer (src/main/next-steps.ts)
//   what was finished lately   with a real picture where there is one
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

  return (
    <div className="welcome">
      <Overture />
      <h1>What are we working on?</h1>
      <DraftFolder />
    </div>
  )
}

/** Whether the list of recent chats is folded away. Unreadable storage keeps it open. */
function readCollapsed(): boolean {
  try { return localStorage.getItem('ensemble.continue.collapsed') === '1' } catch { return false }
}

// ───────────── what needs the person ─────────────

/** The question itself with its buttons, under the row of the chat that asks: answered here, nobody has to go and look. */
function AnswerHere({ want }: { want: Want }) {
  const chatId = want.kind === 'chat' && want.why === 'ok' ? want.chatId : ''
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
  if (!item || (item.kind !== 'permission' && item.kind !== 'question')) return null
  return <div className="home-answer">{item.kind === 'permission' ? <PermissionCard item={item} /> : <QuestionCard item={item} accountId={accountId} />}</div>
}

function NeedsPart({ wants, show }: { wants: Want[]; show: number }) {
  return (
    <section className="home-part continue-needs" data-part="needs" aria-label="Needs you">
      <h2 className="home-label">Needs you <span className="tabular font-normal text-ink-4">{wants.length}</span></h2>
      <ul className="home-card home-needs" aria-label="Waiting for you">
        {wants.slice(0, show).map((w, i) => (
          <li key={wantKey(w)}>
            <NeedsYouRow want={w} dense />
            {i === 0 && <AnswerHere want={w} />}
          </li>
        ))}
      </ul>
      {wants.length > show && <button type="button" className="home-more" onClick={openWaiting}>See all {wants.length} in Mission control</button>}
    </section>
  )
}

// ───────────── what is being worked on ─────────────

/** The steps of the plan under way as "done|all|the step under way", or nothing. Read from the last request on. */
function planLine(items: Item[]): string {
  let from = Math.max(0, items.length - 800)
  for (let i = items.length - 1; i >= from; i--) {
    const it = items[i]
    if (it.kind === 'user' && !it.steered && !it.queued && !it.withdrawn) from = i
  }
  const plan = planFrom(items.slice(from))
  if (plan.length < 2) return ''
  const now = plan.find((s) => s.status === 'in_progress')
  return `${plan.filter((s) => s.status === 'completed').length}|${plan.length}|${now ? now.active || now.text : ''}`
}

/** One chat at work: its name, who is on it, a live window on what one of them does this second, and how far the plan is. */
const WorkCard = memo(function WorkCard({ chat, live }: { chat: Chat; live: Account[] }) {
  const open = useStore((s) => s.openChat)
  const lead = useStore((s) => leadOf(s, chat.id))
  const home = useStore((s) => s.env.home)
  useEffect(() => {
    void useStore.getState().ensureLoaded(chat.id).catch(() => undefined)
  }, [chat.id])
  const leadKey = lead ? agentKey(chat.id, lead.id) : ''
  const plan = useLazyStore((s) => planLine(s.items[leadKey] ?? NO_ITEMS), leadKey)
  // Whose window: someone the lead handed work to when there is one (the lead mostly waits for them), otherwise the lead.
  const shown = live.find((a) => a.id !== lead?.id) || live[0]
  const task = useStore((s) => s.tasks[chat.id]?.find((t) => t.to === shown.id && t.status === 'running')?.title)
  const [done, total, now] = plan ? plan.split('|') : []
  const who = live.length === 1 ? live[0].name : live.length === 2 ? `${live[0].name} and ${live[1].name}` : `${live[0].name}, ${live[1].name} and ${live.length - 2} more`
  const pick = useCallback((id: string) => void open(chat.id, id), [open, chat.id])
  return (
    <div className="home-work" data-work={chat.id} style={accentVars(shown.accent)}>
      <button type="button" className="home-work-head" onClick={() => void open(chat.id)} aria-label={`${chat.title}. ${who} at work. Open the chat`}>
        <span className="home-work-title">{chat.title}</span>
        <span className="home-work-who">
          <OrbStack accounts={live.map((a) => ({ ...a, live: true }))} size={13} max={3} />
          <span className="truncate">{who}</span>
        </span>
      </button>
      <Tile chatId={chat.id} account={shown} lead={shown.id === lead?.id} task={task} at={null} cwd={chat.cwd} onPick={pick} />
      <div className="home-work-foot">
        {total ? (
          <span className="home-progress" title={now || undefined}>
            <span className="home-track" aria-hidden><i style={{ width: `${(100 * Number(done)) / Math.max(1, Number(total))}%` }} /></span>
            <span className="tabular shrink-0">{done} of {total} steps</span>
            {now && <span className="min-w-0 truncate text-ink-4">{now}</span>}
          </span>
        ) : (
          <span className="min-w-0 truncate">{folderLabel(chat.cwd, home)}</span>
        )}
        {/* The time the person gave, or else about how long is left: never both. */}
        <span className="ml-auto shrink-0"><TimeLeft chatId={chat.id} /><PaceLeft chatId={chat.id} /></span>
      </div>
    </div>
  )
})

function WorkPart({ chats, live, show }: { chats: Chat[]; live: Map<string, { live: Account[] }>; show: number }) {
  const setView = useStore((s) => s.setView)
  return (
    <section className="home-part" data-part="work" aria-label="At work now">
      <h2 className="home-label">At work now {chats.length > 1 && <span className="tabular font-normal text-ink-4">{chats.length}</span>}</h2>
      <div className="home-works" data-n={Math.min(show, chats.length)}>
        {chats.slice(0, show).map((c) => <WorkCard key={c.id} chat={c} live={live.get(c.id)!.live} />)}
      </div>
      {chats.length > show && <button type="button" className="home-more" onClick={() => setView('now')}>See all {chats.length} in Mission control</button>}
    </section>
  )
}

// ───────────── good next steps ─────────────

const STEP_ICON: Record<NextKind, typeof History> = { resume: RotateCcw, check: TriangleAlert, review: GitMerge, asked: MessageCircleQuestion, plan: ListChecks, unpushed: ArrowUpFromLine, uncommitted: FileDiff, todo: StickyNote }

/** A step, taken: the chat opens, or its words go in the message box for the person to read and send. */
function take(step: NextStep): void {
  const s = useStore.getState()
  const a = step.action
  if (a.do === 'open') {
    void s.openChat(a.chatId).then(() => a.reviews && openReviews(a.chatId))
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
                  {s.action.do === 'open' ? <ArrowUpRight aria-hidden className="size-3.5" /> : <PenLine aria-hidden className="size-3" />}
                </span>
              </button>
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

function DoneCard({ chat, done }: { chat: Chat; done: Finished }) {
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
        <span className="home-done-mark" aria-hidden>{done.status === 'done' ? <Check className="size-3.5" strokeWidth={2.4} /> : <TriangleAlert className="size-3.5" strokeWidth={2} />}</span>
      )}
      <span className="min-w-0">
        <span className="home-done-title">{chat.title}</span>
        <span className="home-done-line">{line || (picture ? 'Made a picture' : 'Finished')}</span>
        <span className="home-done-when">{folderLabel(chat.cwd, home)} · {relative(done.at)}</span>
      </span>
    </button>
  )
}

// ───────────── the first day ─────────────

function FirstPart() {
  return (
    <section className="home-part" data-part="first" aria-label="Ways to start">
      <h2 className="home-label">Three good ways to start</h2>
      <div className="home-first">
        {FIRST.map((f) => (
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

function Parts() {
  const chats = useStore((s) => s.chats)
  const cwd = useStore((s) => s.draftCwd)
  const folder = useStore((s) => s.draftFolder)
  const env = useStore((s) => s.env)
  const open = useStore((s) => s.openChat)
  const openDraft = useStore((s) => s.openDraft)
  const sidebar = useStore((s) => !s.settings.sidebarCollapsed)
  const live = useLiveByChat()
  const wants = useNeeds()
  // Which chats and projects hold an unsent draft; changes only when that set does, not with each key typed.
  const draftSig = useSyncExternalStore(drafts.subscribe, drafts.signature)
  const windows = env.platform === 'win32'
  const wanted = useMemo(() => new Set(wants.flatMap((w) => (w.kind === 'chat' ? [w.chatId] : []))), [wants])
  const busy = useMemo(() => new Set(chats.filter((c) => (live.get(c.id)?.live.length || 0) > 0).map((c) => c.id)), [chats, live])
  // A chat that waits for the person is said under "Needs you", and not again as a chat at work.
  const working = useMemo(() => chats.filter((c) => busy.has(c.id) && !wanted.has(c.id)), [chats, busy, wanted])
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
  // Those in which something was said come first: a chat nobody has written in has nothing to show.
  const rested = useMemo(() => {
    const list = chats.filter((c) => !busy.has(c.id) && !wanted.has(c.id) && !c.watchId && (!folder || c.folderId === folder))
    return [...list.filter((c) => !!c.snippet), ...list.filter((c) => !c.snippet)].slice(0, 6).map((c) => c.id)
  }, [chats, busy, wanted, folder])
  // Whether steps that come in late may still be added: only while nothing is drawn under them.
  const grow = useRef(true)
  const { facts, settled } = useHomeFacts(cwd, rested, `${chats.length}:${busy.size}`, grow)
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set())
  // A step for a chat that already waits for the person, or is at work, is said above: never twice.
  const steps = useMemo(() => (facts?.steps || []).filter((s) => !gone.has(s.id) && !(s.chatId && (wanted.has(s.chatId) || busy.has(s.chatId)))), [facts, gone, wanted, busy])
  const stepChats = useMemo(() => new Set(steps.flatMap((s) => (s.chatId ? [s.chatId] : []))), [steps])
  const byId = useMemo(() => new Map(chats.map((c) => [c.id, c])), [chats])
  const done = useMemo(
    () => (facts?.done || []).filter((d) => byId.has(d.chatId) && !wanted.has(d.chatId) && !busy.has(d.chatId) && !stepChats.has(d.chatId) && (!!d.picture || !!finishedLine(d))),
    [facts, byId, wanted, busy, stepChats],
  )
  // Without anything to show for them, the recent chats as plain rows, and only while the sidebar that lists them is folded away.
  const recent = useMemo(() => recentWork(chats.filter((c) => !wanted.has(c.id) && !busy.has(c.id)), cwd, folder, windows).slice(0, 3), [chats, wanted, busy, cwd, folder, windows])
  const rows = done.length || sidebar ? [] : recent
  // What is drawn under the steps. An unsent message for another folder is there at once: it comes from this window, not from the engine.
  const below = (settled && (done.length > 0 || rows.length > 0)) || elsewhere.length > 0
  grow.current = !below

  const [collapsed, setCollapsed] = useState(readCollapsed)
  const dismiss = useCallback((s: NextStep) => {
    setGone((g) => new Set([...g, s.id]))
    forgetStep(cwd, s.id)
    void api.dismissNextStep(s.id).catch(() => undefined)
  }, [cwd])

  if (firstTime(chats.length, elsewhere.length)) return <div className="home-parts"><FirstPart /></div>

  const page = pageOf({ needs: wants.length, work: working.length, next: steps.length, done: done.length || rows.length })
  const slot = (p: Part): number => page.find((x) => x.part === p)?.show || 0
  if (!page.length && !elsewhere.length) return null
  return (
    <div className="home-parts" data-settled={settled || undefined}>
      {slot('needs') > 0 && <NeedsPart wants={wants} show={slot('needs')} />}
      {slot('work') > 0 && <WorkPart chats={working} live={live} show={slot('work')} />}
      {slot('next') > 0 && <NextPart steps={steps} show={slot('next')} where={cwd ? folderLabel(cwd, env.home) : ''} onDismiss={dismiss} />}
      {below && (
        <section className="home-part home-in continue-work" data-part="done" aria-label={done.length ? 'Finished lately' : 'Recent work'}>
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
              {done.slice(0, slot('done')).map((d) => <DoneCard key={d.chatId} chat={byId.get(d.chatId)!} done={d} />)}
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
      )}
    </div>
  )
}

export function Shortcuts() {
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
      <div className="workspace-row">
        <FolderPicker />
        <button className="lp-quiet ml-auto shrink-0" onClick={() => setModal({ kind: 'director', chatId: null })}>
          <Clapperboard size={15} strokeWidth={1.8} /> Plan a film
        </button>
        <button className="lp-quiet" aria-expanded={more} aria-controls="lp-starters" onClick={() => setMore(!more)}>
          <LayoutGrid className="size-3.5" strokeWidth={1.8} />
          Ways to start
          <ChevronDown className="lp-chev size-3 text-ink-4 transition-transform" />
        </button>
      </div>
      {!more && <Parts />}
      {more && (
        <div className="animate-rise">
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
      )}
    </div>
  )
}
