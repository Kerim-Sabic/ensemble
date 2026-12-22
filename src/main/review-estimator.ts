import { nativeClip } from '@shared/astra'
import { localFilePath } from '@shared/clip-readiness'
import { type ClipTimingResult, PLAN_CLIPS } from '@shared/review-estimate'
import { findTool, probeTimeline, refusePath } from './film-scan'

/** One explicitly opened desktop estimate. No model, service, transcript, grant or cache. */
export class ReviewEstimator {
  private current?: { id: string; controller: AbortController }

  constructor(
    private probe = probeTimeline,
    private available = () => !!findTool('ffprobe'),
    private timeout = 12_000
  ) {}

  cancel(id?: string): void {
    if (this.current && (id === undefined || this.current.id === id)) {
      this.current.controller.abort()
      this.current = undefined
    }
  }

  async start(id: string, paths: unknown): Promise<ClipTimingResult[]> {
    if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id) || !Array.isArray(paths) || !paths.length) return []
    this.cancel()
    const job = this.current = { id, controller: new AbortController() }
    const signal = AbortSignal.any([job.controller.signal, AbortSignal.timeout(this.timeout)])
    try {
      const wanted = paths.slice(0, PLAN_CLIPS)
      const out: ClipTimingResult[] = wanted.map(() => ({ issue: 'timeout' }))
      const ok = this.available()
      const pending = new Map<string, number[]>()
      for (const [i, file] of wanted.entries()) {
        if (typeof file !== 'string' || !localFilePath(file) || !nativeClip(file) || refusePath(file)) {
          out[i] = { issue: 'local' }
        } else if (!ok) {
          out[i] = { issue: 'probe' }
        } else {
          const indices = pending.get(file) ?? []
          indices.push(i)
          pending.set(file, indices)
        }
      }
      const work = pending.entries()
      const worker = async () => {
        for (const [file, indices] of work) {
          if (signal.aborted) return
          const facts = await this.probe(file, signal).catch(() => undefined)
          if (signal.aborted) return
          for (const i of indices) out[i] = facts ? { facts } : { issue: 'unavailable' }
        }
      }
      await Promise.all([worker(), worker()])
      return this.current === job ? out : []
    } finally {
      if (this.current === job) this.current = undefined
    }
  }
}
