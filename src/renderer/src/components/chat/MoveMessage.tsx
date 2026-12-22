// "Move to another chat": the way out when a message went to the wrong one. The offer beside a message just sent,
// the picker, and the small note that stays where the message was. The rules and the words are in src/shared/move.ts.
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, CornerUpRight, FileText, Search, SquarePen } from 'lucide-react'
import type { Item } from '@shared/types'
import { canMove, movePlaces, moveWill, movedWork, plainFiles, stillOnIt, MOVE_SHOWN_MS } from '@shared/move'
import { agentKey, isBusy, useStore } from '@/store'
import { api, cn, errorText, folderLabel, relative } from '@/lib/util'
import { Button, IconButton, Modal } from '../ui'
import { NO_EXTRAS } from './composer/extras'
import { drafts, hasBox, newSlot } from './drafts'

type UserItem = Extract<Item, { kind: 'user' }>
const NO_TASKS: never[] = []

/** Whether its reader is at work on this message, or on what it set off. */
const onIt = (s: ReturnType<typeof useStore.getState>, item: UserItem, chatId: string, accountId: string): boolean => {
  const k = agentKey(chatId, accountId)
  return stillOnIt(item, s.items[k] || NO_TASKS, isBusy(s.agents[k]), s.tasks[chatId] || NO_TASKS, accountId, s.chats.find((c) => c.id === chatId) || {})
}

/** Whether this message can still be moved, kept current while its work goes on. */
export function useCanMove(item: UserItem, chatId?: string, accountId?: string): boolean {
  return useStore((s) => {
    if (!chatId || !accountId || s.chats.length === 0) return false
    const k = agentKey(chatId, accountId)
    const busy = onIt(s, item, chatId, accountId) || movedWork(s.tasks[chatId] || NO_TASKS, [accountId], item.ts).length > 0
    return canMove(item, s.items[k] || NO_TASKS, busy, Date.now())
  })
}

/** Beside the bubble. For the first minute it stands there by itself; after that it comes with the other actions. */
export function MoveButton({ item, chatId, accountId }: { item: UserItem; chatId: string; accountId: string }) {
  const setModal = useStore((s) => s.setModal)
  return (
    <IconButton label="Wrong chat? Move it" side="top" data-move onClick={() => setModal({ kind: 'move', chatId, accountId, itemId: item.id })} className="size-6 rounded-[7px] text-ink-3">
      <CornerUpRight className="size-3.5" />
    </IconButton>
  )
}

export function MoveHint({ item, chatId, accountId }: { item: UserItem; chatId: string; accountId: string }) {
  const setModal = useStore((s) => s.setModal)
  const left = item.ts + MOVE_SHOWN_MS - Date.now()
  const [fresh, setFresh] = useState(left > 0)
  useEffect(() => {
    if (left <= 0) return
    const t = setTimeout(() => setFresh(false), left)
    return () => clearTimeout(t)
    // Counted from when it was sent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.ts])
  if (!fresh) return null
  // Beside the bubble and out of the flow: it goes away without anything moving, and gives way to the actions on hover.
  return (
    <button
      type="button"
      data-move-hint
      onClick={() => setModal({ kind: 'move', chatId, accountId, itemId: item.id })}
      className="absolute right-full bottom-1.5 mr-2.5 animate-fade-in rounded-[6px] text-[12px] whitespace-nowrap text-ink-3 outline-none transition-opacity [animation-delay:.6s] group-hover/u:pointer-events-none group-hover/u:opacity-0 hover:text-ink hover:underline focus-visible:text-ink focus-visible:shadow-[0_0_0_2px_var(--link)]"
    >
      Wrong chat?
    </button>
  )
}

/** Where a moved message stood: its first words, where it went, and what became of the work. */
export function MovedRow({ item }: { item: UserItem }) {
  const moved = item.moved!
  const there = useStore((s) => (moved.chatId ? s.chats.find((c) => c.id === moved.chatId) : undefined))
  const openChat = useStore((s) => s.openChat)
  const [open, setOpen] = useState(false)
  const long = item.text.length > 160 || item.text.split('\n').length > 2
  return (
    <div className="flex animate-rise flex-col items-end py-2" data-moved>
      {item.text && (
        <div className="max-w-[82%] rounded-[18px] rounded-br-[6px] px-4 py-2.5 text-[13.5px] leading-[1.5] text-ink-3 shadow-[inset_0_0_0_1px_var(--line)]">
          <div className={cn('selectable whitespace-pre-wrap [overflow-wrap:anywhere]', long && !open && 'line-clamp-2')}>{item.text}</div>
          {long && (
            <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="mt-1 text-[12px] font-medium text-ink-3 hover:text-ink">
              {open ? 'Show less' : 'Show all of it'}
            </button>
          )}
        </div>
      )}
      <p className="mt-1.5 max-w-[82%] text-right text-[12.5px] leading-snug text-ink-2">
        <CornerUpRight aria-hidden className="mr-1.5 inline size-3.5 align-[-2px] text-ink-3" />
        Moved to{' '}
        {there ? (
          <button type="button" onClick={() => void openChat(there.id)} className="rounded-[4px] font-medium text-link outline-none hover:underline focus-visible:shadow-[0_0_0_2px_var(--link)]">
            {there.title}
          </button>
        ) : (
          <span className="font-medium">{moved.chatId ? moved.title : 'a new chat'}</span>
        )}
        . {moved.note}
      </p>
    </div>
  )
}

/** Puts a moved message in a chat's box, unsent. A draft already there keeps the box; the message waits just above it. */
export function placeDraft(slot: string, text: string, files: UserItem['attachments'], cwd?: string | null): 'box' | 'beside' {
  const attachments = plainFiles(files)
  const had = drafts.get(slot)
  const beside = hasBox(had)
  if (beside) drafts.setAside(slot, { text, attachments, extras: NO_EXTRAS, why: 'moved' }, cwd)
  else drafts.set(slot, { text, attachments, extras: NO_EXTRAS, undo: null, ...(cwd ? { cwd } : {}) })
  drafts.save(true)
  return beside ? 'beside' : 'box'
}

const NEW = 'new'

export function MoveDialog() {
  const modal = useStore((s) => (s.modal?.kind === 'move' ? s.modal : null))
  return modal ? <Picker key={modal.itemId} {...modal} /> : null
}

function Picker({ chatId, accountId, itemId }: { chatId: string; accountId: string; itemId: string }) {
  const k = agentKey(chatId, accountId)
  const item = useStore((s) => s.items[k]?.find((i): i is UserItem => i.id === itemId && i.kind === 'user'))
  const chats = useStore((s) => s.chats)
  const chat = chats.find((c) => c.id === chatId)
  const name = useStore((s) => s.members[accountId]?.name) || 'The agent'
  const busy = useStore((s) => !!item && onIt(s, item, chatId, accountId))
  const tasks = useStore((s) => movedWork(s.tasks[chatId] || NO_TASKS, [accountId], item?.ts ?? Infinity).length)
  const { home, platform } = useStore((s) => s.env)
  const setModal = useStore((s) => s.setModal)
  const toast = useStore((s) => s.toast)
  const [query, setQuery] = useState('')
  const [pick, setPick] = useState<string | null>(null)
  const [going, setGoing] = useState(false)
  const [changed, setChanged] = useState(0)
  const search = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const places = useMemo(() => movePlaces(chats, chatId, item?.text || '', query).slice(0, 60), [chats, chatId, item?.text, query])
  const ids = useMemo(() => [...places.map((p) => p.chat.id), NEW], [places])
  const chosen = pick && ids.includes(pick) ? pick : ids[0]

  useEffect(() => {
    const t = setTimeout(() => search.current?.focus(), 30)
    return () => clearTimeout(t)
  }, [])
  // How much of the work is done already, from the record: said before anything is stopped.
  useEffect(() => {
    if (!item || item.queued || item.unsent) return
    let gone = false
    void api.evidence(chatId, { kind: 'since', from: item.ts }).then((e) => !gone && setChanged(e.changed.length), () => undefined)
    return () => {
      gone = true
    }
  }, [chatId, item])
  useEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [chosen])

  if (!item || !chat) return null
  const waiting = !!(item.queued || item.unsent)
  const stops = !waiting && !item.steered && (busy || tasks > 0)
  const target = chosen === NEW ? null : chats.find((c) => c.id === chosen)
  const label = target ? `“${target.title.length > 34 ? `${target.title.slice(0, 33)}…` : target.title}”` : 'a new chat'
  const approvals = item.attachments?.some((a) => a.nativeVideoFor || a.nativeAudioFor)

  const go = async (): Promise<void> => {
    if (going) return
    setGoing(true)
    try {
      const got = await api.moveMessage(chatId, accountId, itemId, target?.id ?? null)
      const put = placeDraft(target ? target.id : newSlot(chat.cwd, platform === 'win32'), got.text, got.files, target ? null : chat.cwd)
      const s = useStore.getState()
      s.setModal(null)
      if (target) await s.openChat(target.id)
      else s.openDraft(chat.cwd)
      const now = useStore.getState()
      if (target && now.view !== 'chat') now.setView('chat')
      toast(
        [
          put === 'box' ? 'It is in the message box here, unsent.' : 'You already had a draft here, so it is untouched. The moved message waits just above the box, unsent.',
          approvals ? 'Approvals for its video or sound stay behind: give them again here.' : '',
          got.missing.length ? `${got.missing.length === 1 ? `${got.missing[0]} is` : `${got.missing.length} files are`} no longer on this computer.` : '',
        ].filter(Boolean).join(' '),
        approvals || got.missing.length ? 'warn' : 'info',
      )
    } catch (e) {
      toast(errorText(e), 'error')
      setGoing(false)
    }
  }
  const onKey = (e: React.KeyboardEvent): void => {
    const at = ids.indexOf(chosen)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setPick(ids[(at + (e.key === 'ArrowDown' ? 1 : -1) + ids.length) % ids.length])
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault()
      void go()
    }
  }
  const row = 'flex w-full items-center gap-3 rounded-[10px] px-3 py-2 text-left'
  const files = item.attachments?.length || 0

  return (
    <Modal open onClose={() => !going && setModal(null)} title="Move to another chat" description="It becomes a draft there. Nothing is sent until you send it." width={560}>
      <div className="flex min-h-0 flex-col px-6 pt-3 pb-5" data-move-dialog>
        <blockquote className="rounded-[12px] bg-surface-2 px-3.5 py-2.5 text-[13px] leading-snug text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]">
          <span className="line-clamp-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{item.text.trim() || 'No words, only files'}</span>
          {files > 0 && (
            <span className="mt-1.5 flex items-center gap-1.5 text-[12px] text-ink-3">
              <FileText className="size-3.5 shrink-0" /> <span className="truncate">{files === 1 ? item.attachments![0].name : `${files} files go along`}</span>
            </span>
          )}
        </blockquote>
        <label className="relative mt-3 flex h-9 items-center">
          <Search aria-hidden className="pointer-events-none absolute left-3 size-3.5 text-ink-4" />
          <input
            ref={search}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setPick(null)
            }}
            onKeyDown={onKey}
            role="combobox"
            aria-expanded
            aria-controls="move-places"
            aria-activedescendant={`move-${chosen}`}
            aria-label="Find the chat it belongs in"
            placeholder="Find the chat it belongs in"
            className="selectable h-9 w-full rounded-[10px] bg-surface pr-3 pl-9 text-[13px] shadow-[inset_0_0_0_1px_var(--line-2)] outline-none placeholder:text-ink-4 focus:shadow-[inset_0_0_0_1.5px_var(--link)]"
          />
        </label>
        <ul ref={list} id="move-places" role="listbox" aria-label="Chats" className="-mx-2 mt-2 max-h-[min(300px,38vh)] min-h-0 overflow-y-auto">
          {places.map(({ chat: c, named }) => (
            <li key={c.id} id={`move-${c.id}`} role="option" aria-selected={chosen === c.id} data-place onClick={() => setPick(c.id)} onDoubleClick={() => void go()} className={cn(row, 'cursor-default', chosen === c.id ? 'bg-active' : 'hover:bg-hover')}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-medium">{c.title}</span>
                <span className="block truncate text-[12px] text-ink-3">
                  {folderLabel(c.cwd, home)}
                  {named.length > 0 && <span className="text-ink-2"> · your message says “{named.slice(0, 2).join('”, “')}”</span>}
                </span>
              </span>
              <span className="tabular shrink-0 text-[12px] text-ink-3">{hasBox(drafts.get(c.id)) ? 'has a draft' : relative(c.updatedAt)}</span>
            </li>
          ))}
          <li id={`move-${NEW}`} role="option" aria-selected={chosen === NEW} data-place onClick={() => setPick(NEW)} onDoubleClick={() => void go()} className={cn(row, 'cursor-default', chosen === NEW ? 'bg-active' : 'hover:bg-hover')}>
            <SquarePen aria-hidden className="size-4 shrink-0 text-ink-3" />
            <span className="min-w-0 flex-1">
              <span className="block text-[13.5px] font-medium">A new chat</span>
              <span className="block truncate text-[12px] text-ink-3">in {folderLabel(chat.cwd, home)}, until you pick another folder there</span>
            </span>
          </li>
        </ul>
        <p className="mt-3 text-[12.5px] leading-snug text-ink-2" data-move-will>{moveWill({ name, waiting, joined: !!item.steered, busy, tasks, changed })}</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" disabled={going} onClick={() => setModal(null)}>Cancel</Button>
          <Button variant="primary" disabled={going} onClick={() => void go()}>
            <span className="max-w-[320px] truncate">{going ? 'Moving…' : stops ? `Stop here and move to ${label}` : `Move to ${label}`}</span> <ArrowRight className="size-3.5" />
          </Button>
        </div>
      </div>
    </Modal>
  )
}
