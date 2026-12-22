import { useEffect, useRef, useState } from 'react'
import { Paperclip } from 'lucide-react'
import type { Attachment } from '@shared/types'
import { mediaKind } from '@shared/tools'
import { useStore } from '@/store'
import { baseName } from '@/lib/util'
import { composerBus } from './chat/Composer'
import { attachmentsFrom } from './chat/composer/files'

/** Hands files to the message box on screen. False when there is none yet (another view was open). */
function give(files: Attachment[]): boolean {
  const e = new CustomEvent('add-files', { detail: files, cancelable: true })
  composerBus.dispatchEvent(e)
  return e.defaultPrevented
}

/** Where dropped files cannot go: a dialog, a picture or the first steps are in front. */
const covered = (): boolean => {
  const s = useStore.getState()
  return !!s.modal || !!s.viewer || !s.settings.onboarded || !!document.querySelector('[role="dialog"], [role="alertdialog"]')
}

/**
 * Files and folders dropped anywhere in the window go into the message box, whichever page is open. The box itself
 * is a small thing to aim at, and a file let go beside it used to do nothing.
 */
export function DropFiles() {
  const [count, setCount] = useState<number | null>(null)
  const chat = useStore((s) => s.chats.find((c) => c.id === s.chatId)?.title)
  // What was picked up inside the window: the path of a picture, or '' for anything else (a chat on its way to a
  // folder, say). Null while the drag comes from outside.
  const own = useRef<string | null>(null)

  useEffect(() => {
    let gone: ReturnType<typeof setTimeout> | undefined
    const files = (e: DragEvent): boolean => !!e.dataTransfer && (own.current === null ? e.dataTransfer.types.includes('Files') : own.current !== '')
    const end = (): void => {
      clearTimeout(gone)
      setCount(null)
    }
    const over = (e: DragEvent): void => {
      if (!files(e)) return
      e.preventDefault()
      const no = covered()
      e.dataTransfer!.dropEffect = no ? 'none' : 'copy'
      if (no) return end()
      const n = [...e.dataTransfer!.items].filter((i) => i.kind === 'file').length
      setCount(own.current ? 1 : n)
      // The page hears nothing when a drag is given up outside the window, only that it stops coming by.
      clearTimeout(gone)
      gone = setTimeout(end, 400)
    }
    const leave = (e: DragEvent): void => {
      if (!e.relatedTarget) end()
    }
    const drop = (e: DragEvent): void => {
      if (!files(e)) return
      // Without this the window would open the file in place of the app.
      e.preventDefault()
      end()
      if (covered()) return
      // A picture of the chat goes along as the file it is, not as a copy of it.
      if (own.current) return void hand([{ path: own.current, name: baseName(own.current), kind: 'image' }])
      // Only readable during the event itself.
      const kinds = [...e.dataTransfer!.items].filter((i) => i.kind === 'file').map((i) => !!i.webkitGetAsEntry()?.isDirectory)
      void take([...e.dataTransfer!.files], kinds)
    }
    const take = async (dropped: File[], folders: boolean[]): Promise<void> => {
      const s = useStore.getState()
      const { list, lost } = await attachmentsFrom(dropped, folders)
      if (lost) s.toast(lost === 1 ? 'One file could not be read. Save it to a folder first, then drop it from there.' : `${lost} files could not be read. Save them to a folder first, then drop them from there.`, 'warn')
      if (list.length) await hand(list)
    }
    const hand = async (list: Attachment[]): Promise<void> => {
      const s = useStore.getState()
      if (useStore.getState().view !== 'chat') s.setView('chat')
      // The box appears a moment after its page.
      for (let i = 0; i < 40; i++) {
        if (give(list)) return
        await new Promise((r) => setTimeout(r, 50))
      }
      s.toast('The files could not be attached. Open a chat and drop them again.', 'warn')
    }
    const begin = (e: DragEvent): void => {
      const path = (e.target as Element | null)?.closest?.<HTMLElement>('img[data-view-path], [data-view-path] img')?.closest<HTMLElement>('[data-view-path]')?.dataset.viewPath
      own.current = path && mediaKind(path) === 'image' ? path : ''
    }
    // No pointer moves during a drag. So the first one says that it is over, even when the end itself went unheard
    // because what was dragged is gone from the page.
    const done = (): void => { own.current = null }
    window.addEventListener('dragstart', begin, true)
    window.addEventListener('dragend', done, true)
    window.addEventListener('pointermove', done, true)
    window.addEventListener('dragenter', over)
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      clearTimeout(gone)
      window.removeEventListener('dragstart', begin, true)
      window.removeEventListener('dragend', done, true)
      window.removeEventListener('pointermove', done, true)
      window.removeEventListener('dragenter', over)
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [])

  if (count === null) return null
  const them = count > 1
  // It takes the drag itself, so that a mini app or a page inside the window does not get the file instead.
  return (
    <div data-drop-files role="status" className="fixed inset-0 z-[75] flex animate-fade-in items-center justify-center bg-black/22 p-6 shadow-[inset_0_0_0_3px_var(--action)] backdrop-blur-[3px] dark:bg-black/50">
      <div className="flex max-w-[400px] items-center gap-4 rounded-[18px] bg-raised py-4 pr-6 pl-4 shadow-pop">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-[12px] bg-[color-mix(in_srgb,var(--action)_12%,transparent)] text-[var(--action)]">
          <Paperclip className="size-[22px]" strokeWidth={2} />
        </span>
        <div className="min-w-0">
          <div className="text-[16px] font-semibold tracking-[-0.01em]">{them ? `Drop to attach ${count} files` : 'Drop to attach'}</div>
          <div className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-ink-2">
            {them ? 'They go' : 'It goes'} into your {chat ? <>message in “{chat}”</> : 'new message'}
          </div>
        </div>
      </div>
    </div>
  )
}
