// The library that colours code, in one copy for answers and for files on the stage. It is large and most starts show
// no code, so it is read when the first piece of code is drawn (or once the window has nothing else to do): until then
// that code stands there plain, with the same words in the same places.
//
// It is also set up once. The plugin used before 10.0 (rehype-highlight) made its three dozen languages anew for every
// text, which took longer than reading most texts does.

import { useSyncExternalStore } from 'react'

type Late = typeof import('./highlight-late')

let late: Late | null = null
let from: (() => Promise<Late>) | null = null
/** Where the library comes from, said once by each window's first file. */
export const coloursFrom = (load: () => Promise<Late>): void => void (from = load)
let coming: Promise<void> | null = null
const waiting = new Set<() => void>()

export const coloursReady = (): boolean => !!late

/** Reads the library, once. Never fails: without it code stays plain, and the next piece of code tries again. */
export function loadColours(): Promise<void> {
  if (!from) return Promise.resolve()
  return (coming ??= from().then(
    (m) => {
      late = m
      for (const f of [...waiting]) f()
    },
    () => void (coming = null),
  ))
}

/** For the Markdown reader: colours the code blocks of a text, when that can be done. */
export const rehypeColour = () => (tree: object): void => late?.tree(tree as Parameters<Late['tree']>[0])

/** Whether a text has a block of code whose language is named: only those are coloured. */
const NAMED = /^[ \t>*+\-\d.)]*(?:`{3,}|~{3,})[ \t]*[\w+#]/m
export const hasCode = (text: string): boolean => NAMED.test(text)

const none = (): (() => void) => () => undefined
const listen = (f: () => void): (() => void) => {
  waiting.add(f)
  void loadColours()
  return () => void waiting.delete(f)
}
/** Whether what a text shows is in its final colours. A text with code asks for them and is drawn again when they are there. */
export const useColours = (code: boolean): boolean => useSyncExternalStore(code && !late ? listen : none, () => !code || !!late)

/** One text in colours, as HTML whose only tags are colour spans. Null while the library is not there; fails when it does not know the language. */
export const coloured = (text: string, language: string): string | null => late && late.html(text, language)
