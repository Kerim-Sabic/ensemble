// Where the answers in this chat come from. While agents are looking: a board with one column for each question
// or angle. Afterwards: the sources in the order the answer uses them, what each backs and the words that back
// it, then what was opened and not used. It draws from the rows in memory and loads nothing from the web.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { BookOpen, ChevronRight, Copy, Search } from 'lucide-react'
import { angles, cites as mayCite, clock, find, isDoc, references, requests, sourcesLine, standing, standingText, type Angle, type ChatSources, type Step, type WebSource } from '@shared/sources'
import { Menu, MenuItem, Spinner } from '@/components/ui'
import { cn } from '@/lib/util'
import { agentKey, isBusy, leadOf, useStore, type State } from '@/store'
import { chatIndex, citesOf, everyone, haveChecked, nameIn, takeWanted, uiEvents, webCount, type Numbered } from './cites'
import { about, openSource, Passage, QUIET } from './SourceMark'

/** What is being read this moment, and whether anyone is at work: both decide which of the two pictures shows. */
const reading = (s: State, chatId: string): number => {
  let n = 0
  for (const a of everyone(s, chatId)) {
    const rows = s.items[agentKey(chatId, a.id)]
    // What runs is at the end.
    for (let i = (rows?.length || 0) - 1, seen = 0; i >= 0 && seen < 40; i--, seen++) {
      const r = rows![i]
      if (r.kind === 'tool' && r.status === 'running') n++
    }
  }
  return n
}
/** The lead's finished replies: a new one may be the answer the list follows. */
const replies = (s: State, chatId: string): number => {
  const lead = leadOf(s, chatId)?.id
  let n = 0
  for (const r of (lead && s.items[agentKey(chatId, lead)]) || []) if (r.kind === 'assistant' && !r.streaming) n++
  return n
}
const working = (s: State, chatId: string): boolean => everyone(s, chatId).some((a) => isBusy(s.agents[agentKey(chatId, a.id)])) || !!s.tasks[chatId]?.some((t) => t.status === 'running' || t.status === 'queued')

/** A page nobody gave a name to is called by its address. */
const titleOf = (s: WebSource | undefined, key: string): string => s?.title || key.split('~')[0]
const capital = (text: string): string => text.charAt(0).toLocaleUpperCase() + text.slice(1)
const siteOfKey = (s: WebSource | undefined, key: string): string => s?.site || key.split(/[/?~]/)[0]

/** A source no answer has cited, listed the same way as one that was. */
const uncited = (s: WebSource, n: number): Numbered => ({ n, key: s.key, url: s.url, site: s.site, label: s.title || s.site, claim: '', links: [], standing: standing(s), source: s })

const unreadOf = (c: Numbered): boolean => c.standing === 'listed' || c.standing === 'never'

function Title({ url, source, quote, children, className }: { url: string; source?: WebSource; quote?: string; children: ReactNode; className?: string }) {
  return (
    <button onClick={() => openSource(useStore.getState().chatId || '', url, source, quote)} title={url} className={cn('rounded-[4px] text-left break-words hover:underline hover:underline-offset-3', className)}>
      {children}
    </button>
  )
}

function Fold({ label, n, children, open: first = false }: { label: string; n: number; children: ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(first)
  if (!n) return null
  return (
    <section className="border-t border-line pt-1">
      <button aria-expanded={open} onClick={() => setOpen(!open)} className="-ml-1.5 flex h-8 items-center gap-1.5 rounded-[8px] px-1.5 text-[12.5px] font-medium text-ink-2 hover:bg-hover hover:text-ink">
        <ChevronRight className={cn('size-3.5 text-ink-3 transition-transform motion-reduce:transition-none', open && 'rotate-90')} />
        {label}
        <span className="text-ink-3 tabular-nums">{n}</span>
      </button>
      {open && <div className="pt-1 pb-3">{children}</div>}
    </section>
  )
}

function Short({ list, name }: { list: WebSource[]; name(id: string): string }) {
  return (
    <ul className="grid gap-x-6 @3xl:grid-cols-2">
      {list.map((s) => (
        <li key={s.key} className="flex min-w-0 items-start gap-2.5 py-1.5">
          <div className="min-w-0">
            <Title url={s.url} source={s} className="line-clamp-1 text-[13px] text-ink">{titleOf(s, s.key)}</Title>
            <div className="truncate text-[11.5px] text-ink-3">{s.site} · {standingText(s, name)}</div>
          </div>
        </li>
      ))}
    </ul>
  )
}

function Reference({ cite, chatId, name, unnamed }: { cite: Numbered; chatId: string; name(id: string): string; unnamed: boolean }) {
  const s = cite.source
  const unread = unreadOf(cite)
  const title = s?.title || (s ? titleOf(s, s.key) : cite.label)
  const note = about(s, cite.standing, unnamed, name)
  const passage = cite.quote ? <Passage quote={cite.quote} by={name(s!.read!.by)} doc={isDoc(cite.key)} /> : note ? <p className="text-[12px] leading-[1.55] text-ink-3">{note}</p> : null
  return (
    <li data-reference={cite.standing} className="grid grid-cols-[22px_minmax(0,1fr)] gap-x-2.5 border-t border-line py-4 first:border-t-0 @xl:grid-cols-[28px_minmax(0,1fr)] @xl:gap-x-3">
      <span className="pt-[1px] text-right text-[12.5px] font-semibold text-ink-3 tabular-nums">{cite.n}</span>
      <div className="min-w-0">
        <Title url={s?.url || cite.url} source={s} quote={cite.quote} className="text-[14px] leading-[1.4] font-semibold text-ink">{title}</Title>
        <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px] text-ink-3">
          <span className="max-w-full truncate">{cite.site}</span>
          {s?.date && <span>· {s.date}</span>}
          <span aria-hidden>·</span>
          <span className={cn(unread && 'font-medium text-warn')}>{standingText(s, name, unnamed)}</span>
        </div>
        {(cite.claim || passage) && (
          <div className={cn('mt-2.5 grid gap-2.5', cite.claim && passage && '@4xl:grid-cols-2 @4xl:gap-6')}>
            {cite.claim && (
              <p className="text-[12.5px] leading-[1.55] break-words text-ink-2">
                <span className="mr-1 text-[11px] font-medium text-ink-3">Used for:</span>
                {cite.claim}
              </p>
            )}
            {passage}
          </div>
        )}
        {unread && (
          <button className={cn(QUIET, 'mt-2.5')} onClick={() => void haveChecked(chatId, [cite])}>
            Have it checked
          </button>
        )}
      </div>
    </li>
  )
}

function PageRow({ step, index }: { step: Step; index: ChatSources }) {
  const s = find(index, step.key!)
  const url = s?.url || (isDoc(step.key!) ? '' : `https://${step.key!.split('~')[0]}`)
  return (
    <li data-page={step.running ? 'reading' : step.failed ? 'failed' : 'read'} className="flex min-w-0 items-start gap-2.5 py-1.5">
      <div className="min-w-0 flex-1">
        <Title url={url} source={s} className={cn('line-clamp-2 text-[13px] leading-[1.4]', step.failed ? 'text-ink-3' : 'text-ink')}>{titleOf(s, step.key!)}</Title>
        <div className="truncate text-[11.5px] text-ink-3">{siteOfKey(s, step.key!)}</div>
      </div>
      {step.running ? (
        <span className="flex shrink-0 items-center gap-1.5 pt-0.5 text-[11.5px] font-medium text-ink-2">
          <Spinner className="size-3" /> reading now
        </span>
      ) : (
        <span className="shrink-0 pt-0.5 text-[11.5px] text-ink-3 tabular-nums">{step.failed ? 'did not open' : clock(step.at)}</span>
      )}
    </li>
  )
}

function Board({ list, index, name, busy }: { list: Angle[]; index: ChatSources; name(id: string): string; busy: boolean }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(280px,100%),1fr))] items-start gap-x-7 gap-y-6">
      {list.map((a) => {
        const queries = [...new Set(a.searches.map((s) => s.query!))]
        const searching = a.searches.some((s) => s.running)
        const heading = a.title || (queries[0] ? capital(queries[0]) : 'Pages opened')
        const rest = a.title ? queries : queries.slice(1)
        return (
          <section key={a.id} data-angle className="min-w-0 border-t-2 border-line-2 pt-2.5">
            <h3 className="line-clamp-2 text-[13.5px] leading-[1.4] font-semibold break-words text-ink">{heading}</h3>
            <div className="mt-0.5 text-[11.5px] text-ink-3">
              {name(a.by)}
              {a.title ? (a.done || !busy ? ' · done' : ' · on it') : queries.length ? (a.searches.every((s) => s.docs) ? ' · searched your documents' : ' · searched the web') : ''}
              {searching && ' · searching now'}
            </div>
            {rest.length > 0 && (
              <ul className="mt-2 space-y-1">
                {rest.map((q) => (
                  <li key={q} className="flex min-w-0 items-start gap-2 text-[12px] leading-[1.45] text-ink-2">
                    <Search className="mt-[3px] size-3 shrink-0 text-ink-3" aria-label="Searched for" />
                    <span className="min-w-0 break-words">{q}</span>
                  </li>
                ))}
              </ul>
            )}
            <ul className="mt-1.5">
              {a.pages.map((p) => <PageRow key={p.key} step={p} index={index} />)}
            </ul>
            {!a.pages.length && <p className="mt-2 text-[12px] text-ink-3">No page opened yet.</p>}
          </section>
        )
      })}
    </div>
  )
}

const PAGE = 40

export function SourcesView({ chatId }: { chatId: string }) {
  const loaded = useStore((s) => !!s.loaded[chatId])
  const version = useStore((s) => (s.loaded[chatId] ? webCount(s, chatId) : 0))
  const running = useStore((s) => reading(s, chatId))
  const busy = useStore((s) => working(s, chatId))
  const answers = useStore((s) => replies(s, chatId))
  const tasks = useStore((s) => s.tasks[chatId])
  const [picked, setPicked] = useState<string | null>(null)
  const [who, setWho] = useState<string | null>(null)
  const [more, setMore] = useState(PAGE)
  const wanted = useRef<string | null>(null)
  const [asked, setAsked] = useState(0)
  useEffect(() => {
    if (!loaded) void useStore.getState().ensureLoaded(chatId)
  }, [chatId, loaded])
  useEffect(() => {
    const show = (): void => {
      wanted.current = takeWanted(chatId) ?? wanted.current
      setPicked(null)
      setAsked((n) => n + 1)
    }
    show()
    uiEvents.addEventListener('show', show)
    return () => uiEvents.removeEventListener('show', show)
  }, [chatId])

  const { index, all } = useMemo(() => {
    const s = useStore.getState()
    const lead = leadOf(s, chatId)?.id
    const index = chatIndex(chatId, running)
    const all = requests((lead && s.items[agentKey(chatId, lead)]) || []).map((r) => ({ ...r, end: r.end, researched: index.steps.some((x) => x.at >= r.at && x.at < r.end) }))
    return { index, all }
    // What runs changes the steps without finishing one.
  }, [chatId, loaded, version, running, answers])

  const name = useMemo(() => nameIn(chatId), [chatId])
  const researched = all.filter((r) => r.researched || mayCite(r.answer?.text || ''))
  const from = wanted.current
  const request = researched.find((r) => r.id === picked) || (from ? all.find((r) => r.answer?.text === from) : undefined) || researched[researched.length - 1]
  const live = busy && !!request && request === all[all.length - 1] && request.researched
  // The answer the person came from, when it is not the request's last one.
  const text = (from && !picked ? from : request?.answer?.text) || ''

  const view = useMemo(() => {
    const inRequest = (at: number): boolean => !!request && at >= request.at && at < request.end
    const cites = text ? citesOf(chatId, request?.answer?.id || '', text) : null
    const steps = index.steps.filter((x) => inRequest(x.at))
    const people = [...new Set(steps.map((x) => x.by))]
    const mine = (s: WebSource | undefined): boolean => !who || !!s?.visits.some((v) => v.by === who) || !!s?.listed.some((l) => l.by === who)
    const cited = cites?.list || []
    const used = new Set(cited.map((c) => c.source?.key))
    const met = [...index.sources.values()].filter((s) => !used.has(s.key) && mine(s))
    const opened = met.filter((s) => s.visits.some((v) => inRequest(v.at)))
    const seen = met.filter((s) => !s.visits.length && s.listed.some((l) => inRequest(l.at)))
    const board = angles(who ? steps.filter((x) => x.by === who) : steps, tasks || [], request?.at, request?.end)
    return { cited: cited.filter((c) => mine(c.source)), total: cited, people, opened, seen, board, steps, unnamed: index.unnamed.size > 0 }
  }, [chatId, index, request?.id, request?.at, request?.end, text, who, tasks, asked])

  useEffect(() => setMore(PAGE), [request?.id, who])

  if (!loaded) return <div className="flex h-full items-center justify-center"><Spinner className="size-4 text-ink-3" /></div>
  if (!request || (!view.steps.length && !view.total.length)) {
    return (
      <div className="flex h-full min-h-0 flex-col items-center justify-center gap-2 px-8 text-center" data-sources="none">
        <BookOpen className="size-5 text-ink-3" strokeWidth={1.6} />
        <p className="text-[13.5px] font-medium text-ink">{busy ? 'No pages yet' : 'No sources yet'}</p>
        <p className="max-w-[320px] text-[12.5px] leading-[1.55] text-ink-3">{busy ? 'The team is at work. Searches and pages show here as they happen.' : 'When an agent searches the web, opens a page or reads a document for this chat, you see it here, with who opened it and what it was used for.'}</p>
      </div>
    )
  }

  // Without an answer that cites anything, the pages that were opened are the list.
  const answered = !live && view.total.length > 0
  const list = answered ? view.cited : []
  const unread = list.filter(unreadOf)
  const openedNow = new Set(view.steps.filter((x) => x.kind === 'read' && !x.running && !x.failed && (!who || x.by === who)).map((x) => x.key)).size
  const readingNow = view.steps.filter((x) => x.running && x.kind === 'read').length
  const summary = live
    ? `Looking now · ${openedNow} ${openedNow === 1 ? 'page' : 'pages'} opened${readingNow ? `, ${readingNow} being read` : ''}`
    : answered ? sourcesLine(view.total) : `${view.opened.length} ${view.opened.length === 1 ? 'page' : 'pages'} opened, none cited in an answer`
  const copyable = answered ? list : view.opened.map((s, i) => uncited(s, i + 1))
  const copy = (): void => {
    void navigator.clipboard.writeText(references(copyable, name)).then(
      () => useStore.getState().toast(`${copyable.length === 1 ? 'Reference' : 'References'} copied.`),
      () => useStore.getState().toast('Could not copy to the clipboard.', 'error'),
    )
  }
  const chip = (id: string | null, label: string): ReactNode => (
    <button key={id || 'all'} aria-pressed={who === id} onClick={() => setWho(id)} className={cn('h-6 rounded-full px-2.5 text-[12px] font-medium', who === id ? 'bg-active text-ink' : 'text-ink-3 hover:bg-hover hover:text-ink')}>
      {label}
    </button>
  )

  return (
    <div className="@container flex h-full min-h-0 min-w-0 flex-col" data-sources={live ? 'live' : 'list'}>
      <header className="shrink-0 border-b border-line px-4 pt-3 pb-2.5 @2xl:px-7">
        <div className={cn('mx-auto', !live && 'max-w-[980px]')}>
          <div className="flex flex-col items-start gap-2 @lg:flex-row @lg:items-center @lg:justify-between">
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold text-ink">Sources</h2>
              <p className="text-[12px] text-ink-3" role="status">{summary}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 empty:hidden">
              {unread.length > 1 && (
                <button className={QUIET} onClick={() => void haveChecked(chatId, unread)}>
                  Have {unread.length} checked
                </button>
              )}
              {!live && copyable.length > 0 && (
                <button className={QUIET} onClick={copy}>
                  <Copy className="size-3" /> Copy as references
                </button>
              )}
            </div>
          </div>
          {(researched.length > 1 || view.people.length > 1) && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              {researched.length > 1 && (
                <Menu
                  width={260}
                  trigger={
                    <button className="flex h-6 max-w-full min-w-0 items-center gap-1 rounded-[7px] px-2 text-[12px] text-ink-2 shadow-[inset_0_0_0_1px_var(--line-2)] hover:bg-hover">
                      <span className="max-w-[240px] truncate">{request.text || 'A message with files'}</span>
                      <ChevronRight className="size-3 shrink-0 rotate-90 text-ink-3" />
                    </button>
                  }
                >
                  {[...researched].reverse().map((r) => (
                    <MenuItem key={r.id} checked={r.id === request.id} hint={clock(r.at)} onSelect={() => { wanted.current = null; setPicked(r.id) }}>
                      {r.text || 'A message with files'}
                    </MenuItem>
                  ))}
                </Menu>
              )}
              {view.people.length > 1 && (
                <div className="flex flex-wrap items-center gap-0.5" role="group" aria-label="Show what one agent did">
                  {chip(null, 'Everyone')}
                  {view.people.map((id) => chip(id, name(id)))}
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-8 @2xl:px-7">
        {live ? (
          <div className="pt-1.5">
            <Board list={view.board} index={index} name={name} busy={busy} />
          </div>
        ) : (
          <div className="mx-auto max-w-[980px]">
            {answered ? (
              <ol aria-label="Sources in the order the answer uses them">
                {list.slice(0, more).map((c) => <Reference key={c.key} cite={c} chatId={chatId} name={name} unnamed={view.unnamed} />)}
              </ol>
            ) : (
              <div className="mb-3">
                <Short list={view.opened.slice(0, more)} name={name} />
              </div>
            )}
            {(answered ? list : view.opened).length > more && (
              <button className={cn(QUIET, 'mb-4')} onClick={() => setMore(more + PAGE * 2)}>
                Show more ({(answered ? list : view.opened).length - more})
              </button>
            )}
            {answered && !list.length && <p className="py-4 text-[12.5px] text-ink-3">None of the answer's sources involve {name(who!)}.</p>}
            {answered && (
              <Fold label="Opened, not used" n={view.opened.length}>
                <Short list={view.opened} name={name} />
              </Fold>
            )}
            <Fold label="Only seen in search results" n={view.seen.length}>
              <Short list={view.seen} name={name} />
            </Fold>
            <Fold label="How it was looked up" n={view.board.length}>
              <div className="pt-2">
                <Board list={view.board} index={index} name={name} busy={false} />
              </div>
            </Fold>
          </div>
        )}
      </div>
    </div>
  )
}
