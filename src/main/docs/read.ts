// One file, read by what it is.
import { excel, slides, word } from './office'
import { charset, mail } from './mail'
import { pdf } from './pdf'
import { cells, notes, page } from './plain'
import type { Doc } from './types'

export const BYTES_MAX = 80 * 1024 * 1024

export function read(name: string, b: Buffer, inside = false): Doc {
  const kind = /\.(\w+)$/.exec(name)?.[1].toLowerCase() || ''
  try {
    if (!b.length) return { title: '', pieces: [], not: 'empty' }
    if (kind === 'pdf') return pdf(b)
    // An Office file with a password is another kind of file altogether.
    if (/^(?:doc|xls|ppt)[xm]$/.test(kind) && b.length > 8 && b.readUInt32BE(0) === 0xd0cf11e0) return { title: '', pieces: [], not: 'locked' }
    if (kind === 'docx' || kind === 'docm') return word(b)
    if (kind === 'xlsx' || kind === 'xlsm') return excel(b)
    if (kind === 'pptx' || kind === 'pptm') return slides(b)
    if (kind === 'eml') return inside ? { title: '', pieces: [], not: 'kind' } : mail(b, (n, x) => read(n, x, true))
    if (/^(?:jpe?g|png|tiff?|bmp|gif|webp|heic)$/.test(kind)) return { title: '', pieces: [], not: 'picture' }
    if (/^(?:csv|tsv)$/.test(kind)) return cells(text(b), kind === 'tsv')
    if (/^(?:html?|xhtml)$/.test(kind)) return page(text(b))
    if (/^(?:md|markdown|txt)$/.test(kind)) return notes(text(b), kind !== 'txt')
    return { title: '', pieces: [], not: 'kind' }
  } catch { return { title: '', pieces: [], not: 'broken' } }
}

const text = (b: Buffer): string => (b[0] === 0xff && b[1] === 0xfe ? b.toString('utf16le', 2) : b[0] === 0xef && b[1] === 0xbb ? b.toString('utf8', 3) : charset(b))
