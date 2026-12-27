// What a notice of the system says when work has ended (10.0): the thing that was made, with its picture, never who
// typed the last word or how long it took. Pure, so scripts/checks/calm10.ts can check it.
import type { Thing } from './thing'

export interface Notice {
  title: string
  body: string
  /** A still picture of the thing: a file on this computer. */
  look?: string
}

const short = (s: string, max = 160): string => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t
}

/** `since`: when the reply that ended had begun. What is older than that was not made by it. */
export function endNotice(e: { who: string; ok: boolean; text: string; chat: string; since: number; thing?: Thing | null }): Notice {
  const words = short(e.text) || e.chat
  if (!e.ok) return { title: `${e.who} stopped with a problem`, body: words }
  const t = e.thing
  if (!t || t.state === 'growing' || t.at < e.since) return { title: `${e.who} finished`, body: words }
  return { title: short(t.headline, 90), body: short(t.line) || e.chat, ...(t.looks[0] ? { look: t.looks[0] } : {}) }
}

const xml = (s: string): string =>
  // Signs that no XML may hold would make Windows drop the whole notice.
  // eslint-disable-next-line no-control-regex
  s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c] as string)

/** The same notice with its picture over the words, as Windows draws it. `picture`: a file:// address. */
export const toastXml = (n: Notice, picture: string, silent: boolean): string =>
  `<toast activationType="foreground"><visual><binding template="ToastGeneric"><text>${xml(n.title)}</text><text>${xml(n.body)}</text><image placement="hero" src="${xml(picture)}" alt=""/></binding></visual>${silent ? '<audio silent="true"/>' : ''}</toast>`
