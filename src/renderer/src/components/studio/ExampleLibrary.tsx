import { useEffect, useId, useState } from 'react'
import { filmCriteria } from '@shared/film-scan'
import { readProjectScopes } from '@shared/project-scope'
import { useStore } from '@/store'
import { Button, Segmented } from '../ui'
import { ExamplePair } from './ExamplePair'
import { exampleProject, nestedProjects } from './example-project'
import { examplesKey, forgetAll, pairLine, readExamples, reject, remove, restore, retire, turnOff, turnOn, type Changed, type CreativeExample, type ExampleStatus, type ExampleStore, type Refused } from './examples'
import { SYNC, useExamples } from './useExamples'

const criterion = (k: string): string => (filmCriteria as Record<string, string>)[k] ?? k
const day = (at: number): string => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const short = (s: string): string => (s.length > 60 ? s.slice(0, 57).trimEnd() + '…' : s)

const TABS: { value: ExampleStatus; label: string; empty: string }[] = [
  { value: 'active', label: 'In use', empty: 'No example is in use. Keep one after a blind comparison, once the names are revealed.' },
  { value: 'rejected', label: 'Rejected', empty: 'Nothing rejected.' },
  { value: 'retired', label: 'Retired', empty: 'Nothing retired.' },
  { value: 'superseded', label: 'Replaced', empty: 'Nothing replaced.' },
]

/** The project's creative examples, on Studio's comparison start screen: turn them on or off, look back, change or delete. */
export function ExampleLibrary({ chatId }: { chatId: string }) {
  const ex = useExamples(chatId)
  const uid = useId()
  const [tab, setTab] = useState<ExampleStatus>('active')
  const [watching, setWatching] = useState<string | null>(null)
  const [sure, setSure] = useState(false)
  const [error, setError] = useState('')
  const [said, setSaid] = useState('')

  function act(f: (s: ExampleStore) => Changed | Refused, done: string): void {
    const err = ex.run(f)
    setError(err)
    setSaid(err ? '' : done)
    setSure(false)
  }
  function undo(): void {
    const err = ex.takeBack()
    setError(err)
    setSaid(err ? '' : 'Undone.')
  }

  const kept = ex.store.examples
  const status = (
    <>
      {error && (
        <p role="alert" className="mt-2 text-xs text-warn">
          {error}
        </p>
      )}
      <p role="status" className="mt-1 text-xs text-ink-2">
        {said}
        {said && ex.last && (
          <>
            {' '}
            <button type="button" className="text-[var(--link)] hover:underline" onClick={undo}>
              Undo
            </button>
          </>
        )}
      </p>
    </>
  )
  const deleteAll = sure ? (
    <span className="flex flex-wrap items-center gap-1.5 text-xs">
      <span>
        Delete all {kept.length} kept for {ex.name}?
      </span>
      <Button size="sm" variant="danger" onClick={() => act(forgetAll, 'All examples of this project deleted, and examples turned off.')}>
        Delete all
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setSure(false)}>
        Keep them
      </Button>
    </span>
  ) : (
    <Button size="sm" variant="ghost" onClick={() => setSure(true)}>
      Delete all for this project
    </Button>
  )

  if (ex.blocked) {
    return (
      <section aria-labelledby={`${uid}-h`} className="mt-7 border-t border-line pt-4">
        <h4 id={`${uid}-h`} className="mb-1 text-xs font-semibold text-ink-2">
          Creative examples
        </h4>
        <p className="text-xs text-ink-3">{ex.blocked}</p>
      </section>
    )
  }

  if (!ex.store.on) {
    return (
      <section aria-labelledby={`${uid}-h`} className="mt-7 border-t border-line pt-4">
        <h4 id={`${uid}-h`} className="mb-1 text-xs font-semibold text-ink-2">
          Creative examples for {ex.name}
        </h4>
        <p className="text-[13px] leading-relaxed text-ink-2">
          After a blind comparison you can keep your choice as an example for this project: the moment you preferred, the one it beat, and why. A later edit here offers the examples that fit, and you decide whether each goes into your draft. They stay on this computer; an agent sees one only when you add it to a draft and send that message.
        </p>
        {kept.length > 0 && <p className="mt-1 text-xs text-ink-3">{kept.length === 1 ? 'One example is kept but not used while examples are off.' : `${kept.length} examples are kept but not used while examples are off.`}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <Button size="sm" onClick={() => act(turnOn, `Examples are on for ${ex.name}.`)}>
            Turn on for {ex.name}
          </Button>
          {kept.length > 0 && deleteAll}
        </div>
        <Nested key={ex.project} chatId={chatId} project={ex.project} name={ex.name} />
        {status}
      </section>
    )
  }

  const count = (s: ExampleStatus): number => kept.filter((e) => e.status === s).length
  const list = kept.filter((e) => e.status === tab)
  const find = (id?: string): CreativeExample | undefined => (id ? kept.find((e) => e.id === id) : undefined)

  return (
    <section aria-labelledby={`${uid}-h`} className="mt-7 border-t border-line pt-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h4 id={`${uid}-h`} className="text-xs font-semibold text-ink-2">
          Examples for {ex.name}
        </h4>
        <Segmented value={tab} onChange={(v) => { setTab(v); setWatching(null) }} options={TABS.map((t) => ({ value: t.value, label: t.label, badge: count(t.value), dim: !count(t.value) }))} />
      </div>
      {list.length ? (
        <ul aria-label={`${TABS.find((t) => t.value === tab)?.label} examples`}>
          {list.map((e) => {
            const active = e.status === 'active'
            const by = find(e.supersededBy)
            const meta = [
              e.criteria.length ? `won on ${e.criteria.map(criterion).join(', ')}` : '',
              `kept ${day(e.createdAt)}`,
              e.drafted ? (e.drafted.count === 1 ? 'added to 1 draft' : `added to ${e.drafted.count} drafts`) : '',
            ].filter(Boolean)
            return (
              <li key={e.id} className="border-t border-line py-2.5 first:border-t-0">
                <p className="text-[13px] leading-snug text-ink [overflow-wrap:anywhere]">{e.lesson}</p>
                <p className="mt-0.5 text-xs text-ink-2 [overflow-wrap:anywhere]">{pairLine(e)}</p>
                <p className="mt-0.5 text-xs text-ink-3 first-letter:uppercase">{meta.join(' · ')}</p>
                {e.note && <p className="mt-0.5 text-xs text-ink-3 [overflow-wrap:anywhere]">Your note: {e.note}</p>}
                {e.status === 'superseded' && <p className="mt-0.5 text-xs text-ink-3 [overflow-wrap:anywhere]">{by ? `Replaced by “${short(by.lesson)}”` : 'Replaced by a newer example.'}</p>}
                <div className="mt-1 flex flex-wrap gap-1">
                  <Button size="sm" variant="ghost" aria-expanded={watching === e.id} onClick={() => setWatching(watching === e.id ? null : e.id)}>
                    {watching === e.id ? 'Hide the pair' : 'Watch the pair'}
                  </Button>
                  {active ? (
                    <>
                      <Button size="sm" variant="ghost" title="It was right, but it no longer applies" onClick={() => act((s) => retire(s, e.id, Date.now()), 'Example retired.')}>
                        Retire
                      </Button>
                      <Button size="sm" variant="ghost" title="The lesson was wrong" onClick={() => act((s) => reject(s, e.id, Date.now()), 'Example rejected.')}>
                        Reject
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={() => act((s) => restore(s, e.id, Date.now()), 'Example back in use.')}>
                      Use again
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" aria-label={`Delete the example “${short(e.lesson)}”`} onClick={() => act((s) => remove(s, e.id), 'Example deleted.')}>
                    Delete
                  </Button>
                </div>
                {watching === e.id && <ExamplePair example={e} />}
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="text-xs text-ink-3">{TABS.find((t) => t.value === tab)?.empty}</p>
      )}
      <p className="mt-3 text-xs leading-relaxed text-ink-3">Kept on this computer for {ex.name} only. Agents never read them: an example reaches the team only as words you add to a draft and send.</p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <Button size="sm" variant="ghost" onClick={() => act(turnOff, 'Examples are off. What is kept stays, unused.')}>
          Turn off
        </Button>
        {kept.length > 0 && deleteAll}
      </div>
      <Nested key={ex.project} chatId={chatId} project={ex.project} name={ex.name} />
      {status}
    </section>
  )
}

type Found = { key: string; raw: string; count: number }

/**
 * Examples kept in folders inside this project before the person made it one project (Memory › Project
 * folders) are not used here. They are counted, and can be deleted from here, with an undo.
 */
function Nested({ project, name, chatId }: { project: string; name: string; chatId: string }) {
  const scopes = useStore(s => s.settings.memoryProjectScopes)
  const [found, setFound] = useState<Found[]>([])
  const [gone, setGone] = useState<Found[] | null>(null)
  const [sure, setSure] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const look = (): void => {
      setSure(false)
      try {
        const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) || '')
        setFound(
          nestedProjects(keys, project, scopes)
            .map((p) => {
              const key = examplesKey(p)
              const raw = localStorage.getItem(key) || ''
              return { key, raw, count: readExamples(raw, p).examples.length }
            })
            .filter((n) => n.count > 0),
        )
      } catch {
        setFound([])
      }
    }
    look()
    window.addEventListener('storage', look)
    window.addEventListener(SYNC, look)
    return () => {
      window.removeEventListener('storage', look)
      window.removeEventListener(SYNC, look)
    }
  }, [project, scopes])

  // The project could have been regrouped or another window could have changed
  // a store since these rows appeared. Never delete or restore over a newer copy.
  function unchanged(rows: Found[], restoring: boolean): boolean {
    const state = useStore.getState()
    const current = readProjectScopes(state.settings)
    const chat = state.chats.find(c => c.id === chatId)
    if (exampleProject(chat, current, s => s).project !== project) return false
    const allowed = new Set(nestedProjects(rows.map(n => n.key), project, current).map(examplesKey))
    return rows.every(n => allowed.has(n.key) && localStorage.getItem(n.key) === (restoring ? null : n.raw))
  }

  function drop(): void {
    try {
      if (!unchanged(found, false)) {
        setSure(false)
        return setError('The project or its examples changed. Reopen Studio to check the current selection.')
      }
      for (const n of found) localStorage.removeItem(n.key)
    } catch {
      return setError('Could not delete them. Try again.')
    }
    setGone(found)
    setFound([])
    setSure(false)
    setError('')
    window.dispatchEvent(new CustomEvent(SYNC, { detail: '' }))
  }
  function back(): void {
    try {
      if (!gone || !unchanged(gone, true)) return setError('The project or its examples changed. Nothing was restored.')
      for (const g of gone || []) localStorage.setItem(g.key, g.raw)
    } catch {
      return setError('This window’s storage is full: they were not put back.')
    }
    setGone(null)
    setError('')
    window.dispatchEvent(new CustomEvent(SYNC, { detail: '' }))
  }

  if (!found.length && !gone) return null
  const total = found.reduce((n, f) => n + f.count, 0)
  return (
    <div className="mt-3 rounded-lg bg-surface-2 px-2.5 py-2 text-xs text-ink-2">
      {found.length > 0 && (
        <>
          <p className="leading-relaxed">
            {total === 1 ? 'One example was' : `${total} examples were`} kept in folders inside {name} before it became one project, so {total === 1 ? 'it is' : 'they are'} not used here.
          </p>
          {sure ? (
            <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span>Delete {total === 1 ? 'it' : `all ${total}`}?</span>
              <Button size="sm" variant="danger" onClick={drop}>
                Delete
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSure(false)}>
                Keep
              </Button>
            </span>
          ) : (
            <Button size="sm" variant="ghost" className="mt-1" onClick={() => setSure(true)}>
              Delete {total === 1 ? 'it' : 'them'}
            </Button>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="mt-1 text-warn">
          {error}
        </p>
      )}
      <p role="status" className="mt-1">
        {gone && (
          <>
            Deleted the examples kept in its folders.{' '}
            <button type="button" className="text-[var(--link)] hover:underline" onClick={back}>
              Undo
            </button>
          </>
        )}
      </p>
    </div>
  )
}
