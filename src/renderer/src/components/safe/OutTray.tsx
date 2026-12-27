import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpFromLine, Check, CircleHelp, Paperclip, TriangleAlert, X } from 'lucide-react'
import { COVERED, NOT_COVERED, outLine, outName, outShown, takenBack, waitingIn, type OutItem } from '@shared/outbox'
import { useStore } from '@/store'
import { api, cn, relative } from '@/lib/util'
import { Button, Modal } from '../ui'
import { PieceFiles } from '../duo/Files'

const NO_ITEMS: OutItem[] = []
const size = (n: number): string => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)

/** One line in the sidebar while something waits. It opens the tray and sends nothing. */
export function OutNotice() {
  const view = useStore((s) => s.outbox)
  const setModal = useStore((s) => s.setModal)
  const n = waitingIn(view).length
  if (!n) return null
  return (
    <button type="button" data-out-notice onClick={() => setModal({ kind: 'outbox' })} className="mt-1.5 flex w-full items-center gap-2 rounded-[12px] bg-surface px-3 py-2.5 text-left text-[12.5px] font-medium text-ink shadow-[inset_0_0_0_1px_var(--line)] hover:bg-hover">
      <ArrowUpFromLine aria-hidden className="size-3.5 shrink-0 text-ink-3" />
      <span role="status" className="min-w-0 flex-1 leading-snug">{n === 1 ? 'One thing waits to go out' : `${n} things wait to go out`}</span>
      <span className="shrink-0 text-ink-3">Look</span>
    </button>
  )
}

const DONE: Partial<Record<OutItem['state'], string>> = { sending: 'Sending…', sent: 'Sent', failed: 'Not sent', unsure: 'Perhaps sent', dropped: 'Not sent', granted: 'The agent may send this once' }

/** The thing itself: to whom, what, and everything that goes with it. */
function Thing({ item, live, busy, act }: { item: OutItem; live: boolean; busy: boolean; act: { send(): void; drop(): void; allow(): void } }) {
  const s = useMemo(() => outShown(item.payload), [item.payload])
  const chat = useStore((st) => st.chats.find((c) => c.id === item.chatId)?.title)
  const who = useStore((st) => st.members[item.agentId]?.name)
  const [sure, setSure] = useState(false)
  const waits = item.state === 'waiting'
  const trouble = item.state === 'failed' || item.state === 'unsure'
  return (
    <li data-out={item.id} data-state={item.state} className="rounded-[14px] bg-surface px-4 py-3.5 shadow-card">
      <p className="flex min-w-0 items-baseline gap-2 text-[12px] text-ink-3">
        <span className="shrink-0 font-medium text-ink">{outName(item.what)}</span>
        <span className="min-w-0 truncate">{item.serviceName}{who ? `, from ${who}` : ''}{chat ? ` in “${chat}”` : ''}</span>
        <span className="ml-auto shrink-0">{relative(item.at)}</span>
      </p>
      <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-[13px]">
        {s.to.map((f, i) => <div key={i} className="contents"><dt className="text-ink-3">{f.label}</dt><dd className="break-words whitespace-pre-wrap text-ink select-text">{f.value}</dd></div>)}
      </dl>
      {s.title && <p className="mt-2 text-[14px] leading-snug font-semibold break-words text-ink select-text">{s.title}</p>}
      {s.text.map((f, i) => (
        <div key={i} className="mt-1.5">
          {s.text.length > 1 && <p className="text-[11.5px] text-ink-3">{f.label}</p>}
          <div tabIndex={0} role="region" aria-label={f.label} className="max-h-[230px] overflow-y-auto text-[13px] leading-relaxed break-words whitespace-pre-wrap text-ink select-text">{f.value}</div>
        </div>
      ))}
      {s.more.length > 0 && <p className="mt-2 text-[12px] leading-relaxed break-words text-ink-3 select-text">{s.more.map((f) => `${f.label}: ${f.value}`).join(' · ')}</p>}
      {!!item.files?.length && (
        <ul className="mt-2 space-y-0.5 text-[12px] text-ink-2">
          {item.files.map((f) => <li key={f.path} className="flex items-center gap-1.5" title={f.path}><Paperclip aria-hidden className="size-3 shrink-0 text-ink-3" /><span className="truncate">{f.path.split(/[\\/]/).pop()}</span><span className="shrink-0 text-ink-3">{size(f.size)}</span></li>)}
        </ul>
      )}
      {item.piece && (
        <div className="mt-2">
          <p className="text-[12px] text-ink-3">{item.piece.files.length === 1 ? 'One file. Press it to see what changes.' : `${item.piece.files.length} files. Press one to see what changes in it.`}</p>
          <ul aria-label="Files that go" className="mt-1 max-h-[340px] overflow-y-auto rounded-[9px] bg-surface-2">
            <PieceFiles files={item.piece.files} of={item.digest} read={(f) => api.space('held', item.chatId, item.id, f)} />
          </ul>
        </div>
      )}
      {s.hidden > 0 && <p className="mt-2 flex items-start gap-1.5 text-[12px] text-warn"><TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0" />{s.hidden === 1 ? 'It holds a character that cannot be seen' : `It holds ${s.hidden} characters that cannot be seen`}, shown here as ▯.</p>}
      {waits ? (
        <>
          <p className="mt-2.5 text-[12px] text-ink-3">{takenBack(item.what)}</p>
          {item.note && <p className="mt-1 text-[12px] text-warn">{item.note}</p>}
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="primary" disabled={!live || busy} onClick={act.send} aria-label={`Send: ${outLine(item)}`}>{item.by === 'agent' ? 'Let it send this' : 'Send'}</Button>
            <Button size="sm" variant="ghost" disabled={!live || busy} onClick={act.drop} aria-label={`Do not send: ${outLine(item)}`}>Don’t send</Button>
            {item.by !== 'social' && item.by !== 'duo' && item.what !== 'money' && item.what !== 'delete' && (sure
              ? <span className="ml-auto flex items-center gap-1.5 text-[12px] text-ink-2">Every “{item.tool}” over {item.serviceName} then goes at once.<Button size="sm" onClick={() => { setSure(false); act.allow() }}>Allow</Button><Button size="sm" variant="ghost" onClick={() => setSure(false)}>No</Button></span>
              : <button type="button" className="ml-auto text-[12px] text-ink-3 hover:text-ink hover:underline" onClick={() => setSure(true)}>Always let this kind go</button>)}
          </div>
        </>
      ) : (
        <p role="status" className={cn('mt-2.5 flex items-start gap-1.5 text-[12px]', trouble ? 'text-warn' : 'text-ink-2')}>
          {item.state === 'sent' ? <Check aria-hidden className="mt-px size-3.5 shrink-0 text-ok" /> : item.state === 'dropped' ? <X aria-hidden className="mt-px size-3.5 shrink-0" /> : trouble ? <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0" /> : null}
          <span className="min-w-0 break-words">{DONE[item.state]}{trouble && item.note ? `. ${item.note}` : item.state === 'sent' ? `. ${takenBack(item.what)}` : ''}</span>
        </p>
      )}
    </li>
  )
}

/**
 * What the team wants to send, as the thing itself, until the person presses. While this is open nothing moves: what is
 * done stays in its place and new things come in at the end, so a press never lands on something else.
 */
export function OutTray() {
  const open = useStore((s) => s.modal?.kind === 'outbox')
  const view = useStore((s) => s.outbox)
  const setModal = useStore((s) => s.setModal)
  const toast = useStore((s) => s.toast)
  const [order, setOrder] = useState<string[]>([])
  const [live, setLive] = useState(false)
  const [busy, setBusy] = useState(false)
  const [covers, setCovers] = useState(false)
  const items = view?.items || NO_ITEMS
  const waiting = waitingIn(view)
  const ids = waiting.map((i) => i.id).join()
  // A thing that became another one in its place counts as just appeared, too.
  const shown = waiting.map((i) => i.digest).join()
  const was = useRef(false)
  useEffect(() => {
    if (!open) { was.current = false; return }
    const fresh = ids ? ids.split(',') : []
    setOrder((o) => (was.current ? [...o, ...fresh.filter((id) => !o.includes(id))] : fresh))
    was.current = true
    // What has just appeared cannot be sent by a press that was meant for what stood there before.
    setLive(false)
    const t = setTimeout(() => setLive(true), 700)
    return () => clearTimeout(t)
  }, [open, ids, shown])
  if (!open) return null
  const here = order.map((id) => items.find((i) => i.id === id)).filter((i): i is OutItem => !!i)
  const past = items.filter((i) => !order.includes(i.id) && i.state !== 'waiting').sort((a, b) => (b.done || b.at) - (a.done || a.at)).slice(0, 30)
  const left = here.filter((i) => i.state === 'waiting')
  const send = async (list: OutItem[]): Promise<void> => {
    if (busy || !live || !list.length) return
    setBusy(true)
    try {
      const r = await api.outboxSend(list.map(({ id, digest }) => ({ id, digest })))
      if (r.not) toast(r.sent ? `${r.sent} went out, ${r.not} did not. Each says why.` : 'It did not go out. It says why.', 'warn')
    } catch (e) { toast((e as Error).message, 'error') } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={() => setModal(null)} title="Going out" width={640} tall
      description={left.length ? 'This is exactly what leaves. Nothing here goes before you press.' : 'Nothing waits. What the team wants to send, post or publish comes here first.'}>
      <div className="min-h-0 overflow-y-auto px-6 pt-3 pb-5" data-out-tray>
        {here.length > 0 && <ul className="space-y-2.5" aria-label="Waiting to go out">{here.map((i) => (
          <Thing key={i.id} item={i} live={live} busy={busy} act={{
            send: () => void send([i]), drop: () => void api.outboxDrop([i.id]),
            allow: () => void api.outboxAllow({ id: i.id, digest: i.digest }).then((ok) => toast(ok ? 'This kind goes at once from now on. This one still waits for you.' : 'That could not be saved.')),
          }} />
        ))}</ul>}
        {left.length > 1 && <div className="mt-3 flex justify-end"><Button variant="primary" disabled={!live || busy} onClick={() => void send(left)}>Send all {left.length}</Button></div>}
        {!!view?.rules.length && (
          <section className="mt-5" aria-labelledby="out-rules">
            <h3 id="out-rules" className="text-[12px] font-medium text-ink-3">These go without waiting</h3>
            <ul className="mt-1.5 space-y-1">{view.rules.map((r) => (
              <li key={`${r.service}:${r.tool}`} className="flex items-center gap-2 text-[13px] text-ink-2"><span className="min-w-0 flex-1 truncate">{outName(r.what)} over {r.serviceName} ({r.tool})</span><Button size="sm" variant="ghost" onClick={() => void api.outboxForbid(r.service, r.tool)}>Ask again</Button></li>
            ))}</ul>
          </section>
        )}
        {past.length > 0 && (
          <section className="mt-5" aria-labelledby="out-past">
            <div className="flex items-center"><h3 id="out-past" className="flex-1 text-[12px] font-medium text-ink-3">Before</h3><Button size="sm" variant="ghost" onClick={() => void api.outboxClear()}>Clear</Button></div>
            <ul className="mt-1 divide-y divide-line">{past.map((i) => (
              <li key={i.id} className="py-1.5 text-[12.5px]"><p className="flex gap-2"><span className="min-w-0 flex-1 truncate text-ink-2">{outLine(i)}</span><span className={cn('shrink-0', i.state === 'failed' || i.state === 'unsure' ? 'text-warn' : 'text-ink-3')}>{i.standing ? 'Went by itself' : DONE[i.state]}, {relative(i.done || i.at)}</span></p>
                <p className="text-[11.5px] text-ink-3">{i.state === 'sent' ? takenBack(i.what) : i.note}</p></li>
            ))}</ul>
          </section>
        )}
        <div className="mt-4">
          <button type="button" aria-expanded={covers} onClick={() => setCovers(!covers)} className="flex items-center gap-1.5 text-[12px] text-ink-3 hover:text-ink"><CircleHelp aria-hidden className="size-3.5" />What comes here, and what does not</button>
          {covers && <div className="mt-2 space-y-2 text-[12.5px] leading-relaxed text-ink-2">
            <p className="font-medium text-ink">Comes here</p><ul className="list-disc space-y-1 pl-4">{COVERED.map((x) => <li key={x}>{x}</li>)}</ul>
            <p className="font-medium text-ink">Does not</p><ul className="list-disc space-y-1 pl-4">{NOT_COVERED.map((x) => <li key={x}>{x}</li>)}</ul>
          </div>}
        </div>
      </div>
    </Modal>
  )
}
