// A virus scanner, the search index or a backup can hold a file for a moment, and on a busy PC for seconds. That is not
// a fault of the work: it is tried again, beside the app and never by making its own thread wait.

const HELD = new Set(['EPERM', 'EBUSY', 'EACCES'])
export const isHeld = (e: unknown): boolean => HELD.has((e as NodeJS.ErrnoException | undefined)?.code || '')

const nap = (ms: number): void => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

/**
 * At once, and twice more without a pause: what the app's own thread can do without anybody feeling it (the shortest
 * pause takes 15 ms on Windows). `ms`: only while the app starts or closes.
 */
export function briefly<R>(what: () => R, tries = 3, ms = 0): R {
  for (let k = 1; ; k++) {
    try {
      return what()
    } catch (e) {
      if (k >= tries || !isHeld(e)) throw e
      if (ms) nap(ms)
    }
  }
}

/** Again and again beside the app, for at most `ms`. `on`: false once nobody needs it any more. */
export async function gently<R>(what: () => R | Promise<R>, ms = 10_000, on: () => boolean = () => true): Promise<R> {
  const until = Date.now() + ms
  for (let wait = 10; ; wait = Math.min(wait * 2, 500)) {
    try {
      return await what()
    } catch (e) {
      if (!isHeld(e) || Date.now() + wait > until || !on()) throw e
      await new Promise((r) => setTimeout(r, wait))
    }
  }
}
