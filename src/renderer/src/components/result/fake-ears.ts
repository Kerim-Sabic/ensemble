// A scripted voice in the place of the microphone and the speech model: for the checks of pointing and talking, and for
// pictures of the demo. It speaks at a person's pace, its sound is parted like real sound, and its words come back as
// late as a speech model's, first a little wrong and then right. Never used unless a script asks for it by name.
import { Tape } from '../chat/composer/voice-audio'
import type { Clock, Ears, Mic } from './talk'

export interface FakeVoiceSetup {
  /** Says this from now on, at a person's pace. Set by the stand-in. Returns how many seconds that takes. */
  say?(words: string): number
  /** Milliseconds until the words of so many seconds of speech are back. */
  delay?(seconds: number, n: number): number
  /** What the model makes of so many seconds of speech in the place of what was said, as it does with too little sound. */
  misheard?(seconds: number, n: number): string | undefined
  /** Why it cannot be opened, or cannot be read. */
  noMic?: string
  noWords?: string
}
interface Word { w: string; from: number; to: number }
export interface Stretch { from: number; to: number }

const CHUNK = 2048
const RATE = 16_000

export class FakeVoice implements Ears<Stretch> {
  private words: Word[] = []
  private tape = new Tape()
  private began = 0
  private on: { sound(): void; level(l: number): void; over(): void } | null = null
  private n = 0
  /** How often the microphone was opened, and whether it is open now. */
  opened = 0
  get live(): boolean { return !!this.on }

  constructor(private clock: Clock, private how: FakeVoiceSetup = {}) {}

  private now(): number { return (this.clock.now() - this.began) / 1000 }

  /** Somebody says this, after what is still being said. */
  say(text: string): number {
    let t = Math.max(this.now() + 0.05, (this.words[this.words.length - 1]?.to ?? 0) + 0.09)
    const from = this.now()
    for (const w of text.split(/\s+/).filter(Boolean)) {
      const long = 0.12 + 0.042 * w.length
      this.words.push({ w, from: t, to: t + long })
      t += long + (/[.!?]$/.test(w) ? 0.4 : /,$/.test(w) ? 0.22 : 0.06)
    }
    return t - from
  }

  /** Somebody opens a microphone elsewhere. */
  taken(): void { this.on?.over() }

  async open(on: { sound(): void; level(l: number): void; over(): void }): Promise<Mic<Stretch>> {
    await new Promise<void>((r) => this.clock.later(r, 120))
    if (this.how.noMic) throw new Error(this.how.noMic)
    this.opened++
    this.on = on
    this.words = []
    const tape = (this.tape = new Tape())
    this.began = this.clock.now()
    const hear = (): void => {
      if (this.on !== on) return
      // What was said until now comes in, a chunk at a time.
      while (tape.heard() + CHUNK / RATE <= this.now()) {
        const t0 = tape.heard()
        const d = new Float32Array(CHUNK)
        let loud = 0
        for (let i = 0; i < CHUNK; i++) {
          const t = t0 + i / RATE
          const speaks = this.words.some((w) => t >= w.from && t < w.to)
          d[i] = speaks ? 0.2 * Math.sin(i * 0.31) * (0.7 + 0.3 * Math.sin(t * 9)) : 0.001 * Math.sin(i * 1.7)
          if (speaks) loud++
        }
        tape.push(d)
        on.level(loud ? 0.35 + 0.3 * Math.abs(Math.sin(t0 * 7)) : 0.02)
        on.sound()
        if (this.on !== on) return
      }
      this.clock.later(hear, 64)
    }
    this.clock.later(hear, 64)
    return {
      now: () => this.now(),
      heard: () => tape.heard(),
      quiet: () => tape.quiet(),
      spoke: (from, to) => tape.spoke(from, to),
      voiced: (from, to) => tape.voiced(from, to),
      part: (at, back, ahead) => tape.part(at, back, ahead),
      piece: (from, to) => ({ from, to }),
      forget: (before) => tape.forget(before),
      close: () => { if (this.on === on) this.on = null },
    }
  }

  async read(s: Stretch): Promise<{ text: string; pause: boolean }> {
    const spoken = this.words.map((w) => ({ ...w }))
    const secs = s.to - s.from
    const n = ++this.n
    await new Promise<void>((r) => this.clock.later(r, this.how.delay?.(secs, n) ?? 380 + 90 * secs))
    if (this.how.noWords) throw new Error(this.how.noWords)
    const wrong = this.how.misheard?.(secs, n)
    if (wrong) return { text: wrong, pause: false }
    const out: string[] = []
    for (const w of spoken) {
      const mid = (w.from + w.to) / 2
      if (mid >= s.from && mid < s.to) out.push(w.to > s.to + 0.02 ? w.w.slice(0, Math.max(2, Math.ceil(w.w.length / 2))) : w.w)
    }
    return { text: out.join(' '), pause: false }
  }
}

export function fakeVoice(setup: FakeVoiceSetup): FakeVoice {
  const v = new FakeVoice({ now: () => performance.now(), later: (fn, ms) => void setTimeout(fn, ms) }, setup)
  setup.say = (words) => v.say(words)
  return v
}
