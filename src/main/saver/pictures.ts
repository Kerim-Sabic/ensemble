// A picture costs by its size: a full-page shot of a site is about 5,000 tokens, more than the page's own text, and one
// design job looks at a dozen. A large one that the agent has just made itself is therefore given smaller at the first
// look; opened a second time it comes in full. A picture of the person's, or an older one, is never touched. No part of
// the app's window is needed for it: PNG is what browsers write, and it is read and written here.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { deflate, inflate } from 'node:zlib'

const [pack, unpack] = [promisify(deflate), promisify(inflate)]
/** From this many pixels on it is given smaller, and to about as many. Text of a page stays readable at two thirds. */
export const ROOMY = 1_600_000
/** Claude Code itself brings the longest side down to this. */
const EDGE = 2576
const MOST_BYTES = 30_000_000, MOST_PIXELS = 40_000_000
const HEAD = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const SUMS = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 })
const sum = (b: Buffer): number => { let c = 0xffffffff; for (const x of b) c = SUMS[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }

/** Width, height and bytes per pixel of a plain PNG (8 bit, not interlaced); null for anything else. */
export function pngSize(b: Buffer): { w: number; h: number; n: number } | null {
  if (b.length < 33 || !b.subarray(0, 8).equals(HEAD) || b.toString('latin1', 12, 16) !== 'IHDR') return null
  const n = ({ 0: 1, 2: 3, 6: 4 } as Record<number, number>)[b[25]]
  return b[24] === 8 && n && !b[28] ? { w: b.readUInt32BE(16), h: b.readUInt32BE(20), n } : null
}

/** The same picture at a part of its size, every new point the average of those it stands for; null when it cannot be read. */
export async function smaller(png: Buffer, part: number): Promise<Buffer | null> {
  const s = pngSize(png)
  if (!s) return null
  const { w, h, n } = s, row = w * n, data: Buffer[] = []
  for (let i = 8; i + 12 <= png.length; ) {
    const len = png.readUInt32BE(i), kind = png.toString('latin1', i + 4, i + 8)
    if (kind === 'IDAT') data.push(png.subarray(i + 8, i + 8 + len))
    // One colour stands for see-through: left as it is.
    if (kind === 'tRNS') return null
    i += len + 12
  }
  const raw = await unpack(Buffer.concat(data), { maxOutputLength: (row + 1) * h + 1024 })
  if (raw.length < (row + 1) * h) return null
  const W = Math.max(1, Math.round(w * part)), H = Math.max(1, Math.round(h * part)), out = Buffer.alloc((W * n + 1) * H)
  const to = Uint32Array.from({ length: w }, (_, x) => Math.min(W - 1, Math.floor((x * W) / w)))
  const add = new Float64Array(W * n), many = new Uint32Array(W)
  let before = Buffer.alloc(row), Y = 0, lines = 0
  const put = (): void => {
    const at = Y * (W * n + 1) + 1
    for (let x = 0; x < W; x++) for (let k = 0; k < n; k++) out[at + x * n + k] = Math.round(add[x * n + k] / (many[x] * lines || 1))
    add.fill(0)
    lines = 0
  }
  for (let x = 0; x < w; x++) many[to[x]]++
  for (let y = 0; y < h; y++) {
    const how = raw[y * (row + 1)], line = raw.subarray(y * (row + 1) + 1, (y + 1) * (row + 1))
    if (how === 1) for (let i = n; i < row; i++) line[i] += line[i - n]
    else if (how === 2) for (let i = 0; i < row; i++) line[i] += before[i]
    else if (how === 3) for (let i = 0; i < row; i++) line[i] += ((i < n ? 0 : line[i - n]) + before[i]) >> 1
    else if (how === 4) {
      for (let i = 0; i < row; i++) {
        const a = i < n ? 0 : line[i - n], b = before[i], c = i < n ? 0 : before[i - n], pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c)
        line[i] += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
    } else if (how) return null
    const now = Math.min(H - 1, Math.floor((y * H) / h))
    if (now !== Y) { put(); Y = now }
    for (let x = 0, i = 0; x < w; x++) { const o = to[x] * n; for (let k = 0; k < n; k++) add[o + k] += line[i++] }
    lines++
    before = line
  }
  put()
  const part_ = (kind: string, body: Buffer): Buffer => {
    const b = Buffer.alloc(body.length + 12)
    b.writeUInt32BE(body.length); b.write(kind, 4, 'latin1'); body.copy(b, 8)
    b.writeUInt32BE(sum(b.subarray(4, body.length + 8)), body.length + 8)
    return b
  }
  const head = Buffer.from(png.subarray(16, 29))
  head.writeUInt32BE(W); head.writeUInt32BE(H, 4)
  return Buffer.concat([HEAD, part_('IHDR', head), part_('IDAT', await pack(out, { level: 6 })), part_('IEND', Buffer.alloc(0))])
}

export class Pictures {
  private readonly shown = new Set<string>()
  /** `since`: when this agent's program began; only what was made after it is the agent's own. */
  constructor(private readonly folder: string, private readonly since = Date.now()) {}

  /** The smaller copy to look at instead, or null for the picture itself. */
  async instead(file: string): Promise<{ file: string; note: string } | null> {
    if (!/\.png$/i.test(file)) return null
    const st = await fs.promises.stat(file).catch(() => null)
    if (!st?.isFile() || st.mtimeMs < this.since || st.size > MOST_BYTES) return null
    const key = createHash('sha1').update(`${path.resolve(file).toLowerCase()}|${st.mtimeMs}|${st.size}`).digest('hex').slice(0, 16)
    if (this.shown.has(key)) return null
    const png = await fs.promises.readFile(file)
    const s = pngSize(png)
    if (!s || s.w * s.h > MOST_PIXELS || s.w * s.h * Math.min(1, EDGE / Math.max(s.w, s.h)) ** 2 <= ROOMY * 1.15) return null
    const part = Math.sqrt(ROOMY / (s.w * s.h))
    const less = await smaller(png, part)
    if (!less) return null
    const to = path.join(this.folder, `picture-${key}.png`)
    await fs.promises.mkdir(this.folder, { recursive: true })
    await fs.promises.writeFile(to, less)
    this.shown.add(key)
    return { file: to, note: `${path.basename(file)} (${s.w} x ${s.h}) is shown at ${Math.round(part * 100)} % of its size. Open it again for every detail.` }
  }
}
