// What was made, first on the start page: the newest thing large, as it looks, with one sentence and one next step.
import type { Thing } from '@shared/thing'
import { useStore } from '@/store'
import { folderLabel, relative } from '@/lib/util'
import { openThing, takeStep } from '../thing/act'
import { ThingPicture } from '../thing/ThingPicture'

export function Lead({ thing, fresh }: { thing: Thing; fresh: boolean }) {
  const chat = useStore((s) => s.chats.find((c) => c.id === thing.chatId))
  const home = useStore((s) => s.env.home)
  if (!chat) return null
  const open = (): void => void openThing(thing)
  const words = thing.kind === 'answer' || thing.kind === 'change'
  return (
    <article className="front-lead" data-lead={thing.kind} aria-label={thing.headline}>
      <button type="button" className="front-pic" onClick={open} aria-label={`Open ${thing.name}`}><ThingPicture thing={thing} size="lead" /></button>
      <div className="front-words">
        <h2><button type="button" onClick={open} tabIndex={-1}>{thing.headline}</button></h2>
        {thing.line && <p>{thing.line}</p>}
        <div className="front-foot">
          <button type="button" className="th-step" onClick={() => void takeStep(thing)}>{thing.step.label}</button>
          <button type="button" className="th-quiet" onClick={open}>{words ? 'Read it' : 'Open'}</button>
          <span className="front-when">{fresh && <b>New</b>}{folderLabel(chat.cwd, home)} · {relative(thing.at)}</span>
        </div>
      </div>
    </article>
  )
}

export function Also({ things, unread }: { things: Thing[]; unread: ReadonlySet<string> }) {
  return (
    <section className="front-also" aria-label="Made before" data-n={things.length}>
      {things.map((t) => (
        <button key={t.chatId} type="button" onClick={() => void openThing(t)} title={t.headline} data-also={t.kind}>
          <ThingPicture thing={t} />
          <span className="front-name">{t.shownId ? t.name : t.headline}</span>
          <span className="front-when">{unread.has(t.chatId) && <b>New</b>}{relative(t.at)}</span>
        </button>
      ))}
    </section>
  )
}

/** Beside a question: the thing it is about. Words where there is none yet, so nobody says yes to something unseen without knowing it. */
export function About({ thing, onOpen }: { thing: Thing | null | undefined; onOpen(): void }) {
  if (thing === undefined) return <div className="front-about" aria-hidden />
  if (!thing) return <p className="front-about-none">There is nothing to look at from this job yet.</p>
  return (
    <button type="button" className="front-about" onClick={onOpen} aria-label={`About: ${thing.name}. Open it`}>
      <ThingPicture thing={thing} size="tiny" />
      <span className="min-w-0"><b>{thing.shownId ? thing.name : thing.headline}</b><span>{thing.state === 'growing' ? 'As it stands now' : relative(thing.at)}</span></span>
    </button>
  )
}
