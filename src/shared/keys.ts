// Keys and passwords in the app's safe (src/main/keys), as the window and the agents know them: by name. A value goes in
// through the password box and never comes back out, neither here nor to an agent.

/** A chat that may use a key, and with which programs and addresses. */
export interface KeyUse { chatId: string; chat: string; for: string[] }

export interface KeyView {
  name: string
  /** When it was put in, and when a program last got it. */
  madeAt: number
  usedAt?: number
  /** The lock does not open here (another account of this computer, another computer): it has to be typed in again. */
  lost?: true
  /** So short or plain that it is only blanked where it stands whole. */
  plain?: true
  allowed: KeyUse[]
}

/** A key that lies open in a file: where, never what. */
export interface OpenKey {
  id: string
  name: string
  /** The project's folder, and the file in it. */
  folder: string
  file: string
  line: number
  /** What everybody may see of it, the maker's own sign: "sk_live_". */
  starts?: string
  /** The same key is in the safe by now. */
  safe: boolean
  /** Git keeps this file: it may be on other computers already. */
  shared: boolean
}

export interface KeysView {
  /** False: this computer has no lock the app can use, so nothing can be kept. */
  lock: boolean
  /** A sentence to that, or on what the lock does not cover here. */
  note?: string
  keys: KeyView[]
  /** What the last look found in the folders of the chats. null: nobody has looked yet. */
  open: OpenKey[] | null
}

export type KeyReply = { ok: true; words?: string } | { ok: false; why: string }

/** What a question to the person about a key says of it: the `input` of a permission card whose `toolName` is KEY_ASK. */
export const KEY_ASK = 'key'
export interface KeyAskInput {
  /** The keys it is about; `missing` ones are not in the safe yet and are typed on the card. */
  keys: { name: string; missing?: true }[]
  /** The programs and addresses that would get them: "npm run deploy", "curl api.example.com". */
  for: string[]
  /** The command, as the agent wrote it: names only. */
  command: string
  /** What it does, in the agent's words. */
  what: string
}

/** A name a program can read as an environment variable. */
export const KEY_NAME = /^[A-Za-z_][A-Za-z0-9_]{1,63}$/

export interface KeyMethods {
  keysView(): Promise<KeysView>
  /** Locks a value away under a name, or a new value under one that is there. The only way in. */
  keysPut(name: string, value: string): Promise<KeyReply>
  keysRemove(name: string): Promise<KeyReply>
  /** A chat may not use it any more. */
  keysTakeBack(name: string, chatId: string): Promise<KeyReply>
  /** Looks through the folders of the chats for keys that lie open. */
  keysLook(): Promise<KeysView>
  /** Puts one of them into the safe; `out`: and takes it out of the file. */
  keysTake(id: string, out: boolean): Promise<KeyReply>
}
export const KEY_METHODS = ['keysView', 'keysPut', 'keysRemove', 'keysTakeBack', 'keysLook', 'keysTake'] as const satisfies readonly (keyof KeyMethods)[]
