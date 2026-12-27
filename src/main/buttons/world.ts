// What a button's files looked like the first time, and whether they still do. A script that meets a renamed column
// may go on and add up nothing; so the app looks for itself before it starts one, whatever the script checks.
import fs from 'node:fs'
import path from 'node:path'

export interface Shape {
  kind: 'missing' | 'empty' | 'table' | 'record' | 'folder' | 'file'
  /** Column names, keys, or the kinds of files in a folder. */
  names: string[]
  /** Between the columns. */
  mark?: string
}

const HEAD = 64 * 1024

const start = (file: string): string => {
  const fd = fs.openSync(file, 'r')
  try {
    const b = Buffer.alloc(HEAD)
    return b.subarray(0, fs.readSync(fd, b, 0, HEAD, 0)).toString('utf8').replace(/^\ufeff/, '')
  } finally {
    fs.closeSync(fd)
  }
}

export function shapeOf(at: string): Shape {
  let st: fs.Stats
  try {
    st = fs.statSync(at)
  } catch {
    return { kind: 'missing', names: [] }
  }
  if (st.isDirectory()) {
    const names = fs.readdirSync(at, { withFileTypes: true }).filter((d) => d.isFile() && !d.name.startsWith('.')).map((d) => path.extname(d.name).toLowerCase())
    return names.length ? { kind: 'folder', names: [...new Set(names)].sort() } : { kind: 'empty', names: [] }
  }
  if (!st.size) return { kind: 'empty', names: [] }
  const ext = path.extname(at).toLowerCase()
  if (ext === '.csv' || ext === '.tsv') {
    const lines = start(at).split(/\r?\n/).filter((l) => l.trim())
    if (lines.length < 2) return { kind: 'empty', names: [] }
    const mark = [',', ';', '\t', '|'].map((m) => [m, lines[0].split(m).length] as const).sort((a, b) => b[1] - a[1])[0][0]
    return { kind: 'table', mark, names: lines[0].split(mark).map((c) => c.trim().replace(/^"|"$/g, '')) }
  }
  if (ext === '.json' && st.size < 20_000_000) {
    try {
      const v = JSON.parse(fs.readFileSync(at, 'utf8').replace(/^\ufeff/, '')) as unknown
      if (Array.isArray(v) && !v.length) return { kind: 'empty', names: [] }
      // Only what every entry of a list has is part of its shape.
      const keys = Array.isArray(v) ? v.map((x) => (x && typeof x === 'object' ? Object.keys(x) : [])).reduce((a, b) => a.filter((k) => b.includes(k))) : []
      return { kind: 'record', names: keys }
    } catch {
      return { kind: 'file', names: ['.json, not readable'] }
    }
  }
  return { kind: 'file', names: [ext] }
}

/** One sentence on what is different in a way the saved steps were not made for, or null. More than before is fine. */
export function changed(name: string, was: Shape, is: Shape): string | null {
  if (is.kind === 'missing') return `${name} is not there.`
  if (was.kind === 'empty' || was.kind === 'missing') return null
  if (is.kind === 'empty') return `${name} is empty.`
  if (is.kind !== was.kind) return `${name} is of another kind than the first time.`
  if (was.kind === 'folder') return was.names.some((n) => is.names.includes(n)) ? null : `${name} holds ${is.names.join(', ')} files; the first time they were ${was.names.join(', ')}.`
  if (was.kind === 'file') return is.names[0] === was.names[0] ? null : `${name} is a ${is.names[0] || 'plain'} file; the first time it was ${was.names[0] || 'plain'}.`
  const gone = was.names.filter((n) => !is.names.includes(n))
  if (gone.length) {
    const fresh = is.names.filter((n) => !was.names.includes(n))
    return `${name} no longer has ${gone.slice(0, 4).map((n) => `“${n}”`).join(', ')}${fresh.length ? `; new in it: ${fresh.slice(0, 4).map((n) => `“${n}”`).join(', ')}` : ''}.`
  }
  return was.mark !== is.mark ? `${name} is written with “${is.mark}” between the columns, not “${was.mark}”.` : null
}
