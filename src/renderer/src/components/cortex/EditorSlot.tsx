import { lazy, Suspense } from 'react'
import { Spinner } from '../ui'
import type { EditorProps } from './Editor'

const Editor = lazy(() => import('./Editor'))

export type EditorSlotProps = Omit<EditorProps, 'autoFocus' | 'className'>

/** The live-preview editor, loaded when the first note is opened for writing. */
export function EditorSlot(props: EditorSlotProps) {
  return (
    <Suspense fallback={<div className="flex h-40 items-center justify-center gap-2 text-[13px] text-ink-3"><Spinner /> Opening the editor…</div>}>
      <Editor {...props} autoFocus />
    </Suspense>
  )
}
