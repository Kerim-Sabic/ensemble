// One conversation file into its packed form and back. Every byte is compared before anything else happens: the packed
// file is read again and must give the same sum. Works a little and rests a little, in a thread of its own (records-worker.ts).
import { createHash } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import os from 'node:os'
import zlib from 'node:zlib'
import { pipeline } from 'node:stream/promises'
import { createReadStream, createWriteStream } from 'node:fs'
import { Transform } from 'node:stream'

export interface PackedFile { bytes: number; sha: string; packed: number; /** Somebody went on with it in a program of their own. */ outside: boolean }
export type RecordJob =
  | { do: 'pack'; from: string; to: string }
  | { do: 'unpack'; from: string; to: string; sha: string; /** Put after it: what was written meanwhile. */ then?: string }
export type RecordAnswer = { ok: true; packed?: PackedFile } | { ok: false; code: string; message: string }

const BLOCK = 1024 * 1024
/** Reading, summing and packing keep about 1.7 cores busy. A quarter of the processor is the most this takes. */
const SHARE = Math.min(0.75, ((os.availableParallelism() * 0.25) / 1.7) * 0.8)

class Pace {
  private at = performance.now()
  async rest(): Promise<void> {
    const worked = performance.now() - this.at
    if (worked < 20) return
    await new Promise((r) => setTimeout(r, Math.min(500, worked * (1 / SHARE - 1))))
    this.at = performance.now()
  }
}

/** Passes everything on, sums it, and lets the computer breathe in between. */
function meter(pace: Pace, each?: (b: Buffer) => void): { through: Transform; end: () => { bytes: number; sha: string } } {
  const sum = createHash('sha256')
  let bytes = 0
  const through = new Transform({
    highWaterMark: BLOCK,
    transform(b: Buffer, _e, next) {
      sum.update(b)
      bytes += b.length
      each?.(b)
      void pace.rest().then(() => next(null, b))
    },
  })
  return { through, end: () => ({ bytes, sha: sum.digest('hex') }) }
}

const unzip = (): NodeJS.ReadWriteStream => zlib.createZstdDecompress({ params: { [zlib.constants.ZSTD_d_windowLogMax]: 27 } })
const nowhere = (): Transform => new Transform({ transform: (_b, _e, next) => next() })

/** Who wrote a line of a Claude record stands in it bare; quoted inside a text it has backslashes. */
const BY = Buffer.from('"entrypoint":"')
const APP = Buffer.from('sdk')

export async function packFile(from: string, to: string): Promise<PackedFile> {
  const pace = new Pace()
  let outside = false
  let tail: Buffer = Buffer.alloc(0)
  const look = (b: Buffer): void => {
    if (outside) return
    const all = tail.length ? Buffer.concat([tail, b]) : b
    for (let i = all.indexOf(BY); i >= 0; i = all.indexOf(BY, i + 1)) {
      if (i + BY.length + APP.length > all.length) break
      if (all.compare(APP, 0, APP.length, i + BY.length, i + BY.length + APP.length) !== 0) outside = true
    }
    tail = Buffer.from(all.subarray(Math.max(0, all.length - BY.length - APP.length + 1)))
  }
  const read = meter(pace, look)
  const c = zlib.constants
  // A picture stands twice in a record, about a megabyte apart: the long window finds the second one.
  const zip = zlib.createZstdCompress({ params: { [c.ZSTD_c_compressionLevel]: 3, [c.ZSTD_c_enableLongDistanceMatching]: 1, [c.ZSTD_c_windowLog]: 25, [c.ZSTD_c_checksumFlag]: 1 } })
  await pipeline(createReadStream(from, { highWaterMark: BLOCK }), read.through, zip, createWriteStream(to, { flags: 'wx', flush: true }))
  const was = read.end()
  const again = meter(pace)
  await pipeline(createReadStream(to, { highWaterMark: BLOCK / 4 }), unzip(), again.through, nowhere())
  if (again.end().sha !== was.sha) throw new Error('the packed file does not give back the same')
  return { ...was, packed: (await fsp.stat(to)).size, outside }
}

export async function unpackFile(from: string, to: string, sha: string, then?: string): Promise<void> {
  const pace = new Pace()
  const m = meter(pace)
  await fsp.rm(to, { force: true })
  await pipeline(createReadStream(from, { highWaterMark: BLOCK / 4 }), unzip(), m.through, createWriteStream(to, { flags: 'wx', flush: true }))
  if (m.end().sha !== sha) throw new Error('the packed file does not give back the same')
  if (then) await pipeline(createReadStream(then), createWriteStream(to, { flags: 'a', flush: true }))
}

export async function work(job: RecordJob): Promise<RecordAnswer> {
  try {
    if (job.do === 'pack') return { ok: true, packed: await packFile(job.from, job.to) }
    await unpackFile(job.from, job.to, job.sha, job.then)
    return { ok: true }
  } catch (e) {
    return { ok: false, code: (e as NodeJS.ErrnoException).code || '', message: (e as Error).message }
  }
}
