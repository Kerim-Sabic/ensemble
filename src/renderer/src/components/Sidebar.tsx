import { memo, startTransition, useEffect, useMemo, useRef, useState, type ComponentProps, type DragEvent } from 'react'
import { History } from 'lucide-react'
import { BookOpen, ChevronRight, House, Plug, ScrollText, Download, Ellipsis, Folder as FolderIcon, FolderInput, FolderOpen, FolderPlus, PanelLeft, Pencil, Pin, PinOff, Plus, Repeat, Search, Settings2, SquarePen, Target, Trash2 } from 'lucide-react'
import { waitShort } from '@shared/standing'
import { goalLine, goalOpen, liveLoops } from '@shared/auto'
import type { Account, AgentState, Chat, Folder } from '@shared/types'
import { adviseModel, budgetOf, hoursLabel, paceWord, type WindowBudget } from '@shared/budget'
import { supplyNow, supplyWords } from '@shared/failover'
import { leadOf, placedAt, useAccounts, useLiveByChat, useStore, isGlobalView, accountWorkSignature, workByAccount, workSummary, useWorkSummary } from '@/store'
import { useLazyStore } from '@/lib/lazy'
import { openSettingsAt } from './settings/at'
import { accentVars, api, cn, dayBucket, folderLabel, relative } from '@/lib/util'
import { backInTime } from './time/state'
import { IconButton, Kbd, Menu, MenuItem, MenuLabel, MenuSeparator, Tip } from './ui'
import { BudgetMeter, Orb, OrbStack } from './Orb'
import { resetsTip } from './Resets'
import { UltraGlyph } from './ultra/Ultra'
import { needWords, wantChip, wantSentence } from '@/lib/travel'
import { useAtWork, useNeedCount, useNeeds, useReady } from './home/needs'
import { openNeeds } from '@/lib/goto'
import { PLACES, placeOf } from '@/lib/places'
import { rendered } from '@/lib/perf'
import { isOperator } from '@shared/operator-ui'
import { operatorLine } from './operator/OperatorParts'
import { useOperatorView } from './operator/state'

import mark from '../ensemble.svg'
import { openReleases, useUpdate } from './updateControls'
import { BrowserInvite } from './BrowserSetup'
import { CopiesNotice } from './settings/CopiesNotice'
import { StorageNotice } from './settings/StorageNotice'
import { UpdateCard, UpdateMark, markLabel } from './UpdateUI'
import { UpdatedNotice } from './WhatsNew'

export function Logo({ size = 20 }: { size?: number }) {
  if (size <= 16) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <circle cx="12" cy="8" r="6" />
        <circle cx="8" cy="15" r="6" />
        <circle cx="16" cy="15" r="6" />
      </svg>
    )
  }
  return <img src={mark} width={size} height={size} alt="" className="shrink-0" />
}

const busy = (s: AgentState): boolean => s.phase !== 'idle' && s.phase !== 'error'

/** What is being dragged, when it is a chat on its way to a folder. */
const DRAG = 'application/x-ensemble-chat'

const draggedChat = (e: DragEvent): boolean => e.dataTransfer.types.includes(DRAG)

/** A small mark on a chat row for what runs there by itself: a goal, loops, or both. Fixed width, so the row does not move. */
function AutoMarks({ chat }: { chat: Chat }) {
  const goal = goalOpen(chat.goal) ? chat.goal : null
  const loops = liveLoops(chat.loops)
  const ultra = !!chat.ultra
  if (!goal && !loops.length && !ultra) return null
  const blocked = goal?.status === 'blocked'
  const paused = (!goal || goal.status === 'paused') && loops.every((l) => l.status === 'paused')
  const tip = [
    goal ? `Goal: ${goalLine(goal)}` : '',
    loops.length ? (loops.length === 1 ? `Loop${loops[0].status === 'paused' ? ', paused' : ''}` : `${loops.length} loops`) : '',
    ultra ? 'Max is pinned' : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <Tip label={tip} side="right">
      <span className={cn('flex h-3 shrink-0 items-center gap-0.5', blocked ? 'text-warn' : paused ? 'text-ink-4' : 'text-ink-3')}>
        {goal && <Target className="size-3" strokeWidth={2.2} />}
        {loops.length > 0 && <Repeat className={cn('size-3', blocked && 'text-ink-3')} strokeWidth={2.2} />}
        {ultra && <UltraGlyph size={12} />}
      </span>
    </Tip>
  )
}

const NO_LIVE: Account[] = []

/** From this many chats on, a chat at rest takes one line: the list is read by its names. */
const ONE_LINE_FROM = 12

/** How a chat stands, from the lists every place shares (home/needs.ts): what it needs from you, or a reply to read. */
interface Stands {
  /** "Needs your OK", "3 to review": nothing when it needs nothing. */
  need?: string
  /** It ran into a problem. */
  bad?: boolean
  /** The same in a sentence. */
  says?: string
  unread?: boolean
}
const AT_REST: Stands = {}

const ChatRow = memo(function ChatRow({ chat, active, live, stands, short, one, folders, onNewFolder }: { /** All chats are in one folder: its name says nothing here. */ one: boolean; chat: Chat; active: boolean; live: Account[]; stands: Stands; /** One line, unless something goes on in it. */ short: boolean; folders: Folder[]; onNewFolder(chat: Chat): void }) {
  const { need } = stands
  // A reply that came while you were elsewhere: marked until you open the chat.
  const unread = !active && !!stands.unread
  const wait = chat.standing?.wait
  const openChat = useStore((s) => s.openChat)
  const setModal = useStore((s) => s.setModal)
  const run = useStore((s) => s.run)
  const toast = useStore((s) => s.toast)
  const home = useStore((s) => s.env.home)
  const [renaming, setRenaming] = useState(false)
  const title = useRef<HTMLButtonElement>(null)
  const auto = goalOpen(chat.goal) || liveLoops(chat.loops).length > 0 || !!chat.ultra
  const line = short && !need && !wait && !live.length && !renaming

  const save = (title: string): void => {
    setRenaming(false)
    if (title.trim() && title.trim() !== chat.title) void run(api.updateChat(chat.id, { title }))
  }

  return (
    <div
      draggable={!renaming}
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG, chat.id)
        e.dataTransfer.effectAllowed = 'move'
      }}
      onClick={() => !renaming && void openChat(chat.id)}
      data-chat-row
      data-line={line || undefined}
      className={cn(
        'group/chat relative flex cursor-default rounded-[10px] px-3 transition-colors duration-100',
        line ? 'h-[30px] items-center gap-2' : 'flex-col py-[7px]',
        active ? 'current-chat' : 'hover:bg-hover',
      )}
    >
      {line && unread && <span data-says="new" className="absolute top-1/2 left-[3px] -mt-[3px] size-1.5 rounded-full bg-link"><span className="sr-only">New reply</span></span>}
      {/* One line: the folder stands behind the name where there is room for it, and is left out whole where there is not. */}
      <div className={cn(line ? 'flex h-[18px] min-w-0 flex-1 flex-wrap gap-x-2 overflow-hidden group-focus-within/chat:mr-5 group-hover/chat:mr-5' : 'flex min-h-[19px] items-start gap-2', line && auto && 'mr-5')}>
        {chat.pinned && !line && <Pin className="mt-1 size-3 shrink-0 text-ink-3" />}
        {renaming ? (
          <input
            autoFocus
            aria-label="Rename chat"
            onFocus={e => e.currentTarget.select()}
            defaultValue={chat.title}
            onClick={(e) => e.stopPropagation()}
            onBlur={(e) => save(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || (e.key !== 'Escape' && e.key !== 'Enter')) return
              e.preventDefault()
              e.stopPropagation()
              if (e.key === 'Enter') save(e.currentTarget.value)
              else setRenaming(false)
              requestAnimationFrame(() => title.current?.focus())
            }}
            className="selectable -mx-1 min-w-0 flex-1 rounded-[5px] bg-surface px-1 text-[13px] shadow-[0_0_0_1.5px_var(--link)] outline-none"
          />
        ) : (
          <button
            ref={title}
            data-open-chat
            aria-current={active ? 'page' : undefined}
            title={line ? `${chat.title}\n${folderLabel(chat.cwd, home)} · ${relative(chat.updatedAt)}` : one ? `${chat.title}\n${folderLabel(chat.cwd, home)}` : chat.title}
            className={cn('rounded text-left text-[13px] leading-[18px] text-ink', line ? 'max-w-full truncate' : short ? 'min-w-0 flex-1 truncate' : 'line-clamp-2 min-w-0 flex-1 [overflow-wrap:anywhere] focus-visible:line-clamp-none', (active || unread) && 'font-medium')}
            onKeyDown={e => {
              if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
              if (e.key === 'Enter') {
                e.preventDefault()
                if (!e.repeat) void openChat(chat.id)
                return
              }
              if (e.key === 'F2') {
                e.preventDefault()
                setRenaming(true)
                return
              }
              if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
              e.preventDefault()
              const list = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-sidebar] [data-open-chat]')).filter(b => b.getClientRects().length)
              const index = list.indexOf(e.currentTarget)
              const next = e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : index + (e.key === 'ArrowDown' ? 1 : -1)
              list[next]?.focus()
            }}
          >
            {chat.title}
          </button>
        )}
        {line && !one && <span aria-hidden className="max-w-[45%] shrink-0 truncate text-[11.5px] leading-[18px] text-ink-4">{folderLabel(chat.cwd, home)}</span>}
      </div>
      <div className={cn('flex items-center text-[11.5px] text-ink-3', line ? 'absolute top-0 right-3 h-full' : 'min-h-5 gap-2')}>
        {!line && <span className="min-w-0 flex-1 truncate">{one ? '' : folderLabel(chat.cwd, home)}</span>}
        {!renaming && (
          <span className="flex shrink-0 items-center gap-1.5">
            {/* One thing, the one most worth knowing: it needs you, who is working, a new result, what runs by itself, or when. Never two. */}
            {live.length > 0 && !need ? (
              <span className="flex items-center gap-1.5" data-says="working" aria-label={live.map((a) => a.name).join(', ') + ' working'}>
                <span className="text-ink-2">{live.length} working</span>
                <OrbStack accounts={live.map((a) => ({ ...a, live: true }))} size={12} max={3} />
              </span>
            ) : (
              <span className={cn('flex items-center', live.length === 0 && 'transition-opacity group-focus-within/chat:opacity-0 group-hover/chat:opacity-0 group-has-[[data-state=open]]/chat:opacity-0')}>
                {need ? (
                  <span data-says="needs" className={cn('tabular font-medium', stands.bad ? 'text-bad' : 'text-warn')} title={stands.says}>{need}</span>
                ) : wait && !line ? (
                  <span data-says="waits" className="tabular text-ink-2" title={wait.says}>{waitShort(wait, Date.now())}</span>
                ) : unread && !line ? (
                  <span data-says="new" className="font-medium text-link">New reply</span>
                ) : auto ? (
                  <span data-says="auto" title={`Last change ${relative(chat.updatedAt)} ago`}><AutoMarks chat={chat} /></span>
                ) : line ? null : (
                  <span data-says="when" className="tabular text-[11px] text-ink-3">{relative(chat.updatedAt)}</span>
                )}
              </span>
            )}
            {/* In the place of the time, so that a row at rest ends in a straight edge. Beside the marks of a chat at work. */}
            <span className={cn(live.length === 0 && (line ? 'absolute right-0' : 'absolute right-3 bottom-[7px]'), live.length > 0 && 'hidden group-focus-within/chat:inline group-hover/chat:inline has-[[data-state=open]]:inline', "opacity-0 transition-opacity group-focus-within/chat:opacity-100 group-hover/chat:opacity-100 has-[[data-state=open]]:opacity-100")} onClick={(e) => e.stopPropagation()}>
              <Menu
                align="start"
                width={220}
                trigger={
                  <button
                    aria-label="Chat options"
                    title={`Options for ${chat.title}`}
                    className="-my-1 -mr-1 flex size-6 items-center justify-center rounded-[6px] text-ink-3 hover:bg-active hover:text-ink"
                  >
                    <Ellipsis className="size-4" />
                  </button>
                }
              >
                <MenuItem icon={<Pencil className="size-3.5" />} onSelect={() => setRenaming(true)}>
                  Rename
                </MenuItem>
                <MenuItem
                  icon={chat.pinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
                  onSelect={() => void run(api.updateChat(chat.id, { pinned: !chat.pinned }))}
                >
                  {chat.pinned ? 'Unpin' : 'Pin to top'}
                </MenuItem>
                <MenuItem icon={<FolderOpen className="size-3.5" />} onSelect={() => void api.openPath(chat.cwd)}>
                  Open folder
                </MenuItem>
                <MenuItem icon={<Download className="size-3.5" />} onSelect={() => void run(api.exportChat(chat.id)).then((p) => p && toast('Saved the chat as a document.'))}>
                  Save as a document…
                </MenuItem>
                <MenuItem icon={<History className="size-3.5" />} onSelect={async () => {
                  await openChat(chat.id)
                  if (useStore.getState().loaded[chat.id]) void backInTime(chat.id)
                }}>
                  Go back to an earlier moment
                </MenuItem>
                <MenuSeparator />
                <MenuLabel>File under</MenuLabel>
                {folders.map((f) => (
                  <MenuItem key={f.id} icon={<FolderIcon className="size-3.5" />} checked={chat.folderId === f.id} onSelect={() => void run(api.updateChat(chat.id, { folderId: chat.folderId === f.id ? null : f.id }))}>
                    {f.name}
                  </MenuItem>
                ))}
                <MenuItem icon={<FolderPlus className="size-3.5" />} onSelect={() => onNewFolder(chat)}>
                  New folder…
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
                  Delete
                </MenuItem>
              </Menu>
            </span>
          </span>
        )}
      </div>
    </div>
  )
})

type Live = Map<string, { live: Account[]; waiting: boolean }>
type AllStand = ReadonlyMap<string, Stands>

/** One folder: a heading that opens and closes, and the chats filed under it. A chat can be dropped on it. */
function FolderSection({
  folder,
  chats,
  chatId,
  live,
  stands,
  short,
  one,
  folders,
  renaming,
  setRenaming,
  onNewFolder,
}: {
  folder: Folder
  chats: Chat[]
  chatId: string | null
  live: Live
  stands: AllStand
  short: boolean
  one: boolean
  folders: Folder[]
  renaming: boolean
  setRenaming(id: string | null): void
  onNewFolder(chat: Chat): void
}) {
  const run = useStore((s) => s.run)
  const newChat = useStore((s) => s.newChat)
  const setModal = useStore((s) => s.setModal)
  const [over, setOver] = useState(false)
  const [menu, setMenu] = useState(false)
  const open = !folder.collapsed
  // Closed, the folder still shows that something inside it is being worked on.
  const working = useMemo(() => chats.flatMap((c) => live.get(c.id)?.live || []), [chats, live])
  const asking = chats.reduce((n, c) => n + (stands.get(c.id)?.need ? 1 : 0), 0)

  const save = (name: string): void => {
    setRenaming(null)
    if (name.trim() && name.trim() !== folder.name) void run(api.updateFolder(folder.id, { name }))
  }

  return (
    <div
      onDragOver={(e) => {
        if (!draggedChat(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        const id = e.dataTransfer.getData(DRAG)
        setOver(false)
        if (!id) return
        e.preventDefault()
        e.stopPropagation()
        void run(api.updateChat(id, { folderId: folder.id }))
      }}
      className={cn('rounded-[10px] transition-shadow', over && 'shadow-[inset_0_0_0_1.5px_var(--link)]')}
    >
      <div onMouseLeave={() => setMenu(false)} className="group/folder flex h-7 items-center gap-1 rounded-[8px] pr-1 pl-1 transition-colors hover:bg-hover">
        <button onClick={() => !renaming && void run(api.updateFolder(folder.id, { collapsed: open }))} className="flex h-7 min-w-0 flex-1 items-center gap-1.5 text-left">
          <ChevronRight className={cn('size-3.5 shrink-0 text-ink-4 transition-transform duration-200', open && 'rotate-90')} />
          {renaming ? (
            <input
              autoFocus
              defaultValue={folder.name}
              onFocus={(e) => e.currentTarget.select()}
              onClick={(e) => e.stopPropagation()}
              onBlur={(e) => save(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') save(e.currentTarget.value)
                if (e.key === 'Escape') setRenaming(null)
              }}
              className="selectable min-w-0 flex-1 rounded-[5px] bg-surface px-1 text-[12.5px] font-medium shadow-[0_0_0_1.5px_var(--link)] outline-none"
            />
          ) : (
            <>
              <span className="min-w-0 truncate text-[12.5px] font-medium text-ink-2 group-hover/folder:text-ink">{folder.name}</span>
              {folder.instructions && (
                <Tip label="Has instructions every agent here follows" side="top">
                  <ScrollText className="size-3 shrink-0 text-ink-4" />
                </Tip>
              )}
              <span className="tabular shrink-0 text-[11px] text-ink-4">{chats.length || ''}</span>
            </>
          )}
        </button>
        {!renaming && (
          <>
            {/* Open, the chats below say it themselves. */}
            {!open && asking > 0 && <span className="tabular mr-1 shrink-0 text-[11px] font-medium text-warn group-hover/folder:hidden group-focus-within/folder:hidden">{needWords(asking)}</span>}
            {working.length > 0 && (
              <span className={cn('mr-1 shrink-0', menu ? 'hidden' : 'group-hover/folder:hidden group-focus-within/folder:hidden')}>
                <OrbStack accounts={working.map((a) => ({ ...a, live: true }))} size={12} max={3} />
              </span>
            )}
            <span className={cn('shrink-0 items-center', menu ? 'flex' : 'hidden group-hover/folder:flex group-focus-within/folder:flex')}>
              <Tip label={`New chat in ${folder.name}`} side="top">
                <button aria-label={`New chat in ${folder.name}`} onClick={() => newChat(folder.id)} className="flex size-6 items-center justify-center rounded-[6px] text-ink-3 hover:bg-active hover:text-ink">
                  <Plus className="size-3.5" />
                </button>
              </Tip>
              <Menu
                align="start"
                trigger={
                  <button aria-label="Folder options" onClick={() => setMenu(true)} className="flex size-6 items-center justify-center rounded-[6px] text-ink-3 hover:bg-active hover:text-ink">
                    <Ellipsis className="size-4" />
                  </button>
                }
              >
                <MenuItem icon={<SquarePen className="size-3.5" />} onSelect={() => newChat(folder.id)}>
                  New chat here
                </MenuItem>
                <MenuItem icon={<ScrollText className="size-3.5" />} hint={folder.instructions ? 'Every agent here follows them' : 'Tell every agent here what to know or keep to'} onSelect={() => setModal({ kind: 'folder', id: folder.id })}>
                  {folder.instructions ? 'Edit instructions…' : 'Add instructions…'}
                </MenuItem>
                <MenuItem icon={<Pencil className="size-3.5" />} onSelect={() => setRenaming(folder.id)}>
                  Rename
                </MenuItem>
                <MenuSeparator />
                <MenuItem
                  danger
                  icon={<Trash2 className="size-3.5" />}
                  onSelect={() =>
                    setModal({
                      kind: 'confirm',
                      title: `Remove the folder "${folder.name}"?`,
                      body: chats.length ? `Its ${chats.length === 1 ? 'chat is' : `${chats.length} chats are`} kept and ${chats.length === 1 ? 'goes' : 'go'} back to the list below.` : 'It is empty, so nothing else changes.',
                      action: 'Remove folder',
                      run: () => void run(api.deleteFolder(folder.id)),
                    })
                  }
                >
                  Remove folder
                </MenuItem>
              </Menu>
            </span>
          </>
        )}
      </div>
      {open && (
        <div className="space-y-px pb-1 pl-2.5">
          {chats.map((c) => {
            const l = live.get(c.id)
            return <ChatRow key={c.id} chat={c} active={c.id === chatId} live={l?.live || NO_LIVE} stands={stands.get(c.id) || AT_REST} short={short} one={one} folders={folders} onNewFolder={onNewFolder} />
          })}
          {!chats.length && <div className="px-2.5 py-1.5 text-[11.5px] text-ink-4">Drop a chat here, or start one with +</div>}
        </div>
      )}
    </div>
  )
}

/** How many chats are drawn with the window. The ones below come in steps right after it, long before anyone scrolls there. */
const FIRST = 48
const STEP = 60

/** How many rows of a long list to draw now: a few with the first picture, soon all of them. */
function useGrowing(total: number): number {
  const [n, setN] = useState(FIRST)
  const more = n < total
  useEffect(() => {
    if (!more) return
    const t = setTimeout(() => startTransition(() => setN((x) => (x + STEP >= total ? Infinity : x + STEP))), n === FIRST ? 250 : 30)
    return () => clearTimeout(t)
  }, [more, n, total])
  return n
}

/** How each chat stands, the same object for a chat until that changes, so only its own row is drawn again. */
function useStands(): AllStand {
  const needs = useNeeds()
  const ready = useReady()
  const kept = useRef<AllStand>(new Map())
  return useMemo(() => {
    const was = kept.current
    const out = new Map<string, Stands>()
    const add = (id: string, now: Stands): void => {
      const had = was.get(id)
      out.set(id, had && had.need === now.need && had.says === now.says && had.unread === now.unread ? had : now)
    }
    for (const w of ready) add(w.chatId, { unread: true })
    for (const w of needs) if (w.kind === 'chat') add(w.chatId, { need: wantChip(w), bad: w.why === 'failed', says: wantSentence(w, 'This chat').replace(/[“”]/g, '') })
    return (kept.current = out)
  }, [needs, ready])
}

function ChatList() {
  const chats = useStore((s) => s.chats)
  // One place is marked as the one you are in: on Memory or Home that is not the chat you came from.
  const chatId = useStore((s) => (isGlobalView(s.view) ? null : s.chatId))
  const members = useStore((s) => s.members)
  const folders = useStore((s) => s.folders)
  const setModal = useStore((s) => s.setModal)
  const run = useStore((s) => s.run)
  const home = useStore((s) => s.env.home)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [overLoose, setOverLoose] = useState(false)
  // Background replies reorder chats by recency. Pin their positions while
  // navigating the list, keeping live titles and status updates flowing.
  const [readingOrder, setReadingOrder] = useState<Map<string, number> | null>(null)

  // Changes only when who is busy in which chat changes, not on every move an agent makes.
  const live: Live = useLiveByChat()
  const stands = useStands()
  const short = chats.length >= ONE_LINE_FROM
  const one = useMemo(() => new Set(chats.map((c) => c.cwd)).size < 2, [chats])

  const { pinned, filed, days } = useMemo(() => {
    const known = new Set(folders.map((f) => f.id))
    const filed = new Map<string, Chat[]>()
    const days: { label: string; chats: Chat[] }[] = []
    const pinned: Chat[] = []
    const ordered = readingOrder ? [...chats].sort((a, b) =>
      (readingOrder.get(a.id) ?? chats.length) - (readingOrder.get(b.id) ?? chats.length)) : chats
    for (const c of ordered) {
      if (c.pinned) pinned.push(c)
      else if (c.folderId && known.has(c.folderId)) filed.set(c.folderId, [...(filed.get(c.folderId) || []), c])
      else {
        const label = dayBucket(placedAt(c))
        const g = days.find((x) => x.label === label)
        if (g) g.chats.push(c)
        else days.push({ label, chats: [c] })
      }
    }
    return { pinned, filed, days }
  }, [chats, folders, readingOrder])

  const drawn = useGrowing(chats.length)
  let left = drawn

  const addFolder = async (chat?: Chat): Promise<void> => {
    // A folder made for a chat starts out named after the project that chat works in.
    const f = await run(api.createFolder(chat ? folderLabel(chat.cwd, home).replace(/^Home folder$/, 'New folder') : 'New folder'))
    if (!f) return
    if (chat) await run(api.updateChat(chat.id, { folderId: f.id }))
    setRenaming(f.id)
  }
  const onNewFolder = (chat: Chat): void => void addFolder(chat)

  const row = (c: Chat) => {
    const l = live.get(c.id)
    return <ChatRow key={c.id} chat={c} active={c.id === chatId} live={l?.live || NO_LIVE} stands={stands.get(c.id) || AT_REST} short={short} one={one} folders={folders} onNewFolder={onNewFolder} />
  }

  return (
    <div className="space-y-3 pb-3"
      onFocusCapture={() => setReadingOrder(order => order ?? new Map(chats.map((c, i) => [c.id, i])))}
      onBlurCapture={event => {
        const list = event.currentTarget
        if (!list.contains(event.relatedTarget)) requestAnimationFrame(() => {
          if (!list.contains(document.activeElement)) setReadingOrder(null)
        })
      }}>
      {pinned.length > 0 && (
        <div>
          <div className="px-2.5 pb-1 text-[11px] font-medium text-ink-3">Pinned</div>
          <div className="space-y-px">{pinned.map(row)}</div>
        </div>
      )}

      <div>
        <div className="flex h-6 items-center justify-between pr-1 pl-2.5">
          <span className="text-[11px] font-medium text-ink-3" data-steps-back={folders.length ? undefined : ''}>Folders</span>
          <span className="flex items-center" data-steps-back>
            <IconButton label="Bring in from other apps" side="top" className="size-6" onClick={() => setModal({ kind: 'import' })}>
              <FolderInput className="size-3.5" />
            </IconButton>
            <IconButton label="New folder" side="top" className="size-6" onClick={() => void addFolder()}>
              <FolderPlus className="size-3.5" />
            </IconButton>
          </span>
        </div>
        {folders.length > 0 && (
          <div className="mt-0.5 space-y-px">
            {folders.map((f) => (
              <FolderSection key={f.id} folder={f} chats={filed.get(f.id) || []} chatId={chatId} live={live} stands={stands} short={short} one={one} folders={folders} renaming={renaming === f.id} setRenaming={setRenaming} onNewFolder={onNewFolder} />
            ))}
          </div>
        )}
      </div>

      {/* Dropping a chat here takes it out of its folder. */}
      <div
        onDragOver={(e) => {
          if (!draggedChat(e)) return
          e.preventDefault()
          setOverLoose(true)
        }}
        onDragLeave={() => setOverLoose(false)}
        onDrop={(e) => {
          const id = e.dataTransfer.getData(DRAG)
          setOverLoose(false)
          if (id) void run(api.updateChat(id, { folderId: null }))
        }}
        className={cn('space-y-3 rounded-[10px] transition-shadow', overLoose && 'shadow-[inset_0_0_0_1.5px_var(--line-2)]')}
      >
        {days.map((g) => {
          const now = left < g.chats.length ? g.chats.slice(0, Math.max(0, left)) : g.chats
          left -= g.chats.length
          return now.length > 0 && (
            <div key={g.label}>
              <div className="px-2.5 pb-1 text-[11px] font-medium text-ink-3">{g.label}</div>
              <div className="space-y-px">{now.map(row)}</div>
            </div>
          )
        })}
        {!chats.length && <div className="px-3 pt-4 text-center text-[12.5px] leading-relaxed text-ink-3">Your chats will appear here.</div>}
      </div>
    </div>
  )
}

function VersionMenu() {
  const env = useStore(s => s.env)
  const several = useStore((s) => workSummary(s).working > 1)
  const { view, run, labelOf } = useUpdate()
  const setModal = useStore((s) => s.setModal)
  return (
    <Menu trigger={
      <button className="no-drag rounded-lg hover:bg-hover" aria-label={markLabel(view, env?.version)} title={view.mark === 'none' ? 'Version and updates' : view.title + (typeof view.percent === 'number' ? ` · ${view.percent}%` : '')}>
        <span className={cn('block', several && view.mark === 'none' && 'ensemble-working')}>
          <UpdateMark view={view} size={30}><Logo size={30} /></UpdateMark>
        </span>
      </button>
    }>
      <MenuLabel>Ensemble {env?.version}</MenuLabel>
      {view.tone !== 'quiet' && (
        <MenuLabel>
          <span className="block text-[12px] font-normal tracking-normal text-ink-2">{view.title}{typeof view.percent === 'number' ? ` · ${view.percent}%` : ''}</span>
        </MenuLabel>
      )}
      {view.actions.filter((a) => a !== 'releases').map((a) => (
        <MenuItem key={a} onSelect={() => run(a)}>{a === 'restart' ? (view.actions[0] === 'quiet' ? 'Restart to update now' : 'Restart to update') : a === 'quiet' ? 'Restart when the team is done' : a === 'later' ? 'Install when I quit' : labelOf(a)}</MenuItem>
      ))}
      {view.tone === 'ready' && <MenuItem onSelect={() => run('check')}>Check for updates</MenuItem>}
      <MenuItem onSelect={() => setModal({ kind: 'whats-new' })}>What’s new in this version</MenuItem>
      <MenuItem onSelect={openReleases}>All versions and downloads</MenuItem>
    </Menu>
  )
}

/** A place, always at the same spot and always with its name (lib/places.ts). */
function Place({ icon: Icon, label, on, className, ...rest }: { icon: typeof Plug; label: string; on?: boolean } & ComponentProps<'button'>) {
  return (
    <button type="button" {...rest} aria-current={on ? 'page' : undefined} className={cn('no-drag flex h-8 w-full min-w-0 items-center gap-2.5 rounded-[10px] px-3 text-[12.5px] font-medium transition-colors', on ? 'bg-active text-ink' : 'text-ink-2 hover:bg-hover hover:text-ink', className)}>
      <Icon aria-hidden className="size-[15px] shrink-0" strokeWidth={1.9} />
      <span className="truncate">{label}</span>
    </button>
  )
}

/** Home, and the one thing on it that matters most right now: what needs you, else who is at work. */
function HomeRow() {
  const newChat = useStore((s) => s.newChat)
  const setView = useStore((s) => s.setView)
  const on = useStore((s) => placeOf(s.view, s.chatId) === 'home')
  const { working, chats } = useWorkSummary()
  // The same number as on Home itself.
  const needs = useNeedCount()
  // The open chat says itself who is at work in it: said here only when somebody works elsewhere.
  const open = useStore((s) => (isGlobalView(s.view) ? null : s.chatId))
  const at = useAtWork()
  const elsewhere = !open || at.some((id) => id !== open)
  const busy = `${working} ${working === 1 ? 'agent' : 'agents'} at work in ${chats} ${chats === 1 ? 'chat' : 'chats'}`
  return (
    <div className="relative mt-1.5">
      <Place icon={House} label={PLACES.home} on={on} onClick={() => newChat()} data-place="home" data-needs={needs} />
      {/* The number is a way of its own: to the one list of what needs you, or to who is at work. */}
      {needs > 0 ? (
        <button type="button" data-needs-open onClick={openNeeds} title="Show the list" className="no-drag tabular absolute top-1 right-1.5 flex h-6 items-center rounded-[7px] px-1.5 text-[11px] font-medium whitespace-nowrap text-warn hover:bg-hover focus-visible:outline-2 focus-visible:outline-[var(--link)]">
          {needWords(needs)}
        </button>
      ) : working > 0 && elsewhere && (
        <button type="button" data-running-open onClick={() => setView('now')} title={busy} aria-label={`${busy}. Show what is running`} className="no-drag tabular absolute top-1 right-1.5 flex h-6 items-center gap-1.5 rounded-[7px] px-1.5 text-[11px] whitespace-nowrap text-ink-2 hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-[var(--link)]">
          <span aria-hidden className="size-1.5 rounded-full bg-ok" />{chats} at work
        </button>
      )}
    </div>
  )
}

function TeamDock() {
  const team = useAccounts()
  const leadId = useStore((s) => leadOf(s)?.id)
  const statuses = useStore((s) => s.statuses)
  const usage = useStore((s) => s.usage)
  // What each sign-in is doing: a report, so it is drawn a moment later and never ahead of what you type.
  const doing = useLazyStore(accountWorkSignature)
  const work = useMemo(() => workByAccount(doing), [doing])
  const smart = useStore((s) => s.settings.smartModels)
  const setModal = useStore((s) => s.setModal)
  const accounts = useStore((s) => s.accounts)
  const disabled = useMemo(() => accounts.filter((a) => !a.enabled), [accounts])
  // In the open chat, a lead that ran out may be covered by the teammate who took over.
  const cover = useStore((s) => s.chats.find((c) => c.id === s.chatId)?.cover)
  const clock = (ts: number): string => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const operator = useOperatorView()
  // Folded: the list becomes one row of lights, so the chats above get the room.
  const minimised = useStore((s) => s.settings.teamCollapsed ?? s.accounts.length > 2)

  /** One teammate as a light only, for the folded list: who it is and how it stands, in its tip. */
  const light = (a: Account) => {
    const st = statuses[a.id]
    const w = work[a.id]
    const out = st?.state === 'signed-out'
    const failed = st?.state === 'error'
    const supply = supplyNow(usage[a.id])
    const op = isOperator(a) ? operatorLine(operator, st, a.enabled) : null
    const says = op
      ? op.text
      : !a.enabled
        ? 'Paused'
        : out
          ? 'Signed out'
          : failed
            ? 'Needs attention'
            : supply.state === 'out' || (supply.state === 'low' && !w)
              ? supplyWords(supply, clock)
              : w
                ? w.phase === 'waiting'
                  ? 'Needs your OK'
                  : (w.count || 0) > 1
                    ? `${w.count} agents working`
                    : w.activity || 'Working'
                : a.id === leadId
                  ? 'Lead'
                  : ''
    return (
      <Tip key={a.id} side="top" label={says ? `${a.name} · ${says}` : a.name}>
        <button
          onClick={() => (op ? openSettingsAt('Operator') : setModal({ kind: 'account', id: a.id }))}
          style={accentVars(a.accent)}
          aria-label={says ? `${a.name}, ${says}` : a.name}
          className="flex size-7 items-center justify-center rounded-[8px] transition-colors hover:bg-hover"
        >
          <Orb account={a} size={20} phase={op?.tone === 'warn' && operator?.errand ? 'waiting' : w?.phase} off={out || failed || !a.enabled} />
        </button>
      </Tip>
    )
  }

  const row = (a: Account) => {
    const st = statuses[a.id]
    const u = usage[a.id]
    // Work done on this account's sign-in: its own, and that of agents started on it.
    const w = work[a.id]
    const working = w ? { phase: w.phase, activity: w.activity } : undefined
    const on = { length: w?.count || 0 }
    const out = st?.state === 'signed-out'
    const failed = st?.state === 'error'
    // Fine, running low, or out until a time; and who covers for it in this chat.
    const supply = supplyNow(u)
    const coveredBy = cover && cover.from === a.id ? accounts.find((x) => x.id === cover.to)?.name : undefined
    const state = supplyWords(supply, clock)
    const budget = budgetOf(u)
    const advice = smart && a.provider === 'claude' && !a.model ? adviseModel(budget, a.id === leadId ? 'lead' : 'worker') : null
    let sub: React.ReactNode
    const op = isOperator(a) ? operatorLine(operator, st, a.enabled) : null
    if (op) sub = <span className={op.tone === 'warn' ? 'text-warn' : op.tone === 'bad' ? 'text-bad' : op.tone === 'live' ? 'shimmer-text' : undefined}>{op.text}</span>
    else if (!a.enabled) sub = 'Paused'
    else if (out) sub = <span className="text-warn">Signed out</span>
    else if (failed) sub = <span className="text-bad">Needs attention</span>
    else if (supply.state === 'out') sub = <span className="text-warn">{state}</span>
    else if (supply.state === 'low' && !working) sub = <span className="text-warn">{state}</span>
    else if (working) sub = <span className="text-ink-2">{supply.state === 'low' ? 'Running low · ' : ''}{working.phase === 'waiting' ? 'Needs your OK' : on.length > 1 ? `${on.length} agents working` : working.activity || 'Working'}</span>
    else if (st?.state === 'checking' || !st) sub = 'Checking…'
    else sub = a.role?.trim() || (a.provider === 'gemini' ? st.models?.find(m => m.isDefault)?.label || 'Gemini' : a.provider === 'chatgpt' ? st.plan || 'ChatGPT' : a.provider === 'grok' ? st.plan || 'Grok' : `Claude${st.plan ? ` · ${st.plan}` : ''}`)
    const line = (label: string, w: WindowBudget | undefined) =>
      w && (
        <span className="flex items-baseline justify-between gap-4">
          <span>{label}</span>
          <span className="opacity-80">
            {Math.round(w.left * 100)}% left{w.hours !== null ? ` · refills in ${hoursLabel(w.hours)}` : ''} · {paceWord(w.pace)}
          </span>
        </span>
      )
    return (
      <button
        key={a.id}
        onClick={() => (op ? openSettingsAt('Operator') : setModal({ kind: 'account', id: a.id }))}
        style={accentVars(a.accent)}
        className="flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-1.5 text-left transition-colors hover:bg-hover"
      >
        <Orb account={a} size={22} phase={op?.tone === 'warn' && operator?.errand ? 'waiting' : working?.phase} off={out || failed || !a.enabled} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-1.5">
            <span className="truncate text-[13px] font-medium">{a.name}</span>
            {a.id === leadId && <span className="text-[11px] text-ink-3">Lead</span>}
            {coveredBy && <span className="truncate text-[11px] text-ink-3">covered by {coveredBy}</span>}
          </span>
          <span className="block truncate text-[11.5px] leading-[15px] text-ink-3">{sub}</span>
        </span>
        {a.enabled && !out && (budget.session || budget.weekly) && (
          <Tip
            side="right"
            label={
              <span className="tabular block min-w-[250px] space-y-0.5 py-0.5 text-left leading-relaxed">
                {line('This session', budget.session)}
                {line('This week', budget.weekly)}
                {budget.top && line(budget.top.label, budget.top)}
                {resetsTip(u) && (
                  <span className="flex items-baseline justify-between gap-4">
                    <span>Resets</span>
                    <span className="opacity-80">{resetsTip(u)}</span>
                  </span>
                )}
                {advice && <span className="mt-1 block border-t border-white/15 pt-1 font-normal whitespace-normal opacity-80">{advice.why}.</span>}
              </span>
            }
          >
            <span>
              <BudgetMeter budget={budget} />
            </span>
          </Tip>
        )}
      </button>
    )
  }

  return (
    <div className="px-2 pt-2.5">
      <div className="flex h-6 items-center justify-between pr-1 pl-1">
        <Tip side="right" label={minimised ? 'Show the accounts' : 'Fold the accounts away'}>
          <button
            onClick={() => void api.updateSettings({ teamCollapsed: !minimised })}
            aria-expanded={!minimised}
            aria-controls="team-dock-list"
            className="flex h-6 items-center gap-1 rounded-[7px] pr-2 pl-1 text-[11px] font-medium text-ink-3 transition-colors hover:bg-hover hover:text-ink-2"
          >
            <ChevronRight className={cn('size-3.5 shrink-0 text-ink-4 transition-transform duration-200', !minimised && 'rotate-90')} />
            Accounts
            {minimised && team.length + disabled.length > 0 && <span className="tabular text-ink-4">{team.length + disabled.length}</span>}
          </button>
        </Tip>
        <IconButton label="Add an account" side="right" className="size-6" onClick={() => setModal({ kind: 'add-account' })}>
          <Plus className="size-3.5" />
        </IconButton>
      </div>
      {minimised && (
        <div id="team-dock-list" className="mt-0.5 flex flex-wrap gap-0.5 px-1.5 pb-0.5">
          {team.map(light)}
          {disabled.map(light)}
        </div>
      )}
      {!minimised && (
        <div id="team-dock-list" className="mt-0.5 space-y-px">
          {team.map(row)}
          {disabled.map(row)}
          {!team.length && !disabled.length && (
            <button onClick={() => setModal({ kind: 'add-account' })} className="flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left text-[12.5px] text-ink-2 hover:bg-hover">
              <span className="flex size-[22px] items-center justify-center rounded-full border border-dashed border-ink-4">
                <Plus className="size-3" />
              </span>
              Add your first account
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export function Sidebar() {
  rendered('Sidebar')
  const collapsed = useStore((s) => s.settings.sidebarCollapsed)
  const newChat = useStore((s) => s.newChat)
  const setModal = useStore((s) => s.setModal)
  const setView = useStore((s) => s.setView)
  const view = useStore((s) => s.view)

  return (
    <aside data-sidebar=""
      className={cn('flex h-full shrink-0 flex-col overflow-hidden transition-[width,opacity] duration-300 ease-out', collapsed ? 'w-0 opacity-0' : 'w-[268px] opacity-100')}
      aria-hidden={collapsed}
      inert={collapsed}
    >
      <div className="flex w-[268px] flex-1 flex-col overflow-hidden">
        <div className="drag flex h-11 shrink-0 items-center gap-2 pr-2 pl-4">
          <VersionMenu />
          <span className="flex-1 text-[16px] font-semibold tracking-[-0.04em]">Ensemble</span>
          <span className="flex" data-steps-back>
          <IconButton label="Search" kbd="Ctrl K" onClick={() => setModal({ kind: 'palette' })}>
            <Search className="size-[15px]" />
          </IconButton>
          <IconButton label="Hide sidebar" kbd="Ctrl B" onClick={() => void api.updateSettings({ sidebarCollapsed: true })}>
            <PanelLeft className="size-[15px]" />
          </IconButton>
          </span>
        </div>

        <div className="px-2 pt-1 pb-2.5">
          <button
            onClick={() => newChat()}
            className="new-chat no-drag flex h-9 w-full items-center gap-2.5 rounded-[10px] bg-glass px-3 text-[13px] font-medium shadow-card transition-all duration-150 hover:bg-surface active:scale-[0.99]"
          >
            <SquarePen className="size-[15px] text-ink-2" />
            <span className="flex-1 text-left">New chat</span>
            <span data-steps-back><Kbd className="bg-transparent">Ctrl N</Kbd></span>
          </button>
          <HomeRow />
          <Place icon={BookOpen} label={PLACES.memory} on={view === 'memory'} onClick={() => setView('memory')} data-place="memory" className="mt-0.5" />
          <UpdateCard />
          <UpdatedNotice />
          <StorageNotice />
          <CopiesNotice />
          <BrowserInvite />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-2">
          <ChatList />
        </div>

        <div className="shrink-0">
          {/* The accounts step back while they work. Settings is one of the four places, and stays where it is looked for. */}
          <div className="border-t border-line" data-steps-back><TeamDock /></div>
          <div className="px-2 pt-1 pb-2" data-sidebar-foot>
            <Tip label="Settings" kbd="Ctrl ," side="top">
              <Place icon={Settings2} label={PLACES.settings} onClick={() => setModal({ kind: 'settings' })} data-place="settings" />
            </Tip>
          </div>
        </div>
      </div>
    </aside>
  )
}
