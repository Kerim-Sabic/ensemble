// What a person did in a live answer (typed in a form, ticked, chose, set a priority), kept through a
// restart. On this computer only, beside the message drafts. Pure apart from the storage it is given, so
// scripts/checks/iui85.ts can hold it without a window.

export const KEEP_KEY = 'ensemble.iui'
/** The answers touched last are kept; the oldest go first. */
export const KEEP_MAX = 120
/** One block's answers at most, and everything together: a runaway paste must not fill the storage drafts share. */
export const KEEP_ONE = 24_000
export const KEEP_ALL = 600_000

export interface Keep {
  get(key: string): unknown
  has(key: string): boolean
  set(key: string, v: unknown): void
  delete(key: string): void
  /** Forgets what belongs to chats that are gone. Keys start with their chat's id. */
  prune(chats: ReadonlySet<string>): void
  save(): void
}

/** The chat a key belongs to. */
export const keepKey = (chat: string | null | undefined, what: string): string => `${chat || 'none'}/${what}`

export function createKeep(storage: Pick<Storage, 'getItem' | 'setItem'> | null, schedule: (fn: () => void) => unknown = (fn) => setTimeout(fn, 350)): Keep {
  const map = new Map<string, unknown>()
  try {
    const raw = JSON.parse(storage?.getItem(KEEP_KEY) || '[]') as unknown
    if (Array.isArray(raw)) for (const e of raw) if (Array.isArray(e) && typeof e[0] === 'string') map.set(e[0], e[1])
  } catch {
    // Unreadable: start empty, and keep answers for as long as the window is open.
  }
  let waiting = false
  const write = (): void => {
    waiting = false
    const out: string[] = []
    let size = 0
    // Newest first, until there is no room.
    for (const [k, v] of [...map].reverse()) {
      const one = JSON.stringify([k, v])
      if (one === undefined || one.length > KEEP_ONE) continue
      if (out.length >= KEEP_MAX || size + one.length > KEEP_ALL) break
      out.push(one)
      size += one.length
    }
    try {
      storage?.setItem(KEEP_KEY, `[${out.reverse().join(',')}]`)
    } catch {
      // Storage full: answers still last until the window closes.
    }
  }
  const later = (): void => {
    if (waiting) return
    waiting = true
    schedule(() => waiting && write())
  }
  return {
    get: (k) => map.get(k),
    has: (k) => map.has(k),
    set(k, v) {
      map.delete(k)
      map.set(k, v)
      later()
    },
    delete(k) {
      if (map.delete(k)) later()
    },
    prune(chats) {
      let gone = false
      for (const k of [...map.keys()]) if (!chats.has(k.slice(0, k.indexOf('/'))) && !k.startsWith('none/')) gone = map.delete(k) || gone
      if (gone) later()
    },
    save: write,
  }
}
