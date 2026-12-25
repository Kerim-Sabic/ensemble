import { memo, useMemo, type ReactNode } from 'react'
import { ArrowUpRight, FileText, Globe, Search } from 'lucide-react'
import { siteOf, api, cn } from '@/lib/util'
import { useStreamed } from '@/lib/streams'
import { screenKey, useAccount, useStore } from '@/store'
import type { Scene, WebAsk } from '@/lib/scene'
import { Markdown } from '../Markdown'
import { plain } from '../auto/plain'
import { Button } from '../ui'
import { LiveFrame, Pointer, StepMark } from '../screen/Screen'
import { viewFrom } from '../Viewer'
import { AnswerCard } from './Answer'
import { goToAsk, useAskPlace } from './asks'
import { Code, FilePage } from './Code'
import { Terminal } from './Terminal'

type Of<K extends Scene['kind']> = Extract<Scene, { kind: K }>

/** What an agent's window shows. `small`: one of the little ones, to look at and not to use. `titled`: the line above it has said its name. */
export const SceneView = memo(function SceneView({ scene, small, titled, chatId, accountId, now }: { scene: Scene; small?: boolean; titled?: boolean; chatId: string; accountId: string; now: boolean }) {
  switch (scene.kind) {
    case 'code':
      return <Code scene={scene} small={small} />
    case 'file':
      return <FilePage scene={scene} small={small} />
    case 'terminal':
      return <Terminal scene={scene} small={small} />
    case 'web':
      return <Web scene={scene} small={small} titled={titled} />
    case 'found':
      return <Found scene={scene} small={small} />
    case 'words':
      return <Words scene={scene} small={small} />
    case 'note':
      return <Note scene={scene} small={small} titled={titled} />
    case 'picture':
      return <Picture scene={scene} small={small} />
    case 'screen':
      return <ScreenPage scene={scene} small={small} chatId={chatId} accountId={accountId} now={now} />
    case 'need':
      return <Need scene={scene} small={small} chatId={chatId} accountId={accountId} />
  }
})

// ───────────── the web ─────────────

/** A site's first letter: a face for it without asking the site for a picture. */
function SiteMark({ url, small }: { url: string; small?: boolean }) {
  return <span className={cn('lw-mark', small && 'lw-mark-small')}>{(siteOf(url)[0] || '•').toUpperCase()}</span>
}

function Waiting({ rows, page }: { rows: number; page: boolean }) {
  // A page is text, a search is a list: what is on its way looks like what it will be.
  if (page) {
    return (
      <div className="space-y-2.5 px-3 pt-3" aria-hidden>
        {[34, 92, 86, 95, 58].slice(0, rows).map((w, i) => (
          <span key={i} className={cn('lw-ghost rounded-full', i ? 'h-[8px]' : 'mb-4 h-[12px]')} style={{ width: `${w}%` }} />
        ))}
      </div>
    )
  }
  return (
    <div className="lw-rows" aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="lw-row">
          <span className="lw-mark lw-ghost" />
          <span className="lw-ghost h-[9px] rounded-full" style={{ width: `${62 - ((i * 17) % 34)}%` }} />
        </div>
      ))}
    </div>
  )
}

const Ask = memo(function Ask({ ask, open, small, titled }: { ask: WebAsk; open: boolean; small?: boolean; titled?: boolean }) {
  const page = !ask.query
  const n = ask.results.length
  return (
    <section className="lw-ask" data-open={open || undefined}>
      {!titled && <div className="lw-bar" data-running={ask.running || undefined}>
        {page ? <Globe className="size-3.5 shrink-0 text-ink-3" strokeWidth={1.8} /> : <Search className="size-3.5 shrink-0 text-ink-3" strokeWidth={2} />}
        <span className="min-w-0 flex-1 truncate">
          {page ? (
            <>
              {siteOf(ask.url)}
              <span className="text-ink-4">{pathOf(ask.url)}</span>
            </>
          ) : (
            ask.query
          )}
        </span>
        {!small && !ask.running && !page && n > 0 && <span className="tabular shrink-0 text-[11.5px] text-ink-3">{n} {n === 1 ? 'result' : 'results'}</span>}
      </div>}
      {open && ask.running && <Waiting rows={small ? 3 : 5} page={page} />}
      {open && n > 0 && (
        <div className="lw-rows">
          {ask.results.slice(0, small ? 4 : 8).map((r) => (
            <button key={r.url} type="button" tabIndex={small ? -1 : 0} className="lw-row lw-link" onClick={() => void api.openExternal(r.url)} title={r.url}>
              <SiteMark url={r.url} small={small} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-ink">{r.title}</span>
                {!small && <span className="block truncate text-[11.5px] leading-[16px] text-ink-3">{siteOf(r.url)}</span>}
              </span>
              {!small && <ArrowUpRight className="lw-go size-3.5 shrink-0 text-ink-4" />}
            </button>
          ))}
        </div>
      )}
      {open && ask.text && <div className={cn('lw-text', small && 'line-clamp-4')}>{small ? plain(ask.text.slice(0, 260)) : <Markdown text={ask.text} compact />}</div>}
    </section>
  )
})

const pathOf = (url?: string): string => {
  try {
    const u = new URL(url || '')
    return u.pathname === '/' ? '' : u.pathname
  } catch {
    return ''
  }
}

function Web({ scene, small, titled }: { scene: Of<'web'>; small?: boolean; titled?: boolean }) {
  // Those still under way and the newest one are open; the ones before it are a line each. A little window has room for one.
  const asks = small ? scene.asks.slice(titled ? -1 : -2) : scene.asks
  const running = asks.some((a) => a.running)
  return (
    <div className={cn('lw', !small && 'lc-end', small && 'lw-small')}>
      <div className="lc-body">
        {asks.map((a, i) => (
          <Ask key={a.id} ask={a} small={small} titled={titled} open={running ? a.running : i === asks.length - 1} />
        ))}
      </div>
    </div>
  )
}

// ───────────── words ─────────────

const GLIMPSE = 420

/** The end of an answer for a small window: its words, and of a table a line per row with the first cells of it. */
function glimpse(text: string): string {
  const lines = text.slice(-GLIMPSE).split('\n')
  // A long text starts in the middle of a line: that piece says nothing.
  if (text.length > GLIMPSE && lines.length > 1) lines.shift()
  return lines
    .map((l) => (!/^\s*\|/.test(l) ? plain(l) : /^[\s|:-]+$/.test(l) ? '' : plain(l.split('|').map((c) => c.trim()).filter(Boolean).slice(0, 3).join('   '))))
    .filter(Boolean)
    .join('\n')
}

function Words({ scene, small }: { scene: Of<'words'>; small?: boolean }) {
  const text = useStreamed(scene.id, scene.text, scene.streaming)
  return (
    <div className={cn('lx lc-end', small && 'lx-small')} data-of={scene.of}>
      <div className="lc-body">
        {!text.trim() ? (
          <span className="shimmer-text">Thinking</span>
        ) : scene.of === 'answer' && !small ? (
          <Markdown text={text} streaming={scene.streaming} />
        ) : (
          <>
            {/* In a small window an answer is its words: a table or a heading has no room there. */}
            <span className="whitespace-pre-wrap">{scene.of === 'answer' ? glimpse(text) : (small ? text.slice(-GLIMPSE) : text).trimStart()}</span>
            {scene.streaming && <span className="lc-caret" />}
          </>
        )}
      </div>
    </div>
  )
}

function Note({ scene, small, titled }: { scene: Of<'note'>; small?: boolean; titled?: boolean }) {
  return (
    <div className={cn('ln', scene.writing && 'lc-end', small && 'ln-small')}>
      <div className="lc-body">
        <article className="ln-card">
          {scene.about && !(titled && scene.title) && <div className="ln-about">{scene.about}</div>}
          {scene.title && !titled && <h3 className="ln-title">{scene.title}</h3>}
          {scene.text && (
            <div className="ln-text">
              {small ? plain(scene.text.slice(scene.writing ? -300 : 0, scene.writing ? undefined : 300)) : <Markdown text={scene.text} compact streaming={scene.writing} />}
              {scene.writing && <span className="lc-caret" />}
            </div>
          )}
        </article>
      </div>
    </div>
  )
}

function Found({ scene, small }: { scene: Of<'found'>; small?: boolean }) {
  const rows = small ? scene.rows.slice(scene.running ? -8 : 0, scene.running ? undefined : 8) : scene.rows
  return (
    <div className={cn('lf', scene.running && 'lc-end', small && 'lf-small')}>
      <div className="lc-body">
        {!small && (
          <div className="mb-3 flex min-w-0 items-baseline gap-2 font-sans">
            {scene.about && <span className="shrink-0 text-[12.5px] text-ink-3">{scene.about}</span>}
            <span className="min-w-0 truncate text-[13.5px] font-medium">{scene.title}</span>
          </div>
        )}
        {rows.map((r, i) => (
          <FoundRow key={i} text={r} plain={scene.icon === 'agent' || scene.icon === 'edit'} />
        ))}
      </div>
    </div>
  )
}

/** A match as the search tools give it: where, and what the line says. */
const FoundRow = memo(function FoundRow({ text, plain }: { text: string; plain: boolean }) {
  const m = plain ? null : /^(.*?\.\w+)(?::(\d+))?(?::(.*))?$/.exec(text)
  if (!m) return <div className="lf-row">{text}</div>
  return (
    <div className="lf-row">
      <FileText className="size-3 shrink-0 text-ink-4" strokeWidth={1.8} />
      <span className="shrink-0">{m[1]}{m[2] && <span className="text-ink-4">:{m[2]}</span>}</span>
      {m[3] && <span className="min-w-0 truncate text-ink-3">{m[3].trim()}</span>}
    </div>
  )
})

// ───────────── pictures and screens ─────────────

function Picture({ scene, small }: { scene: Of<'picture'>; small?: boolean }) {
  if (!scene.path) {
    return (
      <div className="lp">
        {/* The line above a small window says it already. */}
        <div className="lp-making">{!small && <span className="shimmer-text">Drawing</span>}</div>
      </div>
    )
  }
  const path = scene.path
  return (
    <div className="lp">
      <img src={api.fileUrl(path)} alt={scene.caption || ''} draggable={false} data-view-path={small ? undefined : path} onClick={small ? undefined : (e) => viewFrom(e.currentTarget, path)} />
    </div>
  )
}

function ScreenPage({ scene, small, chatId, accountId, now }: { scene: Of<'screen'>; small?: boolean; chatId: string; accountId: string; now: boolean }) {
  const { item } = scene
  const account = useAccount(accountId)
  const key = screenKey(chatId, accountId, item.surface)
  const open = useStore((s) => s.screens[key])
  const live = now && !!open
  return (
    <div className="lp">
      <div className="lp-frame">
        {live ? (
          <LiveFrame screenKey={key} still={item.shot} full={!small} className="lp-shot" />
        ) : item.shot ? (
          <img src={api.fileUrl(item.shot)} alt="" draggable={false} className="lp-shot" />
        ) : (
          <div className="lp-none">{item.label}</div>
        )}
        {live && open?.pointer && <Pointer pointer={open.pointer} account={account} small={small} />}
        {!live && item.shot && item.x !== undefined && item.y !== undefined && <StepMark x={item.x} y={item.y} account={account} />}
      </div>
    </div>
  )
}

// ───────────── the person's turn ─────────────

function Need({ scene, small, chatId, accountId }: { scene: Of<'need'>; small?: boolean; chatId: string; accountId: string }) {
  const { item } = scene
  const place = useAskPlace(accountId)
  const line = useMemo(() => (item.kind === 'permission' ? item.title : item.kind === 'question' ? item.questions[0]?.question : 'It needs you to sign in to go on.'), [item])
  if (small) return <div className="ln ln-small ln-need">{line}</div>
  // With a chat on screen the answer is given there: a second card would look like a second request.
  if (place !== 'live') {
    return (
      <div className="ln ln-elsewhere">
        <p className="ln-elsewhere-title">{item.kind === 'permission' ? 'Waits for your OK' : item.kind === 'question' ? 'Has a question' : 'Needs you to sign in'}</p>
        <p className="ln-elsewhere-what">{line}</p>
        {place === 'transcript' ? <Button size="sm" onClick={() => goToAsk(chatId, { accountId, item })}>Show it in the chat</Button> : <p className="ln-elsewhere-where">Answer it in the chat, beside this.</p>}
      </div>
    )
  }
  return (
    <div className="ln">
      <div className="lc-body mx-auto w-full max-w-[640px]">
        <AnswerCard chatId={chatId} accountId={accountId} item={item} />
      </div>
    </div>
  )
}

/** Room for a line in the middle of an empty window. */
export function Blank({ children }: { children: ReactNode }) {
  return <div className="flex h-full items-center justify-center px-6 text-center text-[13px] text-ink-3">{children}</div>
}
