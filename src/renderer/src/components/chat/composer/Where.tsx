import { useEffect } from 'react'
import { ChevronDown, FolderOpen, FolderSymlink, GitBranch, MessageCircleQuestion, ShieldCheck } from 'lucide-react'
import type { PermissionLevel } from '@shared/types'
import { openTurn } from '@shared/side'
import { useStore } from '@/store'
import { api, cn, folderLabel, permissionHint, PERMISSIONS, tildify } from '@/lib/util'
import { FolderPicker } from '../../home/FolderPicker'
import { Menu, MenuItem, MenuLabel } from '../../ui'
import { loadSide, openSide, useSide } from '../../side/thread'

/** Each level as part of one sentence: "northwind-shop · Asks if risky". */
const SAYS: Record<PermissionLevel, string> = { ask: 'Asks first', edits: 'Edits freely', auto: 'Asks if risky', full: 'Full access' }

/** How much the team may do on its own: in the open chat, or on the start page for the chats to come. */
function Permission() {
  const chat = useStore((s) => s.chats.find((c) => c.id === s.chatId))
  const usual = useStore((s) => s.settings.defaultPermission)
  const run = useStore((s) => s.run)
  const operator = useStore((s) => s.accounts.some((a) => a.provider === 'operator'))
  const now = chat?.permission || usual
  const set = (p: PermissionLevel): void => void (chat ? run(api.updateChat(chat.id, { permission: p })) : run(api.updateSettings({ defaultPermission: p })))
  return (
    <Menu
      width={300}
      trigger={
        <button type="button" data-permission={now} aria-label={`How much the team can do on its own: ${SAYS[now]}`} className={cn('lp-quiet shrink-0', now === 'full' && 'text-warn')}>
          <ShieldCheck className="size-3.5" strokeWidth={1.8} />
          {SAYS[now]}
          <ChevronDown aria-hidden className="size-3 text-ink-4" />
        </button>
      }
    >
      <MenuLabel>{chat ? 'How much the team can do on its own in this chat' : 'How much the team can do on its own, in every new chat'}</MenuLabel>
      {PERMISSIONS.map((p) => (
        <MenuItem key={p.value} checked={p.value === now} hint={permissionHint(p, operator)} onSelect={() => set(p.value)}>
          {p.label}
        </MenuItem>
      ))}
    </Menu>
  )
}

/** The folder an open chat works in. */
function ChatFolder({ chatId, cwd }: { chatId: string; cwd: string }) {
  const home = useStore((s) => s.env.home)
  const branch = useStore((s) => s.changes[chatId]?.branch)
  const run = useStore((s) => s.run)
  const name = folderLabel(cwd, home)
  return (
    <Menu
      width={270}
      trigger={
        <button type="button" data-folder aria-label={`Working folder, ${name}`} title={tildify(cwd, home)} className="lp-quiet">
          <FolderOpen className="size-3.5" strokeWidth={1.8} />
          <span className="truncate">{name}</span>
          <ChevronDown aria-hidden className="size-3 text-ink-4" />
        </button>
      }
    >
      <MenuLabel>{tildify(cwd, home)}</MenuLabel>
      {branch && <MenuItem icon={<GitBranch className="size-3.5" />} disabled>On branch {branch}</MenuItem>}
      <MenuItem icon={<FolderOpen className="size-3.5" />} onSelect={() => void api.openPath(cwd)}>Open in File Explorer</MenuItem>
      <MenuItem
        icon={<FolderSymlink className="size-3.5" />}
        hint="The team starts fresh in the new folder."
        onSelect={() => void api.pickFolder().then((p) => (p ? run(api.updateChat(chatId, { cwd: p })) : null))}
      >
        Work in a different folder…
      </MenuItem>
    </Menu>
  )
}

/** What was asked on the side of this chat, kept in reach: nothing until there is something. */
function SideNote({ chatId }: { chatId: string }) {
  const count = useSide((s) => s.threads[chatId]?.length || 0)
  const busy = useSide((s) => !!s.threads[chatId]?.some(openTurn))
  const last = useSide((s) => s.threads[chatId]?.findLast((t) => !openTurn(t))?.id)
  const seen = useSide((s) => s.seen[chatId])
  const open = useSide((s) => s.open === chatId)
  useEffect(() => void loadSide(chatId), [chatId])
  if (!count || open) return null
  // What was there when the chat was opened is not news.
  const news = !busy && !!last && seen !== undefined && last !== seen
  return (
    <button type="button" data-side-note={busy ? 'busy' : news ? 'new' : 'kept'} onClick={() => openSide(chatId)} className="lp-quiet ml-auto shrink-0 animate-fade-in">
      <MessageCircleQuestion className={cn('size-3.5', news && 'text-link')} strokeWidth={1.8} />
      {busy ? 'Answering on the side' : news ? <b>Your answer on the side</b> : `${count} asked on the side`}
    </button>
  )
}

/** "You decide" is on, however that came about, and one press takes it back. */
function Decides({ chatId }: { chatId: string }) {
  const on = useStore((s) => !!s.chats.find((c) => c.id === chatId)?.youDecide)
  const asks = useStore((s) => s.chats.find((c) => c.id === chatId)?.permission === 'ask')
  const run = useStore((s) => s.run)
  if (!on) return null
  return (
    <span role="status" data-decides className="flex min-w-0 shrink-[0.2] animate-fade-in items-center pl-2 text-[12.5px] text-ink-3" title="No questions in this chat. The team chooses, and lists what it chose.">
      {/* Without room for all of it, the second part goes to a line nobody sees, rather than being cut in the middle. */}
      <span className="flex h-[18px] min-w-0 flex-wrap overflow-hidden leading-[18px] whitespace-nowrap">
        <span className="font-medium text-ink-2">You decide</span>
        <span className="whitespace-pre"> is on{asks && ', but with this access every change waits for you'}</span>
      </span>
      <button type="button" className="lp-quiet shrink-0 !px-1.5 underline decoration-line-2 underline-offset-[3px]" onClick={() => void run(api.setYouDecide(chatId, false))}>Turn off</button>
    </span>
  )
}

/** The quiet line under the message box: where the work happens, and what it may do there without asking. */
export function WhereLine() {
  const chatId = useStore((s) => s.chatId)
  const cwd = useStore((s) => s.chats.find((c) => c.id === s.chatId)?.cwd)
  return (
    <div className="flex min-w-0 flex-1 items-center gap-0.5" data-where>
      {chatId && cwd ? <ChatFolder chatId={chatId} cwd={cwd} /> : <FolderPicker />}
      <Permission />
      {chatId && <Decides chatId={chatId} />}
      {chatId && <SideNote chatId={chatId} />}
    </div>
  )
}
