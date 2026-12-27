// An agent wants to use a key or a password. It knows the name and never the key itself; the yes is for a program, in this
// chat. A key that is not in the safe yet is typed in right here: it is locked away first, and only then goes the yes.
import { useMemo, useRef, useState, type FormEvent } from 'react'
import { Check, ChevronDown, Clock, KeyRound } from 'lucide-react'
import type { Item } from '@shared/types'
import { andList, keyAskOf } from '@shared/key-words'
import { useStore } from '@/store'
import { api, cn, errorText } from '@/lib/util'
import { Button, Spinner } from '../ui'
import { KeyBox, type KeyBoxHandle } from '../keys/KeyBox'
import { lockedBy, useKeys } from '../keys/useKeys'
import { lapseLine } from '../watches/words'
import './ask-words.css'

type Permission = Extract<Item, { kind: 'permission' }>

export default function KeyCard({ item }: { item: Permission }) {
  const ask = useMemo(() => keyAskOf(item.toolName, item.input) || { keys: [], for: [], command: '', what: '' }, [item.toolName, item.input])
  const { view, again } = useKeys()
  const platform = useStore((s) => s.env.platform)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<'allow' | 'deny' | null>(null)
  /** The ones being locked away right now. The list stands still until all of them are through. */
  const [going, setGoing] = useState<string[] | null>(null)
  const [done, setDone] = useState<string[]>([])
  /** Which boxes have something in them. What it is, only the box knows. */
  const [filled, setFilled] = useState<Record<string, boolean>>({})
  const [why, setWhy] = useState<Record<string, string>>({})
  const [failed, setFailed] = useState('')
  const boxes = useRef(new Map<string, KeyBoxHandle>())

  const at = item.title.indexOf(' wants to ')
  const who = at > 0 ? item.title.slice(0, at) : 'An agent'
  const lost = new Set(view?.keys.filter((k) => k.lost).map((k) => k.name))
  // What the question said when it was asked, unless the safe says otherwise by now: a key may have been put in or taken
  // out in Settings since. On Windows a program does not mind how a name is written, so only a missing one is taken by the letter.
  const isThere = (name: string, by: (s: string) => string): boolean => !!view?.keys.some((k) => !k.lost && by(k.name) === by(name))
  const missing = ask.keys.filter((k) => !done.includes(k.name) && (view ? !isThere(k.name, k.missing ? (s) => s : (s) => s.toLowerCase()) : k.missing)).map((k) => k.name)
  const boxed = going || missing
  const noLock = view?.lock === false
  const full = boxed.every((n) => filled[n])
  const one = ask.keys.length < 2

  /** False: it did not get there, and the card says why. Otherwise the card goes with the answer. */
  const answer = async (d: 'allow' | 'deny'): Promise<boolean> => {
    setBusy(d)
    setFailed('')
    try {
      await api.respondPermission(item.requestId, d)
      return true
    } catch (e) {
      setFailed(errorText(e))
      setBusy(null)
      return false
    }
  }

  const lockAway = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (busy) return
    const names = missing
    const empty = names.find((n) => !boxes.current.get(n)?.value())
    if (empty) return boxes.current.get(empty)?.focus()
    setBusy('allow')
    setGoing(names)
    setWhy({})
    const no: Record<string, string> = {}
    for (const name of names) {
      const box = boxes.current.get(name)
      // The card was left meanwhile: what is locked away stays so, and nothing is allowed.
      if (!box) return
      try {
        const r = await api.keysPut(name, box.value())
        if (r.ok) {
          box.clear()
          setDone((d) => [...d, name])
        } else no[name] = r.why
      } catch (err) {
        no[name] = errorText(err)
      }
    }
    const first = names.find((n) => no[n])
    if (!first && (await answer('allow'))) return
    // Nothing was allowed: what is in the safe by now needs no box any more, and the others say what was wrong.
    await again()
    setWhy(no)
    setGoing(null)
    setBusy(null)
    if (first) requestAnimationFrame(() => boxes.current.get(first)?.focus())
  }

  return (
    <div data-key-card className="my-3 animate-rise rounded-[14px] bg-warn-soft p-4 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--warn)_30%,transparent)]">
      <div className="flex items-start gap-2.5">
        <KeyRound aria-hidden className="mt-px size-[18px] shrink-0 text-warn" strokeWidth={1.9} />
        <div className="ask-row relative">
          <div className="ask-words">
            <p className="ask-says selectable">
              {who} wants to use {ask.keys.length ? <Names of={ask.keys.map((k) => k.name)} /> : 'a key'}
              {ask.for.length > 0 && <> with <Names of={ask.for} /></>}
            </p>
            {item.unattended && (
              <p className="ask-note flex items-center gap-1.5">
                <Clock aria-hidden className="size-3 shrink-0" strokeWidth={2} />
                Asked while nobody was watching this run{item.expiresAt ? ` · ${lapseLine(item.expiresAt, Date.now())}` : ''}
              </p>
            )}
            <p className="ask-note">
              {noLock && boxed.length ? view?.note || 'This computer has no lock the app can use, so it cannot keep a key here.'
                : `The key${one ? ' goes' : 's go'} to the program${ask.for.length > 1 ? 's' : ''}, not to ${at > 0 ? who : 'the agent'}. You can take this back in Settings.`}
            </p>
            {(ask.what || item.detail) && <p className="ask-why selectable">{ask.what ? 'Its reason: ' : ''}{ask.what || item.detail}</p>}
            {ask.command && (
              <>
                <button type="button" className="ask-open" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
                  {open ? 'Hide' : 'Show'} the exact command
                  <ChevronDown aria-hidden className={cn('size-3.5', open && 'rotate-180')} />
                </button>
                {open && <pre className="ask-exact selectable" tabIndex={0} aria-label="Exactly what it would do">{ask.command}</pre>}
              </>
            )}
          </div>

          {boxed.length && !noLock ? (
            <form className="mt-3.5" onSubmit={(e) => void lockAway(e)}>
              <div className="flex max-w-[440px] flex-col gap-3">
                {boxed.map((name) => {
                  const safe = done.includes(name)
                  return (
                    <div key={name} className="min-w-0">
                      <div className="mb-1.5 flex min-w-0 flex-wrap items-baseline gap-x-2 text-[12px] leading-snug">
                        <span className="min-w-0 font-mono font-medium [overflow-wrap:anywhere] text-ink">{name}</span>
                        <span className="text-ink-2">{safe ? 'in the safe' : lost.has(name) ? 'its lock does not open here any more, type it again' : 'not in the app’s safe yet'}</span>
                        {safe && <Check aria-hidden className="size-3 self-center text-ok" strokeWidth={2.5} />}
                      </div>
                      <KeyBox
                        ref={(h) => {
                          if (h) boxes.current.set(name, h)
                          else boxes.current.delete(name)
                        }}
                        label={`${name}, the key itself`}
                        describedBy={why[name] ? `${item.id}-${name}` : undefined}
                        wrong={!!why[name]}
                        disabled={!!busy}
                        className="bg-surface!"
                        onFilled={(on) => {
                          setFilled((f) => ({ ...f, [name]: on }))
                          if (on) setWhy(({ [name]: _, ...rest }) => rest)
                        }}
                      />
                      {why[name] && <p role="alert" id={`${item.id}-${name}`} className="mt-1.5 text-[12px] leading-snug text-bad">{why[name]}</p>}
                    </div>
                  )
                })}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="submit" variant="primary" size="sm" disabled={!!busy} aria-disabled={!full || undefined} className={cn(!full && !busy && 'opacity-40 hover:opacity-40')}>
                  {busy === 'allow' && <Spinner className="size-3 text-current" />}
                  {busy === 'allow' ? 'Locking…' : boxed.length > 1 ? 'Lock them away and allow' : 'Lock it away and allow'}
                </Button>
                <Button type="button" variant="ghost" size="sm" disabled={!!busy} onClick={() => void answer('deny')}>
                  Don't allow
                </Button>
              </div>
            </form>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              {!boxed.length && (
                <Button variant="primary" size="sm" disabled={!!busy} onClick={() => void answer('allow')}>
                  Allow in this chat
                </Button>
              )}
              <Button variant={boxed.length ? 'secondary' : 'ghost'} size="sm" disabled={!!busy} onClick={() => void answer('deny')}>
                Don't allow
              </Button>
            </div>
          )}
          {failed && <p role="alert" className="mt-2 text-[12px] leading-snug text-bad">{failed}</p>}
          <span role="status" className="sr-only">{done.length ? `${andList(done)} ${done.length === 1 ? 'is' : 'are'} in the safe, locked by ${lockedBy(platform)}.` : ''}</span>
        </div>
      </div>
    </div>
  )
}

/** Names and commands as a program would read them, joined as people speak. */
function Names({ of }: { of: string[] }) {
  return of.map((x, i) => (
    <span key={x}>
      {i === 0 ? '' : i === of.length - 1 ? ' and ' : ', '}
      <code className="inline-block max-w-full font-mono text-[13px] font-semibold tracking-normal [font-variant-ligatures:none]">{x}</code>
    </span>
  ))
}
