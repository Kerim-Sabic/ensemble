// What an Operator approval says in the Inbox's "Needs you" and on the phone page, in parts:
//   1. what will happen (the title, with the amount),
//   2. where, and for which errand,
//   3. the exact action, a line each,
//   4. one quiet line for when it lapses.
// The same parts feed the Live card and the chat card. Answering is the same respondPermission every
// approval uses; Ensemble never answers one by itself.
import type { InboxItem } from '../../shared/watches'

interface PermissionLike {
  title: string
  detail?: string
  input?: unknown
}

const text = (v: unknown, max = 200): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')

export function operatorInboxWords(item: PermissionLike): Pick<InboxItem, 'title' | 'body' | 'operator'> {
  const input = (item.input && typeof item.input === 'object' ? item.input : {}) as { action?: unknown; lapses?: unknown; site?: unknown; what?: unknown; errand?: unknown }
  const site = text(input.site, 80)
  const errand = text(input.errand, 90)
  const what = text(input.what, 200)
  const said = Array.isArray(input.action) ? input.action.map((x) => text(x, Infinity)).filter(Boolean) : []
  const action = said.slice(0, 8).map((x) => text(x, 200))
  const cut = said.length > 8 || said.some((x) => x.length > 200) || text(input.what, Infinity).length > 200
  // What the action is: the exact lines, with the one-line summary first so the block says everything that will happen.
  const lines = [...(what ? [`what · ${what}`] : []), ...action]
  const lapses = text(input.lapses, 160)
  // The body is the short fallback for anything that shows one line (a notification, an older phone page).
  const body = [site && `On ${site}`, errand && `for “${errand}”`].filter(Boolean).join(' ')
  return { title: text(item.title, 120), body: body ? `${body}.` : '', operator: { ...(site ? { site } : {}), ...(errand ? { errand } : {}), action: lines, lapses, ...(cut ? { cut } : {}) } }
}
