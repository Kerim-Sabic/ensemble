// A place in a document as a link: `Contracts/Lease.pdf#page=2`. find_code writes them, answers carry them, "Sources"
// counts them and the window opens the document there. The path is the one inside the chat's folder.

/** page: PDF. slide. sheet: with rows. part: a stretch under a heading (Word, notes, a mail). */
export interface DocPlace {
  page?: number
  slide?: number
  part?: number
  sheet?: string
  rows?: [number, number]
  /** A file attached to a mail; the rest of the place is in there. */
  file?: string
}

export const DOC_EXT = /\.(?:pdf|docx|docm|xlsx|xlsm|pptx|pptm|eml|md|markdown|txt|html?|csv|tsv)$/i
/** Kinds that no other part of the window shows. */
export const PAPER_EXT = /\.(?:pdf|docx|docm|xlsx|xlsm|pptx|pptm|eml)$/i

const safe = (s: string): string => encodeURIComponent(s).replace(/[()'!*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
const open = (s: string): string => { try { return decodeURIComponent(s) } catch { return s } }
const count = (s: string | undefined): number | undefined => (s && /^\d{1,7}$/.test(s) ? Number(s) : undefined)

export function docHref(path: string, p: DocPlace): string {
  const bits = [p.file && `file=${safe(p.file)}`, p.page && `page=${p.page}`, p.slide && `slide=${p.slide}`, p.sheet && `sheet=${safe(p.sheet)}`, p.rows && `rows=${p.rows[0]}-${p.rows[1]}`, p.part && `part=${p.part}`].filter(Boolean)
  return path.split('/').map(safe).join('/') + (bits.length ? `#${bits.join('&')}` : '')
}

export interface DocLink { key: string; path: string; name: string; place: DocPlace; /** The link names a place, as find_code writes it. */ exact: boolean }

/** A link read back, or null: another kind of link. The path is as written; whether it lies in the folder is for the one who opens it. */
export function docAt(href: unknown): DocLink | null {
  if (typeof href !== 'string' || href.length > 2000 || /^(?:https?|mailto|data|javascript|vault):/i.test(href)) return null
  const cut = href.indexOf('#')
  const path = open(cut < 0 ? href : href.slice(0, cut)).replace(/^file:\/\/\/?(?=[A-Za-z]:|\/)/i, '').replace(/\\/g, '/').replace(/^(?:\.\/)+/, '')
  if (!DOC_EXT.test(path) || /[\0-\x1f]/.test(path)) return null
  const said = new Map((cut < 0 ? '' : href.slice(cut + 1)).split('&').map((x) => { const i = x.indexOf('='); return [x.slice(0, i), open(x.slice(i + 1))] as const }))
  const rows = /^(\d{1,7})(?:-(\d{1,7}))?$/.exec(said.get('rows') || '')
  const place: DocPlace = {
    file: said.get('file')?.slice(0, 200) || undefined, page: count(said.get('page')), slide: count(said.get('slide')), sheet: said.get('sheet')?.slice(0, 100) || undefined,
    rows: rows ? [Number(rows[1]), Number(rows[2] || rows[1])] : undefined, part: count(said.get('part')),
  }
  const exact = !!(place.page || place.slide || place.sheet || place.rows || place.part)
  return { key: `doc:${path.toLowerCase()}#${keyOf(place)}`, path, name: path.slice(path.lastIndexOf('/') + 1), place, exact }
}
const keyOf = (p: DocPlace): string => [p.file?.toLowerCase(), p.page && `p${p.page}`, p.slide && `s${p.slide}`, p.sheet?.toLowerCase(), p.rows && `r${p.rows.join('-')}`, p.part && `t${p.part}`].filter(Boolean).join('|')

/** The place in words: "page 2", "Marketing, rows 2 to 6". */
export function placeWords(p: DocPlace): string {
  return [
    p.file, p.page && `page ${p.page}`, p.slide && `slide ${p.slide}`, p.sheet,
    p.rows && (p.rows[0] === p.rows[1] ? `row ${p.rows[0]}` : `rows ${p.rows[0]} to ${p.rows[1]}`), p.part && !p.page && `part ${p.part}`,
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
  | { kind: 'error'; path: string; full?: string; error: string }
