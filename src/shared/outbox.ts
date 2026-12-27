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

/** What goes without waiting: one kind of thing, through one tool, over one account's connection. */
export interface OutRule { service: string; serviceName: string; accountId: string; tool: string; what: OutWhat; at: number }
export interface OutboxView { items: OutItem[]; rules: OutRule[] }
/** What a press names: the thing and what it was when it was shown. */
export interface OutPress { id: string; digest: string }

/** "sendmail", "postmessage", "deletepage": two words written as one. */
const JOINED = /^(send|post|publish|delete|remove|create|update|add|reply|submit)(e?mails?|messages?|sms|tweets?|comments?|posts?|payments?|invites?|issues?|events?|pages?)$/
const parts = (tool: string): string[] =>
  tool.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
    .flatMap((w) => JOINED.exec(w)?.slice(1) ?? [w])

const READS = new Set('get list search read find fetch query describe check view show count lookup look browse inspect explain preview validate estimate verify status history whoami me retrieve summarize analyze analyse compare download export resolve suggest watch follow open'.split(' '))
const DRAFTS = /^(?:draft|drafts)$/
/** Where these stand in the name, something reaches other people whatever stands beside them. */
const LEAVES: [RegExp, OutWhat][] = [
  [/^(?:pay|payment|payout|charge|refund|transfer|purchase|buy|order|checkout|subscribe|donate|donation|payouts|withdraw|withdrawal|money|funds)$/, 'money'],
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
/** Of those, the ones that are never the name of a thing: "delete_list" deletes, "message_list" is a list. */
const FIRM = /^(?:pay|buy|subscribe|donate|withdraw|delete|remove|destroy|purge|erase|wipe|publish|announce|crosspost|retweet|respond|send|notify|unshare|deploy|submit|dial)$/
/** After one of the others, these say that a thing is meant: "payment_methods", "order_history". */
const ABOUT = /^(?:methods?|history|details?|info|types?|templates?|settings|tracking|policy|policies|options?)$/
const WRITES = new Set('create add update edit write upsert set put insert new make schedule reschedule cancel close reopen approve upload modify patch change move launch start enable pause fork request activate deactivate resume boost finalize void renew upgrade downgrade'.split(' '))
/** Writing too, where the service is one that others look at, or the thing is one they are told about. */
const WRITES_THERE = new Set('save transition duplicate copy assign unassign convert link unlink attach restore lock unlock archive unarchive publish mark complete'.split(' '))
/** Says nothing of what it does: { action } does. */
const ANY = /^(?:manage|handle|use|run|call|execute|exec|do|perform|invoke)$/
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
  [/^(?:invoice|invoices|subscription|subscriptions|payment|payments|refund|refunds|coupon|coupons|price|prices|dispute|disputes)$/, 'money'],
]
/** Files are only seen by others where the service itself is a place others look at. */
const CODE_HOSTS = /git|bitbucket|codeberg/i
/** Where a team keeps its work: everything in it is seen by the others at once. */
const SHARED_WORK = /git(?:hub|lab|ea)|linear|notion|atlassian|jira|confluence|asana|monday|clickup|trello|hubspot|intercom|zendesk|shortcut|basecamp|airtable|coda|youtrack|redmine/i
const THERE = /^(?:projects?|initiatives?|milestones?|updates?|status|databases?|documents?|docs?|tasks?|cards?|boards?|items?|epics?|source|sources|view|views|blocks?)$/
const VIDEO = /youtube|vimeo|tiktok|instagram|facebook|linkedin|twitch/i
/** Pages of a browser are on this computer alone. */
const BROWSER = /chrome|browser|playwright|puppeteer|devtools|selenium/i

/** Whether a tool of a service only looks, by its name. What is not plainly that counts as more. */
export function onlyLooks(service: string, tool: string): boolean {
  const words = parts(tool)
  const mine = new Set(parts(service))
  while (words.length > 1 && mine.has(words[0])) words.shift()
  return READS.has(words[0]) && !words.some((w) => WRITES.has(w) || LEAVES.some(([is]) => is.test(w)))
}

const fields = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {})
const HARD = (w: OutWhat | null): boolean => w === 'money' || w === 'delete'

/** What words like these do. The first of them is what is done, as long as it is one. */
function judge(all: string[], service: string, mail: boolean): OutWhat | null {
  const first = all[0]
  if (!first) return null
  const firm = FIRM.test(first)
  if (READS.has(first)) {
    // "fetch_and_send_report": what comes after the "and" is done as well.
    const n = all.findIndex((w, i) => i > 0 && /^(?:and|then)$/.test(w) && (FIRM.test(all[i + 1] || '') || WRITES.has(all[i + 1])))
    if (n > 0) return judge(all.slice(n + 1), service, mail)
    // "open_pull_request", "resolve_comment_thread": made or changed there, not looked at.
    if (first === 'open' && /^(?:pull|pr|issue|ticket|dispute|incident|discussion|merge)$/.test(all[1] || '')) return all[1] === 'dispute' ? 'money' : /^(?:pull|pr|merge)$/.test(all[1]) ? 'code' : 'entry'
    if (first === 'resolve' && SHARED_WORK.test(service) && all.some((w) => /^(?:comment|comments|review|thread|issue|issues|incident|discussion)$/.test(w))) return 'comment'
    return null
  }
  if (!firm && /^(?:read|search|get|list)$/.test(all.at(-1)!)) return null
  if (all.some((w) => DRAFTS.test(w)) && !all.some((w, i) => /^(?:send|publish|schedule|submit|share|promote|merge|pull|pr|release)$/.test(w) || (w === 'post' && !i))) return null
  const there = SHARED_WORK.test(service)
  const at = (is: RegExp): boolean => all.some((w, i) => is.test(w) && !(i === 0 && WRITES.has(w)))
  let seen = SEEN.find(([is]) => all.some((w) => is.test(w)))?.[1]
  if (!seen && ((there && at(THERE)) || (VIDEO.test(service) && at(/^(?:videos?|shorts?|playlists?|thumbnails?|channel)$/)))) seen = there ? 'entry' : 'post'
  if (seen === 'entry' && BROWSER.test(service)) seen = undefined
  const told = there || all.some((w) => /^(?:issues?|tickets?|incidents?)$/.test(w))
  const writes = all.some((w) => WRITES.has(w)) || (told && WRITES_THERE.has(first))
  for (const [is, what] of LEAVES) {
    const n = all.findIndex((w) => is.test(w))
    if (n < 0) continue
    // "add_reaction", "set_message_color": the noun alone, with a writing word before it, is judged below.
    if (what === 'post' && seen === 'message') return 'message'
    if (what === 'message' && (seen === 'mail' || mail)) return 'mail'
    if (n > 0 && !writes && all.slice(0, n).some((w) => READS.has(w))) return null
    return what
  }
  if (/^(?:book|reserve)$/.test(first) && all.length > 1 && !all.some((w) => ABOUT.test(w))) return seen === 'invite' ? 'invite' : 'money'
  if (!writes || !seen) return null
  if (seen === 'code' && !CODE_HOSTS.test(service) && !all.some((w) => /^(?:release|pull|pr|prs|gist|fork)$/.test(w))) return null
  if (seen === 'invite' && all.includes('calendar') && all.length < 3) return null
  return seen
}

/** Whether the name itself says what is done. "manage_message" and "pull_request" do not. */
function says(words: string[]): boolean {
  // "send_request" and "send_query" are how some services name every call, the reading ones too.
  if (/^(?:send|execute|run|make)$/.test(words[0]) && words.length > 1 && words.slice(1).every((w) => /^(?:api|http|https|rest|graphql|request|query|command)$/.test(w))) return false
  if (words.some((w) => FIRM.test(w))) return true
  if (words.length < 2 || ANY.test(words[0])) return false
  if (words.some((w, i) => (WRITES.has(w) && (w !== 'request' || !i)) || WRITES_THERE.has(w))) return true
  const noun = words.some((w) => ABOUT.test(w)) || (words.includes('status') && !/^(?:post|share|tweet)$/.test(words[0]))
  return !noun && /^(?:message|post|order|comment|release|payment|refund|transfer|charge|share|sms|dm|tweet|checkout|broadcast|reply|react|invite|forward|push|merge|purchase|grant|promote|rollback|trash|drop|book|reserve|rsvp)$/.test(words[0])
}

/** What this step would let out, or null when nothing in its name or its words says that it leaves. */
export function goesOut(service: string, tool: string, input?: unknown): OutWhat | null {
  const words = parts(tool)
  // A service often puts its own name first: slack_send_message, buffer_create_post. A word that does something stays.
  const mine = new Set(parts(service))
  while (words.length > 1 && mine.has(words[0]) && !FIRM.test(words[0]) && !WRITES.has(words[0])) words.shift()
  if (!words.length) return null
  const given = fields(input)
  const sql = words.some((w) => /^(?:sql|query|migration|database|db)$/.test(w)) && [given.sql, given.query, given.statement].find((x): x is string => typeof x === 'string')
  if (sql && /\b(?:drop\s+(?:table|schema|database|view)|truncate\b|delete\s+from)/i.test(sql)) return 'delete'
  const mail = given.subject !== undefined || /mail/i.test(service)
  // One tool for reading and writing says which in what it is given: { method: "create" }. Such a field can make the
  // answer stricter. It never takes back what the name says: a service ignores a field it does not know.
  const verbs = [given.method, given.action, given.operation, given.command, given.op, given.verb].filter((x): x is string => typeof x === 'string' && !!x.trim() && x.length < 40)
  const said = says(words)
  const list = [...(said || !verbs.length ? [judge(words, service, mail)] : []), ...verbs.map((v) => judge([...parts(v), ...words], service, mail))]
  return list.find(HARD) ?? list.find((w) => w) ?? null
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
/**
 * Characters that hide, turn round or join what is around them, or that no screen draws: a word can be written in them
 * behind a full stop. Shown as what they are, so nothing is sent unseen. What belongs to a drawn sign (a coloured heart,
 * a family) comes first and is left alone.
 */
const UNSEEN = /(?<=\p{Extended_Pictographic})[\ufe0e\ufe0f]|(?<=[0-9#*])\ufe0f(?=\u20e3)|(?<=\p{Extended_Pictographic}\ufe0f?|\p{Emoji_Modifier})\u200d(?=\p{Extended_Pictographic})|([\p{Default_Ignorable_Code_Point}\p{Co}\p{Bidi_Control}\ufff9-\ufffb\u2800\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f])/gu
export const shown = (s: string): string => s.replace(UNSEEN, (all, bad?: string) => (bad === undefined ? all : '▯'))
export const hiddenIn = (s: string): number => [...s.matchAll(UNSEEN)].filter((m) => m[1] !== undefined).length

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
  else { out.hidden += hiddenIn(word(v)); out.text.push({ label: 'Content', value: shown(word(v)) }) }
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
