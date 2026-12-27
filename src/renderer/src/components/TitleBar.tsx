import { useMeasured } from './ultra/fit'
import { useState, type ReactNode } from 'react'
import { Clapperboard, Files, History } from 'lucide-react'
import { ChevronDown, Download, Ellipsis, FolderOpen, FolderSymlink, GitBranch, Link2, Maximize2, Minimize2, PanelLeft, Pin, PinOff, ShieldCheck, Square, SquarePen, Trash2 } from 'lucide-react'
import { agentKey, leadOf, useStore, useTeam, workingIn, type View } from '@/store'
import { onStage, STAGE_TABS, tabOf } from '@/lib/stage'
import { useDoc } from './docs/state'
import { useStage } from './stage/state'
import { useStagePick } from './stage/pick'
import { api, cn, folderLabel, PERMISSIONS, permissionLabel, tildify } from '@/lib/util'
import { backInTime } from './time/state'
import { IconButton, Menu, MenuItem, MenuLabel, MenuSeparator, Segmented, Tip } from './ui'
import { webCount } from './sources/cites'
import { useAsk } from './live/asks'
import { useBoxStops } from './chat/composer/stop'
import { DemoBar } from './DemoBar'
import { RoomsDialogs, SharedBadge, openShare } from './rooms/Rooms'

export function TitleBar() {
  const collapsed = useStore((s) => s.settings.sidebarCollapsed)
  const chat = useStore((s) => s.chats.find((c) => c.id === s.chatId))
  const view = useStore((s) => s.view)
  const pick = useStagePick()
  const room = useStage((s) => s.room)
  const full = useStage((s) => s.full)
  const setStage = useStage((s) => s.set)
  const shown = useStore((s) => (s.chatId ? s.results[s.chatId]?.shown[0]?.at || 0 : 0))
  const seen = useStage((s) => (chat ? s.seen[chat.id] || 0 : 0))
  const newChat = useStore((s) => s.newChat)
  const run = useStore((s) => s.run)
  const home = useStore((s) => s.env.home)
  const defaultPermission = useStore((s) => s.settings.defaultPermission)
  const branch = useStore((s) => (s.chatId ? s.changes[s.chatId]?.branch : undefined))
  const setModal = useStore((s) => s.setModal)
  const toast = useStore((s) => s.toast)
  const working = useStore((s) => workingIn(s, s.chatId))
  const needs = !!useAsk(chat?.id)
  const inChat = view === 'chat' || onStage(view)
  // The message box is on screen (Live has one of its own while the chat is not beside it), and under it where the work happens and what it may do: not said twice.
  const both = useStage((s) => s.both)
  const boxHere = view === 'chat' || view === 'live' || (onStage(view) && both)
  // One Stop: the box has it while its own agent works alone, else it is here (composer/stop.ts).
  const boxStops = useBoxStops()
  const handedOut = useStore((s) => !!s.chatId && !!s.tasks[s.chatId]?.some((t) => t.status === 'running' || t.status === 'queued'))
  const several = working > 1 || handedOut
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
  const paper = useDoc((s) => !!s.open[chat?.id || ''])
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
    dim: t.value !== 'chat' && !(paper && t.value === 'result') && !has.split(' ').includes(t.value) && shownView !== t.value,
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

  const permission = chat?.permission || defaultPermission
  const setPermission = (p: typeof permission): void => {
    if (chat) void run(api.updateChat(chat.id, { permission: p }))
    else void run(api.updateSettings({ defaultPermission: p }))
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

      <div data-top-names={collapsed ? undefined : ''} className="flex min-w-0 flex-1 items-center gap-1.5 pl-1.5">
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
                <button data-chat-title data-steps-back aria-label={`Rename chat, ${chat.title}`} onClick={() => setRenaming(true)} className="no-drag min-w-0 truncate rounded-[7px] px-1.5 py-1 text-[13px] font-semibold hover:bg-hover">
                  {chat.title}
                </button>
              </Tip>
            )}
            <SharedBadge chat={chat} compact={compact} />
            {!boxHere && <Menu
              trigger={
                <button aria-label={`Working folder, ${folderLabel(chat.cwd, home)}`} title={folderLabel(chat.cwd, home)} className="no-drag flex h-7 max-w-[28%] shrink-0 items-center gap-1.5 rounded-[7px] px-1.5 text-[12.5px] text-ink-2 hover:bg-hover hover:text-ink">
                  <FolderOpen className="size-3.5 shrink-0" />
                  {!narrow && (compact || space > 1160 || chat.title.length < 55) && <span className="truncate">{folderLabel(chat.cwd, home)}</span>}
                </button>
              }
              width={260}
            >
              <MenuLabel>{tildify(chat.cwd, home)}</MenuLabel>
              {branch && (
                <MenuItem icon={<GitBranch className="size-3.5" />} disabled>
                  On branch {branch}
                </MenuItem>
              )}
              <MenuItem icon={<FolderOpen className="size-3.5" />} onSelect={() => void api.openPath(chat.cwd)}>
                Open in File Explorer
              </MenuItem>
              <MenuItem
                icon={<FolderSymlink className="size-3.5" />}
                hint="The team starts fresh in the new folder."
                onSelect={async () => {
                  const p = await api.pickFolder()
                  if (p) void run(api.updateChat(chat.id, { cwd: p }))
                }}
              >
                Work in a different folder…
              </MenuItem>
            </Menu>}
            <Menu
              width={220}
              trigger={
                <button data-steps-back aria-label="Chat options" className="no-drag flex size-7 shrink-0 items-center justify-center rounded-[7px] text-ink-3 hover:bg-hover hover:text-ink">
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
              <MenuItem icon={<History className="size-3.5" />} onSelect={() => void backInTime(chat.id)}>
                Go back to an earlier moment
              </MenuItem>
              <MenuItem icon={<Link2 className="size-3.5" />} onSelect={() => openShare(chat.id)}>
                {chat.shared ? 'Shared project…' : 'Work on this with somebody…'}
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

      {chat && inChat && working >= 1 && !(boxStops && boxHere) && (
        <Tip label={several ? 'Stop everyone at work in this chat' : 'Stop the work in this chat'}>
          <button
            data-stop-all
            aria-label="Stop all work in this chat"
            onClick={() => void run(api.stop(chat.id))}
            className="no-drag flex h-7 shrink-0 animate-fade-in items-center gap-1.5 rounded-[8px] px-2 text-[12.5px] font-medium text-ink-2 transition-colors hover:bg-hover hover:text-ink"
          >
            <Square className="size-2.5 fill-current" strokeWidth={0} />
            {several && !tiny ? 'Stop all' : 'Stop'}
          </button>
        </Tip>
      )}

      {/* Under the message box when that is on screen; here only while the work has the window to itself. */}
      {inChat && !boxHere && (
        <Menu
          align="end"
          width={300}
          trigger={
            <button
              aria-label={`How much the team can do on its own: ${permissionLabel(permission)}`}
              title={narrow ? permissionLabel(permission) : undefined}
              className={cn(
                'no-drag flex h-7 shrink-0 items-center gap-1.5 rounded-[8px] px-2 text-[12.5px] font-medium whitespace-nowrap transition-colors hover:bg-hover',
                permission === 'full' ? 'text-warn' : 'text-ink-2 hover:text-ink',
              )}
            >
              <ShieldCheck className="size-3.5" />
              {/* Full access is always said in words. */}
              {(!narrow || permission === 'full') && permissionLabel(permission)}
              <ChevronDown className="size-3 opacity-60" />
            </button>
          }
        >
          <MenuLabel>How much the team can do on its own</MenuLabel>
          {PERMISSIONS.map((p) => (
            <MenuItem key={p.value} checked={p.value === permission} hint={p.hint} onSelect={() => setPermission(p.value)}>
              {p.label}
            </MenuItem>
          ))}
        </Menu>
      )}

      {/* Left of the tabs, so that it can come and go without moving them. */}
      {chat && onStage(view) && room && !tiny && (
        <IconButton label={full ? 'Back beside the chat' : 'Give it the whole window'} kbd={view === 'result' ? 'Space' : undefined} data-give-window onClick={() => setStage({ full: !full })}>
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
