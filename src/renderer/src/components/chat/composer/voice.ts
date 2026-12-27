// The message box's ears: the microphone, a simple ear for when speaking has stopped, and the
// worker that turns speech into text on this computer. Nothing here sends audio anywhere.
import { RUNTIME_MISMATCH, VOICE_MODELS, type VoiceIn, type VoiceOut, type VoiceTier } from './voice-protocol'

/**
 * Which speech model has been downloaded on this computer (its name and revision): later uses of
 * that model ask nothing. 7.0.2 wrote '1' here, for the small model, the only one it had.
 */
export const VOICE_READY_KEY = 'ensemble.voice.ready'
/** 'small' when the person chose the small model; otherwise the best this computer can run. */
export const VOICE_MODEL_KEY = 'ensemble.voice.model'

/** How a downloaded model is remembered. */
export const modelKey = (t: VoiceTier): string => `${VOICE_MODELS[t].model}@${VOICE_MODELS[t].revision}`

/** The model whose files are on this computer, from what was remembered (7.0.2's '1' is the small one). */
export function readyTier(stored: string | null): VoiceTier | null {
  if (stored === '1' || stored === modelKey('small')) return 'small'
  if (stored === modelKey('large')) return 'large'
  return null
}

/**
 * The model to use: the large one when the graphics card can run it and the person has not chosen
 * the small one. The worker still falls back to the small one if the card fails when it is tried.
 */
export async function wantedTier(): Promise<VoiceTier> {
  if (prefer === 'wasm' || localStorage.getItem(VOICE_MODEL_KEY) === 'small') return 'small'
  return (await capableGpu()) ? 'large' : 'small'
}

type Adapter = { isFallbackAdapter?: boolean; features?: { has(f: string): boolean }; info?: { isFallbackAdapter?: boolean } }
let gpuChecked: Promise<boolean> | null = null
/** A real graphics card with half precision (WebGPU shader-f16): what the large model needs. Asked once. */
function capableGpu(): Promise<boolean> {
  gpuChecked ??= (async () => {
    try {
      const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<Adapter | null> } }).gpu
      const a = gpu ? await gpu.requestAdapter() : null
      return !!a && !a.isFallbackAdapter && !a.info?.isFallbackAdapter && !!a.features?.has('shader-f16')
    } catch {
      return false
    }
  })()
  return gpuChecked
}

/**
 * What has to be asked before the microphone opens: the first time, which model is downloaded, and once more when this
 * computer can run a better one than it has. Null: nothing, the right one is here.
 */
export async function modelToAsk(): Promise<{ tier: VoiceTier; upgrade: boolean } | null> {
  const want = await wantedTier()
  const have = readyTier(localStorage.getItem(VOICE_READY_KEY))
  return have === want ? null : { tier: want, upgrade: have === 'small' && want === 'large' }
}

/** Downloads the model the person said yes to. */
export async function getModel(tier: VoiceTier, progress: (loaded: number, total: number) => void): Promise<void> {
  if (tier === 'small') chooseModel('small')
  const got = await loadVoice((loaded, total) => progress(loaded, Math.max(total, loaded)))
  // The card could not run the large model: the small one is used, and the person is not asked again.
  if (tier === 'large' && got.tier === 'small') chooseModel('small')
}

const MAC = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || '')

/** One plain line for each way voice can fail. The box is left as it was. */
export const VOICE_ERRORS = {
  noMic: 'No microphone was found. Plug one in and try again.',
  blocked: MAC
    ? 'The microphone is blocked. Allow Ensemble to use it in System Settings, Privacy & Security, Microphone.'
    : 'The microphone is blocked. Allow desktop apps to use it in Windows Settings, Privacy and security, Microphone.',
  busy: 'The microphone is in use by another app or could not be opened.',
  download: 'The speech model could not be downloaded. Check the internet connection and try again.',
  tampered: 'The downloaded speech runtime did not match the copy Ensemble expects, so voice was not started.',
  slow: 'This computer took too long to turn speech into text. Try a shorter message.',
  failed: 'Speech could not be turned into text this time. Try again.',
  silent: 'Nothing was heard. Speak a little closer to the microphone.',
}

export class VoiceError extends Error {}

// ───────────── the worker ─────────────

let worker: Worker | null = null
let seq = 0
type Heard = { text: string; ms: number; device: string; language: string }
const waiting = new Map<number, { resolve(r: Heard): void; reject(e: Error): void }>()
let ready: Promise<{ device: string; tier: VoiceTier }> | null = null
let onProgress: ((loaded: number, total: number) => void) | null = null

function theWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./voice-worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e: MessageEvent<VoiceOut>) => {
    const m = e.data
    if (m.type === 'progress') onProgress?.(m.loaded, m.total)
    else if (m.type === 'result') {
      waiting.get(m.id)?.resolve({ text: m.text, ms: m.ms, device: m.device, language: m.language })
      waiting.delete(m.id)
    } else if (m.type === 'failed' && m.id != null) {
      waiting.get(m.id)?.reject(new VoiceError(m.message))
      waiting.delete(m.id)
    }
  }
  worker.onerror = () => {
    for (const w of waiting.values()) w.reject(new VoiceError(VOICE_ERRORS.failed))
    waiting.clear()
  }
  return worker
}

/** A worker that is stuck (a machine too slow) is thrown away; the next use starts a fresh one. */
function dropWorker(): void {
  worker?.terminate()
  worker = null
  ready = null
  for (const w of waiting.values()) w.reject(new VoiceError(VOICE_ERRORS.slow))
  waiting.clear()
}

/** How long a download may go without any progress before it counts as failed. */
const LOAD_STALL_MS = 120_000
/** The model takes from a few hundred MB to about 2 GB while loaded: it is let go after this long unused, and loads again from the cache when needed. */
const IDLE_UNLOAD_MS = 10 * 60_000
let idle: ReturnType<typeof setTimeout> | null = null
function restIdle(): void {
  if (idle) clearTimeout(idle)
  idle = setTimeout(() => {
    idle = null
    if (worker && !waiting.size) {
      worker.terminate()
      worker = null
      ready = null
    }
  }, IDLE_UNLOAD_MS)
}

/** The person's choice of model (Settings, or the first-use card): 'best' or 'small'. The next use loads it. */
export function chooseModel(choice: 'best' | 'small'): void {
  if (choice === 'small') localStorage.setItem(VOICE_MODEL_KEY, 'small')
  else localStorage.removeItem(VOICE_MODEL_KEY)
  dropWorker()
}

/** For checks: start again with a fresh worker, with the small model on the processor only ('wasm') or the best there is ('auto'). */
export function resetVoice(to: 'auto' | 'wasm'): void {
  dropWorker()
  prefer = to
}
// The best there is: the large model on a capable graphics card, the small one on the processor otherwise.
let prefer: 'auto' | 'wasm' = 'auto'

/**
 * Loads the model (downloading it the first time). Resolves with where it runs ('webgpu' or 'wasm')
 * and which model it is: the small one when the large one was wanted but the card could not run it.
 */
export function loadVoice(progress?: (loaded: number, total: number) => void): Promise<{ device: string; tier: VoiceTier }> {
  if (progress) onProgress = progress
  if (ready) return ready
  const w = theWorker()
  restIdle()
  ready = new Promise<{ device: string; tier: VoiceTier }>((resolve, reject) => {
    // A download that stops moving fails after a while, instead of spinning for ever.
    let stall: ReturnType<typeof setTimeout> | null = null
    const arm = (): void => {
      if (stall) clearTimeout(stall)
      stall = setTimeout(() => {
        w.removeEventListener('message', on)
        dropWorker()
        reject(new VoiceError(VOICE_ERRORS.download))
      }, LOAD_STALL_MS)
    }
    const on = (e: MessageEvent<VoiceOut>): void => {
      const m = e.data
      if (m.type === 'progress') arm()
      else if (m.type === 'ready') {
        if (stall) clearTimeout(stall)
        w.removeEventListener('message', on)
        localStorage.setItem(VOICE_READY_KEY, modelKey(m.tier))
        resolve({ device: m.device, tier: m.tier })
      } else if (m.type === 'failed' && m.stage === 'load') {
        if (stall) clearTimeout(stall)
        w.removeEventListener('message', on)
        ready = null
        reject(new VoiceError(m.message === RUNTIME_MISMATCH ? VOICE_ERRORS.tampered : VOICE_ERRORS.download))
      }
    }
    w.addEventListener('message', on)
    arm()
    void wantedTier().then((tier) => w.postMessage({ type: 'load', tier } satisfies VoiceIn))
  })
  return ready
}

/**
 * Turns 16 kHz mono audio into text, one recording after the other: the model reads one at a time, and the last words
 * said at a result may still be on their way when the message box has some too.
 */
export function transcribe(audio: Float32Array, language: string): Promise<Heard> {
  const mine = line.then(() => read(audio, language))
  line = mine.catch(() => undefined)
  return mine
}
let line: Promise<unknown> = Promise.resolve()

/**
 * Gives up (and throws the worker away) when it takes far longer than the audio itself, which is what a machine too
 * slow for this looks like.
 */
async function read(audio: Float32Array, language: string): Promise<Heard> {
  await loadVoice()
  const w = theWorker()
  const id = ++seq
  const seconds = audio.length / 16000
  const limit = Math.max(25000, seconds * 8000)
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      dropWorker()
      reject(new VoiceError(VOICE_ERRORS.slow))
    }, limit)
    waiting.set(id, {
      resolve: (r) => (clearTimeout(timer), restIdle(), resolve(r)),
      reject: (e) => (clearTimeout(timer), restIdle(), reject(e)),
    })
    w.postMessage({ type: 'transcribe', id, audio, language } satisfies VoiceIn, [audio.buffer])
  })
}

// ───────────── the microphone ─────────────

export interface Listening {
  /** Ends listening and hands back what was recorded (16 kHz mono), or null if nothing was said. */
  finish(): Float32Array | null
  /** Ends listening and throws away what was recorded. */
  cancel(): void
}

// One microphone in the whole app. Whoever opens it takes it over: the one before stops listening and keeps what was
// said, in this window (the message box, pointing at a result) and in the quick window alike.
const MICROPHONE = 'ensemble.microphone'
let letGo: (() => void) | null = null
let others: BroadcastChannel | null = null

async function takeMicrophone(lost: () => void): Promise<() => void> {
  letGo?.()
  const mine = (): void => lost()
  letGo = mine
  let release: () => void = () => {}
  const held = new Promise<void>((r) => { release = r })
  const over = (): void => {
    if (letGo === mine) letGo = null
    release()
  }
  if (!navigator.locks || typeof BroadcastChannel === 'undefined') return over
  if (!others) {
    others = new BroadcastChannel(MICROPHONE)
    others.onmessage = () => letGo?.()
  }
  others.postMessage('mine')
  // The other window lets go as soon as it hears that. One that hangs does not keep the microphone from the person.
  const ask = (how: LockOptions): Promise<void> => new Promise((got, no) => {
    let had = false
    navigator.locks.request(MICROPHONE, how, () => { had = true; got(); return held }).catch((e: unknown) => { no(e); if (had && letGo === mine) lost() })
  })
  try {
    await ask({ signal: AbortSignal.timeout(1_500) })
  } catch {
    await ask({ steal: true }).catch(() => undefined)
  }
  return over
}

/** Alt+V belongs to the message box, except while the person points at a result: there it is the microphone of the pointing. */
export const voiceKey = { pointing: false }

/**
 * Opens the microphone. Levels (0 to 1) arrive as it listens; onQuiet fires after speech, then a pause. onTooLong also
 * says that the microphone was opened elsewhere. With onSound the sound is handed over as it comes in, and listening
 * goes on through every pause until it is ended.
 */
export async function listen(opts: { onLevel(level: number): void; onQuiet(): void; onTooLong(): void; onSound?(d: Float32Array): void }): Promise<Listening> {
  if (!navigator.mediaDevices?.getUserMedia) throw new VoiceError(VOICE_ERRORS.noMic)
  let stream: MediaStream
  let early = false
  let open = false
  const release = await takeMicrophone(() => { if (open) opts.onTooLong(); else early = true })
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
  } catch (e) {
    release()
    const name = (e as DOMException)?.name
    if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') throw new VoiceError(VOICE_ERRORS.noMic)
    if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') throw new VoiceError(VOICE_ERRORS.blocked)
    throw new VoiceError(VOICE_ERRORS.busy)
  }
  const ctx = new AudioContext({ sampleRate: 16000 })
  const source = ctx.createMediaStreamSource(stream)
  // A script processor is old but simple, and enough for a few seconds of speech at 16 kHz.
  const proc = ctx.createScriptProcessor(2048, 1, 1)
  const chunks: Float32Array[] = []
  let heard = false
  // The room's own noise: the quietest moment heard so far (speech never lowers it).
  let floor = 1
  let quietFor = 0
  let total = 0
  let closed = false
  proc.onaudioprocess = (e) => {
    if (closed) return
    const d = e.inputBuffer.getChannelData(0)
    if (opts.onSound) opts.onSound(new Float32Array(d))
    else chunks.push(new Float32Array(d))
    let sum = 0
    for (let i = 0; i < d.length; i++) sum += d[i] * d[i]
    const rms = Math.sqrt(sum / d.length)
    const secs = d.length / 16000
    total += secs
    floor = Math.min(floor, Math.max(rms, 0.002))
    // Speech stands well above the room's noise; a noisy room raises the bar, but only so far.
    const speaking = rms > Math.min(0.06, Math.max(0.015, floor * 3))
    if (speaking) {
      heard = true
      quietFor = 0
    } else quietFor += secs
    opts.onLevel(Math.min(1, rms * 9))
    if (opts.onSound) return
    if (heard && quietFor > 1.4) opts.onQuiet()
    else if (!heard && total > 10) opts.onQuiet()
    if (total > 120) opts.onTooLong()
  }
  source.connect(proc)
  proc.connect(ctx.destination)
  const close = (): void => {
    if (closed) return
    closed = true
    try {
      proc.disconnect()
      source.disconnect()
    } catch {
      /* already apart */
    }
    for (const t of stream.getTracks()) t.stop()
    void ctx.close().catch(() => {})
    release()
  }
  // Pulled out while it listens.
  if (opts.onSound) for (const t of stream.getTracks()) t.addEventListener('ended', () => !closed && opts.onTooLong())
  open = true
  // Opened elsewhere while this one was still opening.
  if (early) setTimeout(() => !closed && opts.onTooLong(), 0)
  return {
    finish() {
      close()
      if (!heard) return null
      return joinChunks(chunks)
    },
    cancel: close,
  }
}

export function joinChunks(chunks: Float32Array[]): Float32Array {
  const n = chunks.reduce((t, c) => t + c.length, 0)
  const out = new Float32Array(n)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}

/** Any audio the browser can read (a WAV, say), as 16 kHz mono: how a test feeds the same path. */
export async function decodeTo16k(bytes: ArrayBuffer): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(1, 16000, 16000)
  const buf = await ctx.decodeAudioData(bytes)
  const off = new OfflineAudioContext(1, Math.ceil(buf.duration * 16000), 16000)
  const src = off.createBufferSource()
  src.buffer = buf
  src.connect(off.destination)
  src.start()
  const out = await off.startRendering()
  return new Float32Array(out.getChannelData(0))
}
