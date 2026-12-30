// Questions an agent asked in an ordinary list, answered where they stand: a field under each, and all answers go
// into the message box as one numbered passage. The list looks as it always did until "Answer here" is pressed, and
// it works for any model's reply. Nothing is sent from here.
import { Children, cloneElement, isValidElement, useEffect, useMemo, useRef, type KeyboardEvent, type ReactElement, type ReactNode } from 'react'
import { MessageSquareReply } from 'lucide-react'
import { readQuestions, repliesText, replyWords, YOU_DECIDE, type ListItem, type Question, type Reply } from '@shared/iui-ask'
import { cn } from '@/lib/util'
import { useAskedBefore, useWaitsForMe } from './asked'
import { Do, PutIn, useFollow, useKeepKey, useKept, usePassage } from './kit'

type Kept = { open?: boolean; replies: Record<number, Reply> }
type Shown = { list: ReactNode[]; ordered: boolean; start?: number; className?: string }

/** `before` and `after`: the reply around the list, which says whether its questions are for the reader. */
export function Questions({ items, before, after, ...shown }: { items: ListItem[]; before: string; after: string } & Shown) {
  const asked = useAskedBefore(true)
  const key = JSON.stringify(items)
  const questions = useMemo(() => readQuestions(items, { before, after }, asked), [key, before, after, asked]) // eslint-disable-line react-hooks/exhaustive-deps
  return questions ? <Answerable questions={questions} {...shown} /> : <Plain {...shown} />
}

const Plain = ({ list, ordered, start, className }: Shown): ReactNode => (ordered ? <ol start={start} className={className}>{list}</ol> : <ul className={className}>{list}</ul>)

function Answerable({ questions, ...shown }: { questions: Question[] } & Shown) {
  const source = questions.map((q) => q.name).join('|')
  const [kept, setKept] = useKept<Kept>(useKeepKey('questions', source, 'q'), { replies: {} })
  const passage = usePassage(source, 'q')
  const waits = useWaitsForMe(true)
  const { replies } = kept
  const said = questions.filter((q) => replyWords(replies[q.at])).length
  const text = repliesText(questions, replies, { ordered: shown.ordered, start: shown.start })
  useFollow(passage, text)
  const box = useRef<HTMLDivElement>(null)
  const move = useRef('')
  // Once the person has written on, the questions are past; what they had begun to answer stays within reach.
  const live = waits || (said > 0 && !passage.sent)
  const open = live && !!kept.open

  useEffect(() => {
    const to = move.current
    move.current = ''
    if (to) (box.current?.querySelector(to) as HTMLElement | null)?.focus({ preventScroll: to === '[data-answer-open]' })
  }, [open])

  if (!live) return <Plain {...shown} />
  const show = (on: boolean): void => {
    const next = questions.find((q) => !replyWords(replies[q.at])) || questions[0]
    move.current = on ? `[data-answer="${next.at}"]` : '[data-answer-open]'
    setKept((k) => ({ ...k, open: on }))
  }
  const set = (at: number, r: Reply): void => setKept((k) => ({ ...k, replies: { ...k.replies, [at]: { ...k.replies[at], ...r } } }))
  /** Enter goes on to the next question, and from the last one to the message. */
  const onward = (from: Question): void => {
    const next = questions[questions.indexOf(from) + 1]
    const field = next && (box.current?.querySelector(`textarea[data-answer="${next.at}"]`) as HTMLElement | null)
    if (field) field.focus()
    else if (text) passage.put(text)
  }

  let n = -1
  const list = !open
    ? shown.list
    : shown.list.map((el) => {
        if (!isValidElement(el)) return el
        n++
        const q = questions.find((x) => x.at === n)
        if (!q) return el
        const li = el as ReactElement<{ children?: ReactNode }>
        return cloneElement(li, undefined, ...Children.toArray(li.props.children), <Answer key="answer" q={q} r={replies[q.at]} set={(r) => set(q.at, r)} onward={() => onward(q)} />)
      })

  return (
    <div
      ref={box}
      data-questions
      onKeyDown={(e: KeyboardEvent) => {
        if (e.key !== 'Escape' || !open) return
        e.stopPropagation()
        show(false)
      }}
    >
      <Plain {...shown} list={list} />
      {open ? (
        <div className="-mt-0.5 mb-[1em] flex flex-wrap items-center gap-x-4 gap-y-1.5 pl-[1.65em] text-[12.5px] text-ink-3">
          <span className="min-w-0 flex-1" role="status">
            {said === questions.length ? 'All answered' : `${said} of ${questions.length} answered`}
          </span>
          <span className="flex items-center gap-3.5">
            <Do quiet onClick={() => show(false)}>Close</Do>
            <PutIn passage={passage} text={text} disabled={!said}>
              Add to your message
            </PutIn>
          </span>
        </div>
      ) : (
        <button type="button" data-answer-open onClick={() => show(true)} className="-mt-0.5 mb-[0.8em] ml-[1.1em] flex h-7 items-center gap-1.5 rounded-[8px] px-1.5 text-[12.5px] font-medium text-ink-3 transition-colors hover:bg-hover hover:text-ink">
          <MessageSquareReply className="size-3.5" strokeWidth={1.9} aria-hidden />
          {said ? `Go on answering, ${said} of ${questions.length} done` : 'Answer here'}
        </button>
      )}
    </div>
  )
}

function Answer({ q, r, set, onward }: { q: Question; r: Reply | undefined; set(r: Reply): void; onward(): void }) {
  const chip = (label: string): ReactNode => {
    const on = r?.pick === label
    return (
      <button key={label} type="button" aria-pressed={on} onClick={() => set({ pick: on ? undefined : label })} className={cn('h-[32px] max-w-full shrink-0 truncate rounded-[9px] px-3 text-[13px] font-medium transition-colors', on ? 'bg-ink text-inverse' : 'text-ink-2 shadow-[inset_0_0_0_1px_var(--line-2)] hover:bg-hover hover:text-ink')}>
        {label}
      </button>
    )
  }
  return (
    <div role="group" aria-label={`Your answer: ${q.name}`} className="mt-1.5 mb-3 flex flex-wrap items-start gap-1.5">
      {q.picks.map(chip)}
      <textarea
        data-answer={q.at}
        rows={1}
        value={r?.more || ''}
        aria-label={r?.pick ? `Add a detail to ${r.pick}` : `Your answer: ${q.name}`}
        placeholder={r?.pick ? 'Add a detail' : q.picks.length ? 'Or in your own words' : q.hint || 'Your answer'}
        onChange={(e) => set({ more: e.target.value })}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
          e.preventDefault()
          onward()
        }}
        className="selectable field-sizing-content block max-h-40 min-w-[170px] flex-1 resize-none rounded-[9px] bg-surface px-3 py-[6px] text-[13.5px] leading-[20px] text-ink shadow-[inset_0_0_0_1px_var(--line-2)] transition-shadow outline-none placeholder:text-ink-3 focus:shadow-[inset_0_0_0_1px_var(--line-2),0_0_0_3px_color-mix(in_oklab,var(--link)_18%,transparent)]"
      />
      {!q.picks.includes(YOU_DECIDE) && chip(YOU_DECIDE)}
    </div>
  )
}
