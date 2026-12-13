import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { FilmJobs } from '../../src/main/film-jobs'
import { saveFilmProject } from '../../src/main/film-project'
import { emptyIdea, filmBrief, parseIdea, referenceRhythm, storyboard, type FilmIdea } from '../../src/shared/director'
import type { FilmScan } from '../../src/shared/film-scan'
import type { Ctx } from './ctx'

export default async function director58({ check, same, dataDir }: Ctx) {
  const idea: FilmIdea = { ...emptyIdea, title: 'Harbor Audio', brief: 'Show the change.\nKeep this exact sentence.' }
  check('valid plan round trips', JSON.stringify(parseIdea(idea)) === JSON.stringify(idea))
  check('reject bad plans', [null, { format: 'constructor' }, { direction: '__proto__' }, { seconds: 5 }, { fps: 50 },
    { title: 'A\nB' }, { sound: 'upload' }, { brief: 'a'.repeat(2401) }, { shots: [123] },
  ].every(item => !parseIdea(item && { ...idea, ...item })))
  const scan: FilmScan = { duration: 25, cuts: 9, hasAudio: true, moments: [{ kind: 'black', at: 0 }, { kind: 'cut', at: 1.5 }],
    width: 1920, height: 1080, fps: 30, warnings: ['private.mov'] }
  const reference = referenceRhythm(scan)
  same('extract only measurements', reference, { duration: 25, cuts: 9, first: 1.5, hasAudio: true })
  const plan = parseIdea({ ...idea, reference: { ...reference, path: 'private.mov' }, shots: ['', 'New reveal', '', '', ''] })!
  same('reference has an effect on the first cut and beat spacing', storyboard(plan).slice(0, 3).map(b => b.from), [0, 45, 225])
  check('keep edits and brief but omit private reference data', filmBrief(plan).includes(idea.brief) && filmBrief(plan).includes('New reveal') &&
    !JSON.stringify(plan).includes('private.mov'))
  check('silent export omits sound directions', storyboard({ ...plan, sound: 'silent' }).every(b => !b.audio))
  let exact = true
  for (const fps of [24, 30, 60] as const) for (const seconds of [6, 7, 15, 180]) {
    for (const first of [0.05, 2, 18]) for (const cuts of [1, 12, 300]) {
      const beats = storyboard({ ...idea, fps, seconds, reference: { duration: 20, hasAudio: false, cuts, first } })
      exact &&= beats[0].from === 0 && beats[4].to === seconds * fps &&
        beats.every((b, i) => b.to > b.from && Number.isInteger(b.to) && (!i || b.from === beats[i - 1].to))
    }
  }
  check('frame boundaries stay exact even on extreme reference timings', exact)
  const unsafe = { ...plan, title: '</div><img src=x> ${alert(1)}', brief: 'This should never be in code.' }
  const first = await saveFilmProject(dataDir, unsafe)
  const second = await saveFilmProject(dataDir, idea)
  check('save twice without overwriting', first !== second && (await readFile(join(first, 'brief.md'), 'utf8')).includes(unsafe.brief))
  same('fixed project file names', (await readdir(first)).sort(), ['brief.md', 'focus.film.ts', 'layers.film.ts', 'timeline.json'])
  const programs = await Promise.all(['focus', 'layers'].map(f => readFile(join(first, f + '.film.ts'), 'utf8')))
  check('opening programs use distinct geometry and encode all user text', programs[0].includes('torus') && programs[1].includes('box') &&
    programs.every(t => t.includes('&#60;') && !t.includes('img src') && !t.includes('alert') && !t.includes(unsafe.brief)))
  same('timeline carries edited shot', JSON.parse(await readFile(join(first, 'timeline.json'), 'utf8')).beats[1].visual, 'New reveal')
  const camera = JSON.parse(await readFile(join(first, 'timeline.json'), 'utf8')).camera
  check('editable camera shots and written notes export together', camera[0].from === 0 && camera.at(-1).to === unsafe.seconds * unsafe.fps &&
    camera.some((s: {framing:string}) => s.framing.includes('New reveal')) && (await readFile(join(first, 'brief.md'), 'utf8')).includes('## Camera notes'))
  const jobs = new FilmJobs(async (path, signal) => {
    if (path === 'throws') throw new Error('private.mov')
    if (path === 'slow') await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }))
    return { ok: true, scan }
  })
  check('reject invalid IDs', !(await jobs.start('fast', '')).ok)
  const a = jobs.start('slow', 'a')
  check('reject duplicate IDs', !(await jobs.start('fast', 'a')).ok)
  const b = jobs.start('slow', 'b')
  check('cap simultaneous scans', !(await jobs.start('fast', 'c')).ok)
  jobs.cancel('a')
  check('ignore results after cancel', !(await a).ok)
  jobs.stopAll()
  check('stop work on close', !(await b).ok)
  check('worker failure clears the slot and hides paths', !JSON.stringify(await jobs.start('throws', 'b')).includes('private.mov') &&
    (await jobs.start('fast', 'b')).ok)
}
