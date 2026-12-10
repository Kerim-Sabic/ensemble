// A cross-encoder that reads the question and each of the best few passages together and scores how well the
// passage answers it. It reorders the first stage's top results (blended with their first-stage order, never
// replacing it), so the passage that answers a paraphrased question comes first. CPU only, loaded on first use.
//
// Chosen on eval.json's train split, 2026-12-10 (see README, "Reranking"): ms-marco-MiniLM-L-6 (Apache-2.0,
// about 23 MB in 8-bit) over the top 10, blended by rank fusion at weight 1, added 43 ms p50 / 66 ms p95 a search
// and raised recall@5 on all 50 queries from 0.86 to 0.91 (paraphrased 0.75 to 0.90). mxbai-rerank-xsmall was
// slower (366 ms p95) and weaker. The model was trained on English questions, so a query that is plainly in
// another language keeps the first-stage order.

import os from 'node:os'
import { defaultModelDir } from './embed'

export interface RerankerSpec {
  repo: string
  dtype: string
  /** Question and passage together are cut to this many tokens. */
  maxTokens: number
  licence: string
}

export const RERANKERS: Record<string, RerankerSpec> = {
  'ms-marco-MiniLM-L-6': { repo: 'Xenova/ms-marco-MiniLM-L-6-v2', dtype: 'q8', maxTokens: 160, licence: 'Apache-2.0 (trained on MS MARCO)' },
}

export const DEFAULT_RERANKER = 'ms-marco-MiniLM-L-6'

export interface Reranker {
  readonly id: string
  /** True once the model is loaded: until then a search keeps its first-stage order rather than wait. */
  readonly ready: boolean
  /** One score per passage, higher is better. */
  score(query: string, passages: string[]): Promise<number[]>
  /** Loads the model now. Rejects when it cannot be loaded (offline, say); searching goes on without it. */
  warm(): Promise<void>
}

export class LocalReranker implements Reranker {
  readonly id: string
  ready = false
  private loading: Promise<{ tokenizer: any; model: any }> | null = null
  /** After a failed load, when to try again (a download that failed offline may work later). */
  private retryAt = 0

  constructor(
    name: string,
    readonly spec: RerankerSpec,
    private opts: { cacheDir?: string; threads?: number } = {},
  ) {
    this.id = name
  }

  private load(): Promise<{ tokenizer: any; model: any }> {
    if (!this.loading) {
      this.loading = (async () => {
        const tf: any = await import('@huggingface/transformers')
        tf.env.cacheDir = this.opts.cacheDir || defaultModelDir()
        tf.env.allowRemoteModels = process.env.CORTEX_OFFLINE !== '1'
        const threads = this.opts.threads ?? Math.max(1, Math.min(8, Math.floor(os.cpus().length / 2)))
        const tokenizer = await tf.AutoTokenizer.from_pretrained(this.spec.repo)
        const model = await tf.AutoModelForSequenceClassification.from_pretrained(this.spec.repo, {
          dtype: this.spec.dtype,
          device: 'cpu',
          session_options: { intraOpNumThreads: threads, interOpNumThreads: 1 },
        })
        this.ready = true
        return { tokenizer, model }
      })()
      this.loading.catch(() => {
        this.loading = null
        this.retryAt = Date.now() + 10 * 60_000
      })
    }
    return this.loading
  }

  async warm(): Promise<void> {
    if (Date.now() < this.retryAt) throw new Error('The reranker could not be loaded; trying again later.')
    await this.load()
  }

  async score(query: string, passages: string[]): Promise<number[]> {
    if (!passages.length) return []
    const { tokenizer, model } = await this.load()
    const inputs = tokenizer(new Array(passages.length).fill(query), { text_pair: passages, padding: true, truncation: true, max_length: this.spec.maxTokens })
    const { logits } = await model(inputs)
    const data = logits.data as Float32Array
    const width = logits.dims[1] as number
    return passages.map((_, i) => data[i * width + (width - 1)])
  }
}

export function createReranker(name: string, opts: { cacheDir?: string; threads?: number } = {}): LocalReranker {
  const spec = RERANKERS[name]
  if (!spec) throw new Error(`Unknown reranker "${name}". Known: ${Object.keys(RERANKERS).join(', ')}.`)
  return new LocalReranker(name, spec, opts)
}

// Words that only another language has: Bosnian/Croatian/Serbian and German function words, and letters English
// does not use. A query with them keeps the first-stage order (the model only learned English).
const FOREIGN_WORDS = new Set(
  'je su da li sta šta što kako koji koja koje gdje zasto zašto kada ili nije biti ima nema treba moze može za od na sa iz ali pa te ovo ono und nicht warum wann'.split(' '),
)

/** True when a query reads as English (or as bare keywords), so the English reranker may judge it. */
export function rerankable(query: string): boolean {
  if (/[čćšžđČĆŠŽĐäöüßÄÖÜ]/.test(query)) return false
  const words = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  if (!words.length) return false
  const foreign = words.filter((w) => FOREIGN_WORDS.has(w)).length
  return foreign === 0 || foreign / words.length < 0.15
}

/**
 * Blends a first-stage order with the reranker's by rank fusion: each counts 1 / (k + rank), the reranker at
 * `weight`. Returns the new order as indexes into the first-stage list.
 */
export function blend(scores: number[], weight: number, k: number): number[] {
  const byScore = scores.map((s, i) => ({ s, i })).sort((a, b) => b.s - a.s)
  const total = scores.map((_, i) => 1 / (k + i + 1))
  byScore.forEach((x, rank) => {
    total[x.i] += weight / (k + rank + 1)
  })
  return total.map((s, i) => ({ s, i })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.i)
}
