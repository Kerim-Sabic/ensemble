// The box a key is typed or pasted into. What is in it is never in React's state, in the store or in a record: it stays
// in the box until whoever drew the box takes it, and is gone with the box.
import { useImperativeHandle, useRef, useState, type ClipboardEvent, type DragEvent, type Ref } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/util'
import { inputClass } from '../ui'

export interface KeyBoxHandle {
  /** What was typed or pasted, as it was. Empty: nothing yet. */
  value(): string
  clear(): void
  focus(): void
}

export function KeyBox({ ref, id, label, placeholder = 'Type or paste it', describedBy, wrong, disabled, onFilled, className }: {
  ref?: Ref<KeyBoxHandle>
  id?: string
  /** What it is the key for: read out, as the box itself never says what is in it. */
  label: string
  placeholder?: string
  describedBy?: string
  /** The last answer was no. */
  wrong?: boolean
  disabled?: boolean
  /** Whether there is anything in it. Never what. */
  onFilled(filled: boolean): void
  className?: string
}) {
  const box = useRef<HTMLInputElement>(null)
  /** A key of several lines, as it was pasted: a box of one line would run them together. */
  const whole = useRef<string | null>(null)
  const [lines, setLines] = useState(0)

  const hold = (text: string | null, n = 0): void => {
    whole.current = text
    if (box.current) box.current.value = ''
    setLines(n)
    onFilled(!!text)
  }
  useImperativeHandle(ref, () => ({
    value: () => whole.current ?? box.current?.value ?? '',
    clear: () => hold(null),
    focus: () => box.current?.focus(),
  }))

  const taken = (e: ClipboardEvent<HTMLInputElement> | DragEvent<HTMLInputElement>, text: string): void => {
    const bare = text.trim()
    if (!bare) return
    const n = bare.split(/\r\n|\r|\n/).length
    if (n > 1) {
      e.preventDefault()
      return hold(text, n)
    }
    // One line goes in like any other text. What was held goes, and so do the blanks that came along with the copy.
    if (whole.current === null && bare === text) return
    e.preventDefault()
    const el = e.currentTarget
    if (whole.current !== null) hold(null)
    el.setRangeText(bare, el.selectionStart ?? 0, el.selectionEnd ?? el.value.length, 'end')
    onFilled(true)
  }

  return (
    <div className="relative min-w-0">
      <input
        ref={box}
        id={id}
        type="password"
        aria-label={label}
        aria-describedby={describedBy}
        aria-invalid={wrong || undefined}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        disabled={disabled}
        readOnly={lines > 0}
        placeholder={lines ? `A key of ${lines} lines, as you pasted it` : placeholder}
        onInput={(e) => onFilled(!!e.currentTarget.value)}
        onPaste={(e) => taken(e, e.clipboardData.getData('text'))}
        onDrop={(e) => taken(e, e.dataTransfer.getData('text'))}
        onKeyDown={(e) => {
          if (!lines || (e.key !== 'Backspace' && e.key !== 'Delete')) return
          e.preventDefault()
          hold(null)
        }}
        className={cn(inputClass, 'h-8 text-[12.5px]', lines > 0 && 'pr-8 placeholder:text-ink!', className)}
      />
      {lines > 0 && !disabled && (
        <button
          type="button"
          aria-label="Clear the pasted key"
          title="Clear"
          onClick={() => {
            hold(null)
            box.current?.focus()
          }}
          className="absolute top-1/2 right-1.5 flex size-5 -translate-y-1/2 items-center justify-center rounded-full text-ink-3 hover:bg-active hover:text-ink"
        >
          <X aria-hidden className="size-3" />
        </button>
      )}
      <span role="status" className="sr-only">{lines ? `A key of ${lines} lines was pasted.` : ''}</span>
    </div>
  )
}
