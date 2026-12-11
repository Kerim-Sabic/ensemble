import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Braces, CalendarDays, Check, ChevronDown, Hash, List, Plus, ToggleLeft, Type, X } from 'lucide-react'
import type { CortexNote } from '@shared/cortex-types'
import { api, cn } from '@/lib/util'
import { useCortex } from './cortexStore'
import { readProperties, writeProperty, type Property, type PropertyValue } from './propertyYaml'

type Choice = 'mine' | 'theirs' | 'cancel'
type ChooseConflict = () => Promise<Choice>
type Commit = (value: PropertyValue, chooseConflict: ChooseConflict) => Promise<void>

const inputClass = 'min-h-7 min-w-0 rounded-md border border-line bg-surface px-2 text-[12px] text-ink outline-none focus:border-link'
const iconButton = 'inline-flex size-7 shrink-0 items-center justify-center rounded-md text-ink-3 hover:bg-hover hover:text-ink focus-visible:ring-1 focus-visible:ring-link'
const chipClass = 'inline-flex max-w-full items-center gap-1 rounded-md bg-surface-2 px-2 py-0.5 text-[11.5px] text-ink-2'
const icons = { text: Type, date: CalendarDays, boolean: ToggleLeft, number: Hash, list: List, unsupported: Braces }

/** Keeping our value after a conflict patches only that key in the newer file. */
export async function saveProperty(note: CortexNote, name: string, value: PropertyValue, choose: ChooseConflict): Promise<CortexNote> {
  if (note.truncated) throw new Error('This note is too long to edit here.')
  let { content, hash } = note
  for (;;) {
    const next = writeProperty(content, name, value)
    const result = await api.cortexSave(note.path, next, hash)
    if (result.ok) { useCortex.getState().bump(); break }
    if (!result.conflict) throw new Error(result.error)
    const choice = await choose()
    if (choice === 'cancel') throw new Error('Edit cancelled.')
    if (choice === 'theirs') break
    content = result.theirs
    hash = result.theirsHash
  }
  const fresh = await api.cortexRead(note.path)
  if (!fresh || fresh.path !== note.path) throw new Error('The note could not be reopened.')
  return fresh
}

interface CellProps {
  property: Property
  onSave: Commit
  label?: string
  disabled?: boolean
  initialEdit?: boolean
  onCancel?: () => void
}

export function PropertyCell({ property, onSave, label, disabled, initialEdit, onCancel }: CellProps) {
  const { name, kind, value } = property
  const [editing, setEditing] = useState(!!initialEdit)
  const [text, setText] = useState(String(value ?? ''))
  const [items, setItems] = useState<string[]>(Array.isArray(value) ? value : [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const resolve = useRef<((choice: Choice) => void) | null>(null)
  const mounted = useRef(false)
  const working = useRef(false)
  const originalSave = useRef(onSave)
  const trigger = useRef<HTMLButtonElement>(null)
  const editLabel = label || 'Edit ' + name
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; resolve.current?.('cancel') }
  }, [])

  function begin() {
    originalSave.current = onSave
    setText(kind === 'list' ? '' : String(value ?? ''))
    setItems(Array.isArray(value) ? [...value] : [])
    setError('')
    setEditing(true)
  }
  function finish() {
    setEditing(false)
    requestAnimationFrame(() => trigger.current?.focus())
  }
  function cancel() {
    setError('')
    finish()
    onCancel?.()
  }
  function choose(choice: Choice) {
    resolve.current?.(choice)
    resolve.current = null
    setConflict(false)
  }
  async function commit(next: PropertyValue) {
    if (working.current || disabled) return
    working.current = true
    setBusy(true)
    setError('')
    try {
      await originalSave.current(next, () => {
        if (!mounted.current) return Promise.resolve('cancel')
        setConflict(true)
        return new Promise<Choice>(r => { resolve.current = r })
      })
      if (mounted.current) finish()
    } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : 'The property could not be saved.')
    } finally {
      working.current = false
      if (mounted.current) setBusy(false)
    }
  }
  function submit() {
    if (kind === 'number' && text.trim() && !Number.isFinite(Number(text))) {
      setError('Enter a number.')
      return
    }
    const next = kind === 'list' ? (text.trim() ? [...items, text.trim()] : items)
      : kind === 'number' ? (text.trim() ? Number(text) : null)
      : kind === 'date' && !text ? null : text
    void commit(next)
  }
  function keys(e: KeyboardEvent) {
    if (e.key === 'Escape' && !busy) { e.preventDefault(); e.stopPropagation(); cancel() }
  }

  if (kind === 'unsupported') return <span title="Edit this value in Markdown" className="break-words text-ink-3">{String(value ?? 'Structured YAML')}</span>
  return <div className="min-w-0" onKeyDown={keys}>
    {conflict ? <div role="alert" className="rounded-md bg-warn-soft p-2 text-[12px] text-ink">
      <p className="font-medium">This note changed on disk</p>
      <p className="mt-0.5">Choose which value to use for {name}.</p>
      <div className="mt-1.5 flex flex-wrap gap-3 font-medium"><button className="text-link" onClick={() => choose('mine')}>Keep mine</button><button onClick={() => choose('theirs')}>Use theirs</button></div>
    </div> : kind === 'boolean' ? <button ref={trigger} type="button" role="switch" aria-checked={value === true} aria-label={editLabel} disabled={disabled || busy}
      className="inline-flex min-h-7 items-center gap-2 rounded px-1.5 text-[12px] text-ink-2 hover:bg-hover"
      onClick={() => { originalSave.current = onSave; void commit(!value) }}>
      <span aria-hidden className={cn('flex h-3.5 w-6 items-center rounded-full border border-line px-0.5', value ? 'justify-end bg-link' : 'bg-surface-2')}><i className={cn('size-2 rounded-full', value ? 'bg-white' : 'bg-ink-3')} /></span>{value ? 'True' : 'False'}
    </button> : editing ? <form className="flex flex-wrap items-center gap-1" onSubmit={e => { e.preventDefault(); submit() }}>
      {kind === 'list' && items.map((item, i) => <span key={i} className={chipClass}><span className="break-all">{item}</span><button disabled={busy} type="button" aria-label={'Remove ' + item} onClick={() => setItems(items.filter((_, n) => i !== n))}><X className="size-3" /></button></span>)}
      <input autoFocus aria-label={name + ' value'} disabled={busy} className={inputClass + ' w-28 flex-1'} type={kind === 'number' ? 'number' : kind === 'date' ? 'date' : 'text'} step={kind === 'number' ? 'any' : undefined}
        value={text} placeholder={kind === 'list' ? 'Add an item' : undefined} onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (kind === 'list' && e.key === 'Enter' && text.trim()) { e.preventDefault(); setItems([...items, text.trim()]); setText('') } }} />
      <button aria-label={'Save ' + name} disabled={busy} type="submit" className={iconButton + ' text-link'}><Check className="size-4" /></button>
      <button aria-label={'Cancel editing ' + name} disabled={busy} type="button" onClick={cancel} className={iconButton}><X className="size-3.5" /></button>
    </form> : <button ref={trigger} type="button" aria-label={editLabel} disabled={disabled || busy} onClick={begin}
      className="flex min-h-7 w-full flex-wrap items-center gap-1 rounded-md px-1.5 text-left text-[12.5px] text-ink hover:bg-hover focus-visible:ring-1 focus-visible:ring-link">
      {Array.isArray(value) && value.length ? value.map((item, i) => <span key={i} className={chipClass + ' break-all'}>{item}</span>) : <span className="break-words">{value === null || value === '' || Array.isArray(value) ? '—' : String(value)}</span>}
    </button>}
    {error && <p role="alert" className="mt-1 text-[11.5px] text-bad">{error}</p>}
  </div>
}

type EditableKind = Exclude<Property['kind'], 'unsupported'>
const emptyValues: Record<EditableKind, PropertyValue> = { text: '', date: '', number: null, boolean: false, list: [] }

export function PropertiesFields({note, draft, onDraft, onSaved, expanded, onToggle}: {
  note: CortexNote
  draft?: string
  onDraft: (next: string) => void
  onSaved: (updated: CortexNote) => void
  expanded: boolean
  onToggle: () => void
}) {
  const content = draft ?? note.content
  const current = useRef({draft, onDraft})
  current.current = {draft, onDraft}
  const parsed = useMemo(() => {
    try { return { fields: readProperties(content), error: '' } }
    catch (e) { return { fields: [], error: e instanceof Error ? e.message : 'The YAML header could not be read.' } }
  }, [content])
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [kind, setKind] = useState<EditableKind>('text')
  const [pending, setPending] = useState<Property | null>(null)
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [suggestError, setSuggestError] = useState(false)
  const listId = useId()
  const sectionId = useId()
  useEffect(() => {
    if (!adding) return
    let live = true
    setSuggestError(false)
    void api.cortexPropertyIndex().then(rows => {
      if (live) setSuggestions([...new Set(rows.flatMap(row => row.propertyNames))].sort((a,b) => a.localeCompare(b)))
    }, () => { if (live) setSuggestError(true) })
    return () => { live = false }
  }, [adding])
  const fields = parsed.fields
  const disabled = note.truncated || !!parsed.error
  const updated = fields.find(p => p.name === 'updated')?.value
  const exists = fields.some(p => p.name === name.trim())
  const save = (fieldName: string): Commit => async (value, choose) => {
    if (current.current.draft !== undefined) current.current.onDraft(writeProperty(current.current.draft, fieldName, value))
    else onSaved(await saveProperty(note, fieldName, value, choose))
    setPending(null)
  }
  return <section aria-label="Note properties" className="mt-3 text-[12px]">
    <div className="flex flex-wrap items-center gap-3 text-ink-3">
      <button type="button" onClick={onToggle} aria-expanded={expanded} aria-controls={sectionId} className="inline-flex h-7 items-center gap-1.5 rounded-md px-1 font-medium hover:bg-hover hover:text-ink">
        <ChevronDown className={cn('size-3.5 transition-transform', !expanded && '-rotate-90')} />Properties</button>
      {!expanded && typeof updated === 'string' && <span>Updated {updated}</span>}
    </div>
    {expanded && <div id={sectionId} className="mt-1 overflow-hidden rounded-lg border border-line">
      {parsed.error && <p role="alert" className="px-3 py-2 text-warn">{parsed.error}</p>}
      {note.truncated && <p className="px-3 py-2 text-ink-3">This note is too long to edit here.</p>}
      <dl className="divide-y divide-line">{[...fields, ...(pending && !fields.some(p => p.name === pending.name) ? [pending] : [])].map(field => {
        const Icon = icons[field.kind]
        return <div key={field.name} className="grid grid-cols-[minmax(90px,31%)_minmax(0,1fr)] items-baseline gap-2 px-3 py-1">
          <dt title={field.name} className="flex min-h-7 items-center gap-2 text-ink-3"><Icon className="size-3.5 shrink-0" /><span className="break-all">{field.name}</span></dt>
          <dd className="min-w-0"><PropertyCell property={field} onSave={save(field.name)} disabled={disabled} initialEdit={field === pending} onCancel={() => setPending(null)} /></dd>
        </div>
      })}</dl>
      {adding ? <form className="flex flex-wrap items-center gap-1.5 border-t border-line p-2" onSubmit={e => {
        e.preventDefault()
        if (!name.trim() || exists) return
        setAdding(false)
        setPending({name: name.trim(), kind, value: emptyValues[kind]})
      }}>
        <input autoFocus list={listId} aria-label="Property name" placeholder="Property name" className={inputClass + ' w-32 flex-1'} value={name} onChange={e => setName(e.target.value)} />
        <datalist id={listId}>{suggestions.filter(n => !fields.some(p => p.name === n)).map(n => <option key={n} value={n} />)}</datalist>
        <select aria-label="Property type" value={kind} onChange={e => setKind(e.target.value as EditableKind)} className={inputClass}>
          {Object.keys(emptyValues).map(k => <option key={k} value={k}>{k[0].toUpperCase()+k.slice(1)}</option>)}</select>
        <button disabled={exists || !name.trim()} type="submit" className="rounded-md px-2 py-1 text-link disabled:text-ink-3">Continue</button>
        <button type="button" aria-label="Cancel adding a property" className={iconButton} onClick={() => setAdding(false)}><X className="size-3.5" /></button>
        {exists && <span className="basis-full text-ink-3">This property is already on the note.</span>}
        {suggestError && <span className="basis-full text-ink-3">Library suggestions could not be loaded.</span>}
      </form> : !disabled && <button type="button" onClick={() => { setPending(null); setName(''); setKind('text'); setAdding(true) }} className="flex w-full items-center gap-2 border-t border-line px-3 py-2 text-left text-ink-3 hover:bg-hover hover:text-ink"><Plus className="size-3.5" />Add a property</button>}
    </div>}
  </section>
}
