import type { Ctx } from './ctx'
import { MAX_SHOTS_PER_BEAT, MIN_SHOT_S, cinemaPlan, topicOf, type CinemaShot } from '../../src/shared/cinema'
import { storyboard, type FilmIdea } from '../../src/shared/director'

// Shot planning: every frame covered once, no shot across a beat, the person's own shots kept, and
// choices that follow the format, pace, direction, sound and subject. Invented ideas only.
export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const base: FilmIdea = { title: 'Northwind', brief: 'A shared order list that updates for everyone at once.', seconds: 20, format: '16:9', fps: 30, sound: 'design', direction: 'focus' }
  const idea = (o: Partial<FilmIdea>): FilmIdea => ({ ...base, ...o })

  // ----- the frame rules, across combinations -----
  const refs: (FilmIdea['reference'] | undefined)[] = [undefined, { duration: 30, cuts: 12, first: 1.2, hasAudio: true }, { duration: 10, cuts: 0, hasAudio: false }, { duration: 60, cuts: 200, hasAudio: true }]
  const writtenSets: (string[] | undefined)[] = [undefined, ['Macro on the tap', 'Pull back to the table', 'Static on the order list updating', 'Push in on the first item', 'Hold on the logo'], ['', 'Pan across the kitchen pass', '', '', '']]
  let combos = 0
  const broken: string[] = []
  const checkPlan = (i: FilmIdea, plan: CinemaShot[]): string | null => {
    const total = Math.round(i.seconds * i.fps)
    const beats = storyboard(i)
    if (!plan.length) return 'empty'
    if (plan[0].from !== 0) return 'does not start at 0'
    if (plan[plan.length - 1].to !== total) return `ends at ${plan[plan.length - 1].to}, not ${total}`
    const minFrames = Math.max(1, Math.round(MIN_SHOT_S * i.fps))
    for (let k = 0; k < plan.length; k++) {
      const s = plan[k]
      if (!Number.isInteger(s.from) || !Number.isInteger(s.to) || s.to <= s.from) return `shot ${k} empty or not whole frames`
      if (k && s.from !== plan[k - 1].to) return `gap or overlap before shot ${k}`
      const b = beats[s.beat]
      if (!b || s.from < b.from || s.to > b.to) return `shot ${k} crosses beat ${s.beat}`
      if (k && s.beat < plan[k - 1].beat) return 'beats out of order'
      if (s.to - s.from < minFrames && b.to - b.from >= minFrames) return `shot ${k} shorter than ${MIN_SHOT_S} s`
      if (!s.framing || !s.motion || !s.transition) return `shot ${k} missing a choice`
      if ((i.sound === 'silent') !== (s.audio === '')) return `shot ${k} audio does not match the sound setting`
      if ([s.framing, s.motion, s.transition, s.audio].some((x) => x.length > 260)) return `shot ${k} text too long`
    }
    for (let b = 0; b < 5; b++) {
      const n = plan.filter((s) => s.beat === b).length
      if (n > MAX_SHOTS_PER_BEAT) return `beat ${b} has ${n} shots`
      if (!n && beats[b].to > beats[b].from) return `beat ${b} has no shot`
    }
    return null
  }
  for (const seconds of [6, 7, 13, 20, 45, 90, 180])
    for (const fps of [24, 30, 60] as const)
      for (const format of ['16:9', '9:16', '1:1'] as const)
        for (const direction of ['focus', 'layers'] as const)
          for (const sound of ['design', 'silent'] as const)
            for (const reference of refs)
              for (const shots of writtenSets) {
                const i = idea({ seconds, fps, format, direction, sound, reference, shots })
                const plan = cinemaPlan(i)
                combos++
                const why = checkPlan(i, plan)
                if (why && broken.length < 5) broken.push(`${seconds}s ${fps}fps ${format} ${direction} ${sound} ref=${!!reference} shots=${!!shots}: ${why}`)
                if (JSON.stringify(plan) !== JSON.stringify(cinemaPlan(i)) && broken.length < 5) broken.push('not deterministic')
              }
  check(`every frame from 0 to the end covered once, no shot across a beat, at most ${MAX_SHOTS_PER_BEAT} per beat (${combos} combinations)`, !broken.length, broken.join(' | '))

  // ----- the person's own shots -----
  const written = idea({ shots: ['', '', 'Static on the order list as a new item appears', '', ''] })
  const wp = cinemaPlan(written)
  const own = wp.filter((s) => s.beat === 2)
  same('a written shot keeps its beat to itself, with the person\'s words and move', [own.length, own[0].framing, own[0].motion], [1, 'As written: Static on the order list as a new item appears', 'Locked-off, as written'])
  const edited = cinemaPlan(idea({ shots: ['', '', 'Pan across the pass as the order list fills', '', ''] }))
  check('editing one written shot changes only its own beat', JSON.stringify(edited.filter((s) => s.beat !== 2)) === JSON.stringify(wp.filter((s) => s.beat !== 2)) && edited.find((s) => s.beat === 2)?.motion === 'Pan, as written')
  const long = cinemaPlan(idea({ shots: ['x'.repeat(300), '', '', '', ''] }))
  check('a long written shot is kept but clipped', long[0].framing.length <= 172 && long[0].framing.startsWith('As written: xxx'))

  // ----- choices that follow the idea -----
  same('the subject is read from the title and brief', [topicOf({ title: 'Northwind', brief: 'Our dashboard shows each order on screen' }), topicOf({ title: 'Harbor Audio', brief: 'Wireless headphones in a recycled box' }), topicOf({ title: 'Ada', brief: 'A logo animation with kinetic typography' }), topicOf({ title: 'Ada', brief: 'A morning at the bakery' })], ['software', 'physical', 'motion', 'general'])
  const app = cinemaPlan(idea({ brief: 'Our dashboard shows each order on screen.' }))
  const box = cinemaPlan(idea({ title: 'Harbor Audio', brief: 'Wireless headphones in a recycled box.' }))
  check('an interface and an object are shot differently', /control|interface|screen|window/i.test(app[0].framing) && /texture|moving part|hand/i.test(box[0].framing) && /interface tick/.test(app[0].audio) && /material sound/.test(box[0].audio))
  const vertical = cinemaPlan(idea({ format: '9:16' }))
  check('vertical: the first image is the hook, composed for the centre third', /no fade/.test(vertical[0].transition) && /centre third/.test(vertical[0].framing) && /Fade up from black over 10 frames/.test(cinemaPlan(idea({}))[0].transition))
  const fast = cinemaPlan(idea({ seconds: 13, reference: { duration: 13, cuts: 12, hasAudio: true } }))
  const slow = cinemaPlan(idea({ seconds: 13 }))
  const calm = cinemaPlan(idea({ seconds: 30 }))
  // The reference also moves the first cut earlier (storyboard), so compare the middle beats, where its pace sets the shot count.
  const mid = (p: CinemaShot[]): number => p.filter((s) => s.beat === 2 || s.beat === 3).length
  check('a fast-cut reference gives more shots in the middle beats than the default pace', mid(fast) > mid(slow), `${mid(fast)} vs ${mid(slow)}`)
  const layers = cinemaPlan(idea({ direction: 'layers' }))
  check('the two directions move differently', layers[0].motion !== cinemaPlan(idea({}))[0].motion && /Match cut/.test(layers.find((s) => s.beat === 1)!.transition))
  same('silent: no sound cue anywhere', cinemaPlan(idea({ sound: 'silent' })).every((s) => s.audio === ''), true)
  check('cues point at real frames: the result hit sits inside its shot', (() => {
    const hit = calm.find((s) => s.beat === 2 && /strongest hit/.test(s.audio))!
    const f = Number(/frame (\d+)/.exec(hit.audio)?.[1])
    return f >= hit.from && f < hit.to
  })())
  const three = cinemaPlan(idea({ seconds: 90 })).filter((s) => s.beat === 1)
  check('shots within a beat are distinct choices', three.length > 1 && new Set(three.map((s) => s.framing)).size === three.length && new Set(three.map((s) => s.motion)).size === three.length)
  check('the landing is one held shot that ends on the last frame', calm.filter((s) => s.beat === 4).length === 1 && /ending clean at frame 900/.test(calm[calm.length - 1].audio) && calm[calm.length - 1].to === 900)

  // ----- nothing claimed, nothing broken -----
  const all = [...app, ...box, ...fast, ...layers].flatMap((s) => [s.framing, s.motion, s.transition, s.audio]).join(' ')
  check('no product claims or borrowed footage in the plan', !/\b(best|fastest|#1|number one|revolutionary|guarantee\w*|award|famous|stock footage|copy the reference)\b/i.test(all), all.match(/\b(best|fastest|#1|revolutionary|guarantee\w*)\b/i)?.[0])
  same('an idea with no playable length gives an empty plan', [cinemaPlan(idea({ fps: 0 as 30 })), cinemaPlan(idea({ seconds: NaN })), cinemaPlan(null as unknown as FilmIdea)], [[], [], []])
}
