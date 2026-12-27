import type { ReactNode } from 'react'
import { ChevronRight, CircleStop, GitMerge } from 'lucide-react'
import type { Doubt } from '@shared/trace'
import { api, cn } from '@/lib/util'
import { useStore } from '@/store'
import type { MadeThing } from '../result/cards'
import { MadeList } from '../result/MadeCards'
import { besideRepair, type Mended } from './finish'
import { Doubts, StillOpen } from './FinishCard'
import './rows.css'
import './finish.css'

// The end of a job whose result stands on the stage (10.0). First what needs the person, in full: what was stopped,
// what waits for a look, what nobody has shown to be right. Then one line that says what is behind it: the files, the
// code, the checks, and who did what in which time. EndRow works it out; this only draws it.
export function CalmEnd({ chatId, things, status, words, apart, review, keep, repair, doubts, move, open, onOpen, fresh, old, children }: {
  chatId: string
  things: MadeThing[]
  status: 'done' | 'interrupted' | 'error'
  /** What is behind the line: "8 files, tests passed". */
  words: string
  /** What is not in the project yet, in a sentence, and the way to it. */
  apart?: ReactNode
  review?: ReactNode
  /** Keep it as a button, where it is work that comes back. */
  keep?: ReactNode
  /** What the app tried to repair by itself, and how that ended. */
  repair?: Mended
  doubts: Doubt[]
  move?(d: Doubt): { label: string; now?: boolean; run(): void } | null
  open: boolean
  onOpen(): void
  fresh: boolean
  old: boolean
  children: ReactNode
}) {
  return (
    <section className={cn('fin-calm', old && 'fin-calm-old')} data-end-row={status} data-calm-end data-fresh={fresh || undefined} aria-label="What came of it">
      {/* With the stage beside the chat it is not drawn (thing.css): it stands there. Without one, this is the way to it. */}
      {things.length > 0 && <MadeList chatId={chatId} things={things} />}
      {status !== 'done' && <div className="fin-doubt fin-cut"><CircleStop aria-hidden strokeWidth={2} /><span className="fin-words">{status === 'interrupted' ? 'Stopped before it was finished' : 'It ended with an error'}</span></div>}
      {apart && <div className="fin-doubt fin-cut"><GitMerge aria-hidden strokeWidth={2} /><span className="fin-words">{apart}</span>{review}</div>}
      <StillOpen repair={repair} />
      <Doubts doubts={besideRepair(doubts, repair)} move={move} open={open} onOpen={onOpen} />
      {keep && <div className="fin-keep">{keep}</div>}
      <button type="button" className="fold fin-behind" data-behind aria-expanded={open} title={open ? 'Fold it again' : 'Show the files, the code and the checks'} onClick={onOpen}>
        <ChevronRight aria-hidden className={cn('fold-mark', open && 'rotate-90')} strokeWidth={2} />
        <span className="min-w-0">{words}</span>
        <span aria-hidden className="fold-line" />
      </button>
      {children}
    </section>
  )
}

/** Whether the technical part of an answer stands open at once. Asked for where one looks at it, and in the settings. */
export function ShowAlways({ className }: { className: string }) {
  const on = useStore((s) => !!s.settings.showDetails)
  return (
    <button type="button" className={className} data-show-always={on} title={on ? 'The answer stays, and one line under it says what else there is' : 'Files, code and checks stand open at the end of every job. You can change it back here or in the settings.'} onClick={() => void api.updateSettings({ showDetails: !on })}>
      {on ? 'Fold this from now on' : 'Always show this'}
    </button>
  )
}
