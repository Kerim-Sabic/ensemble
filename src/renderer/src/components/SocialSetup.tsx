// Social & ads in the Connectors window: the area that finds Buffer and Meta Ads, and the setup for one connection
// (name, who gets it, what agents may do, the browser sign-in, its state). The rules are in socialView.ts.
// Nothing here posts, spends or signs in by itself: a sign-in starts only on a click, and Ensemble's own access
// setting limits agents even when the service would let them do more.

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CalendarClock, Check, CircleAlert, ExternalLink, LogIn, LogOut, Megaphone, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react'
import { CATALOG, SOCIAL_ENDPOINTS, fillSpec, type CatalogEntry, type ConnectorView, type SocialAccess, type SocialService } from '@shared/connectors'
import { useStore, leadOf } from '@/store'
import { api, cn, errorText } from '@/lib/util'
import { Button, Segmented, Spinner, inputClass } from './ui'
import { widening, wideningLine } from './connectorsView'
import {
  SOCIAL_ACCESS_LABEL,
  SOCIAL_GUIDE,
  SOCIAL_LINKS,
  SOCIAL_NAME,
  SOCIAL_NETWORKS,
  SOCIAL_TILE_LINE,
  socialAccessLine,
  socialAccessOf,
  socialDefaultScope,
  socialEntries,
  socialFind,
  socialHealth,
  socialOf,
  socialProblem,
  socialSlug,
  socialStarter,
  socialSuggestedName,
  socialTile,
} from './socialView'

const TONE = { ok: 'text-ok', warn: 'text-warn', bad: 'text-bad', quiet: 'text-ink-3' } as const
const DOT = { ok: 'bg-ok', warn: 'bg-warn', bad: 'bg-bad', quiet: 'bg-ink-4' } as const
const ICON: Record<SocialService, typeof CalendarClock> = { buffer: CalendarClock, 'meta-ads': Megaphone }

/** The Social & ads area at the top of the list: one tile per service, and the networks each one reaches. */
export function SocialSection({ list, query, onOpen }: { list: ConnectorView[]; query: string; onOpen(service: SocialService): void }) {
  const find = socialFind(query)
  const demo = useStore(s => s.env.demo)
  if (!find.services.length) return null
  const entries = socialEntries(CATALOG).filter((e) => find.services.some((s) => s === e.id))
  const named = new Set(find.networks.map((n) => n.id))
  const searching = !!query.trim()
  return (
    <section aria-labelledby="social-title" className="mb-5 rounded-[14px] bg-surface-2 p-3 shadow-[inset_0_0_0_1px_var(--line)]">
      <div className="mb-2 flex items-baseline justify-between gap-3 px-0.5">
        <h3 id="social-title" className="text-[13px] font-semibold">
          Social &amp; ads
        </h3>
        <span className="truncate text-[11.5px] text-ink-3">{demo ? 'Simulation · no live accounts' : 'Browser sign-in · read only by default'}</span>
      </div>
      <div className="grid grid-cols-1 gap-2 min-[560px]:grid-cols-2">
        {entries.map((e) => (
          <SocialTile key={e.id} entry={e} list={list} onOpen={() => onOpen(e.id as SocialService)} />
        ))}
      </div>
      <div className="mt-2.5 space-y-1.5 px-0.5">
        {(['buffer', 'meta-ads'] as SocialService[])
          .filter((s) => find.services.includes(s))
          .map((s) => (
            <div key={s} className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11.5px] text-ink-3">
              <span className="mr-0.5 shrink-0">{s === 'buffer' ? 'Posts via Buffer' : 'Ads via Meta Ads'}:</span>
              {SOCIAL_NETWORKS.filter((n) => n.via === s).map((n) => (
                <span
                  key={n.id}
                  className={cn('rounded-full px-2 py-0.5', searching && named.has(n.id) ? 'bg-ink text-inverse' : 'bg-surface text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]')}
                >
                  {n.name}
                </span>
              ))}
            </div>
          ))}
        {searching && find.networks.length > 0 && (
          <div className="text-[11.5px] text-ink-3" aria-live="polite">
            {find.networks.map((n) => `${n.name} via ${SOCIAL_NAME[n.via]}`).join(' · ')}
          </div>
        )}
      </div>
    </section>
  )
}

function SocialTile({ entry, list, onOpen }: { entry: CatalogEntry; list: ConnectorView[]; onOpen(): void }) {
  const service = entry.id as SocialService
  const state = socialTile(service, list)
  const Icon = ICON[service]
  return (
    <button
      onClick={onOpen}
      className="group/s flex min-w-0 items-start gap-3 rounded-[12px] bg-surface px-3 py-2.5 text-left shadow-card transition-shadow hover:shadow-float"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-surface-2 text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]">
        <Icon className="size-[18px]" strokeWidth={1.7} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="truncate text-[13px] font-medium">{entry.name}</span>
          <span className="ml-auto shrink-0 text-[11.5px] font-medium text-link">{state.count ? 'Add another' : 'Connect'}</span>
        </span>
        <span className="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-ink-3">{SOCIAL_TILE_LINE[service]}</span>
        <span className={cn('mt-1 flex items-center gap-1.5 text-[11.5px]', TONE[state.tone])}>
          <span className={cn('size-1.5 shrink-0 rounded-full', DOT[state.tone])} />
          <span className="truncate">{state.line}</span>
        </span>
      </span>
    </button>
  )
}

/** One compact line in a connection's row: how Ensemble limits it. */
export function SocialAccessChip({ c }: { c: ConnectorView }) {
  const a = socialAccessOf(c)
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-px text-[10.5px]', a === 'confirm' ? 'bg-warn-soft text-warn' : 'bg-hover text-ink-3')} title={socialAccessLine(a, socialOf(c) || 'buffer')}>
      {SOCIAL_ACCESS_LABEL[a]}
    </span>
  )
}

function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 text-[12px] font-medium text-ink-2">{label}</div>
      {children}
      {hint && <div className="mt-1 text-[11.5px] leading-snug text-ink-4">{hint}</div>}
    </div>
  )
}

type Note = { tone: 'ok' | 'warn' | 'bad' | 'quiet'; text: string }

/**
 * Setting up one social connection. Saving never signs in: the sign-in starts on its own button, can be cancelled,
 * and can be tried again on the same saved connection (it never makes a second one). The address is fixed.
 */
export function SocialForm({
  service,
  edit,
  list,
  scope,
  onDone,
}: {
  service: SocialService
  edit?: ConnectorView
  list: ConnectorView[]
  /** The account picker of the Connectors window, so the two use one control. */
  scope(value: 'all' | string[], onChange: (v: 'all' | string[]) => void, before: 'all' | string[] | undefined, allowAll: boolean): ReactNode
  onDone(): void
}) {
  const entry = CATALOG.find((e) => e.id === service) as CatalogEntry
  const team = useStore((s) => s.accounts)
  const leadId = useStore((s) => leadOf(s)?.id)
  const demo = useStore(s => s.env.demo)
  const [conn, setConn] = useState<ConnectorView | undefined>(edit)
  const [name, setName] = useState(edit?.name ?? socialSuggestedName(service, list))
  const [who, setWho] = useState<'all' | string[]>(edit?.accounts ?? socialDefaultScope(leadId, team))
  const [access, setAccess] = useState<SocialAccess>(socialAccessOf(edit))
  const [busy, setBusy] = useState<'saving' | 'signing' | 'trying' | null>(null)
  const [note, setNote] = useState<Note | null>(null)
  const [confirm, setConfirm] = useState(false)
  const cancelled = useRef(false)
  const bottom = useRef<HTMLDivElement>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  // What just happened (a note, a question) is brought into view: the form is taller than a small window.
  useEffect(() => {
    if (note || confirm) bottom.current?.scrollIntoView({ block: 'nearest' })
  }, [note, confirm])

  const others = list.filter((c) => c.id !== conn?.id)
  const problem = socialProblem({ name, accounts: who, others })
  const dirty = !conn || conn.name !== name.trim() || JSON.stringify(conn.accounts) !== JSON.stringify(who) || socialAccessOf(conn) !== access
  const widen = widening(conn?.accounts, who, team)
  const moreAccess = !!conn && socialAccessOf(conn) === 'read' && access === 'confirm'
  const health = conn ? socialHealth(conn) : null
  const tools = health?.tools ?? []
  const host = (() => {
    try {
      return new URL(conn?.spec.url || SOCIAL_ENDPOINTS[service]).host
    } catch {
      return SOCIAL_ENDPOINTS[service]
    }
  })()

  const refresh = async (id: string): Promise<ConnectorView | undefined> => {
    const fresh = (await api.connectors()).find((c) => c.id === id)
    if (fresh && alive.current) setConn(fresh)
    return fresh
  }

  const save = async (): Promise<void> => {
    if (problem) return
    // Handing the connection to more accounts, or letting agents propose changes, is said out loud and asked once.
    if ((widen.widens || moreAccess) && !confirm) return setConfirm(true)
    setConfirm(false)
    setBusy('saving')
    setNote(null)
    try {
      const saved = await api.connectorSave({
        id: conn?.id,
        name: name.trim(),
        slug: conn?.slug || socialSlug(service, name, list.map((c) => c.slug)),
        blurb: conn?.blurb ?? entry.blurb,
        // The address is the service's own and is never edited here: an existing connection keeps its spec as it is.
        spec: conn?.spec ?? fillSpec(entry.spec, {}),
        secrets: conn?.secrets,
        accounts: who,
        enabled: conn?.enabled ?? true,
        source: conn?.source ?? 'catalog',
        catalogId: conn?.catalogId ?? entry.id,
        socialAccess: access,
      })
      if (!alive.current) return
      setConn(saved)
      // The access setting is the point of this screen: say so if it did not come back as chosen, never pretend.
      setNote(socialAccessOf(saved) !== access
        ? { tone: 'warn', text: `Saved, but the access setting did not stick: it is still “${SOCIAL_ACCESS_LABEL[socialAccessOf(saved)]}”. Agents are held to that.` }
        : { tone: 'ok', text: saved.signedIn ? 'Saved. Still signed in.' : demo ? 'Saved. Try a simulated sign-in below.' : 'Saved. Now sign in with your browser.' })
    } catch (e) {
      if (alive.current) setNote({ tone: 'bad', text: errorText(e) })
    } finally {
      if (alive.current) setBusy(null)
    }
  }

  const signIn = async (): Promise<void> => {
    if (!conn) return
    cancelled.current = false
    setBusy('signing')
    setNote(null)
    try {
      const t = await api.connectorSignIn(conn.id)
      const fresh = await refresh(conn.id)
      if (!alive.current) return
      if (t.ok) {
        setNote({ tone: 'ok', text: demo ? 'Demo connected. No live accounts or payments.' : `Signed in to ${conn.name}. Found ${t.partial ? 'at least ' : ''}${t.tools.length} tools.` })
      } else setNote({ tone: 'warn', text: `Signed in${fresh?.signedIn === false ? ' failed' : ''}, but it did not connect: ${t.error || 'unknown error'}` })
    } catch (e) {
      if (!alive.current) return
      setNote(cancelled.current ? { tone: 'quiet', text: 'Sign-in cancelled. Nothing was changed. You can try again.' } : { tone: 'bad', text: errorText(e) })
    } finally {
      if (alive.current) setBusy(null)
    }
  }

  const cancelSignIn = async (): Promise<void> => {
    cancelled.current = true
    await api.connectorCancelSignIn().catch(() => undefined)
  }

  const tryIt = async (): Promise<void> => {
    if (!conn) return
    setBusy('trying')
    setNote(null)
    try {
      const t = await api.connectorTest(conn.id)
      await refresh(conn.id)
      if (alive.current) setNote(t.ok ? { tone: 'ok', text: `It works. Found ${t.partial ? 'at least ' : ''}${t.tools.length} tools.` } : { tone: 'bad', text: t.error || 'It did not connect.' })
    } catch (e) {
      if (alive.current) setNote({ tone: 'bad', text: errorText(e) })
    } finally {
      if (alive.current) setBusy(null)
    }
  }

  const signOut = async (): Promise<void> => {
    if (!conn) return
    setNote(null)
    try {
      await api.connectorSignOut(conn.id)
      await refresh(conn.id)
      if (alive.current) setNote({ tone: 'quiet', text: 'Signed out on this computer. You can sign in again with this connection.' })
    } catch (e) {
      if (alive.current) setNote({ tone: 'bad', text: errorText(e) })
    }
  }

  const remove = async (): Promise<void> => {
    if (!conn) return
    try {
      await api.connectorRemove(conn.id)
      onDone()
    } catch (e) {
      if (alive.current) setNote({ tone: 'bad', text: errorText(e) })
    }
  }

  const signedIn = !!conn?.signedIn
  const starter = conn && health?.state === 'working' && !dirty && signedIn ? socialStarter(service, access, conn.slug, demo) : ''
  const Icon = ICON[service]
  return (
    <div className="space-y-4 px-6 pt-2 pb-5">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-surface-2 shadow-[inset_0_0_0_1px_var(--line)]">
          <Icon className="size-5 text-ink-2" strokeWidth={1.7} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold">{SOCIAL_NAME[service]}</div>
          <div className="text-[12.5px] text-ink-3">{entry.blurb}</div>
        </div>
      </div>

      <div className="rounded-[12px] bg-surface-2 px-3 py-2.5 text-[12px] leading-snug text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]">
        <div>{demo ? 'Try the review flow with a simulated account. Nothing leaves this demo.' : SOCIAL_GUIDE[service]}</div>
        {!demo && <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
          {SOCIAL_LINKS[service].map((l) => (
            <button key={l.url} onClick={() => void api.openExternal(l.url)} className="flex items-center gap-1 text-link hover:underline">
              {l.label} <ExternalLink className="size-3" />
            </button>
          ))}
        </div>}
      </div>

      <Field label="Name" hint="This label helps you tell connections apart. The service decides which channels and accounts the sign-in can reach.">
        <input value={name} onChange={(e) => { setName(e.target.value); setConfirm(false) }} placeholder={service === 'buffer' ? 'Buffer · Northwind' : 'Meta Ads · Harbor Audio'} aria-label="Name of this connection" className={inputClass} />
      </Field>

      {scope(who, (v) => { setWho(v); setConfirm(false) }, edit?.accounts, edit?.accounts === 'all')}

      <Field label="What agents may do" hint="This is Ensemble's own setting. It limits agents even if the service lets you do more.">
        <Segmented<SocialAccess>
          value={access}
          onChange={(v) => { setAccess(v); setConfirm(false) }}
          options={[
            { value: 'read', label: SOCIAL_ACCESS_LABEL.read },
            { value: 'confirm', label: SOCIAL_ACCESS_LABEL.confirm },
          ]}
        />
        <div className={cn('mt-1.5 text-[12px] leading-snug', access === 'confirm' ? 'text-ink-2' : 'text-ink-3')}>{socialAccessLine(access, service)}</div>
      </Field>

      <div className="rounded-[12px] px-3 py-2.5 shadow-[inset_0_0_0_1px_var(--line)]" aria-live="polite">
        <div className="flex items-center gap-2">
          <span className="text-[12px] font-medium text-ink-2">Sign in</span>
          <span className="min-w-0 flex-1 truncate text-right font-mono text-[10.5px] text-ink-4" title="Fixed address: it cannot be edited here">{host}</span>
        </div>
        {!conn ? (
          <div className="mt-1.5 text-[12px] text-ink-3">Save the connection first. Signing in happens next, only when you click it.</div>
        ) : (
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <span className={cn('flex min-w-0 items-center gap-1.5 text-[12px]', health ? TONE[health.tone] : 'text-ink-3')}>
              {signedIn && health?.tone === 'ok' ? <Check className="size-3.5 shrink-0" strokeWidth={2.75} /> : health?.tone === 'bad' ? <CircleAlert className="size-3.5 shrink-0" /> : <span className={cn('size-1.5 shrink-0 rounded-full', DOT[health?.tone || 'quiet'])} />}
              <span className="truncate">{health?.label}</span>
            </span>
            <span className="flex-1" />
            {busy === 'signing' ? (
              <span className="flex items-center gap-2 text-[12px] text-ink-3">
                <Spinner className="size-3" /> Finish in your browser…
                <Button size="sm" variant="ghost" onClick={() => void cancelSignIn()}>
                  Cancel
                </Button>
              </span>
            ) : (
              <>
                {signedIn && (
                  <>
                    <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => void tryIt()}>
                      {busy === 'trying' ? <Spinner className="size-3" /> : <RefreshCw className="size-3" />} {busy === 'trying' ? 'Trying' : 'Try it'}
                    </Button>
                    <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => void signOut()}>
                      <LogOut className="size-3" /> Sign out
                    </Button>
                  </>
                )}
                <Button size="sm" variant={signedIn ? 'secondary' : 'primary'} disabled={!!busy || dirty} onClick={() => void signIn()} title={dirty ? 'Save your changes first' : undefined}>
                  <LogIn className="size-3" /> {demo ? (signedIn ? 'Reconnect demo' : 'Simulate sign-in') : signedIn ? 'Sign in again' : 'Sign in with your browser'}
                </Button>
              </>
            )}
          </div>
        )}
        <div className="mt-2 text-[11.5px] leading-snug text-ink-4">
          {demo ? 'No browser or password needed.' : 'Sign in on the service’s page in your browser.'} You approve each change on this computer.{service === 'meta-ads' && !demo ? ' Ads can spend money.' : ''}
        </div>
        {starter && <div className="mt-3 rounded-[10px] bg-surface-2 px-3 py-2 text-[12px]">
          <div className="mb-1 flex items-center justify-between font-medium">
            Try in chat
            <button className="rounded px-1 text-link hover:underline" onClick={() => {
              void navigator.clipboard.writeText(starter).then(() => setNote({ tone: 'ok', text: 'Copied. Paste it in a chat with an account you selected.' }),
                () => setNote({ tone: 'quiet', text: 'Select the text and copy it to your chat.' }))
            }}>Copy prompt</button>
          </div>
          <p className="selectable break-words text-ink-2">{starter}</p>
        </div>}
        {tools.length > 0 && (
          <div className="mt-2 rounded-[10px] bg-surface-2 px-2.5 py-2 shadow-[inset_0_0_0_1px_var(--line)]">
            <div className="mb-1.5 text-[11px] text-ink-3">
              Available from {SOCIAL_NAME[service]} · access depends on your settings above
            </div>
            <ul className="flex max-h-[84px] flex-wrap gap-1 overflow-y-auto">
              {tools.map((t) => (
                <li key={t} className="selectable max-w-[260px] break-all rounded-[6px] bg-surface px-1.5 py-0.5 font-mono text-[11px] text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]">
                  {t}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {note && (
        <div role="status" className={cn('selectable rounded-[10px] px-3 py-2 text-[12.5px]', note.tone === 'bad' ? 'bg-bad-soft text-bad' : note.tone === 'warn' ? 'bg-warn-soft text-warn' : note.tone === 'ok' ? 'bg-surface-2 text-ok' : 'bg-surface-2 text-ink-3')}>
          {note.text}
        </div>
      )}
      {confirm && (widen.widens || moreAccess) && (
        <div role="alert" className="flex items-start gap-2.5 rounded-[10px] bg-warn-soft px-3 py-2.5 text-[12.5px] shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--warn)_30%,transparent)]">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warn" />
          <span className="min-w-0 flex-1">
            {widen.widens && <span className="block font-medium text-ink">{wideningLine(name.trim() || 'it', widen)}</span>}
            {moreAccess && <span className="block font-medium text-ink">Agents will be able to propose changes{service === 'meta-ads' ? ' to your ads' : ' and posts'}. You still approve each one.</span>}
            <span className="block text-ink-2">Save again to confirm, or put it back.</span>
          </span>
          <Button size="sm" variant="ghost" onClick={() => { setWho(conn?.accounts ?? who); setAccess(socialAccessOf(conn)); setConfirm(false) }}>
            Put it back
          </Button>
        </div>
      )}
      {!confirm && problem && dirty && name.trim().length + (who === 'all' ? 1 : who.length) > 0 && <div className="text-[12px] text-ink-3">{problem}</div>}

      <div ref={bottom} className="flex items-center gap-2 pt-1">
        {conn && (
          <Button variant="ghost" className="text-bad hover:bg-bad-soft" disabled={busy === 'signing'} onClick={() => void remove()}>
            <Trash2 className="size-3.5" /> Remove
          </Button>
        )}
        <span className="flex-1" />
        <Button variant="ghost" onClick={onDone}>
          {conn && !dirty ? 'Done' : 'Cancel'}
        </Button>
        {(!conn || dirty) && (
          <Button variant="primary" disabled={!!problem || !!busy} onClick={() => void save()}>
            {busy === 'saving' && <Spinner className="text-inverse" />} {busy === 'saving' ? 'Saving…' : confirm && (widen.widens || moreAccess) ? 'Confirm and save' : conn ? 'Save changes' : 'Save connection'}
          </Button>
        )}
      </div>
    </div>
  )
}
