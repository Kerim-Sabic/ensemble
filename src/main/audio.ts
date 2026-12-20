// A window of a sound file the person approved, made ready for a model to hear: the real samples, never a
// description of them. WAV is read here directly; other formats go through ffmpeg when it is installed
// (run directly, the file protocol only, bounded output). Nothing is uploaded from here: the bytes go back to
// the tool that asked, and from there only to the model of the turn that was approved.
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { findTool } from './film-scan'

/** At most this much sound per call, as 16 kHz mono 16-bit WAV (about 1.9 MB a minute). */
export const LISTEN = { windowSeconds: 60, rate: 16000, passThroughBytes: 8 * 1024 * 1024 }

export class ListenError extends Error {}

export interface Heard {
  /** Base64 of the audio sent. */
  data: string
  mime: 'audio/wav' | 'audio/mpeg'
  from: number
  to: number
  /** The whole file's length in seconds, when it could be read. */
  duration: number | null
  /** What was done to it, in a few words for the agent ("16 kHz mono" or "as is"). */
  form: string
}

interface WavInfo {
  format: number
  channels: number
  rate: number
  bits: number
  align: number
  dataStart: number
  dataBytes: number
}

/** The format and where the samples are, from the chunk headers alone (a big file is never read whole). */
export function wavInfo(fd: number, size: number): WavInfo | null {
  const head = Buffer.alloc(12)
  if (fs.readSync(fd, head, 0, 12, 0) < 12 || head.toString('ascii', 0, 4) !== 'RIFF' || head.toString('ascii', 8, 12) !== 'WAVE') return null
  let at = 12
  let fmt: Omit<WavInfo, 'dataStart' | 'dataBytes'> | null = null
  const chunk = Buffer.alloc(8)
  for (let n = 0; n < 64 && at + 8 <= size; n++) {
    fs.readSync(fd, chunk, 0, 8, at)
    const id = chunk.toString('ascii', 0, 4)
    const len = chunk.readUInt32LE(4)
    if (id === 'fmt ') {
      if (len < 16 || at + 8 + len > size) return null
      const f = Buffer.alloc(Math.min(len, 40))
      fs.readSync(fd, f, 0, f.length, at + 8)
      let format = f.readUInt16LE(0)
      if (format === 0xfffe && f.length >= 26) format = f.readUInt16LE(24)
      fmt = { format, channels: f.readUInt16LE(2), rate: f.readUInt32LE(4), align: f.readUInt16LE(12), bits: f.readUInt16LE(14) }
    } else if (id === 'data' && fmt) {
      return { ...fmt, dataStart: at + 8, dataBytes: Math.min(len, size - at - 8) }
    }
    at += 8 + len + (len % 2)
  }
  return null
}

function sample(buf: Buffer, i: number, w: WavInfo): number {
  if (w.format === 3 && w.bits === 32) return buf.readFloatLE(i)
  if (w.format !== 1) throw new ListenError('This WAV file uses an encoding that cannot be read here. Save it as PCM WAV, or install ffmpeg.')
  if (w.bits === 16) return buf.readInt16LE(i) / 32768
  if (w.bits === 24) return buf.readIntLE(i, 3) / 8388608
  if (w.bits === 32) return buf.readInt32LE(i) / 2147483648
  if (w.bits === 8) return (buf.readUInt8(i) - 128) / 128
  throw new ListenError(`This WAV file has ${w.bits}-bit samples, which cannot be read here.`)
}

/** 16-bit mono WAV bytes from float samples. */
function wavBuffer(bytes: number, rate: number): Buffer {
  const out = Buffer.alloc(44 + bytes)
  out.write('RIFF', 0)
  out.writeUInt32LE(out.length - 8, 4)
  out.write('WAVEfmt ', 8)
  out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20)
  out.writeUInt16LE(1, 22)
  out.writeUInt32LE(rate, 24)
  out.writeUInt32LE(rate * 2, 28)
  out.writeUInt16LE(2, 32)
  out.writeUInt16LE(16, 34)
  out.write('data', 36)
  out.writeUInt32LE(bytes, 40)
  return out
}

export function wavBytes(samples: Float32Array, rate: number): Buffer {
  const out = wavBuffer(samples.length * 2, rate)
  for (let i = 0; i < samples.length; i++) out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), 44 + i * 2)
  return out
}

/** Stopped: the turn ended or the person pressed Stop. Nothing of the window is returned. */
export class ListenStopped extends ListenError {
  constructor() {
    super('Stopped.')
  }
}

const check = (signal?: AbortSignal): void => {
  if (signal?.aborted) throw new ListenStopped()
}

/** Lets the main process breathe between pieces of a long window, and notices a stop there. */
const breathe = (signal?: AbortSignal): Promise<void> => new Promise((resolve) => setImmediate(resolve)).then(() => check(signal))

/** Frames read and mixed per piece: about a second of CD-quality sound. */
const PIECE = 48000

async function wavWindow(file: string, from: number, to: number | undefined, signal?: AbortSignal): Promise<Heard> {
  const fd = await fs.promises.open(file, 'r')
  try {
    const size = (await fd.stat()).size
    const w = wavInfo(fd.fd, size)
    if (!w || !w.rate || !w.channels || !w.align) throw new ListenError('This file is not a readable WAV file.')
    if (w.channels > 32 || w.rate > 384000 || ![8, 16, 24, 32].includes(w.bits) || w.channels * w.bits !== w.align * 8 ||
        w.dataBytes % w.align || (w.format !== 1 && !(w.format === 3 && w.bits === 32))) {
      throw new ListenError('Unsupported WAV layout. Save it as a PCM WAV with one or two channels.')
    }
    const duration = w.dataBytes / w.align / w.rate
    const start = Math.min(Math.max(0, from), duration)
    const end = Math.min(duration, to === undefined ? start + LISTEN.windowSeconds : Math.max(start, to), start + LISTEN.windowSeconds)
    const first = Math.floor(start * w.rate)
    const frames = Math.max(0, Math.floor(end * w.rate) - first)
    const outLen = Math.floor((frames * LISTEN.rate) / w.rate)
    if (!outLen) throw new ListenError('There is no sound in this interval.')
    if (frames * w.align > 64 * 1024 * 1024 || frames * 4 > 64 * 1024 * 1024) {
      throw new ListenError('This WAV window is too large. Ask for a shorter interval.')
    }
    const bytesPer = w.bits / 8
    const mono = new Float32Array(frames)
    // Read and mixed a piece at a time, so a stop is noticed within a piece and nothing blocks for long.
    for (let done = 0; done < frames; done += PIECE) {
      check(signal)
      const n = Math.min(PIECE, frames - done)
      const raw = Buffer.alloc(n * w.align)
      const { bytesRead } = await fd.read(raw, 0, raw.length, w.dataStart + (first + done) * w.align)
      if (bytesRead !== raw.length) throw new ListenError('The WAV file changed while it was being read.')
      for (let f = 0; f < n; f++) {
        let sum = 0
        for (let ch = 0; ch < w.channels; ch++) sum += sample(raw, f * w.align + ch * bytesPer, w)
        mono[done + f] = sum / w.channels
      }
      await breathe(signal)
    }
    // Linear resampling to 16 kHz (a low-pass first would be finer; speech and most detail survive this).
    const out = new Float32Array(outLen)
    for (let i = 0; i < outLen; i++) {
      const x = (i * w.rate) / LISTEN.rate
      const a = Math.floor(x)
      const t = x - a
      out[i] = (mono[a] ?? 0) * (1 - t) + (mono[a + 1] ?? mono[a] ?? 0) * t
    }
    check(signal)
    return { data: wavBytes(out, LISTEN.rate).toString('base64'), mime: 'audio/wav', from: start, to: start + frames / w.rate, duration, form: w.rate === LISTEN.rate && w.channels === 1 ? 'as recorded' : `16 kHz mono (from ${w.rate / 1000} kHz, ${w.channels === 1 ? 'mono' : `${w.channels} channels`})` }
  } finally {
    await fd.close()
  }
}

/** Runs a tool directly with a bounded stdout. */
function capture(exe: string, args: string[], limit: number, signal?: AbortSignal): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new ListenStopped())
    const child = spawn(exe, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    const parts: Buffer[] = []
    let size = 0
    const stop = (): void => {
      if (child.exitCode === null) child.kill()
    }
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; stop() }, 60_000)
    signal?.addEventListener('abort', stop, { once: true })
    child.stdout.on('data', (b: Buffer) => {
      size += b.length
      if (size > limit) stop()
      else parts.push(b)
    })
    child.on('error', () => reject(new ListenError('The audio converter could not start.')))
    child.on('close', (code) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
      if (signal?.aborted) return reject(new ListenStopped())
      if (timedOut || size > limit || code !== 0) return reject(new ListenError('The converter did not return a complete audio window. Try a shorter interval or a WAV file.'))
      resolve(Buffer.concat(parts))
    })
  })
}

async function lengthOf(file: string, signal?: AbortSignal): Promise<number | null> {
  const probe = findTool('ffprobe')
  if (!probe) return null
  const out = await capture(probe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', '-protocol_whitelist', 'file', file], 4096, signal).catch(() => null)
  const n = out ? Number(out.toString('utf8').trim()) : NaN
  return Number.isFinite(n) && n > 0 ? n : null
}

/** When no decoder is installed, only pass through a bounded sequence of complete
 * MPEG Layer III frames. Duration comes from the frame headers, even for VBR.
 * Leave ID3 tags (which can include other pictures or personal metadata) behind. */
function shortMp3(bytes: Buffer): Heard {
  const invalid = new ListenError('Could not verify this MP3. Install ffmpeg or attach a PCM WAV.')
  let start = 0
  let end = bytes.length
  if (bytes.toString('latin1', 0, 3) === 'ID3') {
    if (end < 10 || bytes.subarray(6, 10).some(b => b >= 128)) throw invalid
    start = 10 + bytes.subarray(6, 10).reduce((size, b) => size * 128 + b, 0)
    if (bytes[3] === 4 && (bytes[5] & 16)) start += 10
  }
  if (end >= 128 && bytes.toString('latin1', end - 128, end - 125) === 'TAG') end -= 128
  let duration = 0
  for (let at = start; at < end;) {
    if (at + 4 > end || bytes[at] !== 255 || (bytes[at + 1] & 0xe6) !== 0xe2) throw invalid
    const version = (bytes[at + 1] >> 3) & 3
    const high = version === 3
    const kbps = (high ? [0,32,40,48,56,64,80,96,112,128,160,192,224,256,320] : [0,8,16,24,32,40,48,56,64,80,96,112,128,144,160])[bytes[at + 2] >> 4]
    const rate = [44100,48000,32000][(bytes[at + 2] >> 2) & 3] / (high ? 1 : version === 2 ? 2 : 4)
    if (version === 1 || !kbps || !rate) throw invalid
    at += Math.floor((high ? 144000 : 72000) * kbps / rate) + ((bytes[at + 2] >> 1) & 1)
    if (at > end) throw invalid
    duration += (high ? 1152 : 576) / rate
    if (duration > LISTEN.windowSeconds) throw new ListenError('This MP3 exceeds a minute. Install ffmpeg for windows or attach a WAV.')
  }
  if (!duration) throw invalid
  return { data: bytes.subarray(start, end).toString('base64'), mime: 'audio/mpeg', from: 0, to: duration, duration, form: 'original MP3 audio' }
}

/**
 * The real sound of an approved file, from `from` for at most LISTEN.windowSeconds. Throws ListenError, in plain
 * words with what the person can do, when it cannot be read; it never returns anything but the file's own samples.
 */
export async function listenWindow(file: string, from = 0, to?: number, o: { ffmpeg?: string | null; signal?: AbortSignal } = {}): Promise<Heard> {
  check(o.signal)
  if (!Number.isFinite(from) || from < 0 || (to !== undefined && (!Number.isFinite(to) || to <= from))) {
    throw new ListenError('Use a nonnegative start time and an end time after it.')
  }
  const st = fs.statSync(file)
  if (!st.isFile()) throw new ListenError('That is not a file.')
  if (/\.wav$/i.test(file)) {
    const fd = fs.openSync(file, 'r')
    const isWav = (() => {
      try {
        return !!wavInfo(fd, st.size)
      } finally {
        fs.closeSync(fd)
      }
    })()
    if (isWav) return wavWindow(file, from, to, o.signal)
  }
  const ffmpeg = o.ffmpeg === undefined ? findTool('ffmpeg') : o.ffmpeg
  const start = Math.max(0, from)
  const span = Math.min(LISTEN.windowSeconds, to === undefined ? LISTEN.windowSeconds : Math.max(0, to - start))
  if (ffmpeg) {
    // A WAV written to a pipe has unknown chunk lengths and may contain metadata.
    // Build the header here from the exact number of decoded samples instead.
    const pcm = await capture(ffmpeg, ['-nostdin', '-v', 'error', '-xerror', '-protocol_whitelist', 'file', '-ss', String(start), '-i', file, '-t', String(span), '-vn', '-ac', '1', '-ar', String(LISTEN.rate), '-f', 's16le', 'pipe:1'],
      2 * Math.ceil(span * LISTEN.rate), o.signal)
    if (!pcm.length || pcm.length % 2) throw new ListenError('There is no sound at that point of the file.')
    const bytes = wavBuffer(pcm.length, LISTEN.rate)
    pcm.copy(bytes, 44)
    const duration = await lengthOf(file, o.signal)
    check(o.signal)
    const seconds = (bytes.length - 44) / (LISTEN.rate * 2)
    return { data: bytes.toString('base64'), mime: 'audio/wav', from: start, to: start + seconds, duration, form: '16 kHz mono, converted with ffmpeg' }
  }
  // Without ffmpeg an MP3 can still go as it is, whole, when it is small; anything else needs ffmpeg.
  if (/\.mp3$/i.test(file) && st.size <= LISTEN.passThroughBytes && start === 0 && to === undefined) {
    const bytes = await fs.promises.readFile(file, { signal: o.signal })
    check(o.signal)
    if (bytes.length === st.size) return shortMp3(bytes)
  }
  throw new ListenError(`${path.extname(file).slice(1).toUpperCase() || 'This'} sound needs ffmpeg to be converted, and it is not installed. Install ffmpeg, or attach the sound as WAV${/\.mp3$/i.test(file) ? ' (or a shorter MP3 without a window)' : ''}.`)
}
