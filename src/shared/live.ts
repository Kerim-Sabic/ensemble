// What a step is writing or printing at this very moment, for the live view. It is shown and thrown away: the
// finished row holds the real input and output, so nothing here is saved, read by a model or counted as evidence.

/** How much of a long text travels: its end, which is the part that changes. */
export const LIVE_CHARS = 6000
/** The window hears about one step at most this often. */
export const LIVE_GAP_MS = 120

export type StepLive =
  /** A file being written or changed. `text`: the end of what is written so far. `lines`: how many lines that is in all.
   *  An edit also says what it takes out: `old` is the end of it, `oldLines` how many lines that is. */
  | { kind: 'file'; path?: string; change: 'write' | 'edit' | 'patch'; text: string; lines: number; old?: string; oldLines?: number }
  /** What a command has printed so far: the end of it. */
  | { kind: 'output'; text: string }
  /** The command, search or brief itself, while the model is still writing it: what it is called and who it is for, when it says so. */
  | { kind: 'input'; text: string; title?: string; to?: string }

/** The end of a text, cut at a line where that costs little. */
export function liveTail(text: string, max = LIVE_CHARS): string {
  if (text.length <= max) return text
  const cut = text.slice(-max)
  const line = cut.indexOf('\n')
  return line >= 0 && line < 400 ? cut.slice(line + 1) : cut
}

export const lineCount = (text: string): number => (text ? text.split('\n').length - (text.endsWith('\n') ? 1 : 0) : 0)

const CODES = /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]|[\u0000-\u0007\u000b\u000c\u000e-\u001a\u001c-\u001f]/g

/** Terminal text as it reads on a screen: without colour codes, and a line that was written over shows what it says last. */
export function screenText(raw: string): string {
  const text = raw.replace(CODES, '').replace(/\r\n/g, '\n')
  if (!/[\r\x08]/.test(text)) return text
  return text
    .split('\n')
    .map((line) => {
      const kept = line.endsWith('\r') ? line.slice(0, -1) : line
      return kept.slice(kept.lastIndexOf('\r') + 1).replace(/[^\x08]\x08/g, '').replace(/\x08/g, '')
    })
    .join('\n')
}
