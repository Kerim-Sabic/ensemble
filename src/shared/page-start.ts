// Where our own first lines go in a page somebody else wrote: after its doctype, so it keeps its layout mode, and before
// anything it could run. A tag inside a comment is no tag, so the place is found by walking the few things that may
// stand in front of it, never by searching for <head>. A walk also takes the same short time for every page.

const LOOKED = 65_536

/** Past white space, a byte order mark and comments, read as a browser reads them. -1: no end in sight. */
function past(head: string, at: number): number {
  let plain = 0
  let odd = 0
  while (at < head.length) {
    if (/[\s\uFEFF]/.test(head[at])) at++
    else if (!head.startsWith('<!--', at)) return at
    // "<!-->" and "<!--->" are whole comments; "--!>" ends one as "-->" does.
    else if (head[at + 4] === '>') at += 5
    else if (head.startsWith('->', at + 4)) at += 6
    else {
      // Each end is looked for once, however many comments there are.
      if (plain >= 0 && plain < at + 4) plain = head.indexOf('-->', at + 4)
      if (odd >= 0 && odd < at + 4) odd = head.indexOf('--!>', at + 4)
      if (plain < 0 && odd < 0) return -1
      at = odd < 0 || (plain >= 0 && plain < odd) ? plain + 3 : odd + 4
    }
  }
  return -1
}

/** The place for our lines, and whether the page has a doctype. A start that cannot be made out counts as none. */
export function pageStart(html: string): { at: number; doctype: boolean } {
  const first = html[0] === '\uFEFF' ? 1 : 0
  const at = past(html.slice(0, LOOKED), first)
  if (at < 0 || !/^<!doctype/i.test(html.slice(at, at + 9))) return { at: first, doctype: false }
  const close = html.slice(at, at + 2_000).indexOf('>')
  return close < 0 ? { at: first, doctype: false } : { at: at + close + 1, doctype: true }
}

/** The page's own <html ...> tag when it is the next thing there. */
export function htmlTag(html: string, from: number): string {
  const near = html.slice(from, from + LOOKED)
  const at = past(near, 0)
  return at < 0 ? '' : /^<html(?:\s[^>]{0,4000})?>/i.exec(near.slice(at, at + 4_010))?.[0] || ''
}
