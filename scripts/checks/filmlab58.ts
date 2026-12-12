import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import type { Ctx } from './ctx'
import { filmCriteria } from '../../src/shared/film-scan'
import { CRITERIA, aggregate, budgetKey, checkCases, makePlan, readReview, reportMarkdown, signTest, type CaseInput, type Cut, type Key, type ReviewForm } from '../replay/film58/core'
import { EXAMPLE_BRIEF, EXAMPLE_BUDGET, EXAMPLE_TEASER } from '../replay/film58/example'
import { aggregateFiles, ensureNew, loadManifest, prepare, readKey, writeFixtures, writeNew } from '../replay/film58/run'

// The blind film benchmark (scripts/replay/film58), end to end and free. Everything here is SYNTHETIC: placeholder files
// that are not films, made-up reviewers whose forms are filled by this script, invented systems and scan facts. It tests
// the rules of the benchmark (fair pairs, blind folder, separate key, counting); it measures no real film tool.
export default async function (c: Ctx): Promise<void> {
  const { check, same } = c
  const sha = (s: string | Buffer): string => createHash('sha256').update(s).digest('hex')
  const throws = (fn: () => unknown): string | null => {
    try {
      fn()
      return null
    } catch (e) {
      return (e as Error).message
    }
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'film58-'))
  const hashDir = (dir: string): string[] =>
    fs
      .readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => `${path.relative(dir, path.join(e.parentPath, e.name))}:${sha(fs.readFileSync(path.join(e.parentPath, e.name)))}`)
      .sort()

  try {
    // ───────────── the brief and the shared criteria ─────────────
    check('film58: the brief file is the invented launch brief the example uses', fs.readFileSync(path.join(process.cwd(), 'scripts', 'replay', 'film58', 'brief.txt'), 'utf8').replace(/\r\n/g, '\n') === EXAMPLE_BRIEF)
    check('film58: the brief names a product, a length, an order of shots and an ending to hold', /45-second/.test(EXAMPLE_BRIEF) && /in this order/.test(EXAMPLE_BRIEF) && /at least 3 seconds/.test(EXAMPLE_BRIEF) && /Northwind/.test(EXAMPLE_BRIEF))
    same('film58: the review questions are the shared filmCriteria, nothing added or dropped', [CRITERIA.join(','), CRITERIA.map((k) => filmCriteria[k]).join('|')], [Object.keys(filmCriteria).join(','), Object.values(filmCriteria).join('|')])
    same('film58: budgets are the same when the same numbers are given, in any key order', budgetKey({ minutes: 45, usd: 3, revisions: 2 }) === budgetKey(JSON.parse('{"revisions":2,"usd":3,"minutes":45}')), true)

    // ───────────── what makes cuts comparable (pure) ─────────────
    const mk = (system: string, n: number, over: Partial<Cut> = {}): Cut => ({ system, ext: '.mp4', sha256: sha(`cut ${n}`), size: 100 + n, briefSha256: sha(EXAMPLE_BRIEF), budget: EXAMPLE_BUDGET, ...over })
    const good = (over: Partial<CaseInput> = {}, cuts?: Cut[]): CaseInput => ({ id: 'launch', brief: EXAMPLE_BRIEF, briefSha256: sha(EXAMPLE_BRIEF), budget: EXAMPLE_BUDGET, targetSeconds: 45, aspect: '16:9', cuts: cuts ?? [mk('Ensemble', 1), mk('HyperFrames', 2)], ...over })
    same('film58: two cuts of one brief and budget are comparable', checkCases([good()]).problems, [])
    const only = (cases: CaseInput[]): string => checkCases(cases).problems.join(' | ')
    check('film58: the same file supplied twice is refused', /byte for byte the same as/.test(only([good({}, [mk('Ensemble', 1), mk('HyperFrames', 1)])])))
    check('film58: two cuts from one system are refused', /two cuts from the same system/.test(only([good({}, [mk('Ensemble', 1), mk('ensemble', 2)])])))
    check('film58: a cut with another budget is refused and says whose', /HyperFrames: declares a different budget/.test(only([good({}, [mk('Ensemble', 1), mk('HyperFrames', 2, { budget: { minutes: 90, usd: 3, revisions: 2 } })])])))
    check('film58: a cut made from another brief is refused', /different brief/.test(only([good({}, [mk('Ensemble', 1), mk('HyperFrames', 2, { briefSha256: sha(EXAMPLE_TEASER) })])])))
    check('film58: a cut in the wrong shape for the brief is refused (vertical for 16:9)', /not the brief's 16:9/.test(only([good({}, [mk('Ensemble', 1), mk('HyperFrames', 2, { scan: { duration: 45, width: 1080, height: 1920, fps: 30, hasAudio: true, moments: [], cuts: 3, warnings: [] } })])])))
    check('film58: a cut more than 10% off the brief length is refused', /more than 10% from the brief's 45 s/.test(only([good({}, [mk('Ensemble', 1), mk('HyperFrames', 2, { scan: { duration: 52, width: 1920, height: 1080, fps: 30, hasAudio: true, moments: [], cuts: 3, warnings: [] } })])])))
    check('film58: only video files are taken', /\.avi is not a video file/.test(only([good({}, [mk('Ensemble', 1), mk('HyperFrames', 2, { ext: '.avi' })])])))
    check('film58: an empty file is refused', /the file is empty/.test(only([good({}, [mk('Ensemble', 1), mk('HyperFrames', 2, { size: 0 })])])))
    check('film58: one cut is not a comparison, and more than six is too many', /at least two cuts/.test(only([good({}, [mk('Ensemble', 1)])])) && /at most six/.test(only([good({}, ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((s, i) => mk(s, i + 10)))])))
    check('film58: a case needs a safe id, a brief and a budget, and ids are not repeated', /lower-case letters/.test(only([good({ id: 'Bad Id' })])) && /brief is empty/.test(only([good({ brief: ' ' })])) && /budget needs minutes/.test(only([good({ budget: { minutes: 0 } })])) && /appears twice/.test(only([good(), good()])) && /no cases/.test(only([])))
    check('film58: a partial set of scans is noted, not refused', checkCases([good({}, [mk('Ensemble', 1, { scan: { duration: 45, width: 1920, height: 1080, fps: 30, hasAudio: true, moments: [], cuts: 3, warnings: [] } }), mk('HyperFrames', 2)])]).notes.length === 1)

    // ───────────── prepare: the anonymous folder and the separate key ─────────────
    const fx = path.join(tmp, 'fx')
    const { manifest } = writeFixtures(fx)
    check('film58: the synthetic files say they are placeholders, not films', fs.readFileSync(path.join(fx, 'cuts', 'ensemble-launch-film.mp4'), 'utf8').startsWith('SYNTHETIC PLACEHOLDER, NOT A FILM'))
    check('film58: writing fixtures into an existing folder is refused', /already exists/.test(throws(() => writeFixtures(fx)) || ''))
    const before = hashDir(fx)
    const outA = path.join(tmp, 'runA')
    const a = prepare(manifest, { out: outA, reviewers: 3, seed: 7 })
    same('film58: the originals were only read', hashDir(fx), before)
    same('film58: two cases of three cuts each, three reviewers', [a.key.cases.length, a.key.cases.map((k) => k.clips.length), a.clips, a.forms], [2, [3, 3], 6, 3])
    const clipFiles = fs.readdirSync(path.join(outA, 'review', 'clips')).sort()
    check('film58: clip names are anonymous codes, not tool names or case names', clipFiles.length === 6 && clipFiles.every((f) => /^[a-hj-km-np-tv-z2-9]{6}\.mp4$/.test(f)), clipFiles.join(','))
    same('film58: the review folder holds only clips, forms and instructions; the key is elsewhere', [fs.readdirSync(path.join(outA, 'review')).sort(), fs.existsSync(path.join(outA, 'key', 'key.json')), fs.existsSync(path.join(outA, 'review', 'key.json'))], [['README.md', 'clips', 'forms'], true, false])
    const reviewText = hashDir(path.join(outA, 'review'))
      .filter((l) => !l.startsWith('clips'))
      .map((l) => l.split(':')[0])
      .map((f) => fs.readFileSync(path.join(outA, 'review', f), 'utf8'))
      .join('\n')
    check('film58: nothing a reviewer receives names a tool', !/ensemble|hyperframes|remotion/i.test(reviewText) && !/ensemble|hyperframes|remotion/i.test(clipFiles.join(' ')))
    const key = readKey(a.keyFile)
    check('film58: each clip is a byte for byte copy of its cut, found by its code', key.cases.every((k) => k.clips.every((cl) => sha(fs.readFileSync(path.join(outA, 'review', 'clips', `${cl.code}${cl.ext}`))) === cl.sha256)))
    check('film58: the key says who made each clip', key.cases.every((k) => ['Ensemble', 'HyperFrames', 'Remotion'].every((s) => k.clips.some((cl) => cl.system === s))))
    check('film58: preparing into a folder that exists is refused and changes nothing', /already exists/.test(throws(() => prepare(manifest, { out: outA, seed: 7 })) || '') && hashDir(outA).length === a.clips + a.forms + 2)
    const outB = path.join(tmp, 'runB')
    const b = prepare(manifest, { out: outB, reviewers: 3, seed: 7 })
    same('film58: the same seed makes the same plan', [b.key.id, JSON.stringify(b.key.cases)], [a.key.id, JSON.stringify(a.key.cases)])
    const c2 = prepare(manifest, { out: path.join(tmp, 'runC'), reviewers: 3, seed: 8 })
    check('film58: another seed gives other codes and another key', c2.key.id !== a.key.id && c2.key.cases[0].clips[0].code !== a.key.cases[0].clips[0].code)
    const forms = fs.readdirSync(path.join(outA, 'review', 'forms')).sort().map((f) => JSON.parse(fs.readFileSync(path.join(outA, 'review', 'forms', f), 'utf8')) as ReviewForm)
    same('film58: one blank form per reviewer, for this key', [forms.map((f) => f.reviewer), forms.every((f) => f.benchmark === a.key.id && f.format === 'film58-review/1')], [['r1', 'r2', 'r3'], true])
    check('film58: the forms ask the shared questions, and every score and reason starts empty', forms.every((f) => JSON.stringify(Object.keys(f.criteria)) === JSON.stringify(CRITERIA) && f.cases.every((fc) => fc.clips.every((cl) => CRITERIA.every((q) => fc.scores[cl][q] === null)) && CRITERIA.every((q) => fc.evidence[q] === '') && fc.overall.best === null)))
    const orders = forms.map((f) => JSON.stringify(f.cases.map((fc) => [fc.case, fc.clips])))
    check('film58: reviewers see the cases and clips in different orders', new Set(orders).size > 1)
    check('film58: each form carries the brief, for the reviewer to read', forms.every((f) => f.cases.every((fc) => fc.brief.includes('Northwind Notes 2.0'))))
    // A manifest that cannot be compared writes nothing.
    const bad = JSON.parse(fs.readFileSync(manifest, 'utf8'))
    bad.cases[0].cuts[1].budget = { minutes: 99 }
    const badFile = path.join(fx, 'bad.json')
    fs.writeFileSync(badFile, JSON.stringify(bad))
    const outBad = path.join(tmp, 'runBad')
    check('film58: an incomparable manifest is refused with the reason, and no folder is made', /different budget/.test(throws(() => prepare(badFile, { out: outBad })) || '') && !fs.existsSync(outBad))
    // A clip whose own bytes name its tool is not blind.
    fs.appendFileSync(path.join(fx, 'cuts', 'remotion-teaser.mp4'), '\nencoder: Remotion 4\n')
    const outLeak = path.join(tmp, 'runLeak')
    check('film58: a clip that names its tool is refused, unless the person goes on knowingly', /do not name their tool/.test(throws(() => prepare(manifest, { out: outLeak })) || '') && !fs.existsSync(outLeak) && prepare(manifest, { out: outLeak, allowMetadata: true, seed: 3 }).warnings.length === 1)
    check('film58: wrong numbers of reviewers are refused', /1 to 12/.test(throws(() => prepare(manifest, { out: path.join(tmp, 'r0'), reviewers: 0 })) || '') && /1 to 12/.test(throws(() => prepare(manifest, { out: path.join(tmp, 'r13'), reviewers: 13 })) || ''))
    const manifestRead = loadManifest(manifest)
    check('film58: a duplicate file in the manifest is refused when it is read', (() => {
      const dup = JSON.parse(fs.readFileSync(manifest, 'utf8'))
      fs.copyFileSync(path.join(fx, 'cuts', 'ensemble-teaser.mp4'), path.join(fx, 'cuts', 'copy.mp4'))
      dup.cases[1].cuts[1].file = 'cuts/copy.mp4'
      const f = path.join(fx, 'dup.json')
      fs.writeFileSync(f, JSON.stringify(dup))
      return /byte for byte the same/.test(throws(() => prepare(f, { out: path.join(tmp, 'runDup') })) || '') && manifestRead.cases.length === 2
    })())
    check('film58: the key can be written somewhere else, and only to a new file', (() => {
      const keyElsewhere = path.join(tmp, 'elsewhere', 'the-key.json')
      const r = prepare(manifest, { out: path.join(tmp, 'runK'), seed: 5, allowMetadata: true, keyFile: keyElsewhere })
      return fs.existsSync(keyElsewhere) && !fs.existsSync(path.join(tmp, 'runK', 'key')) && /already exists/.test(throws(() => prepare(manifest, { out: path.join(tmp, 'runK2'), allowMetadata: true, keyFile: keyElsewhere })) || '') && r.keyFile === path.resolve(keyElsewhere)
    })())

    // ───────────── returned forms: filled by this script, standing in for reviewers ─────────────
    const clean = makePlan({ name: 'Synthetic', cases: manifestRead.cases, seed: 11, reviewers: 3, notes: [] })
    const K: Key = clean.key
    const codeOf = (kc: Key['cases'][number], system: string): string => kc.clips.find((x) => x.system === system)!.code
    const REASON = '00:03 the title card is clear and readable'
    /** Fills a blank form from `score(system, question)` and `best(caseId)`, as a reviewer would. */
    const fill = (blank: ReviewForm, score: (s: string, q: string) => number | null, best: (caseId: string) => string | null, reason: (q: string) => string = () => REASON): ReviewForm => {
      const f = JSON.parse(JSON.stringify(blank)) as ReviewForm
      for (const fc of f.cases) {
        const kc = K.cases.find((x) => x.id === fc.case)!
        for (const cl of fc.clips) {
          const system = kc.clips.find((x) => x.code === cl)!.system
          for (const q of CRITERIA) fc.scores[cl][q] = score(system, q)
        }
        for (const q of CRITERIA) fc.evidence[q] = reason(q)
        const bs = best(fc.case)
        fc.overall = { best: bs === null ? 'tie' : codeOf(kc, bs), reason: REASON }
      }
      return f
    }
    const scripted = (s: string, q: string): number => (s === 'Ensemble' ? (q === 'ending' ? 3 : 5) : s === 'HyperFrames' ? (q === 'opening' ? 3 : q === 'ending' ? 5 : 4) : 2) - (q === 'sound' ? 0 : 0)
    const filled = clean.forms.map((f) => fill(f, (s, q) => (q === 'sound' ? 4 : scripted(s, q)), () => 'Ensemble'))
    const readings = filled.map((f) => readReview(f, K))
    const rep = aggregate(K, readings)
    const pair = (a: string, b: string, q: string) => rep.pairs.find((p) => p.a === a && p.b === b && p.question === q)
    same('film58: three reviewers on two cases give six judgements per question', pair('Ensemble', 'HyperFrames', 'opening') && [pair('Ensemble', 'HyperFrames', 'opening')!.aWins, pair('Ensemble', 'HyperFrames', 'opening')!.bWins, pair('Ensemble', 'HyperFrames', 'opening')!.ties], [6, 0, 0])
    same('film58: six scores from three people are three preferences', [pair('Ensemble', 'HyperFrames', 'opening')!.p, pair('Ensemble', 'HyperFrames', 'opening')!.call], [0.25, 'none'])
    same('film58: a question they scored the same is all ties, and no call', [pair('Ensemble', 'HyperFrames', 'sound')!.ties, pair('Ensemble', 'HyperFrames', 'sound')!.aWins + pair('Ensemble', 'HyperFrames', 'sound')!.bWins, pair('Ensemble', 'HyperFrames', 'sound')!.call], [6, 0, 'none'])
    same('film58: a question the other system won is credited to it', [pair('Ensemble', 'HyperFrames', 'ending')!.bWins, pair('Ensemble', 'HyperFrames', 'ending')!.call], [6, 'none'])
    same('film58: the mean difference is the average score gap, A minus B', [pair('Ensemble', 'HyperFrames', 'opening')!.meanDiff, pair('Ensemble', 'HyperFrames', 'ending')!.meanDiff], [2, -2])
    same('film58: the overall choice counts only pairs that include the clip chosen', [pair('Ensemble', 'HyperFrames', 'overall')!.aWins, pair('Ensemble', 'Remotion', 'overall')!.aWins, pair('HyperFrames', 'Remotion', 'overall')], [6, 6, undefined])
    check('film58: mean scores by system are kept and counted', rep.means.find((m) => m.system === 'Remotion' && m.question === 'opening')?.mean === 2 && rep.means.find((m) => m.system === 'Remotion' && m.question === 'opening')?.n === 6)
    same('film58: the numbers of reviewers, cases, systems and judgements are reported', [rep.reviewers, rep.cases, rep.systems, rep.votes, rep.enoughReviewers], [['r1', 'r2', 'r3'], 2, ['Ensemble', 'HyperFrames', 'Remotion'], 3 * 2 * 7, true])
    same('film58: sign test values', [signTest(6, 0), signTest(5, 1), signTest(3, 3), signTest(0, 0), signTest(10, 0), signTest(1, 5)], [0.03125, 0.21875, 1, 1, 0.001953125, 0.21875])
    same('film58: fewer than three reviewers never call a winner', [aggregate(K, readings.slice(0, 2)).enoughReviewers, aggregate(K, readings.slice(0, 2)).pairs.every((p) => p.call === 'none')], [false, true])
    check('film58: and the report says so', /Too few reviewers to call a winner/.test(reportMarkdown(aggregate(K, readings.slice(0, 2)))))
    const many = makePlan({ name: 'Synthetic, four cases', cases: [1, 2, 3, 4].map((n) => good({ id: `case-${n}` }, [mk('Ensemble', n * 10 + 1), mk('HyperFrames', n * 10 + 2)])), seed: 21, reviewers: 6, notes: [] })
    const manyFill = (f: ReviewForm): ReviewForm => {
      const g = JSON.parse(JSON.stringify(f)) as ReviewForm
      for (const fc of g.cases) {
        const kc = many.key.cases.find((x) => x.id === fc.case)!
        for (const cl of fc.clips) for (const q of CRITERIA) fc.scores[cl][q] = kc.clips.find((x) => x.code === cl)!.system === 'Ensemble' ? 5 : 2
        for (const q of CRITERIA) fc.evidence[q] = REASON
        fc.overall = { best: kc.clips.find((x) => x.system === 'Ensemble')!.code, reason: REASON }
      }
      return g
    }
    const manyReadings = many.forms.map((f) => readReview(manyFill(f), many.key))
    const two = aggregate(many.key, manyReadings.slice(0, 2))
    const six = aggregate(many.key, manyReadings)
    same('film58: two reviewers across four cases do not decide a lead', [two.pairs.find((p) => p.question === 'opening')!.aWins, two.pairs.find((p) => p.question === 'opening')!.p, two.pairs.every((p) => p.call === 'none')], [8, 0.5, true])
    same('film58: six reviewers agreeing can establish a lead', [six.pairs.find((p) => p.question === 'opening')!.call, six.pairs.find((p) => p.question === 'overall')!.call], ['a', 'a'])
    // Ties and a choice of "tie".
    const tied = aggregate(K, clean.forms.map((f) => readReview(fill(f, () => 3, () => null), K)))
    same('film58: a "tie" overall counts as a tie for every pair', [tied.pairs.filter((p) => p.question === 'overall').every((p) => p.ties === 6 && !p.aWins && !p.bWins), tied.pairs.filter((p) => p.question === 'opening').every((p) => p.ties === 6)], [true, true])
    // Questions not answered properly are left out, never guessed.
    const gaps = clean.forms.map((f, i) => (i === 0 ? fill(f, scripted, () => 'Ensemble', (q) => (q === 'opening' ? 'good' : REASON)) : fill(f, scripted, () => 'Ensemble')))
    const g = aggregate(K, gaps.map((f) => readReview(f, K)))
    check('film58: a score with no reason is left out and said so', g.left.length === 2 && /Opening.*no reason/.test(g.left[0]) && g.pairs.find((p) => p.a === 'Ensemble' && p.b === 'HyperFrames' && p.question === 'opening')!.aWins === 4)
    const missingScore = fill(clean.forms[0], (s, q) => (s === 'Remotion' && q === 'legibility' ? null : scripted(s, q)), () => 'Ensemble')
    const ms = readReview(missingScore, K)
    check('film58: a clip left unscored for a question leaves that question out for the case', ms.left.length === 2 && ms.left.every((l) => /Legibility.*not scored 1 to 5 for every clip/.test(l)) && ms.votes.every((v) => v.question !== 'legibility'))
    const notReviewed = JSON.parse(JSON.stringify(filled[0])) as ReviewForm
    notReviewed.cases = notReviewed.cases.slice(0, 1)
    check('film58: a case nobody reviewed is listed as missing', readReview(notReviewed, K).left.some((l) => /did not review case/.test(l)))
    const decimals = fill(clean.forms[0], (s, q) => (q === 'motion' ? 4.5 : 3), () => 'Ensemble')
    check('film58: a score that is not a whole number from 1 to 5 is not counted', readReview(decimals, K).votes.every((v) => v.question !== 'motion') && readReview(fill(clean.forms[0], () => 6, () => 'Ensemble'), K).votes.filter((v) => v.question !== 'overall').length === 0)
    // Refused whole.
    const wrongBench = JSON.parse(JSON.stringify(filled[0])) as ReviewForm
    wrongBench.benchmark = 'other'
    const unknownClip = JSON.parse(JSON.stringify(filled[0])) as ReviewForm
    unknownClip.cases[0].scores['zzzzzz'] = unknownClip.cases[0].scores[unknownClip.cases[0].clips[0]]
    const unknownCase = JSON.parse(JSON.stringify(filled[0])) as ReviewForm
    unknownCase.cases[0].case = 'nope'
    const twice = JSON.parse(JSON.stringify(filled[0])) as ReviewForm
    twice.cases = [twice.cases[0], twice.cases[0]]
    const badId = { ...JSON.parse(JSON.stringify(filled[0])), reviewer: 'a b' }
    check('film58: a form for another benchmark, with an unknown clip or case, twice, or without a reviewer id is refused', /different benchmark/.test(throws(() => readReview(wrongBench, K)) || '') && /not in case/.test(throws(() => readReview(unknownClip, K)) || '') && /not in this benchmark/.test(throws(() => readReview(unknownCase, K)) || '') && /twice/.test(throws(() => readReview(twice, K)) || '') && /reviewer id/.test(throws(() => readReview(badId, K)) || '') && /format is wrong/.test(throws(() => readReview({ format: 'x' }, K)) || '') && /format is wrong/.test(throws(() => readReview(null, K)) || ''))
    check('film58: the same reviewer twice is refused', /appears twice/.test(throws(() => aggregate(K, [readings[0], readings[0]])) || ''))
    // The overall choice must be one of the clips.
    const badBest = JSON.parse(JSON.stringify(filled[0])) as ReviewForm
    badBest.cases[0].overall.best = 'zzzzzz'
    check('film58: an overall choice that is not a clip of the case is left out', readReview(badBest, K).left.some((l) => /not one of the clips/.test(l)))

    // ───────────── the files, end to end ─────────────
    const keyFile = path.join(tmp, 'clean-key.json')
    writeNew(keyFile, JSON.stringify(K))
    const rf = filled.map((f, i) => {
      const file = path.join(tmp, `returned-${i + 1}.json`)
      writeNew(file, JSON.stringify(f))
      return file
    })
    const viaFiles = aggregateFiles(keyFile, rf)
    same('film58: the files give the same counts as the forms', [viaFiles.pairs, viaFiles.votes], [rep.pairs, rep.votes])
    const same1 = path.join(tmp, 'returned-1-again.json')
    writeNew(same1, `${JSON.stringify(filled[0])}\n`)
    check('film58: a form supplied twice (even with another name) is refused', /repeats a previous file/.test(throws(() => aggregateFiles(keyFile, [rf[0], same1])) || ''))
    const otherKey = JSON.parse(JSON.stringify(K)) as Key
    otherKey.id = 'someotherkey'
    const otherKeyFile = path.join(tmp, 'other-key.json')
    writeNew(otherKeyFile, JSON.stringify(otherKey))
    check('film58: forms are only counted against their own key', /different benchmark/.test(throws(() => aggregateFiles(otherKeyFile, rf)) || ''))
    check('film58: things that are not a key, not forms or not there are refused with a plain reason', /not a key/.test(throws(() => { const f = path.join(tmp, 'not-key.json'); writeNew(f, '{"a":1}'); readKey(f) }) || '') && /could not be read/.test(throws(() => aggregateFiles(keyFile, [path.join(tmp, 'missing.json')])) || '') && /at least one/.test(throws(() => aggregateFiles(keyFile, [])) || ''))
    const md = reportMarkdown(viaFiles)
    check('film58: the report names systems, cases and counts, and no file path or reviewer text', !md.includes(tmp) && !/[A-Z]:\\/.test(md) && !md.includes(REASON) && /Ensemble vs HyperFrames/.test(md) && /Measured facts/.test(md) && /## Left out/.test(md) && /## Limits/.test(md))
    check('film58: measured facts are listed apart from the votes', viaFiles.technical.length === 6 && /\| launch-film \| Ensemble \| 44\.2 s \| 1920x1080 \|/.test(md) && /\| teaser \| Remotion \| 15\.8 s \| 1080x1920 \|/.test(md))
    const jsonOut = path.join(tmp, 'report.json')
    writeNew(jsonOut, JSON.stringify(viaFiles))
    check('film58: a result file is only ever written new', /already exists/.test(throws(() => writeNew(jsonOut, 'again')) || ''))
    check('film58: a result file that exists is refused up front, before any work', /already exists/.test(throws(() => ensureNew(jsonOut)) || '') && throws(() => ensureNew(path.join(tmp, 'not-there.json'))) === null)
    same('film58: what was written is not changed by trying again', JSON.parse(fs.readFileSync(jsonOut, 'utf8')).votes, viaFiles.votes)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}
