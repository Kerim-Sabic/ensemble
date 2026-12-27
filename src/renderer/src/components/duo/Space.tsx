// The space two people work in, as one of them sees it: who is here and on what, what arrived to look
// at, what waits to be handed over, the list of work, messages and notes. Everything here is read from
// this computer's own copy; nothing the other person sent changes a file until it is taken.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronRight, Copy, CornerDownLeft, MoreHorizontal, Plus, Sparkles, TriangleAlert, UserPlus, WifiOff } from 'lucide-react'
import { DUO_LIMITS, clashWords, duoStateWords, namesOf, type DuoInfo, type DuoPart, type PieceView } from '@shared/duo'
import { useStore } from '@/store'
import { api, cn, relative } from '@/lib/util'
import { DiffTable, parseDiff } from '../Inspector'
import { Button, IconButton, Menu, MenuItem, Segmented, Spinner, Tip } from '../ui'
import { count, errorOf, field } from './parts'

type Tab = 'pieces' | 'work' | 'messages' | 'notes'
const over = (i: DuoInfo): boolean => i.state === 'removed' || i.state === 'ended' || i.state === 'left'
const ago = (at: number): string => (relative(at) === 'now' ? 'just now' : /^\d+[mhd]$/.test(relative(at)) ? `${relative(at)} ago` : relative(at))

/** One file of a piece, before and after. Read when it is opened. */
function FileDiff({ info, piece, file }: { info: DuoInfo; piece: PieceView; file: string }) {
  const [raw, setRaw] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void api.space('diff', info.chatId, piece.id, file).then(
      (d) => live && setRaw(d),
      () => live && setRaw(''),
    )
    return () => {
      live = false
    }
  }, [info.chatId, piece.id, file])
  const lines = useMemo(() => (raw ? parseDiff(raw) : []), [raw])
  if (raw === null)
    return (
      <div className="flex items-center gap-2 px-3 py-2 text-[12px] text-ink-3">
        <Spinner className="size-3" /> Reading…
      </div>
    )
  if (!lines.length) return <p className="px-3 py-2 text-[12px] text-ink-3">Nothing to show here: it is empty, a picture or another file that is not text.</p>
  return (
    <div className="max-h-[260px] overflow-auto bg-[var(--code-bg)]">
      <DiffTable lines={lines} />
    </div>
  )
}

/** Where a piece stands, in one sentence. */
function pieceWords(p: PieceView): string {
  const took = p.takenBy?.length ? `Taken by ${namesOf(p.takenBy)}` : ''
  switch (p.state) {
    case 'fits':
      return p.clashes?.length ? 'Your lead wrote a version that keeps both. Look at it, then take it.' : 'Fits with what you have.'
    case 'clash':
      return 'You both changed the same place. Nothing is lost: yours stays until you decide.'
    case 'here':
      return 'You have all of this already.'
    case 'taken':
      return 'Taken. It is in your files.'
    case 'declined':
      return 'Not taken.'
    case 'needs':
      return p.why || 'It stands on commits this computer does not have yet. Pull first.'
    case 'refused':
      return p.why || 'It cannot be taken.'
    case 'waiting':
      return 'Waiting to be sent.'
    default:
      return took || 'Handed over. Nobody has taken it yet.'
  }
}

function Piece({ info, p, act, busy }: { info: DuoInfo; p: PieceView; act(id: string, run: () => Promise<unknown>): void; busy: boolean }) {
  const fresh = !p.mine && (p.state === 'fits' || p.state === 'clash')
  const [open, setOpen] = useState(fresh)
  const [file, setFile] = useState<string | null>(null)
  const toast = useStore((s) => s.toast)
  const stuck = p.clashes?.filter((c) => !c.solved) || []
  const solvable = stuck.filter((c) => c.why !== 'hidden')
  const live = !over(info)
  return (
    <li className={cn('px-3.5 py-2.5', !fresh && 'text-ink-2')}>
      <button className="flex w-full items-baseline gap-2 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronRight className={cn('size-3 shrink-0 self-center text-ink-3 transition-transform', open && 'rotate-90')} />
        <span className={cn('min-w-0 flex-1 truncate text-[13px]', fresh ? 'font-semibold text-ink' : 'font-medium')}>{p.title}</span>
        <span className="shrink-0 text-[12px] text-ink-3">
          {p.mine ? 'You' : p.from}
          {p.agent ? `, ${p.agent}` : ''} · {ago(p.at)}
        </span>
      </button>
      <p className={cn('mt-0.5 pl-5 text-[12.5px] leading-snug', p.state === 'clash' || p.state === 'refused' ? 'text-warn' : 'text-ink-3')}>{pieceWords(p)}</p>
      {open && (
        <div className="mt-2 space-y-2 pl-5">
          {p.summary && <p className="selectable text-[12.5px] leading-relaxed whitespace-pre-wrap text-ink-2">{p.summary}</p>}
          {stuck.length > 0 && p.state === 'clash' && (
            <ul className="space-y-0.5 text-[12.5px] leading-snug text-ink">
              {stuck.slice(0, 6).map((c) => (
                <li key={c.file} className="break-words">
                  {clashWords(c, p.from)}
                </li>
              ))}
              {stuck.length > 6 && <li className="text-ink-3">and {stuck.length - 6} more</li>}
            </ul>
          )}
          <ul className="overflow-hidden rounded-[9px] shadow-[inset_0_0_0_1px_var(--line)]">
            {p.files.slice(0, 60).map((f) => (
              <li key={f.path} className="border-t border-line first:border-t-0">
                <button className="flex h-7 w-full items-center gap-2 px-2.5 text-left hover:bg-hover" aria-expanded={file === f.path} onClick={() => setFile(file === f.path ? null : f.path)}>
                  <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-ink-2">{f.path}</span>
                  <span className={cn('text-[11.5px]', f.how === 'gone' ? 'text-bad' : f.how === 'new' ? 'text-ok' : 'text-ink-3')}>{f.how === 'gone' ? 'deleted' : f.how}</span>
                </button>
                {file === f.path && <FileDiff info={info} piece={p} file={f.path} />}
              </li>
            ))}
            {p.files.length > 60 && <li className="px-2.5 py-1.5 text-[11.5px] text-ink-3">and {p.files.length - 60} more files</li>}
          </ul>
          {!!p.with?.length && fresh && <p className="text-[12px] text-ink-3">It stands on {namesOf(p.with.map((t) => `"${t}"`))}, which comes with it.</p>}
          {!!p.starts?.length && fresh && (
            <p className="flex gap-1.5 text-[12px] leading-snug text-ink-2">
              <TriangleAlert className="mt-0.5 size-3 shrink-0 text-warn" />
              <span className="min-w-0 break-words">Can start or steer something on your computer later: {p.starts.slice(0, 4).join(', ')}. Read it first.</span>
            </p>
          )}
          {live && fresh && (
            <div className="flex flex-wrap gap-2 pt-0.5">
              {p.state === 'fits' && (
                <Button size="sm" variant="primary" disabled={busy} onClick={() => act(p.id, async () => { const r = await api.space('take', info.chatId, p.id); toast(r.said, r.ok ? 'info' : 'warn') })}>
                  {busy ? <Spinner className="size-3" /> : <Check className="size-3.5" />}
                  Take it
                </Button>
              )}
              {p.state === 'clash' && solvable.length > 0 && (
                <Button size="sm" variant="primary" disabled={busy} onClick={() => act(p.id, async () => toast(await api.space('solve', info.chatId, p.id)))}>
                  <Sparkles className="size-3.5" />
                  Let my lead propose a version
                </Button>
              )}
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(p.id, () => api.space('decline', info.chatId, p.id))}>
                Not now
              </Button>
            </div>
          )}
          {live && !p.mine && p.state === 'declined' && (
            <Button size="sm" disabled={busy} onClick={() => act(p.id, async () => { const r = await api.space('take', info.chatId, p.id); toast(r.said, r.ok ? 'info' : 'warn') })}>
              Take it after all
            </Button>
          )}
        </div>
      )}
    </li>
  )
}

function Pieces({ info, act, busy }: { info: DuoInfo; act(id: string, run: () => Promise<unknown>): void; busy: string }) {
  const toast = useStore((s) => s.toast)
  const [title, setTitle] = useState('')
  const [handing, setHanding] = useState(false)
  const fresh = info.pieces.filter((p) => !p.mine && ['fits', 'clash', 'needs', 'refused'].includes(p.state))
  const rest = info.pieces.filter((p) => !fresh.includes(p))
  const hand = (): void =>
    act('hand', async () => {
      toast(await api.space('share', info.chatId, { title: title.trim() }))
      setTitle('')
      setHanding(false)
    })
  const kinds = info.leftOut
  return (
    <div className="space-y-3">
      {info.both.length > 0 && (
        <p className="flex gap-2 rounded-[11px] bg-warn-soft px-3.5 py-2.5 text-[12.5px] leading-snug text-ink">
          <TriangleAlert className="mt-px size-3.5 shrink-0 text-warn" />
          <span className="min-w-0 break-words">
            You and {namesOf([...new Set(info.both.flatMap((b) => b.names))])} are both changing {namesOf(info.both.slice(0, 3).map((b) => b.path))}
            {info.both.length > 3 ? ` and ${info.both.length - 3} more` : ''}. Agree on who goes first.
          </span>
        </p>
      )}
      {!over(info) && info.pending.length > 0 && (
        <div className="rounded-[11px] bg-surface px-3.5 py-2.5 shadow-card">
          <div className="flex items-center gap-3">
            <Tip label={info.pending.slice(0, 12).map((f) => f.path).join('\n')}>
              <span className="min-w-0 flex-1 text-[13px]">{count(info.pending.length, 'file')} changed here, not handed over</span>
            </Tip>
            {!handing && (
              <Button size="sm" onClick={() => setHanding(true)}>
                Hand over
              </Button>
            )}
          </div>
          {handing && (
            <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (title.trim()) hand() }}>
              <input autoFocus className={field} value={title} maxLength={120} placeholder="What is finished? For example: Pricing page" onChange={(e) => setTitle(e.target.value)} />
              <Button className="h-9" type="button" variant="ghost" onClick={() => setHanding(false)}>
                Cancel
              </Button>
              <Button className="h-9" variant="primary" disabled={!title.trim() || !!busy}>
                {busy === 'hand' ? <Spinner /> : null}
                Hand over
              </Button>
            </form>
          )}
          {kinds.length > 0 && (
            <p className="mt-1 truncate text-[12px] text-ink-3">
              Stays here: {kinds.slice(0, 3).map((k) => `${k.path} (${k.why === 'secret' ? 'looks like a key' : k.why === 'large' ? 'over 20 MB' : 'a link'})`).join(', ')}
              {kinds.length > 3 ? ` and ${kinds.length - 3} more` : ''}
            </p>
          )}
        </div>
      )}
      {info.pieces.length === 0 ? (
        <p className="rounded-[11px] bg-surface px-3.5 py-3 text-[12.5px] leading-relaxed text-ink-3 shadow-card">Finished work shows up here, from both sides. You look at what the other person made and take it when it suits you.</p>
      ) : (
        <ul className="divide-y divide-[var(--line)] rounded-[11px] bg-surface shadow-card">
          {[...fresh, ...rest].map((p) => (
            <Piece key={`${p.id}${p.state}`} info={info} p={p} act={act} busy={busy === p.id} />
          ))}
        </ul>
      )}
    </div>
  )
}

function Work({ info, act }: { info: DuoInfo; act(id: string, run: () => Promise<unknown>): void }) {
  const toast = useStore((s) => s.toast)
  const [what, setWhat] = useState('')
  const live = !over(info)
  const set = (p: Parameters<typeof api.space<'part'>>[2]): void => act('part', async () => toast(await api.space('part', info.chatId, p)))
  const me = info.people.find((p) => p.me)?.id
  const who = (p: DuoPart): string => (p.state === 'open' ? 'Free' : `${p.who === me ? 'You' : p.name || 'Somebody'}${p.agent ? `, ${p.agent}` : ''}`)
  const rows = [...info.parts].sort((a, b) => ['doing', 'open', 'done'].indexOf(a.state) - ['doing', 'open', 'done'].indexOf(b.state) || b.at - a.at)
  return (
    <div className="space-y-3">
      {live && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (!what.trim()) return; set({ what: what.trim(), state: 'open' }); setWhat('') }}>
          <input className={field} value={what} maxLength={DUO_LIMITS.partWhat} placeholder="Something to do, for example: Checkout page" onChange={(e) => setWhat(e.target.value)} />
          <Button className="h-9" disabled={!what.trim()}>
            <Plus className="size-3.5" />
            Add
          </Button>
        </form>
      )}
      {rows.length === 0 ? (
        <p className="rounded-[11px] bg-surface px-3.5 py-3 text-[12.5px] leading-relaxed text-ink-3 shadow-card">Nothing on the list yet. Agents on both sides put their part here before they begin, and so can you.</p>
      ) : (
        <ul className="divide-y divide-[var(--line)] rounded-[11px] bg-surface shadow-card">
          {rows.map((p) => (
            <li key={p.id} className="flex min-h-10 items-center gap-2.5 px-3.5 py-1.5">
              <span className="min-w-0 flex-1">
                <span className={cn('block text-[13px] break-words', p.state === 'done' && 'text-ink-3 line-through decoration-[var(--line-2)]')}>{p.what}</span>
                {!!p.files?.length && <span className="block truncate font-mono text-[11px] text-ink-3">{p.files.join(', ')}</span>}
              </span>
              <span className={cn('shrink-0 text-[12px]', p.state === 'doing' ? 'font-medium text-ink-2' : 'text-ink-3')}>{p.state === 'done' ? `Done · ${who(p)}` : who(p)}</span>
              {live && p.state === 'open' && (
                <Button size="sm" onClick={() => set({ id: p.id, state: 'doing', mine: true })}>
                  I take this
                </Button>
              )}
              {live && p.state === 'doing' && p.who === me && (
                <Button size="sm" onClick={() => set({ id: p.id, state: 'done' })}>
                  Done
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Messages({ info, act }: { info: DuoInfo; act(id: string, run: () => Promise<unknown>): void }) {
  const toast = useStore((s) => s.toast)
  const [text, setText] = useState('')
  const end = useRef<HTMLDivElement>(null)
  const others = info.people.filter((p) => !p.me).map((p) => p.name)
  useEffect(() => end.current?.scrollIntoView({ block: 'end' }), [info.messages.length])
  const send = (): void => {
    const t = text.trim()
    if (!t) return
    act('say', async () => {
      const said = await api.space('say', info.chatId, t)
      if (/^On its way/.test(said)) setText('')
      else toast(said, 'warn')
    })
  }
  return (
    <div className="flex min-h-full flex-col gap-3">
      <div className="flex-1 space-y-2.5">
        {info.messages.length === 0 && <p className="rounded-[11px] bg-surface px-3.5 py-3 text-[12.5px] leading-relaxed text-ink-3 shadow-card">What you write here arrives with the other person and with their team, in their chat. They get it as soon as their computer is on.</p>}
        {info.messages.map((m) => (
          <div key={m.id} className={cn('flex flex-col', m.mine ? 'items-end' : 'items-start')}>
            <div className={cn('selectable max-w-[82%] rounded-[12px] px-3 py-2 text-[13px] leading-relaxed break-words whitespace-pre-wrap', m.mine ? 'bg-accent-soft text-ink' : 'bg-surface text-ink shadow-card')}>{m.text}</div>
            <span className="mt-0.5 px-1 text-[11.5px] text-ink-3">
              {m.mine ? (m.agent ? `${m.agent}, for you` : 'You') : `${m.from}${m.agent ? `, ${m.agent}` : ''}`} · {ago(m.at)}
            </span>
          </div>
        ))}
        <div ref={end} />
      </div>
      {!over(info) && (
        <form className="sticky bottom-0 flex gap-2 bg-raised pt-1" onSubmit={(e) => { e.preventDefault(); send() }}>
          <input className={field} value={text} maxLength={DUO_LIMITS.message} placeholder={others.length ? `Write to ${namesOf(others)} and their team` : 'Nobody has joined yet'} onChange={(e) => setText(e.target.value)} />
          <Button className="h-9" variant="primary" disabled={!text.trim() || !others.length}>
            <CornerDownLeft className="size-3.5" />
            Send
          </Button>
        </form>
      )}
    </div>
  )
}

function Notes({ info, act }: { info: DuoInfo; act(id: string, run: () => Promise<unknown>): void }) {
  const toast = useStore((s) => s.toast)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const save = (): void =>
    act('note', async () => {
      const said = await api.space('note', info.chatId, title, body)
      if (/^(Saved|Kept)/.test(said)) {
        setTitle('')
        setBody('')
      } else toast(said, 'warn')
    })
  return (
    <div className="space-y-3">
      {!over(info) && (
        <div className="rounded-[11px] bg-surface p-3 shadow-card">
          <input className={field} placeholder="A note both teams keep, for example: API port" value={title} maxLength={DUO_LIMITS.noteTitle} onChange={(e) => setTitle(e.target.value)} />
          {title.trim() && (
            <>
              <textarea className={cn(field, 'mt-2 h-20 resize-none py-2 leading-relaxed')} placeholder="What both should know. No passwords or keys." value={body} maxLength={DUO_LIMITS.noteBody} onChange={(e) => setBody(e.target.value)} />
              <div className="mt-2 flex justify-end">
                <Button size="sm" variant="primary" disabled={!body.trim()} onClick={save}>
                  Save note
                </Button>
              </div>
            </>
          )}
        </div>
      )}
      {info.notes.length === 0 ? (
        <p className="rounded-[11px] bg-surface px-3.5 py-3 text-[12.5px] leading-relaxed text-ink-3 shadow-card">No notes yet. Decisions and findings go here, so both teams know the same.</p>
      ) : (
        <ul className="divide-y divide-[var(--line)] rounded-[11px] bg-surface shadow-card">
          {info.notes.map((n) => (
            <li key={n.id}>
              <button className="block w-full px-3.5 py-2.5 text-left hover:bg-hover" aria-expanded={open === n.id} onClick={() => setOpen(open === n.id ? null : n.id)}>
                <span className="flex items-baseline gap-2">
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{n.title}</span>
                  <span className="shrink-0 text-[12px] text-ink-3">
                    {n.agent ? `${n.agent}, ` : ''}
                    {n.by} · {ago(n.at)}
                  </span>
                </span>
                <span className={cn('mt-0.5 block text-[12.5px] leading-relaxed break-words whitespace-pre-wrap text-ink-2', open !== n.id && 'line-clamp-2')}>{n.body}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Everybody in the space, one line each: here or when last, and on what. */
function People({ info, onRemove }: { info: DuoInfo; onRemove(id: string, name: string): void }) {
  const others = info.people.filter((p) => !p.me)
  if (!others.length) return <p className="text-[13px] leading-relaxed text-ink-2">Nobody has joined yet. Send the code; the other person opens Ensemble, presses "Join a shared project" and pastes it.</p>
  return (
    <ul className="space-y-0.5">
      {others.map((p) => (
        <li key={p.id} className="flex min-h-7 items-center gap-2.5 text-[13px]">
          <span className={cn('size-2 shrink-0 rounded-full', p.online ? 'bg-ok' : 'bg-ink-4')} />
          <span className="font-medium">{p.name}</span>
          <span className="min-w-0 flex-1 truncate text-ink-3">
            {p.online ? `here ${ago(p.seen)}` : `last here ${ago(p.seen)}`}
            {p.doing.length > 0 ? `, on ${namesOf(p.doing.slice(0, 2))}` : p.touching.length > 0 ? `, ${count(p.touching.length, 'file')} in progress` : ''}
          </span>
          {info.role === 'host' && !over(info) && (
            <button className="text-[12px] text-ink-3 hover:text-bad hover:underline" onClick={() => onRemove(p.id, p.name)}>
              Remove
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}

export function SpaceBody({ first, onAgain }: { first: DuoInfo; /** This one is over: begin a new one in the same chat. */ onAgain(): void }) {
  const [info, setInfo] = useState(first)
  const fresh = info.pieces.filter((p) => !p.mine && (p.state === 'fits' || p.state === 'clash')).length
  const [tab, setTab] = useState<Tab>('pieces')
  const [busy, setBusy] = useState('')
  const [copied, setCopied] = useState(false)
  const setModal = useStore((s) => s.setModal)
  const toast = useStore((s) => s.toast)
  const { chatId } = info
  const read = async (): Promise<void> => {
    const i = await api.space('info', chatId).catch(() => null)
    if (i) setInfo(i)
  }
  // Once from the remote when it opens; after that what this computer knows, every two seconds.
  useEffect(() => {
    void api.space('sync', chatId).then((i) => i && setInfo(i), () => {})
    const t = setInterval(() => void read(), 2_000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId])
  const act = (id: string, run: () => Promise<unknown>): void => {
    setBusy(id)
    void run()
      .catch((e) => toast(errorOf(e), 'warn'))
      .then(read)
      .then(() => setBusy(''))
  }
  const copy = (): void =>
    void navigator.clipboard.writeText(info.code || '').then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1_600)
    })
  const others = info.people.filter((p) => !p.me)
  const quiet = info.state !== 'connected' && info.state !== 'connecting'
  const host = info.role === 'host'
  const ask = (title: string, body: string, action: string, run: () => void): void => setModal({ kind: 'confirm', title, body, action, run })
  return (
    <div className="flex h-[min(560px,72vh)] flex-col">
      <div className="space-y-3 px-6 pt-2 pb-3">
        <div className="flex min-h-7 items-center gap-2 text-[12.5px]">
          <span className={cn('flex min-w-0 flex-1 items-center gap-1.5', quiet ? 'text-warn' : 'text-ink-3')}>
            {quiet && <WifiOff className="size-3.5 shrink-0" />}
            <span className="truncate">
              {duoStateWords(info)}
              {info.detail ? `: ${info.detail}` : info.waiting && !over(info) ? ', something of yours is still on its way' : ''}
              {!quiet && ` · ${info.remote}`}
            </span>
          </span>
          {info.code && (
            <Button size="sm" variant={others.length ? 'ghost' : 'primary'} onClick={copy}>
              {copied ? <Check className="size-3.5" /> : others.length ? <UserPlus className="size-3.5" /> : <Copy className="size-3.5" />}
              {copied ? 'Copied' : 'Copy the code'}
            </Button>
          )}
          {over(info) && (
            <Button size="sm" onClick={onAgain}>
              Begin a new one
            </Button>
          )}
          {!over(info) && (
            <Menu
              align="end"
              trigger={
                <span>
                  <IconButton label="More">
                    <MoreHorizontal className="size-4" />
                  </IconButton>
                </span>
              }
            >
              <MenuItem onSelect={() => act('sync', async () => setInfo((await api.space('sync', chatId)) || info))}>Look for news now</MenuItem>
              <MenuItem onSelect={() => void api.openPath(info.folder)}>Open the project folder</MenuItem>
              {host ? (
                <MenuItem danger onSelect={() => ask('End this space?', `Nobody is in it any more, and what Ensemble kept at ${info.remote} is taken away there. Everybody keeps their own folder and the notes.`, 'End it', () => act('end', () => api.space('end', chatId)))}>
                  End this space…
                </MenuItem>
              ) : (
                <MenuItem danger onSelect={() => ask('Leave this space?', 'Nothing more is sent or received. Your folder and the notes stay with you.', 'Leave', () => act('leave', () => api.space('leave', chatId)))}>
                  Leave this space…
                </MenuItem>
              )}
            </Menu>
          )}
        </div>
        <People info={info} onRemove={(id, name) => ask(`Remove ${name}?`, `${name} gets nothing more from here, the key changes and the old code stops working. Their copy of the project stays with them. If they should not reach ${info.remote} either, take that back there.`, 'Remove', () => act('remove', () => api.space('remove', chatId, id)))} />
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'pieces', label: 'Finished work', badge: fresh },
            { value: 'work', label: 'Who does what', dim: !info.parts.length },
            { value: 'messages', label: 'Messages', dim: !info.messages.length },
            { value: 'notes', label: 'Notes', dim: !info.notes.length },
          ]}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-1 pb-5">
        {tab === 'pieces' ? <Pieces info={info} act={act} busy={busy} /> : tab === 'work' ? <Work info={info} act={act} /> : tab === 'messages' ? <Messages info={info} act={act} /> : <Notes info={info} act={act} />}
      </div>
    </div>
  )
}
