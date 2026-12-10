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
    .replace(/\[\[([^\]|#\n]*)(#[^\]|]*)?(?:\\?\|([^\]]*))?\]\]/g, (_m, target: string, h: string | undefined, alias: string | undefined) => {
      const head = (h || '').replace(/^#\^?/, '').trim()
      const text = (alias || target.split('/').pop() || head || target).trim().replace(/[[\]]/g, '')
      // The heading rides along after a '#', so a click can land on it ([[#Heading]] alone means this same note).
      return `[${text}](vault:${encodeURIComponent(target.trim() + (head ? '#' + head : ''))})`
    })
}

export const slug = (s: string): string => 'cx-' + s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')

/** "Plan tiers and limits#Enterprise" → { name: "Plan tiers and limits", heading: "Enterprise" }. An empty name means this same note. */
export function splitTarget(target: string): { name: string; heading: string | null } {
  const i = target.indexOf('#')
  return i < 0 ? { name: target.trim(), heading: null } : { name: target.slice(0, i).trim(), heading: target.slice(i + 1).trim() || null }
}

