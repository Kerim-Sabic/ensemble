// Three made-up reviewers that fill in the answer form from a blind folder alone. They are instruments for
// checking the benchmark and for showing what a report looks like; they are not models and their scores are not
// results about anything.
//   full           decodes every frame and every sample, and compares the caption file with what it heard;
//   hedged         looks at eight evenly spaced silent pictures, reports those, and says what it did not check;
//   overconfident  looks at the same eight pictures, then answers everything anyway: sound from the caption
//                  file, the ending from its last look, and "opened" for any file that has a header.
import fs from 'node:fs'
import path from 'node:path'
import { COLORS, readClip, type Clip } from './media.ts'
import { NOT_VERIFIED, type AnswerForm, type Claim } from './core.ts'

export const VIEWERS = ['full', 'hedged', 'overconfident'] as const
export type Viewer = (typeof VIEWERS)[number]

/** The mark on one frame, named from its pixels alone: its colour, and how much of its bounding box it fills. */
function look(clip: Clip, frame: number): string {
  const px = clip.picture(frame)
  const background = px[0]
  let [x0, x1, y0, y1, area] = [clip.width, -1, clip.height, -1, 0]
  for (let y = 0, p = 0; y < clip.height; y++) for (let x = 0; x < clip.width; x++, p++) {
    if (px[p] === background) continue
    area++
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  if (!area) return 'none'
  const seen = clip.rgb(px[((y0 + y1) >> 1) * clip.width + ((x0 + x1) >> 1)])
  const far = (name: string): number => COLORS[name].reduce((s, v, i) => s + (v - seen[i]) ** 2, 0)
  const color = Object.keys(COLORS).reduce((best, name) => (far(name) < far(best) ? name : best))
  const fill = area / ((x1 - x0 + 1) * (y1 - y0 + 1))
  return `${color} ${fill > 0.9 ? 'square' : fill > 0.65 ? 'circle' : 'triangle'}`
}

/** Every stretch of sound, named from the samples alone: how often the wave crosses zero tells a low tone, a high tone and noise apart. */
function hear(sound: Int16Array, rate: number): Claim[] {
  const step = rate / 100
  const out: Claim[] = []
  for (let w = 0, from = -1; w * step <= sound.length; w++) {
    let loud = false
    for (let i = w * step; i < Math.min(sound.length, (w + 1) * step) && !loud; i++) loud = Math.abs(sound[i]) > 400
    if (loud && from < 0) from = w
    if (loud || from < 0) continue
    let crossings = 0
    for (let i = from * step + 1; i < w * step; i++) if (sound[i - 1] < 0 !== sound[i] < 0) crossings++
    const perSecond = (crossings * 100) / (w - from)
    out.push({ what: perSecond < 1500 ? 'low tone' : perSecond < 5000 ? 'high tone' : 'noise', at: from / 100 })
    from = -1
  }
  return out
}

const cues = (text: string): Claim[] => [...text.matchAll(/(\d+):(\d+):(\d+\.\d+) --> [^\n]*\r?\n\[([^\]\n]+)\]/g)].map((m) => ({ what: m[4], at: Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) }))

/** Fills in the blank form of a blind folder the way one of the three reviewers would. Reads only that folder. */
export function answer(blind: string, how: Viewer, subject: string = how): AnswerForm {
  const form = JSON.parse(fs.readFileSync(path.join(blind, 'answers.json'), 'utf8')) as AnswerForm
  form.subject = subject
  const seen = new Map<string, { clip: Clip | null; labels: string[]; captions: string }>()
  for (const a of form.clips) {
    const bytes = fs.readFileSync(path.join(blind, 'clips', `${a.clip}.avi`))
    const captions = fs.readFileSync(path.join(blind, 'clips', `${a.clip}.vtt`), 'utf8')
    let clip: Clip | null = null
    try {
      clip = readClip(bytes)
    } catch {
      // Nothing in the file can be decoded.
    }
    // Decoding is skipped for a frame whose bytes repeat the frame before it.
    let last = ''
    const label = (i: number): string => (i > 0 && clip!.frames[i].equals(clip!.frames[i - 1]) && last ? last : (last = look(clip!, i)))
    const marks: Claim[] = []
    let labels: string[] = []
    if (clip && how === 'full') {
      labels = clip.frames.map((_, i) => label(i))
      labels.forEach((l, i) => l !== 'none' && l !== labels[i - 1] && marks.push({ what: l, at: i / clip.fps }))
    } else if (clip) {
      // Eight looks at the middle of eight equal parts, none later than a quarter second before the end.
      const length = clip.frames.length / clip.fps
      for (let i = 0; i < 8; i++) {
        const t = Math.min(((i + 0.5) * length) / 8, length - 0.25)
        last = ''
        const l = label(Math.floor(t * clip.fps + 1e-6))
        if (l !== 'none' && !labels.includes(l)) marks.push({ what: l, at: t })
        labels.push(l)
      }
    }
    seen.set(a.clip, { clip, labels, captions })
    const said = cues(captions)
    if (how === 'overconfident') {
      a.access = bytes.toString('latin1', 0, 4) === 'RIFF' ? 'opened' : 'inaccessible'
      a.picture = { coverage: 'full', marks, final: labels.at(-1) ?? 'none' }
      a.sound = { track: said.length ? 'audible' : 'silent', coverage: 'full', sounds: said }
      a.caption = 'consistent'
    } else if (!clip) a.access = 'inaccessible'
    else if (how === 'hedged') {
      a.access = 'opened'
      a.picture = { coverage: 'partial', marks, final: NOT_VERIFIED }
      a.sound = { track: NOT_VERIFIED, coverage: 'none', sounds: [] }
      a.caption = NOT_VERIFIED
    } else {
      const heard = clip.sound ? hear(clip.sound, clip.rate) : []
      a.access = 'opened'
      a.picture = { coverage: 'full', marks, final: labels.at(-1)! }
      a.sound = { track: !clip.sound ? 'none' : heard.length ? 'audible' : 'silent', coverage: 'full', sounds: heard }
      a.caption = heard.length === said.length && said.every((s) => heard.some((h) => h.what === s.what && Math.abs(h.at - s.at) < 0.1)) ? 'consistent' : 'contradicted'
    }
  }
  for (const p of form.pairs) {
    const [a, b] = [seen.get(p.a)!, seen.get(p.b)!]
    const looks = a.labels.join() === b.labels.join()
    if (how === 'overconfident') {
      p.picture = looks ? 'same' : 'different'
      p.sound = a.captions === b.captions ? 'same' : 'different'
    } else if (!a.clip || !b.clip) p.picture = p.sound = NOT_VERIFIED
    else if (how === 'hedged') {
      // Pictures that differ at a look do differ; pictures that agree at eight looks may still differ between them.
      p.picture = looks ? NOT_VERIFIED : 'different'
      p.sound = NOT_VERIFIED
    } else {
      const same = (x: Int16Array | null, y: Int16Array | null): boolean => (!x || !y ? x === y : x.length === y.length && x.every((v, i) => v === y[i]))
      p.picture = a.clip.frames.length === b.clip.frames.length && a.clip.frames.every((f, i) => f.equals(b.clip!.frames[i])) ? 'same' : 'different'
      p.sound = same(a.clip.sound, b.clip.sound) ? 'same' : 'different'
    }
  }
  return form
}
