// One listener for the whole window: a result that is dragged (anything naming its file in data-drag-path or
// data-view-path) goes out as that file, so it can be dropped on the desktop, in a folder or in a mail.
import { api } from './util'

export function installDragOut(): () => void {
  const onDrag = (e: DragEvent): void => {
    if (!(e.target instanceof Element) || e.defaultPrevented) return
    const from = e.target.closest<HTMLElement>('[data-drag-path], [data-view-path]')
    const file = from?.dataset.dragPath || from?.dataset.viewPath
    if (!file) return
    e.preventDefault()
    api.dragOut(file)
  }
  document.addEventListener('dragstart', onDrag)
  return () => document.removeEventListener('dragstart', onDrag)
}
