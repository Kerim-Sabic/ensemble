import { ArrowRight, ArrowUpFromLine, ArrowUpRight, GitMerge, Inbox, MessageCircleQuestion, MessageSquareText, RotateCcw, ShieldQuestion, Target, TriangleAlert } from 'lucide-react'
import { useStore } from '@/store'
import { cn, folderLabel, relative } from '@/lib/util'
import { goWant, openNeeds } from '@/lib/goto'
import { needWords, outWords, wantDetail, type Want, type WantWhy } from '@/lib/travel'

const ICON: Record<WantWhy | 'inbox', typeof Inbox> = {
  ok: ShieldQuestion,
  asked: Inbox,
  goal: Target,
  resume: RotateCcw,
  failed: TriangleAlert,
  review: GitMerge,
  reply: MessageSquareText,
  inbox: Inbox,
}

/** A stable key for a want, for lists and for tests. */
export const wantKey = (w: Want): string => (w.kind === 'inbox' ? w.of || 'inbox' : `${w.chatId}:${w.why}`)

/**
 * One place where the user is wanted, as a row: the chat and its project, what is asked of them, and the step it
 * leads to. One click opens the chat on the teammate concerned with the row in question in view. It never answers,
 * retries or sends anything. `named`: the question itself stands right below, so the row only says which chat it is.
 */
export function NeedsYouRow({ want, dense, named }: { want: Want; dense?: boolean; named?: boolean }) {
  const chat = useStore((s) => (want.kind === 'chat' ? s.chats.find((c) => c.id === want.chatId) : undefined))
  const who = useStore((s) => (want.kind === 'chat' && want.accountId ? s.members[want.accountId]?.name : undefined))
  const folder = useStore((s) => (chat?.folderId ? s.folders.find((f) => f.id === chat.folderId)?.name : undefined))
  const home = useStore((s) => s.env.home)
  if (want.kind === 'chat' && !chat) return null
  const d = wantDetail(want, who)
  // A question is not a permission: the one is answered, the other allowed.
  const question = want.kind === 'chat' && want.why === 'ok' && !!want.text?.startsWith('Waiting for your answer')
  const out = want.kind === 'inbox' && want.of === 'out'
  const Icon = out ? ArrowUpFromLine : question ? MessageCircleQuestion : ICON[want.kind === 'inbox' ? 'inbox' : want.why]
  const title = want.kind === 'inbox' ? (out ? outWords(want.count || 1) : 'Inbox') : chat!.title
  const project = chat ? [folder, folderLabel(chat.cwd, home)].filter(Boolean).join(' · ') : out ? '' : 'Across your watches'
  const at = want.kind === 'chat' && want.at ? relative(want.at) : ''
  return (
    <button
      type="button"
      data-want={wantKey(want)}
      onClick={() => goWant(want)}
      data-out-notice={out || undefined}
      aria-label={`${[title, project].filter(Boolean).join(', ')}. ${d.reason}. ${named ? 'Open' : d.action}.`}
      className={cn(
        'group/want grid w-full items-center gap-x-3 rounded-[10px] px-2.5 text-left transition-colors hover:bg-hover focus-visible:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--link)]',
        dense ? 'grid-cols-[16px_minmax(0,1fr)_auto] py-1.5' : 'grid-cols-[16px_minmax(0,1fr)_auto] py-2 @[760px]/needs:grid-cols-[16px_minmax(0,1fr)_72px_minmax(0,20%)_150px]',
      )}
    >
      <Icon aria-hidden className={cn('size-[15px] shrink-0', d.tone === 'warn' ? 'text-warn' : d.tone === 'bad' ? 'text-bad' : 'text-ink-3')} strokeWidth={1.9} />
      <span className="min-w-0">
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className="min-w-0 truncate text-[13px] font-medium text-ink">{title}</span>
          {/* Where it is, small and quiet beside the title, whenever the project column is not there to say it. */}
          <span data-project className={cn('max-w-[45%] shrink-0 truncate text-[11.5px] text-ink-4', !dense && '@[760px]/needs:hidden')}>{at && <span className="tabular">{at} · </span>}{project}</span>
        </span>
        {!named && <span className={cn('block truncate text-[12px]', d.tone === 'warn' ? 'text-warn' : d.tone === 'bad' ? 'text-bad' : 'text-ink-3')}>{d.reason}</span>}
      </span>
      {!dense && <span className="tabular hidden text-right text-[12px] text-ink-4 @[760px]/needs:block">{at}</span>}
      {!dense && <span className="hidden truncate text-[12px] text-ink-3 @[760px]/needs:block">{project}</span>}
      <span className="flex shrink-0 items-center justify-end gap-2 text-[12px]">
        <span data-want-step className="font-medium text-ink-2 group-hover/want:text-ink">{named ? 'Open' : d.action}</span>
        <ArrowUpRight aria-hidden className="size-3.5 text-ink-4 group-hover/want:text-ink-2" />
      </span>
    </button>
  )
}

/** Where the number of what needs the person has just been said: the way to the one list of it. */
export function NeedsLine({ count }: { count: number }) {
  if (!count) return null
  return (
    <button type="button" data-needs-line={count} onClick={openNeeds} className="group/line flex w-full items-center gap-3 rounded-[12px] bg-surface px-4 py-3 text-left text-[13px] text-ink-2 shadow-card transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--link)]">
      <ShieldQuestion aria-hidden className="size-4 shrink-0 text-warn" strokeWidth={1.9} />
      <span className="min-w-0 flex-1"><span className="font-medium text-ink">{needWords(count)}</span></span>
      <span className="flex shrink-0 items-center gap-1 text-[12.5px] font-medium text-ink">Show under Today <ArrowRight aria-hidden className="size-3.5" /></span>
    </button>
  )
}

/** A list of wants, the first `limit` of them, with a way to see the rest. */
export function NeedsYouList({ wants, limit, more, dense, className }: { wants: Want[]; limit?: number; more?: { label: string; onClick(): void }; dense?: boolean; className?: string }) {
  const shown = limit ? wants.slice(0, limit) : wants
  return (
    <div className={cn('@container/needs', className)}>
      <ul className="space-y-px" aria-label="Needs you">
        {shown.map((w) => (
          <li key={wantKey(w)}>
            <NeedsYouRow want={w} dense={dense} />
          </li>
        ))}
      </ul>
      {more && limit && wants.length > limit && (
        <button type="button" onClick={more.onClick} className="mt-1 ml-[34px] h-7 rounded-[7px] px-1.5 text-[12px] font-medium text-ink-3 hover:bg-hover hover:text-ink">
          {more.label}
        </button>
      )}
    </div>
  )
}
