// Reads a command for the rehearsal, far more strictly than src/shared/reach.ts: there a guess is better than nothing,
// here it is not. Every sign has one meaning known here, or there is no rehearsal. Nothing is ever given to a shell.

/** Why there is no rehearsal. Nobody is told; the question looks as it always did. */
export class Unsure extends Error {}

export type Shell = 'sh' | 'ps' | 'cmd'
/** Signs of a pattern, where the shell takes them for one, and PowerShell's comma between two paths. */
export const STAR = '\ue000'
export const ONE = '\ue001'
export const COMMA = '\ue002'
export const PATTERN = /[\ue000\ue001]/
export interface Step { words: string[]; /** Runs whatever the one before it did, only when that worked, or only when it did not. */ when: 'always' | 'ok' | 'bad' }

const RESERVED = /^(?:if|then|else|elif|fi|for|while|until|do|done|case|esac|function|select|time|coproc|foreach|switch|try|catch|return|exit|param|begin|process|end|!|\[\[?|\]\]?|\{|\})$/i
const no = (what: string): never => { throw new Unsure(what) }

class Line {
  readonly out: Step[] = []
  private words: string[] = []
  private word: string | null = null
  private when: Step['when'] = 'always'
  /** Something has to come after `&&` and `||`. */
  private owed = false
  add(s: string): void { this.word = (this.word ?? '') + s }
  get fresh(): boolean { return this.word === null }
  end(): void { if (this.word !== null) { this.words.push(this.word); this.word = null } }
  /** `soft`: the end of a line, which may stand anywhere between two commands. */
  close(next: Step['when'], soft = false): void {
    this.end()
    if (!this.words.length) {
      if (soft) return
      no('an empty command')
    }
    const [first] = this.words
    if (/^[A-Za-z_]\w*\+?=/.test(first) || RESERVED.test(first) || PATTERN.test(first) || first === COMMA) no(`“${first}”`)
    this.out.push({ words: this.words, when: this.when })
    this.words = []
    this.when = next
    this.owed = next !== 'always'
  }
  done(): Step[] {
    this.close('always', true)
    if (this.owed || !this.out.length) no('it ends in the middle')
    return this.out
  }
}

function sh(text: string, home: string): Step[] {
  const l = new Line()
  const at = home.replace(/\\/g, '/')
  const quiet = /(?:&|[12])?>{1,2}[ \t]*(?:\/dev\/null|&[12])(?=[\s;&|]|$)/y
  for (let i = 0; i < text.length;) {
    const c = text[i]
    if (l.fresh) {
      quiet.lastIndex = i
      const r = quiet.exec(text)
      if (r) { i += r[0].length; continue }
      if (c === '#') { while (i < text.length && text[i] !== '\n') i++; continue }
      if (c === '~') { if (!/^~(?:[\s/;&|]|$)/.test(text.slice(i, i + 2))) no('another person’s home'); l.add(at); i++; continue }
    }
    const mine = /^\$(?:HOME(?!\w)|\{HOME\})/.exec(text.slice(i, i + 8))
    if (mine) { l.add(at); i += mine[0].length; continue }
    if (c === '\\') {
      const n = text[i + 1]
      if (n === undefined || n === '\r') no('a line that goes on')
      if (n !== '\n') l.add(n)
      i += 2
    } else if (c === "'") {
      const e = text.indexOf("'", i + 1)
      if (e < 0) no('an open quote')
      l.add(text.slice(i + 1, e))
      i = e + 1
    } else if (c === '"') {
      l.add('')
      for (i++; ; i++) {
        const q = text[i]
        if (q === undefined) no('an open quote')
        if (q === '"') break
        const h = /^\$(?:HOME(?!\w)|\{HOME\})/.exec(text.slice(i, i + 8))
        if (h) { l.add(at); i += h[0].length - 1 } else if (q === '$' || q === '`') no('something that is only worked out while it runs')
        else if (q === '\\' && /[$`"\\]/.test(text[i + 1] || '')) l.add(text[++i])
        else l.add(q)
      }
      i++
    } else if (c === ' ' || c === '\t') { l.end(); i++ } else if (c === '\n') { l.close('always', true); i++ } else if (c === '\r' && text[i + 1] === '\n') i++
    else if (c === ';' && text[i + 1] !== ';') { l.close('always'); i++ } else if (text.startsWith('&&', i)) { l.close('ok'); i += 2 } else if (text.startsWith('||', i)) { l.close('bad'); i += 2 } else if (c === '*') { l.add(STAR); i++ } else if (c === '?') { l.add(ONE); i++ } else if (l.fresh && /^\{\}(?=\s)/.test(text.slice(i, i + 3))) { l.add('{}'); i += 2 } else if (/[`$(){}<>|&;[\]\r!]/.test(c)) no(`“${c}”`)
    else { l.add(c); i++ }
  }
  return l.done()
}

function ps(text: string, home: string): Step[] {
  // PowerShell takes the long dash for a short one and the curved quotes for straight ones.
  if (/[‐-―‘-‟]/.test(text)) no('signs that PowerShell takes for others')
  const l = new Line()
  const quiet = /[12*]?>[ \t]*\$null(?=[\s;|]|$)/iy
  const own = (s: string): string | undefined => /^\$(?:HOME|env:USERPROFILE)(?![\w:])/i.exec(s)?.[0]
  const add = (s: string): void => l.add(s.replace(/\*/g, STAR).replace(/\?/g, ONE))
  for (let i = 0; i < text.length;) {
    const c = text[i]
    if (l.fresh) { quiet.lastIndex = i; const r = quiet.exec(text); if (r) { i += r[0].length; continue } }
    if (c === "'" || c === '"') {
      if (!l.fresh) no('a quote in the middle of a word')
      l.add('')
      for (i++; ; i++) {
        const q = text[i]
        if (q === undefined) no('an open quote')
        if (q === c) { if (text[i + 1] !== c) break; l.add(c); i++; continue }
        const h = c === '"' && own(text.slice(i, i + 20))
        if (h) { l.add(home); i += h.length - 1 } else if (c === '"' && (q === '$' || q === '`')) no('something that is only worked out while it runs')
        else if (q === '[') no('“[”')
        else add(q)
      }
      i++
      if (text[i] !== undefined && !/[\s;,]/.test(text[i])) no('a quote in the middle of a word')
      l.end()
      continue
    }
    const h = own(text.slice(i, i + 20)) ?? /^\$(?:true|false)(?!\w)/i.exec(text.slice(i, i + 7))?.[0]
    if (h && (l.fresh || /^\$[tf]/i.test(h))) { l.add(/^\$(?:true|false)$/i.test(h) ? h.toLowerCase() : home); i += h.length } else if (c === ' ' || c === '\t') { l.end(); i++ } else if (c === '\n') { l.close('always', true); i++ } else if (c === '\r' && text[i + 1] === '\n') i++
    else if (c === ';') { l.close('always', true); i++ } else if (c === ',') { l.end(); l.add(COMMA); l.end(); i++ } else if (/[`$(){}<>|&[\]\r#@%!]/.test(c)) no(`“${c}”`)
    else { add(c); i++ }
  }
  return l.done()
}

function cmd(text: string): Step[] {
  const l = new Line()
  const quiet = /[12]?>[ \t]*nul(?=[\s&]|$)/iy
  for (let i = 0; i < text.length;) {
    const c = text[i]
    if (l.fresh) { quiet.lastIndex = i; const r = quiet.exec(text); if (r) { i += r[0].length; continue } }
    if (c === '"') {
      const e = text.indexOf('"', i + 1)
      if (e < 0 || /[%!]/.test(text.slice(i, e))) no('an open quote, or a name with a value')
      l.add(text.slice(i + 1, e))
      i = e + 1
    } else if (c === ' ' || c === '\t') { l.end(); i++ } else if (text.startsWith('&&', i)) { l.close('ok'); i += 2 } else if (c === '&') { l.close('always'); i++ } else if (/[%^!()<>|,;=\r\n*?]/.test(c)) no(`“${c}”`)
    else { l.add(c); i++ }
  }
  return l.done()
}

/** The commands of a line, one by one. Throws Unsure where a shell could make anything else of it. */
export function read(text: string, shell: Shell, home: string): Step[] {
  if (text.length > 20_000 || /[\0\ue000-\uf8ff]/.test(text)) no('signs that do not belong in a command')
  return shell === 'sh' ? sh(text, home) : shell === 'ps' ? ps(text, home) : cmd(text)
}
