import { useEffect, useState } from 'react'
import { Popover } from 'radix-ui'
import { ChevronRight, Undo2 } from 'lucide-react'
import { planWords, type Moment, type TimeFile, type Timeline, type TimePlan } from '@shared/time'
import { useStore, workingIn } from '@/store'
import { api, cn, errorText } from '@/lib/util'
import { splitPath } from '@/lib/derive'
import { Button, Spinner } from '../ui'
import { Changed } from './Changed'
import { goTo, useTimeUi } from './state'

// "Go back to here": first what it does, in a sentence or two, what it leaves alone, and what it cannot take back. The
// exact text of every file is one press further, for those who want it. Nothing is written before the person says yes.

const WHY: Record<NonNullable<TimeFile['stays']>, string> = { yours: 'not only the team’s: it stays', maybe: 'may be yours', 'not-kept': 'no copy: it stays', cleared: 'its copy was cleared: it stays' }
const DOES: Record<TimeFile['does'], string> = { change: '', add: 'comes back', remove: 'goes away' }

/** What came after a moment on the way to now, by name: that goes too. */
function after(line: Timeline, m: Moment): string[] {
  if (m.aside) return []
  const i = line.moments.findIndex((x) => x.id === m.id)
  const now = line.moments.findIndex((x) => x.id === line.here)
  return line.moments.slice(i + 1, now + 1).filter((x) => !x.aside && x.kind !== 'part').map((x) => x.title.replace(/[.\s]+$/, ''))
}

export function GoBack({ chatId, line, moment }: { chatId: string; line: Timeline; moment: Moment }) {
  const open = useTimeUi((s) => s.asking)
  const set = useTimeUi((s) => s.set)
  const working = useStore((s) => workingIn(s, chatId) > 0)
  const [plan, setPlan] = useState<TimePlan | null>(null)
  const [maybe, setMaybe] = useState(false)
  const [text, setText] = useState(false)
  const [doing, setDoing] = useState(false)
  const [error, setError] = useState('')
  // Looked at again when the team stops: a file can have changed while it worked.
  useEffect(() => {
    if (!open || working) return
    let live = true
    setPlan(null)
    setError('')
    void api.timePlan(chatId, moment.id).then((p) => live && setPlan(p), (e) => live && setPlan({ ok: false, error: errorText(e), id: moment.id, title: '', at: 0, files: [], gaps: [], outside: [] }))
    return () => { live = false }
  }, [open, working, chatId, moment.id, line.here])
  const go = async (): Promise<void> => {
    setDoing(true)
    const failed = await goTo(chatId, moment.id, moment.title, maybe)
    setDoing(false)
    if (failed) setError(failed)
  }
  const words = plan?.ok ? planWords(plan, maybe) : null
  const doubt = plan?.files.filter((f) => f.stays === 'maybe') || []
  const goes = plan?.files.some((f) => !f.stays || (maybe && f.stays === 'maybe'))
  const gone = after(line, moment)
  const verb = moment.aside ? 'Bring this back' : 'Go back to here'
  return (
    <Popover.Root open={open} onOpenChange={(v) => !doing && set({ asking: v })}>
      <Popover.Trigger asChild>
        <Button size="sm" variant="primary" data-time-go>{verb}</Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content side="top" align="center" sideOffset={12} collisionPadding={12} className={cn('tm-card no-drag animate-pop', text && 'tm-card-text')} data-time-card aria-label={verb}>
          {working ? <p className="text-ink-2">Somebody is at work. Files are not changed under a team at work: wait until it is done.</p>
            : !plan ? <p className="flex items-center gap-2 text-ink-3"><Spinner /> Looking at the files</p>
            : !plan.ok ? <p role="alert" className="text-ink-2">{plan.error}</p>
            : (
              <>
                <p className="tm-card-head">{goes || doubt.length ? (moment.aside ? `Bring back “${moment.title}”?` : `Go back to “${moment.title}”?`) : 'Nothing would change'}</p>
                <div className="tm-says">
                  {goes ? <p>{words!.does}</p> : doubt.length ? <p>The app cannot tell who made the changes since then, so nothing goes back unless you say so.</p> : <p>{plan.files.length ? 'What is different since then stays as it is.' : 'Everything is as it was then already.'}</p>}
                  {goes && gone.length > 0 && <p>What came after goes with it: {gone.slice(0, 2).map((t) => `“${t}”`).join(', ')}{gone.length > 2 && ` and ${gone.length - 2} more`}. It is kept on the line.</p>}
                  {words!.stays.map((s) => <p key={s}>{s}</p>)}
                  {words!.not && <p className="tm-not">{words!.not}</p>}
                </div>
                {doubt.length > 0 && (
                  <label className="tm-maybe">
                    <input type="checkbox" className="accent-[var(--link)]" checked={maybe} onChange={() => setMaybe(!maybe)} data-time-maybe />
                    <span>Also {doubt.length === 1 ? splitPath(doubt[0].path).name : `${doubt.length} files`} that may be yours. {doubt.length === 1 ? 'It changed' : 'They changed'} while the team worked, and nobody is known to have done it.{goes && !maybe && ' Left out, the result can be a mix of then and now.'}</span>
                  </label>
                )}
                {text && <Files chatId={chatId} moment={moment.id} files={plan.files} />}
              </>
            )}
          {error && <p role="alert" className="mt-2 text-warn">{error}</p>}
          <div className="tm-card-end">
            {plan?.ok && plan.files.length > 0 && <button type="button" className="tm-link" aria-expanded={text} data-time-text onClick={() => setText(!text)}>{text ? 'Hide the text' : 'What changed, as text'}</button>}
            <span className="flex-1" />
            <Button size="sm" variant="ghost" disabled={doing} onClick={() => set({ asking: false })}>{goes || doubt.length ? 'Not now' : 'Close'}</Button>
            {(goes || doubt.length > 0) && !working && <Button size="sm" variant="primary" disabled={doing || !goes} data-time-yes onClick={() => void go()}>{doing ? <Spinner className="text-inverse" /> : <Undo2 className="size-3.5" />} {moment.aside ? 'Bring it back' : 'Go back'}</Button>}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

/** Every file that is different between then and now, each with its exact text on request. */
export function Files({ chatId, moment, files }: { chatId: string; moment: string; files: TimeFile[] }) {
  const [open, setOpen] = useState<string | null>(files.length === 1 ? files[0].path : null)
  return (
    <ul className="tm-files" data-time-files>
      {files.map((f) => {
        const { dir, name } = splitPath(f.path)
        return (
          <li key={f.path}>
            <button type="button" className="tm-file" aria-expanded={open === f.path} onClick={() => setOpen(open === f.path ? null : f.path)}>
              <ChevronRight aria-hidden className={cn('size-3 shrink-0 text-ink-4 transition-transform', open === f.path && 'rotate-90')} />
              <span className="min-w-0 truncate"><span className="font-medium text-ink">{name}</span>{dir && <span className="ml-1.5 text-ink-3">{dir}</span>}</span>
              <span className="ml-auto shrink-0 text-ink-3">{f.stays ? WHY[f.stays] : DOES[f.does]}</span>
            </button>
            {open === f.path && <Changed chatId={chatId} moment={moment} path={f.path} />}
          </li>
        )
      })}
    </ul>
  )
}
