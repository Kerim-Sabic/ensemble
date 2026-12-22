// Moved messages, between the window's drafts (drafts.ts) and the main process, which keeps each one on disk until it
// hears that it has arrived (src/main/moves.ts).
import { api } from '@/lib/util'
import { drafts, newSlot, settleMoved } from './drafts'

/** Before any chat is shown: drafts of moved messages that the last window did not get to keep are put where they belong. */
export async function settleMoves(windows: boolean): Promise<void> {
  drafts.onGone((ids) => void api.settleMoves(ids, 'gone').catch(() => undefined))
  try {
    const { chats, ...moves } = await api.openMoves()
    const { kept, placed } = settleMoved(drafts, moves, (cwd) => newSlot(cwd, windows), chats)
    if (kept.length) await api.settleMoves(kept, 'kept')
    if (placed.length) await api.settleMoves(placed, 'placed')
  } catch {
    // They stay with the main process, and the next window asks again.
  }
}
