// What reach.ts needs to know of other programs' files and options: where curl's values stand, what a Git config and a
// Makefile say. Pure text, no paths are opened here.

/** curl's short options that take a value, joined to it or not: -d@file, -sd @file, -T.env. */
const CURL_TAKES = 'AbcCdDeEFhHKmoPQrtTuUwxXyYz'
/** Long ones, where it matters that what follows is no address. */
const LONG_TAKES = /^--(?:data(?:-\w+)*|json|form(?:-string)?|upload-file|url-query|request|header|user-agent|user|cookie|cookie-jar|output|output-dir|write-out|max-time|connect-timeout|retry(?:-delay|-max-time)?|referer|proxy|cacert|cert|key|resolve|range|limit-rate|config|max-redirs|interface|variable|post-(?:file|data)|body-(?:file|data)|method|tries|timeout|output-document|directory-prefix|user|password)$/
const PS_SWITCH = /^-(?:use(?:basicparsing|defaultcredentials)|skip\w*|passthru|disablekeepalive|allow\w*|resume|verbose|debug|noproxy|preserve\w*)$/i

export interface Asked { opts: [name: string, value: string][]; rest: string[] }

/** The options of curl, wget or PowerShell's web commands with their values, and what stands alone. */
export function webArgs(name: string, args: string[], powershell: boolean): Asked {
  const out: Asked = { opts: [], rest: [] }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (!a.startsWith('-') || a === '-') { out.rest.push(a); continue }
    if (powershell && !a.startsWith('--')) {
      const m = /^(-[a-z]+):([\s\S]+)$/i.exec(a)
      if (m) out.opts.push([m[1].toLowerCase(), m[2]])
      else if (PS_SWITCH.test(a)) out.opts.push([a.toLowerCase(), ''])
      else if (/^-[a-z]{3,}$/i.test(a)) { out.opts.push([a.toLowerCase(), args[i + 1] ?? '']); i++; continue }
      if (m || PS_SWITCH.test(a)) continue
    }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=')
      if (eq > 0) out.opts.push([a.slice(0, eq), a.slice(eq + 1)])
      else if (LONG_TAKES.test(a)) out.opts.push([a, args[++i] ?? ''])
      else out.opts.push([a, ''])
      continue
    }
    if (name !== 'curl') { if (/^-[OoPUeTtwa]$/.test(a)) out.opts.push([a, args[++i] ?? '']); else out.opts.push([a, '']); continue }
    for (let k = 1; k < a.length; k++) {
      if (!CURL_TAKES.includes(a[k])) { out.opts.push([`-${a[k]}`, '']); continue }
      out.opts.push([`-${a[k]}`, a.slice(k + 1) || (args[++i] ?? '')])
      break
    }
  }
  return out
}

/** "example.com/x": an address without its beginning. */
export const bareHost = (s: string): string | null => /^(?:[^@/\s]*@)?((?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?)(?:[/?#]|$)/i.exec(s)?.[1].toLowerCase() ?? (/^((?:\d{1,3}\.){3}\d{1,3}(?::\d+)?)(?:[/?#]|$)/.exec(s)?.[1] ?? null)

/** What a Git config says, by "section.name" in lower case; a subsection stands in between as it is written. */
export function gitConfig(text: string | null): Map<string, string> {
  const out = new Map<string, string>()
  let at = ''
  for (const raw of (text || '').slice(0, 100_000).replace(/\\\r?\n/g, ' ').split(/\r?\n/)) {
    const line = raw.trim()
    const head = /^\[\s*([\w.-]+)(?:\s+"((?:[^"\\]|\\.)*)")?\s*\]/.exec(line)
    if (head) { at = `${head[1].toLowerCase()}${head[2] !== undefined ? `.${head[2]}` : ''}`; continue }
    const m = /^([A-Za-z][\w-]*)\s*=\s*(.*)$/.exec(line)
    if (!m || !at) continue
    const v = m[2].replace(/^"([\s\S]*)"$/, '$1').replace(/\\(["\\])/g, '$1').replace(/\s+[#;][^"']*$/, '').trim()
    out.set(`${at}.${m[1].toLowerCase()}`, v)
  }
  return out
}

/** Settings of Git whose value is a command it runs. */
export const RUNS_IT = /^(?:core\.(?:fsmonitor|pager|editor|sshcommand|askpass|gitproxy)|sequence\.editor|pager\..+|diff\.external|(?:diff|difftool|merge|mergetool|filter)\..+\.(?:command|textconv|cmd|driver|clean|smudge|process)|credential(?:\..+)?\.helper|gpg(?:\..+)?\.program|uploadpack\.packobjectshook)$/i

/** The hooks a Git command runs, in turn. */
export function hooksOf(verb: string, rest: string[]): string[] {
  const no = rest.includes('--no-verify') || (verb === 'commit' && rest.some((a) => /^-[aeqsvS]*n/.test(a)))
  switch (verb) {
    case 'commit': return [...(no ? [] : ['pre-commit']), 'prepare-commit-msg', ...(no ? [] : ['commit-msg']), 'post-commit', ...(rest.includes('--amend') ? ['post-rewrite'] : [])]
    case 'push': return no ? [] : ['pre-push']
    case 'merge': case 'pull': return [...(no ? [] : ['pre-merge-commit']), 'post-merge', ...(rest.some((a) => /^(-r|--rebase)/.test(a)) ? ['pre-rebase', 'post-rewrite', 'post-checkout'] : [])]
    case 'checkout': case 'switch': case 'clone': return ['post-checkout']
    case 'worktree': return rest[0] === 'add' ? ['post-checkout'] : []
    case 'rebase': return [...(no ? [] : ['pre-rebase']), 'post-checkout', 'post-commit', 'post-rewrite']
    case 'cherry-pick': case 'revert': return ['prepare-commit-msg', 'post-commit']
    case 'am': return ['applypatch-msg', 'pre-applypatch', 'post-applypatch']
    default: return []
  }
}
export const BUILT_IN = new Set('add am annotate apply archive bisect blame branch bundle cat-file check-ignore checkout cherry cherry-pick clean clone commit commit-tree config count-objects describe diff diff-tree difftool fetch filter-branch for-each-ref format-patch fsck gc grep gui hash-object help init log ls-files ls-remote ls-tree maintenance merge merge-base mergetool mv name-rev notes pull push range-diff read-tree rebase reflog remote repack replace request-pull reset restore rev-list rev-parse revert rm send-email shortlog show show-ref sparse-checkout stash status submodule switch symbolic-ref tag update-index update-ref verify-commit version whatchanged worktree write-tree lfs'.split(' '))

/** The commands a Makefile runs for these targets, with its names worked out. A line with a name nobody knows is left out. */
export function makeLines(text: string, targets: string[], given: Map<string, string>): string[] {
  const vals = new Map<string, string>()
  const rules = new Map<string, { needs: string[]; lines: string[] }>()
  let open: string[] = []
  let first = ''
  for (const raw of text.slice(0, 200_000).replace(/\\\r?\n[\t ]*/g, ' ').split(/\r?\n/)) {
    if (raw.startsWith('\t')) { for (const t of open) rules.get(t)!.lines.push(raw.slice(1)); continue }
    const line = raw.replace(/(^|\s)#.*$/, '')
    const set = /^\s*(?:export\s+|override\s+)?([A-Za-z_][\w.-]*)\s*(?::{0,3}|\?|\+|!)=\s*(.*)$/.exec(line)
    if (set) { vals.set(set[1], set[2].trim()); continue }
    const rule = /^([^\s:=][^:=]*):{1,2}(?!=)([^;]*)(?:;(.*))?$/.exec(line)
    if (!rule) { if (line.trim() && !/^(?:if|else|endif|include|-include|define|endef|\.)/.test(line.trim())) open = []; continue }
    open = rule[1].trim().split(/\s+/)
    for (const t of open) {
      const had = rules.get(t) || { needs: [], lines: [] }
      had.needs.push(...rule[2].trim().split(/\s+/).filter((x) => x && x !== '|'))
      if (rule[3]) had.lines.push(rule[3])
      rules.set(t, had)
      if (!first && !t.startsWith('.') && !t.includes('%')) first = t
    }
  }
  const fill = (s: string, target: string, depth = 0): string =>
    s.replace(/\$\$/g, '\u0005').replace(/\$@/g, target).replace(/\$(?:\(([\w.-]+)\)|\{([\w.-]+)\})/g, (all, a?: string, b?: string) => {
      const v = given.get(a ?? b!) ?? vals.get(a ?? b!)
      return v === undefined || depth > 8 ? '\u0006' : fill(v, target, depth + 1)
    }).replace(/\u0005/g, depth ? '$$$$' : '$$')
  const out: string[] = []
  const done = new Set<string>()
  const go = (t: string): void => {
    if (done.has(t) || done.size > 60) return
    done.add(t)
    const r = rules.get(t)
    for (const n of r?.needs || []) go(n)
    for (const l of r?.lines || []) { const x = fill(l, t).replace(/^\s*[@+-]+\s*/, ''); if (!/\u0006|\$[<^*?(]/.test(x)) out.push(x) }
  }
  for (const t of targets.length ? targets : [first]) go(t)
  return out
}
