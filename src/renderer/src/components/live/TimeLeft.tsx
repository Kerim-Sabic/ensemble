import { Clock3, Infinity as NoEnd, Plus, Timer } from 'lucide-react'
import type { TimeBox } from '@shared/types'
import { clockTime, leftOf } from '@shared/timebox'
import { useStore } from '@/store'
import { api } from '@/lib/util'
import { Menu, MenuItem, MenuLabel } from '../ui'
import { useEachSecond } from '../team/parts'

/** How much of the time the person gave is left, and a way to change it while the work runs. */
export function TimeLeft({ chatId, align = 'end' }: { chatId: string; align?: 'start' | 'end' }) {
  const box = useStore((s) => s.chats.find((c) => c.id === chatId)?.timeBox)
  return box && !box.ended ? <Chip chatId={chatId} box={box} align={align} /> : null
}

function Chip({ chatId, box, align }: { chatId: string; box: TimeBox; align: 'start' | 'end' }) {
  const run = useStore((s) => s.run)
  const [tone, text] = useEachSecond(() => {
    const l = leftOf(box, Date.now())
    return `${l.tone}|${l.text}`
  }).split('|')
  const more = (minutes: number): void => void run(api.setTimeBox(chatId, Math.max(0, box.at - Date.now()) / 60_000 + minutes))
  return (
    <Menu
      side="top"
      align={align}
      width={220}
      trigger={
        <button type="button" className="ld-left" data-tone={tone} title="The time you gave for this. Nothing is cut off when it is over.">
          <Timer aria-hidden className="size-3.5" strokeWidth={2} />
          {text}
        </button>
      }
    >
      <MenuLabel>{tone === 'over' ? 'Was to be' : 'To be'} ready by {clockTime(box.at)}</MenuLabel>
      <MenuItem icon={<Plus className="size-[15px]" />} onSelect={() => more(10)}>10 more minutes</MenuItem>
      <MenuItem icon={<Clock3 className="size-[15px]" />} onSelect={() => more(30)}>30 more minutes</MenuItem>
      <MenuItem icon={<NoEnd className="size-[15px]" />} hint="Take the time it needs" onSelect={() => void run(api.setTimeBox(chatId, null))}>No time limit</MenuItem>
    </Menu>
  )
}
