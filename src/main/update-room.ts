// Room for a new version beside the one that runs: some 2 GB for a few minutes. When a drive is short of it, Ensemble's own
// storage (src/main/storage) is asked to clear away what it can do without, before the update falls back to the slower kind.
import path from 'node:path'
import type { UpdateRoom } from './updates'

/** The one call that is needed of it (Storage contract). */
export interface RoomKeeper {
  room(o: { at: string; bytes: number; what: string }): Promise<{ ok: boolean; done?(): void }>
}

/**
 * Whether there is room, after asking for it where it was short. `short` says which drive lacks how much, and has the last
 * word: a promise of room is not room. `held` gets what gives the promised room back once it is written, or given up.
 */
export async function withRoom(storage: RoomKeeper | undefined, short: () => Promise<UpdateRoom | null>, what: string, held: (free: () => void) => void): Promise<boolean> {
  const given: (() => void)[] = []
  held(() => { for (const g of given.splice(0)) g() })
  let lacks = await short()
  // The app's drive and the one for temporary files: two at most.
  for (let i = 0; lacks && storage && i < 2; i++) {
    const r = await storage.room({ at: path.parse(lacks.drive).root || lacks.drive, bytes: lacks.needed, what }).catch(() => null)
    if (!r?.ok) return false
    if (r.done) given.push(() => r.done!())
    lacks = await short()
  }
  return !lacks
}
