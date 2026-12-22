// The changelog that ships with the app (CHANGELOG.md), read into versions: what "What's new" shows after an update.

export interface Release { version: string; date?: string; body: string }

/** Its versions, newest first, as they stand in the file. What comes before the first one is left out. */
export function releases(changelog: string): Release[] {
  const out: Release[] = []
  for (const part of changelog.replace(/\r\n/g, '\n').split(/^## +/m).slice(1)) {
    const end = part.indexOf('\n')
    const m = /^v?(\d+\.\d+\.\d+)\b(?:\s*\((\d{4}-\d{2}-\d{2})\))?/.exec(end < 0 ? part : part.slice(0, end))
    const body = end < 0 ? '' : part.slice(end + 1).trim()
    if (m && body) out.push({ version: m[1], ...(m[2] ? { date: m[2] } : {}), body })
  }
  return out
}

const parts = (v: string): number[] => v.split('-')[0].split('.').map((x) => Number(x) || 0)
/** Below 0 when `a` is the older one. */
export const versionOrder = (a: string, b: string): number => {
  const [x, y] = [parts(a), parts(b)]
  return (x[0] || 0) - (y[0] || 0) || (x[1] || 0) - (y[1] || 0) || (x[2] || 0) - (y[2] || 0)
}

/** What is new for somebody on `now` who had `before`: every version in between, the last few at most. */
export function newSince(all: Release[], now: string, before?: string, most = 5): Release[] {
  const upToNow = all.filter((r) => versionOrder(r.version, now) <= 0)
  const since = before ? upToNow.filter((r) => versionOrder(r.version, before) > 0) : []
  return (since.length ? since : upToNow.slice(0, 1)).slice(0, most)
}
