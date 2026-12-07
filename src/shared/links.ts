// Links in replies that point at something on this computer rather than at a web page. Agents
// write them in many shapes, all seen in real replies:
//   [names.md](C:/Users/kerim/research/names.md)        a drive path, forward slashes
//   [HOOKS.md](C:\Users\kerim\studio\HOOKS.md)          a drive path, backslashes
//   [watches.ts:530](/C:/Users/kerim/x/watches.ts:530)  a leading slash and a line number
//   [the note](C:\Helix\Projects\Overhead%20Studio.md)  a space written as %20
//   [the gallery](file:///C:/Users/kerim/out/index.html)
//   [captions](out/captions.txt)                        relative to the chat's folder
// The pure part (no Node): the window uses it to decide what a click does, and the checks test it.

/** A link that is plainly a place on this computer. Such a link must survive the Markdown renderer's URL filter. */
export function isLocalHref(href: string): boolean {
  const h = String(href || '').trim()
  return /^file:/i.test(h) || /^\/?[A-Za-z]:[\\/]/.test(h) || /^\\\\[^\\]/.test(h) || /^~[\\/]/.test(h)
}

/** A link that names something on this computer (absolute, or relative to the chat's folder), or null for a web address, a mail link, an anchor or nothing. */
export function localTarget(href: string, cwd?: string | null): { path: string; line?: number } | null {
  let h = String(href || '').trim()
  if (h.startsWith('<') && h.endsWith('>')) h = h.slice(1, -1).trim()
  if (!h || h.startsWith('#')) return null
  if (/^file:/i.test(h)) h = h.replace(/^file:(\/\/(localhost)?)?/i, '')
  else if (/^[a-z][a-z0-9+.-]*:/i.test(h) && !/^[A-Za-z]:[\\/]/.test(h)) return null
  // An anchor or a query on a file link means nothing on disk.
  h = h.replace(/[?#](?!L\d).*$/, '')
  try {
    h = decodeURIComponent(h)
  } catch {
    /* a lone % stays as it is */
  }
  // /C:/x as written in some links (and by file URLs) is C:/x.
  if (/^\/[A-Za-z]:[\\/]/.test(h)) h = h.slice(1)
  // A line number: file.ts:530, file.ts:530:7, file.ts#L530.
  let line: number | undefined
  const hash = /#L(\d+)(?:-L?\d+)?$/.exec(h)
  const colon = /(\.[\w-]+):(\d+)(?::\d+)?$/.exec(h)
  if (hash) {
    line = Number(hash[1])
    h = h.slice(0, hash.index)
  } else if (colon) {
    line = Number(colon[2])
    h = h.slice(0, colon.index + colon[1].length)
  }
  if (!h) return null
  const absolute = /^[A-Za-z]:[\\/]/.test(h) || /^\\\\/.test(h) || h.startsWith('/') || /^~[\\/]/.test(h)
  if (!absolute) {
    if (!cwd) return null
    const sep = /^[A-Za-z]:/.test(cwd) || cwd.includes('\\') ? '\\' : '/'
    h = `${cwd.replace(/[\\/]+$/, '')}${sep}${h.replace(/^\.[\\/]/, '').replace(/[\\/]/g, sep)}`
  }
  return line ? { path: h, line } : { path: h }
}

/**
 * The pictures a brief names by full path, in the order it names them, each once: a reference photo,
 * a screenshot to reproduce, an earlier version to improve. Windows drive paths (either slash), /C:/,
 * full paths on a Mac or Linux (/Users/…, /home/…) and file: links; a path may contain spaces. The
 * caller checks that each file is there.
 */
export function picturePathsIn(text: string, max = 8): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  // A Windows path has no colon after its drive and no line break: that keeps one path from running into the next.
  const windows = /(?:file:\/\/\/?)?\/?(?<!\w)([A-Za-z]:[\\/][^\n"'`<>|*?()[\]:]*?\.(?:png|jpe?g|webp|gif|bmp))(?!\w|\.\w)/
  // A path from the root on a Mac or Linux: it starts a word (so the slashes inside a web address or
  // "and/or" do not count), or follows file://.
  const posix = /(?:(?<=file:\/\/)|(?<![\w/.:~\\]))(\/[^\n"'`<>|*?()[\]:\\]*?\.(?:png|jpe?g|webp|gif|bmp))(?!\w|\.\w)/
  const re = new RegExp(`${windows.source}|${posix.source}`, 'gi')
  for (const m of String(text || '').matchAll(re)) {
    let p = m[1] ?? m[2]
    try {
      p = decodeURIComponent(p)
    } catch {
      /* kept as written */
    }
    const key = p.replace(/\\/g, '/').toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(p)
    if (out.length >= max) break
  }
  return out
}

/** What clicking a local link does with a file of this name. */
export function linkAction(path: string, label = ''): 'view' | 'copy' | 'show' | 'open' {
  const p = path.toLowerCase()
  if (/\.(png|jpe?g|gif|webp|bmp|svg|mp4|webm|mov|m4v|ogv)$/.test(p)) return 'view'
  // "Copy the captions", "copy the prompt": the words of a text file go on the clipboard.
  if (/^\s*copy\b/i.test(label) && TEXT_EXT.test(p)) return 'copy'
  // Something to download or to run is shown in its folder, never opened or run from a click in a reply.
  if (SHOW_ONLY.test(p)) return 'show'
  return 'open'
}

/** Files whose words can go on the clipboard. */
export const TEXT_EXT = /\.(txt|md|markdown|srt|vtt|ass|csv|tsv|json|ya?ml|toml|xml|html?|css|js|mjs|ts|tsx|jsx|py|sh|log|ini|cfg|rtf)$/i

/** Archives, installers and anything that runs: shown in Explorer or Finder, never started by a click. */
export const SHOW_ONLY = /\.(zip|7z|rar|tar|gz|tgz|bz2|xz|zst|exe|msi|msix|appx|bat|cmd|com|scr|ps1|psm1|vbs|vbe|wsf|wsh|js|jse|hta|cpl|lnk|url|reg|jar|app|dmg|pkg|sh|command|scpt)$/i
