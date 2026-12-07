// Pure text helpers of the Cortex reader (no React, no window), so they can be checked in node.
const MEDIA = /\.(png|jpe?g|gif|webp|svg|avif|mp3|wav|m4a|ogg|mp4|webm|mov|pdf)$/i

/** Splits the properties block off. `offset` is the number of lines it took, so line numbers stay the file's own. */
export function splitFrontmatter(raw: string): { body: string; offset: number } {
  const m = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(raw)
  if (!m) return { body: raw, offset: 0 }
  return { body: raw.slice(m[0].length), offset: m[0].split('\n').length - 1 }
}

/** Obsidian's markup, turned into what the reader understands. Pure, so it can be tested. */
export function readable(body: string): string {
  return body
    .replace(/!\[\[([^\]\n]+)\]\]/g, (_m, t: string) => {
      const target = t.split('|')[0].split('#')[0].trim()
      return MEDIA.test(target) ? `![${target.split('/').pop()}](cortex-asset:${encodeURIComponent(target)})` : `*Embedded note: ${target.split('/').pop()}*`
    })
    .replace(/^(>\s*)\[!(\w+)\][+-]?[ \t]*(.*)$/gm, (_m, lead: string, type: string, title: string) => `${lead}[${(title.trim() || type[0].toUpperCase() + type.slice(1)).replace(/[[\]]/g, '')}](cortex-callout:${type})\n${lead.trimEnd()}\n`)
    .replace(/\[\[([^\]|#\n]+)(#[^\]|]*)?(?:\\?\|([^\]]*))?\]\]/g, (_m, target: string, _h: string | undefined, alias: string | undefined) => {
      const text = (alias || target.split('/').pop() || target).trim().replace(/[[\]]/g, '')
      return `[${text}](vault:${encodeURIComponent(target.trim())})`
    })
}

export const slug = (s: string): string => 'cx-' + s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')

