// Embedding models that run locally on the CPU through transformers.js (ONNX Runtime).
// The library is loaded only when a vector is first needed, so lexical search never pays for it.

import os from 'node:os'
import path from 'node:path'
import type { Embedder } from './types'

export interface ModelSpec {
  /** Hugging Face repository with ONNX weights. */
  repo: string
  dim: number
  pooling: 'mean' | 'cls' | 'last_token'
  queryPrefix: string
  docPrefix: string
  /** Texts are cut to this many tokens. */
  maxTokens: number
  /** Weight format for queries and for documents ('fp32', 'q8', 'int8', 'fp16' …). */
  dtype: string
  licence: string
}

export const MODELS: Record<string, ModelSpec> = {
  'multilingual-e5-small': {
    repo: 'Xenova/multilingual-e5-small',
    dim: 384,
    pooling: 'mean',
    queryPrefix: 'query: ',
    docPrefix: 'passage: ',
    maxTokens: 512,
    dtype: 'fp32',
    licence: 'MIT',
  },
  // The same model with 8-bit weights: a quarter of the download and about 2.5 times the speed on a
  // CPU. Its vectors differ slightly, so it has its own name and its own vectors.
  'multilingual-e5-small-q8': {
    repo: 'Xenova/multilingual-e5-small',
    dim: 384,
    pooling: 'mean',
    queryPrefix: 'query: ',
    docPrefix: 'passage: ',
    maxTokens: 512,
    dtype: 'q8',
    licence: 'MIT',
  },
  'bge-small-en-v1.5': {
    repo: 'Xenova/bge-small-en-v1.5',
    dim: 384,
    pooling: 'cls',
    queryPrefix: 'Represent this sentence for searching relevant passages: ',
    docPrefix: '',
    maxTokens: 512,
    dtype: 'fp32',
    licence: 'MIT',
  },
  'qwen3-embedding-0.6b': {
    repo: 'onnx-community/Qwen3-Embedding-0.6B-ONNX',
    dim: 1024,
    pooling: 'last_token',
    queryPrefix: 'Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery: ',
    docPrefix: '',
    maxTokens: 512,
    dtype: 'fp32',
    licence: 'Apache-2.0',
  },
}

export interface EmbedderOptions {
  /** Where model files are kept. Default: CORTEX_MODEL_DIR, or ~/.cortex/models. */
  cacheDir?: string
  /** Threads ONNX Runtime may use. Default: half the cores, at most 8. */
  threads?: number
  /** Texts per forward pass when embedding documents. */
  batchSize?: number
  /** ONNX Runtime device. 'cpu' unless a one-time bulk embedding is run elsewhere. */
  device?: string
  /** Overrides the model's weight format. */
  dtype?: string
  /** Called while model files download: bytes so far and in all, over every file. */
  onDownload?: (loaded: number, total: number) => void
}

export const defaultModelDir = (): string => process.env.CORTEX_MODEL_DIR || path.join(os.homedir(), '.cortex', 'models')

interface Loaded {
  tokenizer: any
  model: any
}

export class LocalEmbedder implements Embedder {
  readonly id: string
  readonly dim: number
  private loading: Promise<Loaded> | null = null
  private cache = new Map<string, Float32Array>()

  constructor(
    readonly name: string,
    readonly spec: ModelSpec,
    private opts: EmbedderOptions = {},
  ) {
    // The id names the vector space. Quantised weights give slightly different vectors, but the
    // same space, so query and document vectors may come from different weight formats.
    this.id = name
    this.dim = spec.dim
  }

  private load(): Promise<Loaded> {
    if (!this.loading) {
      this.loading = (async () => {
        const tf: any = await import('@huggingface/transformers')
        tf.env.cacheDir = this.opts.cacheDir || defaultModelDir()
        tf.env.allowRemoteModels = process.env.CORTEX_OFFLINE !== '1'
        const threads = this.opts.threads ?? Math.max(1, Math.min(8, Math.floor(os.cpus().length / 2)))
        const files = new Map<string, { loaded: number; total: number }>()
        const progress_callback = (p: { status?: string; file?: string; loaded?: number; total?: number }): void => {
          if (!this.opts.onDownload || p.status !== 'progress' || !p.file) return
          files.set(p.file, { loaded: p.loaded || 0, total: p.total || 0 })
          let loaded = 0
          let total = 0
          for (const f of files.values()) {
            loaded += f.loaded
            total += f.total
          }
          this.opts.onDownload(loaded, total)
        }
        const tokenizer = await tf.AutoTokenizer.from_pretrained(this.spec.repo, { progress_callback })
        const model = await tf.AutoModel.from_pretrained(this.spec.repo, {
          progress_callback,
          dtype: this.opts.dtype || this.spec.dtype,
          device: this.opts.device || 'cpu',
          session_options: { intraOpNumThreads: threads, interOpNumThreads: 1 },
        })
        return { tokenizer, model }
      })()
      this.loading.catch(() => {
        this.loading = null
      })
    }
    return this.loading
  }

  /** Loads the model now, so the first search does not wait for it. */
  async warm(): Promise<void> {
    await this.embed(['warm up'])
  }

  private async embed(texts: string[]): Promise<Float32Array[]> {
    const { tokenizer, model } = await this.load()
    const inputs = tokenizer(texts, { padding: true, truncation: true, max_length: this.spec.maxTokens })
    const out = await model(inputs)
    const hidden = out.last_hidden_state ?? out.token_embeddings ?? Object.values(out)[0]
    const [b, t, h] = hidden.dims as [number, number, number]
    const data = hidden.data as Float32Array
    const mask = inputs.attention_mask.data as BigInt64Array
    const dim = this.dim
    const res: Float32Array[] = []
    for (let i = 0; i < b; i++) {
      const v = new Float32Array(h)
      if (this.spec.pooling === 'cls') {
        v.set(data.subarray(i * t * h, i * t * h + h))
      } else if (this.spec.pooling === 'last_token') {
        // The last real token: padding may be on either side.
        let last = t - 1
        if (mask[i * t + t - 1] === 0n) {
          last = 0
          for (let j = 0; j < t; j++) if (mask[i * t + j] !== 0n) last = j
        }
        v.set(data.subarray((i * t + last) * h, (i * t + last) * h + h))
      } else {
        let count = 0
        for (let j = 0; j < t; j++) {
          if (mask[i * t + j] === 0n) continue
          count++
          const off = (i * t + j) * h
          for (let d = 0; d < h; d++) v[d] += data[off + d]
        }
        if (count) for (let d = 0; d < h; d++) v[d] /= count
      }
      // A model with nested (Matryoshka) dimensions can be cut to a shorter vector.
      const cut = dim < h ? v.subarray(0, dim) : v
      let norm = 0
      for (let d = 0; d < cut.length; d++) norm += cut[d] * cut[d]
      norm = Math.sqrt(norm) || 1
      const unit = new Float32Array(cut.length)
      for (let d = 0; d < cut.length; d++) unit[d] = cut[d] / norm
      res.push(unit)
    }
    return res
  }

  async embedQuery(text: string): Promise<Float32Array> {
    const key = text.trim()
    const had = this.cache.get(key)
    if (had) return had
    const [v] = await this.embed([this.spec.queryPrefix + key])
    this.cache.set(key, v)
    if (this.cache.size > 256) this.cache.delete(this.cache.keys().next().value as string)
    return v
  }

  /** Forgets remembered query vectors (the eval uses this to time real work). */
  clearCache(): void {
    this.cache.clear()
  }

  async embedDocuments(texts: string[]): Promise<Float32Array[]> {
    const size = this.opts.batchSize ?? 16
    // Similar lengths together, so a batch is not padded to its longest text.
    const order = texts.map((_, i) => i).sort((a, b) => texts[a].length - texts[b].length)
    const out: Float32Array[] = new Array(texts.length)
    for (let i = 0; i < order.length; i += size) {
      const idx = order.slice(i, i + size)
      const vecs = await this.embed(idx.map((j) => this.spec.docPrefix + texts[j]))
      idx.forEach((j, k) => (out[j] = vecs[k]))
    }
    return out
  }

  async dispose(): Promise<void> {
    const l = this.loading
    this.loading = null
    if (l) {
      try {
        const { model } = await l
        await model.dispose?.()
      } catch {
        /* never loaded */
      }
    }
  }
}

export function createEmbedder(name: string, opts: EmbedderOptions = {}): LocalEmbedder {
  const spec = MODELS[name]
  if (!spec) throw new Error(`Unknown embedding model "${name}". Known: ${Object.keys(MODELS).join(', ')}.`)
  return new LocalEmbedder(name, spec, opts)
}
