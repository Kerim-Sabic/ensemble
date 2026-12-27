// A place in a document as a link: `Contracts/Lease.pdf#page=2`. find_code writes them, answers carry them, "Sources"
// counts them and the window opens the document there. The path is the one inside the chat's folder.

/** page: PDF. slide. sheet: with rows. part: a stretch under a heading (Word, notes, a mail). picture: a photo, a scan or a screenshot as a whole. */
export interface DocPlace {
  page?: number
  slide?: number
  part?: number
  picture?: number
  sheet?: string
  rows?: [number, number]
  /** A file attached to a mail; the rest of the place is in there. */
  file?: string
}

export const DOC_EXT = /\.(?:pdf|docx|docm|xlsx|xlsm|pptx|pptm|eml|md|markdown|txt|html?|csv|tsv)$/i
/** Read by the computer's own text recognition. Such a file is a document only where a link says so: `receipt.jpg#picture=1`. */
export const PICTURE_EXT = /\.(?:jpe?g|png|webp|bmp|tiff?|gif|heic|heif)$/i
/** Kinds that no other part of the window shows. */
export const PAPER_EXT = /\.(?:pdf|docx|docm|xlsx|xlsm|pptx|pptm|eml)$/i

const safe = (s: string): string => encodeURIComponent(s).replace(/[()'!*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
const open = (s: string): string => { try { return decodeURIComponent(s) } catch { return s } }
const count = (s: string | undefined): number | undefined => (s && /^\d{1,7}$/.test(s) ? Number(s) : undefined)

export function docHref(path: string, p: DocPlace): string {
  const bits = [p.file && `file=${safe(p.file)}`, p.page && `page=${p.page}`, p.slide && `slide=${p.slide}`, p.sheet && `sheet=${safe(p.sheet)}`, p.rows && `rows=${p.rows[0]}-${p.rows[1]}`, p.part && `part=${p.part}`, p.picture && 'picture=1'].filter(Boolean)
  return path.split('/').map(safe).join('/') + (bits.length ? `#${bits.join('&')}` : '')
}

export interface DocLink { key: string; path: string; name: string; place: DocPlace; /** The link names a place, as find_code writes it. */ exact: boolean }

/** A link read back, or null: another kind of link. The path is as written; whether it lies in the folder is for the one who opens it. */
export function docAt(href: unknown, pictures = false): DocLink | null {
  if (typeof href !== 'string' || href.length > 2000 || /^(?:https?|mailto|data|javascript|vault):/i.test(href)) return null
  const cut = href.indexOf('#')
  const path = open(cut < 0 ? href : href.slice(0, cut)).replace(/^file:\/\/\/?(?=[A-Za-z]:|\/)/i, '').replace(/\\/g, '/').replace(/^(?:\.\/)+/, '')
  if (/[\0-\x1f]/.test(path) || !(DOC_EXT.test(path) || (PICTURE_EXT.test(path) && (pictures || /[#&]picture=1(?:&|$)/.test(href))))) return null
  const said = new Map((cut < 0 ? '' : href.slice(cut + 1)).split('&').map((x) => { const i = x.indexOf('='); return [x.slice(0, i), open(x.slice(i + 1))] as const }))
  const rows = /^(\d{1,7})(?:-(\d{1,7}))?$/.exec(said.get('rows') || '')
  const place: DocPlace = {
    file: said.get('file')?.slice(0, 200) || undefined, page: count(said.get('page')), slide: count(said.get('slide')), sheet: said.get('sheet')?.slice(0, 100) || undefined,
    rows: rows ? [Number(rows[1]), Number(rows[2] || rows[1])] : undefined, part: count(said.get('part')), ...(PICTURE_EXT.test(path) ? { picture: 1 } : {}),
  }
  const exact = !!(place.page || place.slide || place.sheet || place.rows || place.part || place.picture)
  return { key: `doc:${path.toLowerCase()}#${keyOf(place)}`, path, name: path.slice(path.lastIndexOf('/') + 1), place, exact }
}
const keyOf = (p: DocPlace): string => [p.file?.toLowerCase(), p.page && `p${p.page}`, p.slide && `s${p.slide}`, p.sheet?.toLowerCase(), p.rows && `r${p.rows.join('-')}`, p.part && `t${p.part}`, p.picture && 'i'].filter(Boolean).join('|')

/** The place in words: "page 2", "Marketing, rows 2 to 6". */
export function placeWords(p: DocPlace): string {
  return [
    p.file, p.page && `page ${p.page}`, p.slide && `slide ${p.slide}`, p.sheet,
    p.rows && (p.rows[0] === p.rows[1] ? `row ${p.rows[0]}` : `rows ${p.rows[0]} to ${p.rows[1]}`), p.part && !p.page && `part ${p.part}`, p.picture && 'picture',
  ].filter(Boolean).join(', ')
}

/** The passages in an answer of find_code, for "Sources". A quoted line begins with ">", so no document can add one of its own. */
export function passagesIn(output: string): { href: string; label: string; under?: string; text: string }[] {
  if (!output.includes('<documents>')) return []
  const out: { href: string; label: string; under?: string; text: string }[] = []
  for (const m of output.matchAll(/^\[\d+\] \[((?:\\.|[^\]\\\n])*)\]\(([^\s)]+)\)(?: · ([^\n]*))?\n((?:> ?[^\n]*(?:\n|$))+)/gm)) out.push({ href: m[2], label: m[1].replace(/\\(.)/g, '$1'), ...(m[3] ? { under: m[3] } : {}), text: m[4].replace(/^> ?/gm, '').trim() })
  return out
}

// ───────────── a document, opened beside the chat ─────────────

export interface ShownPiece { place: DocPlace; /** The heading, the sheet, the slide's title. */ name?: string; text: string; table?: boolean }
export type OpenedDoc =
  | { kind: 'pdf'; path: string; full: string; url: string; page: number; of: number; /** The passage was found on the page and is marked. */ marked: boolean; words: string }
  | { kind: 'text'; path: string; full: string; title: string; from?: string; date?: string; pieces: ShownPiece[]; at: number; words: string; more: boolean }
  /** A picture whose words were read. `marks`: the corners of each marked row, in shares of it. Without an address the window cannot draw this kind, and shows its words. */
  | { kind: 'picture'; path: string; full: string; url: string; w: number; h: number; marks: number[][]; words: string; text?: string }
  | { kind: 'error'; path: string; full?: string; error: string }

/** Letters and figures alone, with where each stood: spaces, hyphens and line ends differ from how the words were joined. */
function sounds(text: string): { s: string; at: number[] } {
  let s = ''
  const at: number[] = []
  for (let i = 0; i < text.length; i++) if (/[\p{L}\p{N}]/u.test(text[i])) { s += text[i].toLowerCase()[0]; at.push(i) }
  return { s, at }
}

/** Where some words stand in a text: all of them in one stretch, or else each of their lines that is there. */
export function marksIn(text: string, words: string): [number, number][] {
  const t = sounds(text)
  const find = (w: string, least: number): [number, number] | null => {
    const x = sounds(w).s
    const i = x.length < least ? -1 : t.s.indexOf(x)
    return i < 0 ? null : [t.at[i], t.at[i + x.length - 1] + 1]
  }
  const whole = find(words, 2)
  if (whole) return [whole]
  const out = words.split(/\n+/).flatMap((l) => find(l, 6) || []) as number[]
  const pairs: [number, number][] = []
  for (let i = 0; i < out.length; i += 2) pairs.push([out[i], out[i + 1]])
  return pairs.sort((a, b) => a[0] - b[0]).filter((p, i, all) => !i || p[0] >= all[i - 1][1])
}

export interface TableRow { cells: string[]; head?: boolean; /** The line it was read from, to find words in. */ line: string; n?: number }
/** The pieces of one sheet as a table again: each cell was read with its column's name before it. */
export function tableOf(pieces: readonly ShownPiece[]): TableRow[] {
  let names: string[] = []
  const out: TableRow[] = []
  for (const p of pieces) {
    const lines = p.text.split('\n')
    const rows = p.place.rows
    lines.forEach((line, i) => {
      const cells = line.split(' | ')
      const n = rows && rows[1] - rows[0] + 1 === lines.length ? rows[0] + i : undefined
      const under = names.length ? cells.map((c) => names.findIndex((x) => c.startsWith(`${x}: `))) : []
      if (!names.length || !under.some((k) => k >= 0)) {
        const head = !names.length && cells.length > 1
        if (head) names = cells
        return void out.push({ cells, line, n, ...(head ? { head } : {}) })
      }
      const row = names.map(() => '')
      cells.forEach((c, k) => { if (under[k] >= 0) row[under[k]] = c.slice(names[under[k]].length + 2); else row.push(c) })
      out.push({ cells: row, line, n })
    })
  }
  return out
}
