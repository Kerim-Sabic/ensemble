import { useCallback, useEffect, useMemo, useState } from 'react'
import { readProjectScopes, type ProjectScopeRule } from '@shared/project-scope'
import { useStore } from '@/store'
import { folderLabel } from '@/lib/util'
import { CRITERIA } from './compare'
import { exampleProject } from './example-project'
import { canRevert, examplesKey, readExamples, refused, revert, writeExamples, type Changed, type ExampleStore, type Refused, type Undo } from './examples'

/** Said to every part of this window that shows a project's examples, so they all show the same. */
export const SYNC = 'ensemble:studio-examples'
const FULL = 'This window’s storage is full: the change was not kept.'

export interface ProjectExamples {
  /** Why examples are not offered in this chat, or '' when they are. */
  blocked: string
  /** The project as the window names it, and the key it is kept under ('' when blocked). */
  name: string
  project: string
  /** The person's project folder rules (Memory › Project folders), as read now. */
  scopes: ProjectScopeRule[]
  store: ExampleStore
  /** Makes a change and keeps it. Returns '' or why it was not made. A quiet change offers no undo. */
  run(f: (s: ExampleStore) => Changed | Refused, quiet?: boolean): string
  /** The last change made here, which can be taken back. */
  last: Undo | null
  /** Takes the last change back. Returns '' or why it could not be. */
  takeBack(): string
}

/**
 * The creative examples of the chat's project (see example-project.ts for what a project is). Every
 * change reads what is kept first, and an undo is refused once what it touched was changed again, so two
 * parts of the window that change examples in turn never undo each other's work.
 */
export function useExamples(chatId: string): ProjectExamples {
  const chat = useStore((s) => s.chats.find((c) => c.id === chatId))
  const settings = useStore((s) => s.settings)
  const home = useStore((s) => s.env.home)
  const scopes = useMemo(() => readProjectScopes(settings), [settings])
  const { project, blocked, name } = useMemo(() => exampleProject(chat, scopes, (f) => folderLabel(f, home)), [chat, scopes, home])

  const read = useCallback((): ExampleStore => {
    if (!project) return readExamples(null, '')
    try {
      return readExamples(localStorage.getItem(examplesKey(project)), project, CRITERIA)
    } catch {
      return readExamples(null, project)
    }
  }, [project])

  const [store, setStore] = useState<ExampleStore>(read)
  const [last, setLast] = useState<Undo | null>(null)

  useEffect(() => {
    setStore(read())
    setLast(null)
  }, [read])

  useEffect(() => {
    if (!project) return
    const key = examplesKey(project)
    const again = (e: Event): void => {
      const mine = e instanceof StorageEvent ? e.key === key || e.key === null : (e as CustomEvent<string>).detail === key
      if (mine) setStore(read())
    }
    window.addEventListener('storage', again)
    window.addEventListener(SYNC, again)
    return () => {
      window.removeEventListener('storage', again)
      window.removeEventListener(SYNC, again)
    }
  }, [project, read])

  function write(next: ExampleStore): boolean {
    const key = examplesKey(project)
    try {
      // Off with nothing kept leaves nothing behind.
      if (!next.on && !next.examples.length) localStorage.removeItem(key)
      else localStorage.setItem(key, writeExamples(next))
    } catch {
      return false
    }
    setStore(next)
    window.dispatchEvent(new CustomEvent(SYNC, { detail: key }))
    return true
  }

  function run(f: (s: ExampleStore) => Changed | Refused, quiet = false): string {
    if (!project) return blocked
    const r = f(read())
    if (refused(r)) return r.error
    if (!write(r.store)) return FULL
    if (!quiet) setLast(r.undo)
    return ''
  }

  function takeBack(): string {
    if (!last || !project) return ''
    const now = read()
    setLast(null)
    if (!canRevert(now, last)) return 'That example was changed since, so this can no longer be undone.'
    return write(revert(now, last)) ? '' : FULL
  }

  return { blocked, name, project, scopes, store, run, last, takeBack }
}
