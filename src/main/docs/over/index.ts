// A document looked over before the person sees it, the way a page is (main/preview/look.ts): left-over placeholders, words
// outside or on other words, print too small or too pale, errors in a sheet, numbers kept as words, empty pages, charts
// without figures, pictures that are missing. Read from the file itself, on the thread that reads documents.
import type { Fault } from './common'
import { lookOverPdf } from './pdf'
import { lookOverSheets } from './sheets'
import { lookOverSlides } from './slides'
import { lookOverWord } from './word'

export type { Fault, PaperKind } from './common'

/** What is wrong with it. Null: it is not a kind that can be looked over, or it is locked or broken. */
export function lookOver(name: string, b: Buffer): Fault[] | null {
  const kind = /\.(\w+)$/.exec(name)?.[1].toLowerCase()
  try {
    if (!b.length) return null
    const found = kind === 'pdf' ? lookOverPdf(b) : /^doc[xm]$/.test(kind || '') ? lookOverWord(b) : /^ppt[xm]$/.test(kind || '') ? lookOverSlides(b) : /^xls[xm]$/.test(kind || '') ? lookOverSheets(b) : null
    // The same thing in the same place is one fault, however many lines it runs over.
    const once = new Set<string>()
    return found && found.filter((f) => { const k = `${f.of}|${f.at}${f.of === 'placeholder' || f.of === 'formula' ? `|${f.text}` : ''}`; return !once.has(k) && !!once.add(k) })
  } catch { return null }
}
