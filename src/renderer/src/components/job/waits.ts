import type { Aside, JobView } from '@shared/job'

/** What a job left for the person and they have not answered yet. It goes on waiting after "Take it": taking the work is no answer. */
export const waitsFor = (job: Pick<JobView, 'asides'>): Aside[] => job.asides.filter((a) => a.how === 'set-aside' && !a.said)
