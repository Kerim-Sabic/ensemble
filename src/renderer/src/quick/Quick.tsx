import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from 'react'
import { ArrowUp, Check, Clipboard, Copy, Folder, FileText, MonitorUp, Square, X } from 'lucide-react'
import type { Attachment, Item } from '@shared/types'
import { Typed } from '@shared/decide'
import { addRecent, clipInline, clipName, giveBack, holds, progressLine, quickWay, readRecent, readUnsent, RESUME_MS, screenAllowed, startsAnew, UNSENT_KEY, walk, withClip, writeUnsent, type Box, type Recent } from '@shared/quick'
import { Markdown } from '@/components/Markdown'
import { VoiceButton } from '@/components/chat/composer/VoiceButton'
import { attachmentsFrom } from '@/components/chat/composer/files'
import { joinDictation } from '@/components/chat/composer/voice-commands'
import { Orb } from '@/components/Orb'
import { Button, IconButton, Kbd, Spinner } from '@/components/ui'
import { canWait, putOff, saysLater } from '@/components/wishes/state'
import { planFrom } from '@/lib/derive'
import { api, baseName, cn, errorText } from '@/lib/util'
import { focusOf, useStore } from '@/store'

// The app's own cards for a question, an approval or a sign-in: fetched only when one is asked.
const PermissionCard = lazy(() => import('@/components/chat/Cards').then((m) => ({ default: m.PermissionCard })))
const QuestionCard = lazy(() => import('@/components/chat/Cards').then((m) => ({ default: m.QuestionCard })))
const SignInCard = lazy(() => import('@/components/chat/Cards').then((m) => ({ default: m.SignInCard })))

const RECENT_KEY = 'ensemble.quick.recent'
const recents = (): Recent[] => readRecent(localStorage.getItem(RECENT_KEY))

/** What the app knows now. The bar is told nothing while it is away, so it asks again each time it opens. */
async function load(): Promise<void> {
  const b = await api.bootstrap()
  const was = useStore.getState()
  const chatId = was.chatId && b.chats.some((c) => c.id === was.chatId) ? was.chatId : null
  const members = Object.fromEntries([...b.accounts, ...b.chats.flatMap((c) => c.agents || [])].map((a) => [a.id, a]))
  useStore.setState({
    ready: true,
    env: b.env,
    settings: b.settings,
    accounts: b.accounts,
    members,
    statuses: Object.fromEntries(b.statuses.map((s) => [s.accountId, s])),
    usage: Object.fromEntries(b.usage.map((u) => [u.accountId, u])),
    chats: [...b.chats].sort((a, c) => c.updatedAt - a.updatedAt),
    folders: b.folders || [],
    agents: Object.fromEntries(b.states.map((s) => [`${s.chatId}:${s.accountId}`, s])),
    chatId,
    // The chat's rows are read again: they may have moved on while the bar was away.
    loaded: {},
    view: 'chat',
  })
  if (chatId) await useStore.getState().openChat(chatId)
}

/** A menu that opens has the cursor on what is chosen now. */
const openMenu = (el: HTMLDivElement | null): void => (el?.querySelector<HTMLElement>('[aria-checked=true]') || el?.querySelector<HTMLElement>('[role=menuitemradio]'))?.focus()

/** The last project anything was done in, or the home folder when there is none. */
function lastProject(): string {
  const s = useStore.getState()
  const home = s.env.home
  return s.chats.find((c) => c.cwd && c.cwd !== home)?.cwd || s.settings.defaultCwd || home
}

function freshStart(): void {
  useStore.setState({ chatId: null, draftTo: null, draftLead: null, draftFolder: null, draftCwd: lastProject(), toasts: [] })
}

const gone = (kept: boolean): string => (kept ? 'That chat was deleted. What you wrote is still here, for a new chat.' : 'That chat was deleted.')

const spoken = (i: Item): i is Extract<Item, { kind: 'user' | 'assistant' }> => (i.kind === 'user' && !i.withdrawn) || (i.kind === 'assistant' && !!i.text.trim())

export function Quick() {
  // What was written and not sent when this page's window was last let go, until its chat is open again.
  const [before] = useState(() => readUnsent(localStorage.getItem(UNSENT_KEY)))
  const back = useRef(before)
  const [text, setText] = useState(before?.text || '')
  const typed = useRef(new Typed())
  // What came back from the last time may have been pasted then. A short line is their own, as always.
  useEffect(() => { if (before?.text) typed.current.add(before.text) }, [before])
  const [files, setFiles] = useState<Attachment[]>(before?.files || [])
  // A longer copied text the person asked to send along. Shorter ones go straight into the box.
  const [clip, setClip] = useState(before?.clip || '')
  // The bar was away long enough to start anew and is still in its old chat, for the words in the box.
  const [kept, setKept] = useState(false)
  const [menu, setMenu] = useState<'folder' | 'who' | null>(null)
  const [recent, setRecent] = useState(-1)
  const [compact, setCompact] = useState(false)
  const [sending, setSending] = useState(false)
  const [note, setNote] = useState('')
  const [copied, setCopied] = useState(false)
  const [max, setMax] = useState(600)
  const shell = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  // Which of the attachments are pictures of the screen.
  const screens = useRef(new Set<string>(before?.screens))
  // Whether anything in the box is not sent yet, for what happens later than the drawing: a timer, an answer to a call.
  const held = useRef(false)

  const chatId = useStore((s) => s.chatId)
  const chat = useStore((s) => s.chats.find((c) => c.id === s.chatId))
  const dark = useStore((s) => s.dark)
  const ready = useStore((s) => s.ready)
  const home = useStore((s) => s.env.home)
  const cwd = useStore((s) => s.chats.find((c) => c.id === s.chatId)?.cwd || s.draftCwd || '')
  const draftCwd = useStore((s) => s.draftCwd)
  const draftLead = useStore((s) => s.draftLead)
  const lead = useStore((s) => focusOf(s))
  const who = useStore((s) => (lead ? s.members[lead] : undefined))
  const leadName = who?.name
  const phase = useStore((s) => (s.chatId && lead ? s.agents[`${s.chatId}:${lead}`]?.phase : undefined))
  const accounts = useStore((s) => s.accounts)
  const chats = useStore((s) => s.chats)
  const items = useStore((s) => s.items)
  const tasks = useStore((s) => (s.chatId ? s.tasks[s.chatId] : undefined))
  const agents = useStore((s) => s.agents)
  const toasts = useStore((s) => s.toasts)
  const settings = useStore((s) => s.settings)

  const here = useMemo(() => Object.values(agents).filter((a) => a.chatId === chatId), [agents, chatId])
  const working = here.some((a) => a.phase !== 'idle' && a.phase !== 'error') || !!tasks?.some((t) => t.status === 'running' || t.status === 'queued')
  const rows = useMemo(() => (chatId && lead ? items[`${chatId}:${lead}`] || [] : []), [items, chatId, lead])
  const thread = useMemo(() => {
    const said = rows.filter(spoken)
    // The last few exchanges; the whole chat is one click away.
    const starts = said.flatMap((i, n) => (i.kind === 'user' ? [n] : []))
    return said.slice(starts[starts.length - 3] ?? 0)
  }, [rows])
  const cards = useMemo(
    () => (chatId ? Object.entries(items).filter(([k]) => k.startsWith(`${chatId}:`)).flatMap(([k, list]) => list.flatMap((item) => ((item.kind === 'permission' || item.kind === 'question' || item.kind === 'signin') && item.status === 'pending' ? [{ item, by: k.slice(chatId.length + 1) }] : []))) : []),
    [items, chatId],
  )
  const failed = useMemo(() => {
    const last = rows[rows.length - 1]
    return last?.kind === 'notice' && last.level === 'error' ? last.text : ''
  }, [rows])
  const progress = useMemo(() => progressLine(planFrom(rows), tasks || [], working), [rows, tasks, working])
  const answer = [...thread].reverse().find((i) => i.kind === 'assistant')
  const activity = here.find((a) => a.accountId === lead)?.activity
  const mayLook = screenAllowed(chat, text)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
  }, [dark])

  // Light and dark follow the app's setting, which Windows tells every page of it.
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const follow = (): void => useStore.setState({ dark: mq.matches })
    follow()
    mq.addEventListener('change', follow)
    return () => mq.removeEventListener('change', follow)
  }, [])

  // What is not sent is kept outside the page, with its chat. While a message is on its way the last state stays:
  // should the page end just then, its words are there again rather than gone.
  useLayoutEffect(() => {
    held.current = sending || holds({ text, files, clip })
    if (sending || back.current) return
    const keep = writeUnsent({ text, files, clip, chatId, cwd: chatId ? null : draftCwd || null, lead: chatId ? null : draftLead, screens: [...screens.current] })
    try {
      if (keep) localStorage.setItem(UNSENT_KEY, keep)
      else localStorage.removeItem(UNSENT_KEY)
    } catch {
      /* no room in the storage: the words are still in the box */
    }
  }, [text, files, clip, sending, chatId, draftCwd, draftLead, ready])

  // Events, and being opened and put away.
  useEffect(() => {
    let rest: ReturnType<typeof setTimeout> | undefined
    const atWork = (): boolean => {
      const s = useStore.getState()
      return Object.values(s.agents).some((a) => a.chatId === s.chatId && a.phase !== 'idle' && a.phase !== 'error')
    }
    // Words that were not sent go back to the chat they were written for, before the bar is shown.
    const restore = async (): Promise<void> => {
      const was = back.current
      if (!was) return
      const s = useStore.getState()
      if (was.chatId && s.chats.some((c) => c.id === was.chatId)) await s.openChat(was.chatId)
      else if (was.chatId) setNote(gone(true))
      else useStore.setState({ ...(was.cwd ? { draftCwd: was.cwd } : {}), draftLead: s.accounts.some((a) => a.id === was.lead && a.enabled) ? was.lead : null })
      back.current = null
    }
    const off = [
      api.onEvent((ev) => useStore.getState().receive(ev)),
      // Drawn at once from what the bar already holds; what changed while it was away follows a moment later.
      api.onQuickShow((show) => {
        clearTimeout(rest)
        setMax(show.max)
        const before = useStore.getState().chatId
        if (startsAnew({ away: show.away, chatId: before, atWork: atWork(), unsent: held.current })) freshStart()
        setKept(!!before && held.current && show.away > RESUME_MS && !atWork())
        box.current?.focus()
        requestAnimationFrame(() => void api.quickShown(show.seq))
        void load().then(restore).then(() => {
          const s = useStore.getState()
          if (before && !s.chats.some((c) => c.id === before)) setNote(gone(held.current))
          // An empty box starts anew; words for a new chat keep the folder and the teammate picked for them.
          if (!s.chatId && (before || !held.current)) freshStart()
        }).catch((e) => setNote(errorText(e)))
      }),
      // Put away, it gets ready for the next time: the first frame then is the right one.
      api.onQuickHidden(() => {
        setMenu(null)
        setCompact(false)
        setNote('')
        setKept(false)
        setRecent(-1)
        clearTimeout(rest)
        rest = setTimeout(() => !atWork() && !held.current && freshStart(), RESUME_MS)
      }),
      api.onQuickBlur(() => setCompact(true)),
    ]
    void load().then(() => { freshStart(); return restore() }).catch(() => undefined).then(() => api.quickReady())
    const focus = (): void => {
      setCompact(false)
      box.current?.focus()
    }
    window.addEventListener('focus', focus)
    // What would open over the main window opens there.
    const stop = useStore.subscribe((s) => {
      if (!s.viewer && !s.modal) return
      useStore.setState({ viewer: null, modal: null })
      if (s.chatId) void api.quickMain(s.chatId)
    })
    return () => {
      clearTimeout(rest)
      off.forEach((f) => f())
      window.removeEventListener('focus', focus)
      stop()
    }
  }, [])

  // The chat was deleted while the bar showed it.
  const shown = useRef<string | null>(null)
  useEffect(() => {
    if (!chatId && shown.current && !chats.some((c) => c.id === shown.current)) {
      setNote(gone(held.current))
      freshStart()
    }
    shown.current = chatId
  }, [chatId, chats])

  useEffect(() => {
    void api.quickWatch(chatId, working && !cards.length)
  }, [chatId, working, cards.length])

  // The window follows the height of what is in it: with every drawing, which works while it is put away too, and
  // for what changes by itself (a picture that arrives, a longer line).
  const told = useRef(0)
  const tell = useCallback((): void => {
    const h = shell.current?.offsetHeight || 0
    if (!h || h === told.current) return
    told.current = h
    void api.quickSize(h)
  }, [])
  useLayoutEffect(tell)
  useLayoutEffect(() => {
    if (!shell.current) return
    const watch = new ResizeObserver(tell)
    watch.observe(shell.current)
    return () => watch.disconnect()
  }, [tell])

  useLayoutEffect(() => {
    const el = scroller.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [thread, cards.length, progress, compact])

  const add = useCallback(async (list: File[]) => {
    const got = await attachmentsFrom(list)
    setFiles((f) => [...f, ...got.list.filter((a) => !f.some((x) => x.path === a.path))])
    if (got.lost) setNote('Something could not be attached.')
  }, [])

  const send = async (): Promise<void> => {
    const words = text.trim()
    const sent: Box = { text, files, clip }
    if (sending || back.current || !holds(sent)) return
    const attachments = files.filter((a) => !screens.current.has(a.path) || screenAllowed(chat, words))
    const leftOut = attachments.length < files.length ? 'The picture of your screen was left out: this stays offline.' : ''
    if (!words && !clip && !attachments.length) return setNote(leftOut)
    // "Later: …" goes on the list of what can wait, here as in the big window.
    const later = !clip && saysLater(words)
    if (later && canWait()) {
      if (!(await putOff(later, { chatId, files: attachments.length, quiet: true }))) return
      setText('')
      return setNote(useStore.getState().wishes?.on ? 'On your list, for when there is room.' : 'On your list. Switch it on in Ensemble, under When there is room.')
    }
    // The box is free at once: only what goes is taken out of it, and a letter typed from here on stays.
    setSending(true)
    setText('')
    setFiles([])
    setClip('')
    setRecent(-1)
    setKept(false)
    setNote(leftOut)
    stick.current = true
    const way = quickWay(words, attachments.length)
    const question = words || (clip ? 'What I copied' : attachments[0]?.name || '')
    useStore.setState({ toasts: [] })
    const ok = await useStore.getState().send(clip ? withClip(words, clip) : words, attachments.length ? attachments : undefined, undefined, {
      ...(way ? { mode: way } : {}),
      typed: typed.current.words(words),
      // Told before the message goes, so its first rows reach this window.
      onCreated: (id) => {
        void api.quickWatch(id, true)
        localStorage.setItem(RECENT_KEY, JSON.stringify(addRecent(recents(), { chatId: id, question: question.slice(0, 200), at: Date.now() })))
      },
    })
    setSending(false)
    if (ok) return
    // Each is added to what stands there then: a refusal can come before the box was even drawn empty.
    setText((text) => giveBack({ text, files: [], clip: '' }, sent).text)
    setFiles((files) => giveBack({ text: '', files, clip: '' }, sent).files)
    setClip((clip) => giveBack({ text: '', files: [], clip }, sent).clip)
  }

  /** By the person's own press the words leave the chat they were written for. */
  const askAnew = (): void => {
    freshStart()
    setKept(false)
    box.current?.focus()
  }

  /** Only on a press: until then the bar neither shows nor knows what was copied. */
  const pasteCopied = async (): Promise<void> => {
    const copied = (await api.quickClip()).trim()
    box.current?.focus()
    if (!copied) return setNote('There is no text to paste. Something marked as private is left alone.')
    setNote('')
    if (clipInline(copied)) typed.current.add(copied)
    if (clipInline(copied)) setText((t) => (t.trim() ? `${t.trimEnd()} ${copied}` : copied))
    else setClip(copied)
  }

  const look = async (): Promise<void> => {
    const got = await api.quickScreen(text)
    if (!got) return setNote('The screen could not be pictured.')
    screens.current.add(got.path)
    setFiles((f) => [...f, got])
  }

  const toEnsemble = (): void => {
    if (chatId) void api.quickMain(chatId)
  }

  const copy = async (): Promise<void> => {
    if (answer?.kind !== 'assistant') return
    await navigator.clipboard.writeText(answer.text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1400)
  }

  const earlier = (step: 1 | -1): void => {
    const list = recents().filter((r) => chats.some((c) => c.id === r.chatId))
    const next = walk(recent, step, list.length)
    setRecent(next)
    stick.current = true
    if (next < 0) freshStart()
    else void useStore.getState().openChat(list[next].chatId)
  }

  const keys = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      if (menu) closeMenu()
      else void api.quickHide()
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && chatId && !text.trim()) {
      e.preventDefault()
      toEnsemble()
    } else if (e.key === 'Enter' && !e.shiftKey && e.target === box.current && !e.nativeEvent.isComposing) {
      e.preventDefault()
      void send()
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && e.target === box.current && !text && !held.current) {
      e.preventDefault()
      earlier(e.key === 'ArrowDown' ? 1 : -1)
    }
  }

  // The choices lie in a row that wraps: every arrow key walks along them.
  const closeMenu = (): void => {
    setMenu(null)
    box.current?.focus()
  }
  const walkMenu = (e: KeyboardEvent<HTMLDivElement>): void => {
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=menuitemradio]')]
    const at = all.indexOf(document.activeElement as HTMLElement)
    const to = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? at + 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : null
    if (to === null) return
    e.preventDefault()
    all[(to + all.length) % all.length]?.focus()
  }

  const paste = (e: ClipboardEvent): void => {
    const list = [...e.clipboardData.files]
    if (!list.length) return
    e.preventDefault()
    void add(list)
  }
  const drop = (e: DragEvent): void => {
    e.preventDefault()
    void add([...e.dataTransfer.files])
  }

  const folderName = !cwd || cwd === home ? 'No project' : baseName(cwd)
  const folders = [...new Set(chats.map((c) => c.cwd).filter((p) => p && p !== home))].slice(0, 5)
  const problem = note || toasts.filter((t) => t.level !== 'info').at(-1)?.text || failed
  const started = !!chatId
  // While a message is on its way its words are out of the box, and nothing new is offered for that moment.
  const empty = !text && !sending

  const composer = (
    <div className={cn('q-drag shrink-0 px-3', started ? 'border-t border-line pt-2.5 pb-3' : 'pt-3 pb-3')}>
      <div className="flex items-end gap-2">
        {!started && <Orb account={who} size={24} live={!sending} phase={sending ? 'thinking' : undefined} className="mt-[5px] ml-0.5 self-start" />}
        <textarea
          ref={box}
          rows={1}
          value={text}
          onChange={(e) => {
            typed.current.changed(text, e.target.value, (e.nativeEvent as InputEvent).inputType)
            setText(e.target.value)
            setNote('')
          }}
          onPaste={paste}
          aria-label={started ? 'Ask a follow-up' : 'Ask Ensemble'}
          placeholder={started ? 'Ask a follow-up' : sending ? '' : 'Ask Ensemble anything'}
          className={cn('q-box min-w-0 flex-1 bg-transparent px-1 py-1 leading-[1.5] outline-none placeholder:text-ink-3', started ? 'text-[14px]' : 'text-[17px]')}
        />
        {!started && empty && !files.length && !clip && recents().length > 0 && (
          <span className="mb-1 flex shrink-0 items-center gap-1.5 pr-1 text-[12px] text-ink-4">
            <Kbd>↓</Kbd> earlier
          </span>
        )}
        <VoiceButton onHeard={(h) => h.text && setText((t) => joinDictation(t, h.text))} language={settings.voice?.language || 'english'} commands={false} disabled={!ready} />
        <Button variant="primary" size="sm" aria-label="Send" disabled={sending || !lead || (!text.trim() && !files.length && !clip)} onClick={() => void send()} className="!w-7 !px-0">
          {sending ? <Spinner className="size-3.5" /> : <ArrowUp className="size-4" />}
        </Button>
      </div>

      {files.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Going with your message">
          {files.map((a) => (
            <li key={a.path} className="flex h-12 items-center gap-2 rounded-[9px] bg-surface-2 pr-1 pl-1 shadow-[inset_0_0_0_1px_var(--line)]">
              {a.kind === 'image' ? <img src={api.fileUrl(a.path)} alt="" className="h-10 max-w-[84px] rounded-[6px] object-cover" /> : <FileText className="ml-1.5 size-4 text-ink-3" />}
              <span className="max-w-[150px] truncate text-[12px] text-ink-2">{screens.current.has(a.path) ? 'Your screen' : a.name}</span>
              <IconButton label={`Remove ${screens.current.has(a.path) ? 'the picture of your screen' : a.name}`} className="!size-6" onClick={() => setFiles((f) => f.filter((x) => x !== a))}>
                <X className="size-3.5" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {!started && (
          <button type="button" className="q-chip" aria-expanded={menu === 'folder'} aria-label={`Folder: ${folderName}`} onClick={() => setMenu(menu === 'folder' ? null : 'folder')}>
            <Folder />
            <span className="max-w-[170px]">{folderName}</span>
          </button>
        )}
        {!started && (
          <button type="button" className="q-chip" aria-expanded={menu === 'who'} aria-label={`Who answers: ${leadName || 'nobody'}`} onClick={() => setMenu(menu === 'who' ? null : 'who')}>
            {who && <Orb account={who} size={13} live={false} />}
            <span className="max-w-[140px]">{leadName || 'No account'}</span>
          </button>
        )}
        {clip ? (
          <span className="q-chip" data-clip>
            <Clipboard />
            <span>{clipName(clip)}</span>
            <button type="button" aria-label="Leave out what you copied" className="-mr-1 flex size-5 items-center justify-center rounded-[5px] hover:bg-active" onClick={() => { setClip(''); box.current?.focus() }}>
              <X />
            </button>
          </span>
        ) : empty && (
          <button type="button" className="q-chip" onClick={() => void pasteCopied()}>
            <Clipboard />
            <span>Paste what you copied</span>
          </button>
        )}
        {mayLook && !files.some((a) => screens.current.has(a.path)) && (
          <button type="button" className="q-chip" onClick={() => void look()}>
            <MonitorUp />
            <span>Show it my screen</span>
          </button>
        )}
      </div>

      {menu && (
        <div role="menu" key={menu} aria-label={menu === 'folder' ? 'Folder' : 'Who answers'} onKeyDown={walkMenu} ref={openMenu} className="mt-2 flex flex-wrap gap-1.5 border-t border-line pt-2">
          {menu === 'folder'
            ? [...folders, home].map((p) => (
                <button key={p} type="button" role="menuitemradio" aria-checked={p === cwd} aria-pressed={p === cwd} title={p} className="q-chip" onClick={() => { useStore.setState({ draftCwd: p }); closeMenu() }}>
                  <span className="max-w-[200px]">{p === home ? 'No project' : baseName(p)}</span>
                </button>
              ))
            : accounts.filter((a) => a.enabled).map((a) => (
                <button key={a.id} type="button" role="menuitemradio" aria-checked={a.id === lead} aria-pressed={a.id === lead} className="q-chip" onClick={() => { useStore.setState({ draftLead: a.id, draftTo: null }); closeMenu() }}>
                  <span>{a.name}</span>
                </button>
              ))}
        </div>
      )}
    </div>
  )

  return (
    <div ref={shell} className="q-shell" style={{ maxHeight: max }} onKeyDown={keys} onDragOver={(e) => e.preventDefault()} onDrop={drop}>
      {compact && started ? (
        <button type="button" className="flex h-16 items-center gap-3 px-4 text-left" onClick={() => setCompact(false)}>
          <Orb account={who} size={26} phase={working ? phase : undefined} live={working} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13.5px] font-medium">{chat?.title}</span>
            <span className="block truncate text-[12px] text-ink-3">{progress || (working ? activity || 'Working on it' : 'Your answer is ready')}</span>
          </span>
        </button>
      ) : (
        <>
          {started && (
            <>
              <div ref={scroller} className="q-answer px-4 pt-3 pb-1" onScroll={(e) => (stick.current = e.currentTarget.scrollHeight - e.currentTarget.scrollTop - e.currentTarget.clientHeight < 30)} aria-live="polite">
                {thread.map((i) =>
                  i.kind === 'user' ? (
                    <p key={i.id} className="q-drag mt-1 mb-1.5 line-clamp-2 text-[12.5px] font-medium text-ink-3">{i.text.split('\n\nWhat I copied:')[0]}</p>
                  ) : (
                    <Markdown key={i.id} text={i.text} streaming={i.streaming} replyTo={lead} msg={i.id} className="mb-3 !text-[13.5px]" />
                  ),
                )}
                {cards.length > 0 && (
                  <Suspense fallback={null}>
                    {cards.map(({ item, by }) =>
                      item.kind === 'permission' ? <PermissionCard key={item.id} item={item} />
                        : item.kind === 'question' ? <QuestionCard key={item.id} item={item} accountId={by} />
                          : <SignInCard key={item.id} item={item} chatId={chatId!} accountId={by} />,
                    )}
                  </Suspense>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 pb-2.5">
                <Orb account={who} size={18} phase={working ? phase : undefined} live={working} />
                <p className="flex min-w-0 items-center gap-1.5 text-[12.5px] text-ink-2">
                  {progress || (working ? activity || 'Thinking' : leadName)}
                  {progress.startsWith('Done') && <Check className="size-3.5 text-ok" />}
                </p>
                {working && (
                  <>
                    {progress && <Button size="sm" variant="soft" onClick={() => void api.quickTell(chatId!)}>Tell me when it is done</Button>}
                    <Button size="sm" variant="ghost" onClick={() => void api.stop(chatId!)}>
                      <Square className="size-3" /> Stop
                    </Button>
                  </>
                )}
                <span className="flex-1" />
                {answer && !working && (
                  <Button size="sm" variant="ghost" onClick={() => void copy()}>
                    {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied ? 'Copied' : 'Copy'}
                  </Button>
                )}
                {kept && !working && <Button size="sm" variant="soft" onClick={askAnew}>Ask in a new chat</Button>}
                <Button size="sm" variant="ghost" onClick={toEnsemble}>
                  Go on in Ensemble <span className="text-[11px] text-ink-3">Ctrl+Enter</span>
                </Button>
              </div>
            </>
          )}
          {problem && <p role="alert" className="shrink-0 bg-warn-soft px-4 py-1.5 text-[12.5px] text-warn">{problem}</p>}
          {ready && !lead && (
            <div className="flex shrink-0 items-center gap-3 px-4 py-2 text-[12.5px] text-ink-2">
              <span className="flex-1">Add an account in Ensemble to start asking.</span>
              <Button size="sm" variant="soft" onClick={() => void api.quickMain('')}>Open Ensemble</Button>
            </div>
          )}
          {composer}
        </>
      )}
    </div>
  )
}
