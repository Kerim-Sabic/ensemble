import { headline, type AwayCounts } from '@shared/away'
import type { JobView } from '@shared/job'
import { waitsFor } from '../job/waits'

/**
 * The sentence over the calm page: what got done, and THE number of what needs the person, the one every other place
 * says (home/needs.ts). What did not finish is in the line under it, or needs the person and is in the number already.
 */
export function calmTitle(c: AwayCounts, needs: number, back: boolean): string {
  return c.done || c.part || needs ? headline({ ...c, waiting: needs, broke: 0 }, back) : headline(c, back)
}

/** Whether a job left something for the person or chose something for them: that stands on the calm page itself, never behind its line. */
export const leftBy = (job: Pick<JobView, 'asides' | 'state'> | null | undefined): boolean => !!job && job.asides.length > 0 && job.state !== 'stopped' && (job.state !== 'taken' || waitsFor(job).length > 0)
