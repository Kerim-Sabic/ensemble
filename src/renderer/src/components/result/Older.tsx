// The strip under the bar while an older version is on show: which one it is, that it is not the newest, and the three
// things to do with it. Nothing is written before the person has read what would be, and said yes.
import { useEffect, useState } from 'react'
import { Popover } from 'radix-ui'
import { History, X } from 'lucide-react'
import type { BackResult, Shown, ShownVersion } from '@shared/preview'
import { cn } from '@/lib/util'
import { intoMessage } from '../chat/into'
import { Button, Spinner, Tip } from '../ui'
import { engine } from './engine'
import { askForVersion, whoWhen } from './logic'

const list = (names: string[]): string => {
  const some = [...new Set(names)]
  return some.length > 4 ? `${some.slice(0, 3).join(', ')} and ${some.length - 3} more` : some.length > 1 ? `${some.slice(0, -1).join(', ')} and ${some.at(-1)}` : some[0] || ''
}

export function Older({ shown, v, comparing, narrow, lead, onCompare, onNow, onBack }: {
  shown: Shown
  v: ShownVersion
  comparing: boolean
  narrow: boolean
  lead: string
  onCompare(): void
  onNow(): void
  /** It was brought back. */
  onBack(): void
}) {
  const who = whoWhen(v, Date.now())
  return (
    <div className="rv-older flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line bg-surface-2 py-1.5 pr-1.5 pl-3" role="status" data-rv-older={v.v}>
      <span className="flex min-w-0 flex-1 basis-[190px] items-center gap-2 text-[12.5px]">
        <History className="size-4 shrink-0 text-ink-3" strokeWidth={1.9} />
        <span className="min-w-0 truncate text-ink-2">
          {comparing ? <><span className="font-semibold text-ink">Version {v.v}</span> on the left, now on the right</> : <><span className="font-semibold text-ink">An older version</span> <span className="text-ink-3">· {v.v} of {shown.version} · {who}</span></>}
        </span>
      </span>
      <span className={cn('flex shrink-0 items-center gap-1.5', narrow && 'ml-auto')}>
        <Button size="sm" variant="ghost" aria-pressed={comparing} data-rv-compare-on onClick={onCompare}>{comparing ? 'Stop comparing' : 'Compare'}</Button>
        <BringBack shown={shown} v={v} lead={lead} narrow={narrow} onDone={onBack} />
        <Tip label="Back to the newest version" kbd="Esc">
          <button aria-label="Back to the newest version" data-rv-now onClick={onNow} className="rv-focus grid size-7 shrink-0 place-items-center rounded-[8px] text-ink-3 hover:bg-hover hover:text-ink"><X className="size-4" /></button>
        </Tip>
      </span>
    </div>
  )
}

function BringBack({ shown, v, lead, narrow, onDone }: { shown: Shown; v: ShownVersion; lead: string; narrow: boolean; onDone(): void }) {
  const [open, setOpen] = useState(false)
  const [plan, setPlan] = useState<BackResult | null>(null)
  const [doing, setDoing] = useState(false)
  useEffect(() => setOpen(false), [v.v])
  useEffect(() => {
    if (!open) return
    let live = true
    setPlan(null)
    void engine().back(shown.chatId, shown.id, v.v, false).then((r) => live && setPlan(r))
    return () => { live = false }
  }, [open, shown.chatId, shown.id, shown.version, v.v])
  const go = async (): Promise<void> => {
    setDoing(true)
    const r = await engine().back(shown.chatId, shown.id, v.v, true)
    setDoing(false)
    if (!r.ok) return setPlan(r)
    setOpen(false)
    onDone()
  }
  const ask = (): void => { setOpen(false); void intoMessage(shown.chatId, askForVersion(shown, v)) }
  const n = new Set(plan?.files).size
  const said = !plan ? null
    : plan.ok ? { head: `Bring version ${v.v} back?`, text: <>This puts {n === 1 ? 'one file' : `${n} files`} back as {n === 1 ? 'it was' : 'they were'}: {list(plan.files)}. Version {shown.version} stays in the list, so you can return to it.{plan.also && <> It also changes {list(plan.also)}, which {plan.also.length > 1 ? 'use' : 'uses'} the same files.</>}{v.left ? <> {v.left === 1 ? 'One large file' : `${v.left} large files`} of that version {v.left === 1 ? 'was' : 'were'} not kept and {v.left === 1 ? 'stays as it is' : 'stay as they are'} now.</> : null}</> }
    : plan.why === 'busy' ? { head: 'Somebody is at work', text: <>Files are not changed under a team at work. You can ask {lead} for this version instead, or wait until the work is done.</> }
    : plan.why === 'same' ? { head: 'Nothing to bring back', text: <>The files are the same as in version {v.v} already.</> }
    : plan.why === 'gone' ? { head: 'Only a picture of it was kept', text: <>{lead} can make it that way again. The request goes into your message, with the picture. You send it.</> }
    : { head: 'It could not be written', text: <>A file is in use or may not be changed. Everything is as it was. You can ask {lead} for this version instead.</> }
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button size="sm" variant="primary" data-rv-back>{narrow ? 'Bring back' : 'Bring this version back'}</Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} collisionPadding={10} data-rv-back-card className="no-drag z-[70] w-[330px] max-w-[calc(100vw-20px)] animate-pop rounded-[12px] bg-raised p-3.5 text-[13px] text-ink shadow-pop outline-none">
          {!said ? <p className="flex items-center gap-2 text-ink-3"><Spinner /> Looking at the files</p> : (
            <>
              <p className="font-semibold">{said.head}</p>
              <p className="mt-1 text-[12.5px] leading-[1.5] text-ink-2 [overflow-wrap:anywhere]">{said.text}</p>
              <div className="mt-3 flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>{plan?.why === 'same' ? 'Close' : 'Not now'}</Button>
                {plan?.ok ? <Button size="sm" variant="primary" disabled={doing} data-rv-back-go onClick={() => void go()}>{doing && <Spinner className="text-inverse" />} Bring it back</Button>
                  : plan?.why !== 'same' && <Button size="sm" variant="primary" data-rv-back-ask onClick={ask}>Ask {lead}</Button>}
              </div>
            </>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
