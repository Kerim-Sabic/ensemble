import type { Ctx } from './ctx'
import { animatic, clampFrame, compositionOf, cueOf, cutOf, moveOf, playhead, seekKey, shotAt, timecode, viewAt, type Animatic, type View } from '../../src/shared/animatic'
import { cameraNotes, cinemaPlan } from '../../src/shared/cinema'
import { filmBrief, type FilmIdea } from '../../src/shared/director'

// The planning preview of a shot plan: for every frame, the shot the plan has there, a framing and a
// camera move read from the plan's own words, the cut as the plan times it, and each sound cue on the
// frame the plan names. It plays in the film's own time, and it adds nothing to the plan or the draft.
// Invented ideas only; pure, no window.
export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const base: FilmIdea = { title: 'Harbor Audio', brief: 'Separate a voice from a busy room in one gesture.', seconds: 15, format: '16:9', fps: 30, sound: 'design', direction: 'focus' }
  const idea = (o: Partial<FilmIdea> = {}): FilmIdea => ({ ...base, ...o })
  const views = (a: Animatic): View[] => Array.from({ length: a.frames }, (_, f) => viewAt(a, f) as View)

  // ----- every frame shows the plan's own shot, across combinations -----
  const refs: (FilmIdea['reference'] | undefined)[] = [undefined, { duration: 30, cuts: 12, first: 1.2, hasAudio: true }, { duration: 60, cuts: 200, hasAudio: true }]
  const written: (string[] | undefined)[] = [undefined, ['Macro on the dial', 'Pull back to the desk', 'Static on the waveform as it clears', 'Push in on the first word', 'Hold on the logo'], ['', 'Pan across the room', '', 'Handheld on the speaker', '']]
  let combos = 0
  let frames = 0
  const broken: string[] = []
  const why = (i: FilmIdea): string | null => {
    const plan = cinemaPlan(i)
    const a = animatic(i)
    if (a.shots.length !== plan.length || a.frames !== plan[plan.length - 1].to) return 'shots or length differ from the plan'
    if (a.shots.some((s, k) => s.from !== plan[k].from || s.to !== plan[k].to || s.framing !== plan[k].framing || s.motion !== plan[k].motion || s.transition !== plan[k].transition || s.audio !== plan[k].audio)) return 'a shot differs from the plan'
    if ((i.sound === 'silent') !== (a.cues.length === 0)) return 'cues do not match the sound setting'
    for (const cue of a.cues) {
      const s = a.shots[cue.shot]
      if (cue.frame < s.from || cue.frame >= s.to) return `cue of shot ${cue.shot} at ${cue.frame}, outside ${s.from}-${s.to}`
      const named = [...s.audio.matchAll(/frame (\d+)/g)].map((m) => Number(m[1]))
      if (cue.kind !== 'tail' && named.length && !named.includes(cue.frame) && !(named[0] === s.to && cue.frame === s.to - 1)) return `cue of shot ${cue.shot} on ${cue.frame}, the plan says ${named.join(', ')}`
      if (cue.kind === 'tail' && cue.to !== s.to) return 'the tail does not end with the film'
    }
    let last = -1
    for (let f = 0; f < a.frames; f++) {
      const v = viewAt(a, f)
      frames++
      if (!v) return `no view at ${f}`
      const s = a.shots[v.shot]
      if (f < s.from || f >= s.to) return `frame ${f} shows shot ${v.shot}`
      if (v.shot < last) return 'shots out of order'
      last = v.shot
      if (![v.fill, v.x, v.y, v.turn, v.ground, v.focus, v.apart, v.black, v.level, v.u].every(Number.isFinite)) return `not a number at ${f}`
      if (v.fill < 0.2 || v.fill > 4 || v.x < -0.3 || v.x > 1.3 || v.y < 0 || v.y > 1 || v.u < 0 || v.u > 1) return `out of range at ${f}: fill ${v.fill}, x ${v.x}, y ${v.y}`
      if (v.black < 0 || v.black > 1 || v.focus < 0 || v.focus > 1 || v.apart < 0 || v.apart > 1 || v.level < 0 || v.level > 1) return `a share outside 0 to 1 at ${f}`
      if (v.mix && (v.mix.frame !== s.from - 1 || v.mix.left <= 0 || v.mix.left >= 1)) return `dissolve at ${f}`
      if ((i.direction === 'layers') !== (v.parts > 1) || (i.direction !== 'layers' && v.apart !== 0)) return 'the parts do not match the direction'
      if (i.sound === 'silent' && (v.cue || v.level !== 0)) return 'sound in a silent film'
    }
    return null
  }
  for (const seconds of [6, 7, 20, 90])
    for (const fps of [24, 30, 60] as const)
      for (const format of ['16:9', '9:16', '1:1'] as const)
        for (const direction of ['focus', 'layers'] as const)
          for (const sound of ['design', 'silent'] as const)
            for (const reference of refs)
              for (const shots of written) {
                const i = idea({ seconds, fps, format, direction, sound, reference, shots })
                combos++
                const w = why(i)
                if (w && broken.length < 5) broken.push(`${seconds}s ${fps}fps ${format} ${direction} ${sound} ref=${!!reference} shots=${!!shots}: ${w}`)
              }
  check(`every frame shows the plan's own shot, with every number in range (${combos} plans, ${frames} frames)`, !broken.length, broken.join(' | '))
  const a = animatic(idea())
  check('the same idea and frame always give the same view', JSON.stringify(views(a)) === JSON.stringify(views(animatic(idea()))) && JSON.stringify(viewAt(a, 77)) === JSON.stringify(viewAt(a, 77)))
  check('an idea with no playable length has no preview, and nothing throws', animatic(idea({ seconds: 0 })).shots.length === 0 && viewAt(animatic(idea({ seconds: 0 })), 0) === null && animatic(idea({ fps: Number.NaN as never })).frames === 0 && shotAt(animatic(idea({ seconds: 0 })), 5) === -1)
  check('a frame outside the film is brought inside it', viewAt(a, -40)?.frame === 0 && viewAt(a, 1e9)?.frame === a.frames - 1 && viewAt(a, Number.NaN)?.frame === 0 && clampFrame(a, 12.9) === 12)

  // ----- the framing, read from the plan's words -----
  const comp = (text: string, format: FilmIdea['format'] = '16:9') => compositionOf(text, format)
  same('framing: how tight, from the words', ['Macro on one control at about 2× scale', 'Extreme close-up of the changing value', 'Tight on the result state', 'Insert on the one number', 'Medium on the working area', 'Clean wide of the interface at rest', 'Pull out to the full window; the interface fills about 80% of the frame'].map((t) => comp(t).scale), ['macro', 'macro', 'close', 'close', 'medium', 'wide', 'wide'])
  check('framing: a macro crops the subject, a wide leaves room around it, and the plan\'s own figure is used', comp('Macro on texture').fill > 2 && comp('Calm wide').fill <= 0.5 && comp('Pull out to the full window; the interface fills about 80% of the frame').fill === 0.8)
  same('framing: 16:9 puts the subject on a third, vertical and square keep it in the middle', [comp('Medium on the subject; subject on a third').x, comp('Medium on the subject; vertical: subject in the centre third, clear of the top and bottom fifth', '9:16').x, comp('Medium on the subject; square: centred, even margins', '1:1').x, comp('Centred final screen with generous margins; space left for a title; subject on a third').x], [1 / 3, 0.5, 0.5, 0.5])
  check('framing: space for a title and a split frame are marked', comp('Centred final frame with space left for a title').title && comp('Split frame: the action on one side, its consequence on the other').split && !comp('Medium on the result').title)
  const vertical = animatic(idea({ format: '9:16' }))
  check('vertical: the subject stays out of the top and bottom fifth in every shot', vertical.shots.every((s) => s.composition.y >= 0.2 && s.composition.y <= 0.8 && s.composition.x === 0.5))
  const own = animatic(idea({ shots: ['', 'Pan across the room to the speaker', '', 'Extreme close-up, handheld, on the lips', ''] }))
  const pan = own.shots.find((s) => s.beat === 1)!
  const lips = own.shots.find((s) => s.beat === 3)!
  check('a shot the person wrote plays as they wrote it', pan.composition.written && pan.move.kind === 'pan' && lips.composition.scale === 'macro' && lips.move.kind === 'handheld' && own.shots.filter((s) => s.beat === 1).length === 1, JSON.stringify([pan.move, lips.composition, lips.move]))

  // ----- the camera move, in the shot's own time -----
  same('move: read from the words', ['Slow push-in toward the point of contact, ease in', 'Pull back along the same axis as the opening push', 'Locked-off; only the detail moves', 'Rack focus from the detail to the whole', 'Steady follow of the action at its own speed', 'Slow lateral track revealing the rest of the frame', 'Parallax pan across two depths', 'Short whip on the action, landing on the result', 'Settle to a stop and hold still', 'Very slow push-in, almost static', 'Two elements slide in on opposite paths; their meeting point stays fixed', 'As written; keep any move motivated by the action', 'Orbit, as written', 'Tilt, as written'].map((t) => moveOf(t).kind),
    ['push', 'pull', 'locked', 'rack', 'follow', 'track', 'parallax', 'whip', 'settle', 'push', 'locked', 'written', 'orbit', 'tilt'])
  const all = views(a)
  const of = (kind: string): View[] => { const s = a.shots.find((x) => x.move.kind === kind); return s ? all.filter((v) => v.shot === s.index) : [] }
  const rising = (xs: number[]): boolean => xs.every((x, i) => !i || x >= xs[i - 1] - 1e-12)
  const push = of('push')
  const pull = of('pull')
  check('a push in only gets tighter, and ends tighter than it began', push.length > 5 && rising(push.map((v) => v.fill)) && push[push.length - 1].fill > push[0].fill * 1.05, `${push[0]?.fill} to ${push[push.length - 1]?.fill}`)
  check('a pull back only gets wider', pull.length > 5 && rising(pull.map((v) => -v.fill)) && pull[pull.length - 1].fill < pull[0].fill)
  const locked = views(animatic(idea({ shots: ['Static on the dial', '', '', '', ''] }))).filter((v) => v.shot === 0)
  check('a locked-off shot does not move at all', locked.length > 5 && locked.every((v) => v.fill === locked[0].fill && v.x === locked[0].x && v.y === locked[0].y && v.ground === 0))
  check('"very slow" moves less than "slow", and a short move is over before the shot is', moveOf('Very slow push-in, almost static').amount < moveOf('Slow push-in').amount && moveOf('Short push-in on the result, ease out').span < 1)
  const handheld = views(own).filter((v) => v.shot === lips.index)
  check('handheld stays within a few hundredths of the framing', handheld.every((v) => Math.abs(v.x - lips.composition.x) < 0.03 && Math.abs(v.y - lips.composition.y) < 0.03) && new Set(handheld.map((v) => v.x)).size > 3)

  // ----- the cut, as the plan times it -----
  same('cut: read from the words', [cutOf('Fade up from black over 10 frames', 72), cutOf('Open on the first frame, no fade: the first image is the hook', 72), cutOf('Dissolve over 8 frames into the resolve', 81), cutOf('Match cut back to the opening framing', 60), cutOf('Continuous move: the pull-back carries across the cut', 60), cutOf('Cut on the action as it starts', 60), cutOf('Dissolve over 90 frames into the resolve', 12)].map((x) => `${x.kind} ${x.frames}`), ['fade 10', 'open 0', 'dissolve 8', 'match 0', 'carried 0', 'cut 0', 'dissolve 12'])
  const fade = a.shots[0].cut.frames
  check('the fade up starts on black and is clear exactly when the plan says', a.shots[0].cut.kind === 'fade' && all[0].black === 1 && all[fade - 1].black > 0 && all[fade].black === 0 && rising(all.slice(0, fade + 1).map((v) => -v.black)), `${fade} frames`)
  const land = a.shots[a.shots.length - 1]
  const mixed = all.filter((v) => v.mix)
  check('the dissolve into the last shot runs for the plan\'s frames, the old shot going out', land.cut.kind === 'dissolve' && mixed.length === land.cut.frames && mixed[0].frame === land.from && rising(mixed.map((v) => -v.mix!.left)) && mixed.every((v) => v.mix!.frame === land.from - 1), `${mixed.length} of ${land.cut.frames}`)
  check('a cut is a cut: no black and no mix on either side of it', a.shots.slice(1, -1).every((s) => s.cut.frames === 0 && all[s.from].black === 0 && !all[s.from].mix && all[s.from].shot === all[s.from - 1].shot + 1))
  check('a vertical film opens on its first frame with no fade', vertical.shots[0].cut.kind === 'open' && viewAt(vertical, 0)!.black === 0)

  // ----- sound cues, on the plan's frames -----
  const hit = a.cues.find((k) => k.kind === 'hit')!
  check('each shot of a film with sound has one cue, in order', a.cues.length === a.shots.length && rising(a.cues.map((k) => k.frame)) && a.cues[0].frame === 0 && a.cues[0].kind === 'start')
  check('the hit lands on the frame the plan names, and the detail changes on it', !!hit && a.shots[hit.shot].audio.includes(`frame ${hit.frame}`) && a.proof === hit.frame && !all[hit.frame - 1].changed && all[hit.frame].changed)
  check('a cue shows from its frame for about 0.4 s, and not before', all[hit.frame].cue?.kind === 'hit' && all[hit.frame - 1].cue?.kind !== 'hit' && all[hit.frame + 11].cue?.kind === 'hit' && all[hit.frame + 12].cue?.kind !== 'hit')
  const tail = a.cues[a.cues.length - 1]
  check('the tail decays over the plan\'s last frames to the end of the film', tail.kind === 'tail' && tail.to === a.frames && a.shots[tail.shot].audio.includes(`last ${a.frames - tail.frame} frames`) && all[a.frames - 1].level === 0 && all[tail.frame].level > all[a.frames - 2].level)
  check('the bed is dry at the open, up once it opens, and down for the payoff', all[1].level < 0.3 && all[a.beats[1].from + 1].level >= 0.8 && all[a.beats[3].from + 1].level < 0.5)
  same('cue: a cue that names no frame sits on the shot\'s first; a frame past the shot is brought inside', [cueOf('Drop the bed about 6 dB so the result can register', { from: 300, to: 360 }, 4)?.frame, cueOf('Accent the cut at frame 999 with a tick', { from: 300, to: 360 }, 4)?.frame, cueOf('', { from: 0, to: 9 }, 0)], [300, 300, null])
  const silent = animatic(idea({ sound: 'silent' }))
  check('a silent film has no cues and no level, and plays the same picture', silent.cues.length === 0 && views(silent).every((v, f) => v.fill === all[f].fill && v.x === all[f].x && v.shot === all[f].shot && v.level === 0 && !v.cue))

  // ----- "Coming together" -----
  const layers = animatic(idea({ direction: 'layers' }))
  const lv = views(layers)
  check('layers: two parts at the open, the third from the reveal on', lv[0].parts === 2 && lv[layers.beats[1].from].parts === 3 && lv[layers.frames - 1].parts === 3)
  check('layers: the parts only come together, and are joined by the end of the payoff', lv[0].apart === 1 && rising(lv.map((v) => -v.apart)) && lv[layers.beats[3].to - 1].apart === 0 && lv[layers.frames - 1].apart === 0)
  check('layers: nothing jumps across a cut', layers.shots.slice(1).every((s) => Math.abs(lv[s.from].apart - lv[s.from - 1].apart) < 0.03))

  // ----- playing, seeking, replaying -----
  const at = (from: number, ms: number): number => playhead(a, from, ms).frame
  same('playback runs at the film\'s own rate: a second is its frames', [at(0, 0), at(0, 999), at(0, 1000), at(0, 2500), at(90, 1000), at(0, 33), at(0, 34)], [0, 29, 30, 75, 120, 0, 1])
  check('playback stops on the last frame once it has had its time', !playhead(a, 0, 14_990).ended && playhead(a, 0, 14_990).frame === a.frames - 1 && playhead(a, 0, 15_000).ended && playhead(a, 0, 60_000).frame === a.frames - 1 && playhead(a, a.frames - 1, 34).ended)
  const fast = animatic(idea({ fps: 60, seconds: 6 }))
  same('a 60 fps film plays 60 frames a second and still ends on time', [playhead(fast, 0, 1000).frame, playhead(fast, 0, 5990).ended, playhead(fast, 0, 6000).ended], [60, false, true])
  check('a late tick cannot slow the film: the frame is read off the clock', at(0, 5000) === 150 && at(0, 5000) === at(120, 1000))
  const third = a.shots[2]
  same('keys: a frame, a second, a shot, the ends', [seekKey(a, 100, 'ArrowRight'), seekKey(a, 100, 'ArrowLeft'), seekKey(a, 100, 'ArrowRight', true), seekKey(a, 100, 'ArrowLeft', true), seekKey(a, 0, 'ArrowLeft'), seekKey(a, a.frames - 1, 'ArrowRight'), seekKey(a, 100, 'Home'), seekKey(a, 100, 'End'), seekKey(a, third.from + 5, 'PageUp'), seekKey(a, third.from, 'PageUp'), seekKey(a, third.from + 5, 'PageDown'), seekKey(a, a.frames - 1, 'PageDown'), seekKey(a, 100, 'a'), seekKey(a, 100, 'Enter')],
    [101, 99, 130, 70, 0, a.frames - 1, 0, a.frames - 1, third.from, a.shots[1].from, a.shots[3].from, a.shots[a.shots.length - 1].from, null, null])
  same('time is written the way the planner writes it', [timecode(0, 30), timecode(96, 30), timecode(449, 30), timecode(90, 60)], ['0.00s', '3.20s', '14.97s', '1.50s'])
  check('the shot under a frame is the plan\'s', a.shots.every((s) => shotAt(a, s.from) === s.index && shotAt(a, s.to - 1) === s.index))

  // ----- it is a preview of the plan, and adds nothing to it -----
  const before = JSON.stringify([cinemaPlan(idea()), cameraNotes(idea()), filmBrief(idea())])
  views(animatic(idea()))
  check('previewing changes nothing in the plan, the camera notes or the brief', JSON.stringify([cinemaPlan(idea()), cameraNotes(idea()), filmBrief(idea())]) === before && !/preview|animatic/i.test(before))
  check('fast enough to play: every frame of a 3 minute film at 60 fps', (() => { const long = animatic(idea({ seconds: 180, fps: 60 })); const t0 = Date.now(); for (let f = 0; f < long.frames; f++) viewAt(long, f); return Date.now() - t0 < 4000 })())
}
