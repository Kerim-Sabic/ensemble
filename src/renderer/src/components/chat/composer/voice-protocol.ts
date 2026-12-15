// What the message box and the speech worker say to each other.

/** Which speech model: the large one on a capable graphics card, the small one everywhere else. */
export type VoiceTier = 'large' | 'small'

/**
 * The two speech models. Each is pinned to an exact version (a commit of its repository), so the files
 * downloaded are always the same ones: a change upstream reaches nobody until a revision here changes.
 *
 * large: Whisper large-v3-turbo (809 M parameters), half precision, on the graphics card (WebGPU). On
 *   the 7.0.3 bench (an RTX 5080) against 7.0.2: 4.0 misheard words in 100 of accented English against
 *   7.1, 98 of 100 product names right against 75, 19% word errors in Bosnian against 81%.
 * small: Whisper base (74 M), 8-bit, on the processor (WebAssembly). What 7.0.2 used for everyone.
 *
 * mb is what the first use downloads: the model's files plus the 27 MB speech runtime. Sizes from the
 * Hugging Face file list at these revisions, checked 2026-12-15.
 */
export const VOICE_MODELS: Record<VoiceTier, { model: string; revision: string; dtype: 'q8' | Record<string, 'fp16'>; device: 'webgpu' | 'wasm'; mb: number }> = {
  large: {
    model: 'onnx-community/whisper-large-v3-turbo',
    revision: '360ebcde2559d60bb474678be3c1de9ef347d01a',
    dtype: { encoder_model: 'fp16', decoder_model_merged: 'fp16' },
    device: 'webgpu',
    mb: 1650,
  },
  small: {
    model: 'onnx-community/whisper-base',
    revision: '27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c',
    dtype: 'q8',
    device: 'wasm',
    mb: 107,
  },
}

/** The small model, under the names 7.0.2 used for it. */
export const VOICE_MODEL = VOICE_MODELS.small.model
export const VOICE_REVISION = VOICE_MODELS.small.revision
/** What the first use downloads on a computer with a capable graphics card: the large model and the runtime. */
export const VOICE_DOWNLOAD_MB = VOICE_MODELS.large.mb

/**
 * Names Whisper is told to expect, given to it as the text that came before (its own prompt), so it
 * writes "Claude" and "Vercel" rather than "Cloud" and "Versal". Spelled exactly as they should appear.
 */
export const VOICE_VOCABULARY = 'Ensemble, Cortex, Claude, ChatGPT, Gemini, Codex, Vercel, YouTube, Brave, Helix, Go crazy, Ultra.'

/**
 * The speech runtime (ONNX Runtime Web), fetched from jsDelivr on first use. It is code that runs
 * with the audio, so it runs only if its bytes match these fingerprints exactly: a changed copy is
 * refused. They are the files of the onnxruntime-web package transformers.js depends on, and
 * scripts/checks/voice.ts fails when that package changes and they were not updated with it.
 */
export const VOICE_RUNTIME = {
  version: '1.31.0-dev.20260914-8d85527a0',
  mjs: { name: 'ort-wasm-simd-threaded.asyncify.mjs', sha256: '0966b6105cd936744498aa60df7a22cbd47af3374dbc64a9ab561c08a71e3611' },
  wasm: { name: 'ort-wasm-simd-threaded.asyncify.wasm', sha256: '49871f5a4409519797e127440868a6d1923339d9185907f301a5b2a1d90af082' },
}

/** What the worker says when a downloaded runtime does not match its fingerprint. */
export const RUNTIME_MISMATCH = 'runtime-fingerprint-mismatch'

export type VoiceIn = { type: 'load'; tier: VoiceTier } | { type: 'transcribe'; id: number; audio: Float32Array; language: string }

export type VoiceOut =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'ready'; device: 'webgpu' | 'wasm'; tier: VoiceTier }
  | { type: 'result'; id: number; text: string; ms: number; device: 'webgpu' | 'wasm'; language: string }
  | { type: 'failed'; stage: 'load' | 'transcribe'; id?: number; message: string }
