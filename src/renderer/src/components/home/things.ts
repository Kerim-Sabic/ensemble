import { useEffect, useMemo, useState } from 'react'
import type { Thing } from '@shared/thing'
import { useStore } from '@/store'
import { api } from '@/lib/util'

/** Asked for once in a window's life; after that every change comes by itself (HubEvent 'thing'). */
let asked: Promise<void> | null = null
let known = false
/** How long the page keeps its place for them before it is drawn without. */
const PATIENCE = 300

/** The things of the newest chats. `ready`: they are here, or it has been long enough. */
export function useThings(): { things: Thing[]; ready: boolean } {
  const all = useStore((s) => s.things)
  const chats = useStore((s) => s.chats)
  const [ready, setReady] = useState(known)
  useEffect(() => {
    let on = true
    asked ??= api.things().then((list) => {
      known = true
      useStore.setState((s) => ({ things: { ...Object.fromEntries(list.map((t) => [t.chatId, t])), ...s.things } }))
    }, () => { asked = null })
    void asked.then(() => on && setReady(true))
    const t = setTimeout(() => on && setReady(true), PATIENCE)
    return () => { on = false; clearTimeout(t) }
  }, [])
  const things = useMemo(() => chats.flatMap((c) => (all[c.id] && !c.watchId ? [all[c.id]!] : [])), [all, chats])
  return { things, ready }
}

/** The thing of one chat, asked for when nobody has yet. Undefined while that is on its way. */
export function useThing(chatId: string): Thing | null | undefined {
  const thing = useStore((s) => s.things[chatId])
  useEffect(() => {
    if (!chatId || thing !== undefined) return
    void api.things([chatId]).then(([t]) => useStore.setState((s) => (s.things[chatId] !== undefined ? {} : { things: { ...s.things, [chatId]: t || null } })), () => undefined)
  }, [chatId, thing])
  return thing
}
