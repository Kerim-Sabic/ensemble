// Made: what came of every chat, by when. Pure, so scripts/checks/four10.ts can hold it.

const DAY = 24 * 3600_000
/** The start of the day a moment lies in, `back` days earlier, by the calendar (a day with a clock change has 23 or 25 hours). */
const dayStart = (at: number, back = 0): number => {
  const d = new Date(at)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime()
}

/** Today, Yesterday, This week, Last week (both from Monday), then by month; a month of another year with its year. */
export function whenMade(at: number, now: number): string {
  if (at >= dayStart(now)) return 'Today'
  if (at >= dayStart(now, 1)) return 'Yesterday'
  const monday = dayStart(now, (new Date(now).getDay() + 6) % 7)
  if (at >= monday) return 'This week'
  if (at >= dayStart(monday, 7)) return 'Last week'
  const d = new Date(at)
  return d.toLocaleDateString('en', { month: 'long', ...(d.getFullYear() !== new Date(now).getFullYear() && now - at > 45 * DAY ? { year: 'numeric' } : {}) })
}

/** In the order they were made, the newest first, under the words for when. */
export function madeGroups<T extends { at: number }>(things: readonly T[], now: number): { when: string; things: T[] }[] {
  const out: { when: string; things: T[] }[] = []
  for (const t of [...things].sort((a, b) => b.at - a.at)) {
    const when = whenMade(t.at, now)
    const last = out.at(-1)
    if (last?.when === when) last.things.push(t)
    else out.push({ when, things: [t] })
  }
  return out
}

/** Every word typed stands somewhere in what is known of it. */
export function saysAll(query: string, ...parts: (string | undefined)[]): boolean {
  const fold = (s: string): string => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  const text = fold(parts.filter(Boolean).join(' '))
  return fold(query).split(/\s+/).filter(Boolean).every((w) => text.includes(w))
}
