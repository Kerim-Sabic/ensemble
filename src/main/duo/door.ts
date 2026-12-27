// The shared projects are read when there is one: most people never share a project, and they are 147 kB of the program.
// Until then nobody is in one, and that is what is answered. The first call from the window or a space on the disk opens it.
import fs from 'node:fs'
import path from 'node:path'
import { DUO_CALLS, type DuoCalls } from '@shared/duo'
import type { Duo, DuoHost } from '.'

export class DuoDoor {
  private open?: Duo
  private coming?: Promise<Duo>
  private started = false
  private closed = false
  /** For checks, as in Duo: what is set before it is read counts from its first moment. */
  private readonly set = {} as Duo['tuning']
  cut: Duo['cut'] = null
  constructor(private host: DuoHost) {}

  load(): Promise<Duo> {
    this.coming ??= import('.').then((m) => {
      this.open = new m.Duo(this.host)
      Object.assign(this.open.tuning, this.set)
      this.open.cut = (at) => this.cut?.(at)
      if (this.started && !this.closed) this.open.start()
      return this.open
    })
    // Not kept when it could not be read: the next one tries again.
    this.coming.catch(() => { this.coming = undefined })
    return this.coming
  }

  async start(): Promise<void> {
    this.started = true
    let any = false
    try { any = fs.readdirSync(path.join(this.host.dataDir(), 'spaces')).length > 0 } catch { /* never shared anything */ }
    if (this.open) this.open.start()
    // The app starts either way; a call from the window tries again and says what is wrong.
    else if (any) await this.load().catch((e) => console.error('[duo]', (e as Error).message))
  }
  async dispose(): Promise<void> {
    this.closed = true
    // One that is being read right now is over before the app is.
    await (await this.coming?.catch(() => undefined))?.dispose()
  }

  readonly calls = Object.fromEntries(DUO_CALLS.map((k) => [k, async (...a: unknown[]) => ((await this.load()).calls[k] as (...a: unknown[]) => unknown)(...a)])) as unknown as DuoCalls

  get tuning(): Duo['tuning'] { return this.open?.tuning ?? this.set }
  get spaces(): Duo['spaces'] { return this.open?.spaces ?? new Map() }
  of(chatId: string): ReturnType<Duo['of']> { return this.open?.of(chatId) }
  shared(chatId: string): ReturnType<Duo['shared']> { return this.open?.shared(chatId) ?? null }
  isSpace(chatId: string): boolean { return !!this.open?.isSpace(chatId) }
  about(chatId: string, file: string): string | null { return this.open?.about(chatId, file) ?? null }
  tools(...a: Parameters<Duo['tools']>): ReturnType<Duo['tools']> { return this.open?.tools(...a) ?? [] }
  gave(i: Parameters<Duo['gave']>[0]): boolean | null { return this.open?.gave(i) ?? null }
  async sendHeld(...a: Parameters<Duo['sendHeld']>): Promise<Awaited<ReturnType<Duo['sendHeld']>>> { return (await this.load()).sendHeld(...a) }
  forget(chatId: string): void { this.open?.forget(chatId) }
}
