// The sheets of an xlsx file, read without a library: a zip of XML parts. Values only, dates as 2025-03-01.
import zlib from 'node:zlib'

/** The parts of a zip file by name. Only what was packed plainly or deflated; nothing larger than `max` once open. */
export function unzip(b: Buffer, want: (name: string) => boolean, max = 120e6): Map<string, Buffer> {
  const out = new Map<string, Buffer>()
  let end = b.length - 22
  while (end >= 0 && b.readUInt32LE(end) !== 0x06054b50) end--
  if (end < 0) throw new Error('it is not a readable file')
  let p = b.readUInt32LE(end + 16)
  let room = max
  for (let i = b.readUInt16LE(end + 10); i > 0 && p + 46 <= b.length && b.readUInt32LE(p) === 0x02014b50; i--) {
    const how = b.readUInt16LE(p + 10)
    const size = b.readUInt32LE(p + 20)
    const full = b.readUInt32LE(p + 24)
    const [n, x, c] = [b.readUInt16LE(p + 28), b.readUInt16LE(p + 30), b.readUInt16LE(p + 32)]
    const at = b.readUInt32LE(p + 42)
    const name = b.toString('utf8', p + 46, p + 46 + n)
    p += 46 + n + x + c
    if (!want(name) || full > room) continue
    const from = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28)
    const data = b.subarray(from, from + size)
    if (how !== 0 && how !== 8) continue
    out.set(name, how === 8 ? zlib.inflateRawSync(data, { maxOutputLength: room }) : data)
    room -= full
  }
  return out
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const unent = (s: string): string => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (m, h?: string, d?: string, n?: string) => (h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(+d) : ENT[n!] ?? m))
const texts = (x: string): string => [...x.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<(?:\w+:)?t\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?t>)/g)].map((m) => unent(m[1] || '')).join('')

/** Days since 30 December 1899 as a date, with the time when there is one. */
export function serial(n: number): string {
  const d = new Date(Math.round((n - 25569) * 86400e3 / 1000) * 1000)
  const s = d.toISOString()
  return n % 1 ? s.slice(0, 16).replace('T', ' ') : s.slice(0, 10)
}

export interface Sheet { name: string; rows: unknown[][] }

export function readXlsx(b: Buffer, maxRows = 200_000): Sheet[] {
  const parts = unzip(b, (n) => /^xl\/(?:workbook\.xml|styles\.xml|sharedStrings\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/i.test(n))
  const part = (n: string): string => parts.get(n)?.toString('utf8') || ''
  const shared = [...part('xl/sharedStrings.xml').matchAll(/<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)].map((m) => texts(m[1] || ''))
  const styles = part('xl/styles.xml')
  const own = new Map([...styles.matchAll(/<(?:\w+:)?numFmt\b[^>]*?numFmtId="(\d+)"[^>]*?formatCode="([^"]*)"/g)].map((m) => [+m[1], unent(m[2])]))
  const xfs = /<(?:\w+:)?cellXfs\b[^>]*>([\s\S]*?)<\/(?:\w+:)?cellXfs>/.exec(styles)?.[1] || ''
  const isDate = [...xfs.matchAll(/<(?:\w+:)?xf\b[^>]*?numFmtId="(\d+)"/g)].map((m) => {
    const id = +m[1]
    const f = own.get(id)
    return f ? /[dmyh]/i.test(f.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')) && !/0/.test(f.replace(/\.0+/g, '')) : (id >= 14 && id <= 22) || (id >= 45 && id <= 47)
  })
  const rels = new Map([...part('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)].map((m) => [/\bId="([^"]*)"/.exec(m[0])?.[1] || '', (/\bTarget="([^"]*)"/.exec(m[0])?.[1] || '').replace(/^\/?(?:xl\/)?/, 'xl/')]))
  const out: Sheet[] = []
  for (const m of part('xl/workbook.xml').matchAll(/<(?:\w+:)?sheet\b[^>]*>/g)) {
    const name = unent(/\bname="([^"]*)"/.exec(m[0])?.[1] || '')
    const xml = part(rels.get(/\br:id="([^"]*)"/.exec(m[0])?.[1] || '') || '')
    if (!xml) continue
    const rows: unknown[][] = []
    for (const r of xml.matchAll(/<(?:\w+:)?row\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
      if (rows.length > maxRows) break
      const row: unknown[] = []
      for (const c of (r[1] || '').matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
        const ref = /\br="([A-Z]+)/.exec(c[1])?.[1]
        const col = ref ? [...ref].reduce((a, x) => a * 26 + x.charCodeAt(0) - 64, 0) - 1 : row.length
        if (col > 500) continue
        const type = /\bt="(\w+)"/.exec(c[1])?.[1]
        const v = /<(?:\w+:)?v\b[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/.exec(c[2] || '')?.[1]
        while (row.length < col) row.push(null)
        row[col] = type === 's' ? shared[Number(v)] ?? '' : type === 'inlineStr' ? texts(c[2] || '') : type === 'str' || type === 'e' ? unent(v || '') : type === 'b' ? v === '1' : v === undefined ? null : isDate[Number(/\bs="(\d+)"/.exec(c[1])?.[1] ?? -1)] ? serial(Number(v)) : Number(v)
      }
      rows.push(row)
    }
    out.push({ name, rows })
  }
  return out
}
