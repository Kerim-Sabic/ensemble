import path from 'node:path'
import { ReviewEstimator } from '../../src/main/review-estimator'
import { clipWork, PLAN_CLIPS, reviewWork, timelineBudget, type ClipTiming } from '../../src/shared/review-estimate'
import type { Ctx } from './ctx'

export default async function estimate(c: Ctx): Promise<void> {
  const { check, same } = c
  const film: ClipTiming = { duration: 59.9, frames: 1797, fps: 30, videoEnd: 59.9, audioEnd: 59.859592, hasAudio: true }
  const silent = (frames: number) => ({ frames, fps: 30, duration: frames / 30, hasAudio: false })
  const row = (pages: number) => ({ facts: silent(pages * 12) })
  const long = [row(2048), row(1), row(2048)]
  same('equal to the clip limit ends a reply', reviewWork([row(2048)]).sharedLimit, 'at')
  same('one extra picture needs continuation', reviewWork([{ facts: silent(2048 * 12 + 1) }]).sharedLimit, 'over')
  same('below both thresholds', reviewWork([row(2047), row(2047)]).splitLimit, 'below')
  same('reply limit reached across three smaller clips', reviewWork([row(2000), row(2000), row(96)]).splitLimit, 'at')
  same('one more page over combined limit', reviewWork(long).sharedLimit, 'over')
  same('audio can travel in the same or separate pages', clipWork(film),
    { frames: 1797, pictures: 150, sound: 2, limit: 318, approximate: false, together: 150, separate: 152 })
  same('a page can fit with shared sound but fail with separate sound',
    reviewWork([{ facts: { ...silent(24576), hasAudio: true, audioEnd: 1 } }]).splitLimit, 'over')
  same('unknown data is never a zero-length review', reviewWork([{ issue: 'probe' }, { facts: { ...film, fps: 0, frames: undefined } }]).known, 0)
  same('no frame count uses picture time rather than a longer soundtrack', clipWork({ ...film, duration: 82, frames: undefined, videoEnd: 60 })?.frames, 1800)
  check('estimated counts are marked', !!clipWork({ ...film, frames: undefined })?.approximate && !!clipWork({ ...film, audioEnd: undefined })?.approximate)
  check('zero, infinity, oversize products and invalid page size are refused', !clipWork(silent(0)) && !clipWork(silent(Infinity)) &&
    !clipWork({ ...film, fps: 1e110, frames: undefined }) && !clipWork(film, 0))
  same('absent counts keep existing native limit', timelineBudget(), 512)
  const file = path.resolve('synthetic-trailer.mp4')
  const second = path.resolve('opening.webm')
  const calls: string[] = []
  let running = 0, peak = 0
  const wait = (ms: number) => new Promise<void>(ok => setTimeout(ok, ms))
  const estimator = new ReviewEstimator(async (p) => {
    calls.push(p)
    peak = Math.max(++running, peak)
    await wait(p === file ? 15 : 1)
    --running
    if (p === second) throw Error('unreadable')
    return film
  }, () => true)
  const malformed = ['http://site/video.mp4', '\\\\host\\remote.mp4', 'relative.mp4', second + '.m3u8', file + '\0.mp4', {}, 1]
  same('external, malformed and unsupported paths are never probed', await estimator.start('t1', malformed), malformed.map(() => ({ issue: 'local' })))
  same('zero file opens', calls, [])
  const result = await estimator.start('t2', [file, second, file, path.resolve('end.mp4')])
  same('failures keep position independent of finish order', result, [{ facts: film }, { issue: 'unavailable' }, { facts: film }, { facts: film }])
  check('a repeated path is probed once and concurrency stays at two', calls.length === 3 && peak === 2)
  check('probe results never echo paths or errors', !JSON.stringify(result).includes('trailer') && !JSON.stringify(result).includes('unreadable'))
  const none = new ReviewEstimator(async () => { throw Error('never') }, () => false)
  same('missing tool is specific', await none.start('t3', [file]), [{ issue: 'probe' }])
  same('a huge list cannot start unbounded work', (await none.start('t3', Array(PLAN_CLIPS + 500).fill(file))).length, PLAN_CLIPS)
  same('malformed requests do nothing', [await none.start('', [file]), await none.start('bad', 'p')], [[], []])
  let stopped = 0
  const slow = async (_: string, signal: AbortSignal) => {
    await new Promise<void>(done => {
      const t = setTimeout(done, 600)
      signal.addEventListener('abort', () => { stopped++; clearTimeout(t); done() }, { once: true })
    })
    return film
  }
  const abortable = new ReviewEstimator(slow, () => true)
  const one = abortable.start('open', [file, second])
  const two = abortable.start('open-again', [second])
  abortable.cancel('open')
  same('replacement cancels both workers and stale results are discarded', await one, [])
  same('closing a stale modal cannot cancel the new one', stopped, 2)
  abortable.cancel()
  same('renderer exit leaves no result', await two, [])
  same('renderer exit aborts remaining work', stopped, 3)
  const timeout = new ReviewEstimator(slow, () => true, 25)
  same('deadline never reports partial facts as complete', await timeout.start('timeout', [file, second, file]),
    [{ issue: 'timeout' }, { issue: 'timeout' }, { issue: 'timeout' }])
  same('deadline cancelled both workers', stopped, 5)
}
