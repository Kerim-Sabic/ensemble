// Puts a ready request in the message box, after what is already there, for the person to read and send. Nothing is
// ever sent from here.
import { useStore } from '@/store'
import { NO_EXTRAS } from './composer/extras'
import { drafts } from './drafts'

export async function intoMessage(chatId: string, text: string): Promise<void> {
  // Only fetched when pressed: the message box brings much of the window with it.
  const { composerBus } = await import('./Composer')
  const s = useStore.getState()
  const have = drafts.get(chatId)
  // Pressed twice: once is enough.
  if (have?.text.includes(text)) return s.toast('It is in your message already. Send it when you are ready.')
  // The box is there beside the view on a wide window: it takes the words itself.
  const taken = !composerBus.dispatchEvent(new CustomEvent('studio-review', { cancelable: true, detail: { chatId, text } }))
  if (!taken) {
    drafts.set(chatId, { attachments: have?.attachments || [], extras: have?.extras || NO_EXTRAS, undo: have?.undo ?? null, text: have?.text ? have.text + '\n\n' + text : text })
    // No box on screen: go to it. Beside the view it stays where it is.
    s.setView('chat')
  }
  s.toast('Added to your message. Send it when you are ready.')
}
