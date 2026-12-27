// Time that has surely passed, for everything that is deleted after a while. Taken out of the clean-up of work copies
// (copies.ts), which it still serves: a clock that is wrong or was changed makes a deletion late, never early.

const DAY = 86_400_000
/** Only this much of the time the computer was off is counted at once: the clock is the only witness of it. */
const OFF_MS = DAY

/** The clock and the time since the computer started, when time was last counted. `gift`: what rested on the clock alone. */
export interface Counted { wall: number; up: number; gift: number }

/** `aged`: time that has surely passed. `trusted`: the longest stretch in it that rests on the clock alone. */
export interface Aging { aged?: number; trusted?: number }

export const isCounted = (c: unknown): c is Counted => !!c && [(c as Counted).wall, (c as Counted).up, (c as Counted).gift].every((x) => Number.isFinite(x))

/**
 * Counts the time since it was last counted. While the computer runs, its own running time says so, whatever happens to
 * the clock. For the time it was off there is only the clock, so at most one day of that counts at once, and the
 * longest such stretch is waited for once more.
 */
export function countTime(was: Counted | undefined, wall: number, up: number, list: readonly Aging[]): Counted {
  const is: Counted = { wall, up, gift: was?.gift ?? 0 }
  if (!was || !list.length) return is
  const sure = up >= was.up ? up - was.up : up
  const off = up >= was.up ? 0 : Math.min(OFF_MS, Math.max(0, wall - was.wall - sure))
  if (up < was.up) is.gift = off
  // The clock went back while the computer ran: it had been ahead, and what it was believed for is taken back.
  const wrong = up >= was.up && wall - was.wall < sure - 3_600_000 ? was.gift : 0
  if (wrong) is.gift = 0
  for (const r of list) {
    r.aged = Math.max(0, (r.aged || 0) - wrong) + sure + off
    if (off) r.trusted = Math.max(r.trusted || 0, off)
  }
  return is
}

/** At least this long, on top of what only the clock vouched for. */
export const surely = (r: Aging, ms: number): boolean => (r.aged || 0) - (r.trusted || 0) >= ms

/** A date of its own that a jump of the clock does not move. `steady`: how long the clock and the running time have agreed. */
export interface Believed { wall: number; up: number; now: number; steady: number }

export const isBelieved = (b: unknown): b is Believed => !!b && [(b as Believed).wall, (b as Believed).up, (b as Believed).now, (b as Believed).steady].every((x) => Number.isFinite(x))

/**
 * What the date surely is, for things that are kept until a day. It goes on with the running time, and at most a day for
 * each time the computer was off. It believes the clock again once that has run evenly for a day of use, and at once when
 * the clock says less: then nothing goes early.
 */
export function believe(was: Believed | undefined, wall: number, up: number): Believed {
  if (!was) return { wall, up, now: wall, steady: 0 }
  const sure = up >= was.up ? up - was.up : up
  const off = up >= was.up ? 0 : Math.min(OFF_MS, Math.max(0, wall - was.wall - sure))
  const even = Math.abs(wall - was.wall - sure - off) < 3_600_000
  const steady = even ? was.steady + sure : 0
  const now = was.now + sure + off
  return { wall, up, now: wall < now || steady >= DAY ? wall : now, steady }
}

/** How long each of many things has surely been left alone, by its name. `used`: its last use, as it is dated. */
export interface Ages { clock?: Counted; of: Record<string, Aging & { used: number }> }

/**
 * Counts on for the things there are. One that is new, or was used since, starts at nothing, whatever its date says:
 * its date is only what the clock said then.
 */
export function agesOf(was: unknown, things: Iterable<{ key: string; used: number }>, wall: number, up: number): Ages {
  const raw = (was && typeof was === 'object' ? was : {}) as Partial<Ages>
  const had = new Map(Object.entries(raw.of && typeof raw.of === 'object' ? raw.of : {}).filter(([, a]) => a && Number.isFinite(a.used)))
  const clock = countTime(isCounted(raw.clock) ? raw.clock : undefined, wall, up, [...had.values()])
  const of: Ages['of'] = {}
  for (const { key, used } of things) {
    const a = had.get(key)
    of[key] = a && a.used === used ? a : { used, aged: 0 }
  }
  return { clock, of }
}
