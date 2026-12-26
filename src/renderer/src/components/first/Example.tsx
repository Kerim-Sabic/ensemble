// What a person without an account sees: something that was written beforehand, says so the whole time, comes together in
// front of them and can really be changed with their own hands. It never pretends to have understood their sentence.
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { exampleFor, FIRST_EXAMPLES, type FirstExample } from '@shared/first'
import { cn } from '@/lib/util'
import { Button } from '../ui'

/** One line that turns into a field when it is pressed. */
function Line({ text, as: As, className, onChange, tried }: { text: string; as: 'h2' | 'h3' | 'p'; className?: string; onChange(t: string): void; tried: boolean }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(text)
  const button = useRef<HTMLButtonElement>(null)
  const back = useRef(false)
  useEffect(() => {
    if (!editing && back.current) { back.current = false; button.current?.focus() }
  }, [editing])
  const close = (keep: boolean): void => {
    back.current = true
    setEditing(false)
    if (keep && value.trim() && value.trim() !== text) onChange(value.trim())
    else setValue(text)
  }
  return (
    <As className={className}>
      {editing ? (
        <textarea
          autoFocus
          rows={Math.max(1, Math.ceil(value.length / 62))}
          aria-label="Change this line"
          value={value}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setValue(e.target.value.replace(/\n/g, ' '))}
          onBlur={() => close(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); close(true) }
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(false) }
          }}
          className="first-field"
        />
      ) : (
        <button ref={button} className={cn('first-line', !tried && 'is-new')} onClick={() => { setValue(text); setEditing(true) }} title="Change this line">{text}</button>
      )}
    </As>
  )
}

const still = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches

export function Example({ ask, onBack, onOwn }: { ask: string; onBack(): void; onOwn(): void }) {
  const fits = useMemo(() => exampleFor(ask), [ask])
  const [x, setX] = useState<FirstExample>(fits || FIRST_EXAMPLES[1])
  const total = 2 + x.parts.reduce((n, p) => n + (p.head ? 1 : 0) + p.lines.length, 0)
  const [shown, setShown] = useState(() => (still() ? total : 0))
  const [changed, setChanged] = useState('')
  const head = useRef<HTMLHeadingElement>(null)
  useEffect(() => head.current?.focus({ preventScroll: true }), [])
  useEffect(() => {
    if (shown >= total) return
    const t = setTimeout(() => setShown((n) => n + 1), shown < 2 ? 420 : 190)
    return () => clearTimeout(t)
  }, [shown, total])
  const ready = shown >= total

  let n = 0
  const line = (text: string, as: 'h2' | 'h3' | 'p', className: string, set: (t: string) => FirstExample) => {
    const at = n++
    return at < shown ? <Line key={at} text={text} as={as} className={className} tried={!!changed} onChange={(t) => { setX(set(t)); setChanged(t) }} /> : null
  }

  return (
    <div className="mx-auto w-full max-w-[680px]">
      <h1 ref={head} tabIndex={-1} className="outline-none">This is what you get</h1>
      <p className="first-lede">
        {fits ? 'An example for a sentence like yours. ' : `Your own sentence needs an account. Until then, here is another one: “${x.ask}” `}
        It was written beforehand. No AI is at work here and nothing leaves this computer.
      </p>
      <article className="first-paper" aria-label={`Example: ${x.title}`} aria-busy={!ready}>
        <span className="first-badge">Example</span>
        {line(x.title, 'h2', 'first-title', (title) => ({ ...x, title }))}
        {line(x.lede, 'p', 'first-sub', (lede) => ({ ...x, lede }))}
        {x.parts.map((p, i) => (
          <div key={i}>
            {p.head && line(p.head, 'h3', 'first-head', (t) => ({ ...x, parts: x.parts.map((q, k) => (k === i ? { ...q, head: t } : q)) }))}
            {p.lines.map((l, j) => line(l, 'p', 'first-text', (t) => ({ ...x, parts: x.parts.map((q, k) => (k === i ? { ...q, lines: q.lines.map((m, y) => (y === j ? t : m)) } : q)) })))}
          </div>
        ))}
      </article>
      <p className="first-turn" role="status">
        {!ready ? 'Being put on the page…' : changed ? 'Changed. With your own account you click a line and say what you want. The rest is done for you.' : 'Your turn: click any line and change it.'}
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" onClick={onBack}><ArrowLeft className="size-4" /> Back to my sentence</Button>
        <Button variant={changed ? 'primary' : 'secondary'} size="lg" onClick={onOwn}>Now with my own account <ArrowRight className="size-4" /></Button>
      </div>
    </div>
  )
}
