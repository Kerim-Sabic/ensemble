import { useMemo } from 'react'
import { useStore, type State } from '@/store'
import { useWants } from '@/lib/goto'
import { atWorkIn, needCount, needsPerson, type Want } from '@/lib/travel'
import { readyToRead } from './order'

// What needs the person, and what is ready to be read: the one answer for the start page, the sidebar, Mission
// control and its Inbox. It comes from the list Alt+J walks (lib/goto.ts). Nobody counts for themselves.

let seen: { agents: State['agents']; sig: string } | undefined
/** The chats in which somebody is at work and not merely waiting for an answer, as text that changes only when the set does. */
const atWork = ({ agents }: State): string => {
  if (seen?.agents === agents) return seen.sig
  seen = { agents, sig: [...atWorkIn(agents)].sort().join('\u0001') }
  return seen.sig
}

/** The chats somebody works in right now, sorted. The same array until the set changes. */
export function useAtWork(): string[] {
  const sig = useStore(atWork)
  return useMemo(() => (sig ? sig.split('\u0001') : []), [sig])
}

/** Everything that waits for the person, most pressing first, one entry per chat. */
export function useNeeds(): Want[] {
  const wants = useWants()
  return useMemo(() => wants.filter(needsPerson), [wants])
}

/** The number of it, the same everywhere. */
export const useNeedCount = (): number => needCount(useWants())

/** The chats whose last job was stopped before it was finished, as far as the window knows. */
export function useStopped(): ReadonlySet<string> {
  const sig = useStore((s) => Object.values(s.things).filter((t) => t?.state === 'stopped').map((t) => t!.chatId).sort().join('\u0001'))
  return useMemo(() => new Set(sig ? sig.split('\u0001') : []), [sig])
}

/** Replies nobody has read yet, from chats at rest. */
export function useReady(): Extract<Want, { kind: 'chat' }>[] {
  const wants = useWants()
  const on = useAtWork()
  const stopped = useStopped()
  return useMemo(() => readyToRead(wants, new Set(on), stopped), [wants, on, stopped])
}
