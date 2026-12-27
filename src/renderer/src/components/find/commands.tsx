// What each command of the search on Ctrl+K does, and its sign. What it says and the words it is found by are in words.ts.
import type { ReactNode } from 'react'
import { Activity, AppWindow, ArrowUpFromLine, BookOpen, Bot, ChevronDown, ChevronUp, Clapperboard, Download, Files, FolderInput, GitBranch, Globe, History, Images, Keyboard, LayoutGrid, MessageCircleQuestion, Moon, MoonStar, MousePointerClick, PanelRight, Pin, PinOff, Plug, Radio, Repeat, Settings2, ShieldQuestion, SlidersHorizontal, Square, SquarePen, Sun, Target, Timer, UserPlus, Users, Waypoints, Zap } from 'lucide-react'
import { isBusy, leadOf, useStore } from '@/store'
import { api } from '@/lib/util'
import { goNeedsMe, goStep } from '@/lib/goto'
import { stopEverything } from '@/lib/stop-all'
import { openAway } from '../away/state'
import { seedComposer } from '../chat/Composer'
import { openWork } from '../live/open'
import { Orb } from '../Orb'
import { openSettingsAt } from '../settings/at'
import { openSide } from '../side/thread'
import { useStage } from '../stage/state'
import { backInTime } from '../time/state'
import { UltraGlyph } from '../ultra/Ultra'
import { COMMAND_WORDS, type CommandWords } from './words'

export interface ShownCommand extends Omit<CommandWords, 'chat'> {
  icon: ReactNode
  /** A second line under the name. */
  more?: string
  run(): void
}
type Does = Pick<ShownCommand, 'icon' | 'run'> & Partial<Pick<ShownCommand, 'label' | 'more'>>

/** Restarts into the demo team. The restart stops whatever the team is doing, so it asks first while anyone works. */
export function tryDemo(): void {
  const s = useStore.getState()
  const working = Object.values(s.agents).filter((st) => isBusy(st)).length
  if (!working) {
    void api.switchDemo(true)
    return
  }
  s.setModal({
    kind: 'confirm',
    title: 'Restart into the demo team?',
    body: `${working} ${working === 1 ? 'agent is' : 'agents are'} working. Restarting stops them; you can pick the work up again when you come back.`,
    action: 'Restart',
    run: () => void api.switchDemo(true),
  })
}

/** Everything that can be done right now. Read once, as the search opens. */
export function commandsNow(): ShownCommand[] {
  const s = useStore.getState(), { chatId, setModal, setView, dark } = s
  const does: Record<string, Does | false> = {
    'new-chat': { icon: <SquarePen />, run: () => s.newChat() },
    'needs-me': { icon: <ShieldQuestion />, run: goNeedsMe },
    running: { icon: <Activity />, run: () => setView('now') },
    made: { icon: <Images />, run: () => setView('library') },
    memory: { icon: <BookOpen />, run: () => setView('memory') },
    account: { icon: <UserPlus />, run: () => setModal({ kind: 'add-account' }) },
    quick: { icon: <Zap />, run: () => void api.quickOpen() },
    settings: { icon: <Settings2 />, run: () => setModal({ kind: 'settings' }) },
    'stop-all': Object.values(s.agents).some((a) => isBusy(a)) && { icon: <Square />, run: stopEverything },
    model: { icon: <SlidersHorizontal />, run: () => { const lead = leadOf(useStore.getState())?.id; if (lead) setModal({ kind: 'account', id: lead }) } },
    next: { icon: <ChevronDown />, run: () => goStep(1) },
    previous: { icon: <ChevronUp />, run: () => goStep(-1) },
    away: { icon: <MoonStar />, run: openAway },
    wishes: { icon: <Moon />, run: () => setModal({ kind: 'wishes' }) },
    outbox: { icon: <ArrowUpFromLine />, run: () => setModal({ kind: 'outbox' }) },
    connect: { icon: <Plug />, run: () => openSettingsAt('Connectors') },
    extension: { icon: <Plug />, run: () => setModal({ kind: 'browser-setup' }) },
    import: { icon: <FolderInput />, run: () => setModal({ kind: 'import' }) },
    'grok-bot': { icon: <Bot />, run: () => setModal({ kind: 'grok-bot' }) },
    theme: { icon: dark ? <Sun /> : <Moon />, label: `Switch to ${dark ? 'light' : 'dark'} appearance`, run: () => void api.updateSettings({ theme: dark ? 'light' : 'dark' }) },
    demo: !s.env.trial && { icon: <Users />, more: 'A scripted team to show someone: restarts the app; your chats stay as they are', run: tryDemo },
    shortcuts: { icon: <Keyboard />, run: () => setModal({ kind: 'shortcuts' }) },
  }
  if (chatId) {
    const chat = s.chats.find((c) => c.id === chatId)
    const picked = (view: 'result' | 'sources'): void => { const st = useStage.getState(); st.set({ held: { ...st.held, [chatId]: 'picked' } }); setView(view) }
    Object.assign(does, {
      stop: Object.values(s.agents).some((a) => a.chatId === chatId && a.phase !== 'idle' && a.phase !== 'error') && { icon: <Square />, run: () => void api.stop(chatId) },
      side: { icon: <MessageCircleQuestion />, run: () => openSide(chatId) },
      back: { icon: <History />, run: () => void backInTime(chatId) },
      live: { icon: <Radio />, run: () => openWork() },
      result: !!s.results[chatId]?.shown.length && { icon: <AppWindow />, run: () => picked('result') },
      summary: { icon: <Timer />, run: () => openWork({ tab: 'summary' }) },
      screens: { icon: <MousePointerClick />, run: () => openWork({ tab: 'screens' }) },
      team: { icon: <Waypoints />, run: () => setView('flow') },
      sources: { icon: <Globe />, run: () => picked('sources') },
      'side-by-side': { icon: <LayoutGrid />, run: () => setView('team') },
      panel: { icon: <PanelRight />, run: s.toggleInspector },
      export: { icon: <Download />, run: () => void api.exportChat(chatId).then((p) => p && s.toast('Saved the chat as a document.')) },
      deliverables: { icon: <Files />, run: () => setModal({ kind: 'deliverables', chatId }) },
      film: { icon: <Clapperboard />, run: () => setModal({ kind: 'director', chatId }) },
      studio: { icon: <Clapperboard />, run: () => setModal({ kind: 'studio', chatId }) },
      goal: { icon: <Target />, run: () => seedComposer('/goal ') },
      loop: { icon: <Repeat />, run: () => seedComposer('/loop 15m ') },
      max: { icon: <UltraGlyph size={16} />, label: chat?.ultra ? 'Unpin Max for this chat' : 'Pin Max for this chat', run: () => void s.run(api.setUltra(chatId, !chat?.ultra)) },
      worktrees: s.settings.worktrees !== false && { icon: <GitBranch />, label: chat?.worktrees === false ? 'Give coding tasks in this chat their own copy of the project' : 'Let coding tasks in this chat work in the project folder', run: () => void s.run(api.setChatWorktrees(chatId, chat?.worktrees === false)) },
      pin: { icon: chat?.pinned ? <PinOff /> : <Pin />, label: chat?.pinned ? 'Unpin this chat' : 'Pin this chat to the top', run: () => void s.run(api.updateChat(chatId, { pinned: !chat?.pinned })) },
    } satisfies Record<string, Does | false>)
  }
  const out: ShownCommand[] = []
  for (const { chat: _chat, ...c } of COMMAND_WORDS) { const d = does[c.id]; if (d) out.push({ ...c, ...d }) }
  for (const a of s.accounts) out.push({ id: `mate:${a.id}`, label: a.name, words: 'teammate account model effort', more: undefined, icon: <Orb account={a} size={16} />, run: () => setModal({ kind: 'account', id: a.id }) })
  return out
}
