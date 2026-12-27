// A document of the chat's folder, open at the place an answer names, with the passage marked. A PDF is shown as it is
// (a copy in memory carries the mark, the file is never touched); of everything else the words are shown, in their order.
// They come from files nobody here vouches for and are only ever drawn as text.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ExternalLink, FileSpreadsheet, FileText, FolderOpen, Image as ImageIcon, Mail, Presentation, X, ZoomIn, ZoomOut } from 'lucide-react'
import { docAt, marksIn, PICTURE_EXT, placeWords, tableOf, type OpenedDoc, type ShownPiece } from '@shared/docs'
import { api, errorText } from '@/lib/util'
import { useStore } from '@/store'
import { IconButton, Spinner } from '../ui'
import { closeDoc, type DocOpen } from './state'
import './docs.css'

const icon = (name: string): typeof FileText => (/\.(?:xls\w|csv|tsv)$/i.test(name) ? FileSpreadsheet : /\.ppt\w$/i.test(name) ? Presentation : /\.eml$/i.test(name) ? Mail : PICTURE_EXT.test(name) ? ImageIcon : FileText)

function Marked({ text, words }: { text: string; words: string }): ReactNode {
  const marks = words ? marksIn(text, words) : []
  if (!marks.length) return text
  const out: ReactNode[] = []
  let at = 0
  for (const [a, b] of marks) {
    out.push(text.slice(at, a), <mark key={a} className="dv-mark">{text.slice(a, b)}</mark>)
    at = b
  }
  return <>{out}{text.slice(at)}</>
}

/** Pieces that belong together: the rows of one sheet, or one piece of text. */
interface Block { key: number; pieces: ShownPiece[]; table: boolean; words: string; /** Its place in the document, where that changes. */ place: string; name?: string }

function blocks(doc: Extract<OpenedDoc, { kind: 'text' }>): Block[] {
  // The words are looked for where the link points, and only if they are not there in the whole document.
  const has = (p: ShownPiece): boolean => marksIn(p.text, doc.words).length > 0
  const near = doc.words ? doc.pieces.map((p, i) => ({ p, i })).filter(({ p, i }) => i >= doc.at && i < doc.at + 8 && has(p)).map((x) => x.i) : []
  const where = new Set(near.length ? near : doc.words ? doc.pieces.flatMap((p, i) => (has(p) ? [i] : [])).slice(0, 1) : [])
  const out: Block[] = []
  let before = ''
  doc.pieces.forEach((p, i) => {
    const words = where.has(i) ? doc.words : ''
    const place = p.place.page ? `Page ${p.place.page}` : p.place.slide ? `Slide ${p.place.slide}` : p.place.file || ''
    const last = out[out.length - 1]
    if (p.table && last?.table && last.name === p.name && last.pieces[0].place.file === p.place.file) {
      last.pieces.push(p)
      last.words ||= words
      return
    }
    out.push({ key: i, pieces: [p], table: !!p.table, words, place: place === before ? '' : place, name: p.name })
    before = place
  })
  return out
}

function Table({ block, at }: { block: Block; at: boolean }) {
  const rows = useMemo(() => tableOf(block.pieces), [block])
  const wide = Math.max(...rows.map((r) => r.cells.length))
  const numbered = rows.some((r) => r.n)
  const figure = (cell: string | undefined): boolean => /^[-+]?[\d.,\s]*\d[\d.,\s]*[%€$£]?$/.test(cell || '')
  // A column's name stands over its figures.
  const figures = Array.from({ length: wide }, (_, k) => { const filled = rows.filter((r) => !r.head && r.cells[k]); return filled.length > 0 && filled.every((r) => figure(r.cells[k])) })
  const marked = (line: string): boolean => !!block.words && (marksIn(block.words, line).length > 0 || marksIn(line, block.words).length > 0)
  return (
    <div className="dv-table" data-doc-at={at || undefined}>
      <table>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} data-head={r.head || undefined} className={!r.head && marked(r.line) ? 'dv-row' : undefined}>
              {numbered && <th scope="row">{r.n}</th>}
              {Array.from({ length: wide }, (_, k) => <td key={k} data-figure={(r.head ? figures[k] : figure(r.cells[k])) || undefined}>{r.cells[k] || ''}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Words({ doc }: { doc: Extract<OpenedDoc, { kind: 'text' }> }) {
  const box = useRef<HTMLDivElement>(null)
  const list = useMemo(() => blocks(doc), [doc])
  const [missed, setMissed] = useState(false)
  useEffect(() => {
    const el = box.current
    const mark = el?.querySelector<HTMLElement>('.dv-mark, .dv-row')
    setMissed(!!doc.words && !mark)
    const to = mark || el?.querySelector<HTMLElement>('[data-doc-at]')
    if (!el || !to) return
    const top = to.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop
    el.scrollTop = mark ? top - el.clientHeight * 0.3 : doc.at ? top - 24 : 0
  }, [doc])
  let name = doc.title
  return (
    <>
      {missed && <Note>The passage could not be marked here. This is the place it was read from.</Note>}
      <div ref={box} className="dv-scroll selectable" tabIndex={0} aria-label="The document's words">
        <article className="dv-sheet">
          {doc.title && <h1>{doc.title}</h1>}
          {(doc.from || doc.date) && <p className="dv-by">{[doc.from, doc.date].filter(Boolean).join(' · ')}</p>}
          {list.map((b) => {
            const head = b.name && b.name !== name ? b.name : ''
            name = b.name || name
            const p = b.pieces[0], at = b.pieces.includes(doc.pieces[doc.at])
            // A slide's words begin with its title, which stands above them already.
            const text = b.name && p.text.startsWith(b.name) ? p.text.slice(b.name.length).trimStart() : p.text
            return (
              <section key={b.key}>
                {b.place && <p className="dv-place">{b.place}</p>}
                {head && <h2><Marked text={head} words={b.words && !marksIn(text, b.words).length ? b.words : ''} /></h2>}
                {b.table ? <Table block={b} at={at} /> : <div className="dv-text" data-doc-at={at || undefined}><Marked text={text} words={b.words} /></div>}
              </section>
            )
          })}
          {doc.more && <p className="dv-by">This document is long. Only the part around the passage is shown here.</p>}
        </article>
      </div>
    </>
  )
}

type Picture = Extract<OpenedDoc, { kind: 'picture' }>
/** How high a marked row should at least be on the screen, and how much closer a picture is taken for it at most. */
const ROW = 20, LEAST = 14, CLOSER = 3.2

/** A picture whose words were read, with the row that counts marked on it. It opens close enough to read that row. */
function Photo({ doc, whole }: { doc: Picture; whole: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ w: number; h: number } | null>(doc.w && doc.h ? { w: doc.w, h: doc.h } : null)
  const [wide, setWide] = useState(0)
  const [broken, setBroken] = useState(false)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const seen = new ResizeObserver(() => setWide(el.clientWidth))
    seen.observe(el)
    return () => seen.disconnect()
  }, [])
  const fit = size && wide ? Math.min(wide - 32, size.w) : 0
  const row = size ? Math.max(0, ...doc.marks.map((q) => Math.hypot((q[6] - q[0]) * size.w, (q[7] - q[1]) * size.h))) : 0
  const ends = doc.marks.flatMap((q) => [q[0], q[2], q[4], q[6]]), broad = ends.length ? Math.max(...ends) - Math.min(...ends) : 0
  const zoomed = (high: number): number => (size && fit && row ? (high * size.w) / (row * fit) : 1)
  // As close as the row reads well; a little less when all of the mark is in sight then.
  const closer = Math.min(CLOSER, Math.max(1, Math.min(zoomed(ROW), Math.max(zoomed(LEAST), broad && fit ? (wide - 40) / (broad * fit) : 1))))
  const width = Math.round(fit * (whole ? 1 : closer))
  useEffect(() => {
    const el = box.current
    if (!el || !size || !width) return
    const all = Math.max(...ends) * width - Math.min(...ends) * width < el.clientWidth - 24
    // What does not fit begins with its first row.
    const xs = (all ? doc.marks : doc.marks.slice(0, 1)).flatMap((q) => [q[0], q[2], q[4], q[6]]), ys = doc.marks.flatMap((q) => [q[1], q[3], q[5], q[7]])
    if (!xs.length) return
    const high = (width * size.h) / size.w, left = Math.min(...xs) * width, right = Math.max(...xs) * width
    el.scrollTop = Math.min(...ys) * high - el.clientHeight * 0.35
    el.scrollLeft = right - left < el.clientWidth - 40 ? (left + right) / 2 + 16 - el.clientWidth / 2 : left - 4
  }, [doc, size, width])
  if (broken) return <div className="grid flex-1 place-items-center px-8 text-center"><p className="max-w-[340px] text-[13.5px] leading-[1.55] text-ink-2">This picture could not be shown here. It opens in its own program.</p></div>
  return (
    <div ref={box} className="dv-scroll dv-photo" tabIndex={0} aria-label="The picture">
      <div className="dv-paper" style={{ width: width || undefined, aspectRatio: size ? `${size.w} / ${size.h}` : undefined }}>
        <img src={doc.url} alt={doc.words ? `Picture with these words marked: ${doc.words.slice(0, 300)}` : ''} draggable={false} onLoad={(e) => { if (!size) setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight }) }} onError={() => setBroken(true)} />
        {doc.marks.length > 0 && (
          <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
            {doc.marks.map((q, i) => <polygon key={i} points={[0, 2, 4, 6].map((k) => `${q[k] * 1000},${q[k + 1] * 1000}`).join(' ')} />)}
          </svg>
        )}
      </div>
    </div>
  )
}

const Note = ({ children }: { children: ReactNode }): ReactNode => <p role="status" className="shrink-0 border-b border-line bg-surface-2 px-4 py-2 text-[12.5px] text-ink-2">{children}</p>

export function DocView({ chatId, open }: { chatId: string; open: DocOpen }) {
  const [doc, setDoc] = useState<OpenedDoc | null>(null)
  const [slow, setSlow] = useState(false)
  const [whole, setWhole] = useState(false)
  useEffect(() => {
    let gone = false
    setDoc(null)
    setSlow(false)
    setWhole(false)
    const late = setTimeout(() => setSlow(true), 250)
    api.openDoc(chatId, open.href, open.words).catch((e): OpenedDoc => ({ kind: 'error', path: '', error: errorText(e) })).then((d) => { if (!gone) { clearTimeout(late); setDoc(d) } })
    return () => { gone = true; clearTimeout(late) }
  }, [chatId, open])
  const at = docAt(open.href)
  const name = at?.name || 'Document'
  const I = icon(name)
  const place = doc?.kind === 'pdf' ? `page ${doc.page} of ${doc.of}` : at ? placeWords(at.place) : ''
  const full = doc?.full
  const go = (work: Promise<unknown>): void => void work.catch((e) => useStore.getState().toast(errorText(e), 'error'))
  return (
    <div className="flex h-full min-h-0 flex-col" data-doc={doc?.kind || 'opening'}>
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line pr-1.5 pl-4">
        <I className="size-4 shrink-0 text-ink-3" strokeWidth={1.75} />
        <h2 className="min-w-0 truncate text-[13px] font-semibold text-ink" title={at?.path}>{name}</h2>
        {place && <span className="min-w-0 shrink-[4] truncate text-[12.5px] text-ink-3">{place}</span>}
        <span className="min-w-0 flex-1" />
        {doc?.kind === 'picture' && doc.url && doc.marks.length > 0 && <IconButton label={whole ? 'Closer to the mark' : 'The whole picture'} onClick={() => setWhole(!whole)}>{whole ? <ZoomIn className="size-3.5" /> : <ZoomOut className="size-3.5" />}</IconButton>}
        {full && <IconButton label="Open in its own program" onClick={() => go(api.openPath(full))}><ExternalLink className="size-3.5" /></IconButton>}
        {full && <IconButton label="Show in its folder" onClick={() => go(api.showInFolder(full))}><FolderOpen className="size-3.5" /></IconButton>}
        <IconButton label="Close the document" onClick={() => closeDoc(chatId)}><X className="size-4" /></IconButton>
      </header>
      {!doc ? (
        <div className="grid flex-1 place-items-center">{slow && <Spinner className="size-4 text-ink-3" />}</div>
      ) : doc.kind === 'pdf' ? (
        <>
          {!!doc.words && !doc.marked && <Note>The passage could not be marked on this page.</Note>}
          <iframe key={doc.url} src={doc.url} title={`${name}, page ${doc.page}`} className="min-h-0 w-full flex-1 border-0 bg-surface-3" />
        </>
      ) : doc.kind === 'text' ? <Words doc={doc} /> : doc.kind === 'picture' ? (
        <>
          {!!doc.words && !doc.marks.length && !!doc.url && <Note>The passage could not be marked on this picture.</Note>}
          {doc.url ? <Photo key={doc.url} doc={doc} whole={whole} /> : (
            <>
              <Note>This kind of picture cannot be shown here. These are the words on it.</Note>
              <Words doc={{ kind: 'text', path: doc.path, full: doc.full, title: '', pieces: [{ place: {}, text: doc.text || '' }], at: 0, words: doc.words, more: false }} />
            </>
          )}
        </>
      ) : (
        <div className="grid flex-1 place-items-center px-8 text-center"><p className="max-w-[340px] text-[13.5px] leading-[1.55] text-ink-2">{doc.error}</p></div>
      )}
    </div>
  )
}
