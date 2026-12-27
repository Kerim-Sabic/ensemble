// What is done to a recording before Whisper hears it (16 kHz mono Float32Array): pure functions, no
// library and no DOM, so scripts/checks/voice.ts checks them in Node. Measured on the bench of 7.0.3.

const RATE = 16000
const FRAME = 320 // 20 ms

function frames(audio: Float32Array): Float32Array {
  const n = Math.floor(audio.length / FRAME)
  const out = new Float32Array(n)
  for (let f = 0; f < n; f++) {
    let s = 0
    for (let i = f * FRAME; i < (f + 1) * FRAME; i++) s += audio[i] * audio[i]
    out[f] = Math.sqrt(s / FRAME)
  }
  return out
}

function quantile(a: Float32Array, q: number): number {
  if (!a.length) return 0
  const s = Float32Array.from(a).sort()
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))]
}

/** Where speech is: frames well above the recording's own noise floor. */
function speechFrames(rms: Float32Array): boolean[] {
  const floor = Math.max(quantile(rms, 0.1), 1e-4)
  const loud = quantile(rms, 0.95)
  // Speech stands well above the floor; in a clean recording, also a fair share of the loudest frames.
  const bar = Math.max(floor * 3, loud * 0.08, 0.002)
  return Array.from(rms, (r) => r > bar)
}

/**
 * Cuts the silence (or steady noise) before the first and after the last speech, keeping a short
 * margin. Long silences make Whisper invent words ("Thank you."). Returns nothing when no speech
 * stands out of the noise, which is also when the microphone's own ear decides nothing was said.
 */
export function trimSilence(audio: Float32Array, before = 0.3, after = 0.4): Float32Array {
  const rms = frames(audio)
  const on = speechFrames(rms)
  // A lone loud frame (a click) is not speech: ask for 3 frames (60 ms) in a row.
  const run = (f: number, dir: 1 | -1): boolean => on[f] && on[f + dir] === true && on[f + 2 * dir] === true
  let first = -1
  for (let f = 0; f < on.length; f++) if (run(f, 1)) { first = f; break }
  let last = -1
  for (let f = on.length - 1; f >= 0; f--) if (run(f, -1)) { last = f; break }
  if (first < 0 || last < first) return audio.subarray(0, 0)
  const a = Math.max(0, first * FRAME - Math.round(before * RATE))
  const b = Math.min(audio.length, (last + 1) * FRAME + Math.round(after * RATE))
  return audio.subarray(a, b)
}

/** Brings quiet speech up (never down): the loudest part to about 0.9, at most 24 dB of gain. */
export function normalizeLevel(audio: Float32Array): Float32Array {
  const abs = new Float32Array(audio.length)
  for (let i = 0; i < audio.length; i++) abs[i] = Math.abs(audio[i])
  // A high quantile, not the single peak: one click must not decide the level.
  const peak = quantile(abs.length > 200000 ? abs.subarray(0, 200000) : abs, 0.999)
  if (peak <= 0) return audio
  const gain = Math.min(16, 0.9 / peak)
  if (gain <= 1.05) return audio
  const out = new Float32Array(audio.length)
  for (let i = 0; i < audio.length; i++) out[i] = Math.max(-1, Math.min(1, audio[i] * gain))
  return out
}

/**
 * Splits speech longer than Whisper's 30-second window at its quietest moments, so no word is cut in
 * half: each piece ends at the quietest 0.2 s between `min` and `max` seconds after it began.
 */
export function splitAtPauses(audio: Float32Array, max = 28, min = 16): Float32Array[] {
  if (audio.length <= 30 * RATE) return [audio]
  const rms = frames(audio)
  const pieces: Float32Array[] = []
  let start = 0 // in frames
  const total = rms.length
  const per = RATE / FRAME // frames a second
  while ((total - start) / per > 30) {
    let best = -1
    let quiet = Infinity
    for (let f = start + Math.round(min * per); f + 10 <= start + Math.round(max * per); f++) {
      let s = 0
      for (let k = 0; k < 10; k++) s += rms[f + k]
      if (s < quiet) {
        quiet = s
        best = f + 5
      }
    }
    pieces.push(audio.subarray(start * FRAME, best * FRAME))
    start = best
  }
  pieces.push(audio.subarray(start * FRAME))
  return pieces
}

/** Whisper sometimes loops on one phrase. Three or more repeats in a row are kept once. */
export function collapseRepeats(text: string): string {
  let t = text
  for (let n = 8; n >= 1; n--) {
    const re = new RegExp(`((?:\\S+\\s+){${n - 1}}\\S+)(?:[\\s,.]+\\1\\b){2,}`, 'gi')
    t = t.replace(re, '$1')
  }
  return t
}

/**
 * What the microphone hears while somebody speaks and goes on speaking: the sound of the last while, and where in it
 * somebody spoke. It can be parted at any moment that has gone by. Times are seconds since it began.
 */
export class Tape {
  private chunks: { at: number; d: Float32Array }[] = []
  /** Speech or not, for every 20 ms. */
  private on: boolean[] = []
  private level: number[] = []
  private floor = 1
  private total = 0
  private sum = 0
  private n = 0
  private last = -1

  push(d: Float32Array): void {
    this.chunks.push({ at: this.total, d })
    this.total += d.length
    for (let i = 0; i < d.length; i++) {
      this.sum += d[i] * d[i]
      if (++this.n < FRAME) continue
      const rms = Math.sqrt(this.sum / FRAME)
      this.sum = 0
      this.n = 0
      // The same bar as the message box: well above the room's own noise, and a noisy room raises it only so far.
      this.floor = Math.min(this.floor, Math.max(rms, 0.002))
      this.level.push(rms)
      this.on.push(rms > Math.min(0.06, Math.max(0.015, this.floor * 3)))
      const f = this.on.length - 1
      // One loud moment is a click of the mouse. Speech lasts.
      if (f >= 2 && this.on[f] && this.on[f - 1] && this.on[f - 2]) this.last = f
    }
  }

  heard(): number {
    return this.total / RATE
  }

  /** How long ago somebody last spoke. */
  quiet(): number {
    return this.last < 0 ? Infinity : Math.max(0, this.heard() - ((this.last + 1) * FRAME) / RATE)
  }

  /** Whether anybody spoke between two moments. */
  spoke(from: number, to = this.heard()): boolean {
    let run = 0
    const end = Math.min(this.on.length, Math.floor((to * RATE) / FRAME))
    for (let f = Math.max(0, Math.ceil((from * RATE) / FRAME)); f < end; f++) {
      run = this.on[f] ? run + 1 : 0
      if (run >= 3) return true
    }
    return false
  }

  /** For how many seconds somebody spoke between two moments, the pauses between the words left out. */
  voiced(from: number, to = this.heard()): number {
    let n = 0
    const end = Math.min(this.on.length, Math.floor((to * RATE) / FRAME))
    for (let f = Math.max(0, Math.ceil((from * RATE) / FRAME)); f < end; f++) if (this.on[f]) n++
    return (n * FRAME) / RATE
  }

  /**
   * Where to part what was said around a moment, so that no word is cut in two: people begin to say "this one" as the
   * hand goes there, or end a sentence as it leaves. In a pause at that moment, there; else in the nearest pause
   * around it, a long one before a short one; in speech without any, at its quietest place.
   */
  part(at: number, back = 0.9, ahead = 0.35): number {
    const per = RATE / FRAME
    const here = Math.round(at * per)
    const from = Math.max(0, Math.round((at - back) * per))
    const to = Math.min(this.on.length - 1, Math.round((at + ahead) * per))
    if (here >= this.on.length || !this.on[here]) {
      let a = here
      let b = here
      while (a > 0 && !this.on[a - 1]) a--
      while (b < this.on.length && !this.on[b]) b++
      if (b - a >= GAP) return at
    }
    let best = -1
    let least = Infinity
    for (let f = from; f <= to; f++) {
      if (this.on[f]) continue
      let end = f
      while (end < this.on.length && !this.on[end]) end++
      let start = f
      while (start > 0 && !this.on[start - 1]) start--
      const len = end - start
      if (len >= GAP) {
        const far = end <= here ? here - end : start > here ? start - here : 0
        const cost = far - 0.7 * Math.min(len, 0.6 * per)
        if (cost < least) {
          least = cost
          // Close to the words that belong together: just before the later ones, just after the earlier ones.
          best = end <= here ? Math.max(start + 2, end - 6) : Math.min(end - 2, start + 6)
        }
      }
      f = end
    }
    if (best >= 0) return best / per
    let quiet = Infinity
    // Close by when a hand went down; anywhere in the range when only the length of it all asks for a cut.
    const near = Math.round(0.25 * per)
    const a = back > 1 ? from : Math.max(0, here - near)
    const b = back > 1 ? to : Math.min(to, here + near)
    for (let f = a; f + 2 <= b; f++) {
      const s = this.level[f] + this.level[f + 1] + this.level[f + 2]
      if (s < quiet) {
        quiet = s
        best = f + 1
      }
    }
    return best >= 0 ? best / per : Math.min(at, this.heard())
  }

  /** A copy of the sound between two moments. */
  piece(from: number, to: number): Float32Array {
    const a = Math.max(this.chunks[0]?.at ?? 0, Math.round(from * RATE))
    const b = Math.min(this.total, Math.round(to * RATE))
    const out = new Float32Array(Math.max(0, b - a))
    for (const c of this.chunks) {
      const s = Math.max(a, c.at)
      const e = Math.min(b, c.at + c.d.length)
      if (e > s) out.set(c.d.subarray(s - c.at, e - c.at), s - a)
    }
    return out
  }

  /** The sound before this moment is not needed any more. */
  forget(before: number): void {
    const a = before * RATE
    while (this.chunks.length && this.chunks[0].at + this.chunks[0].d.length <= a) this.chunks.shift()
  }
}

/** A gap between words that is long enough to part them in it: 0.16 s. */
const GAP = 8
