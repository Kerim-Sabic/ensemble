// What is different, in the shape the window shows it: a thing a person would name, and every place it is seen at.

/**
 * new, gone, moved: a part, an entry, a row. reads: other words or numbers. The rest say how it looks otherwise:
 * colour, size (letters, a picture, the room in a button), type (weight, slant, letters), picture, frame (line, corners,
 * shadow), layout (beside each other or below).
 */
export type How = 'new' | 'gone' | 'moved' | 'reads' | 'colour' | 'size' | 'type' | 'picture' | 'frame' | 'layout'

export interface Place {
  /** Its element then and now, from the top. Absent: it was not there, or is not. */
  then?: string
  now?: string
  /** Where it stood, for what is gone: beside this element of now. */
  by?: string
  side?: 'after' | 'before'
  /** A table: its sheet, the row and the column, counted from 0. No row: all of the column. No column: all of the row. */
  sheet?: { then?: number; now?: number }
  row?: { then?: number; now?: number }
  col?: { then?: number; now?: number }
  /** What it said then and says now, shortened. */
  was?: string
  is?: string
}

export interface Thing { how: How[]; places: Place[]; /** For a table: what of it. */ of?: 'row' | 'column' | 'cell' | 'order' | 'sheet' }

const WORD: Record<How, string> = { new: 'New', gone: 'Gone', moved: 'Moved', reads: 'Reads differently', colour: 'Colour', size: 'Size', type: 'Lettering', picture: 'Picture', frame: 'Frame', layout: 'Arranged differently' }
/** What stands on a mark: "Colour and size". */
export function howWords(how: How[]): string {
  const w = how.map((h) => WORD[h])
  return w.length < 2 ? w[0] || '' : `${w.slice(0, -1).join(', ')} and ${w[w.length - 1][0].toLowerCase()}${w[w.length - 1].slice(1)}`
}

/** The quiet line. */
export const countLine = (n: number): string => (n === 1 ? '1 thing changed' : `${n} things changed`)
