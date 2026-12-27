// The inbox: the way to the one list of what needs the person (it stands on the start page, home/Home.tsx NeedsPart; the
// number is the same everywhere: home/needs.ts), then replies nobody has read, then what the watches found, then watches
// that keep failing. Each says what it is in a line or two; nothing about machinery.
import { memo, useEffect, useState } from 'react'
import { AlertTriangle, ArrowUpRight, CheckCheck, ChevronRight, Inbox as InboxIcon } from 'lucide-react'
import type { InboxItem, Watch } from '@shared/watches'
import { useStore } from '@/store'
import { api, cn, relative } from '@/lib/util'
import { goWant } from '@/lib/goto'
import { needCount } from '@/lib/travel'
import { useNeeds, useReady } from '../home/needs'
import { NeedsLine, NeedsYouRow, wantKey } from '../NeedsYou'
import { Button } from '../ui'
import { AskRow, DoneButton, Meta, type AskActs } from './AskRow'
import { groupInbox, tooLate } from './words'
import { confirmWatch, openWatchEditor, useWatches, watchApi } from './state'
import { plain } from '../auto/plain'

function Group({ title, count, hint, name, children }: { title: string; count: number; hint?: string; /** For the checks: which part of the page this is. */ name?: string; children: React.ReactNode }) {
  if (!count) return null
  return (
    <section className="mb-7" aria-label={title} data-inbox-part={name} data-count={count}>
      <h2 className="mb-2 flex items-baseline gap-2 text-[12px] font-semibold text-ink-2">
        {title}
        <span className="tabular font-normal text-ink-4">{count}</span>
        {hint && <span className="ml-auto text-[11.5px] font-normal text-ink-4">{hint}</span>}
      </h2>
      <ul className="divide-y divide-line overflow-hidden rounded-[12px] bg-surface shadow-card">{children}</ul>
    </section>
  )
}

/** Opens what an item is about: the request in its chat, its chat, otherwise the watch that made it. */
function openerOf(item: InboxItem, watch?: Watch): (() => void) | null {
  if (item.approval) return () => openRequest(item)
  const { openChat, setView } = useStore.getState()
  if (item.chatId) return () => void openChat(item.chatId as string).then(() => setView('chat'))
  if (watch?.trigger.kind === 'url') return () => void api.openExternal(watch.trigger.kind === 'url' ? watch.trigger.url : '')
  if (watch?.trigger.kind === 'github') return () => void api.openExternal(`https://github.com/${watch.trigger.kind === 'github' ? watch.trigger.repo : ''}`)
  return null
}

/** Opens the request in its chat, on whoever asks, with its card in view. */
function openRequest(item: InboxItem): void {
  const chatId = item.approval!.chatId
  const itemId = item.ref?.startsWith('perm:') ? item.ref.slice(5) : undefined
  const asks = Object.values(useStore.getState().agents).find((a) => a.chatId === chatId && !!itemId && a.pendingItemId === itemId)
  goWant({ kind: 'chat', chatId, why: 'ok', ...(asks ? { accountId: asks.accountId } : {}), ...(itemId ? { itemId } : {}) })
}

const done = (id: string): Promise<unknown> => watchApi.mark(id, { read: true, done: true })
const ACTS: AskActs = { openerOf, done, confirm: confirmWatch, change: openWatchEditor }

const Found = memo(function Found({ item, watch }: { item: InboxItem; watch?: Watch }) {
  const open = openerOf(item, watch)
  const read = (): void => {
    if (!item.read) void watchApi.mark(item.id, { read: true })
  }
  return (
    <li className="group/f flex gap-3 px-4 py-3" onClick={read} onFocus={read}>
      <span className="mt-[7px] flex size-2 shrink-0 items-center justify-center" aria-hidden>
        <span className={cn('size-2 rounded-full transition-colors', item.read ? 'bg-transparent' : 'bg-link')} />
      </span>
      <div className="min-w-0 flex-1">
        <div className={cn('text-[13.5px] leading-snug text-ink', !item.read && 'font-semibold')}>
          {item.title}
          {!item.read && <span className="sr-only"> (new)</span>}
        </div>
        {item.body && <p className="m-0 mt-0.5 line-clamp-2 text-[12.5px] leading-snug text-ink-2 select-text">{plain(item.body)}</p>}
        <Meta parts={[watch?.name, relative(item.at)]} />
      </div>
      <div className="flex shrink-0 items-start gap-1">
        {open && (
          <Button size="sm" variant="secondary" onClick={open}>
            Open <ArrowUpRight className="size-3.5" />
          </Button>
        )}
        <DoneButton onClick={() => void done(item.id)} />
      </div>
    </li>
  )
})

const Failed = memo(function Failed({ item, watch }: { item: InboxItem; watch?: Watch }) {
  return (
    <li className="flex gap-3 px-4 py-2.5">
      <AlertTriangle className="mt-[2px] size-3.5 shrink-0 text-ink-3" strokeWidth={1.9} aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="text-[12.5px] leading-snug text-ink-2">{item.title}</div>
        {item.body && <p className="m-0 mt-0.5 line-clamp-2 text-[12px] leading-snug text-ink-3 select-text">{plain(item.body)}</p>}
        <Meta parts={[relative(item.at)]} />
      </div>
      <div className="flex shrink-0 items-start gap-1">
        {watch && (
          <Button size="sm" variant="ghost" onClick={() => openWatchEditor(watch)}>
            Check the watch
          </Button>
        )}
        <DoneButton onClick={() => void done(item.id)} />
      </div>
    </li>
  )
})

/** One question of the Inbox, answered wherever the one list stands. Its time to answer runs on by itself. */
export function InboxAsk({ item }: { item: InboxItem }) {
  const watch = useWatches((s) => (item.watchId ? s.watches?.find((w) => w.id === item.watchId) : undefined))
  const chat = useStore((s) => s.chats.find((c) => c.id === (item.approval?.chatId || item.chatId))?.title)
  const [now, setNow] = useState(() => Date.now())
  const runs = !!item.approval?.expiresAt
  useEffect(() => {
    if (!runs) return
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [runs])
  return <AskRow item={item} chat={chat} watch={watch} now={now} acts={ACTS} />
}

export function InboxList({ now }: { now: number }) {
  const items = useWatches((s) => s.inbox)
  const watches = useWatches((s) => s.watches)
  const needs = useNeeds()
  const ready = useReady()
  const chats = useStore((s) => s.chats)
  const nameOf = (i: InboxItem): string | undefined => chats.find((c) => c.id === (i.approval?.chatId || i.chatId))?.title
  const [showDone, setShowDone] = useState(false)
  const byId = new Map((watches || []).map((w) => [w.id, w]))
  const g = groupInbox(items || [])
  const late = tooLate(items || [])
  const count = needCount(needs)
  const open = count + ready.length + late.length + g.found.length + g.failed.length
  if (!open) {
    // The list of what the watches found is still on its way: nothing is said before it is known.
    if (!items) return null
    return (
      <div className="mx-auto mt-16 max-w-[400px] text-center" data-inbox-empty>
        <span className="mx-auto mb-4 flex size-11 items-center justify-center rounded-[14px] bg-surface-2 text-ink-3 shadow-card">
          <InboxIcon className="size-5" strokeWidth={1.7} />
        </span>
        <div className="text-[15px] font-semibold text-ink">Nothing needs you</div>
        <p className="m-0 mt-1.5 text-[13px] leading-relaxed text-ink-2">
          What your watches find and replies you have not read show up here. What needs you stands on the start page.
        </p>
        {g.done.length > 0 && <p className="m-0 mt-3 text-[12px] text-ink-3">{g.done.length} done</p>}
      </div>
    )
  }
  return (
    <div>
      {count > 0 && <div className="mb-7"><NeedsLine count={count} /></div>}
      <Group title="Ready to read" name="ready" count={ready.length}>
        {ready.map((w) => (
          <li key={wantKey(w)} className="px-1.5 py-1"><NeedsYouRow want={w} dense /></li>
        ))}
      </Group>
      <Group title="Found for you" name="found" count={g.found.length} hint={g.found.some((i) => !i.read) ? `${g.found.filter((i) => !i.read).length} new` : undefined}>
        {g.found.map((i) => (
          <Found key={i.id} item={i} watch={i.watchId ? byId.get(i.watchId) : undefined} />
        ))}
      </Group>
      <Group title="Watches that could not look" count={g.failed.length}>
        {g.failed.map((i) => (
          <Failed key={i.id} item={i} watch={i.watchId ? byId.get(i.watchId) : undefined} />
        ))}
      </Group>
      <Group title="Too late to answer" count={late.length}>
        {late.map((i) => (
          <li key={i.id}><AskRow item={i} chat={nameOf(i)} watch={i.watchId ? byId.get(i.watchId) : undefined} now={now} acts={ACTS} /></li>
        ))}
      </Group>
      {g.done.length > 0 && (
        <button onClick={() => setShowDone((v) => !v)} aria-expanded={showDone} className="flex h-7 items-center gap-1.5 rounded-[8px] px-1.5 text-[12px] text-ink-3 hover:bg-hover hover:text-ink">
          <ChevronRight className={cn('size-3.5 transition-transform', showDone && 'rotate-90')} />
          Done <span className="tabular text-ink-4">{g.done.length}</span>
        </button>
      )}
      {showDone && (
        <ul className="mt-1 divide-y divide-line rounded-[12px] bg-surface-2 shadow-[inset_0_0_0_1px_var(--line)]">
          {g.done.slice(0, 30).map((i) => (
            <li key={i.id} className="flex items-center gap-2.5 px-4 py-2 text-[12.5px] text-ink-3">
              <CheckCheck className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{i.title}</span>
              <span className="shrink-0 text-[11.5px] text-ink-4">{relative(i.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Marks everything open as done, apart from approvals, which need an answer. */
export async function markAllDone(items: InboxItem[]): Promise<void> {
  for (const i of items) if (!i.done && !(i.kind === 'needs-you' && (i.approval || i.confirmWatch))) await watchApi.mark(i.id, { read: true, done: true })
}
