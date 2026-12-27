// What goes out: which steps of a connected service send, post, publish, pay or delete something others see, how the
// thing itself is shown, and whether it can be taken back. Read from the tool's name and what it is given; no model.

export type OutState =
  /** Waits for a press. */
  | 'waiting'
  /** Written down before it leaves. After a crash nobody knows whether it did: it becomes 'unsure'. */
  | 'sending'
  | 'sent'
  | 'failed'
  | 'unsure'
  | 'dropped'
  /** The service belongs to the agent's own account: the agent may send exactly this, once. */
  | 'granted'

export type OutWhat = 'mail' | 'message' | 'post' | 'comment' | 'entry' | 'invite' | 'share' | 'code' | 'site' | 'money' | 'delete' | 'call' | 'piece' | 'thing'

/** A finished piece of a shared project, as it stood when it was shown (src/main/duo). */
export interface OutPiece {
  /** What the piece will be called on its way, so it can never go twice. */
  id: string
  space: string
  /** What the others have, and what they would have with it. */
  from: string
  to: string
  files: { path: string; how: 'new' | 'changed' | 'gone' }[]
  /** Of the files' exact content and of everybody who gets them. */
  state: string
}

export interface OutItem {
  id: string
  chatId: string
  agentId: string
  /** The account whose connection is used. */
  accountId: string
  at: number
  /** The connection as the agent's program names it, and as the person knows it. */
  service: string
  serviceName: string
  tool: string
  what: OutWhat
  /** Exactly what the tool is given, as JSON. */
  payload: string
  /** Of everything a press stands for: the connection as it was, the tool, the payload and the files in it. */
  digest: string
  /** Who sends it after a press: the app over its own connection, the agent through its account's, or the shared project. */
  by: 'app' | 'agent' | 'social' | 'duo'
  /** The connection's version when this was held: changed since, it does not leave. */
  rev?: string
  files?: { path: string; size: number; hash: string }[]
  piece?: OutPiece
  state: OutState
  /** When it left, was given up, or failed. */
  done?: number
  /** What the service said, or why it did not go. */
  note?: string
  /** Went without waiting: the person allowed this kind for good. */
  standing?: boolean
}

export interface OutRule { service: string; serviceName: string; tool: string; what: OutWhat; at: number }
export interface OutboxView { items: OutItem[]; rules: OutRule[] }
/** What a press names: the thing and what it was when it was shown. */
export interface OutPress { id: string; digest: string }

const parts = (tool: string): string[] =>
  tool.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)

const READS = new Set('get list search read find fetch query describe check view show count lookup look browse inspect explain preview validate estimate verify status history whoami me retrieve summarize analyze analyse compare download export resolve suggest watch follow open'.split(' '))
const DRAFTS = /^(?:draft|drafts)$/
/** Where these stand in the name, something reaches other people whatever stands beside them. */
const LEAVES: [RegExp, OutWhat][] = [
  [/^(?:pay|payment|payout|charge|refund|transfer|purchase|buy|order|checkout|subscribe|donate|payouts)$/, 'money'],
  [/^(?:delete|remove|destroy|trash|purge|erase|wipe|drop)$/, 'delete'],
  [/^(?:tweet|retweet|publish|post|broadcast|announce|crosspost)$/, 'post'],
  [/^(?:reply|respond|comment|react)$/, 'comment'],
  [/^(?:send|forward|dm|sms|notify|message)$/, 'message'],
  [/^(?:invite|rsvp)$/, 'invite'],
  [/^(?:share|unshare|grant)$/, 'share'],
  [/^(?:deploy|release|promote|rollback)$/, 'site'],
  [/^(?:merge|push)$/, 'code'],
  [/^(?:outbound|dial)$/, 'call'],
  [/^(?:submit)$/, 'thing'],
]
const WRITES = new Set('create add update edit write upsert set put insert new make schedule reschedule cancel close reopen approve upload modify patch change move launch start enable pause fork request'.split(' '))
/** What others see as soon as it is made or changed. */
const SEEN: [RegExp, OutWhat][] = [
  [/^(?:email|emails|mail|gmail)$/, 'mail'],
  [/^(?:comment|comments|reply|replies|review|reviews|discussion)$/, 'comment'],
  [/^(?:message|messages|sms|dm)$/, 'message'],
  [/^(?:post|posts|tweet|tweets|story|stories|reel|thread|campaign|campaigns|ad|ads|adset|adsets|creative|newsletter|broadcast)$/, 'post'],
  [/^(?:event|events|meeting|meetings|calendar|invitation|invitations|invite|invites)$/, 'invite'],
  [/^(?:permission|permissions|collaborator|collaborators|member|members|access)$/, 'share'],
  [/^(?:deployment|deployments|domain|domains|dns|site|sites|worker|workers)$/, 'site'],
  [/^(?:release|releases|gist|gists|file|files|contents|commit|commits|pull|pr|prs|fork|repository|repo|repos|tag|branch)$/, 'code'],
  [/^(?:page|pages|wiki|issue|issues|ticket|tickets|incident|incidents)$/, 'entry'],
  [/^(?:invoice|invoices|subscription|subscriptions|payment|payments|refund|refunds|coupon|coupons|price|prices)$/, 'money'],
]
/** Files are only seen by others where the service itself is a place others look at. */
const CODE_HOSTS = /git|bitbucket|codeberg/i

/** Whether a tool of a service only looks, by its name. What is not plainly that counts as more. */
export function onlyLooks(service: string, tool: string): boolean {
  const words = parts(tool)
  const mine = new Set(parts(service))
  while (words.length > 1 && mine.has(words[0])) words.shift()
  return READS.has(words[0]) && !words.some((w) => WRITES.has(w) || LEAVES.some(([is]) => is.test(w)))
}

const fields = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {})

/** What this step would let out, or null when nothing in its name or its words says that it leaves. */
export function goesOut(service: string, tool: string, input?: unknown): OutWhat | null {
  const words = parts(tool)
  // A service often puts its own name first: slack_send_message, buffer_create_post.
  const mine = new Set(parts(service))
  while (words.length > 1 && mine.has(words[0])) words.shift()
  if (!words.length) return null
  const given = fields(input)
  // One tool for reading and writing says which in what it is given: { method: "create" }.
  const verb = [given.method, given.action, given.operation, given.command].find((x): x is string => typeof x === 'string' && x.length < 40)
  const sql = words.some((w) => /^(?:sql|query|migration|database|db)$/.test(w)) && [given.sql, given.query, given.statement].find((x): x is string => typeof x === 'string')
  if (sql && /\b(?:drop\s+(?:table|schema|database|view)|truncate\b|delete\s+from)/i.test(sql)) return 'delete'
  const all = verb ? [...parts(verb), ...words] : words
  const first = all[0]
  if (READS.has(first) || /^(?:read|search|get|list)$/.test(all.at(-1)!)) return null
  if (all.some((w) => DRAFTS.test(w)) && !all.includes('send') && !all.includes('publish')) return null
  const seen = SEEN.find(([is]) => all.some((w) => is.test(w)))?.[1]
  const writes = all.some((w) => WRITES.has(w))
  for (const [is, what] of LEAVES) {
    const at = all.findIndex((w) => is.test(w))
    if (at < 0) continue
    // "add_reaction", "set_message_color": the noun alone, with a writing word before it, is judged below.
    if (what === 'post' && seen === 'message') return 'message'
    if (what === 'message' && (seen === 'mail' || given.subject !== undefined || /mail/i.test(service))) return 'mail'
    if (at > 0 && !writes && all.slice(0, at).some((w) => READS.has(w))) return null
    return what
  }
  if (!writes || !seen) return null
  if (seen === 'code' && !CODE_HOSTS.test(service) && !all.some((w) => /^(?:release|pull|pr|prs|gist|fork)$/.test(w))) return null
  if (seen === 'invite' && all.includes('calendar') && all.length < 3) return null
  return seen
}

const WHAT: Record<OutWhat, string> = {
  mail: 'Mail', message: 'Message', post: 'Post', comment: 'Comment', entry: 'Page or entry', invite: 'Invitation or event', share: 'Access for others',
  code: 'Change on the code host', site: 'Website or service', money: 'Payment', delete: 'Deletion', call: 'Phone call', piece: 'Finished piece', thing: 'Submission',
}
export const outName = (w: OutWhat): string => WHAT[w]

/** Whether it can be taken back, in one plain sentence. Never more hopeful than what is known. */
export const takenBack = (w: OutWhat): string => ({
  mail: 'Cannot be taken back once it is sent.',
  message: 'Can perhaps be deleted there, but people may have read it.',
  post: 'Can be deleted there, but people may have seen it.',
  comment: 'Can be deleted there, but people may have been told about it.',
  entry: 'Can be changed or closed there. Who follows it is told.',
  invite: 'Can be cancelled there, but the people invited are told.',
  share: 'Can be withdrawn there. What was opened meanwhile stays known.',
  code: 'Can be undone there with a further change. The history keeps both.',
  site: 'An earlier version may be put back there. Visitors see this one until then.',
  money: 'Only if the other side pays it back.',
  delete: 'Only if the service keeps a bin.',
  call: 'Cannot be taken back.',
  piece: 'They look at it and take it themselves. Once they have it, it cannot be taken back.',
  thing: 'Ask the service: Ensemble does not know a way back.',
})[w]

const TO = /^(?:to|cc|bcc|recipients?|channel|channel_?id|channel_?name|attendees|invitees|emails?|users?|user_?ids?|username|phone|to_?number|number|owner|repo|repository|project|project_?id|chat_?id|thread_?ts|issue_?number|pull_?number|page_?id|parent|audience|visibility|site|site_?id|domain|target|destination|account_?id|customer|database|amount|currency|calendar_?id|branch|base|head|team|team_?id)$/i
const TITLE = /^(?:subject|title|name|summary|headline)$/i
const TEXT = /^(?:body|text|content|contents|message|html|html_?body|text_?body|description|comment|markdown|caption|status|note|sql|query|post)$/i
/** Characters that hide, turn round or join what is around them. Shown as what they are, so nothing is sent unseen. */
const UNSEEN = /[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]|[\u{e0000}-\u{e007f}]/gu
export const hiddenIn = (s: string): number => (s.match(UNSEEN) || []).length
export const shown = (s: string): string => s.replace(UNSEEN, '▯')

export interface OutField { label: string; value: string }
export interface OutShown { to: OutField[]; title?: string; text: OutField[]; more: OutField[]; hidden: number }

const label = (key: string): string => {
  const s = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim()
  return /^b?cc$/i.test(s) ? s.toUpperCase().replace('BCC', 'Bcc').replace('CC', 'Cc') : s.charAt(0).toUpperCase() + s.slice(1)
}
const word = (v: unknown): string =>
  typeof v === 'string' ? v
    : Array.isArray(v) && v.every((x) => typeof x === 'string' || typeof x === 'number') ? v.join(', ')
      : Array.isArray(v) && v.length && v.every((x) => typeof fields(x).email === 'string' && Object.keys(fields(x)).length === 1) ? v.map((x) => String(fields(x).email)).join(', ')
        : typeof v === 'object' && v ? JSON.stringify(v, null, 1) : String(v)

/** The thing as a person reads it: to whom, the title, the words, and everything else that goes with it. Nothing is left out. */
export function outShown(payload: string): OutShown {
  let v: unknown
  try { v = JSON.parse(payload) } catch { return { to: [], text: [{ label: 'Content', value: shown(payload) }], more: [], hidden: hiddenIn(payload) } }
  const out: OutShown = { to: [], text: [], more: [], hidden: 0 }
  const put = (input: Record<string, unknown>, inner = ''): void => {
    for (const [key, raw] of Object.entries(input)) {
      if (raw === undefined || raw === null || raw === '') continue
      const inside = fields(raw)
      // One wrapper around the real thing ({ message: { … } }) is opened, once.
      if (!inner && Object.keys(inside).length > 1 && Object.keys(inside).some((k) => TEXT.test(k) || TITLE.test(k) || TO.test(k))) { put(inside, key); continue }
      const value = word(raw)
      out.hidden += hiddenIn(value) + hiddenIn(key)
      const f = { label: shown(inner && !TO.test(key) && !TEXT.test(key) && !TITLE.test(key) ? `${label(inner)}: ${label(key)}` : label(key)), value: shown(value) }
      if (TO.test(key)) out.to.push(f)
      else if (TITLE.test(key) && out.title === undefined && typeof raw === 'string') out.title = f.value
      else if (TEXT.test(key) || value.length > 160) out.text.push(f)
      else out.more.push(f)
    }
  }
  const top = fields(v)
  if (Object.keys(top).length) put(top)
  else out.text.push({ label: 'Content', value: shown(word(v)) })
  return out
}

/** One line for a list: "Mail to anna@example.com: Offer for March". */
export function outLine(i: Pick<OutItem, 'what' | 'payload' | 'serviceName'>): string {
  const s = outShown(i.payload)
  const to = s.to[0]?.value
  const about = s.title || s.text[0]?.value.split('\n')[0] || ''
  const cut = (x: string, n: number): string => (x.length > n ? `${x.slice(0, n - 1)}…` : x)
  return `${outName(i.what)}${to ? ` to ${cut(to, 60)}` : ` over ${i.serviceName}`}${about ? `: ${cut(about, 80)}` : ''}`
}

export const waitingIn = (v: OutboxView | null | undefined): OutItem[] => (v?.items || []).filter((i) => i.state === 'waiting').sort((a, b) => a.at - b.at)

/** What the agent hears when its step is put in the tray. */
export const heldWords = (what: OutWhat, serviceName: string, again = false): string =>
  `${again ? 'This is already in' : 'Not sent yet: this is now in'} the person’s tray “Going out” (${outName(what).toLowerCase()} over ${serviceName}). It leaves when they press Send, and you are told. ` +
  'Do not send it another way and do not try again. Go on with the rest of the work, and say in your reply that it waits there.'

/** What the tray covers, and what it does not. The person reads this in the app. */
export const COVERED = [
  'Mail, messages, posts, comments, invitations, sharing, releases, payments and deletions that an agent starts through a connected service. They wait here at every access level, Full access too.',
  'For a service of an agent’s own Claude account, your press lets the agent send exactly this, once.',
  'Files an agent hands to the people you share a project with. What you hand over yourself goes at once: that was your press.',
  'Buffer and Meta Ads ask in the chat first. What you do not answer there in time waits here.',
]
export const NOT_COVERED = [
  'A service’s tool whose name does not say that it sends. It runs under the chat’s access level, as before.',
  'What an agent sends from a page in a browser, on your screen, or with a program it wrote. Commands that clearly publish, send or reach far beyond the job ask first, but no program can read every command.',
  'Apps that belong to a ChatGPT, Gemini or Grok account itself, where that program does not tell Ensemble before it uses them.',
  'Messages, shared notes and the list of work, with the names of files being changed, in a project you share. They go to the others at once.',
]
