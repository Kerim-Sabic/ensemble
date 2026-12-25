import { ArrowUpRight, GitMerge, Inbox, MessageCircleQuestion, MessageSquareText, RotateCcw, ShieldQuestion, Target, TriangleAlert } from 'lucide-react'
import { useStore } from '@/store'
import { cn, folderLabel, relative } from '@/lib/util'
import { goWant } from '@/lib/goto'
import { wantDetail, type Want, type WantWhy } from '@/lib/travel'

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
export const wantKey = (w: Want): string => (w.kind === 'inbox' ? 'inbox' : `${w.chatId}:${w.why}`)

/**
 * One place where the user is wanted, as a row: the chat and its project, what is asked of them, and the step it
 * leads to. One click opens the chat on the teammate concerned with the row in question in view. It never answers,
 * retries or sends anything.
 */
export function NeedsYouRow({ want, dense }: { want: Want; dense?: boolean }) {
  const chat = useStore((s) => (want.kind === 'chat' ? s.chats.find((c) => c.id === want.chatId) : undefined))
  const who = useStore((s) => (want.kind === 'chat' && want.accountId ? s.members[want.accountId]?.name : undefined))
  const folder = useStore((s) => (chat?.folderId ? s.folders.find((f) => f.id === chat.folderId)?.name : undefined))
  const home = useStore((s) => s.env.home)
  if (want.kind === 'chat' && !chat) return null
  const d = wantDetail(want, who)
  // A question is not a permission: the one is answered, the other allowed.
  const question = want.kind === 'chat' && want.why === 'ok' && !!want.text?.startsWith('Waiting for your answer')
  const Icon = question ? MessageCircleQuestion : ICON[want.kind === 'inbox' ? 'inbox' : want.why]
  const title = want.kind === 'inbox' ? 'Inbox' : chat!.title
  const project = chat ? [folder, folderLabel(chat.cwd, home)].filter(Boolean).join(' · ') : 'Across your watches'
  const at = want.kind === 'chat' && want.at ? relative(want.at) : ''
  return (
    <button
      type="button"
      data-want={wantKey(want)}
      onClick={() => goWant(want)}
      aria-label={`${title}, ${project}. ${d.reason}. ${d.action}.`}
      className={cn(
        'group/want grid w-full items-center gap-x-3 rounded-[10px] px-2.5 text-left transition-colors hover:bg-hover focus-visible:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--link)]',
        dense ? 'grid-cols-[16px_minmax(0,1fr)_auto] py-1.5' : 'grid-cols-[16px_minmax(0,1fr)_auto] py-2 @[760px]/needs:grid-cols-[16px_minmax(0,1fr)_minmax(0,22%)_176px]',
      )}
    >
      <Icon aria-hidden className={cn('size-[15px] shrink-0', d.tone === 'warn' ? 'text-warn' : d.tone === 'bad' ? 'text-bad' : 'text-ink-3')} strokeWidth={1.9} />
      <span className="min-w-0">
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className="min-w-0 truncate text-[13px] font-medium text-ink">{title}</span>
          {/* Where it is, small and quiet beside the title, whenever the project column is not there to say it. */}
          <span data-project className={cn('max-w-[45%] shrink-0 truncate text-[11.5px] text-ink-4', !dense && '@[760px]/needs:hidden')}>{project}</span>
        </span>
        <span className={cn('block truncate text-[12px]', d.tone === 'warn' ? 'text-warn' : d.tone === 'bad' ? 'text-bad' : 'text-ink-3')}>{d.reason}</span>
      </span>
      {!dense && <span className="hidden truncate text-[12px] text-ink-3 @[760px]/needs:block">{project}</span>}
      <span className="flex shrink-0 items-center justify-end gap-2 text-[12px]">
        {at && <span className="tabular text-ink-4">{at}</span>}
        <span className="font-medium text-ink-2 group-hover/want:text-ink">{d.action}</span>
        <ArrowUpRight aria-hidden className="size-3.5 text-ink-4 group-hover/want:text-ink-2" />
      </span>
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
