// Measures a local video file with the computer's own FFmpeg: where the cuts are, black frames
// (single-frame flashes included), freezes, silence, the sound's peak and integrated loudness, the
// length, frame rate and the size as it is displayed (rotation applied). Measurements only: no score.
//
// Safety, fail closed:
// - a local, absolute path to an existing regular file of a known video type; no UNC or device
//   paths, no URLs, no playlists, no reserved names, and the real path is checked again;
// - ffprobe and ffmpeg are run directly (never through a shell), with only the `file` protocol;
// - every run is bounded in time and in output, and killed on cancel, on time-out and when the app exits.
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { FilmMoment, FilmScan, FilmScanResult } from '@shared/film-scan'
import type { MediaSpan } from '@shared/media-intervals'
import type { ClipTiming } from '@shared/review-estimate'

export interface ScanOptions {
  /** Paths to the tools; found on PATH (or ENSEMBLE_FFMPEG_DIR) when left out. */
  ffmpeg?: string | null
  ffprobe?: string | null
  /** The longest the analysis may run. Default: twice the length plus 30 s, between 30 s and 15 min. */
  timeoutMs?: number
  /** Moment rows kept; the rest are counted and said in a warning. */
  maxMoments?: number
}

/** Video types a scan accepts, by extension. */
export const FILM_TYPES = new Set(['.mp4', '.m4v', '.mov', '.mkv', '.webm', '.avi', '.mpg', '.mpeg', '.ts', '.mts', '.m2ts', '.wmv', '.flv', '.3gp', '.gif', '.ogv'])
export const MAX_MOMENTS = 200
/** The most text a tool may print before it is stopped: enough for hours of cues. */
const MAX_OUTPUT = 32 * 1024 * 1024
const PROBE_MS = 20_000
/** A black stretch this short is a flash frame, not a fade. */
const FLASH_S = 0.12
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i

/** Running children, so a quitting app never leaves one behind. */
const children = new Set<ChildProcess>()
let hooked = false
const hookExit = (): void => {
  if (hooked) return
  hooked = true
  process.once('exit', () => {
    for (const c of children) c.kill()
  })
}
/** How many FFmpeg processes scans have running now (for checks). */
export const runningScans = (): number => children.size

/** Why a path is refused, or null when it is a local video file this may read. */
export function refusePath(p: string): string | null {
  const s = String(p || '')
  if (!s.trim()) return 'No file was given.'
  if (/[\0\r\n]/.test(s)) return 'That is not a file path.'
  if (/^[a-z][a-z0-9+.-]+:\/\//i.test(s) || /^(file|https?|ftp|rtmp|rtsp|data|concat|subfile|pipe|tcp|udp):/i.test(s)) return 'Only files on this computer can be scanned, not addresses.'
  if (/^[\\/]{2}/.test(s)) return 'Network and device paths cannot be scanned. Copy the file to this computer first.'
  if (!path.isAbsolute(s) || (process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(s))) return 'Give the full path of the file, starting with its drive.'
  if (path.basename(s).split(/[\\/]/).some((part) => RESERVED.test(part)) || s.split(/[\\/]/).some((part) => RESERVED.test(part))) return 'That name is reserved by Windows and is not a file.'
  const ext = path.extname(s).toLowerCase()
  if (/\.(m3u8?|pls|xspf|asx|txt|ffconcat|sdp|cue)$/i.test(s)) return 'Playlists and lists of files cannot be scanned. Give one video file.'
  if (!FILM_TYPES.has(ext)) return `${ext || 'A file without an extension'} is not a video type this can scan.`
  return null
}

/** The path checked against the disk: it exists, is a regular non-empty file, and its real place is local too. */
function checkFile(p: string): string | { real: string } {
  const refused = refusePath(p)
  if (refused) return refused
  let st: fs.Stats
  let real: string
  try {
    real = fs.realpathSync.native(p)
    st = fs.statSync(real)
  } catch {
    return 'That file does not exist or cannot be read.'
  }
  // A link or junction can lead elsewhere: where it really is must pass as well.
  const again = refusePath(real)
  if (again) return again
  if (!st.isFile()) return 'That is not a file.'
  if (!st.size) return 'That file is empty.'
  return { real }
}

/** An executable on PATH (or in ENSEMBLE_FFMPEG_DIR), found without a shell. */
export function findTool(name: 'ffmpeg' | 'ffprobe'): string | null {
  const exe = process.platform === 'win32' ? `${name}.exe` : name
  const dirs = [process.env.ENSEMBLE_FFMPEG_DIR || '', ...(process.env.PATH || process.env.Path || '').split(path.delimiter)].filter(Boolean)
  for (const d of dirs) {
    const f = path.join(d.replace(/^"|"$/g, ''), exe)
    if (!path.isAbsolute(f) || /^[\\/]{2}/.test(f)) continue
    try {
      if (fs.statSync(f).isFile()) return f
    } catch {
      /* not here */
    }
  }
  return null
}

interface Run {
  code: number | null
  out: string
  timedOut: boolean
  cancelled: boolean
  clipped: boolean
}

/** Runs a tool directly, its output bounded, killed on time-out or cancel. `onLine` sees each line of stderr as it comes. */
function run(exe: string, args: string[], o: { signal: AbortSignal; timeoutMs: number; onLine?: (line: string) => void; stdout?: boolean }): Promise<Run> {
  return new Promise((resolve) => {
    if (o.signal.aborted) return resolve({ code: null, out: '', timedOut: false, cancelled: true, clipped: false })
    hookExit()
    const child = spawn(exe, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    children.add(child)
    let out = ''
    let size = 0
    let rest = ''
    let timedOut = false
    let cancelled = false
    let clipped = false
    const stop = (): void => {
      if (child.exitCode === null && !child.killed) child.kill()
    }
    const timer = setTimeout(() => {
      timedOut = true
      stop()
    }, o.timeoutMs)
    const abort = (): void => {
      cancelled = true
      stop()
    }
    o.signal.addEventListener('abort', abort, { once: true })
    const take = (chunk: Buffer, keep: boolean): void => {
      size += chunk.length
      if (size > MAX_OUTPUT) {
        clipped = true
        stop()
        return
      }
      const text = chunk.toString('utf8')
      if (keep) out += text
      if (o.onLine) {
        const lines = (rest + text).split(/\r?\n|\r/)
        rest = lines.pop() || ''
        for (const l of lines) o.onLine(l)
      }
    }
    child.stdout?.on('data', (c: Buffer) => take(c, !!o.stdout))
    child.stderr?.on('data', (c: Buffer) => take(c, !o.stdout))
    const end = (code: number | null): void => {
      clearTimeout(timer)
      o.signal.removeEventListener('abort', abort)
      children.delete(child)
      if (rest && o.onLine) o.onLine(rest)
      resolve({ code, out, timedOut, cancelled, clipped })
    }
    child.on('error', () => end(null))
    child.on('close', (code) => end(code))
  })
}

const num = (v: unknown): number | undefined => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : typeof v === 'number' ? v : NaN
  return Number.isFinite(n) ? n : undefined
}
const exactRate = (v: unknown): number => {
  const m = /^(\d+)(?:\/(\d+))?$/.exec(String(v || ''))
  if (!m) return 0
  const d = Number(m[2] || 1)
  const fps = Number(m[1]) / d
  return Number.isFinite(fps) ? fps : 0
}
const round = (x: number): number => Math.round(x * 1000) / 1000
const rate = (v: unknown): number => round(exactRate(v))

interface Probe {
  duration: number
  width: number
  height: number
  fps: number
  hasAudio: boolean
  hasVideo: boolean
  rotation: number
}

/** What ffprobe says about the file: length, the first video stream as displayed, whether there is sound. */
export function readProbe(json: string): Probe | null {
  let o: { format?: { duration?: unknown }; streams?: Record<string, unknown>[] }
  try {
    o = JSON.parse(json)
  } catch {
    return null
  }
  const streams = Array.isArray(o.streams) ? o.streams : []
  const v = streams.find((s) => s.codec_type === 'video' && !(s.disposition as { attached_pic?: number } | undefined)?.attached_pic)
  const a = streams.find((s) => s.codec_type === 'audio')
  const side = Array.isArray(v?.side_data_list) ? (v!.side_data_list as { rotation?: unknown }[]) : []
  const rotation = num(side.find((d) => d.rotation !== undefined)?.rotation) ?? num((v?.tags as { rotate?: unknown } | undefined)?.rotate) ?? 0
  const quarter = Math.abs(Math.round(rotation / 90)) % 2 === 1
  const w = num(v?.width) || 0
  const h = num(v?.height) || 0
  const duration = num(o.format?.duration) ?? num(v?.duration) ?? num(a?.duration) ?? 0
  return { duration: micros(duration), width: quarter ? h : w, height: quarter ? w : h, fps: rate(v?.avg_frame_rate) || rate(v?.r_frame_rate), hasAudio: !!a, hasVideo: !!v, rotation }
}

export interface TimelineFacts extends ClipTiming {
  /** Local only. Never serialize the packet index into a chat or checkpoint. */
  presentation?: MediaSpan[]
  pictureTimingUncertain?: true
}

const micros = (t: number) => Math.round(t * 1e6) / 1e6
export const MAX_VIDEO_PACKETS = 32768

/** Packet order can differ from display order. Only a complete source index can
 * establish how long a picture was held. Never use the next returned label for this. */
export function presentationIntervals(json: string, facts: ClipTiming): MediaSpan[] | undefined {
  let rows: { pts_time?: unknown; duration_time?: unknown }[]
  try {
    rows = JSON.parse(json).packets
  } catch {
    return
  }
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_VIDEO_PACKETS || (facts.frames && rows.length !== facts.frames)) return
  const packets: { at: number; length?: number }[] = []
  for (const row of rows) {
    const at = num(row?.pts_time)
    if (at === undefined || at < 0 || at >= 86400) return
    packets.push({ at: micros(at), length: num(row.duration_time) })
  }
  packets.sort((a, b) => a.at - b.at)
  const first = packets[0].at
  if (facts.videoStart !== undefined && Math.abs(first - facts.videoStart) > 0.001) return
  const last = packets[packets.length - 1]
  const packetEnd = last.length && last.length > 0 ? micros(last.at + last.length) : undefined
  // Header-only lengths are rounded to milliseconds. Prefer the last packet's
  // precise end when it agrees, and reject an unexplained short read.
  if (!facts.frames && facts.videoEnd && packetEnd && Math.abs(facts.videoEnd - packetEnd) > 0.001) return
  const end = packetEnd && (!facts.videoEnd || Math.abs(facts.videoEnd - packetEnd) <= 0.001) ? packetEnd : facts.videoEnd
  if (!end || end <= last.at || end > 86400 || end > facts.duration + 0.001) return
  const spans: MediaSpan[] = []
  for (const [i, { at }] of packets.entries()) {
    const next = packets[i + 1]?.at ?? end
    if (next <= at) return
    spans.push([at, next])
  }
  return spans
}

/** Optional, local planning metadata only. No frame extraction or transfer. Preserve different track ends. */
export function timelineFacts(json: string, audioTail?: number): TimelineFacts | undefined {
  const probe = readProbe(json)
  if (!probe?.hasVideo || !probe.duration || probe.duration < 0) return
  const streams: Record<string, unknown>[] = JSON.parse(json).streams
  const video = streams.find(s => s.codec_type === 'video' && !(s.disposition as { attached_pic?: number })?.attached_pic)
  const audio = streams.find(s => s.codec_type === 'audio')
  const end = (s?: Record<string, unknown>) => {
    const duration = num(s?.duration)
    return duration && duration > 0 ? micros(duration + (num(s?.start_time) ?? 0)) : undefined
  }
  const frames = num(video?.nb_frames)
  const start = (s?: Record<string, unknown>) => {
    const at = num(s?.start_time)
    return at !== undefined && at >= 0 && at < 86400 ? micros(at) : undefined
  }
  const videoStart = start(video)
  const audioStart = start(audio)
  const videoEnd = end(video)
  // A long constant-rate source can exceed the packet budget. Keep its exact
  // grid only when both rates, frame count and track length agree. Individual
  // labels still have to land on that grid. Fractional rates must not drift.
  const average = exactRate(video?.avg_frame_rate)
  const constant = average > 0 && average === exactRate(video?.r_frame_rate) &&
    frames && frames > 0 && Number.isSafeInteger(frames) && videoEnd !== undefined && videoStart !== undefined &&
    Math.abs(frames / average - (videoEnd - videoStart)) <= 0.001
  // Where the sound really ends, when the last packets were read to the end of the stream (audioTailEnd): an AAC
  // stream's header length can count encoder priming that is never played. Otherwise the header, as before.
  const measured = audio && Number.isFinite(audioTail) && audioTail !== undefined && audioTail > (audioStart ?? 0) ? micros(audioTail) : undefined
  const audioEnd = measured ?? end(audio)
  // The container's own length is the longest stream's header length, priming included: with the sound measured, the
  // recording runs to its last picture or its last sound, whichever is later.
  const longest = measured !== undefined ? (videoEnd ?? probe.duration) : probe.duration
  return {
    duration: Math.max(longest, videoEnd ?? 0, audioEnd ?? 0),
    fps: constant ? average : probe.fps, frames: frames && frames > 0 && Number.isSafeInteger(frames) ? frames : undefined,
    videoStart, audioStart, videoEnd, audioEnd, hasAudio: probe.hasAudio,
    ...(!constant ? { pictureTimingUncertain: true } : {}),
  }
}

/** How many audio packets the tail read may return. Reaching this many means it did not reach the end, so it is not used. */
export const TAIL_PACKETS = 512
/** The tail read starts this long before the header's audio end (ffprobe seeks to a packet at or before it). */
export const TAIL_SECONDS = 4

/**
 * The end of the last audio packet, from a bounded read of the stream's tail (`-select_streams a:0 -read_intervals`):
 * its presentation time plus its duration, in the stream's own time base. Used only as proof of where playable sound
 * ends: the read must have finished at the end of the stream (fewer packets than asked for), the last packet must have
 * a time and a duration, and the end must be no later than the header allows (plus a few seconds' slack for a header
 * that is short) and after where the read started. Anything else, including an empty, failed or cut-off read, gives
 * undefined, and the header stands. Priming is never subtracted: packet times already place it before 0.
 */
export function audioTailEnd(json: string, o: { from: number; header?: number; max?: number }): number | undefined {
  let parsed: {
    streams?: { time_base?: unknown; sample_rate?: unknown }[]
    packets?: { pts?: unknown; duration?: unknown; side_data_list?: { discard_padding?: unknown }[] }[]
  }
  try {
    parsed = JSON.parse(json)
  } catch {
    return
  }
  if (!parsed || !Array.isArray(parsed.streams)) return
  const tb = /^(\d+)\/(\d+)$/.exec(String(parsed.streams?.[0]?.time_base ?? ''))
  if (!tb || !Number(tb[1]) || !Number(tb[2])) return
  const unit = Number(tb[1]) / Number(tb[2])
  const rate = num(parsed.streams?.[0]?.sample_rate)
  const packets = Array.isArray(parsed.packets) ? parsed.packets : []
  if (!packets.length || packets.length >= (o.max ?? TAIL_PACKETS)) return
  let last: number | undefined
  for (const p of packets) {
    if (!p || typeof p !== 'object') return
    const pts = num(p.pts)
    const duration = num(p.duration)
    // An unplaceable packet could be the real tail. Keep the header and its
    // unconfirmed interval instead of shortening the track to the previous packet.
    if (pts === undefined || duration === undefined || duration <= 0 || !Number.isSafeInteger(pts) ||
      !Number.isSafeInteger(duration) || !Number.isSafeInteger(pts + duration)) return
    // End padding is measured in samples, even when the container clock is different.
    let end = (pts + duration) * unit
    const side = p.side_data_list
    if (side !== undefined && !Array.isArray(side)) return
    const trim = side?.find(row => row?.discard_padding !== undefined)?.discard_padding
    if (trim !== undefined) {
      const samples = num(trim)
      if (samples === undefined || !Number.isSafeInteger(samples) || samples < 0) return
      if (samples > 0) {
        if (!rate || rate < 1 || samples / rate > duration * unit) return
        end -= samples / rate
      }
    }
    last = Math.max(last ?? -Infinity, end)
  }
  if (last === undefined || !Number.isFinite(last) || last <= 0) return
  // A read that ended before where it was asked to start did not reach the tail.
  if (last < o.from - 0.001) return
  if (o.header !== undefined && last > o.header + TAIL_SECONDS) return
  return Math.round(last * 1e6) / 1e6
}

export async function probeTimeline(file: string, signal: AbortSignal, withPresentation = false): Promise<TimelineFacts | undefined> {
  try {
    if (signal.aborted) return
    const checked = checkFile(file)
    if (typeof checked === 'string') return
    const exe = findTool('ffprobe')
    if (!exe) return
    const base = ['-v', 'error', '-protocol_whitelist', 'file', '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm', '-of', 'json']
    const result = await run(exe, [...base,
      '-show_entries', 'format=duration:stream=codec_type,avg_frame_rate,r_frame_rate,nb_frames,start_time,duration:stream_disposition=attached_pic',
      'file:' + checked.real], { stdout: true, signal, timeoutMs: 3500 })
    if (result.code !== 0 || result.cancelled || result.timedOut || result.clipped) return
    const header = timelineFacts(result.out)
    if (!header || signal.aborted) return header
    // Preserve the tail read even on a busy machine with a short preparation deadline.
    if (header.hasAudio && header.audioEnd !== undefined) {
      const from = Math.max(0, header.audioEnd - TAIL_SECONDS)
      const tail = await run(exe, [...base, '-select_streams', 'a:0', '-read_intervals', `${from.toFixed(3)}%+#${TAIL_PACKETS}`,
        '-show_entries', 'stream=time_base,sample_rate:packet=pts,duration:packet_side_data=discard_padding', 'file:' + checked.real], { stdout: true, signal, timeoutMs: 1500 })
      if (tail.code === 0 && !tail.cancelled && !tail.timedOut && !tail.clipped) {
        const measured = audioTailEnd(tail.out, { from, header: header.audioEnd })
        if (measured !== undefined && measured > (header.audioStart ?? 0)) {
          header.audioEnd = measured
          header.duration = Math.max(header.videoEnd ?? header.duration, measured)
        }
      }
    }
    // The estimate only needs the header and audio tail. A full review and
    // Studio additionally read bounded video timestamps, never image bytes.
    if (withPresentation && !signal.aborted) {
      if (!header.frames || header.frames <= MAX_VIDEO_PACKETS) {
        const index = await run(exe, [...base, '-select_streams', 'V:0', '-read_intervals', '%+#' + (MAX_VIDEO_PACKETS + 1),
          '-show_entries', 'packet=pts_time,duration_time', 'file:' + checked.real], { stdout: true, signal, timeoutMs: 2000 })
        if (index.code === 0 && !index.cancelled && !index.timedOut && !index.clipped) {
          header.presentation = presentationIntervals(index.out, header)
          // A contradictory source index overrules a regular-looking header.
          if (!header.presentation) header.pictureTimingUncertain = true
        }
      }
      if (header.presentation) {
        header.videoStart = header.presentation[0][0]
        header.videoEnd = header.presentation[header.presentation.length - 1][1]
        header.frames = header.presentation.length
        header.duration = Math.max(header.videoEnd, header.hasAudio ? header.audioEnd ?? header.duration : 0)
        delete header.pictureTimingUncertain
      }
    }
    return header
  } catch {
    // Missing or unsupported local probe. The connector can still supply its own metadata.
  }
}

/** What the analysis pass found, read line by line from FFmpeg's log. */
export interface Findings {
  cuts: number[]
  black: { at: number; end: number }[]
  freezes: { at: number; end?: number }[]
  silences: { at: number; end?: number }[]
  peakDb?: number
  truePeakDb?: number
  loudnessLufs?: number
  /** The furthest point in the film the log mentioned, for a partial result. */
  reached: number
}

export function newFindings(): Findings {
  return { cuts: [], black: [], freezes: [], silences: [], reached: 0 }
}

/** Reads one log line into the findings. */
export function readLine(line: string, f: Findings, inSummary: { on: boolean }): void {
  let m: RegExpExecArray | null
  if (/Parsed_showinfo/.test(line) && (m = /pts_time:\s*(-?[\d.]+)/.exec(line))) {
    const t = Number(m[1])
    if (t > 0.001) f.cuts.push(round(t))
    f.reached = Math.max(f.reached, t)
  } else if ((m = /black_start:\s*([\d.]+)\s+black_end:\s*([\d.]+)/.exec(line))) {
    f.black.push({ at: round(Number(m[1])), end: round(Number(m[2])) })
    f.reached = Math.max(f.reached, Number(m[2]))
  } else if ((m = /freezedetect\.freeze_start:\s*([\d.]+)/.exec(line))) {
    f.freezes.push({ at: round(Number(m[1])) })
  } else if ((m = /freezedetect\.freeze_end:\s*([\d.]+)/.exec(line))) {
    const open = [...f.freezes].reverse().find((x) => x.end === undefined)
    if (open) open.end = round(Number(m[1]))
    f.reached = Math.max(f.reached, Number(m[1]))
  } else if ((m = /silence_start:\s*(-?[\d.]+)/.exec(line))) {
    f.silences.push({ at: round(Math.max(0, Number(m[1]))) })
  } else if ((m = /silence_end:\s*([\d.]+)/.exec(line))) {
    const open = [...f.silences].reverse().find((x) => x.end === undefined)
    if (open) open.end = round(Number(m[1]))
    f.reached = Math.max(f.reached, Number(m[1]))
  } else if ((m = /max_volume:\s*(-?[\d.]+|-inf)\s*dB/.exec(line))) {
    f.peakDb = m[1] === '-inf' ? undefined : Number(m[1])
  } else if (/Summary:/.test(line)) {
    inSummary.on = true
  } else if (inSummary.on && (m = /^\s*I:\s*(-?[\d.]+)\s*LUFS/.exec(line))) {
    f.loudnessLufs = Number(m[1])
  } else if (inSummary.on && (m = /^\s*Peak:\s*(-?[\d.]+|-inf)\s*dBFS/.exec(line))) {
    f.truePeakDb = m[1] === '-inf' ? undefined : Number(m[1])
  } else if ((m = /\btime=(\d+):(\d+):([\d.]+)/.exec(line))) {
    f.reached = Math.max(f.reached, Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]))
  }
}

/** The findings as the shared scan: moments in time order, capped, with what was left out said. */
export function toScan(p: Probe, f: Findings, o: { maxMoments?: number; warnings?: string[]; partialAt?: number } = {}): FilmScan {
  const warnings = [...(o.warnings || [])]
  const end = o.partialAt ?? p.duration
  const moments: FilmMoment[] = [
    ...f.cuts.map((at) => ({ kind: 'cut' as const, at })),
    ...f.black.map((b) => ({ kind: 'black' as const, at: b.at, end: b.end })),
    ...f.freezes.map((x) => ({ kind: 'freeze' as const, at: x.at, end: x.end ?? round(end) })),
    ...f.silences.map((x) => ({ kind: 'silence' as const, at: x.at, end: x.end ?? round(end) })),
  ].sort((a, b) => a.at - b.at || a.kind.localeCompare(b.kind))
  const flashes = f.black.filter((b) => b.end - b.at <= FLASH_S && b.at > 0.001 && b.end < p.duration - 0.001)
  if (flashes.length) warnings.push(`${flashes.length} black flash ${flashes.length === 1 ? 'frame' : 'frames'} (${flashes.slice(0, 5).map((b) => `${b.at}s`).join(', ')}${flashes.length > 5 ? ', …' : ''}).`)
  const quick = f.cuts.filter((t, i) => i > 0 && t - f.cuts[i - 1] < 0.25)
  if (quick.length) warnings.push(`${quick.length} ${quick.length === 1 ? 'cut comes' : 'cuts come'} less than a quarter second after the one before.`)
  const cap = o.maxMoments ?? MAX_MOMENTS
  if (moments.length > cap) warnings.push(`${moments.length - cap} later moments were left out; the first ${cap} are listed.`)
  if (!p.hasAudio) warnings.push('There is no sound track.')
  if (p.hasAudio && f.loudnessLufs === undefined && o.partialAt === undefined) warnings.push('Integrated loudness could not be measured.')
  if (p.fps === 0) warnings.push('The frame rate is not stated in the file.')
  const peak = f.truePeakDb ?? f.peakDb
  return {
    duration: p.duration,
    width: p.width,
    height: p.height,
    fps: p.fps,
    hasAudio: p.hasAudio,
    ...(peak !== undefined ? { peakDb: peak } : {}),
    ...(f.loudnessLufs !== undefined && f.loudnessLufs > -70 ? { loudnessLufs: f.loudnessLufs } : {}),
    moments: moments.slice(0, cap),
    cuts: f.cuts.length,
    ...(o.partialAt !== undefined ? { partial: true } : {}),
    warnings,
  }
}

/**
 * Scans one local video file. Resolves with the measurements, or with a plain reason; never throws.
 * Cancelling stops FFmpeg at once and resolves with "Cancelled.".
 */
export async function scanFilm(filePath: string, signal: AbortSignal, opts: ScanOptions = {}): Promise<FilmScanResult> {
  try {
    if (signal.aborted) return { ok: false, error: 'Cancelled.' }
    const checked = checkFile(filePath)
    if (typeof checked === 'string') return { ok: false, error: checked }
    const ffprobe = opts.ffprobe === undefined ? findTool('ffprobe') : opts.ffprobe
    const ffmpeg = opts.ffmpeg === undefined ? findTool('ffmpeg') : opts.ffmpeg
    if (!ffprobe) return { ok: false, error: 'FFmpeg is not installed on this computer (ffprobe was not found). Install FFmpeg and add its bin folder to PATH, then scan again.' }
    // Only the file protocol: whatever the file says inside, nothing is fetched from anywhere else.
    const input = `file:${checked.real}`
    // A renamed playlist is still a playlist. Restrict demuxers for both passes.
    const local = ['-protocol_whitelist', 'file', '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpeg,mpegts,asf,flv,gif,ogg']
    const probed = await run(ffprobe, ['-v', 'error', ...local, '-print_format', 'json', '-show_format', '-show_streams', input], { signal, timeoutMs: PROBE_MS, stdout: true })
    if (probed.cancelled) return { ok: false, error: 'Cancelled.' }
    if (probed.timedOut) return { ok: false, error: 'Reading the file took too long; it may be damaged or on a slow drive.' }
    const p = probed.code === 0 ? readProbe(probed.out) : null
    if (!p || (!p.hasVideo && !p.hasAudio)) return { ok: false, error: 'This file could not be read as a video. It may be damaged or not a video at all.' }
    if (!p.hasVideo) return { ok: false, error: 'This file has sound but no picture.' }
    const warnings: string[] = []
    if (!p.duration) warnings.push('The file does not state its length.')
    if (!ffmpeg) return { ok: true, scan: toScan(p, newFindings(), { warnings: [...warnings, 'ffmpeg was not found, so cuts, black, freezes, silence and loudness were not measured.'], maxMoments: opts.maxMoments, partialAt: 0 }) }
    const timeoutMs = opts.timeoutMs ?? Math.min(15 * 60_000, Math.max(30_000, p.duration * 2000 + 30_000))
    const f = newFindings()
    const summary = { on: false }
    const args = ['-hide_banner', '-nostdin', '-nostats', ...local, '-i', input, '-map', '0:v:0', '-vf', "blackdetect=d=0.01:pix_th=0.10,freezedetect=n=-60dB:d=0.5,select='gt(scene,0.25)',showinfo"]
    if (p.hasAudio) args.push('-map', '0:a:0', '-af', 'silencedetect=n=-50dB:d=0.5,volumedetect,ebur128=peak=true:framelog=quiet')
    args.push('-f', 'null', '-')
    const analysed = await run(ffmpeg, args, { signal, timeoutMs, onLine: (l) => readLine(l, f, summary) })
    if (analysed.cancelled) return { ok: false, error: 'Cancelled.' }
    if (analysed.timedOut || analysed.clipped) {
      const at = round(Math.min(p.duration || f.reached, f.reached))
      warnings.push(analysed.timedOut ? `The analysis was stopped after ${timeoutMs < 10_000 ? (timeoutMs / 1000).toFixed(1) : Math.round(timeoutMs / 1000)} s; only the first ${at} s were measured.` : `FFmpeg printed too much and was stopped; only the first ${at} s were measured.`)
      return { ok: true, scan: toScan(p, f, { warnings, maxMoments: opts.maxMoments, partialAt: at }) }
    }
    if (analysed.code !== 0) return { ok: false, error: 'FFmpeg could not decode this file to the end. It may be damaged or use an unsupported format.' }
    return { ok: true, scan: toScan(p, f, { warnings, maxMoments: opts.maxMoments }) }
  } catch (e) {
    return { ok: false, error: `The scan failed: ${String((e as Error)?.message || e).slice(0, 200)}` }
  }
}
