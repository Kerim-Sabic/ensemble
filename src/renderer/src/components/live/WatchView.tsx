import { Children, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, useLayoutEffect } from 'react'
import { Check, Hand, LayoutGrid, PanelRight, Square } from 'lucide-react'
import { restsOf, stretchAt } from '@shared/worktime'
import { jobWords } from '@shared/own-work'
import { agentKey, focusOf, isBusy, useStore } from '@/store'
import { cn, duration } from '@/lib/util'
import { columnsFor, interestOf, pickStage, sceneOf } from '@/lib/scene'
import { teamBeats } from '@/lib/teamflow'
import { replyRows, askWords, endedWords, offersResult, readyWords, replyOf, stillOpen, worthShowing } from '@/lib/stage'
import { useLazyStore } from '@/lib/lazy'
import { clockOf } from '@/lib/timescale'
import { Button, IconButton } from '../ui'
import { useMeasured } from '../ultra/fit'
import { useFacts } from '../team/facts'
import { revealItem } from '../chat/Transcript'
import { useStagePick } from '../stage/pick'
import { Running } from '../running/Running'
import { NeedLine } from './Answer'
import { goToAsk, useAsk, useAskPlace } from './asks'
import { useChatThen } from './then'
import { useStanding } from '@/lib/standing'
import { Alone, OneTime, Together } from './Status'
import { wroteOf } from '@/lib/streams'
import { hiddenOf, liveOf } from './feed'
import { RestRow, Stage, Tile, useScene } from './AgentWindow'
import { After } from './After'
import { Steps } from './Steps'
import { Ribbon, takesKeys, usePlay } from './Ribbon'
import { freshLook, useLiveUi } from './ui'
import { useStage } from '../stage/state'
import { useWork } from './useWork'
import { useTime } from '../time/state'
import { CodeThen } from '../time/then'
import { TimeLine } from '../time/TimeLine'

/** The work itself: everyone's windows, now or at any moment since it began. */
/** Under this height of Live the timeline starts folded. */
const SHORT = 600

export function WatchView({ chatId, tabs }: { chatId: string; tabs(now: 'work' | 'summary'): ReactNode }) {
  const ui = useLiveUi()
  const { who, at, playing, watched, set } = ui
  const work = useWork(chatId, ui.run)
  const { team, leadId, rows, states, runs, run, lanes, now } = work
  const facts = useFacts(chatId, team, leadId)
  const cwd = useStore((s) => s.chats.find((c) => c.id === chatId)?.cwd)
  const setFocus = useStore((s) => s.setFocus)
  const showChat = useStore((s) => s.showChat)
  const [measure, width] = useMeasured<HTMLDivElement>()
  const narrow = width > 0 && width < 860
  // A low window (the message box stands under Live there) gives its height to the large window: the timeline folds to
  // one line until it is asked for.
  const [box, setBox] = useState<HTMLDivElement | null>(null)
  const [short, setShort] = useState(false)
  const root = useCallback((el: HTMLDivElement | null) => { measure(el); setBox(el) }, [measure])
  useLayoutEffect(() => {
    if (!box) return
    const fit = (): void => setShort(box.clientHeight > 0 && box.clientHeight < SHORT)
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(box)
    return () => ro.disconnect()
  }, [box])
  const beside = useStage((s) => s.both)
  // Beside the chat the lead's words to the person are there already: its window here shows what it does, not says.
  const inChat = useStore(focusOf) === leadId && beside
  const quiet = useCallback((id: string) => inChat && id === leadId, [inChat, leadId])
  const ask = useAsk(chatId)
  const place = useAskPlace(ask?.accountId)
  // Whoever waits for an answer given here has the large window, whatever was picked before.
  const answering = ask && place === 'live' ? ask.accountId : null

  // Another chat: look at now, and at whoever is at work there.
  const chat = useRef(chatId)
  useEffect(() => {
    if (chat.current === chatId) return
    chat.current = chatId
    set(freshLook)
  }, [chatId, set])

  const inRun = useMemo(() => new Set(lanes.map((l) => l.account.id)), [lanes])
  const busyAt = useCallback(
    (id: string): boolean => {
      if (at === null) return isBusy(states[id])
      const lane = lanes.find((l) => l.account.id === id)?.lane
      const s = lane && stretchAt(lane, at)
      return !!s && s.to >= at - 1500
    },
    [at, states, lanes],
  )
  // Who has something going on, and whose window is the large one.
  const working = useMemo(() => team.filter((a) => (at === null ? isBusy(states[a.id]) : inRun.has(a.id) && busyAt(a.id))), [team, at, states, inRun, busyAt])
  const held = useRef<string | null>(null)
  const auto = useMemo(() => {
    const seen = working.map((a) => {
      const key = agentKey(chatId, a.id)
      return { id: a.id, busy: true, interest: interestOf(sceneOf(rows[a.id] || [], at === null ? { live: liveOf, wrote: wroteOf, hidden: hiddenOf(key), steps: quiet(a.id) } : { at, steps: quiet(a.id) })) }
    })
    const pick = pickStage(seen, held.current) || (held.current && inRun.has(held.current) ? held.current : leadId || null)
    held.current = pick
    return pick
  }, [working, rows, at, chatId, inRun, leadId, quiet])
  const stageId = answering || (who && team.some((a) => a.id === who) ? who : auto)
  const stage = team.find((a) => a.id === stageId)

  const begin = run?.from || 0
  const end = run ? (run.live ? now : run.to) : 0
  const live = !!run?.live && at === null
  // Someone who watched it to the end keeps the last window: the answer may be in it, and they may be reading. Beside
  // the chat the answer is there already, so this turns to what came out.
  const runId = run?.id
  useEffect(() => {
    if (live && runId) set({ watched: beside ? null : runId })
  }, [live, runId, beside, set])
  // New work begins while the summary of the last one is on show: that one was read, this one is there to be watched.
  const latest = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (ui.run !== null || !runId) return
    if (latest.current && latest.current !== runId && live && ui.tab === 'summary') set({ tab: null, who: null })
    latest.current = runId
  }, [ui.run, ui.tab, runId, live, set])
  const ended = !!run && !run.live && at === null
  const over = at === null && (ui.tab === 'summary' || (ui.tab === null && ended && watched !== run.id))
  const thing = useStore((s) => s.things[chatId])
  const reply = useMemo(() => (run && !run.live ? replyOf(replyRows(rows, leadId, run.from, run.to), work.tasks, run.from, run.to) : null), [run, rows, leadId, work.tasks])
  const open = useStore((s) => (run && !run.live ? stillOpen(s.chats.find((c) => c.id === chatId)?.repair, run) : undefined))
  const { far, wait } = useStanding(chatId) || {}
  const result = useStore((s) => worthShowing(s.results[chatId], run ? run.from - 2000 : 0))
  const seenResult = useStage((s) => s.seen[chatId] || 0)
  const ready = at === null && offersResult('live', result, seenResult, beside) ? result : undefined
  const pick = useStagePick()
  const gaps = useMemo(() => restsOf(lanes.map((l) => l.lane), begin, end), [lanes, begin, end])
  // Under the summary the timeline is a line of its own until it is asked for: the page above it needs the room.
  const [unfolded, setUnfolded] = useState<boolean | null>(null)
  const wide = unfolded ?? !(over || short)
  // An earlier moment of what was made: the thing itself where there is one to look at, else its files.
  const { at: moment } = useTime(chatId)
  const things = useStore((s) => !!s.results[chatId]?.shown.length)

  usePlay(playing, begin, end, gaps, at, useCallback((t: number) => set({ at: t }), [set]), useCallback(() => set({ playing: false, at: null }), [set]))
  useChatThen(chatId, at, beside)
  const play = useCallback(() => set(playing ? { playing: false } : { playing: true, tab: 'work', ...(useLiveUi.getState().at === null ? { at: begin } : {}) }), [playing, begin, set])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.altKey || takesKeys(e.target) || useStore.getState().modal) return
      if (e.key === ' ' && run && (e.target as HTMLElement)?.tagName !== 'BUTTON') play()
      else if (e.key === 'Escape' && (at !== null || who)) set({ at: null, playing: false, who: null })
      else if (/^[1-9]$/.test(e.key)) {
        const a = lanes[Number(e.key) - 1]?.account
        if (!a) return
        set({ who: a.id, tab: 'work' })
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [play, at, who, run, lanes, set])

  const beats = useMemo(() => {
    if (!run) return []
    return teamBeats(rows, leadId).filter((b) => b.ts >= run.from - 500 && b.ts <= run.to + 500 && b.kind !== 'said' && b.kind !== 'reply')
  }, [rows, leadId, run])

  const onAt = useCallback((t: number | null) => set({ at: t, playing: false, tab: 'work' }), [set])
  const onWho = useCallback((id: string) => set({ who: id, tab: 'work' }), [set])
  /** To the moment a step was done. */
  const lookAt = useCallback((id: string) => {
    if (!stageId) return
    const it = rows[stageId]?.find((x) => x.id === id)
    if (!it) return
    const ms = it.kind === 'tool' || it.kind === 'screen' ? it.durationMs || 0 : 0
    set({ at: it.ts + Math.max(1, ms), who: stageId, playing: false })
  }, [rows, stageId, set])

  if (!run) return <div className="lv"><div className="lv-line">{tabs('work')}</div><Quiet /></div>

  const rest = team.filter((a) => a.id !== stageId && !working.includes(a) && inRun.has(a.id))
  const others = working.filter((a) => a.id !== stageId)
  // With nobody else at work, the room beside the large window goes to its plan and its steps.
  const steps = !others.length && !narrow
  const grid = ui.layout === 'grid' && !over && working.length > 1 && !answering
  const n = working.length
  const rests = n ? undefined : team.find((a) => states[a.id]?.waitsFor?.length)
  const restLine = (id: string): string | undefined => {
    if (at === null) return undefined
    const lane = lanes.find((l) => l.account.id === id)?.lane
    if (!lane?.length || lane[0].from > at) return 'Not started yet'
    return lane[lane.length - 1].to <= at ? 'Done' : 'Waiting'
  }
  return (
    <div ref={root} className="lv" data-narrow={narrow || undefined}>
      <div className="lv-line">
        {tabs(over ? 'summary' : 'work')}
        {/* The one status line while Live is on screen: who does what, or what it waits for, and one time. */}
        <div className="lv-status">
          {ask && at === null ? (
            <>
              <span className="lv-need">
                <Hand aria-hidden className="size-3.5" strokeWidth={2.2} />
                {askWords(ask.name, ask.item.kind)}
                {ask.more > 0 && <span className="font-normal">, and {ask.more} more</span>}
              </span>
              {place === 'transcript' && <Button size="sm" onClick={() => goToAsk(chatId, ask)}>Show</Button>}
              <OneTime chatId={chatId} paused />
            </>
          ) : ended ? (
            // With the chat beside it, the card under the answer says how it ended.
            !over && !beside && reply && (
              <>
                <span className="lv-ended" data-ending={open ? 'failed' : reply.ending}>
                  {reply.ending === 'done' && !open ? <Check aria-hidden className="size-3.5" strokeWidth={2.8} /> : <Square aria-hidden className="size-2.5 fill-current" strokeWidth={0} />}
                  <span title={`It took ${duration(reply.took)}`}>{endedWords(reply.ending, run, thing, open)}</span>
                </span>
                <Button size="sm" onClick={() => set({ tab: 'summary' })}>What came out</Button>
              </>
            )
          ) : at === null ? (
            <>
              <span className="lv-doing-line">
                {wait && wait.on !== 'person' ? (
                  <span className="ld-what" title={wait.says} data-waits>{wait.says}</span>
                ) : n > 1 ? (
                  <Together names={working.map((a) => a.name)} step={far?.now || ''} />
                ) : n === 1 && states[working[0].id] ? (
                  <Alone chatId={chatId} run={states[working[0].id]!} account={working[0]} />
                ) : rests ? (
                  <>
                    <span className="ld-who">{rests.name}</span>
                    <span className="ld-what">is waiting for {jobWords(states[rests.id]?.waitsFor || [])}</span>
                  </>
                ) : (
                  <span className="ld-what">Getting started</span>
                )}
              </span>
              <OneTime chatId={chatId} since={begin} />
            </>
          ) : (
            <>
              <span className="lv-live lv-past"><i />{playing ? 'Playing' : 'Earlier'}</span>
              <span className="tabular">
                <span>{clockOf(at - begin)} <span className="text-ink-3">of {clockOf(end - begin)}</span></span>
              </span>
              <Button size="sm" onClick={() => set({ at: null, playing: false, who: null })}>{run.live ? 'Back to now' : 'Back to the end'}</Button>
            </>
          )}
        </div>
        {ready && (
          <button type="button" className="ld-act ld-ready" onClick={() => pick('result')}>
            {readyWords(ready)}: <b>Show</b>
          </button>
        )}
        {!over && working.length > 1 && !narrow && !ask && (
          <span className="flex shrink-0 items-center gap-0.5">
            <IconButton label="One large, the rest beside it" onClick={() => set({ layout: 'focus' })} className={cn(ui.layout === 'focus' && 'bg-hover text-ink')}>
              <PanelRight className="size-[15px]" />
            </IconButton>
            <IconButton label="All the same size" onClick={() => set({ layout: 'grid' })} className={cn(ui.layout === 'grid' && 'bg-hover text-ink')}>
              <LayoutGrid className="size-[15px]" />
            </IconButton>
          </span>
        )}
      </div>
      <NeedLine chatId={chatId} />
      {at === null && <Running chatId={chatId} />}
      {moment && !things ? (
        <div className="min-h-0 flex-1"><CodeThen chatId={chatId} moment={moment} /></div>
      ) : over ? (
        <After
          chatId={chatId}
          work={work}
          rests={gaps}
          cwd={cwd}
          onLook={(id, t) => set({ who: id, at: t, playing: false, tab: 'work' })}
          onAnswer={(id) => {
            if (!leadId) return
            setFocus(leadId)
            showChat()
            revealItem(chatId, leadId, id)
          }}
        />
      ) : grid ? (
        <Grid count={working.length}>
          {working.map((a, i) => (
            <Tile key={a.id} chatId={chatId} account={a} lead={a.id === leadId} fact={facts.get(a.id)} at={at} cwd={cwd} number={i + 1} onPick={(id) => set({ who: id, layout: 'focus' })} />
          ))}
        </Grid>
      ) : (
        <div className="lv-focus">
          {stage && (
            <Stage key={stage.id} chatId={chatId} account={stage} lead={stage.id === leadId} fact={facts.get(stage.id)} at={at} cwd={cwd} pinned={!!who} steps={steps} quiet={quiet(stage.id)} onFollow={() => set({ who: null })} onLook={lookAt} />
          )}
          <aside className="lv-side" aria-label={steps ? 'What it has done' : 'The others'}>
            {steps && stage ? <StepsOf chatId={chatId} id={stage.id} at={at} onLook={lookAt} /> : others.map((a) => (
              <Tile key={a.id} chatId={chatId} account={a} lead={a.id === leadId} fact={facts.get(a.id)} at={at} cwd={cwd} onPick={onWho} />
            ))}
            {rest.length > 0 && (
              <div className="lv-resting">
                {rest.map((a) => (
                  <RestRow key={a.id} account={a} lead={a.id === leadId} fact={facts.get(a.id)} line={restLine(a.id)} onPick={onWho} />
                ))}
              </div>
            )}
          </aside>
        </div>
      )}
      <TimeLine chatId={chatId} wide={wide} onWide={setUnfolded} onPick={things ? () => pick('result') : undefined}>
        <Ribbon rests={gaps} lanes={lanes} run={run} runs={runs} now={now} at={at} playing={playing} beats={beats} active={over || grid ? null : stageId || null} leadId={leadId} onAt={onAt} onWho={onWho} onPlay={play} onRun={(id) => set({ ...freshLook, run: id })} />
      </TimeLine>
      <span className="sr-only" aria-live="polite">{ask ? askWords(ask.name, ask.item.kind) : live ? `${n} at work` : over && ended && reply ? endedWords(reply.ending, run, thing, open) : ''}</span>
    </div>
  )
}

function StepsOf({ chatId, id, at, onLook }: { chatId: string; id: string; at: number | null; onLook(id: string): void }) {
  const { items, v } = useScene(chatId, id, at, true)
  return <Steps items={items} at={at} v={v} onLook={onLook} />
}

function Grid({ count, children }: { count: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [cols, setCols] = useState(2)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = (): void => setCols(columnsFor(count, el.clientWidth, el.clientHeight))
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [count])
  // The windows of a last row that is not full share its whole width.
  const last = count % cols || cols
  return (
    <div ref={ref} className="lv-grid" style={{ gridTemplateColumns: `repeat(${cols * last}, minmax(0, 1fr))` }}>
      {Children.map(children, (c, i) => <div className="lv-cell" style={{ gridColumn: `span ${i < count - last ? last : cols}` }}>{c}</div>)}
    </div>
  )
}

/** Nothing has been done in this chat yet. */
function Quiet() {
  const setView = useStore((s) => s.setView)
  const beside = useStage((s) => s.both)
  return (
    <div className="lv-quiet">
      <div className="lv-ghosts" aria-hidden>
        <span><i /><i /><i /><i /></span>
        <span><i /><i /><i /></span>
        <span><i /><i /></span>
      </div>
      <h2>Watch the work here</h2>
      <p>Send a message, and this shows what each agent does as it happens: the code while it is written, the commands while they run, the pages it reads. Afterwards you can go back to any moment.</p>
      {!beside && <Button onClick={() => setView('chat')}>Go to the chat</Button>}
    </div>
  )
}
