// Two changes in one place that the app joined by itself (src/main/joins). What is kept of it is what each of the two
// did to the file, so that a person can look at it later.

export interface JoinedFile {
  /** Relative to the project, with forward slashes. */
  file: string
  /** What was there first changed, and what came in, each as lines taken out and put in. */
  mine: string
  theirs: string
}
/** One time the app did it. */
export interface JoinedOnce { id: string; at: number; words: string; files: JoinedFile[] }

const nameOf = (file: string): string => file.split('/').pop()!
/** The one quiet sentence about it. */
export const joinedWords = (files: string[]): string =>
  files.length === 1 ? `Two changes in ${nameOf(files[0])} were joined.` : files.length === 2 ? `Two changes each in ${nameOf(files[0])} and ${nameOf(files[1])} were joined.` : `Two changes each in ${files.length} files were joined.`
