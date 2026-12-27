// Settings, Permissions, Keys (10.0): what is in the safe, by name, and which chat may use what. A value goes in through its
// box and never comes back out, so there is nothing here that could show one.
import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from 'react'
import { ChevronDown, Folder, GitBranch, Plus } from 'lucide-react'
import { KEY_NAME, type KeyReply, type KeysView, type KeyView, type OpenKey } from '@shared/keys'
import { nameFor } from '@shared/key-words'
import { useStore } from '@/store'
import { api, baseName, cn, errorText, relative } from '@/lib/util'
import { KeyBox, type KeyBoxHandle } from '../keys/KeyBox'
import { lockedBy, useKeys } from '../keys/useKeys'
import { Button, Spinner, inputClass } from '../ui'

const LABEL = 'text-[13px] leading-snug font-medium text-ink'
const HINT = 'max-w-[62ch] text-[12px] leading-[1.55] text-ink-3'
const QUIET = 'rounded-[4px] text-[12px] font-medium text-ink-2 hover:text-ink hover:underline disabled:pointer-events-none disabled:opacity-40'
/** How many of the open ones, and of a key's chats, stand there before the rest is asked for. */
const FIRST = 6
const CHATS = 4

const when = (t: number): string => relative(t).replace(/^now$/, 'just now').replace(/^(\d+)m$/, '$1 min ago').replace(/^(\d+)h$/, '$1 h ago').replace(/^1d$/, 'yesterday').replace(/^(\d+)d$/, '$1 days ago').replace(/^(?!just|yest|\d+ (?:min|h|days) ago$)/, 'on ')
const day = (t: number): string => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })

/** What is open in the list. One thing at a time. */
type Step = { is: 'add' } | { is: 'value' | 'remove'; name: string } | null
/** Does something with the safe and says how it went. What comes back is why not, where the one who asked says it. */
type Act = (f: () => Promise<KeyReply>, words: string, then?: { focus?: string; /** The one who asked shows why not. */ quiet?: boolean; /** What the app says about it comes after the words, not in their place. */ more?: boolean }) => Promise<string>

export function KeysPart() {
  const { view, failed, take, again } = useKeys()
  const platform = useStore((s) => s.env.platform)
  const toast = useStore((s) => s.toast)
  const [step, setStep] = useState<Step>(null)
  const [said, setSaid] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const next = useRef('')

  // After a step the focus is where one would go on.
  const focusOn = (at: string): void => void (next.current = at)
  useEffect(() => {
    if (!next.current) return
    root.current?.querySelector<HTMLElement>(`[data-at="${CSS.escape(next.current)}"]`)?.focus()
    next.current = ''
  })

  const leave = (): void => {
    if (step) focusOn(step.is === 'add' ? 'add' : `${step.is}:${step.name}`)
    setStep(null)
  }
  useEscape(root, !!step, leave)

  const act: Act = async (f, words, then = {}) => {
    let why = ''
    try {
      const r = await f()
      if (!r.ok) why = r.why
      else if (r.words) words = then.more ? `${words} ${r.words}` : r.words
    } catch (e) {
      why = errorText(e)
    }
    if (why) {
      if (!then.quiet) {
        toast(why, 'warn')
        setSaid(why)
      }
      return why
    }
    toast(words)
    setSaid(words)
    if (then.focus) focusOn(then.focus)
    await again()
    return ''
  }

  const keys = view?.keys || []
  const lock = !!view?.lock
  return (
    <>
      <div ref={root} className="srow relative py-3.5" data-setting="Keys and passwords">
        <div className="grid grid-cols-1 items-center gap-x-8 gap-y-2.5 @min-[540px]/pane:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0">
            <div className={LABEL}>Keys and passwords</div>
            {view && !lock ? (
              <p className={cn(HINT, 'mt-1')}>{view.note || 'This computer has no lock the app can use, so it cannot keep keys for you.'}</p>
            ) : (
              <p className={cn(HINT, 'mt-1')}>
                Agents use a key by its name only. The app hands the key to the program and blanks it in what comes back. The safe is locked by {lockedBy(platform)}.
              </p>
            )}
            {lock && view?.note && <p className={cn(HINT, 'mt-1')}>{view.note}</p>}
          </div>
          {(!view || lock) && !failed && (
            <Button size="sm" data-at="add" className="justify-self-start" disabled={!view} aria-expanded={step?.is === 'add'} onClick={() => (step?.is === 'add' ? leave() : setStep({ is: 'add' }))}>
              <Plus aria-hidden className="size-3.5" /> Add a key
            </Button>
          )}
        </div>

        {failed && !view && (
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <p role="alert" className="min-w-0 text-[12px] leading-[1.55] text-bad">The safe could not be read. {failed}</p>
            <Button size="sm" onClick={() => void again()}>Try again</Button>
          </div>
        )}

        {step?.is === 'add' && (
          <KeyForm keys={keys} leave={leave} save={async (name, box) => {
            const why = await act(() => lockAway(name, box), `${name} is in the safe.`, { focus: 'add', quiet: true, more: true })
            if (!why) setStep(null)
            return why
          }} />
        )}

        {keys.length ? (
          <ul className="mt-3.5 -mb-3.5 divide-y divide-line border-t border-line">
            {keys.map((k) => <KeyRow key={k.name} k={k} lock={lock} step={step && 'name' in step && step.name === k.name ? step.is : null} open={(is) => setStep({ is, name: k.name })} close={() => setStep(null)} leave={leave} act={act} />)}
          </ul>
        ) : lock && step?.is !== 'add' && (
          <p className={cn(HINT, 'mt-2.5')}>The safe is empty. You can also wait: when a program needs a key, you are asked for it in the chat.</p>
        )}
        <span role="status" className="sr-only">{said}</span>
      </div>

      {view && lock && <OpenKeys open={view.open} take={take} act={act} say={setSaid} />}

      {view && lock && (
        <p className="srow py-3.5 text-[12px] leading-[1.55] text-ink-3">
          This keeps keys from getting into the chat and the records by accident. It is no wall against an agent that means to get at one.
        </p>
      )}
    </>
  )
}

/** Into the safe with it. The box is empty the moment that is done. */
const lockAway = async (name: string, box: KeyBoxHandle): Promise<KeyReply> => {
  const r = await api.keysPut(name, box.value())
  if (r.ok) box.clear()
  return r
}

function KeyRow({ k, lock, step, open, close, leave, act }: { k: KeyView; lock: boolean; step: 'value' | 'remove' | null; open(is: 'value' | 'remove'): void; close(): void; leave(): void; act: Act }) {
  const [busy, setBusy] = useState(false)
  const [all, setAll] = useState(false)
  const chats = all || k.allowed.length <= CHATS + 1 ? k.allowed : k.allowed.slice(0, CHATS)
  const run = async (f: () => Promise<KeyReply>, words: string, focus: string): Promise<string> => {
    if (busy) return 'It is being done.'
    setBusy(true)
    const why = await act(f, words, { focus })
    setBusy(false)
    return why
  }
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <div className="flex min-w-0 flex-1 basis-52 flex-wrap items-baseline gap-x-2.5">
          <span className="min-w-0 font-mono text-[12.5px] leading-[1.55] font-medium [overflow-wrap:anywhere] text-ink">{k.name}</span>
          {!k.lost && <span className="text-[12px] text-ink-3" title={`Put in on ${day(k.madeAt)}`}>{k.usedAt ? `Used ${when(k.usedAt)}` : 'Not used yet'}</span>}
        </div>
        <div className="-mx-2.5 flex shrink-0 items-center">
          {lock && <Button size="sm" variant="ghost" data-at={`value:${k.name}`} aria-expanded={step === 'value'} aria-label={k.lost ? `Type ${k.name} again` : `New value for ${k.name}`} className={k.lost ? 'text-ink' : undefined} onClick={() => (step === 'value' ? leave() : open('value'))}>{k.lost ? 'Type it again' : 'New value'}</Button>}
          <Button size="sm" variant="ghost" data-at={`remove:${k.name}`} aria-expanded={step === 'remove'} aria-label={`Remove ${k.name}`} onClick={() => (step === 'remove' ? leave() : open('remove'))}>Remove</Button>
        </div>
      </div>

      {k.lost && lock && <p className="mt-0.5 max-w-[62ch] text-[12px] leading-[1.55] text-warn">Its lock does not open on this computer or account, so it has to be typed in again.</p>}
      {k.plain && !k.lost && <p className={cn(HINT, 'mt-0.5')}>So short a password can only be blanked where it stands whole.</p>}

      {k.allowed.length > 0 && (
        <ul className="mt-0.5" aria-label={`Chats that may use ${k.name}`}>
          {chats.map((u) => (
            <li key={u.chatId} className="flex items-baseline gap-x-4 text-[12px] leading-[1.75]">
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere] text-ink-3"><span className="text-ink-2">{u.chat}</span>{u.for.length > 0 && `: ${u.for.join(', ')}`}</span>
              <button type="button" aria-label={`Take ${k.name} back from ${u.chat}`} className={cn(QUIET, 'shrink-0')}
                onClick={() => void run(() => api.keysTakeBack(k.name, u.chatId), `${u.chat} may not use ${k.name} any more.`, `${lock ? 'value' : 'remove'}:${k.name}`)}>
                Take back
              </button>
            </li>
          ))}
          {chats.length < k.allowed.length && <li><button type="button" className={QUIET} onClick={() => setAll(true)}>and {k.allowed.length - chats.length} more chats</button></li>}
        </ul>
      )}

      {step === 'value' && (
        <KeyForm name={k.name} keys={[]} leave={leave} save={async (name, box) => {
          const why = await act(() => lockAway(name, box), `The new ${name} is in the safe.`, { focus: `value:${name}`, quiet: true, more: true })
          if (!why) close()
          return why
        }} />
      )}
      {step === 'remove' && (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[10px] bg-surface-2 py-2 pr-2 pl-3" role="group" aria-label={`Remove ${k.name}?`}>
          <p className="min-w-0 flex-1 basis-56 text-[12px] leading-[1.5] text-ink-2">Remove it for good? You are asked for it again when a program needs it.</p>
          <div className="flex shrink-0 gap-1">
            <Button size="sm" variant="danger" onClick={() => void run(() => api.keysRemove(k.name), `${k.name} is out of the safe.`, 'add').then((why) => why || close())}>
              {busy && <Spinner className="size-3" />} Remove
            </Button>
            <Button size="sm" autoFocus onClick={leave}>Keep it</Button>
          </div>
        </div>
      )}
    </li>
  )
}

/** Name and value, or only the value of one that has its name. What is in the box is read where it is locked away, and nowhere before. */
function KeyForm({ name, keys, save, leave }: { name?: string; keys: KeyView[]; save(name: string, box: KeyBoxHandle): Promise<string>; leave(): void }) {
  const id = useId()
  const box = useRef<KeyBoxHandle>(null)
  const nameBox = useRef<HTMLInputElement>(null)
  const [typed, setTyped] = useState('')
  const [filled, setFilled] = useState(false)
  const [busy, setBusy] = useState(false)
  const [why, setWhy] = useState<{ at: 'name' | 'value'; text: string } | null>(null)
  useEffect(() => {
    if (nameBox.current) nameBox.current.focus()
    else box.current?.focus()
  }, [])

  const bare = typed.trim()
  const offer = nameFor(typed)
  const has = keys.some((k) => k.name === bare)
  /** The name it goes in under: what was typed, or what was offered for it when no program could read that. Empty: neither will do. */
  const settle = (): string => {
    const n = name || (KEY_NAME.test(bare) ? bare : offer)
    if (!name && n && n !== typed) setTyped(n)
    return n
  }
  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (busy) return
    const n = settle()
    if (!n) {
      setWhy({ at: 'name', text: bare ? 'Letters, digits and underscores, with a letter first.' : 'It needs a name.' })
      return nameBox.current?.focus()
    }
    if (!box.current?.value()) return box.current?.focus()
    setBusy(true)
    setWhy(null)
    const no = await save(n, box.current)
    if (!no) return
    setBusy(false)
    // Some names are taken by programs: that is said where another one is typed.
    const at = !name && /\bname\b/.test(no) ? 'name' : 'value'
    setWhy({ at, text: no })
    requestAnimationFrame(() => (at === 'name' ? nameBox.current : box.current)?.focus())
  }

  return (
    <form className="mt-3" aria-label={name ? `New value for ${name}` : 'Add a key'} onSubmit={(e) => void submit(e)}>
      <div className={cn('grid grid-cols-1 gap-x-3 gap-y-2.5', !name && '@min-[540px]/pane:grid-cols-2')}>
        {!name && (
          <div className="min-w-0">
            <label htmlFor={`${id}n`} className="mb-1.5 block text-[12px] font-medium text-ink-2">Name</label>
            <input
              ref={nameBox}
              id={`${id}n`}
              value={typed}
              disabled={busy}
              onChange={(e) => {
                setTyped(e.target.value)
                if (why?.at === 'name') setWhy(null)
              }}
              // Once the focus has moved on: a dialog whose rows change in the middle of that takes it for itself.
              onBlur={() => bare && setTimeout(settle)}
              placeholder="STRIPE_KEY"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="characters"
              spellCheck={false}
              aria-invalid={why?.at === 'name' || undefined}
              aria-describedby={`${id}nh`}
              className={cn(inputClass, 'h-8 font-mono text-[12.5px]')}
            />
            <div id={`${id}nh`} className="mt-1.5 text-[12px] leading-[1.5] text-ink-3">
              {why?.at === 'name' ? <span role="alert" className="text-bad">{why.text}</span>
                : offer && offer !== bare ? <button type="button" tabIndex={-1} className="rounded-[4px] text-left text-link hover:underline" onMouseDown={(e) => e.preventDefault()} onClick={() => { setTyped(offer); box.current?.focus() }}>Use <span className="font-mono text-[11.5px]">{offer}</span></button>
                : has ? 'It is in the safe already. This one takes its place.' : 'The name a program looks for.'}
            </div>
          </div>
        )}
        <div className={cn('min-w-0', name && 'max-w-[420px]')}>
          {!name && <label htmlFor={`${id}v`} className="mb-1.5 block text-[12px] font-medium text-ink-2">Key or password</label>}
          <KeyBox ref={box} id={`${id}v`} label={name ? `The new value of ${name}` : 'Key or password'} describedBy={why?.at === 'value' ? `${id}vh` : undefined} wrong={why?.at === 'value'} disabled={busy} onFilled={(on) => {
            setFilled(on)
            if (on && why?.at === 'value') setWhy(null)
          }} />
          {why?.at === 'value' && <p role="alert" id={`${id}vh`} className="mt-1.5 text-[12px] leading-[1.5] text-bad">{why.text}</p>}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <Button type="submit" size="sm" variant="primary" disabled={busy} aria-disabled={!filled || (!name && !bare) || undefined} className={cn(!busy && (!filled || (!name && !bare)) && 'opacity-40 hover:opacity-40')}>
          {busy && <Spinner className="size-3 text-current" />} {busy ? 'Locking…' : 'Lock it away'}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={leave}>Cancel</Button>
      </div>
    </form>
  )
}

/** What lies open in the files of the chats, once somebody asked for it. */
function OpenKeys({ open, take, act, say }: { open: OpenKey[] | null; take(v: KeysView): void; act: Act; say(words: string): void }) {
  const [busy, setBusy] = useState('')
  const [failed, setFailed] = useState('')
  const [all, setAll] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const look = async (): Promise<void> => {
    if (busy) return
    setBusy('look')
    setFailed('')
    try {
      const v = await api.keysLook()
      take(v)
      setAll(false)
      say(v.open?.length ? `${v.open.length} ${v.open.length === 1 ? 'key lies' : 'keys lie'} open.` : 'No key lies open.')
    } catch (e) {
      setFailed(errorText(e))
    } finally {
      setBusy('')
    }
  }
  const shown = all ? open || [] : (open || []).slice(0, FIRST)
  const put = async (o: OpenKey, out: boolean): Promise<void> => {
    if (busy) return
    const at = shown.indexOf(o)
    setBusy(`${o.id}${out ? ':out' : ''}`)
    await act(() => api.keysTake(o.id, out), out ? `${o.name} is in the safe and out of ${baseName(o.file)}.` : `${o.name} is in the safe.`)
    setBusy('')
    // The button that was pressed is gone with its row: on with the one in its place, or back to where the list came from.
    requestAnimationFrame(() => {
      if (document.activeElement?.closest('button, input')) return
      const rows = root.current?.querySelectorAll('[data-open]')
      const row = rows?.[Math.min(at, rows.length - 1)] ?? root.current
      row?.querySelector('button')?.focus()
    })
  }
  const folders = [...new Set(shown.map((o) => o.folder))]
  return (
    <div ref={root} className="srow py-3.5" data-setting="Look for open keys">
      <div className="grid grid-cols-1 items-center gap-x-8 gap-y-2.5 @min-[540px]/pane:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <div className={LABEL}>Look for open keys</div>
          <p className={cn(HINT, 'mt-1')}>Looks through the folders of your chats for keys that lie open in a file. Nothing leaves this computer.</p>
        </div>
        <Button size="sm" className="justify-self-start" disabled={!!busy && busy !== 'look'} aria-busy={busy === 'look' || undefined} onClick={() => void look()}>
          {busy === 'look' && <Spinner className="size-3" />} {busy === 'look' ? 'Looking…' : open ? 'Look again' : 'Look'}
        </Button>
      </div>
      {failed && <p role="alert" className="mt-2 text-[12px] leading-[1.55] text-bad">{failed}</p>}
      {open && !open.length && <p className="mt-2 text-[12px] leading-[1.55] text-ink-2">All good. No key lies open there.</p>}
      {folders.map((f) => (
        <div key={f} className="mt-3.5">
          <h4 className="flex items-center gap-1.5 text-[12px] font-medium text-ink-2" title={f}><Folder aria-hidden className="size-3.5 shrink-0 text-ink-3" strokeWidth={1.8} /> {baseName(f)}</h4>
          <ul className="mt-1.5 divide-y divide-line border-y border-line">
            {shown.filter((o) => o.folder === f).map((o) => <OpenRow key={o.id} o={o} busy={busy} put={put} />)}
          </ul>
        </div>
      ))}
      {open && open.length > shown.length && (
        <button type="button" onClick={() => setAll(true)} className="mt-2.5 flex items-center gap-1 rounded-[4px] text-[12px] font-medium text-ink-2 hover:text-ink">
          Show all {open.length} <ChevronDown aria-hidden className="size-3.5 text-ink-3" />
        </button>
      )}
      {shown.length > 0 && (
        <div className="mt-2.5 space-y-1 text-[12px] leading-[1.55] text-ink-3">
          {shown.some((o) => o.shared) && <p>What Git keeps may be on other computers already: there, a new key is the only sure thing.</p>}
          <p>Once a key is out of its file, a program you start yourself no longer finds it there.</p>
        </div>
      )}
    </div>
  )
}

function OpenRow({ o, busy, put }: { o: OpenKey; busy: string; put(o: OpenKey, out: boolean): Promise<void> }) {
  return (
    <li data-open className="py-2.5">
      <div className="flex flex-wrap items-baseline gap-x-2.5">
        <span className="min-w-0 font-mono text-[12.5px] leading-[1.55] font-medium [overflow-wrap:anywhere] text-ink">{o.name}</span>
        {o.starts && <span className="text-[12px] text-ink-3">starts with <span className="font-mono text-[11.5px]">{o.starts}</span></span>}
      </div>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-[12px] leading-[1.55] text-ink-3">
        <span className="min-w-0 [overflow-wrap:anywhere]" title={o.folder}>{o.file}, line {o.line}</span>
        {o.shared && <span className="inline-flex items-center gap-1 text-ink-2"><GitBranch aria-hidden className="size-3 text-ink-3" /> Git keeps this file</span>}
      </div>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
        {o.safe ? <span className="text-[12px] text-ink-2">In the safe already.</span> : (
          <Button size="sm" disabled={!!busy && busy !== o.id} aria-label={`Put ${o.name} in the safe`} onClick={() => void put(o, false)}>
            {busy === o.id && <Spinner className="size-3" />} Put in the safe
          </Button>
        )}
        <button type="button" disabled={!!busy && busy !== `${o.id}:out`} aria-label={o.safe ? `Take ${o.name} out of ${o.file}` : `Put ${o.name} in the safe and take it out of ${o.file}`} onClick={() => void put(o, true)} className={cn(QUIET, 'inline-flex min-h-7 items-center gap-1.5 text-left')}>
          {busy === `${o.id}:out` && <Spinner className="size-3" />} {o.safe ? 'Take it out of the file' : 'Put in the safe and take it out of the file'}
        </button>
      </div>
    </li>
  )
}

/** Escape leaves the step that is open, not Settings: it is taken before the dialog sees it. A menu over the dialog keeps its own. */
function useEscape(root: RefObject<HTMLElement | null>, on: boolean, leave: () => void): void {
  const last = useRef(leave)
  last.current = leave
  useEffect(() => {
    if (!on) return
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return
      if (e.target !== document.body && !root.current?.closest('[role=dialog]')?.contains(e.target as Node)) return
      e.preventDefault()
      e.stopPropagation()
      last.current()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [on, root])
}
