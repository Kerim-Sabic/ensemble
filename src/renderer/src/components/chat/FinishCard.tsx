import type { ReactNode } from 'react'
import { ChevronDown, CircleAlert, CircleCheck, CircleHelp, CircleStop } from 'lucide-react'
import type { Doubt, Fact } from '@shared/trace'
import { cn } from '@/lib/util'
import { FACT_TONE } from '../evidence/Evidence'
import type { MadeThing } from '../result/cards'
import { besideRepair, type Mended } from './finish'
import { MadeList } from '../result/MadeCards'
import './finish.css'
import './repair.css'

// The end of a piece of work that left something behind, as one card under the answer: what was made, how it went,
// what nobody has shown to be right (in words, not as a number), and what to do next. EndRow works it out; this only
// draws it.

/** Doubts written out on the card; the rest is behind the arrow. */
const DOUBTS = 2

/** How a doubt is introduced. What failed, and a step that went wrong, need no introduction. */
const LABEL: Partial<Record<Doubt['kind'], string>> = { unfinished: 'Not finished', gap: 'Not verified', goal: 'Not there yet', said: 'Not verified', untested: 'Not verified' }
/** Facts the doubts say in words. */
export const IN_WORDS = / not (?:verified|finished|run again after changes)$| failed$|^not tested$/

/** The fact that says how many files changed: pressed, it shows which. */
const FILES = /^\d+ files? changed$/

const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

/** What a repair could not do, in full, and what the person can do about it. */
export function StillOpen({ repair }: { repair?: Mended }) {
  if (!repair || repair.met) return null
  return (
    <div className="fin-open">
      <b>{repair.title}.</b>
      {repair.text}
      {repair.move && <div><button type="button" className="fin-ask" title="Puts the request into the message box, for you to read and send" onClick={repair.move.run}>{repair.move.label}</button></div>}
    </div>
  )
}

/** What nobody has shown to be right, each in words, with what can be asked for about it. */
export function Doubts({ doubts, move, open, onOpen }: { doubts: Doubt[]; /** What can be asked for about a doubt, in a word or two. */ move?(d: Doubt): { label: string; now?: boolean; run(): void } | null; open: boolean; onOpen?(): void }) {
  const told = doubts.slice(0, DOUBTS)
  const rest = doubts.length - told.length
  return (
    <>
      {told.map((d) => {
        const failed = d.kind === 'failed'
        const next = move?.(d)
        return (
          <div key={d.text} className="fin-doubt" data-bad={failed || undefined}>
            {failed ? <CircleAlert aria-hidden strokeWidth={2} /> : <CircleHelp aria-hidden strokeWidth={2} />}
            <span className="fin-words" title={d.text}>
              {LABEL[d.kind] ? <><b>{LABEL[d.kind]}: </b>{d.text}</> : upper(d.text)}
              {d.by && <span className="text-ink-3"> · found by {d.by}</span>}
            </span>
            {next && <button type="button" className="fin-ask" title={next.now ? 'The lead is sent to put it right, and it is checked again' : 'Puts the request into the message box, for you to read and send'} onClick={next.run}>{next.label}</button>}
          </div>
        )
      })}
      {rest > 0 && <button type="button" className="fin-rest" onClick={onOpen} aria-expanded={open}>and {rest} more</button>}
    </>
  )
}

export function FinishCard({ chatId, things, status, time, facts, repair, files, apart, doubts, move, open, onOpen, actions, extra, fresh, old, children }: {
  chatId: string
  things: MadeThing[]
  status: 'done' | 'interrupted' | 'error'
  time: ReactNode
  facts: Fact[]
  /** What the app had repaired by itself, or what is still open after it tried. */
  repair?: { title: string; text?: string; met: boolean; move?: { label: string; run(): void } }
  /** How many files changed and where they are, when some are not in the project yet. */
  files?: { text: string; where: string }
  /** What is not in the project yet, in a sentence, or the way to what is left from before. */
  apart?: ReactNode
  doubts: Doubt[]
  /** What can be asked for about a doubt, in a word or two. */
  move?(d: Doubt): { label: string; now?: boolean; run(): void } | null
  open: boolean
  onOpen?(): void
  /** Real buttons, the most useful first. */
  actions?: ReactNode
  /** What can be done with an older one, at the end of its line. */
  extra?: ReactNode
  /** It ended a moment ago, in front of the person. */
  fresh: boolean
  old: boolean
  children?: ReactNode
}) {
  const bad = status === 'done' && (facts.some((f) => f.tone === 'bad') || (!!repair && !repair.met))
  const Icon = status !== 'done' ? CircleStop : bad ? CircleAlert : CircleCheck
  const told = besideRepair(doubts, repair)
  // Said in words right below, so not as a number too.
  const line = (told.length || (repair && !repair.met) ? facts.filter((f) => !IN_WORDS.test(f.text)) : facts).concat(repair?.met ? [{ text: repair.title, tone: 'ok' }] : [])
  return (
    <section className={cn('fin', old && 'fin-old')} data-end-row={status} data-fresh={fresh || undefined} data-things={things.length || undefined} aria-label="What came of it">
      {things.length > 0 && <MadeList chatId={chatId} things={things} within />}
      <div className="fin-body">
        <div className="fin-line">
          <Icon aria-hidden className={cn('fin-icon', status === 'done' && (bad ? 'text-bad' : 'fin-good'))} strokeWidth={2} />
          {time}
          {line.length > 0 && (
            <span className="fin-facts">
              {line.map((f) => onOpen && FILES.test(f.text) ? (
                <span key="files" className={cn('fin-fact', FACT_TONE[f.tone])}>
                  <button type="button" className="fin-files" aria-expanded={open} title={files ? `${files.where}. Press to see which` : 'See which files'} onClick={onOpen}>{files?.text || f.text}</button>
                </span>
              ) : <span key={f.text} className={cn('fin-fact', FACT_TONE[f.tone])}>{upper(f.text)}</span>)}
            </span>
          )}
          {extra}
          {onOpen && (
            <button type="button" className="fin-more" aria-expanded={open} aria-label={open ? 'Hide the record' : 'Show the record: every file, command and check'} title={open ? 'Hide the record' : 'Every file, command and check'} onClick={onOpen}>
              <ChevronDown aria-hidden className={cn(open && 'rotate-180')} strokeWidth={2} />
            </button>
          )}
        </div>
        {apart && <p className="fin-apart">{apart}</p>}
        <StillOpen repair={repair} />
        <Doubts doubts={told} move={move} open={open} onOpen={onOpen} />
        {actions && <div className="fin-acts">{actions}</div>}
      </div>
      {children}
    </section>
  )
}
