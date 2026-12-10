import { useEffect, useRef, useState } from 'react'
import { useCortex, folderOf } from './cortexStore'
import { cleanName, createNote } from './noteActions'

/** A small popover that names a new note and opens it for writing. */
export function NewNote({ onClose }: { onClose(): void }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  const note = useCortex((s) => s.note)
  const folder = note ? folderOf(note) : ''

  useEffect(() => ref.current?.focus(), [])

  const create = async (): Promise<void> => {
    if (!cleanName(name) || busy) return
    setBusy(true)
    // Never overwrites: a note with that name already there is opened instead.
    const p = await createNote(name, folder, null)
    setBusy(false)
    if (p) onClose()
  }

  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div className="no-drag absolute top-9 right-0 z-50 w-[300px] animate-pop rounded-[12px] bg-raised p-3 shadow-pop">
        <div className="text-[12px] font-medium text-ink-3">New note{folder ? ` in ${folder.replace(/\//g, ' › ')}` : ''}</div>
        <input
          ref={ref}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void create()
            if (e.key === 'Escape') onClose()
          }}
          placeholder="Name of the note"
          className="selectable mt-2 h-9 w-full rounded-[10px] bg-surface-2 px-3 text-[13px] text-ink shadow-[inset_0_0_0_1px_var(--line)] outline-none placeholder:text-ink-3 focus:shadow-[inset_0_0_0_1px_var(--line-2),0_0_0_3px_color-mix(in_oklab,var(--link)_18%,transparent)]"
        />
        <div className="mt-2 text-[11.5px] text-ink-3">Enter creates it and opens it for writing.</div>
      </div>
    </>
  )
}
