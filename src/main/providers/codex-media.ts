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
      if (result.shortened && b.text.length <= 65536) result.header ??= b.text
      label = b.text.length <= 96 ? b.text : ''
      continue
    }
    if (typeof b?.data === 'string' && b.data) {
      if (b.type === 'image') {
        result.images++
        const t = /^Frame at (\d+(?:\.\d+)?) seconds\.$/.exec(label)
        if (t && (!result.shortened || !trimmed.test(b.data))) (result.pictureTimes ??= []).push(Number(t[1]))
      } else if (b.type === 'audio') {
        result.sound++
        const t = /^Audio \[(\d+(?:\.\d+)?)s, (\d+(?:\.\d+)?)s\]$/.exec(label)
        if (t && Number(t[2]) > Number(t[1]) && (!result.shortened || !trimmed.test(b.data))) {
          (result.soundTimes ??= []).push([Number(t[1]), Number(t[2])])
        }
      }
    }
    label = ''
  }
}

export function mediaRecord(parts: readonly Block[]): MediaRecord {
  const text = parts.length === 1 && parts[0].type === 'text' && parts[0].text
  const result: MediaRecord = { images: 0, sound: 0, shortened: false }
  if (!text || !text.startsWith(envelope) || !trimmed.test(text)) {
    countBlocks(result, parts)
    return result
  }

  result.shortened = true
  if (text.endsWith('"isError":true}')) return { ...result, failed: true }
  if (text.length > 2 * 1024 * 1024) return result
  try {
    const inner = JSON.parse(text)
    if (inner.isError) return { ...result, failed: true }
    if (!Array.isArray(inner.content)) return result
    countBlocks(result, inner.content)
  } catch {
    // The cut crossed block boundaries. Only recover the intact first header and
    // media types that actually start in the intact prefix, never infer from a request.
    const prefix = text.slice(0, text.search(trimmed))
    const boundary = prefix.indexOf('},{"type":')
    if (boundary < 0 || boundary > 65536) return result
    try {
      const first = JSON.parse(prefix.slice(envelope.length, boundary + 1))
      if (first.type !== 'text' || typeof first.text !== 'string') return result
      result.header = first.text
    } catch { return result }
    result.images = (prefix.match(/\{"type":"image","data":"[a-zA-Z0-9+/]/g) || []).length
    result.sound = (prefix.match(/\{"type":"audio","data":"[a-zA-Z0-9+/]/g) || []).length
  }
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
