/** The Codex event stream is a record of a tool call, separate from the model's input.
 * Above ~1 MiB the client replaces the result with a text block containing its JSON
 * with the middle removed. That cut can span several media blocks, or even break JSON.
 * Never replay that text in chat, and never use the shortened data as media. */
type Block = { type: string; data?: string; text?: string }
export type MediaRecord = {
  images: number
  sound: number
  shortened: boolean
  failed?: boolean
  header?: string
  partialImages?: boolean
  pictureTimes?: number[]
  soundTimes?: [number, number][]
}

const trimmed = /…\d+ chars truncated…/
const envelope = '{"content":['

// These labels belong to the following block. Counts, requested windows and fps
// cannot establish a timestamp. Ignore a label separated from its block by a cut.
function countBlocks(result: MediaRecord, blocks: readonly Block[]): void {
  let label = ''
  for (const b of blocks) {
    if (b?.type === 'text' && typeof b.text === 'string') {
      if (result.shortened && b === blocks[0] && b.text.length <= 65536) result.header ??= b.text
      label = b.text.length <= 96 ? b.text : ''
      continue
    }
    if (typeof b?.data === 'string' && b.data) {
      if (b.type === 'image') {
        result.images++
        const t = /^Frame at (\d+(?:\.\d+)?) seconds\.$/.exec(label)
        if (t && Number.isFinite(Number(t[1]))) (result.pictureTimes ??= []).push(Number(t[1]))
      } else if (b.type === 'audio') {
        result.sound++
        const t = /^Audio \[(\d+(?:\.\d+)?)s, (\d+(?:\.\d+)?)s\]$/.exec(label)
        if (t && Number.isFinite(Number(t[2])) && Number(t[2]) > Number(t[1])) {
          (result.soundTimes ??= []).push([Number(t[1]), Number(t[2])])
        }
      }
    }
    label = ''
  }
}

// A large result can be cut between different JSON fields. Keep complete content items
// from either end of the compact MCP envelope. Parse each side separately so a label
// before the cut cannot be paired with a picture or sound block after it. Only the
// intact prefix can supply a page header. Ignore anything that fails to parse.
function readEdges(text: string, cut: RegExpExecArray): MediaRecord {
  const result: MediaRecord = { images: 0, sound: 0, shortened: true }
  const prefix = text.slice(0, cut.index)
  const suffix = text.slice(cut.index + cut[0].length)
  if (trimmed.test(suffix)) return result
  const edge = prefix.endsWith('},') ? prefix.length - 1 : prefix.endsWith('}') ? prefix.length : prefix.lastIndexOf('},{') + 1
  if (edge > envelope.length) {
    try {
      const blocks = JSON.parse(prefix.slice(0, edge) + ']}').content
      if (Array.isArray(blocks)) countBlocks(result, blocks)
    } catch { /* no reliable prefix */ }
    // A partial data block establishes the type only. Do not credit its label.
    const fragment = prefix.slice(edge, edge + 64)
    if (/^,\{"type":"image","data":"[A-Za-z0-9+/]/.test(fragment)) result.images++
    if (/^,\{"type":"audio","data":"[A-Za-z0-9+/]/.test(fragment)) result.sound++
  }
  const start = suffix.indexOf('{"type":')
  if (start < 0 || (start && suffix[start - 1] !== ',')) return result
  try {
    const rest = JSON.parse(envelope + suffix.slice(start))
    if (rest.isError) return { images: 0, sound: 0, shortened: true, failed: true }
    if (Array.isArray(rest.content)) {
      const header = result.header
      countBlocks(result, rest.content)
      result.header = header
    }
  } catch { /* no reliable suffix */ }
  return result
}

export function mediaRecord(parts: readonly Block[]): MediaRecord {
  const text = parts.length === 1 && parts[0].type === 'text' && parts[0].text
  const cut = text && text.startsWith(envelope) && trimmed.exec(text)
  if (!text || !cut) {
    const result: MediaRecord = { images: 0, sound: 0, shortened: false }
    countBlocks(result, parts)
    return result
  }

  if (/"isError":true[,}]/.test(text)) return { images: 0, sound: 0, shortened: true, failed: true }
  if (text.length > 2 * 1024 * 1024) return { images: 0, sound: 0, shortened: true }
  // Even syntactically valid JSON can join two different data blocks across a cut.
  const result = readEdges(text, cut)
  if (result.images) {
    result.partialImages = true
    try {
      // This is the connector's count for this page, not an estimate from fps × time.
      const h = JSON.parse(result.header || '{}')
      if (Array.isArray(h?.window_seconds) && h.window_seconds.length === 2 &&
          Number.isSafeInteger(h.frame_count) && h.frame_count >= result.images && h.frame_count <= 4096) {
        result.images = h.frame_count
        result.partialImages = false
      }
    } catch { /* keep just the visible blocks */ }
  }
  return result
}

export function shortenedReceipt(record: MediaRecord): string {
  const { images, sound } = record
  const counts = [
    images && (record.partialImages ? 'at least ' : '') + images + (images === 1 ? ' frame' : ' frames'),
    sound && 'at least ' + sound + (sound === 1 ? ' audio clip' : ' audio clips'),
  ].filter(Boolean)
  return counts.length ? 'Tool reported ' + counts.join(' and ') + ' (shortened record).' : 'Tool record shortened. Media count unavailable.'
}
