import { useStore } from '@/store'
import { usePaceLeft } from '@/lib/pace'
import { Tip } from '../ui'
import './pace.css'

/** "about 4 min left", beside the clock. Nothing while too little is known, or when the person gave a time: that one counts then. */
export function PaceLeft({ chatId, dot }: { chatId: string; /** With a dot before it, in a line of text. */ dot?: boolean }) {
  const left = usePaceLeft(chatId)
  const boxed = useStore((s) => {
    const box = s.chats.find((c) => c.id === chatId)?.timeBox
    return !!box && !box.ended
  })
  if (!left || boxed) return null
  return (
    <>
      {dot && <span aria-hidden className="text-ink-3"> · </span>}
      <Tip label={left.tip} side="top">
        <span className="pace-left" tabIndex={0}>{left.text}</span>
      </Tip>
    </>
  )
}
