import { memo, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { ArrowUpRight, Check, Clapperboard, History, PenLine } from 'lucide-react'
import { recentWork } from './continue'
import { draftLine, drafts, holdsMoved, isNewSlot, newSlot } from './drafts'
import { NeedsYouList } from '../NeedsYou'
import { openWaiting, useWants } from '@/lib/goto'
import { Bug, ChevronDown, LayoutGrid, ListChecks, Repeat, Target, UsersRound, CornerDownRight, Crown, FolderOpen, FolderPlus, GitCompareArrows, Globe, ImagePlus, ListTree, Map as MapIcon, Monitor, PanelRight, Search, ScrollText, SlidersHorizontal, Sparkles, Telescope, UserMinus } from 'lucide-react'
import { LiveDock } from '../live/Dock'
import { WorkBar } from './WorkBar'
import { StudyLine } from './StudyLine'
import { agentKey, focusOf, leadOf, useLiveByChat, useStore, useTeam, type View } from '@/store'
import { showsWork } from '@/lib/stage'
import { accentVars, api, cn, folderLabel, relative, tildify } from '@/lib/util'
import { IconButton, Menu, MenuItem, MenuLabel, MenuSeparator, Tip } from '../ui'
import { Orb } from '../Orb'
import { Inspector } from '../Inspector'
import { Transcript } from './Transcript'
import { Overture } from './Overture'
import { Composer, seedComposer } from './Composer'
import { AutoBar } from './AutoBar'
import { GithubStarter } from '../github/FromGithub'
import { JoinStarter } from '../rooms/Rooms'
import { NetworkStrip, UltraEdge, UltraMark, useStripShown } from '../ultra/Ultra'
import { OverflowChip, usePhases, working } from '../ultra/Team'
import { fitTabs, useMeasured } from '../ultra/fit'
import { AnimatePresence } from 'motion/react'
import { BrainPanel } from '../brain/BrainView'
import { useBrainMode } from '../brain/hooks'
import { began, Done, rendered, useRenderTime } from '@/lib/perf'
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
  const [rowRef, rowWidth] = useMeasured<HTMLDivElement>()
  // Who finished something you have not looked at, as one string: the tabs redraw when that changes, not on every event.
  const newSig = useStore((s) => (chatId ? team.filter((a) => s.unread[agentKey(chatId, a.id)]).map((a) => a.id).join('|') : ''))
  const news = useMemo(() => new Set(newSig.split('|').filter(Boolean)), [newSig])
  // A mark after the name either way: a beating dot while someone is at work, a tick for what has come in since.
  const dots = useMemo(() => new Set([...news, ...team.filter((a) => working(phases.get(a.id))).map((a) => a.id)]), [news, team, phases])
  // The lead and the agents that matter now get tabs, as many as fit; the rest share one chip.
  const { shown, hidden } = useMemo(
    () => fitTabs(team, rowWidth, { leadId, focusId, phases, dots }),
    [team, rowWidth, leadId, focusId, phases, dots],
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
              <Orb account={a} size={a.spawned ? 16 : 18} phase={st?.phase} off={out} />
              {a.name}
              {a.id === leadId && <span className="text-[11px] font-normal text-ink-3">Lead</span>}
              {at ? (
                <span className="size-1.5 animate-pulse-soft rounded-full bg-[var(--a2)]" title="At work" />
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
            <button aria-label={`${focused.name} options`} className="no-drag inline-flex size-7 shrink-0 items-center justify-center rounded-[8px] text-ink-2 transition-colors hover:bg-hover hover:text-ink">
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

const STARTERS = [
  { icon: ListTree, tone: 'clay', title: 'Build a feature', blurb: 'Plan it, split it across the team, check the result', text: 'Build this. Inspect the project first, then implement and verify the result end to end:\n\n' },
  { icon: Bug, tone: 'rose', title: 'Fix a bug', blurb: 'Find the cause, fix it, show what was wrong', text: 'Find the cause of this bug, fix it, and show me what was wrong:\n\n' },
  { icon: GitCompareArrows, tone: 'violet', title: 'Review code', blurb: 'Two teammates review independently', text: 'Have two teammates review this project independently, one looking for bugs and one at design and maintainability. Then give me one combined list, most important first.' },
  { icon: Telescope, tone: 'blue', title: 'Research in parallel', blurb: 'One teammate per angle, one summary back', text: 'Research this from several angles at once, one teammate per angle, then give me one summary with sources:\n\n' },
  { icon: MapIcon, tone: 'teal', title: 'Explain this project', blurb: 'How it is organised and where things live', text: 'Walk me through how this project is organised: the main parts, how they fit together, and where I would look to change something.' },
  { icon: ImagePlus, tone: 'green', title: 'Make an image', blurb: 'ChatGPT draws, the lead puts it to use', text: 'Create an image of ', needs: 'gpt' },
  { icon: Globe, tone: 'amber', title: 'Browse the web', blurb: 'Open it, click through it, report back. Watch live.', text: 'Open the browser and ', needs: 'browser' },
  { icon: Monitor, tone: 'slate', title: 'Use my computer', blurb: 'Do it in an app, with your OK', text: 'On my computer, ', needs: 'computer' },
] as const

/** Ways to start that the app runs itself: they put the command in the message box, ready to finish. */
const MODE_STARTERS = [
  { icon: Target, label: 'Set a goal', text: '/goal ', tip: 'The team keeps working until it is done, checked after every reply' },
  { icon: Repeat, label: 'Start a loop', text: '/loop 15m ', tip: 'A message sent again by itself, every 15 minutes or at its own pace' },
  { icon: UsersRound, label: 'Ask the council', text: '/council ', tip: 'Every model answers on its own, then the lead compares them' },
  { icon: ListChecks, label: 'Plan first', text: '/plan ', tip: 'You get a plan to approve before any work starts' },
] as const

/** Research is worth more when it is kept: with a vault, the starter asks for it to be filed. */
const RESEARCH_FILED = 'Research this in depth, one teammate per angle. Check the vault first for what we already know, then write what we learn into it and give me a summary with sources:\n\n'

function FolderPicker() {
  const cwd = useStore((s) => s.draftCwd)
  const home = useStore((s) => s.env.home)
  const chats = useStore((s) => s.chats)
  const setDraftCwd = useStore((s) => s.setDraftCwd)
  const recent = useMemo(() => {
    const seen = new Set<string>()
    const out: string[] = []
    for (const c of chats) {
      const k = c.cwd.toLowerCase()
      if (seen.has(k) || k === (cwd || '').toLowerCase()) continue
      seen.add(k)
      out.push(c.cwd)
      if (out.length >= 6) break
    }
    return out
  }, [chats, cwd])
  const named = !!cwd && folderLabel(cwd, home) !== 'Home folder'
  // The folder's name only: a long path (a temporary folder, a deep project) stays in the tooltip and the menu.
  const here = named ? folderLabel(cwd as string, home) : 'your home folder'
  const pick = async (): Promise<void> => {
    const p = await api.pickFolder()
    if (p) setDraftCwd(p)
  }
  return (
    <Menu
      align="start"
      width={300}
      trigger={
        <button className="lp-quiet" aria-label={`Working in ${here}. Change the folder`} title={named ? tildify(cwd as string, home) : undefined}>
          <FolderOpen className="size-3.5" strokeWidth={1.8} />
          <span className="truncate">
            Working in <b>{here}</b>
          </span>
          <ChevronDown className="size-3 text-ink-4" />
        </button>
      }
    >
      {recent.length > 0 && (
        <>
          <MenuLabel>Recent folders</MenuLabel>
          {recent.map((p) => (
            <MenuItem key={p} icon={<FolderOpen className="size-3.5" />} hint={tildify(p, home)} onSelect={() => setDraftCwd(p)}>
              {folderLabel(p, home)}
            </MenuItem>
          ))}
          <MenuSeparator />
        </>
      )}
      <MenuItem icon={<FolderPlus className="size-3.5" />} onSelect={() => void pick()}>
        Choose a folder…
      </MenuItem>
      {named && (
        <MenuItem icon={<Search className="size-3.5" />} onSelect={() => void api.openPath(cwd as string)}>
          Open in File Explorer
        </MenuItem>
      )}
    </Menu>
  )
}


/** On the new-chat screen started from a folder: which folder the chat goes in, and whether it has instructions. */
function DraftFolder() {
  const folder = useStore((s) => s.folders.find((f) => f.id === s.draftFolder))
  const setModal = useStore((s) => s.setModal)
  if (!folder) return null
  return (
    <button
      onClick={() => setModal({ kind: 'folder', id: folder.id })}
      className="mt-3 flex h-7 max-w-full animate-rise items-center gap-1.5 rounded-full px-3 text-[12px] text-ink-2 shadow-[inset_0_0_0_1px_var(--line-2)] hover:bg-hover hover:text-ink"
    >
      <ScrollText className="size-3.5 shrink-0" />
      <span className="truncate">
        Goes in <span className="font-medium text-ink">{folder.name}</span>
        {folder.instructions ? ' · follows its instructions' : ' · add instructions for this folder'}
      </span>
    </button>
  )
}

function EmptyState() {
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

/** Whether the section of recent chats is folded away. Unreadable storage keeps it open. */
function readCollapsed(): boolean {
  try { return localStorage.getItem('ensemble.continue.collapsed') === '1' } catch { return false }
}

function ContinueWork() {
  const chats = useStore(s => s.chats)
  const cwd = useStore(s => s.draftCwd)
  const folder = useStore(s => s.draftFolder)
  const env = useStore(s => s.env)
  const open = useStore(s => s.openChat)
  const openDraft = useStore(s => s.openDraft)
  const live = useLiveByChat()
  const wants = useWants()
  // Which chats and projects hold an unsent draft; changes only when that set does, not with each key typed.
  const draftSig = useSyncExternalStore(drafts.subscribe, drafts.signature)
  const windows = env.platform === 'win32'
  // Time-sensitive work first, from every project; the recent chats below leave out what is already listed above.
  const wanted = useMemo(() => new Set(wants.flatMap(w => w.kind === 'chat' ? [w.chatId] : [])), [wants])
  const recent = useMemo(() => recentWork(chats.filter(c => !wanted.has(c.id)), cwd, folder, windows).slice(0, wanted.size ? 2 : 3), [chats, wanted, cwd, folder, windows])
  const { chatDrafts, elsewhere } = useMemo(() => {
    void draftSig
    const here = newSlot(cwd, windows)
    const list = drafts.list()
    return {
      chatDrafts: new Set(list.flatMap(([slot]) => isNewSlot(slot) ? [] : [slot])),
      // A new chat's unsent words for another project: kept there, not carried into this one. The latest two, and every
      // one that holds a message moved out of its chat: this list may be the only way to it.
      elsewhere: list.filter(([slot, d]) => isNewSlot(slot) && slot !== here && slot !== 'new:' && !!d.cwd).filter(([, d], n) => n < 2 || holdsMoved(d)),
    }
  }, [draftSig, cwd, windows])
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const sidebar = useStore(s => !s.settings.sidebarCollapsed)
  // With the sidebar open and only a few chats, the sidebar already lists them: no second list. Pending work still shows.
  const showRecent = recent.length > 0 && !(sidebar && chats.length <= 3 && !folder)
  if (!wants.length && !showRecent && !elsewhere.length) return null
  return <section className="continue-work" aria-label="Recent work">
    {wants.length > 0 && <div className="continue-needs">
      <h2 className="continue-label continue-static">Waiting for you <span className="tabular font-normal text-ink-4">{wants.length}</span></h2>
      <NeedsYouList wants={wants} limit={3} dense more={{ label: `See all ${wants.length} in Mission control`, onClick: openWaiting }} />
    </div>}
    {(showRecent || elsewhere.length > 0) && <>
      <button className="continue-label" aria-expanded={!collapsed} onClick={() => {
        setCollapsed(!collapsed)
        try { localStorage.setItem('ensemble.continue.collapsed', collapsed ? '0' : '1') } catch { /* In-memory only. */ }
      }}>
        Continue working <ChevronDown size={13} />
      </button>
      {!collapsed && elsewhere.map(([slot, d]) => (
        <button key={slot} className="continue-row" data-draft={slot} title={'An unsent message for a new chat in ' + tildify(d.cwd!, env.home)} onClick={() => openDraft(d.cwd!)}>
          <PenLine size={15} strokeWidth={1.7} />
          <span className="truncate text-ink">{draftLine(d)}</span>
          <span className="truncate">{folderLabel(d.cwd!, env.home)}</span>
          <span className="text-right text-link">{d.at ? 'Draft · ' + relative(d.at) : 'Draft'}</span>
          <ArrowUpRight size={14} />
        </button>
      ))}
      {!collapsed && showRecent && recent.map(c => {
        const activity = live.get(c.id)
        const status = activity?.waiting ? 'Needs you' : activity?.live.length ? 'Working' : c.recovery ? 'Interrupted' : chatDrafts.has(c.id) ? 'Unsent draft' : ''
        return <button key={c.id} className="continue-row" title={c.title + '\n' + tildify(c.cwd, env.home)} onClick={() => void open(c.id)}>
          <History size={15} strokeWidth={1.7} />
          <span className="truncate text-ink">{c.title}</span>
          <span className="truncate">{folderLabel(c.cwd, env.home)}</span>
          <span className={cn('text-right tabular-nums', status && (activity?.waiting || c.recovery ? 'text-warn' : status === 'Unsent draft' ? 'text-link' : 'text-ok'))}>{status || relative(c.updatedAt)}</span>
          <ArrowUpRight size={14} />
        </button>
      })}
    </>}
  </section>
}

function Shortcuts() {
  const team = useTeam()
  const env = useStore((s) => s.env)
  const settings = useStore((s) => s.settings)
  const hasVault = useStore((s) => !!s.vault)
  const [more, setMore] = useState(false)
  const setModal = useStore(s => s.setModal)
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
      {!more && <ContinueWork />}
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

// Each part listens to the store for what it shows. Drawn from here only when its own props change,
// so a change that redraws the chat view (a chat update, someone starting work) does not redraw
// the transcript, the message box and the side panel with it.
const Tabs = memo(AgentTabs)
const Strip = memo(NetworkStrip)
const Bar = memo(AutoBar)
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
  // Max draws its whole network at the top of the chat. Otherwise who is at work is told above the message box, once.
  const strip = useStripShown(chatId) && ultra
  // Ultra going crazy on a goal: the brain view takes the strip's place until it ends.
  const brain = useBrainMode(chatId)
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
        <div className={chatId ? 'contents' : 'launchpad calm'}>
          {chatId && focusId ? <Transcript chatId={chatId} accountId={focusId} fadeTop={strip || brain.on} /> : <EmptyState />}
          {chatId && <Bar chatId={chatId} hideGoal={brain.on} />}
          {chatId && <WorkBar key={chatId} chatId={chatId} />}
          {chatId && <StudyLine key={'study' + chatId} chatId={chatId} />}
          {chatId && <LiveDock key={'dock' + chatId} chatId={chatId} slim={brain.on} seen={showsWork(beside)} />}
          <Box />
          {!chatId && <Shortcuts />}
        </div>
      </div>
      {showPanel && chatId && <Panel chatId={chatId} />}
    </div>
  )
}
