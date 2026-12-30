// What a person did in a live answer (typed in a form, ticked, chose, set a priority), kept through a
// restart. On this computer only, beside the message drafts. Pure apart from the storage it is given, so
// scripts/checks/iui85.ts can hold it without a window.
import { reportWords } from '@shared/outcome'

/** The 2: before it, a key did not say which message it belonged to, so a repeated question took the old answer. Those are not read. */
export const KEEP_KEY = 'ensemble.iui.2'
const FORMER = 'ensemble.iui'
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
  /** Told whenever these answers change, so the same question on screen twice shows the same answer. Returns how to stop. */
  watch(key: string, fn: () => void): () => void
}

/** The chat a key belongs to. */
export const keepKey = (chat: string | null | undefined, what: string): string => `${chat || 'none'}/${what}`

/** A short fingerprint of a text, for keys. */
export function hash(s: string): string {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36)
}

/** Which live answer of its message a fence at `offset` is, counted from the first. The text after it does not matter, so the place holds while the message is still being written. */
export const placeOf = (text: string, offset: number): string => String((text.slice(0, offset).match(/^[ \t>]*(?:[-*+] +|\d+[.)] +)?(?:`{3,}|~{3,})[ \t]*(?:ui|app)\b/gim) || []).length)

/**
 * Where one block's answers are kept: its chat, its message, its place in that message, and its own words. An
 * agent may ask the same thing twice; each asking has its own answer.
 */
export const blockKey = (b: { chat: string | null | undefined; msg?: string; place: string; kind: string; source: string }): string => keepKey(b.chat, `${b.kind}:${b.msg || ''}:${b.place}:${hash(b.source)}`)

/** A report's card is stamped as its task finishes: this much later still belongs to it. */
const FINISHING = 2000

/**
 * Which message a text is, for the answers in it. A teammate's report is shown in several places (their own
 * conversation, the card in the lead's, the task window, the activity list): it is one asking, known by its task. What they write
 * once that task has finished is a new asking, even in the very same words.
 */
export function messageOf(m: { id: string; taskId?: string; text: string; ts: number }, by: string | undefined, tasks: readonly { id: string; to: string; result?: string; createdAt: number; startedAt?: number; finishedAt?: number }[] | undefined): string {
  if (m.taskId) return m.taskId
  const said = m.text.trim()
  if (!said || !tasks) return m.id
  let best: { id: string; off: number } | undefined
  for (const t of tasks) {
    // A failed task's result has the reason in front of what was said.
    if (t.to !== by || !(t.result && reportWords(t.result).trimEnd().endsWith(said)) || (t.startedAt ?? t.createdAt) > m.ts + 1000) continue
    // Written after the task was over (or it is not known when that was): not its report.
    if (t.finishedAt === undefined || m.ts > t.finishedAt + FINISHING) continue
    const off = Math.abs(t.finishedAt - m.ts)
    if (!best || off < best.off) best = { id: t.id, off }
  }
  return best?.id ?? m.id
}
/** Whether a text can hold an answer at all: a live answer, a tickable list, a table, or questions in a list. */
export const canAnswer = (text: string): boolean => /(?:`{3}|~{3})[ \t]*(?:ui|app)\b|\[[ xX]\]|^ {0,3}\|?[ \t]*:?-{3,}:?[ \t]*\||^[ \t]*(?:[-*+]|\d+[.)])[ \t].*[?？؟]/im.test(text)

type Fields = Record<string, unknown>
const isFields = (v: unknown): v is Fields => !!v && typeof v === 'object' && !Array.isArray(v)

/** A form's answers without the ones too long to keep: the longest go first, and only as many as must. */
function fitted(v: unknown): { v: unknown; cut: string[] } {
  if (!isFields(v) || JSON.stringify(v).length <= KEEP_ONE) return { v, cut: [] }
  const parts = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, isFields(x) ? { ...x } : x])) as Fields
  const cut = new Set<string>(Array.isArray(parts.tooLong) ? (parts.tooLong as string[]) : [])
  // Room is left for the names of what goes.
  while (JSON.stringify(parts).length > KEEP_ONE - 1_500) {
    let name = ''
    let size = 0
    for (const p of Object.values(parts)) if (isFields(p)) for (const [k, x] of Object.entries(p)) if (typeof x === 'string' && x.length > size) [name, size] = [k, x.length]
    if (!size) break
    for (const p of Object.values(parts)) if (isFields(p)) delete p[name]
    cut.add(name)
  }
  return { v: { ...parts, tooLong: [...cut] }, cut: [...cut] }
}

/** The answers in a block that are too long to be kept through a restart, by the name of their field. */
export const tooLong = (v: unknown): string[] => fitted(v).cut

export function createKeep(storage: (Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>) | null, schedule: (fn: () => void) => unknown = (fn) => setTimeout(fn, 350)): Keep {
  const map = new Map<string, unknown>()
  try {
    storage?.removeItem?.(FORMER)
    const raw = JSON.parse(storage?.getItem(KEEP_KEY) || '[]') as unknown
    if (Array.isArray(raw)) for (const e of raw) if (Array.isArray(e) && typeof e[0] === 'string') map.set(e[0], e[1])
  } catch {
    // Unreadable: start empty, and keep answers for as long as the window is open.
  }
  const eyes = new Map<string, Set<() => void>>()
  let waiting = false
  const write = (): void => {
    waiting = false
    const out: string[] = []
    let size = 0
    // Newest first, until there is no room.
    for (const [k, v] of [...map].reverse()) {
      const fit = JSON.stringify(fitted(v).v)
      if (fit === undefined || fit.length > KEEP_ONE) continue
      const one = `[${JSON.stringify(k)},${fit}]`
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
      eyes.get(k)?.forEach((fn) => fn())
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
    watch(k, fn) {
      const all = eyes.get(k) || new Set()
      eyes.set(k, all.add(fn))
      return () => {
        all.delete(fn)
        if (!all.size && eyes.get(k) === all) eyes.delete(k)
      }
    },
  }
}
