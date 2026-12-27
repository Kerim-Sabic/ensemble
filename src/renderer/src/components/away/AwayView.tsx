import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown, CircleAlert, CircleCheck, CircleDashed, FileText, GitPullRequestArrow, ImageOff, Inbox, LayoutGrid, Play, RotateCcw, SquarePen, Target, TriangleAlert, X } from 'lucide-react'
import type { Account, Item } from '@shared/types'
import { mediaKind } from '@shared/tools'
import { reviewWords } from '@shared/work-copies'
import { awayFor, countsOf, endOf, headline, opening, partWords, type AwayBefore, type AwayDigest, type AwayMade, type AwayStory, type AwayTask } from '@shared/away'
import { agentKey, leadOf, useStore, type Modal } from '@/store'
import { goWant, openNeeds, useWants } from '@/lib/goto'
import { needCount, wantWords, type Want } from '@/lib/travel'
import { useStanding } from '@/lib/standing'
import { farShort, farWords, waitWords, type Standing } from '@shared/standing'
import { accentVars, api, baseName, cn, folderLabel, relative } from '@/lib/util'
import { friendlyError } from '@/lib/friendlyError'
import { plain } from '../auto/plain'
import { PermissionCard, QuestionCard } from '../chat/Cards'
import { CutAskList } from '../chat/CutAsk'
import { deliverables, relativeTo } from '../deliverables'
import { AudioPlayer, VideoPlayer } from '../Media'
import { useAtWork, useNeeds as useAllNeeds } from '../home/needs'
import { JobMorning } from '../job/JobMorning'
import { NeedsYouRow, wantKey } from '../NeedsYou'
import { About } from '../home/Lead'
import { useThing, useThings } from '../home/things'
import { openThing } from '../thing/act'
import { ThingPicture } from '../thing/ThingPicture'
import '../home/front.css'
import { Orb } from '../Orb'
import { Button, Segmented } from '../ui'
import { viewFrom } from '../Viewer'
import { startWatches, useWatches } from '../watches/state'
import { Calm } from './Calm'
import { calmTitle } from './words'
import { clock, Note, stretch, Timed, type NoteLine } from './Note'
import { openAt, useAway, type AwayScope } from './state'

type Of<K extends Item['kind']> = Extract<Item, { kind: K }>
type Names = AwayDigest['names']
type Who = Pick<Account, 'accent'> & { name: string }

const who = (names: Names, id: string | undefined): Who => ({ name: (id && names[id]?.name) || 'A teammate', accent: (id && names[id]?.accent) || 'slate' })
/** A window over the page about one chat, once that chat's own rows and tasks are at hand. */
const openModal = (chatId: string, modal: Modal): void => {
  const s = useStore.getState()
  void s.ensureLoaded(chatId).then(() => s.setModal(modal), () => s.toast('That chat could not be opened.', 'error'))
}
const several = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`
const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1)
/** "today", "yesterday", "on Sunday", "on 3 December". */
function day(ts: number): string {
  const from = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((from(new Date()) - from(new Date(ts))) / 86_400_000)
  if (days < 2) return days < 1 ? 'today' : 'yesterday'
  return `on ${new Date(ts).toLocaleDateString(undefined, days < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'long' })}`
}
/** This many finished chats are laid out at once; the rest are a click away, and their number is said. */
const AT_ONCE = 12

/** What waits for the person now: what is new since they left first, and how many older ones there are besides. */
function useNeeds(digest: AwayDigest | null): { fresh: Want[]; chats: Set<string>; loose: number; older: number; /** The chats somebody is at work in. */ on: string[] } {
  useEffect(() => startWatches(), [])
  const all = useWants()
  const on = useAtWork()
  const inbox = useWatches((w) => w.inbox)
  return useMemo(() => {
    const from = digest?.from ?? Infinity
    const known = new Set(digest?.stories.map((s) => s.chatId))
    const open = all.filter((w) => w.kind === 'inbox' || (w.why !== 'reply' && w.why !== 'failed'))
    const loose = (inbox || []).filter((x) => !x.done && x.kind === 'needs-you' && !(x.approval?.chatId || x.chatId) && x.at >= from).length
    const fresh = open.filter((w) => (w.kind === 'inbox' ? loose > 0 : w.why === 'ok' || known.has(w.chatId) || (w.at ?? 0) >= from))
    const chats = new Set(fresh.flatMap((w) => (w.kind === 'chat' ? [w.chatId] : [])))
    // Changes that wait for a review hold their chat too, once nobody is at work in it.
    for (const s of digest?.stories || []) if (!on.includes(s.chatId) && s.tasks.some((t) => t.review)) chats.add(s.chatId)
    return { fresh, chats, loose, older: open.length - fresh.length, on }
  }, [all, on, inbox, digest])
}

export function AwayView() {
  const read = useAway((s) => s.digest)
  // A chat deleted while the page is open leaves it at once, with its words.
  const here = useStore((s) => s.chats.map((c) => c.id).join('\u0001'))
  const digest = useMemo(() => {
    const has = new Set(here.split('\u0001'))
    return read && { ...read, stories: read.stories.filter((s) => has.has(s.chatId)), before: read.before?.filter((b) => has.has(b.chatId)) }
  }, [read, here])
  const scope = useAway((s) => s.scope)
  const problem = useAway((s) => s.problem)
  const load = useAway((s) => s.load)
  useEffect(() => void load(), [load])
  // Kept current while it is open: when an agent starts or stops, or a chat moves on. Never while words stream in.
  const pulse = useStore((s) => `${Object.values(s.agents).filter((a) => a.phase !== 'idle').map((a) => `${a.chatId}:${a.accountId}:${a.phase === 'waiting' || a.phase === 'error' ? a.phase : 'on'}`).sort().join()}|${s.chats.length}|${Math.max(0, ...s.chats.map((c) => c.updatedAt))}`)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const t = setTimeout(() => void load(), 1200)
    return () => clearTimeout(t)
  }, [pulse, load])

  const needs = useNeeds(digest)
  // The one list, for the calm page: the number every place says.
  const wanted = useAllNeeds()
  const [every, setEvery] = useState(false)
  const [whole, setWhole] = useState(false)
  const { things } = useThings()
  // As one text, so the page is drawn again only when somebody's record says something else.
  const standing = useStore((s) => JSON.stringify(Object.fromEntries(s.chats.flatMap((c) => (c.standing ? [[c.id, c.standing]] : [])))))
  const stands = useMemo(() => JSON.parse(standing) as Record<string, Standing>, [standing])

  // The button that opened the page is gone by now. Its keys go on here: Tab to the first action, Page Down to read.
  const page = useRef<HTMLDivElement>(null)
  const shown = !!digest
  useEffect(() => {
    if (shown && (!document.activeElement || document.activeElement === document.body)) page.current?.focus({ preventScroll: true })
  }, [shown])

  if (!digest) {
    return (
      <div className="flex h-full items-center justify-center bg-surface px-6 text-center text-[13px] text-ink-3">
        {problem ? (
          <div>
            <p className="text-ink-2">The record of what happened could not be read.</p>
            <Button className="mt-3" onClick={() => void load()}>Try again</Button>
          </div>
        ) : (
          <span className="animate-fade-in [animation-delay:.4s]" role="status">Reading what happened…</span>
        )}
      </div>
    )
  }

  const { stories, names, absence } = digest
  const counts = countsOf(stories, needs.chats, needs.loose)
  // Each chat stands in one place: the number that counts it, its line in the note and its list are one decision.
  const ends = new Map(stories.map((s) => [s.chatId, endOf(s, needs.chats)]))
  const broke = stories.filter((s) => ends.get(s.chatId) === 'broke')
  const done = stories.filter((s) => ends.get(s.chatId) === 'done' || ends.get(s.chatId) === 'part')
  const running = stories.filter((s) => ends.get(s.chatId) === 'running')
  const waits = needs.fresh.length + needs.chats.size > 0
  const laid = every || done.length <= AT_ONCE + 2 ? done : done.slice(0, AT_ONCE)
  // Nothing waits and nothing broke: then the newest thing to look at opens the page, and the list comes after it (10.0).
  const front = !waits && !broke.length && done[0] && things.some((t) => t.chatId === done[0].chatId && t.shownId) ? done[0] : null
  const rest = laid.filter((s) => s !== front)
  const nothing = !waits && !broke.length && !done.length
  const title = absence || !nothing || running.length ? headline(counts, !!absence) : 'A quiet day. No work finished in the last 24 hours.'
  const gone = awayFor(digest.to - digest.from)
  const note = absence ? `${stretch(digest.from, digest.to)} · ${absence.kind === 'gone' ? `away ${gone}` : `${gone} in other windows`}` : `The last 24 hours, since ${stretch(digest.from, digest.to).split(' to ')[0]}`
  const go = (id: string, again = false): void => {
    const s = stories.find((x) => x.chatId === id)
    const el = document.querySelector<HTMLElement>(`[data-story="${CSS.escape(id)}"]`)
    if (!el && !again && laid.length < done.length && s && done.includes(s)) {
      setEvery(true)
      requestAnimationFrame(() => requestAnimationFrame(() => go(id, true)))
      return
    }
    if (!el) return openAt(id, s?.place?.agent, s?.place?.item)
    el.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    el.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
  }

  const corner = (absence || scope === 'day') && <ScopePick scope={scope} onPick={(v) => void load(v)} />
  if (!whole && (!nothing || waits)) {
    // The newest thing that was made in this time. A chat that asks or broke is told as that, not as finished.
    const made = done.flatMap((s) => things.find((t) => t.chatId === s.chatId && t.shownId) || [])[0] || done.flatMap((s) => things.find((t) => t.chatId === s.chatId) || [])[0]
    const more = done.length - (made ? 1 : 0)
    const parts = [
      more > 0 && (made ? `${more} more finished` : `${several(more, 'chat', 'chats')} finished`),
      broke.length > 0 && `${broke.length} did not finish`,
      running.length > 0 && `${running.length} still at work`,
    ].filter(Boolean)
    return (
      <div ref={page} tabIndex={-1} role="region" aria-label="While you were away" className="h-full overflow-y-auto bg-surface outline-none" data-away-page="calm" data-view-scope>
        <Calm title={calmTitle(counts, needCount(wanted), !!absence)} when={note} corner={corner} thing={made} needs={wanted} chats={[...done, ...broke, ...running].map((s) => ({ id: s.chatId, title: s.title }))} rest={parts.length ? `${parts.join(', ')}, and who did what` : 'Who did what, and when'} onAll={() => setWhole(true)} />
      </div>
    )
  }

  // The note: what went wrong, then what got done, each in a line. What needs the person stands above it, whole and with
  // its buttons, so it has no line here.
  const lines: NoteLine[] = [
    ...broke.map((s) => ({ id: s.chatId, story: s, at: s.at, title: s.title, end: 'broke' as const, says: s.state === 'failed' && !s.part ? friendlyError(s.why).text : s.why || 'It was stopped before it finished.' })),
    ...done.map((s) => ({ id: s.chatId, story: s, at: s.at, title: s.title, end: ends.get(s.chatId)!, says: s.words ? plain(opening(s.words.text, 160).text) : s.fileCount ? several(s.fileCount, 'file changed', 'files changed') : 'Finished' })),
    ...running.map((s) => ({ id: s.chatId, story: s, title: s.title, end: 'running' as const, says: s.later ? 'It ended after you came back' : standsAt(stands[s.chatId], s.resumesAt) || 'Not done yet' })),
  ]

  // Beside whatever comes first on the page.
  const aside = (
    <aside className="min-w-0 space-y-10 @[900px]:sticky @[900px]:top-6 @[900px]:self-start">
      {running.length > 0 && (
        <Section title={running.some((s) => s.later) ? 'Running when you came back' : 'Still running'} small>
          <ul className="-mx-2 space-y-0.5">
            {running.map((s) => (
              <Running key={s.chatId} story={s} />
            ))}
          </ul>
        </Section>
      )}
      {digest.workers.length > 0 && <Workers digest={digest} />}
      {needs.older > 0 && (
        <button type="button" onClick={openNeeds} className="block w-full rounded-[10px] bg-surface-2 px-3 py-2.5 text-left text-[12.5px] leading-snug text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] hover:bg-hover hover:text-ink">
          {several(needs.older, 'chat', 'chats')} needed you before you left. <span className="font-medium text-ink">Show {needs.older === 1 ? 'it' : 'them'}</span>
        </button>
      )}
    </aside>
  )
  const columns = 'grid grid-cols-1 gap-x-14 gap-y-10 @[900px]:grid-cols-[minmax(0,1fr)_264px]'

  return (
    <div ref={page} tabIndex={-1} role="region" aria-label="While you were away" className="h-full overflow-y-auto bg-surface outline-none" data-away-page data-view-scope>
      <div className="@container mx-auto w-full max-w-[1120px] px-4 pt-3 pb-16 sm:px-6">
        <Note digest={digest} title={title} when={note} lines={lines} onLine={(id) => go(id)} corner={<>{!nothing && <Button size="sm" variant="ghost" onClick={() => setWhole(false)}>Show less</Button>}{corner}</>}>
          {waits && (
            <div className={columns}>
              <Section title="Needs you">
                <div className="space-y-8">
                  {needs.fresh.filter((w) => w.kind === 'inbox').map((w) => <Need key={wantKey(w)} want={w} first />)}
                  {[...needs.chats].map((id, k) => (
                    <Waiting key={id} first={!k && !needs.loose} wants={needs.fresh.filter((w) => w.kind === 'chat' && w.chatId === id)} story={stories.find((s) => s.chatId === id)} names={names} atWork={needs.on.includes(id)} />
                  ))}
                </div>
              </Section>
              {aside}
            </div>
          )}
          {front && (
            <div className={columns}>
              <div className="min-w-0"><Story story={front} names={names} lead /></div>
              {aside}
            </div>
          )}
        </Note>

        {nothing && !running.length ? (
          <Quiet absence={!!absence} before={digest.before || []} names={names} />
        ) : (
          <div className={cn('mt-9', columns)}>
            <div className="min-w-0 space-y-12">
              {broke.length > 0 && (
                <Section title="Did not finish">
                  <div className="divide-y divide-line">
                    {broke.map((s) => (
                      <Broke key={s.chatId} story={s} names={names} />
                    ))}
                  </div>
                </Section>
              )}
              {rest.length > 0 && (
                <Section title={front ? 'Also finished' : 'Finished'}>
                  <div className="divide-y divide-line">
                    {rest.map((s, k) => (
                      <Story key={s.chatId} story={s} names={names} lead={!front && k === 0} />
                    ))}
                  </div>
                  {laid.length < done.length && (
                    <Button className="mt-8" onClick={() => setEvery(true)}>Show the other {done.length - laid.length} finished chats</Button>
                  )}
                </Section>
              )}
              {!waits && !broke.length && !done.length && <p className="text-[14px] text-ink-2">Nothing has finished yet, and nothing needs you.</p>}
            </div>
            {!waits && !front && aside}
          </div>
        )}
      </div>
    </div>
  )
}

/** Which stretch the page tells. Only where there are two: with no absence on record it is the last 24 hours, and the line says so. */
function ScopePick({ scope, onPick }: { scope: AwayScope; onPick(v: AwayScope): void }) {
  return (
    <span role="group" aria-label="Which time to show">
      <Segmented<AwayScope> value={scope} onChange={(v) => scope !== v && onPick(v)} options={[{ value: 'last', label: 'While away' }, { value: 'day', label: 'Last 24 hours' }]} />
    </span>
  )
}

function Section({ title, small, children }: { title: string; small?: boolean; children: ReactNode }) {
  return (
    <section>
      <h2 className={cn('text-[13px] font-semibold text-ink-2', small ? 'mb-3' : 'mb-5 border-b border-line pb-2')}>{title}</h2>
      {children}
    </section>
  )
}

function Quiet({ absence, before, names }: { absence: boolean; before: AwayBefore[]; names: Names }) {
  const setView = useStore((s) => s.setView)
  const newChat = useStore((s) => s.newChat)
  return (
    <div className="mt-12 text-center">
      <p className="mx-auto max-w-[44ch] text-[15px] leading-relaxed text-ink-2">
        {absence ? 'No agent was at work, and nothing needs you.' : 'Work that finishes, stops or needs you shows up here, whichever chat it is in.'}
      </p>
      <div className="mt-5 flex justify-center gap-2">
        <Button variant="primary" onClick={() => newChat()}><SquarePen className="size-3.5" /> New chat</Button>
        <Button onClick={() => setView('now')}><LayoutGrid className="size-3.5" /> What is running</Button>
      </div>
      {before.length > 0 && (
        <div className="mx-auto mt-12 max-w-[640px] text-left" data-away-before>
          <Section title="Last finished">
            <ul className="-mt-2 divide-y divide-line">
              {before.map((b) => <Before key={b.chatId} was={b} names={names} />)}
            </ul>
          </Section>
        </div>
      )}
    </div>
  )
}

/** A chat from before the quiet: its name leads to the reply that finished it. */
function Before({ was, names }: { was: AwayBefore; names: Names }) {
  const project = useProject(was.cwd)
  const said = was.words ? plain(opening(was.words.text, 150).text) : ''
  return (
    <li className="py-5 first:pt-2">
      <Title size="small" chatId={was.chatId} title={was.title} agent={was.words?.agent} item={was.words?.item} meta={`${project} · ${was.short ? 'finished in part' : 'finished'} ${day(was.at)} at ${clock(was.at)}${was.words ? ` by ${who(names, was.words.agent).name}` : ''}`} />
      {said && <p className="selectable mt-2 text-[13.5px] leading-[1.6] text-ink-2">{said}</p>}
    </li>
  )
}

/** A chat's name as the way into it, with where it lives beside it. */
function Title({ chatId, title, agent, item, size, meta }: { chatId: string; title: string; agent?: string; item?: string; size: 'big' | 'mid' | 'small'; meta: string }) {
  return (
    <div className="min-w-0">
      <h3 className={cn('font-semibold text-balance', size === 'big' ? 'text-[24px] leading-[1.18] tracking-[-0.025em]' : size === 'mid' ? 'text-[19px] leading-snug tracking-[-0.02em]' : 'text-[14.5px] leading-snug tracking-[-0.01em]')}>
        <button type="button" onClick={() => openAt(chatId, agent, item)} className="rounded-[5px] text-left decoration-1 underline-offset-4 outline-none [overflow-wrap:anywhere] hover:underline focus-visible:shadow-[0_0_0_2px_var(--surface),0_0_0_4px_var(--link)]">
          {title}
        </button>
      </h3>
      <p className="mt-1 text-[12.5px] text-ink-3"><Timed>{meta}</Timed></p>
    </div>
  )
}

function useProject(cwd: string): string {
  return folderLabel(cwd, useStore((s) => s.env.home))
}

// ───────────── what needs the person ─────────────

/** One chat that waits for the person: what it asks first, then what it had finished, so nothing of it is told twice or lost. */
function Waiting({ wants: all, story, names, atWork, first }: { wants: Want[]; story?: AwayStory; names: Names; /** Its changes are asked about when the work has ended. */ atWork: boolean; /** The first of them has the one button in black. */ first: boolean }) {
  const reviews = (!atWork && story?.tasks.filter((t) => t.review)) || []
  // Changes to review have a card of their own here, with what each of them is.
  const wants = reviews.length ? all.filter((w) => w.kind === 'inbox' || w.why !== 'review') : all
  return (
    <div>
      {wants.map((w, n) => <Need key={wantKey(w)} want={w} story={story} first={first && !n} />)}
      {story && reviews.length > 0 && <Reviews story={story} tasks={reviews} names={names} bare={wants.length > 0} first={first && !wants.length} />}
      {story && story.state !== 'running' && (
        <>
          {story.short && <Short story={story} ids={story.short} names={names} />}
          {/* The offer to continue, and a goal that asks, say themselves what stopped. */}
          {reviews.length > 0 && !wants.length && story.state !== 'done' && <p className="mt-3 text-[13px] text-ink-2"><span className="font-medium text-ink">It did not finish.</span> {story.state === 'failed' && !story.part ? friendlyError(story.why).text : story.why}</p>}
          <Body story={story} names={names} before />
        </>
      )}
    </div>
  )
}

/** The question itself with its buttons, not a link to it. Anything that cannot be answered here opens at its row. */
function Need({ want, story, first }: { want: Want; story?: AwayStory; first: boolean }) {
  const variant = first ? 'primary' : 'secondary'
  const chat = useStore((s) => (want.kind === 'chat' ? s.chats.find((c) => c.id === want.chatId) : undefined))
  const loaded = useStore((s) => (want.kind === 'chat' ? !!s.loaded[want.chatId] : true))
  const project = useProject(chat?.cwd || '')
  const run = useStore((s) => s.run)
  const [busy, setBusy] = useState(false)
  const inline = want.kind === 'chat' && want.why === 'ok'
  const thing = useThing(want.kind === 'chat' && inline ? want.chatId : '')
  // The offer to continue as it stands in the chat: it says what was cut short, and what the person was being asked.
  const offer = useStore((s) => (want.kind === 'chat' && want.why === 'resume' ? s.items[agentKey(want.chatId, leadOf(s, want.chatId)?.id || '')]?.findLast((i): i is Of<'notice'> => i.kind === 'notice' && i.action?.kind === 'resume' && !i.action.done) : undefined))
  useEffect(() => {
    if ((inline || (want.kind === 'chat' && want.why === 'resume')) && !loaded) void useStore.getState().ensureLoaded(want.chatId).catch(() => undefined)
  }, [inline, loaded, want])
  // Everyone in this chat who waits, each with the row they wait on.
  const waiting = useStore((s) => (inline ? Object.values(s.agents).filter((a) => a.chatId === want.chatId && a.phase === 'waiting' && a.pendingItemId).map((a) => `${a.accountId}\u0001${a.pendingItemId}`).sort().join('\u0002') : ''))
  if (want.kind === 'inbox') {
    return (
      <Ask icon={Inbox} anchor={wantKey(want)} title={want.of ? 'Going out' : 'Inbox'} meta={want.of ? 'Nothing is sent before you look' : 'Across your watches'} text={want.of ? wantWords(want) : `${several(want.count || 1, 'question', 'questions')} for you.`}>
        <Button variant={variant} size="sm" onClick={() => goWant(want)}>{want.of ? 'Look' : 'Answer'}</Button>
      </Ask>
    )
  }
  if (!chat) return null
  if (want.why === 'ok') {
    const rows = waiting ? waiting.split('\u0002').map((x) => x.split('\u0001') as [string, string]) : []
    return (
      <div data-story={chat.id} className="scroll-mt-4">
        <Title size="small" chatId={chat.id} title={chat.title} agent={want.accountId} item={want.itemId} meta={project} />
        <div className="-mx-1.5 mt-2"><About thing={thing} onOpen={() => (thing ? void openThing(thing) : openAt(chat.id))} /></div>
        {loaded && rows.length ? rows.map(([a, id]) => <Pending key={id} want={want} accountId={a} itemId={id} />) : <div className="mt-2"><NeedsYouRow want={want} dense /></div>}
      </div>
    )
  }
  if (want.why === 'resume') {
    return (
      <Ask icon={RotateCcw} chatId={chat.id} title={chat.title} meta={[project, want.at ? `cut short at ${clock(want.at)}` : ''].filter(Boolean).join(' · ')} text={offer?.text || 'Ensemble was closed while the team was on this. What was finished until then is kept.'} more={offer?.action?.kind === 'resume' && offer.action.asks ? <CutAskList asks={offer.action.asks} chatId={chat.id} /> : null}>
        <Button
          variant={variant}
          size="sm"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            void run(api.resumeChat(chat.id)).then(() => setBusy(false))
          }}
        >
          <Play className="size-3" fill="currentColor" /> Continue where they left off
        </Button>
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(api.dismissRecovery(chat.id))}>Leave it</Button>
        <Button variant="ghost" size="sm" onClick={() => openAt(chat.id)}>Open the chat</Button>
      </Ask>
    )
  }
  if (want.why === 'goal') {
    return (
      <Ask icon={Target} chatId={chat.id} title={chat.title} meta={[project, story?.state === 'stopped' ? `stopped at ${clock(story.at)}` : ''].filter(Boolean).join(' · ')} text={want.text ? plain(want.text) : 'The goal stopped and needs a decision from you.'}>
        <Button variant={variant} size="sm" onClick={() => openAt(chat.id, want.accountId)}>Decide in the chat</Button>
      </Ask>
    )
  }
  if (want.why === 'review') {
    return (
      <Ask icon={GitPullRequestArrow} chatId={chat.id} title={chat.title} meta={project} text={`${cap(reviewWords(want.more || 1))}. They are kept apart until you have looked at them.`}>
        <Button variant={variant} size="sm" onClick={() => goWant(want)}>Review the changes</Button>
      </Ask>
    )
  }
  return (
    <Ask icon={Inbox} chatId={chat.id} title={chat.title} meta={project} text={want.text ? plain(want.text) : 'There is a question for you.'}>
      <Button variant={variant} size="sm" onClick={openNeeds}>Answer</Button>
    </Ask>
  )
}

function Pending({ want, accountId, itemId }: { want: Extract<Want, { kind: 'chat' }>; accountId: string; itemId: string }) {
  const item = useStore((s) => s.items[agentKey(want.chatId, accountId)]?.find((i) => i.id === itemId))
  const asker = useStore((s) => s.members[accountId])
  if (item?.kind !== 'permission' && item?.kind !== 'question') return <div className="mt-2"><NeedsYouRow want={{ ...want, accountId, itemId, more: undefined }} dense /></div>
  return (
    <div>
      {/* A question says itself who asks, and so does a step that waits for an OK. */}
      {item.kind === 'permission' && !!item.social && (
        <p className="mt-3 -mb-1.5 flex items-center gap-1.5 text-[12.5px] text-ink-2">
          <Orb account={asker} size={15} /> {asker?.name || 'A teammate'} asks
        </p>
      )}
      {item.kind === 'permission' ? <PermissionCard item={item as Of<'permission'>} chatId={want.chatId} about /> : <QuestionCard item={item as Of<'question'>} accountId={accountId} />}
    </div>
  )
}

function Ask({ icon: Icon, chatId, anchor, title, meta, text, more, bare, children }: { icon: typeof Inbox; chatId?: string; /** What leads here when it is no chat. */ anchor?: string; title: string; meta: string; /** Its chat is named right above. */ bare?: boolean; text: string; more?: ReactNode; children: ReactNode }) {
  return (
    <div data-story={bare ? undefined : chatId || anchor} className="scroll-mt-4">
      {bare ? null : chatId ? <Title size="small" chatId={chatId} title={title} meta={meta} /> : (
        <div>
          <h3 className="text-[14.5px] font-semibold tracking-[-0.01em]">{title}</h3>
          <p className="mt-1 text-[12.5px] text-ink-3">{meta}</p>
        </div>
      )}
      <div className="mt-3 flex gap-2.5 rounded-[14px] bg-surface-2 p-4 text-[13px] shadow-[inset_0_0_0_1px_var(--line)]">
        <Icon className="mt-px size-[17px] shrink-0 text-warn" strokeWidth={1.9} />
        <div className="min-w-0 flex-1">
          <p className="selectable leading-snug text-ink">{text}</p>
          {more}
          <div className="mt-3 flex flex-wrap gap-2">{children}</div>
        </div>
      </div>
    </div>
  )
}

/** What of a chat waits to be looked at: one card, and each change in a line that opens it when there are several. */
function Reviews({ story, tasks, names, bare, first }: { story: AwayStory; tasks: AwayTask[]; names: Names; bare: boolean; first: boolean }) {
  const see = (t: AwayTask): void => openModal(story.chatId, { kind: 'review', chatId: story.chatId, taskId: t.id })
  const one = tasks.length === 1
  return (
    <Ask icon={GitPullRequestArrow} chatId={story.chatId} title={story.title} meta={useProject(story.cwd)} bare={bare}
      text={one ? `${who(names, tasks[0].agent).name} finished “${tasks[0].title}”. The changes are kept apart until you have looked at them.` : `${cap(reviewWords(tasks.length))}. They are kept apart until you have looked at them.`}
      more={one ? null : (
        <ul className="mt-2 -mx-2">
          {tasks.map((t) => (
            <li key={t.id}>
              <button type="button" onClick={() => see(t)} className="group/rev flex w-full items-baseline gap-2 rounded-[8px] px-2 py-1 text-left outline-none hover:bg-hover focus-visible:shadow-[0_0_0_2px_var(--link)]">
                <span className="min-w-0 truncate font-medium text-ink group-hover/rev:underline">{t.title}</span>
                <span className="shrink-0 text-[12.5px] text-ink-3">{who(names, t.agent).name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}>
      <Button variant={first ? 'primary' : 'secondary'} size="sm" onClick={() => see(tasks[0])}>{one ? 'Review the changes' : 'Review the first'}</Button>
    </Ask>
  )
}

// ───────────── what did not finish ─────────────

function Broke({ story, names }: { story: AwayStory; names: Names }) {
  const project = useProject(story.cwd)
  const loaded = useStore((s) => !!s.loaded[story.chatId])
  const agent = story.place?.agent
  const [sent, setSent] = useState(false)
  const failed = story.state === 'failed'
  useEffect(() => {
    if (failed && !loaded) void useStore.getState().ensureLoaded(story.chatId).catch(() => undefined)
  }, [failed, loaded, story.chatId])
  // The person's own last message there, when nothing has followed the error: plain words can be sent again from here.
  // One with files or approved media is opened instead, so nothing goes along that they do not see.
  const again = useStore((s): string | undefined => {
    if (!failed || !agent || story.part || story.later) return undefined
    const list = s.items[agentKey(story.chatId, agent)]
    const phase = s.agents[agentKey(story.chatId, agent)]?.phase
    if (!list || (phase && phase !== 'idle' && phase !== 'error')) return undefined
    const last = [...list].reverse().find((i): i is Of<'user'> => i.kind === 'user')
    const turn = list.findIndex((i) => i.id === story.place?.item)
    return last && !last.withdrawn && turn >= 0 && list.indexOf(last) < turn && last.text.trim() && !last.attachments?.length ? last.text : undefined
  })
  const said = failed && !story.part ? friendlyError(story.why) : { text: story.why || 'It was stopped before it finished.' }
  return (
    <article data-story={story.chatId} className="scroll-mt-4 py-6 first:pt-0 last:pb-0">
      <Title size="mid" chatId={story.chatId} title={story.title} agent={agent} item={story.place?.item} meta={`${project} · ${failed ? 'failed' : 'stopped'} at ${clock(story.at)} after ${awayFor(story.worked)} of work`} />
      <div className={cn('mt-3 flex gap-2.5 rounded-[14px] p-4 text-[13px]', 'bg-surface-2 shadow-[inset_0_0_0_1px_var(--line)]')}>
        {failed ? <CircleAlert className="mt-px size-[17px] shrink-0 text-bad" /> : <CircleDashed className="mt-px size-[17px] shrink-0 text-ink-3" />}
        <div className="min-w-0 flex-1">
          <p className="selectable leading-snug text-ink">{said.text}</p>
          {story.later && <p className="mt-1.5 leading-snug text-ink-2" data-later>That is how it stood when you came back. The chat has gone on since.</p>}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {again && (
              <Button
                variant="secondary"
                size="sm"
                disabled={sent}
                onClick={() => {
                  setSent(true)
                  void useStore.getState().run(api.send({ chatId: story.chatId, to: agent as string, text: again })).then(() => setSent(false))
                }}
              >
                <RotateCcw className="size-3" /> Try again
              </Button>
            )}
            {story.part && <Button variant="secondary" size="sm" onClick={() => openModal(story.chatId, { kind: 'task', taskId: story.part! })}>Read its report</Button>}
            <Button variant={again || story.part ? 'ghost' : 'secondary'} size="sm" onClick={() => openAt(story.chatId, agent, story.part || story.later ? undefined : story.place?.item)}>{story.part || story.later ? 'Open the chat' : failed ? 'Open where it failed' : 'Open where it stopped'}</Button>
            {again && <span className="text-[12px] text-ink-2">Sends your last message there again.</span>}
          </div>
        </div>
      </div>
      <Body story={story} names={names} before />
    </article>
  )
}

// ───────────── what got done ─────────────

function Story({ story, names, lead }: { story: AwayStory; names: Names; lead: boolean }) {
  const project = useProject(story.cwd)
  // The thing itself first, as it looks. Only of this stretch: what the chat has made since is not what is told here.
  const made = useThing(story.chatId)
  const thing = made?.shownId && !story.later && made.state !== 'growing' ? made : null
  return (
    <article data-story={story.chatId} data-thing={thing?.kind} className="scroll-mt-4 py-8 first:pt-0 last:pb-0">
      {thing && (
        <button type="button" onClick={() => void openThing(thing)} aria-label={`Open ${thing.name}`} className="front-pic mb-4" style={lead ? undefined : { maxWidth: 380 }}>
          <ThingPicture thing={thing} size={lead ? 'lead' : 'small'} />
        </button>
      )}
      <Title
        size={lead ? 'big' : 'mid'}
        chatId={story.chatId}
        title={thing ? thing.headline : story.title}
        agent={story.words?.agent || story.place?.agent}
        item={story.words?.item || story.place?.item}
        meta={`${thing ? `${story.title} · ` : ''}${project} · ${story.short ? 'finished in part' : 'finished'} at ${clock(story.at)} · ${awayFor(story.worked)} of work`}
      />
      {story.short && <Short story={story} ids={story.short} names={names} />}
      {story.goal?.status === 'met' && (
        <p className="mt-3 flex items-start gap-2 text-[13px] text-ink-2">
          <Target className="mt-0.5 size-3.5 shrink-0 text-ok" strokeWidth={2.2} /> <span className="min-w-0"><span className="font-medium text-ok">Goal met.</span> {plain(story.goal.text)}</span>
        </p>
      )}
      <Body story={story} names={names} lead={lead} />
    </article>
  )
}

function Body({ story, names, lead, before }: { story: AwayStory; names: Names; lead?: boolean; before?: boolean }) {
  const said = story.words ? opening(story.words.text, lead ? 420 : 280) : null
  const author = who(names, story.words?.agent)
  const text = said ? plain(said.text) : ''
  return (
    <>
      {text && (
        <div className={cn('max-w-[66ch]', before ? 'mt-5' : 'mt-3.5')}>
          {before && <p className="mb-1 text-[12.5px] font-medium text-ink-2">{story.part ? 'The last reply, before that' : 'The last thing it finished'}</p>}
          <p className={cn('selectable leading-[1.62] text-ink-2', lead ? 'text-[15.5px]' : 'text-[14px]')}>{text}</p>
          <p className="mt-2.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12.5px] text-ink-3">
            <Orb account={author} size={15} />
            <span>{author.name}, <span className="tabular">{clock(story.words!.at)}</span></span>
            {said?.cut && (
              <button type="button" onClick={() => openAt(story.chatId, story.words?.agent, story.words?.item)} className="ml-1 rounded-[5px] font-medium text-link outline-none hover:underline focus-visible:shadow-[0_0_0_2px_var(--link)]">
                Read it all
              </button>
            )}
          </p>
        </div>
      )}
      <Made story={story} lead={lead} />
      <JobMorning chatId={story.chatId} />
      <Evidence story={story} />
      <Parts story={story} names={names} />
    </>
  )
}

/** The pictures, sound and video they made: pictures as pictures, side by side, with a plain word for one that is gone. */
function Made({ story, lead }: { story: AwayStory; lead?: boolean }) {
  // Pictures that already stand large above the story are not shown a second time.
  const above = useStore((s) => (s.things[story.chatId]?.kind === 'picture' ? s.things[story.chatId]!.name : ''))
  // Under a thing that stands there as it looks they are what was made on the way: small.
  const under = useStore((s) => !!s.things[story.chatId]?.looks.length)
  const pictures = above ? [] : story.made.filter((m) => mediaKind(m.path) === 'image')
  const there = pictures.filter((m) => !m.gone)
  const gone = pictures.length - there.length
  const others = story.made.filter((m) => !m.gone && ['audio', 'video'].includes(mediaKind(m.path) || '')).slice(0, 3)
  if (!story.made.length) return null
  // Whole pictures at one height, never cropped to a grid: what was made is what is shown.
  // One that would be left over is shown too: "1 more" takes as much room as the picture.
  const room = lead ? 6 : 4
  const shown = there.slice(0, there.length === room + 1 && story.madeCount === story.made.length ? room + 1 : room)
  const rest = there.length - shown.length + (story.madeCount - story.made.length)
  const one = shown.length === 1 && !rest
  const high = under ? 104 : one ? 300 : lead ? 172 : 136
  return (
    <div className="mt-4 space-y-2.5">
      {shown.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {shown.map((m) => (
            <Shot key={m.path} made={m} height={high} />
          ))}
          {rest > 0 && (
            <button type="button" onClick={() => openModal(story.chatId, { kind: 'deliverables', chatId: story.chatId })} className="flex min-w-20 items-center justify-center rounded-[10px] bg-surface-2 px-3 text-[12.5px] font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] outline-none hover:bg-hover hover:text-ink focus-visible:shadow-[inset_0_0_0_2px_var(--link)]" style={{ height: under ? 104 : lead ? 172 : 136 }}>
              {rest} more
            </button>
          )}
        </div>
      )}
      {others.map((m) => (mediaKind(m.path) === 'audio' ? <AudioPlayer key={m.path} path={m.path} /> : <VideoPlayer key={m.path} path={m.path} compact />))}
      {gone > 0 && (
        <p className="flex items-center gap-1.5 text-[12.5px] text-ink-3">
          <ImageOff className="size-3.5" /> {several(gone, 'picture is', 'pictures are')} no longer on this computer
        </p>
      )}
    </div>
  )
}

function Shot({ made, height }: { made: AwayMade; height: number }) {
  const [failed, setFailed] = useState(false)
  const [ready, setReady] = useState(false)
  const name = baseName(made.path)
  if (failed) {
    return (
      <span className="flex w-44 flex-col items-center justify-center gap-1.5 rounded-[10px] bg-surface-2 px-3 text-center text-[11.5px] text-ink-3 shadow-[inset_0_0_0_1px_var(--line)]" style={{ height: Math.min(height, 172) }}>
        <ImageOff className="size-4" /> No longer on this computer
      </span>
    )
  }
  return (
    <button
      type="button"
      aria-label={`View ${name}`}
      onClick={(e) => viewFrom(e.currentTarget, made.path)}
      data-view-path={made.path}
      className="relative block max-w-full shrink-0 cursor-zoom-in overflow-hidden rounded-[10px] bg-surface-2 outline-none focus-visible:shadow-[0_0_0_2px_var(--surface),0_0_0_4px_var(--link)]"
      style={{ height, minWidth: ready ? 72 : height * 1.4 }}
    >
      <img src={api.fileUrl(made.path)} alt={name} loading="lazy" decoding="async" onLoad={() => setReady(true)} onError={() => setFailed(true)} className="h-full w-auto max-w-full object-cover" />
      <span aria-hidden className="pointer-events-none absolute inset-0 rounded-[10px] shadow-[inset_0_0_0_1px_var(--line-2)]" />
    </button>
  )
}

/** What the checks showed, only when some ran, and the files that changed. */
function Evidence({ story }: { story: AwayStory }) {
  const c = story.checks
  const files = useMemo(() => deliverables({ base: story.cwd, touched: story.files.map((path, k) => ({ path, ts: story.at - k })) } as never).filter((d) => d.group !== 'config'), [story.cwd, story.files, story.at])
  // What a person opens first: pages and documents before code.
  const top = [...files].sort((a, b) => Number(b.lead) - Number(a.lead) || Number(a.group === 'code') - Number(b.group === 'code')).slice(0, 3)
  if (!c && !story.fileCount) return null
  const what = c ? c.what.join(' and ') : ''
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[12.5px]">
      {c && (
        <span className={cn('inline-flex items-center gap-1.5 font-medium', c.state === 'passed' ? 'text-ok' : c.state === 'failed' ? 'text-bad' : 'text-warn')} data-checks={c.state}>
          {c.state === 'passed' ? <CircleCheck className="size-[15px]" /> : c.state === 'failed' ? <CircleAlert className="size-[15px]" /> : <TriangleAlert className="size-[15px]" />}
          {c.state === 'passed' ? `${what} passed` : c.state === 'failed' ? `${what} failed` : `${what} passed, then code changed`}
          {c.line && c.state !== 'stale' && <span className="max-w-[26ch] truncate font-normal text-ink-3" title={c.line}>{c.line}</span>}
        </span>
      )}
      {top.map((d) => (
        <button
          key={d.path}
          type="button"
          title={relativeTo(story.cwd, d.full)}
          onClick={() => openModal(story.chatId, d.open === 'diff' ? { kind: 'diff', chatId: story.chatId, path: d.path } : { kind: 'preview', chatId: story.chatId, path: d.path })}
          className="inline-flex max-w-[30ch] items-center gap-1.5 rounded-[6px] text-ink-2 outline-none hover:text-ink hover:underline focus-visible:shadow-[0_0_0_2px_var(--link)]"
        >
          <FileText className="size-3.5 shrink-0 text-ink-3" /> <span className="truncate">{d.name}</span>
        </button>
      ))}
      {story.fileCount > top.length && (
        <button type="button" onClick={() => openModal(story.chatId, { kind: 'deliverables', chatId: story.chatId })} className="rounded-[6px] text-ink-3 outline-none hover:text-ink hover:underline focus-visible:shadow-[0_0_0_2px_var(--link)]">
          {top.length ? `${several(story.fileCount - top.length, 'more file', 'more files')}` : several(story.fileCount, 'file changed', 'files changed')}
        </button>
      )}
    </div>
  )
}

/** Parts that stayed open under a finished reply. In plain sight, so a chat never reads as all done when it is not. */
function Short({ story, ids, names }: { story: AwayStory; ids: string[]; names: Names }) {
  return (
    <ul className="mt-3 space-y-1.5" data-short>
      {story.tasks.filter((t) => ids.includes(t.id)).map((t) => (
        <li key={t.id} className="flex items-start gap-2 text-[13px] leading-snug text-ink-2">
          <CircleDashed className="mt-px size-4 shrink-0 text-warn" strokeWidth={2} />
          <span className="min-w-0">
            <span className="font-medium text-ink">{t.title}</span> {partWords(t)}, with {who(names, t.agent).name}.{' '}
            <button type="button" onClick={() => openModal(story.chatId, { kind: 'task', taskId: t.id })} className="rounded-[5px] font-medium text-link outline-none hover:underline focus-visible:shadow-[0_0_0_2px_var(--link)]">Read its report</button>
          </span>
        </li>
      ))}
    </ul>
  )
}

/** The parts teammates did, each with how it ended. Folded: the page is for the ten second answer. */
function Parts({ story, names }: { story: AwayStory; names: Names }) {
  const [open, setOpen] = useState(false)
  if (!story.tasks.length) return null
  const done = story.tasks.filter((t) => t.state === 'done').length
  const rest = story.tasks.length - done
  return (
    <div className="mt-3">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="-ml-1.5 inline-flex h-7 items-center gap-1 rounded-[7px] px-1.5 text-[12.5px] font-medium text-ink-2 outline-none hover:bg-hover hover:text-ink focus-visible:shadow-[0_0_0_2px_var(--link)]">
        <ChevronDown className={cn('size-3.5 transition-transform', !open && '-rotate-90')} />
        <span>
          {done ? several(done, 'part finished', 'parts finished') : ''}
          {rest > 0 && <>{done ? ', ' : ''}<span className="text-bad">{several(rest, 'part did not', 'parts did not')}{done ? '' : ' finish'}</span></>}
        </span>
      </button>
      {open && (
        <ul className="mt-1 animate-fade-in">
          {story.tasks.map((t) => (
            <li key={t.id}>
              <button type="button" onClick={() => openModal(story.chatId, { kind: 'task', taskId: t.id })} className="-mx-2 flex w-[calc(100%+16px)] items-center gap-2.5 rounded-[8px] px-2 py-1.5 text-left text-[13px] outline-none hover:bg-hover focus-visible:shadow-[inset_0_0_0_2px_var(--link)]">
                {t.state === 'done' ? <Check className="size-3.5 shrink-0 text-ok" strokeWidth={2.4} /> : t.state === 'failed' ? <X className="size-3.5 shrink-0 text-bad" strokeWidth={2.4} /> : <CircleDashed className="size-3.5 shrink-0 text-ink-3" />}
                <span className="min-w-0 flex-1 truncate">{t.title}{t.state !== 'done' && <span className="text-ink-3"> · {partWords(t)}</span>}</span>
                <span className="flex shrink-0 items-center gap-1.5 text-[12px] text-ink-3">
                  <Orb account={who(names, t.agent)} size={13} /> {who(names, t.agent).name}
                </span>
                <span className="tabular w-11 shrink-0 text-right text-[12px] text-ink-3">{clock(t.at)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ───────────── at the side ─────────────

/** What it waits for, else how far it is: the chat's own record, the same words as everywhere. */
const standsAt = (s: Standing | undefined, resumesAt: number | undefined): string =>
  s?.wait?.says || (resumesAt ? waitWords({ on: 'refill', until: resumesAt }, Date.now()) : s?.far ? farWords(s.far) : '')

function Running({ story }: { story: AwayStory }) {
  // What somebody is doing now, from the live state, one line per chat.
  const line = useStore((s) => {
    const on = Object.values(s.agents).filter((a) => a.chatId === story.chatId && a.phase !== 'idle' && a.phase !== 'error')
    return on.length ? `${on[0].accountId}\u0001${on[0].activity || ''}\u0001${on.length}` : ''
  })
  const [id, activity, n] = line.split('\u0001')
  const agent = useStore((s) => s.members[id])
  const standing = useStanding(story.chatId)
  const since = story.runs.filter((r) => r.end === 'running').map((r) => r.from)
  return (
    <li data-story={story.chatId} className="scroll-mt-4">
      <button type="button" onClick={() => openAt(story.chatId, id || undefined)} className="flex w-full gap-2.5 rounded-[10px] px-2 py-2 text-left outline-none hover:bg-hover focus-visible:shadow-[inset_0_0_0_2px_var(--link)]">
        <Orb account={agent} size={18} live className="mt-0.5 shrink-0" />
        <span className="min-w-0">
          <span className="block truncate text-[13px] font-medium">{story.title}</span>
          <span className="block truncate text-[12px] text-ink-3">{standing?.wait?.says || activity || (id ? 'At work' : story.later ? 'It ended after you came back' : standsAt(standing, story.resumesAt) || 'Waiting to start')}{Number(n) > 1 && !standing?.wait ? ` · ${n} agents` : ''}</span>
          {standing?.far && <span className="block truncate text-[12px] text-ink-3 tabular" title={farWords(standing.far)}>{farShort(standing.far)}</span>}
          {since.length > 0 && !story.later && <span className="block text-[12px] text-ink-3">since <span className="tabular">{clock(Math.min(...since))}</span> · {relative(Math.min(...since))}</span>}
        </span>
      </button>
    </li>
  )
}

function Workers({ digest }: { digest: AwayDigest }) {
  const most = Math.max(1, ...digest.workers.map((w) => w.worked))
  return (
    <Section title="Who did the work" small>
      <ul className="space-y-4">
        {digest.workers.map((w) => {
          const a = who(digest.names, w.id)
          const facts = [w.tasks ? several(w.tasks, 'part', 'parts') : '', several(w.chats, 'chat', 'chats'), w.helpers ? several(w.helpers, 'helper', 'helpers') : ''].filter(Boolean)
          return (
            <li key={w.id} className="flex gap-2.5">
              <Orb account={a} size={18} className="mt-px shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2 text-[13px]">
                  <span className="truncate font-medium">{w.name}</span>
                  <span className="tabular shrink-0 text-[12px] text-ink-2">{awayFor(w.worked)}</span>
                </div>
                <div className="mt-1.5 h-[3px] rounded-full bg-hover" aria-hidden>
                  <div className="h-full min-w-1 rounded-full bg-[var(--a2)]" style={{ ...accentVars(a.accent), width: `${(w.worked / most) * 100}%` }} />
                </div>
                <p className="mt-1.5 text-[12px] text-ink-3">{facts.join(' · ')}</p>
              </div>
            </li>
          )
        })}
      </ul>
    </Section>
  )
}
