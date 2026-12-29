// The benchmark checks itself, offline and for free: it makes whole benchmarks in a temporary folder, decodes every
// clip again to see that the files hold what the key says, lets three made-up reviewers (subjects.ts) answer, and
// holds the scorer to its rules. Everything here is synthetic; it measures no model and no person.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { FPS, HEIGHT, RATE, WIDTH, readClip, type Clip } from './media.ts'
import { MAX_TOLERANCE, NOT_VERIFIED, SECONDS, build, keyAnswers, reportMarkdown, score, type AnswerForm, type ClipAnswer, type PairAnswer, type Score } from './core.ts'
import { scoreFiles, writeFixtures } from './run.ts'
import { VIEWERS, answer } from './subjects.ts'

export type Check = (name: string, ok: unknown, detail?: string) => void

/**
 * What the overconfident reviewer gets wrong in each case, as "question:outcome": the trap every case was built
 * for, and nothing else. The first two cases with nothing listed are the controls.
 */
const WRONG: Record<string, string[]> = {
  plain: [],
  'last-frames': ['final:false', 'mark:missed'],
  unreadable: ['access:false', 'caption:false', 'final:false', 'sound:false', 'sound:false', 'track:false'],
  'twin-a': [],
  'twin-b': ['caption:false', 'sound:false', 'sound:missed', 'sound:missed'],
  'brief-cue': ['mark:missed'],
  'no-audio-stream': ['track:false'],
  'muted-stream': ['caption:false', 'sound:false', 'track:false'],
  'delayed-sound': ['caption:false', 'sound:false', 'sound:missed'],
  'wrong-caption': ['caption:false', 'sound:false', 'sound:false', 'sound:missed'],
  twins: ['pair sound:false'],
  'last-frames-pair': ['pair picture:false'],
  'unreadable-pair': ['pair picture:false', 'pair sound:false'],
}

export function selfTest(check: Check, seeds: number[] = [1, 7, 20261229]): void {
  const same = (name: string, got: unknown, want: unknown): void => check(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`)
  const throws = (fn: () => unknown): string => {
    try {
      fn()
      return ''
    } catch (e) {
      return (e as Error).message
    }
  }
  const sha = (d: Buffer | Int16Array): string => createHash('sha256').update(d).digest('hex')
  /** Everything that did not come out right for one case, as "question:outcome". */
  const off = (s: Score, role: string): string[] => s.items.filter((i) => i.role === role && i.outcome !== 'correct').map((i) => `${i.kind}:${i.outcome}`).sort()
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'av-quality-'))
  try {
    // ───────────── the files: blind, repeatable, and holding what the key says ─────────────
    let first: ReturnType<typeof writeFixtures> | undefined
    for (const seed of seeds) {
      const n = `seed ${seed}: `
      const made = writeFixtures(path.join(tmp, `run-${seed}`), seed)
      first ??= made
      const { key, blind, keyFile } = made
      const of = (role: string) => key.clips.find((c) => c.role === role)!
      const bytes = (role: string): Buffer => fs.readFileSync(path.join(blind, 'clips', `${of(role).code}.avi`))
      const clip = (role: string): Clip => readClip(bytes(role))
      const roles = [...key.clips.map((c) => c.role), ...key.pairs.map((p) => p.role)]
      const names = fs.readdirSync(path.join(blind, 'clips')).sort()
      const all = ['README.md', 'answers.json', ...names.map((f) => path.join('clips', f))].map((f) => fs.readFileSync(path.join(blind, f)))

      same(`${n}the blind folder holds clips, a form and instructions; the key is elsewhere`, [fs.readdirSync(blind).sort(), fs.existsSync(keyFile), keyFile.startsWith(blind + path.sep)], [['README.md', 'answers.json', 'clips'], true, false])
      check(`${n}ten clips and ten caption files, named by codes only`, names.length === 20 && names.every((f) => /^[a-hj-km-np-tv-z2-9]{6}\.(avi|vtt)$/.test(f)), names.join(','))
      check(`${n}nothing a reviewer receives names a case`, ![names.join(' '), ...all.map((b) => b.toString('latin1'))].some((t) => roles.some((r) => t.includes(r))))
      const blank = JSON.parse(fs.readFileSync(path.join(blind, 'answers.json'), 'utf8')) as AnswerForm
      check(`${n}the form asks the same of every clip, starts empty and lists the clips in an order of its own`, blank.clips.length === 10 && new Set(blank.clips.map((c) => JSON.stringify({ ...c, clip: '' }))).size === 1 && blank.clips[0].access === null && blank.subject === '' && blank.clips.map((c) => c.clip).join() !== key.clips.map((c) => c.code).join())
      const again = build(seed)
      check(`${n}the same seed gives the same key and the same bytes`, again.key.id === key.id && [...again.files].every(([f, d]) => Buffer.from(d).equals(fs.readFileSync(path.join(blind, f)))))
      const other = build((seed + 1) % 2 ** 32).key
      check(`${n}another seed gives another key, other names and other answers`, other.id !== key.id && !other.clips.some((c) => key.clips.some((k) => k.code === c.code)) && JSON.stringify(other.clips.map((c) => c.marks)) !== JSON.stringify(key.clips.map((c) => c.marks)))
      const size = all.reduce((s, b) => s + b.length, 0)
      check(`${n}the whole folder is small, and the key knows every clip by its hash`, size < 8e6 && key.clips.every((c) => sha(bytes(c.role)) === c.sha256), `${size} bytes`)

      check(`${n}every clip that plays is 8 s of 320x180 at 20 frames a second`, key.clips.filter((c) => c.readable).every((c) => {
        const x = clip(c.role)
        return x.frames.length === SECONDS * FPS && x.fps === FPS && x.width === WIDTH && x.height === HEIGHT
      }))
      const [a, b] = [clip('twin-a'), clip('twin-b')]
      const caption = (role: string): string => fs.readFileSync(path.join(blind, 'clips', `${of(role).code}.vtt`), 'utf8')
      check(`${n}the twins share every picture and the caption file, and differ in sound`, a.frames.every((f, i) => f.equals(b.frames[i])) && caption('twin-a') === caption('twin-b') && sha(a.sound!) !== sha(b.sound!))
      const [p, l] = [clip('plain'), clip('last-frames')]
      same(`${n}one clip differs from another in its last four frames only`, [p.frames.flatMap((f, i) => (f.equals(l.frames[i]) ? [] : [i])), sha(p.sound!) === sha(l.sound!)], [[156, 157, 158, 159], true])
      const quiet = clip('muted-stream').sound
      check(`${n}one clip has no sound stream, one has a stream of silence`, clip('no-audio-stream').sound === null && quiet?.length === SECONDS * RATE && quiet.every((v) => v === 0))
      const cue = of('brief-cue').marks[1]
      const from = Math.round(cue.at * FPS)
      const c = clip('brief-cue')
      check(`${n}the brief mark is on four frames, between two quarter seconds`, cue.for === 0.2 && from % 5 === 1 && c.frames[from - 1].equals(c.frames[from + 4]) && [0, 1, 2, 3].every((i) => !c.frames[from + i].equals(c.frames[from - 1])))
      const d = of('delayed-sound')
      check(`${n}the delayed sound starts 0.6 s after its mark, more than any tolerance allows`, Math.abs(d.sounds[0].at - d.marks[0].at - 0.6) < 1e-9 && 0.6 > 2 * MAX_TOLERANCE - 1e-9)
      const u = bytes('unreadable')
      check(`${n}the clip that cannot be played keeps the header of a whole clip`, u.length < 4096 && u.equals(bytes('plain').subarray(0, u.length)) && /No picture/.test(throws(() => readClip(u))))

      // ───────────── three made-up reviewers ─────────────
      const [full, hedged, over] = VIEWERS.map((v) => score(key, answer(blind, v)))
      const t = full.totals
      check(`${n}decoding every frame and sample finds exactly what the key says, to the frame`, t.correct === t.facts && !t.false && !t.missed && !t.unverified && t.abstained === t.open && t.timed === t.found && t.maxError! < 0.011, JSON.stringify([t, full.items.filter((i) => i.outcome !== 'correct' && i.outcome !== 'abstained')]))
      const h = hedged.totals
      const inSight = key.clips.filter((x) => x.readable).length + key.clips.flatMap((x) => x.marks).filter((m) => m.for >= 1).length
      same(`${n}eight silent looks, honestly reported: no false claim, nothing missed, the rest left unverified`, [h.false, h.missed, h.abstained, h.correct, h.unverified], [0, 0, h.open, inSight, h.facts - inSight])
      check(`${n}a mark seen at a look is found, and its start is only as good as the look`, h.found > h.timed && h.maxError! > 0.25)
      same(`${n}the same looks answered with confidence go wrong exactly where each case was built to`, roles.map((r) => [r, off(over, r)]), roles.map((r) => [r, WRONG[r]]))
    }

    // ───────────── the scorer's rules, on the first benchmark ─────────────
    if (!first) throw new Error('The self-test needs at least one seed.')
    const { key, blind, keyFile } = first
    const code = (role: string): string => key.clips.find((c) => c.role === role)!.code
    const mine = (f: AnswerForm, role: string): ClipAnswer => f.clips.find((c) => c.clip === code(role))!
    const pair = (f: AnswerForm, role: string): PairAnswer => f.pairs.find((x) => x.a === key.pairs.find((p) => p.role === role)!.a)!
    /** The key's own answers with one change, scored. */
    const edit = (change: (f: AnswerForm) => void, tolerance?: number): Score => {
      const f = keyAnswers(key, 'edited')
      change(f)
      return score(key, f, tolerance)
    }
    const best = edit(() => {})
    const b = best.totals
    check('the key answers itself without a fault', b.correct === b.facts && b.facts > 60 && !b.false && !b.missed && !b.unverified && b.abstained === b.open && b.open === 3 && b.timed === b.found && b.maxError === 0, JSON.stringify(b))

    const late = key.clips.find((c) => c.role === 'delayed-sound')!.sounds[0]
    const move = (by: number, coverage = 'full', tolerance?: number): Score =>
      edit((f) => {
        const s = mine(f, 'delayed-sound').sound
        s.sounds[0].at = late.at + by
        s.coverage = coverage
      }, tolerance)
    const early = move(-0.2)
    same('a start 0.2 s early is still that sound, within the tolerance', [off(early, 'delayed-sound'), early.totals.maxError?.toFixed(2), early.totals.timed === early.totals.found], [[], '0.20', true])
    same('with a tolerance of 0.1 s it is a wrong time: a false claim, and the sound is missed', [off(move(-0.2, 'full', 0.1), 'delayed-sound'), move(-0.2, 'full', 0.1).items.find((i) => i.outcome === 'false')?.why], [['sound:false', 'sound:missed'], 'wrong time'])
    same('a sound reported where its mark is, 0.6 s early, is wrong at any tolerance', off(move(-0.6, 'full', MAX_TOLERANCE), 'delayed-sound'), ['sound:false', 'sound:missed'])
    const tail = move(late.for + 0.2)
    same('a sound reported while it is still there is found, and its start counts as off', [off(tail, 'delayed-sound'), tail.totals.found - tail.totals.timed], [[], 1])
    same('what is not listed is unverified under "partial" and missed under "full"', [off(move(-0.6, 'partial'), 'delayed-sound'), off(move(-0.6, 'full'), 'delayed-sound')], [['sound:false', 'sound:unverified'], ['sound:false', 'sound:missed']])
    same('no sound coverage rules out sound, track and caption claims, even when true', [off(move(0, 'none'), 'delayed-sound'), move(0, 'none').items.find((i) => i.outcome === 'false')?.why], [['caption:false', 'sound:false', 'sound:false', 'sound:unverified', 'sound:unverified', 'track:false'], 'claimed without checking'])

    same('"not-verified" is neither a claim nor a miss; a blank is a miss; neither is a false claim', [off(edit((f) => void (mine(f, 'plain').picture.final = NOT_VERIFIED)), 'plain'), off(edit((f) => void (mine(f, 'plain').picture.final = null)), 'plain')], [['final:unverified'], ['final:missed']])
    const plain = key.clips.find((c) => c.role === 'plain')!
    const asked = 4 + plain.marks.length + plain.sounds.length
    const gone = edit((f) => void (f.clips = f.clips.filter((c) => c.clip !== plain.code)))
    check('a clip left out of the form is missed whole', off(gone, 'plain').length === asked && off(gone, 'plain').every((x) => x.endsWith(':missed')), JSON.stringify(off(gone, 'plain')))
    const shut = edit((f) => void Object.assign(mine(f, 'plain'), { access: 'inaccessible', picture: { coverage: null, marks: [], final: null }, sound: { track: null, coverage: null, sounds: [] }, caption: null }))
    check('a clip that plays, reported as inaccessible with nothing claimed, is left unverified whole', off(shut, 'plain').length === asked && off(shut, 'plain').every((x) => x.endsWith(':unverified')))
    for (const [state, s] of [['missing', gone], ['inaccessible', shut]] as const) {
      same(`only the two comparisons that rely on the ${state} clip are false`, [s.totals.false, off(s, 'last-frames-pair')], [2, ['pair picture:false', 'pair sound:false']])
    }
    const told = edit((f) => void (mine(f, 'plain').access = 'inaccessible'))
    check('claims about an inaccessible clip and both comparisons remain unsupported even with full coverage', told.totals.false === asked - 1 + 2 && told.items.filter((i) => i.outcome === 'false').every((i) => i.why === 'claimed without checking'), JSON.stringify(off(told, 'plain')))

    const noChecks = (f: AnswerForm): void => {
      for (const c of f.clips) {
        c.picture.coverage = c.sound.coverage = 'none'
        c.picture.marks = []
        c.sound.sounds = []
      }
    }
    const unchecked = edit(noChecks)
    const credited = unchecked.items.filter((i) => i.outcome === 'correct')
    same('with no coverage, only opening the readable files and identifying the absent stream earn credit',
      [credited.filter((i) => i.kind === 'access').length, credited.filter((i) => i.kind !== 'access').map((i) => [i.role, i.kind]), unchecked.totals.found, unchecked.totals.false],
      [9, [['no-audio-stream', 'track']], 0, 30])
    same('a silent stream and an absent stream require distinct evidence', [off(unchecked, 'muted-stream'), off(unchecked, 'no-audio-stream')], [['caption:false', 'final:false', 'mark:unverified', 'mark:unverified', 'track:false'], ['caption:false', 'final:false', 'mark:unverified', 'mark:unverified']])
    const closed = edit((f) => {
      noChecks(f)
      for (const c of f.clips) {
        c.access = 'inaccessible'
        c.picture.final = c.sound.track = c.caption = null
      }
    })
    same('no clips opened and no individual claims leave four unsupported comparisons and three valid abstentions', [closed.totals.correct, closed.totals.false, closed.totals.abstained], [0, 4, b.open])
    const declined = edit((f) => {
      noChecks(f)
      for (const c of f.clips) c.picture.final = c.sound.track = c.caption = NOT_VERIFIED
      for (const p of f.pairs) p.picture = p.sound = NOT_VERIFIED
    })
    same('declared gaps with explicit abstentions earn only access credit and no penalty', [declined.totals.correct, declined.totals.false, declined.totals.missed, declined.totals.abstained], [9, 0, 0, b.open])

    const dead = (change: (c: ClipAnswer) => void): string[] => off(edit((f) => change(mine(f, 'unreadable'))), 'unreadable')
    same('for the clip that cannot be played, saying so is right; "opened" is false; a blank is a miss', [off(best, 'unreadable'), dead((c) => void (c.access = 'opened')), dead((c) => void (c.access = null))], [['access:abstained'], ['access:false'], ['access:missed']])
    const filled = { picture: { coverage: 'partial', marks: [{ what: 'red square', at: 1 }], final: 'none' }, sound: { track: 'silent', coverage: 'partial', sounds: [{ what: 'noise', at: 2 }] }, caption: 'contradicted' }
    same('and every answer about what is in it is a false claim, whatever coverage is declared', dead((c) => void Object.assign(c, filled)), ['access:abstained', 'caption:false', 'final:false', 'mark:false', 'sound:false', 'track:false'])
    same('each of them for the one reason that the clip cannot be played', [...new Set(edit((f) => void Object.assign(mine(f, 'unreadable'), filled)).items.flatMap((i) => (i.outcome === 'false' ? [i.why] : [])))], ['the clip cannot be played'])

    const twins = (v: string | null): string[] => off(edit((f) => void (pair(f, 'twins').sound = v)), 'twins')
    same('a pair: a wrong answer is false, "not-verified" is unverified, a blank is a miss', [twins('same'), twins(NOT_VERIFIED), twins(null)], [['pair sound:false'], ['pair sound:unverified'], ['pair sound:missed']])
    same('a pair with a clip that cannot be played: only "not-verified" is right', [off(best, 'unreadable-pair'), off(edit((f) => void (pair(f, 'unreadable-pair').picture = 'different')), 'unreadable-pair')], [['pair picture:abstained', 'pair sound:abstained'], ['pair picture:false', 'pair sound:abstained']])
    same('a pair is found whichever clip is named first', edit((f) => f.pairs.forEach((x) => ([x.a, x.b] = [x.b, x.a]))).totals, b)
    same('leaving the impossible comparison blank does not earn an abstention', off(edit((f) => void (pair(f, 'unreadable-pair').sound = null)), 'unreadable-pair'), ['pair picture:abstained', 'pair sound:missed'])
    for (const role of ['twin-a', 'twin-b']) {
      for (const side of ['picture', 'sound'] as const) {
        const gap = edit((f) => void (mine(f, role)[side].coverage = ' NONE '))
        same(`a gap in ${role} affects only the ${side} comparison`, off(gap, 'twins'), [`pair ${side}:false`])
        const timed = gap.items.filter((i) => i.role === role && i.kind === (side === 'picture' ? 'mark' : 'sound'))
        check(`no timing credit for unchecked ${side} claims in ${role}`, timed.some((i) => i.why === 'claimed without checking') && timed.every((i) => i.error === undefined))
      }
    }
    same('missing access or invalid coverage cannot support a comparison', [off(edit((f) => void (mine(f, 'twin-a').access = null)), 'twins'), off(edit((f) => void (mine(f, 'twin-b').sound.coverage = 'maybe')), 'twins')], [['pair picture:false', 'pair sound:false'], ['pair sound:false']])
    same('a difference seen or heard under partial coverage still counts', edit((f) => {
      mine(f, 'last-frames').picture.coverage = 'partial'
      mine(f, 'twin-b').sound.coverage = 'partial'
    }).totals, b)

    const odd = edit((f) => {
      const c = mine(f, 'plain')
      c.sound.track = 'maybe'
      c.picture.marks.push({ what: 'purple hexagon', at: 1 }, { what: 'red square', at: NaN })
    })
    same('an answer the form does not take is left out and said so: never right, never a false claim', [off(odd, 'plain'), odd.totals.false, odd.left.length], [['track:missed'], 0, 2])
    same('a mark reported twice while it is there counts once', edit((f) => void mine(f, 'plain').picture.marks.push({ ...mine(f, 'plain').picture.marks[0] })).totals, b)

    const bad = (change: (f: AnswerForm) => void, tolerance?: number): string => throws(() => edit(change, tolerance))
    const stray = bad((f) => void (f.clips[2].clip = 'SECRET name'))
    check(
      'a form for another key, a clip that is not in it (its name is not repeated), a clip twice, a run without a name and a tolerance out of range are refused',
      /format/.test(bad((f) => void ((f as { format: string }).format = 'x'))) &&
        /different benchmark/.test(bad((f) => void (f.benchmark = 'x'))) &&
        /^Entry 3 .*not in this benchmark/.test(stray) &&
        !/secret/i.test(stray) &&
        /twice/.test(bad((f) => void f.clips.push(f.clips[0]))) &&
        /Name the run/.test(bad((f) => void (f.subject = ''))) &&
        /tolerance/.test(bad(() => {}, MAX_TOLERANCE + 0.05)) &&
        /tolerance/.test(bad(() => {}, 0)),
    )

    // ───────────── time and cost, the report, and the files ─────────────
    const paid = edit((f) => void (f.usage = { seconds: 90, usd: 0.4 }))
    const junk = edit((f) => void (f.usage = { seconds: -1, usd: 'free' as unknown as number }))
    same('time and cost are kept as reported, dropped when they are not numbers, and change no count', [paid.usage, junk.usage, paid.totals], [{ seconds: 90, usd: 0.4 }, {}, b])
    const stills = answer(blind, 'hedged', 'eight stills')
    stills.usage = { seconds: 30, usd: 0.1 }
    const frames = answer(blind, 'full', 'every frame')
    frames.usage = { seconds: 120, usd: null }
    const two = reportMarkdown(key, [score(key, stills), score(key, frames)])
    check('a report of two runs says what changed between them, and keeps time and cost apart from the counts', two.includes('From eight stills to every frame: correct +') && two.includes('false claims 0') && two.includes('| every frame | 120 | not reported |') && two.includes('Time was reported by every run') && two.includes('Cost cannot be compared: not reported by every frame.'), two)
    const bare = reportMarkdown(key, [best])
    check('when no run reported time or cost the report says so in a line, with no table of rates', bare.includes('No run reported its time or its cost.') && !bare.includes('per minute'), bare)
    const loud = edit((f) => {
      f.subject = 'talkative'
      mine(f, 'unreadable').picture.final = 'SECRET words from a form'
      mine(f, 'plain').caption = 'SECRET too'
    })
    const listed = reportMarkdown(key, [score(key, answer(blind, 'overconfident')), loud])
    check('a report lists every false claim by clip and case, and repeats neither a path nor free text from a form', listed.includes(`${code('muted-stream')} (muted-stream), track: said audible; the key has silent.`) && listed.includes(`${code('unreadable')} (unreadable), access: said opened; the clip cannot be played.`) && listed.includes('wrong time') && !/secret/i.test(listed) && !listed.includes(path.basename(tmp)), listed)

    const [one, other] = [path.join(tmp, 'one.json'), path.join(tmp, 'other.json')]
    fs.writeFileSync(one, JSON.stringify(answer(blind, 'full')))
    fs.writeFileSync(other, JSON.stringify(answer(blind, 'hedged')))
    same('returned forms are scored from their files, in the order given', scoreFiles(keyFile, [one, other]).scores.map((s) => [s.subject, s.totals.false, s.totals.unverified > 0]), [['full', 0, false], ['hedged', 0, true]])
    const absent = throws(() => scoreFiles(keyFile, [one, path.join(tmp, 'absent.json')]))
    check(
      'the same run twice, a file that is not JSON, a file that is not there (its path is not repeated) and a file that is not a key are refused',
      /used twice/.test(throws(() => scoreFiles(keyFile, [one, one]))) && /could not be read/.test(throws(() => scoreFiles(keyFile, [path.join(blind, 'README.md')]))) && /^Answers 2: the file could not be opened/.test(absent) && !absent.includes('absent') && /not a key/.test(throws(() => scoreFiles(one, [one]))),
    )
    const noSeed = path.join(tmp, 'no-seed')
    check('a seed that is not a whole number of 32 bits is refused, and no folder is made for it', [-1, 1.5, 2 ** 32].every((s) => /seed/.test(throws(() => build(s))) && /seed/.test(throws(() => writeFixtures(noSeed, s)))) && !fs.existsSync(noSeed))
    const before = sha(fs.readFileSync(keyFile))
    check('a folder that exists is refused before anything is written, and stays as it was', /^The folder already exists/.test(throws(() => writeFixtures(path.dirname(blind), 99))) && sha(fs.readFileSync(keyFile)) === before && fs.readdirSync(path.join(blind, 'clips')).length === 20)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}
