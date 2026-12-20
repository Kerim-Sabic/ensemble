import { recentFile } from './workspace'

export type Copy = { source: string; path: string; at: number; hash: string }
export function historyKey(id: string) { return 'ensemble.workspace.versions.' + id }

export async function fingerprint(text: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('')
}

// A bounded index, never file contents. A chat that changes folders starts with a fresh list.
export function readHistory(raw: string | null, folder: string): Copy[] {
  try {
    if (!folder || !raw || raw.length > 500_000) return []
    const data = JSON.parse(raw)
    if (data?.folder !== folder || !Array.isArray(data.copies)) return []
    const entries: Copy[] = []
    for (const item of data.copies.slice(0, 30)) {
      if (!item || typeof item.hash !== 'string' || !/^[a-f0-9]{64}$/.test(item.hash) ||
          !Number.isSafeInteger(item.at) || item.at <= 0 || item.at > 8.64e15) continue
      const { source, path, at, hash } = item
      if (![source, path].every(p => recentFile(JSON.stringify({ folder, path: p }), folder))) continue
      if (source === path || source.split('.').pop().toLowerCase() !== path.split('.').pop().toLowerCase()) continue
      entries.push({ source, path, at, hash })
    }
    return entries
  } catch { return [] }
}

export function addCopy(copies: Copy[], copy: Copy): Copy[] {
  return [copy, ...copies.filter(c => c.path !== copy.path)].slice(0, 30)
}

export function loadCopies(chat: string, folder: string) {
  try { return readHistory(localStorage.getItem(historyKey(chat)), folder) }
  catch { return [] }
}

const counts = (raw: unknown): raw is number[] =>
  Array.isArray(raw) && raw.length === 5 && raw.every(n => Number.isInteger(n) && n >= 0 && n <= 1_000_000)

// Only numbers from the page are accepted. Never put untrusted attributes or page text into a draft.
export function pageFindings(raw: unknown): string[] | undefined {
  if (!counts(raw)) return
  const [width, overflow, images, alt, ids] = raw
  if (!width) return
  return [
    overflow > 1 && 'Content extends ' + overflow + ' px beyond this preview width (' + width + ' px).',
    images > 0 && (images === 1 ? '1 image did' : images + ' images did') + ' not load in the offline preview.',
    alt > 0 && (alt === 1 ? '1 image has' : alt + ' images have') + ' no alt attribute.',
    ids > 0 && (ids === 1 ? '1 repeated element ID.' : ids + ' repeated element IDs.'),
  ].filter((s): s is string => !!s)
}

export type Viewport = { name: string; width: number; height: number }
/** What a page reported at one viewport: the width it had to lay out in and how far it ran past it. */
export type Reading = { room: number; over: number; images: number; alt: number; ids: number; moving?: boolean }
/** One viewport after a size check. No reading means the page gave no usable numbers there. */
export type SizeResult = Viewport & { reading: Reading | null }

// Common phone, tablet and laptop viewports in CSS pixels. Layout sizes, not devices.
export const CHECK_SIZES: readonly Viewport[] = [
  { name: 'Phone', width: 390, height: 844 },
  { name: 'Tablet', width: 768, height: 1024 },
  { name: 'Desktop', width: 1280, height: 800 },
]

/** The three sizes, then the preview as it is shown now unless it already is one of them. */
export function checkSizes(shown?: { width: number; height: number }): Viewport[] {
  const sizes = [...CHECK_SIZES]
  const usable = (n: number) => Number.isInteger(n) && n >= 200 && n <= 4000
  if (shown && usable(shown.width) && usable(shown.height) && !sizes.some(s => s.width === shown.width))
    sizes.push({ name: 'Current preview', width: shown.width, height: shown.height })
  return sizes
}

// The same five numbers as the page checks, kept only when they can belong to this viewport: its
// width, less a scrollbar. Any other width means the page was not laid out at the size asked for.
export function sizeReading(width: number, raw: unknown): Reading | undefined {
  if (!counts(raw)) return
  const [room, over, images, alt, ids] = raw
  if (room > width + 1 || room < width - 40) return
  return { room, over, images, alt, ids }
}

/** One pixel is rounding, as in the page checks. */
export const tooWide = (reading: Reading | null | undefined): reading is Reading => !!reading && reading.over > 1

export function sizeLine(reading: Reading | null): string {
  if (!reading) return 'Could not be measured'
  if (reading.moving) return 'Kept changing · ' + (tooWide(reading) ? 'up to ' + reading.over + ' px too wide' : 'no overflow seen')
  return tooWide(reading) ? reading.over + ' px too wide' : 'Fits'
}

export function sizeVerdict(results: readonly SizeResult[]): { tone: 'ok' | 'warn' | 'none'; text: string } {
  const all = results.length
  const measured = results.filter(r => r.reading).length
  const wide = results.filter(r => tooWide(r.reading)).length
  const moving = results.filter(r => r.reading?.moving && !tooWide(r.reading)).length
  const missing = measured < all ? ' ' + (all - measured) + ' not measured.' : ''
  if (!measured) return { tone: 'none', text: 'This page could not be measured.' }
  if (wide) return { tone: 'warn', text: 'Too wide at ' + wide + ' of ' + all + ' sizes.' + missing }
  // Only a settled measurement at every size is called a fit.
  if (moving) return { tone: 'none', text: 'No overflow seen, but the layout kept changing at ' + moving + ' of ' + all + ' sizes.' + missing }
  if (missing) return { tone: 'none', text: 'No overflow at the ' + measured + ' of ' + all + ' sizes measured.' }
  return { tone: 'ok', text: 'Fits at all ' + all + ' sizes.' }
}

/** The largest count any measured size reported, and whether every size agreed. */
export function sizeCount(results: readonly SizeResult[], key: 'images' | 'alt' | 'ids'): { most: number; same: boolean } {
  const all = results.flatMap(r => r.reading ? [r.reading[key]] : [])
  const most = Math.max(0, ...all)
  return { most, same: all.every(n => n === most) }
}

const some = (n: number, one: string, many: string, exact = true) => (exact ? '' : 'up to ') + n + ' ' + (n === 1 ? one : many)

/**
 * A request an agent can act on, written from the numbers of a size check and the file name only.
 * Nothing when the check found nothing to fix: an image that did not load offline may be fine online.
 */
export function sizeFix(file: string, results: readonly SizeResult[]): string | undefined {
  const [images, alt, ids] = (['images', 'alt', 'ids'] as const).map(key => sizeCount(results, key))
  const wide = results.some(r => tooWide(r.reading))
  if (!wide && !alt.most && !ids.most) return
  const line = ({ name, width, height, reading }: SizeResult) => {
    const at = '- ' + name + ', ' + width + ' × ' + height + ' px: '
    if (!reading) return at + 'could not be measured.'
    if (reading.moving) return at + 'the layout kept changing while it was measured, with ' +
      (tooWide(reading) ? 'up to ' + reading.over + ' px of sideways overflow.' : 'no sideways overflow seen.')
    if (!tooWide(reading)) return at + 'no sideways overflow.'
    return at + 'content is ' + (reading.room + reading.over) + ' px wide where ' + reading.room + ' px fit' +
      (reading.room < width ? ' (a scrollbar takes ' + (width - reading.room) + ' px)' : '') + ', so it overflows sideways by ' + reading.over + ' px.'
  }
  const usual = results.filter(r => CHECK_SIZES.some(s => s.width === r.width) || tooWide(r.reading))
  const again = (usual.length ? usual : results).map(r => r.width)
  const also = [
    alt.most ? some(alt.most, 'image with no alt attribute', 'images with no alt attribute', alt.same) : '',
    ids.most ? some(ids.most, 'repeated element ID', 'repeated element IDs', ids.same) : '',
  ].filter(Boolean)
  return [
    (wide ? 'Fix the sideways overflow in ' : 'Fix what the size check counted in ') + JSON.stringify(file) + '. Ensemble loaded the page in its offline preview at each viewport size below and measured how far content runs past the viewport. This is a layout measurement, not a device or browser test.',
    ...results.map(line),
    also.length ? 'Also counted: ' + also.join(', ') + '.' : '',
    images.most ? some(images.most, 'image', 'images', images.same) + ' did not load in the offline preview, which only loads embedded images. Linked or web images may be fine in a browser, so check before changing them. A placeholder stood in for each (640 × 400 px unless the page sets a size), so the overflow can differ once they load.' : '',
    'Keep the layout as it is at every size that already fits. When you are done, load the page again at ' +
      again.slice(0, -1).join(', ') + (again.length > 1 ? ' and ' : '') + again.slice(-1) + ' px wide, measure the sideways overflow at each and tell me the numbers.',
  ].filter(Boolean).join('\n')
}
