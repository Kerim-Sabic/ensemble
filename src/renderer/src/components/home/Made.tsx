// Made (10.0), a page of Home: what came of every chat, as it looks, the newest first and by when, with a search. The
// pictures the team made (the Library of 9.0) are its other half, behind a switch.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Package, Search, X } from 'lucide-react'
import type { Thing } from '@shared/thing'
import { useStore } from '@/store'
import { api, folderLabel, relative } from '@/lib/util'
import { LibraryView } from '../LibraryView'
import { Segmented, Spinner } from '../ui'
import { openThing } from '../thing/act'
import { ThingPicture } from '../thing/ThingPicture'
import { nothingMade } from './front'
import { madeGroups, saysAll } from './when-made'
import { useReady } from './needs'
import './front.css'

type Half = 'all' | 'pictures'
/** Which half this window was left on. */
let left: Half = 'all'

/** As many chats as are asked about at once (main/preview/things.ts answers for 40 at most), and shown before more are asked for. */
const STEP = 32

/** What came of these chats: what is known already, and the rest asked for a batch at a time. `reading` until every one of them has an answer. */
function useMade(ids: string[]): { things: Thing[]; reading: boolean } {
  const all = useStore((s) => s.things)
  const missing = ids.find((id) => all[id] === undefined)
  useEffect(() => {
    if (!missing) return
    let on = true
    const batch = ids.filter((id) => useStore.getState().things[id] === undefined).slice(0, STEP)
    const none = Object.fromEntries(batch.map((id) => [id, null]))
    const put = (list: Thing[]): void => {
      // What came by itself meanwhile is newer.
      if (on) useStore.setState((s) => ({ things: { ...none, ...Object.fromEntries(list.map((t) => [t.chatId, t])), ...Object.fromEntries(Object.entries(s.things).filter(([, t]) => t !== undefined)) } }))
    }
    void api.things(batch).then(put, () => put([]))
    return () => {
      on = false
    }
  }, [missing, ids])
  return { things: useMemo(() => ids.flatMap((id) => (all[id] ? [all[id]!] : [])), [all, ids]), reading: !!missing }
}

/** A chat named after the one thing it made: its name is not said a second time under the thing. */
const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().replace(/[.…]+$/, '').toLowerCase()

function Card({ thing, fresh, where }: { thing: Thing; fresh: boolean; where: string }) {
  return (
    <button type="button" className="made-one" data-made={thing.kind} title={thing.chat} onClick={() => void openThing(thing)}>
      <ThingPicture thing={thing} />
      <span className="front-name">{thing.shownId ? thing.name : thing.headline}</span>
      <span className="front-when">{fresh && <b>New</b>}{relative(thing.at)} · {thing.shownId && !same(thing.name, thing.chat) ? thing.chat : where}</span>
    </button>
  )
}

function Everything({ query }: { query: string }) {
  const chats = useStore((s) => s.chats)
  const known = useStore((s) => s.things)
  const home = useStore((s) => s.env.home)
  const ready = useReady()
  const fresh = useMemo(() => new Set(ready.map((w) => w.chatId)), [ready])
  const [most, setMost] = useState(STEP)
  const end = useRef<HTMLDivElement>(null)
  const byId = useMemo(() => new Map(chats.map((c) => [c.id, c])), [chats])
  const list = useMemo(() => {
    const made = chats.filter((c) => !c.watchId && !!c.snippet).sort((a, b) => b.updatedAt - a.updatedAt)
    if (!query) return made
    return made.filter((c) => { const t = known[c.id]; return saysAll(query, c.title, c.snippet, c.cwd, t?.name, t?.headline, t?.line) })
  }, [chats, query, known])
  const sig = list.slice(0, most).map((c) => c.id).join(' ')
  const ids = useMemo(() => (sig ? sig.split(' ') : []), [sig])
  const { things: all, reading } = useMade(ids)
  const things = useMemo(() => all.filter((t) => !nothingMade(t)), [all])
  const groups = useMemo(() => madeGroups(things, Date.now()), [things])
  const more = list.length > most
  // Nearing the end asks for the next ones.
  useEffect(() => {
    const el = end.current
    if (!el || !more || reading) return
    const look = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setMost((n) => n + STEP), { rootMargin: '600px' })
    look.observe(el)
    return () => look.disconnect()
  }, [more, reading, things.length])

  if (!things.length) {
    if (reading) return <p className="flex animate-fade-in items-center gap-2 py-16 text-[13px] text-ink-3 [animation-delay:.4s]" role="status"><Spinner /> Gathering what was made…</p>
    return (
      <div className="mx-auto max-w-[380px] py-16 text-center" data-made-none>
        <span className="mx-auto flex size-11 items-center justify-center rounded-[14px] text-ink-3 shadow-[inset_0_0_0_1px_var(--line)]"><Package className="size-5" strokeWidth={1.7} /></span>
        <p className="mt-4 text-[15px] font-semibold">{query ? `Nothing found for “${query}”` : 'Nothing made yet'}</p>
        <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2">{query ? 'It looks at names, at what was said last and at the project.' : 'Pages, documents, pictures and answers are collected here as the team finishes them.'}</p>
      </div>
    )
  }
  return (
    <>
      {groups.map((g) => (
        <section key={g.when} aria-label={g.when} className="made-when">
          <h2>{g.when}</h2>
          <div className="made-grid">
            {g.things.map((t) => <Card key={t.chatId} thing={t} fresh={fresh.has(t.chatId)} where={folderLabel(byId.get(t.chatId)?.cwd || '', home)} />)}
          </div>
        </section>
      ))}
      <div ref={end} className="flex h-10 items-center text-[12px] text-ink-3">{more && <><Spinner className="mr-2" /> More from before…</>}</div>
    </>
  )
}

export function Made() {
  const [half, setHalfState] = useState<Half>(left)
  const setHalf = (h: Half): void => {
    left = h
    setHalfState(h)
  }
  const [query, setQuery] = useState('')
  return (
    <div className="page-ground flex h-full flex-col bg-surface-2">
      <div className="home-frame" data-head="">
      <header className="home-col flex flex-wrap items-start gap-x-4 gap-y-3 pt-6 pb-1">
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.025em]">Made for you</h1>
          <p className="made-says mt-1 truncate text-[13px] text-ink-2" data-half={half}>{half === 'all' ? 'What each chat made, newest first.' : 'Every picture the team has made.'}</p>
        </div>
        {half === 'all' && (
          <label className="relative flex h-8 w-[min(260px,100%)] items-center">
            <Search aria-hidden className="pointer-events-none absolute left-2.5 size-3.5 text-ink-4" />
            <input
              type="search"
              data-made-search
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Escape' || !query) return
                e.stopPropagation()
                setQuery('')
              }}
              placeholder="Find something made"
              aria-label="Find something the team made"
              className="selectable h-8 w-full rounded-[9px] bg-surface pr-8 pl-8 text-[12.5px] shadow-[inset_0_0_0_1px_var(--line-2)] outline-none placeholder:text-ink-3 focus:shadow-[inset_0_0_0_1.5px_var(--link)] [&::-webkit-search-cancel-button]:hidden"
            />
            {query && <button type="button" aria-label="Clear the search" onClick={() => setQuery('')} className="absolute right-1.5 flex size-5 items-center justify-center rounded-[5px] text-ink-4 hover:bg-hover hover:text-ink"><X className="size-3" /></button>}
          </label>
        )}
        <Segmented<Half> value={half} onChange={setHalf} options={[{ value: 'all', label: 'Everything' }, { value: 'pictures', label: 'Pictures' }]} />
      </header>
      </div>
      {half === 'pictures' ? (
        <div className="min-h-0 flex-1"><LibraryView /></div>
      ) : (
        <div className="home-frame min-h-0 flex-1">
          <div className="home-col pt-3 pb-8"><Everything query={query.trim()} /></div>
        </div>
      )}
    </div>
  )
}
