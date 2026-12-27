// A copy of a PDF with one passage marked, for the window to show. The file on disk is never touched: the mark is added
// at the end of the copy the way any program adds a note (an incremental update), so nothing before it changes.
import { isDict, Name, PdfFile, Ref, type Val } from './pdf-file'
import { find, pagesOf, type Mark } from './pdf'

/** A value written back as it was read. Text stays as the file has it, locked or not. */
function put(v: Val): string {
  if (v === null || v === undefined) return 'null'
  if (v instanceof Ref) return `${v.n} ${v.g} R`
  if (v instanceof Name) return `/${[...Buffer.from(v.s, 'latin1')].map((c) => (c > 32 && c < 127 && !/[#%()/<>[\]{}]/.test(String.fromCharCode(c)) ? String.fromCharCode(c) : `#${c.toString(16).padStart(2, '0')}`)).join('')}`
  if (Buffer.isBuffer(v)) return `<${v.toString('hex')}>`
  if (Array.isArray(v)) return `[${v.map(put).join(' ')}]`
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(5)
  if (typeof v === 'boolean') return String(v)
  if (isDict(v)) return `<<${Object.entries(v).map(([k, x]) => `${put(new Name(k))} ${put(x)}`).join(' ')}>>`
  return 'null'
}

export interface Marked { bytes: Buffer; page: number; of: number; marked: boolean; /** How far down the page the passage begins, as the viewer counts. */ top?: number }

/** `seen`: where the words stand on a scanned page as it is looked at, in shares of it, corner by corner. */
export function mark(b: Buffer, page: number, words: string, seen?: number[][]): Marked {
  const f = new PdfFile(b), list = pagesOf(f), of = list.length
  const n = Math.min(Math.max(1, page), Math.max(1, of)), p = list[n - 1]
  const plain: Marked = { bytes: b, page: n, of, marked: false }
  const at = words.trim() ? (p && seen?.length ? onScan(seen, p.box, p.turn) : find(b, n, words)) : null
  if (!p?.ref || !at?.boxes.length) return plain
  const start = Number(/startxref\s+(\d+)\s*(?:%%EOF)?\s*$/.exec(b.subarray(-2048).toString('latin1'))?.[1])
  if (!(start > 0 && start < b.length)) return plain
  const r = (x: number): string => x.toFixed(2)
  const quads = at.boxes.map((q) => ('quad' in q ? q.quad as number[] : [q.x, q.y + q.h, q.x + q.w, q.y + q.h, q.x, q.y, q.x + q.w, q.y]).map(r).join(' ')).join(' ')
  const x0 = Math.min(...at.boxes.map((q) => q.x)), y0 = Math.min(...at.boxes.map((q) => q.y)), x1 = Math.max(...at.boxes.map((q) => q.x + q.w)), y1 = Math.max(...at.boxes.map((q) => q.y + q.h))
  const id = f.most() + 1
  const notes = f.get(p.page.Annots)
  const parts: string[] = ['\n'], where: [number, number, number][] = []
  let size = b.length + 1
  const add = (num: number, gen: number, body: string): void => { const s = `${num} ${gen} obj\n${body}\nendobj\n`; where.push([num, size, gen]); parts.push(s); size += s.length }
  add(id, 0, `<</Type/Annot/Subtype/Highlight/Rect[${r(x0)} ${r(y0)} ${r(x1)} ${r(y1)}]/QuadPoints[${quads}]/C[1 0.84 0.2]/CA 0.55/F 4/P ${p.ref.n} ${p.ref.g} R>>`)
  add(p.ref.n, p.ref.g, put({ ...p.page, Annots: [...(Array.isArray(notes) ? notes : []), new Ref(id, 0)] }))
  const top = ['Root', 'Info', 'ID', 'Encrypt'].filter((k) => f.trailer[k] !== undefined).map((k) => `/${k} ${put(f.trailer[k])}`).join(' ')
  where.sort((a, c) => a[0] - c[0])
  if (b.toString('latin1', start, start + 12).trimStart().startsWith('xref')) {
    const pad = (x: number, w: number): string => String(x).padStart(w, '0')
    parts.push(`xref\n${where.map(([num, off, gen]) => `${num} 1\n${pad(off, 10)} ${pad(gen, 5)} n\r\n`).join('')}trailer\n<</Size ${id + 1} /Prev ${start} ${top}>>\nstartxref\n${size}\n%%EOF\n`)
    return { bytes: Buffer.concat([b, Buffer.from(parts.join(''), 'latin1')]), page: n, of, marked: true, top: fromTop(at, y1) }
  }
  // The file lists its objects in a stream: so does what is added.
  where.push([id + 1, size, 0])
  const rows = Buffer.alloc(where.length * 7)
  where.forEach(([, off, gen], i) => { rows[i * 7] = 1; rows.writeUInt32BE(off, i * 7 + 1); rows.writeUInt16BE(gen, i * 7 + 5) })
  const head = `${id + 1} 0 obj\n<</Type/XRef/Size ${id + 2}/W[1 4 2]/Index[${where.map(([num]) => `${num} 1`).join(' ')}]/Prev ${start}/Length ${rows.length} ${top}>>\nstream\n`
  return { bytes: Buffer.concat([b, Buffer.from(parts.join('') + head, 'latin1'), rows, Buffer.from(`\nendstream\nendobj\nstartxref\n${size}\n%%EOF\n`, 'latin1')]), page: n, of, marked: true, top: fromTop(at, y1) }
}
/** From the page as it is seen to the page's own measure: its corner is at the bottom, and it may lie turned in the file. */
function onScan(seen: number[][], box: number[], turn: number): { boxes: (Mark & { quad: number[] })[]; box: number[] } {
  const x0 = Math.min(box[0], box[2]), y0 = Math.min(box[1], box[3]), w = Math.abs(box[2] - box[0]), h = Math.abs(box[3] - box[1]), t = ((turn % 360) + 360) % 360
  const at = (sx: number, sy: number): [number, number] => { const [u, v] = t === 90 ? [sy, 1 - sx] : t === 180 ? [1 - sx, 1 - sy] : t === 270 ? [1 - sy, sx] : [sx, sy]; return [x0 + u * w, y0 + (1 - v) * h] }
  return {
    box, boxes: seen.map((q) => {
      const c = [0, 2, 4, 6].map((i) => at(q[i], q[i + 1])), xs = c.map((p) => p[0]), ys = c.map((p) => p[1])
      return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), quad: [...c[0], ...c[1], ...c[3], ...c[2]] }
    }),
  }
}
const fromTop = (at: { box: number[] }, y: number): number => Math.max(0, Math.round(Math.max(at.box[1], at.box[3]) - y))
