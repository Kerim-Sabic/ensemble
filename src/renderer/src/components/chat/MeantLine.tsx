import { memo, useEffect, useId, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { type Meant, meantWords } from '@shared/meant'
import { useStore } from '@/store'
import { api, cn } from '@/lib/util'
import './meant.css'

/** What is half written, kept while its row is out of view and not drawn. */
const drafts = new Map<string, string>()

/**
 * How the lead understood a job, in one quiet line under the words that asked for it. It opens to what will be made and
 * what was taken for granted. "Change" puts the lines into a box; what is said there reaches everybody at work.
 */
export const MeantLine = memo(function MeantLine({ chatId, itemId, meant }: { chatId: string; itemId: string; meant: Meant }) {
  const [open, setOpen] = useState(false)
  const [text, setDraft] = useState<string | null>(drafts.get(itemId) ?? null)
  const setText = (t: string | null): void => {
    if (t === null) drafts.delete(itemId)
    else drafts.set(itemId, t)
    setDraft(t)
  }
  /** The chat stays here while it is read or changed, however much is written below. */
  const hold = (e: { currentTarget: HTMLElement }): void => void e.currentTarget.dispatchEvent(new CustomEvent('hold-view', { bubbles: true }))
  const [sending, setSending] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const change = useRef<HTMLButtonElement>(null)
  const rest = useId()
  const editing = text !== null
  useEffect(() => {
    const el = box.current
    if (!editing || !el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [editing])
  const close = (): void => {
    setText(null)
    requestAnimationFrame(() => change.current?.focus())
  }
  const save = async (): Promise<void> => {
    if (text === null || sending) return
    setSending(true)
    try {
      const how = await api.changeMeant(chatId, itemId, text)
      if (how === 'told') useStore.getState().toast('Everybody at work knows.')
      close()
    } catch (e) {
      useStore.getState().toast(e instanceof Error ? e.message : String(e), 'error')
    } finally {
      setSending(false)
    }
  }
  if (editing) {
    return (
      <form className="meant meant-edit" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <label className="meant-label" htmlFor={`${rest}-box`}>What did you mean?</label>
        <textarea
          ref={box} id={`${rest}-box`} className="meant-box" rows={3} maxLength={560} value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') { e.stopPropagation(); close() }
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void save() }
          }}
        />
        <div className="meant-acts">
          <button type="button" className="meant-act" onClick={close}>Cancel</button>
          <button type="submit" className="meant-act is-main" disabled={sending || !text.trim() || text.trim() === meant.lines.join('\n')}>Save</button>
        </div>
      </form>
    )
  }
  const more = meant.lines.slice(1)
  return (
    <div className="meant" data-changed={meant.was ? true : undefined}>
      <div className="meant-line">
        <button type="button" className="meant-open" aria-expanded={more.length ? open : undefined} aria-controls={more.length ? rest : undefined} disabled={!more.length} onClick={(e) => { if (!open) hold(e); setOpen(!open) }}>
          <span className="meant-words">{meant.was ? 'You meant' : 'Understood as'} {meantWords(meant)}</span>
          {more.length > 0 && <ChevronDown aria-hidden className={cn('meant-chev', open && 'is-open')} strokeWidth={2} />}
        </button>
        <button ref={change} type="button" className="meant-act" onClick={(e) => { hold(e); setText(meant.lines.join('\n')) }}>Change</button>
      </div>
      {open && more.length > 0 && <div id={rest} className="meant-more selectable">{more.map((l, i) => <p key={i}>{l}</p>)}</div>}
    </div>
  )
})
