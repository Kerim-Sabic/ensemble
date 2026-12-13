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

// Only numbers from the page are accepted. Never put untrusted attributes or page text into a draft.
export function pageFindings(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw) || raw.length !== 5 || !raw.every(n => Number.isInteger(n) && n >= 0 && n <= 1_000_000)) return
  const [width, overflow, images, alt, ids] = raw
  if (!width) return
  return [
    overflow > 1 && 'Content extends ' + overflow + ' px beyond this preview width (' + width + ' px).',
    images > 0 && (images === 1 ? '1 image did' : images + ' images did') + ' not load in the offline preview.',
    alt > 0 && (alt === 1 ? '1 image has' : alt + ' images have') + ' no alt attribute.',
    ids > 0 && (ids === 1 ? '1 repeated element ID.' : ids + ' repeated element IDs.'),
  ].filter((s): s is string => !!s)
}
