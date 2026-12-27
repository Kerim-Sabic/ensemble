import { useMemo } from 'react'
import { useStore } from '@/store'
import { openShare } from '../rooms/Rooms'
import { hereWords } from './here-words'

/** The other person, on Home. It asks nothing of anybody: a finished piece can wait, so it is not among what needs you. */
export function Here() {
  const chats = useStore((s) => s.chats)
  const rows = useMemo(() => {
    const seen = new Set<string>()
    // One line for a project, however many chats are in it.
    return chats.flatMap((c) => {
      const words = c.shared && hereWords(c.shared)
      if (!words || seen.has(c.shared!.projectId)) return []
      seen.add(c.shared!.projectId)
      return [{ id: c.id, words, name: c.shared!.name, on: !!c.shared!.online?.length }]
    }).slice(0, 2)
  }, [chats])
  if (!rows.length) return null
  return (
    <div className="home-here" data-part="here">
      {rows.map((r) => (
        <button key={r.id} type="button" title={`Open "${r.name}", which you share`} onClick={() => openShare(r.id)}>
          <i aria-hidden data-on={r.on || undefined} />{r.words} <span>in {r.name}</span>
        </button>
      ))}
    </div>
  )
}
