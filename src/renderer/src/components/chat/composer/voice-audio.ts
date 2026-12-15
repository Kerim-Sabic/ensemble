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
