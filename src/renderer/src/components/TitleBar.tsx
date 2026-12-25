import { useMeasured } from './ultra/fit'
import { useState, type ReactNode } from 'react'
import { Clapperboard, Files, History } from 'lucide-react'
import { ChevronDown, Download, Ellipsis, Link2, Maximize2, Minimize2, PanelLeft, Pin, PinOff, Square, SquarePen, Trash2 } from 'lucide-react'
import { agentKey, leadOf, useStore, useTeam, workingIn, type View } from '@/store'
import { onStage, STAGE_TABS, tabOf } from '@/lib/stage'
import { useStage } from './stage/state'
import { useStagePick } from './stage/pick'
import { api, cn } from '@/lib/util'
import { IconButton, Menu, MenuItem, MenuLabel, MenuSeparator, Segmented, Tip } from './ui'
import { webCount } from './sources/cites'
import { useAsk } from './live/asks'
import { DemoBar } from './DemoBar'
import { RoomsDialogs, SharedBadge, openShare } from './rooms/Rooms'

export function TitleBar() {
  const collapsed = useStore((s) => s.settings.sidebarCollapsed)
  const chat = useStore((s) => s.chats.find((c) => c.id === s.chatId))
  const view = useStore((s) => s.view)
  const pick = useStagePick()
  const room = useStage((s) => s.room)
  const both = useStage((s) => s.both)
  const full = useStage((s) => s.full)
  const setStage = useStage((s) => s.set)
  const shown = useStore((s) => (s.chatId ? s.results[s.chatId]?.shown[0]?.at || 0 : 0))
  const seen = useStage((s) => (chat ? s.seen[chat.id] || 0 : 0))
  const newChat = useStore((s) => s.newChat)
  const run = useStore((s) => s.run)
  const setModal = useStore((s) => s.setModal)
  const toast = useStore((s) => s.toast)
  const working = useStore((s) => workingIn(s, s.chatId))
  const needs = !!useAsk(chat?.id)
  const inChat = view === 'chat' || onStage(view)
  // One Stop on the screen. The message box has it while one agent is at work; it stands here while several are, or
  // while no message box is on screen (the chat, or Live with its own box under it, shows one).
  const boxShown = view === 'chat' || view === 'live' || both
  const stopHere = working > 1 || (working === 1 && !boxShown)
  // The same count as the strip, the network and the Inspector: everyone in the chat who has not been sent home.
  const teamSize = useTeam().length
  // Which tabs have something to show, as one string: a tab keeps its place and is only dimmed while it has nothing.
  const has = useStore((s) => {
    const c = s.chatId ? s.chats.find((x) => x.id === s.chatId) : undefined
    if (!c) return ''
    const lead = leadOf(s, c.id)
    const worked = !!(lead && s.items[agentKey(c.id, lead.id)]?.length) || !!s.tasks[c.id]?.length
    const team = !!c.agents?.some((a) => !a.spawned?.gone) || !!s.tasks[c.id]?.length
    return [worked && 'live', !!s.results[c.id]?.shown.length && 'result', team && 'flow', !!s.loaded[c.id] && webCount(s, c.id) > 0 && 'sources'].filter(Boolean).join(' ')
  })
  const [renaming, setRenaming] = useState(false)

  // Base the layout on the space left after the sidebar and window controls.
  const [measure, width] = useMeasured<HTMLElement>()
  const space = width - (collapsed ? 70 : 0) - (chat?.shared ? 65 : 0)
  const compact = space < 970
  const narrow = space < 820
  // Which view is open, and stopping, stay in sight for as long as there is any room for them.
  const tiny = space < 640
  const shownView: View = tabOf(view)
  const views = STAGE_TABS.map((t) => ({
    ...t,
    dim: t.value !== 'chat' && !has.split(' ').includes(t.value) && shownView !== t.value,
    tip: { label: t.value === 'flow' && teamSize > 1 ? `${t.what} · ${teamSize} in this chat` : t.what, kbd: `Ctrl ${t.key}` },
  }))
  const currentView = views.find((v) => v.value === shownView)?.label
  // Dots lie over the corner of their tab: coming and going, they move nothing.
  const newDot = shown > seen && view !== 'result' && <span className="absolute top-[3px] right-[3px] size-1.5 rounded-full bg-link" aria-label="New" />
  // The one dot on the window that beats. Busy is never red; amber when someone waits for the person.
  const liveDot = working > 0 && <span className={cn('absolute top-[3px] right-[3px] size-1.5 animate-pulse-soft rounded-full', needs ? 'bg-warn' : 'bg-link')} aria-label={needs ? 'Needs you' : 'At work'} />
  const mark = (v: { value: View; label: string }): ReactNode => (v.value === 'live' ? <>Live{liveDot}</> : v.value === 'result' ? <>Result{newDot}</> : v.label)
  const go = (v: View): void => {
    if (chat) pick(v)
  }

  return (
    <>
    <DemoBar />
    <RoomsDialogs />
    <header ref={measure} className="drag flex h-11 shrink-0 items-center gap-2 pr-[146px] pl-2">
      {collapsed && (
        <div className="flex items-center gap-0.5">
          <IconButton label="Show sidebar" kbd="Ctrl B" onClick={() => void api.updateSettings({ sidebarCollapsed: false })}>
            <PanelLeft className="size-[15px]" />
          </IconButton>
          <IconButton label="New chat" kbd="Ctrl N" onClick={() => newChat()}>
            <SquarePen className="size-[15px]" />
          </IconButton>
        </div>
      )}

      <div className="flex min-w-0 flex-1 items-center gap-1.5 pl-1.5">
        {view === 'memory' || view === 'library' || view === 'now' || view === 'inbox' || view === 'away' ? (
          <span className="pl-1.5 text-[13px] font-semibold">{view === 'memory' ? 'Cortex' : view === 'library' ? 'Library' : view === 'away' ? 'While you were away' : 'Mission control'}</span>
        ) : chat ? (
          <>
            {renaming ? (
              <input
                autoFocus
                defaultValue={chat.title}
                onBlur={(e) => {
                  setRenaming(false)
                  const t = e.target.value.trim()
                  if (t && t !== chat.title) void run(api.updateChat(chat.id, { title: t }))
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                  if (e.key === 'Escape') setRenaming(false)
                }}
                aria-label="Rename chat" className="no-drag selectable h-7 min-w-0 flex-1 rounded-[7px] bg-surface px-2 text-[13px] font-semibold shadow-[0_0_0_1.5px_var(--link)] outline-none"
              />
            ) : (
              <Tip label={<span className="[overflow-wrap:anywhere]">{chat.title}<span className="mt-0.5 block opacity-75">Click to rename</span></span>}>
                <button data-chat-title aria-label={`Rename chat, ${chat.title}`} onClick={() => setRenaming(true)} className="no-drag min-w-0 truncate rounded-[7px] px-1.5 py-1 text-[13px] font-semibold hover:bg-hover">
                  {chat.title}
                </button>
              </Tip>
            )}
            <SharedBadge chat={chat} compact={compact} />
            <Menu
              width={220}
              trigger={
                <button aria-label="Chat options" className="no-drag flex size-7 shrink-0 items-center justify-center rounded-[7px] text-ink-3 hover:bg-hover hover:text-ink">
                  <Ellipsis className="size-4" />
                </button>
              }
            >
              <MenuItem icon={chat.pinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />} onSelect={() => void run(api.updateChat(chat.id, { pinned: !chat.pinned }))}>
                {chat.pinned ? 'Unpin' : 'Pin to top'}
              </MenuItem>
              <MenuItem
                icon={<Download className="size-3.5" />}
                onSelect={() => void run(api.exportChat(chat.id)).then((p) => p && toast('Saved the chat as a document.'))}
              >
                Save as a document…
              </MenuItem>
              <MenuItem icon={<Files className="size-3.5" />} onSelect={() => setModal({ kind: 'deliverables', chatId: chat.id })}>
                Deliverables
              </MenuItem>
              <MenuItem icon={<Clapperboard className="size-3.5" />} onSelect={() => setModal({ kind: 'studio', chatId: chat.id })}>
                Studio · Review video
              </MenuItem>
              <MenuItem icon={<History className="size-3.5" />} onSelect={() => setModal({ kind: 'history', chatId: chat.id })}>
                Time machine
              </MenuItem>
              <MenuItem icon={<Link2 className="size-3.5" />} onSelect={() => openShare(chat.id)}>
                {chat.shared ? 'Shared project…' : 'Share this project…'}
              </MenuItem>
              <MenuSeparator />
              <MenuItem
                danger
                icon={<Trash2 className="size-3.5" />}
                onSelect={() =>
                  setModal({
                    kind: 'confirm',
                    title: 'Delete this chat?',
                    body: `"${chat.title}" and everything the team said in it will be removed from Ensemble. Files the team created stay where they are.`,
                    action: 'Delete chat',
                    run: () => void run(api.deleteChat(chat.id)),
                  })
                }
              >
                Delete chat
              </MenuItem>
            </Menu>
          </>
        ) : (
          <span className="pl-1.5 text-[13px] font-semibold">New chat</span>
        )}
      </div>

      {chat && inChat && stopHere && (
        <Tip label={working === 1 ? 'Stop the work in this chat' : `Stop all ${working} at work in this chat`}>
          <button
            aria-label="Stop all work in this chat"
            onClick={() => void run(api.stop(chat.id))}
            className="no-drag flex h-7 shrink-0 animate-fade-in items-center gap-1.5 rounded-[8px] px-2 text-[12.5px] font-medium text-ink-2 transition-colors hover:bg-hover hover:text-ink"
          >
            <Square className="size-2.5 fill-current" strokeWidth={0} />
            {working > 1 && !narrow ? 'Stop all' : 'Stop'}
          </button>
        </Tip>
      )}

      {/* Left of the tabs, so that it can come and go without moving them. */}
      {chat && onStage(view) && room && !tiny && (
        <IconButton label={full ? 'Back beside the chat' : 'Give it the whole window'} onClick={() => setStage({ full: !full })}>
          {full ? <Minimize2 className="size-[14px]" /> : <Maximize2 className="size-[14px]" />}
        </IconButton>
      )}

      {inChat && (tiny ? (
        <Menu align="end" trigger={
          <button data-view-menu aria-label={`Switch view, ${currentView}`}
            className="no-drag relative flex h-7 shrink-0 items-center gap-1.5 rounded-[8px] bg-hover px-2.5 text-[12.5px] font-medium hover:bg-active">
            {currentView}{liveDot}<ChevronDown className="size-3 text-ink-3" />
          </button>
        }>
          <MenuLabel>Conversation views</MenuLabel>
          {views.map(v => (
            <MenuItem key={v.value} checked={v.value === shownView} onSelect={() => go(v.value)}>
              <span className={v.dim ? 'text-ink-3' : undefined}>{v.label}</span>
            </MenuItem>
          ))}
        </Menu>
      ) : (
        <Segmented<View>
          value={shownView}
          onChange={go}
          options={views.map(v => ({ value: v.value, label: mark(v), dim: v.dim, tip: v.tip }))}
        />
      ))}

    </header>
    </>
  )
}
