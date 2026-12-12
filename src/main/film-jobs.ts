import type { FilmScanResult } from '../shared/film-scan'

type Analyze = (path: string, signal: AbortSignal) => Promise<FilmScanResult>

export class FilmJobs {
  private readonly jobs = new Map<string, AbortController>()
  constructor(private readonly analyze: Analyze) {}

  async start(path: string, id: string): Promise<FilmScanResult> {
    if (typeof path !== 'string' || !path || typeof id !== 'string' || !/^[\w-]{1,100}$/.test(id))
      return { ok: false, error: 'Choose a local video and try again.' }
    if (this.jobs.size >= 2 || this.jobs.has(id))
      return { ok: false, error: 'Another analysis is running. Wait for it or cancel it first.' }
    const job = new AbortController()
    this.jobs.set(id, job)
    try {
      const result = await this.analyze(path, job.signal)
      return job.signal.aborted ? { ok: false, error: 'Analysis cancelled.' } : result
    } catch {
      return { ok: false, error: job.signal.aborted ? 'Analysis cancelled.' : 'Could not analyse the clip. Try another file.' }
    } finally {
      this.jobs.delete(id)
    }
  }
  cancel(id: string) { this.jobs.get(id)?.abort() }
  stopAll() { for (const job of this.jobs.values()) job.abort() }
}
