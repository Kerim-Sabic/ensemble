import { memo, useEffect, useMemo, useState } from 'react'
import { Check, CornerDownRight, Crown, PanelRight, SlidersHorizontal, UserMinus } from 'lucide-react'
import { LiveDock } from '../live/Dock'
import { WorkBar } from './WorkBar'
import { StudyLine } from './StudyLine'
import { YourTurn } from '../first/YourTurn'
import { NotedHome } from '../memory/NotedLine'
import { agentKey, focusOf, leadOf, useStore, useTeam, type View } from '@/store'
import { useStage } from '../stage/state'
import { showsWork } from '@/lib/stage'
import { accentVars, api, cn } from '@/lib/util'
import { IconButton, Menu, MenuItem, MenuLabel, MenuSeparator, Tip } from '../ui'
import { Orb } from '../Orb'
import { Inspector } from '../Inspector'
import { Transcript } from './Transcript'
import { Composer } from './Composer'
import { JobLine } from '../job/JobLine'
import { AutoBar } from './AutoBar'
import { NetworkStrip, UltraEdge, UltraMark } from '../ultra/Ultra'
import { OverflowChip, usePhases, working } from '../ultra/Team'
import { fitTabs, useMeasured } from '../ultra/fit'
import { AnimatePresence } from 'motion/react'
import { BrainPanel } from '../brain/BrainView'
import { useBrainMode } from '../brain/hooks'
import { began, Done, rendered, useRenderTime } from '@/lib/perf'
import { EmptyState, Front, Shortcuts, useFront } from '../home/Home'
import './launchpad.css'


/** True when the window is wide enough to show the panel beside the chat. */
function useWide(min: number): boolean {
  const [wide, setWide] = useState(() => window.innerWidth >= min)
  useEffect(() => {
    const mq = window.matchMedia(`(min-width: ${min}px)`)
    const on = (): void => setWide(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [min])
  return wide
}

function AgentTabs({ canInspect }: { canInspect: boolean }) {
  began('AgentTabs')
  rendered('AgentTabs')
  const team = useTeam()
  const chatId = useStore((s) => s.chatId)
  const focusId = useStore(focusOf)
  const leadId = useStore((s) => leadOf(s)?.id)
  const statuses = useStore((s) => s.statuses)
  const inspector = useStore((s) => s.settings.inspector)
  const setFocus = useStore((s) => s.setFocus)
  const setModal = useStore((s) => s.setModal)
  const toggleInspector = useStore((s) => s.toggleInspector)
  const run = useStore((s) => s.run)
  const ultra = useStore((s) => !!s.chats.find((c) => c.id === s.chatId)?.ultra)
  const focused = team.find((a) => a.id === focusId)
  const phases = usePhases(chatId, team)
  const calm = useStage((s) => s.calm)
  const [rowRef, rowWidth] = useMeasured<HTMLDivElement>()
  // Who finished something you have not looked at, as one string: the tabs redraw when that changes, not on every event.
  const newSig = useStore((s) => (chatId ? team.filter((a) => s.unread[agentKey(chatId, a.id)]).map((a) => a.id).join('|') : ''))
  const news = useMemo(() => new Set(newSig.split('|').filter(Boolean)), [newSig])
  // A mark after the name either way: a beating dot while someone is at work, a tick for what has come in since.
  const dots = useMemo(() => new Set([...news, ...team.filter((a) => working(phases.get(a.id))).map((a) => a.id)]), [news, team, phases])
  // The lead and the agents that matter now get tabs, as many as fit; the rest share one chip.
  const { shown, hidden } = useMemo(
    // While the bench beside it says who does what, the others share the one chip.
    () => fitTabs(team, calm ? Math.min(rowWidth, 170) : rowWidth, { leadId, focusId, phases, dots }),
    [team, rowWidth, calm, leadId, focusId, phases, dots],
  )

  if (!team.length) return null
  return (
    <div className="ws-side agent-strip mx-auto flex w-full max-w-[820px] items-center gap-1 px-7 pt-3.5 pb-1">
      <div ref={rowRef} className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
        {shown.map((a) => {
          const on = a.id === focusId
          const st = { phase: phases.get(a.id) }
          const out = statuses[a.id]?.state === 'signed-out'
          const at = working(st.phase) && st.phase !== 'waiting'
          const tab = (
            <button
              key={a.id}
              onClick={() => (out && !a.spawned ? setModal({ kind: 'account', id: a.id }) : setFocus(a.id))}
              style={accentVars(a.accent)}
              className={cn(
                'relative flex h-8 shrink-0 items-center gap-2 rounded-full pr-3 pl-[7px] text-[13px] whitespace-nowrap transition-colors duration-150',
                on ? 'bg-surface-2 font-medium text-ink shadow-[inset_0_0_0_1px_var(--line)]' : 'text-ink-2 hover:bg-hover hover:text-ink',
                out && 'opacity-60',
              )}
            >
              {/* An agent that was started in the chat sits after whoever started it, marked as theirs. */}
              {a.spawned && <CornerDownRight className="-mr-1 size-3 shrink-0 text-ink-4" strokeWidth={2} />}
              <Orb account={a} size={a.spawned ? 16 : 18} phase={st?.phase} off={out} live={false} />
              {a.name}
              {a.id === leadId && <span className="text-[11px] font-normal text-ink-3">Lead</span>}
              {at ? (
                <span className="size-1.5 rounded-full bg-[var(--a2)]" title="At work" />
              ) : news.has(a.id) && !on ? (
                <span className="flex text-ink-4" title="Finished. You have not looked at it yet"><Check aria-label="Finished, not looked at yet" className="-mx-px size-3" strokeWidth={2.6} /></span>
              ) : null}
            </button>
          )
          if (!a.spawned) return tab
          const by = team.find((x) => x.id === a.spawned?.by)
          const base = team.find((x) => x.id === a.spawned?.base)
          return (
            <Tip key={a.id} label={`${a.role || 'Agent'} · started by ${by?.name || 'a teammate'}${base ? `, on ${base.name}'s account` : ''}`}>
              {tab}
            </Tip>
          )
        })}
        {chatId && hidden.length > 0 && <OverflowChip chatId={chatId} team={team} hidden={hidden} phases={phases} onPick={setFocus} />}
      </div>
      {ultra && chatId && <UltraMark chatId={chatId} />}
      {focused && (
        <Menu
          align="end"
          width={248}
          trigger={
            <button data-steps-back aria-label={`${focused.name} options`} className="no-drag inline-flex size-7 shrink-0 items-center justify-center rounded-[8px] text-ink-2 transition-colors hover:bg-hover hover:text-ink">
              <SlidersHorizontal className="size-[15px]" />
            </button>
          }
        >
          <MenuLabel>{focused.name}</MenuLabel>
          {chatId && !focused.spawned && focused.id !== leadId && statuses[focused.id]?.state === 'ready' && (
            <MenuItem
              icon={<Crown className="size-3.5" />}
              hint="It is caught up on the chat so far and takes over planning."
              onSelect={() => void run(api.setChatLead(chatId, focused.id))}
            >
              Lead this chat
            </MenuItem>
          )}
          {focused.spawned ? (
            <>
              <MenuItem icon={<SlidersHorizontal className="size-3.5" />} hint="Its sign-in and allowance are this account's." onSelect={() => setModal({ kind: 'account', id: focused.spawned?.base || focused.id })}>
                The account it works on…
              </MenuItem>
              {chatId && (
                <MenuItem icon={<UserMinus className="size-3.5" />} hint="It stops and takes no more work. What it did stays in the chat." onSelect={() => void run(api.removeAgent(chatId, focused.id))}>
                  Send {focused.name} home
                </MenuItem>
              )}
            </>
          ) : (
            <MenuItem icon={<SlidersHorizontal className="size-3.5" />} onSelect={() => setModal({ kind: 'account', id: focused.id })}>
              Account, model and role…
            </MenuItem>
          )}
          {chatId && working(phases.get(focused.id)) && (
            <>
              <MenuSeparator />
              <MenuItem danger onSelect={() => void api.stop(chatId, focused.id)}>
                Stop {focused.name}
              </MenuItem>
            </>
          )}
        </Menu>
      )}
      {canInspect && (
        <IconButton label={inspector ? 'Hide activity' : 'Show activity'} kbd="Ctrl I" onClick={toggleInspector} className={cn(inspector && 'bg-hover text-ink')}>
          <PanelRight className="size-[15px]" />
        </IconButton>
      )}
      <Done name="AgentTabs" />
    </div>
  )
}

// Each part listens to the store for what it shows. Drawn from here only when its own props change,
// so a change that redraws the chat view (a chat update, someone starting work) does not redraw
// the transcript, the message box and the side panel with it.
const Tabs = memo(AgentTabs)
const Strip = memo(NetworkStrip)
const Bar = memo(AutoBar)
const Job = memo(JobLine)
const Box = memo(Composer)
const Panel = memo(Inspector)

/** `beside`: what the stage next to the chat shows, when there is one. */
export function ChatView({ beside = null }: { beside?: View | null }) {
  rendered('ChatView')
  useRenderTime('ChatView')
  const chatId = useStore((s) => s.chatId)
  const focusId = useStore(focusOf)
  const ultra = useStore((s) => !!s.chats.find((c) => c.id === s.chatId)?.ultra)
  const setFocus = useStore((s) => s.setFocus)
  // Ultra going crazy on a goal: the brain view takes the strip's place until it ends.
  const brain = useBrainMode(chatId)
  // Handed over, one line says how it goes; the goal behind it says it a second time only when it stands still.
  const handed = useStore((s) => {
    const job = chatId ? s.jobs[chatId] : null
    const goal = s.chats.find((c) => c.id === chatId)?.goal?.status
    return !!job?.away && (job.state === 'ready' ? goal === 'met' : job.state !== 'paused' && goal === 'active')
  })
  const front = useFront()
  const calm = useStage((s) => s.calm)
  const inspector = useStore((s) => s.settings.inspector)
  const wide = useWide(1180)
  // Beside the stage there is no room for a third column, and what the panel says is on the stage.
  const showPanel = !!chatId && inspector && wide && !beside
  return (
    <div className="flex h-full min-h-0">
      <div className="relative flex h-full min-w-0 flex-1 flex-col">
        {ultra && <UltraEdge />}
        {chatId && <Tabs canInspect={wide && !beside} />}
        {chatId && ultra && <Strip chatId={chatId} onOpen={setFocus} off={brain.on} />}
        <AnimatePresence initial={false}>{chatId && brain.on && <BrainPanel key="brain" chatId={chatId} mode={brain} onOpen={setFocus} />}</AnimatePresence>
        <div className={chatId ? 'contents' : cn('launchpad calm', front && 'front')}>
          {chatId && focusId ? <Transcript chatId={chatId} accountId={focusId} fadeTop /> : front ? <Front /> : <EmptyState />}
          {chatId && <Job key={'job' + chatId} chatId={chatId} />}
          {chatId && <Bar chatId={chatId} hideGoal={brain.on || handed} />}
          {chatId && <WorkBar key={chatId} chatId={chatId} />}
          {chatId && <StudyLine key={'study' + chatId} chatId={chatId} />}
          {chatId && <YourTurn key={'turn' + chatId} chatId={chatId} />}
          {chatId && <LiveDock key={'dock' + chatId} chatId={chatId} slim={brain.on} seen={showsWork(beside) || calm} />}
          {!chatId && <NotedHome />}
          <Box />
          {!chatId && <Shortcuts front={front} />}
        </div>
      </div>
      {showPanel && chatId && <Panel chatId={chatId} />}
    </div>
  )
}
