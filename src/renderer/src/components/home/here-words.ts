// Somebody else in a shared project (10.0), in one quiet line: who is here now, and what they finished for this person.
import type { ChatShared } from '@shared/rooms'

const MOST = 2

/** Null when there is nothing to say: nobody is here and nothing waits to be looked at. */
export function hereWords(s: ChatShared): string | null {
  const on = s.online || []
  const n = s.arrived || 0
  if (!s.space || (!on.length && !n)) return null
  const names = on.length > MOST ? `${on.slice(0, MOST).join(', ')} and ${on.length - MOST} more` : on.join(' and ')
  return [on.length && `${names} ${on.length === 1 ? 'is' : 'are'} here`, n && `${n} finished ${n === 1 ? 'piece' : 'pieces'} for you`].filter(Boolean).join(' · ')
}
