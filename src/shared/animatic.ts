// A planning preview of a shot plan (cinema.ts): for any frame of the film, what the viewfinder
// would hold. Which shot, how tight, where the subject sits, how far the camera move has got, how
// the shot begins, and which sound cue is due. It is a diagram that plays in the plan's own time,
// so the timing can be judged before anything is rendered. It is not a film: nothing here stands
// in for footage, and nothing is generated. Pure and deterministic: the same idea and the same
// frame always give the same view.
import { cinemaPlan, type CinemaShot } from './cinema'
import { storyboard, type FilmIdea } from './director'

export type Scale = 'macro' | 'close' | 'medium' | 'wide'

/** Where the plan puts the subject in the frame for one shot. */
export interface Composition {
  scale: Scale
  /** In a word: "Macro", "Close", "Medium", "Wide". */
  label: string
  /** The subject's size as a share of the frame's shorter side. Above 1 it is cropped, as in a close-up. */
  fill: number
  /** The subject's centre, as shares of the frame's width and height. */
  x: number
  y: number
  /** The frame is split in two: the action on one side, its result on the other. */
  split: boolean
  /** Space is left for a title. */
  title: boolean
  /** The person wrote this shot themselves. */
  written: boolean
}

export type MoveKind = 'push' | 'pull' | 'track' | 'pan' | 'tilt' | 'orbit' | 'follow' | 'whip' | 'rack' | 'parallax' | 'settle' | 'handheld' | 'locked' | 'written'
export interface Move {
  kind: MoveKind
  /** In a word or two: "Push in", "Locked off". */
  label: string
  /** How far the move goes, as a share of the framing (0 for a locked-off shot). */
  amount: number
  ease: 'in' | 'out' | 'both' | 'linear'
  /** The share of the shot the move takes; the rest is held. */
  span: number
}

export type CutKind = 'fade' | 'open' | 'cut' | 'match' | 'carried' | 'dissolve'
export interface Cut {
  kind: CutKind
  label: string
  /** How many frames a fade or a dissolve takes; 0 for a cut. */
  frames: number
}

export type CueKind = 'start' | 'accent' | 'peak' | 'hit' | 'drop' | 'tail' | 'cue'
export interface Cue {
  /** The frame the cue lands on. */
  frame: number
  /** For a tail: the frame it has decayed by. */
  to?: number
  kind: CueKind
  label: string
  /** The shot it belongs to. */
  shot: number
}

export interface AnimaticShot extends CinemaShot {
  index: number
  /** The beat's name: Open, Reveal, Prove it, Payoff, Land. */
  name: string
  composition: Composition
  move: Move
  cut: Cut
  cue: Cue | null
}

export interface Animatic {
  fps: number
  /** Frames in the film: the last one is frames - 1. */
  frames: number
  format: FilmIdea['format']
  direction: FilmIdea['direction']
  silent: boolean
  shots: AnimaticShot[]
  /** Every sound cue, in order. Empty for a silent film. */
  cues: Cue[]
  /** The first frame of each of the five beats, and one past the last. */
  beats: { from: number; to: number; name: string }[]
  /** The frame the result shows: the hit of the proof. */
  proof: number
}

/** What the viewfinder holds at one frame. */
export interface View {
  frame: number
  /** Index of the shot on screen. */
  shot: number
  /** How far through the shot: 0 on its first frame, 1 on its last. */
  u: number
  fill: number
  x: number
  y: number
  /** An orbit's turn of the subject, -1 to 1. */
  turn: number
  /** How far the ground behind the subject has slid, in frame widths. */
  ground: number
  /** Focus, from the detail alone (0) to the whole subject (1). */
  focus: number
  /** "Coming together": how far apart the parts still are (1 apart, 0 joined), and how many are in the frame. */
  apart: number
  parts: number
  /** "In focus": the detail has changed (from the proof's hit on). */
  changed: boolean
  /** Black over the picture during a fade up: 1 to 0. */
  black: number
  /** During a dissolve: the last frame of the shot going out, and how much of it is left (1 to 0). */
  mix: { frame: number; left: number } | null
  /** The sound cue sounding at this frame, if any. */
  cue: Cue | null
  /** The sound bed's level, 0 to 1 (0 for a silent film). */
  level: number
}

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x))
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
const eased = (t: number, ease: Move['ease']): number => {
  const x = clamp(t, 0, 1)
  if (ease === 'linear') return x
  if (ease === 'in') return x * x * x
  if (ease === 'out') return 1 - (1 - x) ** 3
  return x * x * (3 - 2 * x)
}

/** How tight a framing is and where it puts the subject, from the plan's own words (or the person's). */
export function compositionOf(framing: string, format: FilmIdea['format']): Composition {
  const written = /^as written:/i.test(framing)
  const t = framing.toLowerCase()
  const centred = /\bcent(?:red|ered)\b|in the cent(?:re|er)\b|\bsplit\b/.test(t)
  const split = /\bsplit (?:frame|screen)\b/.test(t)
  const title = /\btitle\b/.test(t)
  let scale: Scale = 'medium'
  let fill = 0.85
  if (/\bextreme close[- ]?up\b/.test(t)) [scale, fill] = ['macro', 2.8]
  else if (/\bmacro\b|same scale as the first shot/.test(t)) [scale, fill] = ['macro', 2.4]
  else if (/\bclose[- ]?up\b|\bclose on\b|\btight\b|\binsert\b|\blarge in frame\b|\bdetail\b/.test(t)) [scale, fill] = ['close', 1.5]
  else if (/\bwide\b|\bpull(?:s|ed)? (?:out|back)\b|\bestablishing\b/.test(t)) [scale, fill] = ['wide', 0.5]
  else if (/\bhero\b|\bthree-quarter\b|\bprofile\b/.test(t)) fill = 0.7
  else if (/\bover-the-shoulder\b/.test(t)) fill = 0.75
  // "The interface fills about 80% of the frame": the plan's own figure wins.
  const share = /\b(?:about |around )?(\d{2,3}) ?%/.exec(t)
  if (share && scale !== 'macro' && scale !== 'close') fill = clamp(Number(share[1]) / 100, 0.3, 1)
  if (title || /\bgenerous margins\b/.test(t)) fill = Math.min(fill, 0.55)
  if (split) fill = Math.min(fill, 0.5)
  // 16:9 puts the subject on a third; vertical and square frames keep it in the middle.
  const third = format === '16:9' && !centred && scale !== 'macro'
  const x = split ? 0.27 : third ? (/\bover-the-shoulder\b/.test(t) ? 2 / 3 : 1 / 3) : 0.5
  // A title needs room: the subject moves up a little, clear of it.
  const y = title && format !== '16:9' ? 0.4 : /\blow angle\b/.test(t) ? 0.45 : 0.5
  const label = scale === 'macro' ? 'Macro' : scale === 'close' ? 'Close' : scale === 'wide' ? 'Wide' : split ? 'Split frame' : 'Medium'
  return { scale, label, fill, x, y, split, title, written }
}

/** The camera move, from the plan's own words (or the person's). */
export function moveOf(motion: string): Move {
  const t = motion.toLowerCase()
  const amount = /\bvery slow\b|\balmost static\b/.test(t) ? 0.05 : /\bslow\b/.test(t) ? 0.14 : 0.22
  const ease: Move['ease'] = /\bease in\b/.test(t) ? 'in' : /\bease out\b/.test(t) ? 'out' : /\bsteady\b|\bat its own speed\b/.test(t) ? 'linear' : 'both'
  const span = /\bshort\b/.test(t) ? 0.45 : 1
  const move = (kind: MoveKind, label: string, o: Partial<Move> = {}): Move => ({ kind, label, amount, ease, span, ...o })
  if (/\bpush(?:es|ing)?[- ]?(?:back )?in\b|\bdolly[- ]?in\b|\bzoom in\b|\bmove in\b/.test(t)) return move('push', 'Push in')
  if (/\bpull(?:s|ing)?[- ]?(?:back|out)\b|\bdolly[- ]?out\b|\bzoom out\b/.test(t)) return move('pull', 'Pull back')
  if (/\brack focus\b/.test(t)) return move('rack', 'Rack focus')
  if (/\bwhip\b/.test(t)) return move('whip', 'Whip', { span: 0.25, ease: 'out' })
  if (/\bparallax\b/.test(t)) return move('parallax', 'Parallax pan')
  if (/\borbit\b|\barc\b|\bcircle around\b/.test(t)) return move('orbit', 'Orbit')
  if (/\bpan(?:s|ning)?\b/.test(t)) return move('pan', 'Pan')
  if (/\btilt(?:s|ing)?\b/.test(t)) return move('tilt', 'Tilt')
  if (/\bfollow\b/.test(t)) return move('follow', 'Follow')
  if (/\btrack(?:ing)?\b|\blateral\b|\bmatch-move\b/.test(t)) return move('track', 'Track')
  if (/\bhand-?held\b/.test(t)) return move('handheld', 'Handheld', { amount: 0.02 })
  if (/\bsettle\b/.test(t)) return move('settle', 'Settle', { amount: 0.04, span: 0.35, ease: 'out' })
  if (/\blocked[- ]?off\b|\bstatic\b|\bhold\b|\bstill\b|\bstays fixed\b|\bslide in\b|\benters\b|\bconverge\b/.test(t)) return move('locked', 'Locked off', { amount: 0 })
  return move('written', /\bas written\b/.test(t) ? 'As written' : 'Locked off', { amount: 0 })
}

/** How the shot begins. */
export function cutOf(transition: string, frames: number): Cut {
  const t = transition.toLowerCase()
  const over = /\bover (\d+) frames?\b/.exec(t)
  const n = over ? clamp(Number(over[1]), 1, Math.max(1, frames)) : 0
  if (/\bfade up\b|\bfade in\b|\bfrom black\b/.test(t) && n) return { kind: 'fade', label: 'Fade up', frames: n }
  if (/\bdissolve\b/.test(t) && n) return { kind: 'dissolve', label: 'Dissolve', frames: n }
  if (/^open on\b|\bno fade\b/.test(t)) return { kind: 'open', label: 'Hard open', frames: 0 }
  if (/\bmatch cut\b/.test(t)) return { kind: 'match', label: 'Match cut', frames: 0 }
  if (/\bcontinuous move\b|\bcarries across\b/.test(t)) return { kind: 'carried', label: 'Carried move', frames: 0 }
  return { kind: 'cut', label: 'Cut', frames: 0 }
}

/** The sound cue of a shot, on the frame the plan names. Null when the shot is silent. */
export function cueOf(audio: string, shot: Pick<CinemaShot, 'from' | 'to'>, index: number): Cue | null {
  if (!audio.trim()) return null
  const t = audio.toLowerCase()
  const kind: CueKind = /\bhit\b/.test(t) ? 'hit' : /\baccent\b/.test(t) ? 'accent' : /\bpeak/.test(t) ? 'peak' : /\bdrop\b/.test(t) ? 'drop' : /\btail\b|\bdecay\b/.test(t) ? 'tail' : /\bstart\b/.test(t) ? 'start' : 'cue'
  const label = { start: 'Sound in', accent: 'Accent', peak: 'Bed opens', hit: 'Hit', drop: 'Bed down', tail: 'Tail', cue: 'Cue' }[kind]
  const last = shot.to - 1
  if (kind === 'tail') {
    const len = /\blast (\d+) frames?\b/.exec(t)
    return { frame: clamp(shot.to - (len ? Number(len[1]) : shot.to - shot.from), shot.from, last), to: shot.to, kind, label, shot: index }
  }
  // The first frame the cue names that lies in the shot; the shot's first frame when it names none.
  const named = [...t.matchAll(/\bframe (\d+)\b/g)].map((m) => Number(m[1])).find((f) => f >= shot.from && f <= shot.to)
  return { frame: clamp(named ?? shot.from, shot.from, last), kind, label, shot: index }
}

/** The preview of an idea's shot plan. No shots when the idea has no playable length. */
export function animatic(idea: FilmIdea): Animatic {
  const plan = cinemaPlan(idea)
  const fps = Number(idea?.fps) || 0
  const frames = plan.length ? plan[plan.length - 1].to : 0
  let names: { from: number; to: number; name: string }[] = []
  try {
    names = plan.length ? storyboard(idea).map((b) => ({ from: b.from, to: b.to, name: b.name })) : []
  } catch {
    names = []
  }
  const shots: AnimaticShot[] = plan.map((s, index) => ({
    ...s,
    index,
    name: names[s.beat]?.name || `Beat ${s.beat + 1}`,
    composition: compositionOf(s.framing, idea.format),
    move: moveOf(s.motion),
    cut: cutOf(s.transition, s.to - s.from),
    cue: cueOf(s.audio, s, index),
  }))
  // The beats as the shots have them, so a beat's edges are always whole frames inside the film.
  const beats = [0, 1, 2, 3, 4].map((b) => {
    const own = shots.filter((s) => s.beat === b)
    const at = own.length ? own[0].from : (shots.find((s) => s.beat > b)?.from ?? frames)
    return { from: at, to: own.length ? own[own.length - 1].to : at, name: names[b]?.name || `Beat ${b + 1}` }
  })
  const proving = shots.find((s) => s.beat === 2)
  const hit = shots.find((s) => s.cue?.kind === 'hit')?.cue
  const proof = hit ? hit.frame : proving ? proving.from + Math.floor((proving.to - proving.from) / 2) : Math.floor(frames / 2)
  return { fps, frames, format: idea.format, direction: idea.direction, silent: idea.sound === 'silent', shots, cues: shots.flatMap((s) => (s.cue ? [s.cue] : [])), beats, proof }
}

/** A frame inside the film. */
export const clampFrame = (a: Pick<Animatic, 'frames'>, frame: number): number => clamp(Math.floor(Number.isFinite(frame) ? frame : 0), 0, Math.max(0, a.frames - 1))

/** The index of the shot a frame is in (-1 when there is no plan). */
export function shotAt(a: Animatic, frame: number): number {
  const f = clampFrame(a, frame)
  return a.shots.findIndex((s) => f >= s.from && f < s.to)
}

/** How far apart the parts are, per beat, for "Coming together": apart at the open, joined by the payoff. */
const APART: [number, number][] = [[1, 0.72], [0.72, 0.5], [0.5, 0.12], [0.12, 0], [0, 0]]

/** The sound bed's level at a frame: dry until the bed opens, down for the payoff, decaying in the tail. */
function levelAt(a: Animatic, frame: number): number {
  if (a.silent || !a.cues.length) return 0
  let level = 0.18
  for (const c of a.cues) {
    if (c.frame > frame) break
    if (c.kind === 'peak' || c.kind === 'hit') level = Math.max(level, 0.8)
    else if (c.kind === 'drop') level = 0.4
    else if (c.kind === 'tail') level = 0.4 * (1 - clamp((frame - c.frame) / Math.max(1, (c.to ?? a.frames) - 1 - c.frame), 0, 1))
  }
  return level
}

/** What the viewfinder holds at a frame. The frame is brought inside the film first. */
export function viewAt(a: Animatic, frame: number): View | null {
  const f = clampFrame(a, frame)
  const index = shotAt(a, f)
  const s = a.shots[index]
  if (!s) return null
  const len = s.to - s.from
  const u = len > 1 ? (f - s.from) / (len - 1) : 1
  const c = s.composition
  const m = s.move
  const p = eased(u / m.span, m.ease)
  let { fill, x, y } = c
  let turn = 0
  let ground = 0
  let focus = c.scale === 'macro' || c.scale === 'close' ? 0 : 1
  const d = m.amount * 0.4
  switch (m.kind) {
    case 'push':
      fill *= lerp(1 - m.amount / 2, 1 + m.amount / 2, p)
      break
    case 'pull':
      fill *= lerp(1 + m.amount / 2, 1 - m.amount / 2, p)
      break
    case 'track':
    case 'pan':
      x += lerp(-d, d, p)
      ground = lerp(-d, d, p) * 2
      break
    case 'parallax':
      x += lerp(-d, d, p)
      ground = lerp(-d, d, p) * 4
      break
    case 'tilt':
      y += lerp(d, -d, p)
      break
    case 'orbit':
      turn = lerp(-1, 1, p)
      x += lerp(-d, d, p) / 2
      break
    case 'follow':
      ground = -p * 0.6
      break
    case 'whip':
      x += (1 - p) * 0.6
      ground = (1 - p) * 1.2
      break
    case 'rack':
      focus = p
      break
    case 'settle':
      fill *= 1 + m.amount * (1 - p)
      break
    case 'handheld':
      x += m.amount * (0.3 * Math.sin(f * 0.9) + 0.2 * Math.sin(f * 0.37 + 1))
      y += m.amount * (0.3 * Math.sin(f * 0.71 + 2) + 0.2 * Math.sin(f * 0.29))
      break
    default:
      break
  }
  const beat = a.beats[s.beat]
  const q = beat && beat.to - beat.from > 1 ? (f - beat.from) / (beat.to - beat.from - 1) : 1
  const layered = a.direction === 'layers'
  const apart = layered ? lerp(APART[s.beat][0], APART[s.beat][1], eased(q, 'both')) : 0
  const black = s.cut.kind === 'fade' ? clamp(1 - (f - s.from) / s.cut.frames, 0, 1) : 0
  const left = s.cut.kind === 'dissolve' && index > 0 ? clamp(1 - (f - s.from + 1) / (s.cut.frames + 1), 0, 1) : 0
  // A cue sounds for about 0.4 s from its frame; a tail for as long as it decays.
  const ring = Math.max(2, Math.round(0.4 * a.fps))
  const cue = a.cues.find((k) => f >= k.frame && f < (k.kind === 'tail' ? (k.to ?? k.frame + ring) : k.frame + ring)) || null
  return {
    frame: f,
    shot: index,
    u,
    fill,
    x,
    y,
    turn,
    ground,
    focus,
    apart,
    parts: layered ? (s.beat === 0 ? 2 : 3) : 1,
    changed: !layered && f >= a.proof,
    black,
    mix: left > 0 ? { frame: s.from - 1, left } : null,
    cue,
    level: levelAt(a, f),
  }
}

/**
 * Where playback has got to: it started on `from` and has run for `elapsedMs` at the film's own
 * frame rate. It ends once the last frame has been on screen for its full time.
 */
export function playhead(a: Pick<Animatic, 'frames' | 'fps'>, from: number, elapsedMs: number): { frame: number; ended: boolean } {
  if (a.frames < 1 || !(a.fps > 0)) return { frame: 0, ended: true }
  const at = clampFrame(a, from) + Math.floor((Math.max(0, elapsedMs) * a.fps) / 1000 + 1e-6)
  return { frame: Math.min(a.frames - 1, at), ended: at >= a.frames }
}

/** The frame a key moves the playhead to, or null when the key is not a seek. */
export function seekKey(a: Animatic, frame: number, key: string, shift = false): number | null {
  const f = clampFrame(a, frame)
  const i = shotAt(a, f)
  const second = Math.max(1, Math.round(a.fps))
  switch (key) {
    case 'ArrowLeft':
    case 'ArrowDown':
      return clampFrame(a, f - (shift ? second : 1))
    case 'ArrowRight':
    case 'ArrowUp':
      return clampFrame(a, f + (shift ? second : 1))
    case 'Home':
      return 0
    case 'End':
      return clampFrame(a, a.frames - 1)
    // The start of this shot, or of the one before when already there; the start of the next.
    case 'PageUp':
      return i < 0 ? 0 : f > a.shots[i].from ? a.shots[i].from : a.shots[Math.max(0, i - 1)].from
    case 'PageDown':
      return i < 0 ? 0 : a.shots[Math.min(a.shots.length - 1, i + 1)].from
    default:
      return null
  }
}

/** A frame as seconds, the way the planner writes them: "3.20s". */
export const timecode = (frame: number, fps: number): string => `${(frame / (fps || 1)).toFixed(2)}s`
