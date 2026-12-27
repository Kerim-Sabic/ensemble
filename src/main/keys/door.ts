// The way to the safe for the rest of the app. All that is read at the start: whether there is a safe at all. The safe
// itself, and everything that knows a key when it sees one, is read when a key is first needed.
import fs from 'node:fs'
import path from 'node:path'
import type { Sealer } from '../connectors'
import type { Keys } from './index'

export const SAFE = 'keys.json'

export interface KeysHost {
  dataDir(): string
  /** The computer's own lock. Not there: nothing is kept. */
  sealer(): Sealer | undefined
  /** What a chat is called, for the list. Undefined: it is gone. */
  chatName(chatId: string): string | undefined
  /** The folders of the chats: where open keys are looked for. */
  folders(): string[]
  /** Something about the keys is different. */
  changed(): void
  /** The person's home, unless a check says otherwise. */
  home?(): string | undefined
}

export class KeyDoor {
  /** The safe, once somebody opened the door. */
  now: Keys | null = null
  private making: Promise<Keys> | null = null
  private there: boolean | undefined
  constructor(private readonly host: KeysHost) {}

  /** Somebody put a key away once. Without one, nothing of all this happens. */
  get any(): boolean { return !!this.now || (this.there ??= fs.existsSync(path.join(this.host.dataDir(), SAFE))) }

  part(): Promise<Keys> {
    return (this.making ??= import('./index').then(({ Keys: Safe }) => (this.now = new Safe(this.host)), (e: Error) => { this.making = null; throw e }))
  }
}
