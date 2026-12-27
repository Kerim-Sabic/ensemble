// What a document is once it is read: its words, piece by piece, each with the place a person would turn to.

/** page: PDF. part: a stretch under a heading (Word, notes, pages of a site). sheet: rows of a table. slide. mail. picture: a photo, a scan, a screenshot. */
export type PlaceKind = 'page' | 'part' | 'sheet' | 'slide' | 'mail' | 'picture'

export interface Piece {
  kind: PlaceKind
  /** The page, slide or part, from 1. For a sheet its number. */
  n: number
  /** The heading it stands under, the name of the sheet, the title of the slide. */
  name?: string
  /** A page a Word file remembers from when it was last laid out. */
  page?: number
  /** The first row of a sheet's or a table's piece; `row2` is the last. */
  row?: number
  row2?: number
  /** Inside a mail: the attached file these words are from. */
  file?: string
  text: string
}

export interface Doc {
  title: string
  pieces: Piece[]
  /** How many pages, slides or sheets there are. */
  of?: number
  /** Said by the mail itself. */
  from?: string
  date?: string
  /** Pages that are pictures without words. All of them: a scan. */
  pictures?: number
  /** Which ones, from 1. */
  blank?: number[]
  /** Why there is nothing: said to a person. */
  not?: 'picture' | 'locked' | 'broken' | 'kind' | 'large' | 'empty'
}

/** Kinds that are documents wherever they lie. */
export const PAPER = /\.(?:pdf|docx|docm|xlsx|xlsm|pptx|pptm|eml)$/i
/** Kinds that are documents in a folder without a program's source, and part of the program in one with it. */
export const PLAIN = /\.(?:md|markdown|txt|html?|csv|tsv)$/i
/** Read by the computer's own text recognition (see/). */
export const PICTURE = /\.(?:jpe?g|png|webp|bmp|tiff?|gif|heic|heif)$/i
/** Known, and not read: they are named, not passed over. */
export const UNREAD = /\.(?:doc|xls|ppt|msg|odt|ods|odp|rtf|pages|numbers|key|epub)$/i
