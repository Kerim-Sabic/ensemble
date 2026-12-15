// Speech to text on this computer: Whisper run by transformers.js in a worker. On a capable graphics
// card (WebGPU with half precision) it is the large model; everywhere else, and whenever the card
// cannot do it, the small one on the processor (WebAssembly). The model and the runtime are fetched
// once, on first use, and kept in the window's cache, so it works offline afterwards. Audio never
// leaves this worker.
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers'
import { collapseRepeats, normalizeLevel, splitAtPauses, trimSilence } from './voice-audio'
import { RUNTIME_MISMATCH, VOICE_MODELS, VOICE_RUNTIME, VOICE_VOCABULARY, type VoiceIn, type VoiceOut, type VoiceTier } from './voice-protocol'
import { AUTO_LANGUAGES, WHISPER_CODES } from './voice-commands'

env.allowLocalModels = false
// No cross-origin isolation in the window, so no shared memory: one thread.
if (env.backends.onnx.wasm) env.backends.onnx.wasm.numThreads = 1
// The runtime is fetched, checked and kept here (below), not by the library.
env.useWasmCache = false

const post = (m: VoiceOut): void => (self as unknown as Worker).postMessage(m)

const hex = (buf: ArrayBuffer): string => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')

/**
 * The runtime's two files, fetched once from jsDelivr and kept in this window's cache, and used
 * only when their bytes match the fingerprints pinned in the code. A copy that does not match,
 * cached or fresh, is never run: the audio this worker holds must not reach code nobody checked.
 */
async function verifiedRuntime(onBytes: (loaded: number, total: number) => void): Promise<{ mjs: string; wasm: string }> {
  const base = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${VOICE_RUNTIME.version}/dist/`
  const cache = typeof caches !== 'undefined' ? await caches.open('ensemble-voice-runtime').catch(() => null) : null
  const totals = new Map<string, { loaded: number; total: number }>()
  const tell = (): void => {
    let loaded = 0
    let total = 0
    for (const t of totals.values()) {
      loaded += t.loaded
      total += t.total
    }
    onBytes(loaded, total)
  }
  const one = async (f: { name: string; sha256: string }, type: string): Promise<string> => {
    const url = base + f.name
    let bytes: ArrayBuffer | null = null
    const kept = await cache?.match(url).catch(() => undefined)
    if (kept) {
      const b = await kept.arrayBuffer()
      if (hex(await crypto.subtle.digest('SHA-256', b)) === f.sha256) bytes = b
      else await cache?.delete(url).catch(() => false)
    }
    if (!bytes) {
      const res = await fetch(url)
      if (!res.ok || !res.body) throw new Error(`The speech runtime could not be downloaded (${res.status})`)
      const total = Number(res.headers.get('content-length')) || 0
      const reader = res.body.getReader()
      const parts: Uint8Array[] = []
      let loaded = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        parts.push(value)
        loaded += value.length
        totals.set(f.name, { loaded, total: Math.max(total, loaded) })
        tell()
      }
      const all = new Uint8Array(loaded)
      let at = 0
      for (const p of parts) {
        all.set(p, at)
        at += p.length
      }
      bytes = all.buffer
      if (hex(await crypto.subtle.digest('SHA-256', bytes)) !== f.sha256) throw new Error(RUNTIME_MISMATCH)
      await cache?.put(url, new Response(bytes.slice(0), { headers: { 'content-type': type } })).catch(() => undefined)
    }
    return URL.createObjectURL(new Blob([bytes], { type }))
  }
  const [mjs, wasm] = await Promise.all([one(VOICE_RUNTIME.mjs, 'text/javascript'), one(VOICE_RUNTIME.wasm, 'application/wasm')])
  return { mjs, wasm }
}

let asr: AutomaticSpeechRecognitionPipeline | null = null
let loading: Promise<void> | null = null
let device: 'webgpu' | 'wasm' = 'wasm'
let tier: VoiceTier = 'small'

type Adapter = { isFallbackAdapter?: boolean; features?: { has(f: string): boolean }; info?: { isFallbackAdapter?: boolean } }

/** A real graphics card that does half precision: a software stand-in (a fallback adapter) is slower than the processor. */
async function capableGpu(): Promise<boolean> {
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<Adapter | null> } }).gpu
    const a = gpu ? await gpu.requestAdapter() : null
    return !!a && !a.isFallbackAdapter && !a.info?.isFallbackAdapter && !!a.features?.has('shader-f16')
  } catch {
    return false
  }
}

async function load(want: VoiceTier): Promise<void> {
  // Bytes per file, so the progress shown is of the whole download.
  const files = new Map<string, { loaded: number; total: number }>()
  const progress = (p: { status?: string; file?: string; loaded?: number; total?: number }): void => {
    if (p.status !== 'progress' || !p.file || !p.total) return
    files.set(p.file, { loaded: p.loaded || 0, total: p.total })
    let loaded = 0
    let total = 0
    for (const f of files.values()) {
      loaded += f.loaded
      total += f.total
    }
    post({ type: 'progress', loaded, total })
  }
  // The runtime first, checked against its fingerprints; its download counts in the progress too.
  const runtime = await verifiedRuntime((loaded, total) => progress({ status: 'progress', file: 'runtime', loaded, total }))
  if (env.backends.onnx.wasm) env.backends.onnx.wasm.wasmPaths = runtime
  const make = (t: VoiceTier): Promise<AutomaticSpeechRecognitionPipeline> => {
    const m = VOICE_MODELS[t]
    return pipeline('automatic-speech-recognition', m.model, { revision: m.revision, dtype: m.dtype as never, device: m.device, progress_callback: progress }) as Promise<AutomaticSpeechRecognitionPipeline>
  }
  if (want === 'large' && (await capableGpu())) {
    try {
      const p = await make('large')
      // One short run proves the card can do it (and readies it); a card that cannot gives way to the small model.
      await p(new Float32Array(16000), { language: 'english', task: 'transcribe' })
      asr = p
      device = 'webgpu'
      tier = 'large'
      return
    } catch {
      asr = null
      /* fall back to the small model on the processor */
    }
  }
  asr = await make('small')
  device = 'wasm'
  tier = 'small'
}

type Parts = {
  processor(a: Float32Array): Promise<{ input_features: unknown }>
  model: { generate(x: unknown): Promise<{ tolist(): (number | bigint)[][] }>; generation_config: { lang_to_id?: Record<string, number> } }
  tokenizer: { encode(t: string, o?: unknown): number[]; decode(ids: number[], o?: unknown): string; convert_tokens_to_ids(t: string[]): number[] }
}

/** How likely "no speech" is, and which of the allowed languages is likeliest: one decoder step after <|startoftranscript|>. */
async function probe(p: Parts, features: unknown, allowed: string[]): Promise<{ language: string; nospeech: number }> {
  const [sot, none] = p.tokenizer.convert_tokens_to_ids(['<|startoftranscript|>', '<|nospeech|>'])
  const lang = p.model.generation_config.lang_to_id || {}
  const keep = new Map(allowed.map((l) => [lang[`<|${WHISPER_CODES[l] || 'en'}|>`], l]))
  let nospeech = 0
  const only = (_ids: unknown, logits: { data: Float32Array }): unknown => {
    const d = logits.data
    let max = -Infinity
    for (let i = 0; i < d.length; i++) if (d[i] > max) max = d[i]
    let sum = 0
    for (let i = 0; i < d.length; i++) sum += Math.exp(d[i] - max)
    if (none != null && none >= 0) nospeech = Math.exp(d[none] - max) / sum
    for (let i = 0; i < d.length; i++) if (!keep.has(i)) d[i] = -Infinity
    return logits
  }
  // Whisper's own generation hides <|nospeech|>: here it must be seen, so nothing is suppressed.
  const out = await p.model.generate({ inputs: features, decoder_input_ids: [sot], max_new_tokens: 1, logits_processor: [only], suppress_tokens: null, begin_suppress_tokens: null })
  return { language: keep.get(Number(out.tolist()[0].at(-1))) || allowed[0], nospeech }
}

/** Above this, Whisper itself judges there was no speech (the threshold of OpenAI's own whisper), and nothing is written. */
const NO_SPEECH = 0.6

/**
 * A prompt can make Whisper stop early, or write a sentence nobody said, so speech is read without
 * the names first; the reading with them is kept only when its length is close to that one's.
 */
const SHORTER = 0.9
const LONGER = 1.25

const count = (t: string): number => t.split(/\s+/).filter(Boolean).length

/**
 * What was said, as text. The silence around the speech is cut and quiet speech brought up; speech
 * longer than 30 seconds is read in pieces split at its pauses, each told what the one before said;
 * and in English, on the large model, Whisper is told the product names to expect. Each of these
 * measured better on the 7.0.3 bench.
 */
async function decode(audio: Float32Array, language: string): Promise<{ text: string; language: string }> {
  const p = asr as unknown as Parts
  const trimmed = trimSilence(audio)
  if (!trimmed.length) return { text: '', language }
  const pieces = splitAtPauses(normalizeLevel(trimmed))
  const [sot, transcribe, plain, prev] = p.tokenizer.convert_tokens_to_ids(['<|startoftranscript|>', '<|transcribe|>', '<|notimestamps|>', '<|startofprev|>'])
  const lang = p.model.generation_config.lang_to_id || {}
  const texts: string[] = []
  for (const [k, piece] of pieces.entries()) {
    const { input_features } = await p.processor(piece)
    // The probe costs a second pass over the audio. It is needed to choose the language, and on the small
    // model, whose "no speech" is reliable (0.78 on a keyboard and a breath, at most 0.12 on speech, on the
    // bench); the large one's is not (0 on both), and its readings are checked against each other instead.
    if (k === 0 && (language === 'auto' || tier === 'small')) {
      const r = await probe(p, input_features, language === 'auto' ? AUTO_LANGUAGES : [language])
      language = r.language
      if (r.nospeech > NO_SPEECH && pieces.length === 1) return { text: '', language }
    }
    const said = texts.join(' ').split(/\s+/).slice(-40).join(' ')
    const read = async (names: boolean): Promise<string> => {
      const before = `${names ? VOICE_VOCABULARY : ''} ${said}`.trim()
      const context = before ? [prev, ...p.tokenizer.encode(' ' + before, { add_special_tokens: false }).slice(-200)] : []
      const ids = [...context, sot, lang[`<|${WHISPER_CODES[language] || 'en'}|>`], transcribe, plain]
      const out = await p.model.generate({ inputs: input_features, decoder_input_ids: ids, max_new_tokens: 444 - ids.length })
      const tokens = out.tolist()[0].map(Number).slice(ids.length)
      return collapseRepeats(p.tokenizer.decode(tokens, { skip_special_tokens: true }).trim())
    }
    const without = await read(false)
    const n = count(without)
    if (language === 'english' && tier === 'large' && n >= 2) {
      // The names only correct the spelling of what was heard: a reading with them that is much shorter
      // (stopped early) or much longer (made up) than the one without is not taken.
      const withNames = await read(true)
      const m = count(withNames)
      texts.push(m >= SHORTER * n && m <= LONGER * n + 2 ? withNames : without)
    } else texts.push(without)
  }
  return { text: texts.filter(Boolean).join(' '), language }
}

self.onmessage = async (e: MessageEvent<VoiceIn>) => {
  const m = e.data
  if (m.type === 'load') {
    try {
      loading ??= load(m.tier)
      await loading
      post({ type: 'ready', device, tier })
    } catch (err) {
      loading = null
      post({ type: 'failed', stage: 'load', message: (err as Error)?.message || String(err) })
    }
    return
  }
  if (m.type === 'transcribe') {
    try {
      if (!loading) throw new Error('Not loaded')
      await loading
      const t0 = performance.now()
      const r = await decode(m.audio, m.language || 'english')
      post({ type: 'result', id: m.id, text: r.text, ms: Math.round(performance.now() - t0), device, language: r.language })
    } catch (err) {
      post({ type: 'failed', stage: 'transcribe', id: m.id, message: (err as Error)?.message || String(err) })
    }
  }
}
