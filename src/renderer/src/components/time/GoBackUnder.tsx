import { Redo2, Undo2 } from 'lucide-react'
import type { UndoRequest } from '@shared/undo'
import { openTime, useTimeUi } from './state'

/** The one quiet control under the lead's answer: leads to the line, at the moment before this request. */
export function GoBackUnder({ request, className }: { request: UndoRequest; className: string }) {
  const aside = useTimeUi((s) => !!s.lines[request.chatId]?.moments.find((m) => m.id === request.id)?.aside) || (request.state === 'undone' && !request.rest)
  // Said plainly where this folder cannot be kept, rather than leaving a button missing without a word.
  if (!request.files) return request.why ? <span className="fin-note" title={request.why}>{/still being read/.test(request.why) ? 'No way back for this request: the project is still being read' : 'No way back for this request'}</span> : null
  return aside ? (
    <button type="button" className={className} data-go-back="forward" onClick={() => openTime(request.chatId, { at: request.id, ask: true })} title="You went back on this. It is kept, and can come back.">
      <Redo2 aria-hidden /> Bring this back
    </button>
  ) : (
    <button type="button" className={className} data-go-back onClick={() => openTime(request.chatId, { before: request.id, ask: true })} title="Shows how things were before this request. You read what changes before anything does.">
      <Undo2 aria-hidden /> Go back
    </button>
  )
}
