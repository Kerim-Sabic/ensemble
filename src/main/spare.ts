// The one program started for a chat that does not exist yet (hub prepareNew). It is held here and
// nowhere else: not in the chat list, not on disk, not on screen. It is closed when it has waited too
// long, when memory runs short, or when the hub or the window asks.
import os from 'node:os'

export const SPARE = { ms: 2 * 60_000, everyMs: 5_000, startFree: 1.5 * 2 ** 30, keepFree: 1 * 2 ** 30 }

export class SpareSlot<T> {
  private held: T | null = null
  private since = 0
  private timer: NodeJS.Timeout | null = null
  /** Replaced by the checks. */
  freeMemory = (): number => os.freemem()

  constructor(private readonly close: (value: T) => void) {}

  get value(): T | null { return this.held }

  /** Memory enough to start a program nobody has asked for yet. */
  get room(): boolean { return this.freeMemory() >= SPARE.startFree }

  put(value: T): void {
    this.drop()
    this.held = value
    this.touch()
    this.timer = setInterval(() => this.sweep(), SPARE.everyMs)
    this.timer.unref?.()
  }

  /** The person is still typing. */
  touch(): void { this.since = Date.now() }

  sweep(now = Date.now()): void {
    if (this.held && (now - this.since >= SPARE.ms || this.freeMemory() < SPARE.keepFree)) this.drop()
  }

  /** Hands it over without closing it. */
  take(): T | null {
    const value = this.held
    this.held = null
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    return value
  }

  drop(): void {
    const value = this.take()
    if (value !== null) this.close(value)
  }
}
