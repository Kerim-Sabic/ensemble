// The message a mini app offers, and what happens when the app changes it while it stands there. Pure, checked by
// scripts/checks/iui85.ts. The rule: a click meant for one text never sends another.

export interface Offered {
  text: string
  cut: boolean
  /** Counts the offers: another one, even in the same words, has to be read again. */
  n: number
  /** What stood here before the app changed it. Until `read`, there is no Send. */
  from?: string
  read?: boolean
}
export interface OfferState {
  offer: Offered | null
  n: number
  /** How often the app changed a standing message by itself, not after a click in the app. */
  swaps: number
}
export const NO_OFFER: OfferState = { offer: null, n: 0, swaps: 0 }
/** After this many changes nobody asked for, nothing from this run of the app can be sent. */
export const MAX_SWAPS = 3
export const isLocked = (s: OfferState): boolean => s.swaps >= MAX_SWAPS

/** `asked`: the reader just clicked or typed in the app, so a new message is what they would expect. It is still shown as a change. */
export function offerNext(s: OfferState, text: string, cut: boolean, asked = false): OfferState {
  const was = s.offer
  if (isLocked(s) || (was?.text === text && was.cut === cut)) return s
  const n = s.n + 1
  if (!was) return { ...s, n, offer: { text, cut, n } }
  // Changed again before it was read: compared with the last text that could have been.
  return { n, swaps: s.swaps + (asked ? 0 : 1), offer: { text, cut, n, from: was.from != null && !was.read ? was.from : was.text } }
}

export const canSend = (s: OfferState): boolean => !!s.offer && !isLocked(s) && (s.offer.from == null || !!s.offer.read)

/** The words of `to`, and which of them were not in `from`; and the words of `from` that are gone. */
export function wordChanges(from: string, to: string): { words: { text: string; fresh: boolean }[]; gone: string[] } {
  const cut = (s: string): string[] => s.match(/\s+|[^\s]+/gu) || []
  const a = cut(from)
  const b = cut(to)
  let lo = 0
  while (lo < a.length && lo < b.length && a[lo] === b[lo]) lo++
  let hi = 0
  while (hi < a.length - lo && hi < b.length - lo && a[a.length - 1 - hi] === b[b.length - 1 - hi]) hi++
  const x = a.slice(lo, a.length - hi)
  const y = b.slice(lo, b.length - hi)
  const keepX = new Set<number>()
  const keepY = new Set<number>()
  // The longest run of words in common. Past this size the whole middle counts as new: more is marked, never less.
  if (x.length * y.length <= 1_000_000) {
    const w = y.length + 1
    const t = new Uint32Array((x.length + 1) * w)
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) t[i * w + j] = x[i] === y[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1])
    for (let i = 0, j = 0; i < x.length && j < y.length; ) {
      if (x[i] === y[j]) {
        keepX.add(i++)
        keepY.add(j++)
      } else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) i++
      else j++
    }
  }
  const words: { text: string; fresh: boolean }[] = []
  const add = (text: string, fresh: boolean): void => {
    const last = words[words.length - 1]
    if (last && last.fresh === fresh) last.text += text
    else if (text) words.push({ text, fresh })
  }
  add(b.slice(0, lo).join(''), false)
  y.forEach((s, j) => add(s, !keepY.has(j)))
  add(hi ? b.slice(b.length - hi).join('') : '', false)
  const gone: string[] = []
  let run = ''
  x.forEach((s, i) => {
    if (!keepX.has(i)) run += s
    else if (/\S/.test(s)) {
      if (run.trim()) gone.push(run.trim())
      run = ''
    } else run += run ? s : ''
  })
  if (run.trim()) gone.push(run.trim())
  return { words, gone }
}
