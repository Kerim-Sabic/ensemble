// How a question about a key reads, wherever it stands: on its card, in the line over the chat, in the Inbox and on the
// phone. The words are the app's own, made from what it found in the command; what the agent says of it stays apart.
// Pure, so scripts/checks can hold it.
import { KEY_ASK, KEY_NAME, type KeyAskInput } from './keys'

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

/** "SHOP_API_KEY", "SHOP_API_KEY and STRIPE_KEY", "A, B and C": all of them, however many. */
export const andList = (names: readonly string[]): string => (names.length < 2 ? names[0] || '' : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

/** What a question about a key asks for. null: it is about something else. Read with care: it may come from an older record. */
export function keyAskOf(toolName: string | undefined, input: unknown): KeyAskInput | null {
  if (toolName !== KEY_ASK) return null
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const keys = new Map<string, true | undefined>()
  for (const k of list(i.keys) as { name?: unknown; missing?: unknown }[]) if (str(k?.name)) keys.set(str(k.name), k.missing || keys.get(str(k.name)) ? true : undefined)
  return { keys: [...keys].map(([name, missing]) => ({ name, ...(missing ? { missing } : {}) })), for: [...new Set(list(i.for).map(str).filter(Boolean))], command: str(i.command), what: str(i.what) }
}

/** The keys of it that are not in the safe. They are typed in on its card, so nothing without a box for them may say yes. */
export const keysMissing = (ask: KeyAskInput | null): string[] => (ask ? ask.keys.filter((k) => k.missing).map((k) => k.name) : [])

/** "SHOP_API_KEY with npm run deploy". */
export const keyAskWords = (ask: KeyAskInput): string => `${andList(ask.keys.map((k) => k.name)) || 'a key'}${ask.for.length ? ` with ${andList(ask.for)}` : ''}`

/** "STRIPE_KEY is not in the app’s safe yet." Empty when all of them are. */
export function missingWords(ask: KeyAskInput): string {
  const none = keysMissing(ask)
  return none.length ? `${andList(none)} ${none.length === 1 ? 'is' : 'are'} not in the app’s safe yet.` : ''
}

/** The name a program would know it by: "stripe key" is STRIPE_KEY. Empty when nothing of it can be a name. */
export function nameFor(typed: string): string {
  const s = typed.trim().normalize('NFD').replace(/\p{M}/gu, '').replace(/([a-z\d])([A-Z])/g, '$1_$2').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase()
  const name = /^\d/.test(s) ? `KEY_${s}` : s
  return KEY_NAME.test(name) ? name : ''
}
