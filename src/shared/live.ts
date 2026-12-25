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
