import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp } from 'lucide-react'
import { agentKey, focusOf, isBusy, leadOf, useStore } from '@/store'
import { cn } from '@/lib/util'
import { drafts, hasBox } from '../chat/drafts'
import { NO_EXTRAS } from '../chat/composer/extras'
import { useStagePick } from '../stage/pick'
import { askSide, openSide, setSideDraft, useSide } from '../side/thread'

/**
 * One line at the bottom of Live while the chat is not beside it, so a word can reach the team without leaving what
 * is watched. It holds the same draft as the chat's own box. Plain words only: files, ways of working and commands
 * are written in the chat.
 */
export function Say({ chatId }: { chatId: string }) {
  const to = useStore((s) => focusOf(s) || leadOf(s, chatId)?.id)
  const name = useStore((s) => (to ? s.members[to]?.name : undefined))
  const provider = useStore((s) => (to ? s.members[to]?.provider : undefined))
  const busy = useStore((s) => !!to && isBusy(s.agents[agentKey(chatId, to)]))
  const send = useStore((s) => s.send)
  const pick = useStagePick()
  const asking = useSide((s) => s.open === chatId)
  const [text, setText] = useState(() => drafts.get(chatId)?.text || '')
  const [sending, setSending] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  // Files, a goal or a way of working set up in the chat's box: sending from here would leave them behind.
  const [more, setMore] = useState(() => elsewhere(chatId))
  useEffect(() => {
    setText(drafts.get(chatId)?.text || '')
    setMore(elsewhere(chatId))
  }, [chatId])
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`
  }, [text])

  const keep = (value: string): void => {
    setText(value)
    const was = drafts.get(chatId)
    drafts.set(chatId, { attachments: [], extras: NO_EXTRAS, undo: null, ...was, text: value })
  }
  const go = async (): Promise<void> => {
    const words = text.trim()
    if (!words || sending || more || !to) return
    setSending(true)
    setText('')
    drafts.clearBox(chatId)
    // At work: the words reach the work under way, as they would from the chat's box.
    const ok = await send(words, [], undefined, busy ? { steer: true, ...(provider === 'gemini' ? { liveGemini: true } : {}) } : {})
    setSending(false)
    if (!ok) keep(words)
  }

  /** Alt+Enter, as in the chat's own box: what stands here is asked on the side. */
  const aside = (): void => {
    const words = text.trim()
    if (words) keep('')
    openSide(chatId)
    // One that could not be asked waits in the box there.
    if (words) void askSide(chatId, words).then((ok) => ok || setSideDraft(chatId, words))
  }

  return (
    // Under the sheet of a question on the side it is out of sight, and its place is kept.
    <div className={cn('lv-say', asking && 'invisible')}>
      {more ? (
        <button type="button" className="lv-say-more" onClick={() => pick('chat')}>
          Your message has files or options. <b>Send it from the chat</b>
        </button>
      ) : (
        <div className={cn('lv-say-box', text && 'lv-say-full')}>
          <textarea
            ref={box}
            rows={1}
            value={text}
            data-asks-side
            aria-label={`Write to ${name || 'the team'}`}
            placeholder={busy ? `Tell ${name || 'the team'} something while it works` : `Ask ${name || 'the team'}`}
            onChange={(e) => keep(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') e.currentTarget.blur()
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
              e.preventDefault()
              if (e.altKey) aside()
              else void go()
            }}
          />
          <button type="button" className="lv-say-send" aria-label="Send" title="Send (Enter)" disabled={!text.trim() || sending} onClick={() => void go()}>
            <ArrowUp className="size-3.5" strokeWidth={2.4} />
          </button>
        </div>
      )}
    </div>
  )
}

const elsewhere = (chatId: string): boolean => {
  const d = drafts.get(chatId)
  return !!d && hasBox({ ...d, text: '' })
}
