import { useId, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { Focus, Hand, Lock, Move as MoveIcon, MoveHorizontal, MoveVertical, Rotate3d, Volume2, VolumeX, ZoomIn, ZoomOut, type LucideIcon } from 'lucide-react'
import { seekKey, timecode, viewAt, type Animatic, type AnimaticShot, type MoveKind, type View } from '@shared/animatic'
import { cn } from '@/lib/util'

// The planning preview's picture and its time lane. The picture is a blocking diagram in the film's
// own frame shape: the direction's study mark stands for the subject, the guides show where the
// plan puts it, and the camera move and the cut play in the plan's own time. No footage, nothing
// generated: it shows the plan, so its timing can be judged before a render.

const MOVE_ICON: Record<MoveKind, LucideIcon> = {
  push: ZoomIn, pull: ZoomOut, track: MoveHorizontal, pan: MoveHorizontal, parallax: MoveHorizontal, whip: MoveHorizontal,
  tilt: MoveVertical, orbit: Rotate3d, follow: MoveIcon, rack: Focus, handheld: Hand, settle: Lock, locked: Lock, written: Lock,
}
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

/** The subject, as the direction's own study mark: rings around one detail, or parts that come together. */
function Subject({ a, v, cx, cy, k, joined }: { a: Animatic; v: View; cx: number; cy: number; k: number; joined?: boolean }) {
  if (a.direction === 'layers') {
    const apart = joined ? 0 : v.apart
    // Two parts on opposite paths, their meeting point fixed; the third comes in from the edge.
    const parts = [
      { color: '#182355', at: [-8 - apart * 30, 4 + apart * 10], turn: -6 },
      { color: '#3760ea', at: [apart * 10, -apart * 70], turn: 3, third: true },
      { color: '#75e1c2', at: [8 + apart * 30, -4 - apart * 10], turn: 12 },
    ]
    return <g transform={`translate(${cx} ${cy}) scale(${k})`}>
      {parts.map((p) => (p.third && v.parts < 3 && !joined ? null :
        <rect key={p.color} x="-12" y="-15" width="24" height="30" rx="2" fill={p.color} opacity={p.third ? 1 : lerp(0.5, 1, v.focus)}
          transform={`translate(${p.at[0]} ${p.at[1]}) rotate(${p.turn})`} />))}
    </g>
  }
  const changed = joined || v.changed
  // The detail changes on the proof's hit: a ring goes out from it for about a third of a second.
  const since = (v.frame - a.proof) / Math.max(1, Math.round(0.35 * a.fps))
  return <g transform={`translate(${cx} ${cy}) rotate(${-22 + 14 * v.turn}) scale(${k * (1 - 0.35 * Math.abs(v.turn))} ${k})`}>
    {[22, 18, 14, 10].map((r, i) => <ellipse key={r} rx={r - 3} ry={r} fill="none" stroke={i % 2 ? '#ffc58a' : '#ff6536'} strokeWidth={i % 2 ? 1 : 2.6} opacity={lerp(0.3, 1, v.focus)} />)}
    <circle r="5" fill={changed ? '#ffc18b' : '#13111b'} stroke="#ffc18b" strokeWidth="1.2" />
    {!joined && since >= 0 && since < 1 && <circle r={5 + 11 * since} fill="none" stroke="#ffc18b" strokeWidth="1" opacity={1 - since} />}
  </g>
}

/** One shot's picture at one frame: the ground, the subject where the camera has it, and the plan's guides. */
function Shot({ a, v, shot, w, h, grid }: { a: Animatic; v: View; shot: AnimaticShot; w: number; h: number; grid: string }) {
  const dark = a.direction === 'focus'
  const ink = dark ? '#ffffff' : '#182355'
  const c = shot.composition
  const k = (v.fill * 100) / 44
  const cx = v.x * w
  const cy = v.y * h
  // The ground is tied to the subject, so a push in spreads it and a track slides it.
  const cell = Math.min(60, Math.max(5, 11 * v.fill))
  const text = h * 0.05
  const title = !c.title ? null : a.format === '16:9' && c.x < 0.45 ? { x: w * 0.56, y: h * 0.42, w: w * 0.34, h: h * 0.16 }
    : a.format === '9:16' ? { x: w * 0.14, y: h * 0.62, w: w * 0.72, h: h * 0.1 } : { x: w * 0.3, y: h * 0.76, w: w * 0.4, h: h * 0.13 }
  return <g>
    <rect width={w} height={h} fill={dark ? '#13111b' : '#f3f1eb'} />
    <pattern id={grid} width={cell} height={cell} patternUnits="userSpaceOnUse" patternTransform={`translate(${cx + v.ground * w} ${cy})`}>
      <circle cx={cell / 2} cy={cell / 2} r={Math.max(0.35, cell * 0.045)} fill={ink} opacity={dark ? 0.2 : 0.22} />
    </pattern>
    <rect width={w} height={h} fill={`url(#${grid})`} />
    {c.split ? <>
      <Subject a={a} v={{ ...v, changed: false, apart: Math.max(v.apart, 0.5) }} cx={cx} cy={cy} k={k} />
      <Subject a={a} v={v} cx={w - cx} cy={cy} k={k} joined />
      <line x1={w / 2} x2={w / 2} y2={h} stroke={ink} strokeWidth="0.5" opacity="0.5" />
    </> : <Subject a={a} v={v} cx={cx} cy={cy} k={k} />}
    {/* Guides: thirds, the title-safe area, and for a vertical film the top and bottom fifth to keep clear. */}
    <g stroke={ink} fill="none" strokeWidth="0.35" opacity={dark ? 0.26 : 0.3}>
      {[1, 2].map((i) => <line key={'v' + i} x1={(w * i) / 3} x2={(w * i) / 3} y2={h} strokeDasharray="1.6 2.2" />)}
      {[1, 2].map((i) => <line key={'h' + i} y1={(h * i) / 3} y2={(h * i) / 3} x2={w} strokeDasharray="1.6 2.2" />)}
      <rect x={w * 0.05} y={h * 0.05} width={w * 0.9} height={h * 0.9} rx="1.5" />
    </g>
    {a.format === '9:16' && [0, 0.8].map((y) => <rect key={y} y={h * y} width={w} height={h * 0.2} fill={ink} opacity="0.09" />)}
    {/* Where the plan puts the subject. */}
    <g stroke={shot.beat === 4 ? ink : dark ? '#ffc58a' : '#5135db'} strokeWidth="0.5" opacity="0.9">
      <line x1={c.x * w - 3} x2={c.x * w + 3} y1={c.y * h} y2={c.y * h} />
      <line x1={c.x * w} x2={c.x * w} y1={c.y * h - 3} y2={c.y * h + 3} />
    </g>
    {title && <g>
      <rect x={title.x} y={title.y} width={title.w} height={title.h} rx="2" fill="none" stroke={ink} strokeWidth="0.5" strokeDasharray="2 1.6" opacity="0.7" />
      <text x={title.x + title.w / 2} y={title.y + title.h / 2} textAnchor="middle" dominantBaseline="central" fontSize={text} fill={ink} opacity="0.75" style={{ letterSpacing: '0.12em' }}>TITLE</text>
    </g>}
  </g>
}

/** The picture at a frame, in the film's frame shape, with what the camera is doing written on it. */
export function Viewfinder({ a, frame, playing, onToggle }: { a: Animatic; frame: number; playing: boolean; onToggle(): void }) {
  const id = useId().replace(/:/g, '')
  const v = viewAt(a, frame)
  if (!v) return null
  const shot = a.shots[v.shot]
  const [w, h] = a.format === '16:9' ? [177.78, 100] : a.format === '9:16' ? [100, 177.78] : [100, 100]
  const out = v.mix ? viewAt(a, v.mix.frame) : null
  const Icon = MOVE_ICON[shot.move.kind]
  const chip = 'pointer-events-none absolute flex items-center gap-1 rounded-md bg-raised/90 px-1.5 py-0.5 text-[11px] leading-4 font-medium text-ink shadow-sm ring-1 ring-line'
  // How the shot begins is named while it happens: for the length of a fade or a dissolve, or half a second after a cut.
  const cutting = v.frame - shot.from < Math.max(shot.cut.frames, Math.round(a.fps / 2))
  // A wide picture carries its labels in its own corners, like a monitor; a narrow one keeps them beside it.
  const inside = a.format === '16:9'
  const labels = <>
    <span className={cn(chip, 'top-2 left-2 text-ink-2')}>Planning preview</span>
    <span className={cn(chip, 'top-2 right-2')} data-move><Icon className="size-3 text-ink-2" />{shot.move.label}</span>
    <span className={cn(chip, 'bottom-2 left-2')} data-framing>{shot.composition.label}{cutting && <span className="text-ink-2">· {shot.cut.label}</span>}</span>
    {a.silent ? <span className={cn(chip, 'right-2 bottom-2 text-ink-2')}><VolumeX className="size-3" />Silent</span>
      : v.cue && <span className={cn(chip, 'right-2 bottom-2')} data-cue><Volume2 className="size-3" />{v.cue.label}</span>}
  </>
  return <div className="relative flex h-[200px] shrink-0 items-center justify-center overflow-hidden rounded-xl border border-line bg-active/60 p-2" data-viewfinder
    data-shot={v.shot + 1} data-frame={v.frame} data-playing={playing ? 'yes' : 'no'}>
    <div className="relative h-full max-w-full" style={{ aspectRatio: `${w} / ${h}` }}>
      <svg viewBox={`0 0 ${w} ${h}`} className="block size-full cursor-pointer rounded-md shadow-sm ring-1 ring-black/15"
        role="img" aria-label={`Planning preview, shot ${v.shot + 1}, ${shot.name}: ${shot.composition.label}, ${shot.move.label}`} onClick={onToggle}>
        <Shot a={a} v={v} shot={shot} w={w} h={h} grid={id + 'in'} />
        {out && v.mix && <g opacity={v.mix.left}><Shot a={a} v={out} shot={a.shots[out.shot]} w={w} h={h} grid={id + 'out'} /></g>}
        {/* A fade up starts on black; here it stops just short of it, so the framing under the fade can still be read. */}
        {v.black > 0 && <rect width={w} height={h} fill="#000" opacity={v.black * 0.9} />}
      </svg>
      {inside && labels}
    </div>
    {!inside && labels}
  </div>
}

/**
 * The film's length as a lane to seek in: the cuts, each sound cue on its frame, the tail's decay,
 * and the playhead. Drag or click to seek; the arrow keys step a frame (with Shift a second),
 * Page Up and Page Down move by shot, Home and End go to the ends, Space plays and pauses.
 */
export function TimeLane({ a, frame, accent, onSeek, onToggle }: { a: Animatic; frame: number; accent: string; onSeek(frame: number): void; onToggle(): void }) {
  const track = useRef<HTMLDivElement>(null)
  const last = Math.max(1, a.frames - 1)
  const at = (f: number): string => `${(f / last) * 100}%`
  const seekTo = (e: PointerEvent): void => {
    const box = track.current?.getBoundingClientRect()
    if (box && box.width > 0) onSeek(Math.round(((e.clientX - box.left) / box.width) * last))
  }
  const key = (e: KeyboardEvent): void => {
    if (e.key === ' ') {
      e.preventDefault()
      return onToggle()
    }
    const to = seekKey(a, frame, e.key, e.shiftKey)
    if (to === null) return
    e.preventDefault()
    onSeek(to)
  }
  const i = a.shots.findIndex((s) => frame >= s.from && frame < s.to)
  return <div role="slider" tabIndex={0} aria-label="Seek in the preview" aria-valuemin={0} aria-valuemax={last} aria-valuenow={frame}
    aria-valuetext={`${timecode(frame, a.fps)}, shot ${i + 1} of ${a.shots.length}`} data-lane
    className="relative h-6 cursor-pointer touch-none rounded-md bg-active outline-offset-2 select-none focus-visible:outline-2 focus-visible:outline-ink-2"
    onPointerDown={(e) => {
      // Capture keeps a drag going when the pointer leaves the lane; a pointer that cannot be captured still seeks.
      try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* no such pointer */ }
      seekTo(e)
    }}
    onPointerMove={(e) => { if (e.buttons & 1) seekTo(e) }}
    onKeyDown={key}>
    {/* The frames run on a track set in from both ends, so the first and last marks are whole. */}
    <div ref={track} className="absolute inset-x-2 inset-y-0">
    {a.shots.slice(1).map((s) => <span key={s.from} aria-hidden className="absolute inset-y-1 w-px bg-ink-2/35" style={{ left: at(s.from) }} />)}
    {a.cues.map((c) => c.kind === 'tail' ? <span key={c.frame} aria-hidden data-cue-mark={c.kind} title={`${c.label}: ${timecode(c.frame, a.fps)} to ${timecode(c.to ?? a.frames, a.fps)}`}
      className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full" style={{ left: at(c.frame), right: -4, background: `linear-gradient(90deg, ${accent}, transparent)` }} />
      : <span key={c.frame} aria-hidden data-cue-mark={c.kind} title={`${c.label} at ${timecode(c.frame, a.fps)}`}
        className={cn('absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full', c.kind === 'hit' ? 'size-2.5' : 'size-1.5')} style={{ left: at(c.frame), background: accent }} />)}
    <span aria-hidden className="absolute inset-y-0 w-0.5 -translate-x-1/2 rounded-full bg-ink" style={{ left: at(frame) }}>
      <span className="absolute -top-0.5 left-1/2 size-2 -translate-x-1/2 rounded-full bg-ink" />
    </span>
    </div>
  </div>
}
