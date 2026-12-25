// Did the page itself come back? For the list of sources (sources.ts): "opened" and a quote are said only when it surely did.

const NAMED = /\b(?:curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)\b/i
const GETS = /^(?:curl|wget|invoke-webrequest|invoke-restmethod|iwr|irm)$/i
/** Sending something is not reading a page. */
const SENDS = /^(?:-X.+|--request=.+|--data.*|-d.*|--json|-F.*|--form.*|-T.*|--upload-file|-method|-body|--post-.*|--method=.*)$/
/** Only the headers, a file instead of an answer, or words of the program's own beside the page. */
const ASIDE = /^(?:-[a-zA-Z]*[oOwDviI][a-zA-Z]*|--(?:output|remote-name|write-out|verbose|dump-header|include|trace|head|spider).*|-outfile|(?:1|&)?>.*)$/i
const FAILS = /^(?:-[a-zA-Z]*f[a-zA-Z]*|--fail(?:-with-body)?)$/
/** What a page passes through and still is nothing but its own words. */
const PASSES = /^(?:head|tail|cat|less|more|fold|cut|tr|html2text|w3m|lynx|out-string)$/i
const FINDS = /^(?:grep|egrep|fgrep|rg|findstr|select-string)$/i
/** These can leave out how a page begins, where a missing one says so. */
const PICKS = (name: string, args: string[]): boolean => /^(?:tail|cut)$/i.test(name) || FINDS.test(name) || (/^sed$/i.test(name) && args.some((a) => /[pd]\s*(?:;|$)/.test(a) && !/^s\W/.test(a)))
const BEFORE = /^(?:sudo|time|command|nice|env|timeout|\w+=.*|\d+[smh]?|\$\w+|=)$/i

/** A command line cut into its commands and the programs each hands its output through. Quotes are kept together; null when it cannot be read for sure. */
function linesOf(command: string): string[][][] | null {
  const lines: string[][][] = [[[]]]
  let word: string | null = null
  const end = (): void => { if (word !== null) lines[lines.length - 1].at(-1)!.push(word); word = null }
  // What is written into a file that way is not run.
  const s = command.slice(0, 20_000).replace(/<<-?\s*(['"]?)(\w+)\1[\s\S]*?\n\s*\2(?=\s|$)/g, ' ')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === '"' || c === "'") {
      const to = s.indexOf(c, i + 1)
      if (to < 0 || (c === '"' && /\$\(|`/.test(s.slice(i, to)))) return null
      word = (word ?? '') + s.slice(i + 1, to)
      i = to
    } else if (c === '|' && s[i + 1] !== '|') { end(); lines[lines.length - 1].push([]) }
    else if (c === ';' || c === '\n' || c === '|' || (c === '&' && s[i + 1] === '&')) { end(); lines.push([[]]); if (c !== ';' && c !== '\n') i++ }
    else if (/\s/.test(c)) end()
    else if (c === '`' || (c === '$' && s[i + 1] === '(') || c === '(' || c === ')' || c === '{' || c === '}') { end(); if (c === '`' || c === '$') return null }
    else word = (word ?? '') + c
  }
  end()
  return lines.map((l) => l.filter((x) => x.length)).filter((l) => l.length)
}

const nameOf = (words: string[]): { name: string; args: string[] } => {
  let i = 0
  while (i < words.length - 1 && BEFORE.test(words[i])) i++
  return { name: (words[i] || '').replace(/^.*[\\/]/, '').replace(/\.exe$/i, ''), args: words.slice(i + 1) }
}

/** A sed that only takes something away or picks lines. */
const onlyCuts = (args: string[]): boolean => {
  const said = args.filter((a) => !/^-/.test(a))
  return said.length > 0 && said.every((a) => a.split(';').every((x) => /^\s*(?:(?:\d+|\$)(?:,(?:\d+|\$))?)?\s*[pdq]?\s*$/.test(x) || /^\s*s([/|#,])(?:(?!\1).)*\1[^\p{L}\p{N}]*\1[gimpI]*\s*$/u.test(x)))
}

/** Whether one step of a pipe only lets the page's own words through. */
function passes(name: string, args: string[]): boolean {
  if (/^sed$/i.test(name)) return onlyCuts(args)
  const words = args.filter((a) => !a.startsWith('-') && /[a-z]/i.test(a) && a !== 'text/html' && !/^\d?>/.test(a))
  if (FINDS.test(name)) return words.length <= 1 && !args.some((a) => /^-\w*[crfLl]/.test(a))
  return PASSES.test(name) && (/^(?:tr|cut)$/i.test(name) || !words.length)
}

/**
 * The addresses a command really asks for, not ones it only names. `pure`: what it printed can only be the words of that
 * one page. `whole`: a page that is missing would have said so in what was printed.
 */
export function gets(command: string, addressesIn: (text: string) => string[]): { urls: string[]; pure: boolean; whole: boolean } {
  if (!NAMED.test(command)) return { urls: [], pure: false, whole: false }
  const lines = linesOf(command)
  // One command inside another: it may have asked, and nothing more is claimed.
  if (!lines) return { urls: addressesIn(command), pure: false, whole: false }
  const urls = new Set<string>()
  let pure = lines.filter((l) => !/^(?:cd|set|export)$/i.test(l[0][0])).length === 1
  let whole = true
  for (const [first, ...rest] of lines) {
    const { name, args } = nameOf(first)
    if (!GETS.test(name) || args.some((a) => SENDS.test(a))) continue
    for (const u of addressesIn(args.filter((a) => /^https?:\/\//i.test(a)).join('\n'))) urls.add(u)
    // wget prints a page only when told to, and Invoke-WebRequest only with .Content.
    const printed = /^wget$/i.test(name) ? args.some((a, i) => /^-q?O-$/.test(a) || (/^-q?O$/.test(a) && args[i + 1] === '-')) : /^(?:iwr|invoke-webrequest)$/i.test(name) ? args.includes('.Content') : !args.some((a) => ASIDE.test(a))
    const steps = rest.map(nameOf)
    if (!printed || !steps.every((x) => passes(x.name, x.args))) pure = false
    // Told to fail for a missing page, curl prints nothing of one. The others do so by themselves.
    if (steps.some((x) => PICKS(x.name, x.args)) && /^curl$/i.test(name) && !args.some((a) => FAILS.test(a))) whole = false
  }
  return { urls: [...urls].slice(0, 4), pure: pure && urls.size === 1, whole }
}

/** What a server, or the program that asked, says instead of a page. */
const INSTEAD = /^(?:curl: ?\(\d+\)|wget: |iwr ?:|irm ?:|invoke-\w+ ?:|HTTP\/[\d.]+ [345]\d\d|(?:error:? ?)?[345]\d\d\b[\s:.-]*(?:[A-Z][a-z]+|$)|(?:not found|forbidden|unauthori[sz]ed|access denied|bad gateway|moved permanently|found\.? redirecting|temporary redirect|too many requests|internal server error|service unavailable|page not found|just a moment|sign in|log in|enable javascript)\b)/i
export function pageCameByCommand(output: string, whole: boolean, refused: (title: string) => boolean): boolean {
  const s = output.trim()
  if (!s || !whole || /(?:^|\n)curl: \(\d+\)/.test(s.slice(0, 2000))) return false
  const top = s.slice(0, 4000)
  const title = /<title[^>]{0,200}>([^<]{0,300})/i.exec(top)?.[1]
  if (title && (refused(title) || DOOR.test(title))) return false
  const words = top.replace(/<(?:script|style)\b[^>]{0,400}>[^<]{0,2000}<\/(?:script|style)>/gi, ' ').replace(/<[^>]{0,600}>/g, ' ').replace(/\s+/g, ' ').trim()
  if (!words || INSTEAD.test(words)) return false
  return !/^\{\s*"(?:message|error|errors|status|code|detail)"\s*:/i.test(s)
}

/** A page that stands in front of the one asked for. */
const DOOR = /^(?:sign ?in|log ?in|log ?on|login|anmelden|prijava|before you continue|cookies?\b.{0,20}\bconsent|consent|we value your privacy|your privacy|session expired|continue to\b|subscribe to continue|registration required)\b/i
const DOOR_PATH = /^(?:log-?in|log-?on|sign-?in|sign-?up|signup|auth|authorize|authenticate|oauth2?|sso|saml|consent|session|sessions|challenge|captcha|account-?login|users)$/i
/** Whether the page a browser ended at is not the one it was sent to: a sign-in, a consent wall, or only the site's front page. */
export function door(title: string, at: string, asked?: string): boolean {
  if (DOOR.test(title.trim())) return true
  let u: URL
  let from: URL | null = null
  try {
    u = new URL(at)
    from = asked ? new URL(asked) : null
  } catch {
    return true
  }
  if (!from || (u.hostname === from.hostname && u.pathname === from.pathname)) return false
  if (/^(?:accounts?|auth|login|signin|sso|id|identity|consent|idp)\./i.test(u.hostname) && !/^(?:accounts?|auth|login|signin|sso|id|identity|consent|idp)\./i.test(from.hostname)) return true
  if (u.pathname.split('/').some((p) => DOOR_PATH.test(p)) && !from.pathname.split('/').some((p) => DOOR_PATH.test(p))) return true
  // Where a page is gone, many sites show their front page.
  return /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/?)?$/i.test(u.pathname) && !u.search && from.pathname.length > 1
}

/** Claude's fetch hands the page to a small model and gives its answer. When that says there was nothing to read, there was not. */
export function nothingRead(output: string): boolean {
  const s = output.trim().slice(0, 700)
  return output.length < 2500 && /^(?:I\b|I['’]m\b|unfortunately|sorry|based on|the (?:provided|web|page|content|given|supplied|html)|this (?:page|content))/i.test(s) &&
    /\b(?:appears?|seems?) to be (?:completely |mostly |essentially )?(?:empty|blank)|\b(?:only|just) (?:contains?|includes?|shows?|consists? of) (?:a |an |some |the )?(?:\w+ )?(?:scripts?|javascript|loading|cookie|navigation|css|style)|\bno (?:readable|visible|actual|meaningful|substantive) (?:text|content|information)|\b(?:unable|not able) to (?:access|read|open|load|retrieve|view)\b|\b(?:cannot|can['’]t|could not|couldn['’]t) (?:access|read|open|load|retrieve|view)\b/i.test(s)
}

const OWN = /\b(?:general knowledge|my (?:own )?(?:knowledge|training|understanding)|as far as I know|I (?:am|think|believe|recall|assume|would|could|cannot|can['’]t|don['’]t|recommend|suggest)|I['’]m|check the page itself|not (?:stated|mentioned) (?:on|in) the (?:page|content))\b/i
/** The same answer without the sentences in which that model speaks for itself: they are not the page's words. */
export const withoutOwnWords = (text: string): string => (OWN.test(text) ? text.split(/(?<=[.!?])(?=\s)|(?=\n)/).filter((x) => !OWN.test(x)).join('') : text)
