// Synthetic clips for the audiovisual benchmark, as bytes and back. A clip is a flat background with at most one
// coloured mark at a time and a few made sounds, written as AVI (8-bit run-length picture, 16-bit mono PCM) with
// nothing but Node: no encoder, no ffmpeg, no recorded material. The same timeline always gives the same bytes, and
// every frame stands alone, so a time in the key is exact. readClip is the way back, for the self-test and the
// reference viewers; it shares the container's layout with the writer and nothing else.

export const WIDTH = 320
export const HEIGHT = 180
export const FPS = 20
export const RATE = 16000
/** The words an answer may use for a mark: "<colour> <shape>". */
export const COLORS: Record<string, [number, number, number]> = { red: [220, 40, 40], green: [40, 170, 70], blue: [50, 90, 230], yellow: [240, 210, 40], white: [245, 245, 245] }
export const SHAPES = ['square', 'circle', 'triangle']
/** The words an answer may use for a sound, with its pitch in Hz (0 is noise). */
export const SOUNDS: Record<string, number> = { 'low tone': 330, 'high tone': 1320, noise: 0 }
const BACKGROUND = [28, 28, 32]

/** Something that is there from `at` for `for` seconds: a mark on the picture, a sound, or a caption line. */
export interface Timed {
  what: string
  at: number
  for: number
}

const u32 = (...v: number[]): Buffer => {
  const b = Buffer.alloc(v.length * 4)
  v.forEach((x, i) => b.writeUInt32LE(x >>> 0, i * 4))
  return b
}
const u16 = (...v: number[]): Buffer => {
  const b = Buffer.alloc(v.length * 2)
  v.forEach((x, i) => b.writeUInt16LE(x, i * 2))
  return b
}
const chunk = (id: string, ...data: Buffer[]): Buffer => {
  const body = Buffer.concat(data)
  return Buffer.concat([Buffer.from(id, 'latin1'), u32(body.length), body, Buffer.alloc(body.length & 1)])
}
const list = (id: 'RIFF' | 'LIST', type: string, ...data: Buffer[]): Buffer => chunk(id, Buffer.from(type, 'latin1'), ...data)

/** One whole picture, run-length coded bottom row first: the background, and the mark in the middle when there is one. */
function picture(mark: string): Buffer {
  const [color, shape] = mark.split(' ')
  const index = Object.keys(COLORS).indexOf(color) + 1
  if (mark && (!index || !SHAPES.includes(shape))) throw new Error(`Unknown mark "${mark}".`)
  const out: number[] = []
  const run = (n: number, c: number): void => {
    for (; n > 0; n -= 255) out.push(Math.min(n, 255), c)
  }
  const half = 44
  for (let y = HEIGHT - 1; y >= 0; y--) {
    const dy = y + 0.5 - HEIGHT / 2
    // Half the mark's width on this row: a square is as wide everywhere, a triangle grows from its tip downwards.
    const w = !mark || Math.abs(dy) >= half ? 0 : shape === 'square' ? half : shape === 'circle' ? Math.sqrt(half * half - dy * dy) : (dy + half) / 2
    const from = Math.round(WIDTH / 2 - w)
    const to = Math.round(WIDTH / 2 + w)
    run(from, 0)
    run(to - from, index)
    run(WIDTH - to, 0)
    out.push(0, 0)
  }
  out.push(0, 1)
  return Buffer.from(out)
}

/** The sounds as 16-bit samples: plain tones and noise from a fixed sequence, each with a 5 ms fade so nothing clicks. */
function samples(sounds: Timed[], seconds: number): Buffer {
  const total = Math.round(seconds * RATE)
  const out = Buffer.alloc(total * 2)
  let seed = 0x9e3779b9
  for (const s of sounds) {
    const hz = SOUNDS[s.what]
    if (hz === undefined) throw new Error(`Unknown sound "${s.what}".`)
    const from = Math.round(s.at * RATE)
    const n = Math.round(s.for * RATE)
    for (let i = 0; i < n && from + i < total; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const v = hz ? 0.5 * Math.sin((2 * Math.PI * hz * i) / RATE) : (seed / 2 ** 32 - 0.5) * 0.8
      out.writeInt16LE(Math.round(v * Math.min(1, (i + 1) / 80, (n - i) / 80) * 32767), (from + i) * 2)
    }
  }
  return out
}

/**
 * A clip as AVI bytes. `sounds` null leaves the sound stream out altogether; an empty list keeps a stream of silence.
 * Times are seconds; a mark is on screen for the frames whose middle falls inside its time.
 */
export function renderClip(marks: Timed[], sounds: Timed[] | null, seconds: number): Buffer {
  const frames = Math.round(seconds * FPS)
  const drawn = new Map<string, Buffer>()
  const audio = sounds && samples(sounds, seconds)
  const per = (RATE / FPS) * 2
  const movi: Buffer[] = []
  const index: Buffer[] = []
  let offset = 4
  let biggest = 0
  const add = (id: string, data: Buffer): void => {
    index.push(Buffer.from(id, 'latin1'), u32(0x10, offset, data.length))
    const c = chunk(id, data)
    movi.push(c)
    offset += c.length
    biggest = Math.max(biggest, data.length)
  }
  for (let i = 0; i < frames; i++) {
    const t = (i + 0.5) / FPS
    const mark = marks.find((m) => t >= m.at && t < m.at + m.for)?.what ?? ''
    if (!drawn.has(mark)) drawn.set(mark, picture(mark))
    add('00dc', drawn.get(mark)!)
    if (audio) add('01wb', audio.subarray(i * per, (i + 1) * per))
  }
  const palette = Buffer.alloc(1024)
  ;[BACKGROUND, ...Object.values(COLORS)].forEach(([r, g, b], i) => palette.set([b, g, r, 0], i * 4))
  const header = (kind: string, ...rest: number[]): Buffer => Buffer.concat([Buffer.from(kind, 'latin1'), u32(0), u16(0, 0), u32(0, ...rest)])
  const streams = [
    list('LIST', 'strl',
      chunk('strh', header('vidsmrle', 1, FPS, 0, frames, biggest, 0xffffffff, 0), u16(0, 0, WIDTH, HEIGHT)),
      chunk('strf', u32(40, WIDTH, HEIGHT), u16(1, 8), u32(1, WIDTH * HEIGHT, 0, 0, 256, 0), palette)),
  ]
  if (audio) streams.push(
    list('LIST', 'strl',
      chunk('strh', header('auds\0\0\0\0', 1, RATE, 0, audio.length / 2, per, 0xffffffff, 2), u16(0, 0, 0, 0)),
      chunk('strf', u16(1, 1), u32(RATE, RATE * 2), u16(2, 16))),
  )
  const main = chunk('avih', u32(1e6 / FPS, biggest * FPS + (audio ? RATE * 2 : 0), 0, 0x110, frames, 0, streams.length, biggest, WIDTH, HEIGHT, 0, 0, 0, 0))
  return list('RIFF', 'AVI ', list('LIST', 'hdrl', main, ...streams), list('LIST', 'movi', ...movi), chunk('idx1', ...index))
}

/** A clip cut off before its first picture: the header still describes a whole clip, and nothing in it can be played. */
export const headerOnly = (clip: Buffer): Buffer => clip.subarray(0, clip.indexOf('movi', 0, 'latin1') + 4)

export interface Clip {
  width: number
  height: number
  fps: number
  /** The coded pictures, one per frame. Equal bytes are an equal picture. */
  frames: Buffer[]
  /** The colour index of every pixel of one frame, top row first. */
  picture(i: number): Uint8Array
  /** [red, green, blue] of a colour index. */
  rgb(index: number): number[]
  rate: number
  /** The samples, or null when the clip has no sound stream. */
  sound: Int16Array | null
}

/** Reads a clip this benchmark wrote. Throws when it holds no picture that can be decoded. */
export function readClip(bytes: Buffer): Clip {
  if (bytes.length < 12 || bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'AVI ') throw new Error('This is not a clip of this benchmark.')
  const frames: Buffer[] = []
  const pcm: Buffer[] = []
  let width = 0
  let height = 0
  let fps = 0
  let rate = 0
  let palette: Buffer = Buffer.alloc(0)
  let stream = ''
  const walk = (from: number, to: number): void => {
    for (let p = from; p + 8 <= to; ) {
      const id = bytes.toString('latin1', p, p + 4)
      const size = bytes.readUInt32LE(p + 4)
      const body = p + 8
      const whole = body + size <= to
      if (id === 'LIST') walk(body + 4, Math.min(body + size, to))
      else if (!whole) break
      else if (id === 'strh') {
        stream = bytes.toString('latin1', body, body + 4)
        if (stream === 'vids') fps = bytes.readUInt32LE(body + 24) / bytes.readUInt32LE(body + 20)
      } else if (id === 'strf' && stream === 'vids') {
        width = bytes.readInt32LE(body + 4)
        height = bytes.readInt32LE(body + 8)
        palette = bytes.subarray(body + 40, body + size)
      } else if (id === 'strf' && stream === 'auds') rate = bytes.readUInt32LE(body + 4)
      else if (id === '00dc') frames.push(bytes.subarray(body, body + size))
      else if (id === '01wb') pcm.push(bytes.subarray(body, body + size))
      p = body + size + (size & 1)
    }
  }
  walk(12, bytes.length)
  if (!frames.length || !width || !height || !fps) throw new Error('No picture in this clip can be decoded.')
  const all = Buffer.concat(pcm)
  const sound = rate ? Int16Array.from({ length: all.length >> 1 }, (_, i) => all.readInt16LE(i * 2)) : null
  return {
    width,
    height,
    fps,
    frames,
    rate,
    sound,
    rgb: (i) => [palette[i * 4 + 2], palette[i * 4 + 1], palette[i * 4]],
    picture(i) {
      const data = frames[i]
      const out = new Uint8Array(width * height)
      let x = 0
      let y = height - 1
      for (let p = 0; p + 1 < data.length && y >= 0; p += 2) {
        const n = data[p]
        const v = data[p + 1]
        if (n) {
          out.fill(v, y * width + x, y * width + Math.min(width, x + n))
          x += n
        } else if (v === 0) {
          x = 0
          y--
        } else if (v === 1) break
        else throw new Error('A picture in this clip is coded in a way this reader does not take.')
      }
      return out
    },
  }
}
