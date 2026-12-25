// Code in colours, one line at a time. For windows that show a file while it is being written: each line is
// complete in itself, so only the lines that changed are drawn again. The colours are the ones answers use (.hljs-*).

import hljs from 'highlight.js/lib/common'

const LANGS: Record<string, string> = {
  ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript',
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  py: 'python', pyi: 'python', rb: 'ruby', go: 'go', rs: 'rust', java: 'java', kt: 'kotlin', kts: 'kotlin', swift: 'swift',
  c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', hpp: 'cpp', cs: 'csharp', m: 'objectivec', php: 'php', pl: 'perl', lua: 'lua', r: 'r', vb: 'vbnet',
  css: 'css', scss: 'scss', less: 'less', html: 'xml', htm: 'xml', xml: 'xml', svg: 'xml', vue: 'xml', svelte: 'xml', astro: 'xml',
  json: 'json', jsonc: 'json', jsonl: 'json', yml: 'yaml', yaml: 'yaml', toml: 'ini', ini: 'ini', env: 'ini', cfg: 'ini',
  sh: 'bash', bash: 'bash', zsh: 'bash', ps1: 'bash', sql: 'sql', graphql: 'graphql', gql: 'graphql', md: 'markdown', mdx: 'markdown', diff: 'diff', patch: 'diff',
}

export function langOf(path: string): string | undefined {
  const name = path.split(/[\\/]/).pop() || ''
  if (/^makefile$/i.test(name)) return 'makefile'
  if (/^dockerfile/i.test(name)) return 'bash'
  return LANGS[/\.([\w]+)$/.exec(name)?.[1]?.toLowerCase() || '']
}

const escape = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Past this a text is shown plain: colours are not worth a stutter. */
const MOST = 60_000

/**
 * The closing tags a half-written page still lacks. Without them its markup is not seen as markup: a tag only counts
 * as one when it is closed further on.
 */
export function unclosed(text: string): string[] {
  const seen = new Map<string, number>()
  // Not the last line: the tag on it may still be growing.
  for (const m of text.slice(0, text.lastIndexOf('\n') + 1).matchAll(/<([A-Za-z][\w.]*)(?=[\s>])/g)) if (!seen.has(m[1])) seen.set(m[1], m.index)
  return [...seen].filter(([tag, at]) => !text.includes(`</${tag}`, at)).map(([tag]) => tag).reverse()
}

/** Each line as HTML that stands on its own. The text itself is escaped; the only tags are colour spans. */
export function colourLines(text: string, lang?: string): string[] {
  let html: string
  const n = text.split('\n').length
  try {
    const page = lang === 'typescript' || lang === 'javascript'
    const ends = page && text.length <= MOST && text.includes('<') ? unclosed(text) : []
    html = lang && text.length <= MOST ? hljs.highlight(ends.length ? `${text}\n${ends.map((t) => `</${t}>`).join('\n')}` : text, { language: lang, ignoreIllegals: true }).value : escape(text)
  } catch {
    html = escape(text)
  }
  return splitHtml(html).slice(0, n)
}

/** Cuts coloured HTML at its line ends: what is open at the end of a line is closed there and opened again on the next. */
export function splitHtml(html: string): string[] {
  const out: string[] = []
  const open: string[] = []
  let line = ''
  let from = 0
  for (const m of html.matchAll(/<span[^>]*>|<\/span>|\n/g)) {
    line += html.slice(from, m.index)
    from = m.index + m[0].length
    if (m[0] === '\n') {
      out.push(line + '</span>'.repeat(open.length))
      line = open.join('')
    } else {
      line += m[0]
      if (m[0] === '</span>') open.pop()
      else open.push(m[0])
    }
  }
  out.push(line + html.slice(from))
  return out
}
