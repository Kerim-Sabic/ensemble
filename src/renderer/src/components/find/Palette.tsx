// Ctrl+K: one box that finds everything there ever was here (10.0, G22). The words go to the engine in src/main/find with
// every letter; its answer, with the window's settings in it, is one list. Nothing typed: the chats of late and ways on.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Command } from 'cmdk'
import { File, FileText, MessageSquare, MessageSquareText, NotebookText, Search, Settings2 } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { groups, together, wordsAt, type FindAnswer, type FindHit, type OwnDoc } from '@shared/find'
import { useStore } from '@/store'
import { useKeysBack } from '@/lib/keys-back'
import { api, baseName, cn, relative } from '@/lib/util'
import { Orb } from '../Orb'
import { KIND_ICON } from '../result/Views'
import { findSettings } from '../settings/find'
import { SETTINGS } from '../settings/list'
import { Kbd } from '../ui'
import { commandsNow, type ShownCommand } from './commands'
import { openHit } from './open'

const itemClass =
  'flex min-h-10 cursor-default items-center gap-3 rounded-[10px] px-3 text-[13.5px] text-ink outline-none data-[selected=true]:bg-hover [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-ink-3'
const KIND_WORD: Partial<Record<FindHit['kind'], string>> = { note: 'Note', set: 'Setting' }

function Hint({ keys }: { keys: string[] }) {
  return <span className="flex shrink-0 gap-1">{keys.map((k) => <Kbd key={k} className="px-1.5 py-0 text-[11px]">{k}</Kbd>)}</span>
}

/** The words that were found stand out by their weight: a list full of colour is hard to read. */
function Marked({ text, marks }: { text: string; marks?: [number, number][] }) {
  if (!marks?.length) return <>{text}</>
  const out: ReactNode[] = []
  let at = 0
  for (const [from, to] of marks) {
    out.push(text.slice(at, from), <b key={from} className="font-semibold text-ink">{text.slice(from, to)}</b>)
    at = to
  }
  return <>{out}{text.slice(at)}</>
}

function Sign({ hit, command }: { hit: FindHit; command?: ShownCommand }) {
  const [gone, setGone] = useState(false)
  const said = useStore((s) => (hit.kind === 'said' && !hit.user ? s.members[hit.accountId!] : undefined))
  if (hit.pic && !gone) return <img src={api.fileUrl(hit.pic)} alt="" loading="lazy" decoding="async" onError={() => setGone(true)} className="h-9 w-12 rounded-[7px] bg-surface-2 object-cover object-top shadow-card" />
  if (command) return command.icon
  if (said) return <Orb account={said} size={16} />
  const Icon = hit.kind === 'made' ? KIND_ICON[hit.made!] : hit.kind === 'chat' ? MessageSquare : hit.kind === 'said' ? MessageSquareText : hit.kind === 'note' ? NotebookText : hit.kind === 'doc' ? FileText : hit.kind === 'file' ? File : Settings2
  return <Icon />
}

/** Only in a measuring run (scripts/visual/find10.mjs puts the list there): when each step of a letter was. */
const note = (typed: string, step: string, steps?: number[]): void => { (window as { __findSteps?: unknown[] }).__findSteps?.push([typed, step, performance.timeOrigin + performance.now(), steps]) }

/** Lately, how long ago; before that the day, and the year when it is another one. */
const when = (at: number): string => (new Date(at).getFullYear() === new Date().getFullYear() ? relative(at) : new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }))

/** Every answer brings new hits; a line that would look the same is not drawn again. */
const drawnOf = (h: FindHit): string => JSON.stringify([h.key, h.title, h.marks, h.text, h.textMarks, h.where, h.at, h.pic, h.itemId])

const Row = memo(function Row({ hit, command, page, onPick }: { hit: FindHit; command?: ShownCommand; page?: string; onPick(h: FindHit): void }) {
  const text = command ? command.more : hit.text
  const aside = [hit.kind === 'said' ? '' : KIND_WORD[hit.kind], hit.kind === 'set' ? page : '', hit.kind === 'chat' ? hit.where : '', hit.at && hit.kind !== 'file' ? when(hit.at) : ''].filter(Boolean).join(' · ')
  const where = hit.kind === 'made' || hit.kind === 'note' || hit.kind === 'doc' || hit.kind === 'file' ? hit.where : ''
  return (
    <Command.Item value={hit.key} onSelect={() => onPick(hit)} className={cn(itemClass, (text || where) && 'py-1.5')} data-hit={hit.kind}>
      <span className="grid w-12 shrink-0 place-items-center"><Sign hit={hit} command={command} /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate"><Marked text={command?.label || hit.title} marks={command && command.label !== hit.title ? undefined : hit.marks} /></span>
        {(text || where) && (
          <span className="block truncate text-[12px] leading-[1.45] text-ink-3">
            {where && <span>{where}</span>}
            {where && text && ' · '}
            {text && <Marked text={text} marks={command ? undefined : hit.textMarks} />}
          </span>
        )}
      </span>
      {command?.keys ? <Hint keys={command.keys} /> : aside && <span className="shrink-0 text-[12px] text-ink-3">{aside}</span>}
    </Command.Item>
  )
}, (a, b) => a.command === b.command && a.page === b.page && a.onPick === b.onPick && drawnOf(a.hit) === drawnOf(b.hit))

/** Until the first answer is there: what the window knows by itself. */
function nearby(typed: string, own: readonly OwnDoc[]): FindHit[] {
  const asked = wordsAt(typed).map((x) => x.w)
  const hits: FindHit[] = []
  if (asked.length) for (const o of own) if (o.kind === 'cmd') {
    const has = wordsAt(o.title).map((x) => x.w)
    if (asked.every((a) => has.some((w) => w.startsWith(a)))) hits.push({ key: o.key, kind: 'cmd', title: o.title, marks: [], score: 0.8 })
  }
  return hits
}

export function Palette() {
  const modal = useStore((s) => (s.modal?.kind === 'palette' ? s.modal : null))
  const setModal = useStore((s) => s.setModal)
  const back = useKeysBack(!!modal)
  return (
    <Dialog.Root open={!!modal} onOpenChange={(o) => !o && setModal(null)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 animate-fade-in bg-black/22 backdrop-blur-[3px] dark:bg-black/50" />
        <Dialog.Content
          onCloseAutoFocus={back}
          className="no-drag fixed top-[12vh] left-1/2 z-[60] w-[660px] max-w-[92vw] -translate-x-1/2 animate-pop overflow-hidden rounded-[18px] bg-raised shadow-pop outline-none"
        >
          <Dialog.Title className="sr-only">Search and commands</Dialog.Title>
          <Dialog.Description className="sr-only">Find anything: chats and what was said in them, things that were made, notes, files, settings and commands</Dialog.Description>
          <Box first={modal?.words || ''} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function Box({ first }: { first: string }) {
  const [query, setQuery] = useState(first)
  const [found, setFound] = useState<{ of: string; hits: FindHit[]; reading?: boolean } | null>(null)
  const [picked, setPicked] = useState('')
  // Enter came before the answer to the last letter: it is for the answer.
  const enter = useRef(false)
  const typedNow = useRef(first)
  const answered = useRef('')
  const commands = useMemo(commandsNow, [])
  const byId = useMemo(() => new Map(commands.map((c) => [`cmd:${c.id}`, c])), [commands])
  const pages = useMemo(() => new Map(SETTINGS.map((x) => [`set:${x.label}`, x.page as string])), [])
  const own = useMemo<OwnDoc[]>(() => [
    ...commands.map((c) => ({ key: `cmd:${c.id}`, kind: 'cmd' as const, title: c.label, words: c.words })),
    ...SETTINGS.map((x) => ({ key: `set:${x.label}`, kind: 'set' as const, title: x.label, words: [...(x.also || []), x.words].join(' ') })),
  ], [commands])

  useEffect(() => {
    document.documentElement.dataset.modal = 'true'
    return () => { delete document.documentElement.dataset.modal }
  }, [])

  const pick = useRef((h: FindHit): void => {
    const c = byId.get(h.key)
    useStore.getState().setModal(null)
    if (c) c.run()
    else void openHit(h, typedNow.current)
  }).current

  const take = useRef((typed: string, a: FindAnswer | null): void => {
    if (typed !== typedNow.current) return
    const hits = together(a?.hits || nearby(typed, own), findSettings(typed).slice(0, 5).map((x) => ({ key: `set:${x.setting.label}`, title: x.setting.label, all: x.all })))
    const drawn = groups(hits).flatMap((g) => g.hits)
    // The same words answered again, with more read: the line stays the one it was.
    if (answered.current !== typed) setPicked(drawn[0]?.key || '')
    if (a) answered.current = typed
    setFound({ of: typed, hits, reading: a?.reading })
    if (a && enter.current) { enter.current = false; if (drawn[0]) pick(drawn[0]) }
  }).current

  // Opened once; the first letters may already wait for it.
  const ready = useRef<Promise<unknown> | null>(null)
  useEffect(() => {
    const { chatId } = useStore.getState()
    ready.current = api.findOpen(own, chatId).catch(() => undefined)
  }, [own])
  useEffect(() => {
    const typed = query.trim()
    typedNow.current = typed
    enter.current = false
    answered.current = ''
    if (!typed) { setFound(null); setPicked(''); return }
    let live = true, isIn = false, again: ReturnType<typeof setTimeout> | undefined
    const ask = async (): Promise<void> => {
      await ready.current
      if (!live) return
      note(typed, 'asked')
      const a = await api.findAll(typed, useStore.getState().chatId).catch(() => null)
      if (!live || (!a && isIn)) return
      isIn = true
      note(typed, 'answered', a?.steps)
      take(typed, a)
      if (a?.reading) again = setTimeout(() => void ask(), 700)
    }
    void ask()
    // The thread is only starting: what the window knows itself does not wait for it.
    const soon = setTimeout(() => { if (live && !isIn) take(typed, null) }, 90)
    return () => { live = false; clearTimeout(again); clearTimeout(soon) }
  }, [query, take])

  useLayoutEffect(() => { if (found) note(found.of, 'in the page') }, [found])

  const typed = !!query.trim()
  return (
    <Command shouldFilter={false} loop={false} label="Search and commands" value={picked} onValueChange={setPicked}>
      <div className="flex h-[52px] items-center gap-3 border-b border-line px-4">
        <Search className="size-[17px] text-ink-3" />
        <Command.Input
          autoFocus
          value={query}
          onValueChange={setQuery}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing || !typed || found?.of === query.trim()) return
            e.preventDefault()
            enter.current = true
          }}
          placeholder="Find anything: “the flyer from October”"
          className="selectable h-full flex-1 bg-transparent text-[15px] outline-none placeholder:text-ink-3"
        />
      </div>
      <Command.List data-of={found?.of} className="max-h-[min(62vh,560px)] overflow-y-auto p-2 [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-ink-3">
        {typed ? found && <Found hits={found.hits} reading={found.reading} commands={byId} pages={pages} onPick={pick} /> : <Start commands={commands} onPick={pick} />}
      </Command.List>
    </Command>
  )
}

const Found = memo(function Found({ hits, reading, commands, pages, onPick }: { hits: FindHit[]; reading?: boolean; commands: Map<string, ShownCommand>; pages: Map<string, string>; onPick(h: FindHit): void }) {
  const parts = groups(hits)
  return (
    <>
      {!hits.length && <p className="px-3 py-8 text-center text-[13px] text-ink-3">{reading ? 'Still looking…' : 'Nothing matches that. Try fewer words, or other ones.'}</p>}
      {parts.map((g) => (
        <Command.Group key={g.name} heading={parts.length > 1 ? g.name : undefined}>
          {g.hits.map((h) => <Row key={h.key} hit={h} command={commands.get(h.key)} page={pages.get(h.key)} onPick={onPick} />)}
        </Command.Group>
      ))}
      {reading && hits.length > 0 && <p className="px-3 pt-2 pb-1 text-[12px] text-ink-3">Still reading. More may join.</p>}
    </>
  )
})

/** Nothing typed: the chats of late, and ways on. Everything else is there as soon as its first letters are. */
const Start = memo(function Start({ commands, onPick }: { commands: ShownCommand[]; onPick(h: FindHit): void }) {
  // As they were when it opened: a list does not move under the hand.
  const chats = useMemo(() => useStore.getState().chats.slice(0, 5), [])
  const line = (c: ShownCommand): ReactNode => (
    <Command.Item key={c.id} value={`cmd:${c.id}`} className={cn(itemClass, 'h-10')} onSelect={() => onPick({ key: `cmd:${c.id}`, kind: 'cmd', title: c.label, marks: [], score: 1 })}>
      {c.icon} <span className="flex-1">{c.label}</span> {c.keys && <Hint keys={c.keys} />}
    </Command.Item>
  )
  const here = commands.filter((c) => c.first === 'chat')
  return (
    <>
      {chats.length > 0 && (
        <Command.Group heading="Recent chats">
          {chats.map((c) => (
            <Command.Item key={c.id} value={`chat:${c.id}`} className={cn(itemClass, 'h-10')} onSelect={() => onPick({ key: `chat:${c.id}`, kind: 'chat', title: c.title, marks: [], score: 1, chatId: c.id })}>
              <MessageSquare />
              <span className="min-w-0 flex-1 truncate">{c.title}</span>
              <span className="shrink-0 text-[12px] text-ink-3">{baseName(c.cwd)} · {relative(c.updatedAt)}</span>
            </Command.Item>
          ))}
        </Command.Group>
      )}
      <Command.Group heading="Go to">{commands.filter((c) => c.first === 'go').map(line)}</Command.Group>
      {here.length > 0 && <Command.Group heading="This chat">{here.map(line)}</Command.Group>}
    </>
  )
})
