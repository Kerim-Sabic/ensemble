// Where a thing leads: it opens large in the middle, and its one next step is taken. Nothing here sends anything.
import type { Thing } from '@shared/thing'
import { useStore } from '@/store'
import { openReviews } from '@/lib/goto'
import { seedComposer } from '../chat/Composer'
import { showThing } from '../result/engine'
import { growOut } from './grow'
import { largeOf } from './ThingPicture'

const focusBox = (chatId: string): void => {
  setTimeout(() => {
    if (useStore.getState().chatId === chatId) document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus()
  }, 90)
}

/** Opens the thing itself. An answer is the chat; everything else stands on the stage. */
export async function openThing(t: Thing, how: { point?: boolean } = {}): Promise<void> {
  const s = useStore.getState()
  if (t.shownId && t.kind !== 'video') growOut(largeOf(t).path)
  if (t.shownId) showThing(t.chatId, t.shownId, { point: how.point, v: t.older ? t.version : undefined })
  if (s.chatId !== t.chatId) await s.openChat(t.chatId)
  useStore.getState().setView(t.kind === 'answer' ? 'chat' : 'result')
}

export async function takeStep(t: Thing): Promise<void> {
  const step = t.step
  const site = t.kind === 'page' || t.kind === 'app'
  if (step.do === 'change' && site && t.state !== 'growing') return openThing(t, { point: true })
  await openThing(t)
  if (step.do === 'review') return openReviews(t.chatId)
  if (step.do === 'write') return void setTimeout(() => useStore.getState().chatId === t.chatId && seedComposer(step.text), 90)
  focusBox(t.chatId)
}
