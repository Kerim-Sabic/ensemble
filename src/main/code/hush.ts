// Passwords and keys that somebody left in a file: blanked out before its words are taken, so that none of them is kept
// in the app's folder. Every line and place stays where it was. It rather takes one word too many than one too few.

/** Nothing below can match a file without one of these. Most have none. */
const HINT = /passw|pwd|passphrase|secret|token|api[_-]?key|private[_-]?key|access[_-]?key|credential/i
/** `password = "..."`, `apiKey: '...'`, `setToken("...")`, `const secret: string = "..."`. The name ends with the word. */
const GIVEN = /((?:passw(?:or)?d|pwd|passphrase|secret|token|credentials?|(?:api|private|access|secret)[_-]?key)["']?(?:[ \t]{0,8}\??:[ \t]{0,8}[\w<>|?. ]{1,40}?)?[ \t]{0,8}(?:[:=]=?>?|\()[ \t]{0,8})(?:"((?:[^"\\\n]|\\.){1,400})"|'((?:[^'\\\n]|\\.){1,400})'|`([^`$\n]{1,400})`)/gi
/** The same without quotes, as in settings, scripts, notes and comments. */
const BARE = /((?:passw(?:or)?d|pwd|passphrase|secret|token|(?:api|private|access|secret)[_-]?key)[ \t]{0,8}[:=][ \t]{0,8})([^\s"'`$({<[,;]{3,400})/gi
const KEYS = /\b(?:sk-[\w-]{16,400}|gh[pousr]_\w{20,400}|github_pat_\w{20,400}|AKIA[0-9A-Z]{12,40}|AIza[\w-]{20,400}|xox[abprs]-[\w-]{10,400}|eyJ[\w-]{16,4000}\.[\w-]{10,4000}\.[\w-]{1,4000})/g
/** user:password@ in an address. */
const ADDRESS = /(:\/\/[^\s/:@"'`]{1,100}:)([^\s/@"'`]{1,200})(?=@)/g
const BLOCK = '-----BEGIN '

/** Said to a person, not a password: "Enter your password", "Passwords do not match." */
const prose = (s: string): boolean => /^\p{Lu}/u.test(s) && (/^\S+(?:\s+\S+){3}/.test(s) || (/\s/.test(s) && !/[^\p{L}\s.,!?'’:…()-]/u.test(s)))
const blank = (s: string): string => s.replace(/[^\n]/g, ' ')

/** `bare`: a file or a comment in which values stand without quotes. */
export function hush(text: string, bare: boolean): string {
  if (HINT.test(text)) {
    text = text.replace(GIVEN, (all, before: string, a?: string, b?: string, c?: string) => {
      const said = a ?? b ?? c ?? ''
      return prose(said) ? all : before + ' '.repeat(all.length - before.length)
    })
    if (bare) text = text.replace(BARE, (all, before: string) => before + ' '.repeat(all.length - before.length))
  }
  if (text.includes('://')) text = text.replace(ADDRESS, (all, before: string) => before + ' '.repeat(all.length - before.length))
  for (let at = text.indexOf(BLOCK); at >= 0; at = text.indexOf(BLOCK, at + 10)) {
    if (!/^-----BEGIN [A-Z ]{0,40}PRIVATE KEY/.test(text.slice(at, at + 70))) continue
    const end = text.indexOf('-----END ', at)
    const to = end < 0 ? Math.min(text.length, at + 8000) : end
    text = text.slice(0, at) + blank(text.slice(at, to)) + text.slice(to)
  }
  return text.replace(KEYS, blank)
}

/** A string that is a key, a hash or packed data by its looks: letters and digits all through each other. */
export function packed(s: string): boolean {
  if (s.length < 16 || s.length > 400 || /[\s/\\]/.test(s)) return false
  const digits = s.match(/\d/g)?.length || 0
  return digits >= 6 || (digits >= 3 && (s.match(/[a-z]\d|\d[a-z]/gi)?.length || 0) >= 4)
}
