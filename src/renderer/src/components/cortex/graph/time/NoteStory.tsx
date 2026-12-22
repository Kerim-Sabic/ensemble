// "Where did this come from?": one note's story, from its beginning to its last change, in plain words. What is only
// roughly known says so on the line it belongs to.
import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { originWords, storyOf, type CortexTime, type StoryStep, type TimeOrigin } from '@shared/cortex-time'
import { useStore } from '@/store'
import { titleOf, useCortex } from '../../cortexStore'
import { G } from '../graphApi'
import { midDate } from './model'
import { useSharing } from './useTime'
import './time.css'

/** Opens where something came from: the chat, or the study to watch again. A shared chat is only named as that. */
export function OriginLink({ origin, plain }: { origin: TimeOrigin | undefined; plain?: boolean }): ReactNode {
  const chatThere = useStore((s) => !!origin?.chatId && s.chats.some((c) => c.id === origin.chatId))
  if (!origin) return null
  const words = originWords(origin)
  const go = origin.shared || plain ? null : origin.kind === 'study' && origin.studyId ? () => useCortex.getState().watch(origin.studyId!) : origin.kind === 'chat' && chatThere ? () => void useStore.getState().openChat(origin.chatId!) : null
  return go ? (
    <button className="ct-from" onClick={(e) => { e.stopPropagation(); go() }} title={origin.kind === 'study' ? 'Watch this study again' : 'Open this chat'}>{words}</button>
  ) : (
    <span className="ct-from">{words}</span>
  )
}

const KIND: Record<StoryStep['kind'], string> = { written: 'new', changed: 'changed', linked: 'link', links: 'link', unlinked: 'gone', moved: 'moved', gone: 'gone' }

export function StoryList({ steps, onDay, onNote }: { steps: StoryStep[]; onDay?(day: string): void; onNote?(path: string): void }) {
  const [all, setAll] = useState(false)
  // A note changed on many days: its beginning and the latest are what is read first.
  const cut = !all && steps.length > 7 ? [steps[0], ...steps.slice(-5)] : steps
  return (
    <ol className="ct-story">
      {cut.map((s, i) => (
        <li key={i} data-kind={KIND[s.kind]}>
          {s.day ? onDay ? <button className="ct-day tabular" onClick={() => onDay(s.day!)} title="Show that day in the graph">{midDate(s.day)}</button> : <span className="ct-day tabular">{midDate(s.day)}</span> : <span className="ct-day">No date</span>}
          <span className="ct-what">
            {s.text}
            {s.path && <>{' '}{onNote ? <button className="ct-to" onClick={() => onNote(s.path!)}>{titleOf(s.path)}</button> : titleOf(s.path)}</>}
          </span>
          <OriginLink origin={s.origin} />
          {s.how && <small>{s.how}</small>}
          {i === 0 && cut !== steps && <button className="ct-more" onClick={() => setAll(true)}>{steps.length - cut.length} more changes</button>}
        </li>
      ))}
    </ol>
  )
}

/** The story of the note on screen, asked for by itself (the reader's side column, the brain's card). */
export function NoteStory({ path, time, links, compact }: { path: string; time?: CortexTime | null; links?: { path: string; title: string }[]; compact?: boolean }) {
  const sharing = useSharing()
  const [got, setGot] = useState<{ time: CortexTime | null; sharing: string } | undefined>(undefined)
  // Read before it changed who a chat is shared with: not shown again, not even for a moment.
  const own = got?.sharing === sharing ? got.time : undefined
  const rev = useCortex((s) => s.rev)
  useEffect(() => {
    if (time) return
    let live = true
    setGot(undefined)
    const ask = (chats: boolean): Promise<CortexTime | null> => Promise.resolve(G('cortexTime')({ note: path, chats })).catch(() => null)
    void ask(false).then((q) => {
      if (!live) return
      setGot({ time: q, sharing })
      if (q) void ask(true).then((f) => live && f && setGot({ time: f, sharing }))
    })
    return () => {
      live = false
    }
  }, [path, rev, time, sharing])
  const from = time ?? own
  const steps = useMemo(() => (from ? storyOf(from, path, links) : []), [from, path, links])
  if (from === undefined) return <p className="ct-quiet">Looking where it came from…</p>
  if (!steps.length) return <p className="ct-quiet">Nothing is known about where this note came from.</p>
  return (
    <div className="ct-storybox" data-compact={compact || undefined}>
      <StoryList steps={steps} onDay={(d) => useCortex.getState().travel(d)} onNote={(p) => useCortex.getState().open(p)} />
      {from?.chats === 'not yet' && <p className="ct-quiet">Still looking through your chats…</p>}
    </div>
  )
}
