import { memo, useEffect, useId, useRef, useState } from 'react'
import { Bookmark, ChevronDown } from 'lucide-react'
import type { MemoryNote } from '@shared/types'
import { fromHand, notedLine } from '@shared/own-words'
import { useStore } from '@/store'
import { api, cn } from '@/lib/util'
import './noted.css'

/** How long the line has to stand on the start page before it counts as read. */
const READ_MS = 2500

/** Takes one note away for good, or puts it back while the line is still there. */
function Away({ note }: { note: MemoryNote }) {
  const run = useStore((s) => s.run)
  const gone = note.status !== 'active'
  return (
    <button type="button" className="noted-act" aria-label={gone ? `Put back: ${note.title}` : `Remove: ${note.title}`} onClick={() => void (gone ? run(api.undoMemory(note.id)) : run(api.deleteMemory(note.id)))}>
      {gone ? 'Undo' : 'Remove'}
    </button>
  )
}

/**
 * What the app noted in the person's own words, said once, where they are next: under the message they just sent, or on
 * the start page. One press takes a note away for good. Several stand in one line that opens.
 */
export const NotedLine = memo(function NotedLine({ ids, earlier = false, live = false }: { ids: string[]; earlier?: boolean; live?: boolean }) {
  const memory = useStore((s) => s.memory)
  const setView = useStore((s) => s.setView)
  const [open, setOpen] = useState(false)
  const list = useId()
  const notes = ids.map((id) => memory.find((n) => n.id === id)).filter((n): n is MemoryNote => !!n && n.status !== 'forgotten')
  if (!notes.length) return null
  const one = notes.length === 1 && !earlier ? notes[0] : null
  const left = notes.filter((n) => n.status === 'active')
  const words = one ? (left.length ? notedLine([one.title], false, fromHand([one])) : `Removed: ${one.title}`) : left.length ? notedLine(left.map((n) => n.title), earlier, fromHand(left)) : 'Removed. None of them is used.'
  return (
    <div className="noted" data-noted={notes.length} role={live ? 'status' : undefined}>
      <div className="noted-line">
        <Bookmark aria-hidden className="noted-icon" strokeWidth={1.9} />
        {one ? (
          <>
            <span className="noted-words selectable" title={one.body}>{words}</span>
            <Away note={one} />
          </>
        ) : (
          <button type="button" className="noted-open" aria-expanded={open} aria-controls={list} onClick={() => setOpen(!open)}>
            <span className="noted-words">{words}</span>
            <ChevronDown aria-hidden className={cn('noted-chev', open && 'is-open')} strokeWidth={2} />
          </button>
        )}
      </div>
      {!one && open && (
        <div id={list} className="noted-list">
          <ul>
            {notes.map((n) => (
              <li key={n.id} data-gone={n.status !== 'active' || undefined}>
                <span className="noted-body selectable">{n.body}</span>
                <Away note={n} />
              </li>
            ))}
          </ul>
          <button type="button" className="noted-all" onClick={() => setView('memory')}>See everything it knows</button>
        </div>
      )}
    </div>
  )
})

/** The same line on the start page, for what no chat has said yet. It stays while the page is open, and is said once. */
export function NotedHome() {
  const memory = useStore((s) => s.memory)
  const on = useStore((s) => s.settings.memoryEnabled)
  const [ids, setIds] = useState<string[]>([])
  const earlier = useRef(false)
  const fresh = memory.filter((n) => n.untold && n.status === 'active' && !ids.includes(n.id))
  const key = fresh.map((n) => n.id).join(' ')
  useEffect(() => {
    if (!key) return
    earlier.current = ids.length ? earlier.current && fresh.every((n) => n.untold === 'earlier') : fresh.every((n) => n.untold === 'earlier')
    setIds((was) => [...was, ...key.split(' ').filter((id) => !was.includes(id))])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  // Read once it has stood there a moment in a window somebody can see. Before that, the next chat says it.
  const shown = ids.join(' ')
  useEffect(() => {
    if (!shown || !on) return
    let t: ReturnType<typeof setTimeout> | undefined
    const wait = (): void => {
      clearTimeout(t)
      if (document.visibilityState === 'visible') t = setTimeout(() => void api.toldMemory(shown.split(' ')), READ_MS)
    }
    wait()
    document.addEventListener('visibilitychange', wait)
    return () => {
      clearTimeout(t)
      document.removeEventListener('visibilitychange', wait)
    }
  }, [shown, on])
  if (!on || !ids.length) return null
  return <div className="noted-home"><NotedLine ids={ids} earlier={earlier.current} live /></div>
}
