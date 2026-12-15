import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Check, ChevronDown, CircleAlert, ExternalLink, FolderOpen, Import, LogIn, Plug, Plus, RefreshCw, Search, ShieldAlert, Trash2, UsersRound, Wrench, X } from 'lucide-react'
import { CATALOG, appOnly, fillSpec, secretKeys, toSlug, type CatalogEntry, type ConnectorSpec, type ConnectorView, type FoundConnector, type SocialService } from '@shared/connectors'
import { useStore } from '@/store'
import { api, cn, errorText, relative } from '@/lib/util'
import { Button, Menu, MenuItem, MenuLabel, MenuSeparator, Modal, Segmented, Spinner, Tip, Toggle, inputClass } from './ui'
import { OrbStack } from './Orb'
import { SocialAccessChip, SocialForm, SocialSection } from './SocialSetup'
import { SOCIAL_NAME, socialFind, socialHealth, socialNeedsSignIn, socialOf } from './socialView'
import { BrowserConnector } from './BrowserSetup'
import { catalogMatches, connectorArgs, connectorMatches, foundMatches, healthLine, healthOf, reaches, scopeOf, toolHits, toolName, wantsSignIn, widening, wideningLine } from './connectorsView'

type Step = { kind: 'list' } | { kind: 'catalog'; entry: CatalogEntry } | { kind: 'custom'; edit?: ConnectorView } | { kind: 'social'; service: SocialService; edit?: ConnectorView }

const SOURCE: Record<string, string> = { catalog: 'Added here', custom: 'Added by hand', 'claude-code': 'From Claude Code', codex: 'From Codex', desktop: 'From the Claude desktop app' }

/** Lines of KEY=VALUE, as people paste them from a README. */
const toPairs = (text: string): Record<string, string> | undefined => {
  const out: Record<string, string> = {}
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([^=:\s][^=:]*?)\s*[=:]\s*(.*)$/.exec(line)
    if (m) out[m[1].trim()] = m[2].trim()
  }
  return Object.keys(out).length ? out : undefined
}
const fromPairs = (m?: Record<string, string>): string => Object.entries(m || {}).map(([k, v]) => `${k}=${v}`).join('\n')

const TONE = { ok: 'text-ok', warn: 'text-warn', bad: 'text-bad', quiet: 'text-ink-3' } as const
const DOT = { ok: 'bg-ok', warn: 'bg-warn', bad: 'bg-bad', quiet: 'bg-ink-4' } as const

function TestBadge({ c }: { c: ConnectorView }) {
  const h = socialOf(c) ? socialHealth(c) : healthOf(c)
  const Icon = h.state === 'sign-in' ? LogIn : h.state === 'failing' ? CircleAlert : h.state === 'working' ? Check : null
  return (
    <span className={cn('flex min-w-0 items-center gap-1 text-[11.5px]', TONE[h.tone], h.state === 'sign-in' && 'font-medium')} title={h.state === 'failing' ? h.label : undefined}>
      {Icon ? <Icon className="size-3 shrink-0" strokeWidth={h.state === 'working' ? 2.75 : 2} /> : <span className={cn('size-1.5 shrink-0 rounded-full', DOT[h.tone])} />}
      <span className="truncate">{h.label}</span>
    </span>
  )
}

/** Who gets it, chosen per connector: every account (and new ones), or exactly the ones ticked. */
function ScopePicker({ value, onChange, before, allowAll = true }: { value: 'all' | string[]; onChange(v: 'all' | string[]): void; before?: 'all' | string[]; allowAll?: boolean }) {
  const accounts = useStore((s) => s.accounts)
  const scope = scopeOf(value, accounts)
  const [filter, setFilter] = useState('')
  const query = filter.trim().toLowerCase()
  const shown = accounts.filter(a => a.name.toLowerCase().includes(query))
  const scroll = useRef<HTMLDivElement>(null)
  useEffect(() => { scroll.current?.scrollTo(0, 0) }, [query])
  const removed = value === 'all' ? [] : value.filter((id) => !accounts.some((a) => a.id === id))
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[12px]">
        <span className="shrink-0 font-medium text-ink-2">Account access</span>
        <span className="truncate text-ink-3" title={scope.names.join(', ')}>{!allowAll && value !== 'all' && !removed.length && value.length
          ? `${value.length} of ${accounts.length} selected` : scope.label}</span>
      </div>
      {(accounts.length > 12 || filter) && (
        <label className="mb-2 flex h-8 items-center gap-2 rounded-[9px] bg-surface px-2.5 text-[12px] text-ink-3 shadow-[inset_0_0_0_1px_var(--line-2)] focus-within:shadow-[inset_0_0_0_1px_var(--a2)]">
          <Search className="size-3.5" />
          <input aria-label="Find an account" type="search" placeholder="Find an account" value={filter} onChange={e => setFilter(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-ink outline-none" />
          <span aria-live="polite">{shown.length} of {accounts.length}</span>
        </label>
      )}
      <div ref={scroll} role="group" aria-label="Accounts that get it" className="flex max-h-[84px] flex-wrap gap-1.5 overflow-y-auto p-0.5">
        {!query && allowAll && <button
          aria-pressed={value === 'all'}
          onClick={() => onChange('all')}
          className={cn('h-7 rounded-full px-3 text-[12px]', value === 'all' ? 'bg-ink text-inverse' : 'shadow-[inset_0_0_0_1px_var(--line-2)] hover:bg-hover')}
        >
          All, and new ones
        </button>}
        {query && !shown.length && <span className="text-xs text-ink-3">No matching accounts. Your selection is unchanged.</span>}
        {shown.map((a) => {
          const on = value !== 'all' && value.includes(a.id)
          return (
            <button
              key={a.id}
              title={a.name}
              aria-pressed={value === 'all' || on}
              onClick={() => onChange(value === 'all' ? [a.id] : on ? value.filter((x) => x !== a.id) : [...value, a.id])}
              className={cn('h-7 max-w-[180px] truncate rounded-full px-3 text-[12px]', on ? 'bg-ink text-inverse' : value === 'all' ? 'text-ink-3 shadow-[inset_0_0_0_1px_var(--line)]' : 'shadow-[inset_0_0_0_1px_var(--line-2)] hover:bg-hover')}
            >
              {a.name}
            </button>
          )
        })}
      </div>
      <div className="mt-1.5 text-[11.5px] leading-snug text-ink-4">
        {value === 'all' ? 'Every account gets it, including accounts you add later. Pick accounts to limit it to them.' : !value.length ? 'No account gets it yet. Pick the accounts whose agents should use it.' : before === 'all' ? 'Only the accounts picked get it from now on.' : 'Only the accounts picked get it. Accounts added later do not.'}
        {removed.length > 0 && ` ${removed.length === 1 ? 'One removed account stays' : `${removed.length} removed accounts stay`} on the list as before.`}
      </div>
    </div>
  )
}

/** The tools a connector offers, by the names agents call them; a search's matches first. */
function ToolList({ c, hits }: { c: ConnectorView; hits: string[] }) {
  const tools = healthOf(c).tools
  const matches = new Set(hits)
  const order = [...hits, ...tools.filter((t) => !matches.has(t))]
  const [limit, setLimit] = useState(40)
  return (
    <div className="mt-2 mb-0.5 rounded-[10px] bg-surface-2 px-2.5 py-2 shadow-[inset_0_0_0_1px_var(--line)]">
      <div className="mb-1.5 text-[11px] text-ink-3">
        {socialOf(c) ? <>Agents use these through <span className="font-mono text-ink-2">social_call</span>, not as separate tools</> : <>Agents call these as <span className="font-mono text-ink-2">{toolName(c.slug, '…')}</span></>}
      </div>
      <ul className="flex flex-wrap gap-1">
        {order.slice(0, limit).map((t) => (
          <li key={t}>
            <span title={socialOf(c) ? t : toolName(c.slug, t)} className={cn('selectable inline-block max-w-[260px] break-all rounded-[6px] px-1.5 py-0.5 font-mono text-[11px]', matches.has(t) ? 'bg-[color-mix(in_oklab,var(--action)_16%,transparent)] text-ink' : 'bg-surface text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]')}>
              {t}
            </span>
          </li>
        ))}
      </ul>
      {order.length > limit && <button className="mt-2 text-xs text-link" onClick={() => setLimit(limit + 40)}>Show {Math.min(order.length - limit, 40)} more tools</button>}
    </div>
  )
}

function ConnectorRow({ c, onChange, onEdit, query }: { c: ConnectorView; onChange(): void; onEdit(): void; query: string }) {
  const run = useStore((s) => s.run)
  const accounts = useStore((s) => s.accounts)
  const toast = useStore((s) => s.toast)
  const [testing, setTesting] = useState(false)
  const [signing, setSigning] = useState(false)
  const [expanded, setExpanded] = useState<{ query: string; open: boolean }>()
  const scope = scopeOf(c.accounts, accounts)
  const social = socialOf(c)
  const health = social ? socialHealth(c) : healthOf(c)
  const hits = toolHits(c, query)
  const showTools = health.tools.length > 0 && (expanded?.query === query ? expanded.open : hits.length > 0)
  const test = async (): Promise<void> => {
    setTesting(true)
    await run(api.connectorTest(c.id))
    setTesting(false)
    onChange()
  }
  const signIn = async (): Promise<void> => {
    setSigning(true)
    const t = await run(api.connectorSignIn(c.id))
    setSigning(false)
    onChange()
    if (t) toast(t.ok ? `Signed in to ${c.name}. Found ${t.partial ? 'at least ' : ''}${t.tools.length} tools for ${scope.phrase}.` : `Signed in to ${c.name}, but it did not connect: ${t.error || 'unknown error'}`, t.ok ? 'info' : 'warn')
  }
  const remove = async (): Promise<void> => {
    await run(api.connectorRemove(c.id))
    onChange()
  }
  const reached = accounts.filter((a) => reaches(c, a.id))
  return (
    <div className="py-2.5">
      <div className="flex items-center gap-3">
        <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-[10px] shadow-[inset_0_0_0_1px_var(--line)]', c.enabled ? 'bg-surface-2 text-ink-2' : 'bg-hover text-ink-4')}>
          <Plug className="size-4" strokeWidth={1.8} />
        </span>
        <button onClick={onEdit} aria-label={`Edit ${c.name}`} className="min-w-0 flex-1 text-left">
          <span className="flex items-baseline gap-2">
            <span className={cn('truncate text-[13px] font-medium', !c.enabled && 'text-ink-3')}>{c.name}</span>
            <span className="shrink-0 font-mono text-[10.5px] text-ink-4">{c.slug}</span>
          </span>
          <span className="mt-0.5 flex min-w-0 items-center gap-1.5">
            <TestBadge c={c} />
            {social && <SocialAccessChip c={c} />}
            <span className="shrink-0 text-[11.5px] text-ink-4">·</span>
            <Tip label={scope.kind === 'all' ? 'Every account, including accounts added later' : scope.names.length ? scope.names.join(', ') : 'No account gets it'} side="bottom">
              <span className={cn('flex min-w-0 shrink items-center gap-1 text-[11.5px]', scope.kind === 'none' ? 'text-warn' : 'text-ink-3')}>
                {scope.kind !== 'all' && reached.length > 0 && <OrbStack accounts={reached} size={11} max={4} />}
                <span className="truncate">{scope.label}</span>
              </span>
            </Tip>
          </span>
          <span className="mt-0.5 block truncate text-[11px] text-ink-4">
            {SOURCE[c.source]}
            {c.test ? ` · tried ${relative(c.test.at)}` : ''}
          </span>
        </button>
        {health.tools.length > 0 && (
          <button
            aria-expanded={showTools}
            onClick={() => setExpanded({ query, open: !showTools })}
            className="flex h-7 shrink-0 items-center gap-1 rounded-[8px] px-2 text-[11.5px] text-ink-3 transition-colors hover:bg-hover hover:text-ink"
          >
            <Wrench className="size-3" /> {health.tools.length}
            <ChevronDown className={cn('size-3 transition-transform', showTools && 'rotate-180')} />
          </button>
        )}
        {signing ? (
          <span className="flex items-center gap-2 text-[12px] text-ink-3">
            <Spinner className="size-3" /> Finish in your browser…
            <Button size="sm" variant="ghost" onClick={() => void api.connectorCancelSignIn()}>
              Cancel
            </Button>
          </span>
        ) : appOnly(c.spec) ? (
          <Button size="sm" variant="ghost" onClick={() => void remove()}>
            <Trash2 className="size-3" /> Remove
          </Button>
        ) : wantsSignIn(c) || socialNeedsSignIn(c) ? (
          <Button size="sm" variant="primary" onClick={() => void signIn()}>
            <LogIn className="size-3" /> Sign in
          </Button>
        ) : (
          <Button size="sm" variant="ghost" disabled={testing} onClick={() => void test()}>
            {testing ? <Spinner className="size-3" /> : <RefreshCw className="size-3" />} {testing ? 'Trying' : 'Try it'}
          </Button>
        )}
        <Toggle checked={c.enabled} onChange={(enabled) => void run(api.connectorSave({ ...c, enabled, spec: c.spec })).then(onChange)} label={`Use ${c.name}`} />
      </div>
      {showTools && (
        <div className="pl-11">
          <ToolList key={query} c={c} hits={hits} />
        </div>
      )}
    </div>
  )
}

/** The form for one connector from the catalog: only the fields it needs. */
function CatalogForm({ entry, onDone }: { entry: CatalogEntry; onDone(): void }) {
  const run = useStore((s) => s.run)
  const [values, setValues] = useState<Record<string, string>>({})
  const [who, setWho] = useState<'all' | string[]>('all')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const ready = entry.fields.every((f) => f.optional || values[f.key]?.trim())
  const save = async (): Promise<void> => {
    setBusy(true)
    setResult(null)
    const c = await run(api.connectorSave({ name: entry.name, slug: entry.slug, blurb: entry.blurb, spec: fillSpec(entry.spec, values), secrets: secretKeys(entry), source: 'catalog', catalogId: entry.id, accounts: who }))
    if (!c) return setBusy(false)
    const t = await run(api.connectorTest(c.id))
    setBusy(false)
    if (t?.ok) onDone()
    else setResult(t?.error || 'It did not connect.')
  }
  return (
    <div className="space-y-4 px-6 pt-2 pb-5">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-surface-2 shadow-[inset_0_0_0_1px_var(--line)]">
          <Plug className="size-5 text-ink-2" strokeWidth={1.7} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold">{entry.name}</div>
          <div className="text-[12.5px] text-ink-3">{entry.blurb}</div>
          {entry.needs && <div className="mt-1 text-[11.5px] text-ink-4">Runs on this computer and needs {entry.needs === 'node' ? 'Node.js' : 'uv (astral.sh/uv)'} installed.</div>}
        </div>
        {entry.docs && (
          <Button size="sm" variant="ghost" onClick={() => void api.openExternal(entry.docs as string)}>
            <ExternalLink className="size-3" /> About it
          </Button>
        )}
      </div>
      {entry.fields.map((f) => (
        <div key={f.key}>
          <div className="mb-1.5 flex items-baseline justify-between text-[12px]">
            <span className="font-medium text-ink-2">
              {f.label}
              {f.optional && <span className="font-normal text-ink-4"> · optional</span>}
            </span>
            {f.link && (
              <button onClick={() => void api.openExternal(f.link as string)} className="flex items-center gap-1 text-link hover:underline">
                Get one <ExternalLink className="size-3" />
              </button>
            )}
          </div>
          {f.folder ? (
            <div className="flex gap-2">
              <input readOnly value={values[f.key] || ''} placeholder="No folder chosen" className={inputClass} />
              <Button
                onClick={async () => {
                  const p = await api.pickFolder()
                  if (p) setValues((v) => ({ ...v, [f.key]: p }))
                }}
              >
                <FolderOpen className="size-3.5" /> Choose…
              </Button>
            </div>
          ) : (
            <input
              type={f.secret ? 'password' : 'text'}
              value={values[f.key] || ''}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
              placeholder={f.placeholder}
              spellCheck={false}
              autoComplete="off"
              className={inputClass}
            />
          )}
          {f.help && <div className="mt-1 text-[11.5px] text-ink-4">{f.help}</div>}
        </div>
      ))}
      <ScopePicker value={who} onChange={setWho} />
      {entry.fields.some((f) => f.secret) && <div className="text-[11.5px] leading-snug text-ink-4">Keys are encrypted with your Windows account and stay on this computer. Agents use them through the connector; they are never put in a chat.</div>}
      {result && <div className="selectable rounded-[10px] bg-bad-soft px-3 py-2 text-[12.5px] text-bad">{result} It is saved, so you can fix it and try again from the list.</div>}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button variant="primary" disabled={!ready || busy} onClick={() => void save()}>
          {busy && <Spinner className="text-inverse" />} {busy ? 'Connecting…' : 'Connect'}
        </Button>
      </div>
    </div>
  )
}

/** Any connector, by hand: a program to run or an address, with its settings. */
function CustomForm({ edit, onDone }: { edit?: ConnectorView; onDone(): void }) {
  const run = useStore((s) => s.run)
  const accounts = useStore((s) => s.accounts)
  const [name, setName] = useState(edit?.name || '')
  const [kind, setKind] = useState<ConnectorSpec['kind']>(edit?.spec.kind || 'stdio')
  const [command, setCommand] = useState(edit?.spec.command || '')
  const [args, setArgs] = useState((edit?.spec.args || []).join('\n'))
  const [url, setUrl] = useState(edit?.spec.url || '')
  const [env, setEnv] = useState(fromPairs(edit?.spec.env))
  const [headers, setHeaders] = useState(fromPairs(edit?.spec.headers))
  const [who, setWho] = useState<'all' | string[]>(edit?.accounts || 'all')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const team = useStore((s) => s.accounts)
  const widen = widening(edit?.accounts, who, team)
  const [confirm, setConfirm] = useState(false)
  const ready = name.trim() && (kind === 'stdio' ? command.trim() : /^https?:\/\//.test(url.trim()))
  const save = async (): Promise<void> => {
    // Handing an existing connector to more accounts is said out loud and asked once, never done by a stray click.
    if (widen.widens && !confirm) return setConfirm(true)
    setConfirm(false)
    setBusy(true)
    setResult(null)
    const list = connectorArgs(args, edit?.spec.args)
    const c = await run(
      api.connectorSave({
        id: edit?.id,
        name,
        slug: edit?.slug || toSlug(name),
        blurb: edit?.blurb,
        spec: kind === 'stdio' ? { kind, command: command.trim(), args: list, env: toPairs(env) } : { kind, url: url.trim(), headers: toPairs(headers) },
        secrets: edit?.secrets,
        accounts: who,
        enabled: edit?.enabled ?? true,
        source: edit?.source || 'custom',
        catalogId: edit?.catalogId,
      }),
    )
    if (!c) return setBusy(false)
    const t = await run(api.connectorTest(c.id))
    setBusy(false)
    if (t?.ok) onDone()
    else setResult(t?.error || 'It did not connect.')
  }
  const secretNote = edit && edit.secrets.length ? `Saved secrets (${edit.secrets.join(', ')}) show empty: leave them empty to keep them, or type a new value.` : ''
  return (
    <div className="space-y-3.5 px-6 pt-2 pb-5">
      <div className="flex gap-3">
        <div className="min-w-0 flex-1">
          <div className="mb-1.5 text-[12px] font-medium text-ink-2">Name</div>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="For example: Notion" className={inputClass} />
        </div>
        <div>
          <div className="mb-1.5 text-[12px] font-medium text-ink-2">Runs as</div>
          <Segmented<ConnectorSpec['kind']>
            value={kind}
            onChange={setKind}
            options={[
              { value: 'stdio', label: 'A program' },
              { value: 'http', label: 'An address' },
            ]}
          />
        </div>
      </div>
      {kind === 'stdio' ? (
        <>
          <div className="grid grid-cols-[160px_1fr] items-start gap-3">
            <div>
              <div className="mb-1.5 text-[12px] font-medium text-ink-2">Command</div>
              <input value={command} onChange={(e) => setCommand(e.target.value)} placeholder="npx" spellCheck={false} className={cn(inputClass, 'font-mono text-[12px]')} />
            </div>
            <div>
              <div className="mb-1.5 text-[12px] font-medium text-ink-2">
                Arguments <span className="font-normal text-ink-4">· one per line, spaces are kept</span>
              </div>
              {/* Several lines, so an argument with spaces in it (a script, a path) survives an edit as it was saved. */}
              <textarea
                value={args}
                onChange={(e) => setArgs(e.target.value)}
                rows={Math.min(4, Math.max(2, args.split(/\r?\n/).length))}
                placeholder={'-y\n@some/mcp-server'}
                spellCheck={false}
                className={cn(inputClass, 'h-auto min-h-8 resize-y py-1.5 font-mono text-[12px] leading-[1.45] whitespace-pre')}
              />
            </div>
          </div>
          <div>
            <div className="mb-1.5 text-[12px] font-medium text-ink-2">Settings (one KEY=value per line)</div>
            <textarea value={env} onChange={(e) => setEnv(e.target.value)} rows={3} placeholder="API_KEY=…" spellCheck={false} className={cn(inputClass, 'h-auto py-2 font-mono text-[12px]')} />
          </div>
        </>
      ) : (
        <>
          <div>
            <div className="mb-1.5 text-[12px] font-medium text-ink-2">Address</div>
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/mcp" spellCheck={false} className={cn(inputClass, 'font-mono text-[12px]')} />
          </div>
          <div>
            <div className="mb-1.5 text-[12px] font-medium text-ink-2">Headers (one Name: value per line)</div>
            <textarea value={headers} onChange={(e) => setHeaders(e.target.value)} rows={2} placeholder="Authorization: Bearer …" spellCheck={false} className={cn(inputClass, 'h-auto py-2 font-mono text-[12px]')} />
          </div>
        </>
      )}
      {secretNote && <div className="text-[11.5px] text-ink-4">{secretNote}</div>}
      <ScopePicker
        value={who}
        onChange={(v) => {
          setWho(v)
          setConfirm(false)
        }}
        before={edit?.accounts}
      />
      {confirm && widen.widens && (
        <div role="alert" className="flex items-start gap-2.5 rounded-[10px] bg-warn-soft px-3 py-2.5 text-[12.5px] shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--warn)_30%,transparent)]">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warn" />
          <span className="min-w-0 flex-1">
            <span className="block font-medium text-ink">{wideningLine(name.trim() || 'it', widen)}</span>
            <span className="block text-ink-2">Their agents could use its tools from the next message on. Save again to confirm, or put the accounts back.</span>
          </span>
          <Button size="sm" variant="ghost" onClick={() => { setWho(edit?.accounts || 'all'); setConfirm(false) }}>
            Put them back
          </Button>
        </div>
      )}
      {result && <div className="selectable rounded-[10px] bg-bad-soft px-3 py-2 text-[12.5px] text-bad">{result} It is saved, so you can fix it and try again.</div>}
      <div className="flex items-center gap-2 pt-1">
        {edit && (
          <Button
            variant="ghost"
            className="text-bad hover:bg-bad-soft"
            onClick={() => void run(api.connectorRemove(edit.id)).then(onDone)}
          >
            <Trash2 className="size-3.5" /> Remove
          </Button>
        )}
        <span className="flex-1" />
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button variant="primary" disabled={!ready || busy} onClick={() => void save()}>
          {busy && <Spinner className="text-inverse" />} {busy ? 'Connecting…' : confirm && widen.widens ? 'Give them access and save' : 'Save and try it'}
        </Button>
      </div>
    </div>
  )
}

/** Outside services the team's agents can use: the ones connected, a catalog, and what other apps already have. */
export function ConnectorsDialog() {
  const open = useStore((s) => s.modal?.kind === 'connectors')
  const setModal = useStore((s) => s.setModal)
  const run = useStore((s) => s.run)
  const toast = useStore((s) => s.toast)
  const accounts = useStore((s) => s.accounts)
  const [list, setList] = useState<ConnectorView[]>([])
  const [found, setFound] = useState<FoundConnector[]>([])
  const [step, setStep] = useState<Step>({ kind: 'list' })
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [forAccount, setForAccount] = useState<string | null>(null)
  const search = useRef<HTMLInputElement>(null)
  const tick = useStore((s) => s.connectorsTick)

  const load = (): void => {
    void api.connectors().then(setList, (e) => setError(errorText(e)))
    void api.connectorsFound().then(setFound, () => setFound([]))
  }
  useEffect(() => {
    if (!open) return
    setStep({ kind: 'list' })
    setQuery('')
    setForAccount(null)
    load()
  }, [open])
  // A sign-in renewed or ran out in the background.
  useEffect(() => {
    if (open && tick) load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick])

  const have = useMemo(() => new Set(list.map((c) => c.catalogId).filter(Boolean)), [list])
  const fresh = found.filter((f) => !f.added && !f.appOnly)
  const account = accounts.find((a) => a.id === forAccount)
  const shown = list.filter((c) => connectorMatches(c, query) && (!account || (c.enabled && reaches(c, account.id))))
  const shownFound = fresh.filter((f) => foundMatches(f, query))
  // Buffer and Meta Ads have an area of their own (Social & ads), so the plain catalog leaves them out.
  const shownCatalog = CATALOG.filter((e) => e.group !== 'Social' && catalogMatches(e, query))
  const socialShown = socialFind(query).services.length > 0
  const showBrowser = account?.provider !== 'operator' && 'browser extension brave chrome plugin tabs your browser'.includes(query.trim().toLowerCase())
  const nothing = !!query.trim() && !showBrowser && !shown.length && !shownFound.length && !shownCatalog.length && !socialShown
  const edit = (c: ConnectorView): void => {
    const service = socialOf(c)
    setStep(service ? { kind: 'social', service, edit: c } : { kind: 'custom', edit: c })
  }
  const back = (): void => {
    setStep({ kind: 'list' })
    load()
  }
  const bring = async (f: FoundConnector): Promise<void> => {
    const c = await run(api.connectorSave({ name: f.name, slug: f.slug, spec: f.spec, source: f.source }))
    if (!c) return
    load()
    let t = await run(api.connectorTest(c.id))
    load()
    // An online service that wants a sign-in gets one right away: its page opens in the browser.
    if (t?.needsSignIn) {
      toast(`Sign in to ${f.name} in your browser to finish.`, 'info')
      t = await run(api.connectorSignIn(c.id))
      load()
    }
    const scope = scopeOf(c.accounts, accounts)
    toast(t?.ok ? `${f.name} works. Found ${t.partial ? 'at least ' : ''}${t.tools.length} tools for ${scope.phrase}.` : `${f.name} was added but did not connect${t?.error ? `: ${t.error}` : '.'}`, t?.ok ? 'info' : 'warn')
  }

  const title = step.kind === 'catalog' ? `Connect ${step.entry.name}` : step.kind === 'social' ? (step.edit ? step.edit.name : `Connect ${SOCIAL_NAME[step.service]}`) : step.kind === 'custom' ? (step.edit ? step.edit.name : 'Add a connector by hand') : 'Connectors'
  return (
    <Modal
      open={open}
      onClose={() => setModal(null)}
      title={title}
      description={step.kind === 'list' ? 'Choose which accounts can use each service and see the tools it offers.' : undefined}
      width={680}
    >
      {step.kind !== 'list' && (
        <button onClick={back} className="mx-6 mb-1 flex w-fit items-center gap-1 text-[12px] font-medium text-ink-3 hover:text-ink">
          <ArrowLeft className="size-3.5" /> All connectors
        </button>
      )}
      <div className="overflow-y-auto">
        {step.kind === 'catalog' && <CatalogForm entry={step.entry} onDone={back} />}
        {step.kind === 'custom' && <CustomForm edit={step.edit} onDone={back} />}
        {step.kind === 'social' && (
          <SocialForm
            key={step.edit?.id ?? step.service}
            service={step.service}
            edit={step.edit}
            list={list}
            scope={(value, onChange, before, allowAll) => <ScopePicker value={value} onChange={onChange} before={before} allowAll={allowAll} />}
            onDone={back}
          />
        )}
        {step.kind === 'list' && (
          <div className="px-6 pt-2 pb-6">
            {error && <div className="selectable mb-3 rounded-[10px] bg-bad-soft px-3 py-2 text-[12.5px] text-bad">{error}</div>}
            <div className="sticky top-0 z-[1] -mx-6 mb-2 flex items-center gap-2 bg-raised px-6 pt-1 pb-2">
              <label className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-[9px] bg-surface px-2.5 text-ink-3 shadow-[inset_0_0_0_1px_var(--line-2)] focus-within:shadow-[inset_0_0_0_1px_var(--a2)]">
                <Search className="size-3.5 shrink-0" />
                <input
                  ref={search}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && query) {
                      e.stopPropagation()
                      setQuery('')
                    }
                  }}
                  placeholder="Search services, tools and the catalog"
                  aria-label="Search connectors, their tools and the catalog"
                  className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-4"
                />
                {query && (
                  <button aria-label="Clear the search" onClick={() => { setQuery(''); search.current?.focus() }} className="rounded p-0.5 hover:text-ink">
                    <X className="size-3.5" />
                  </button>
                )}
              </label>
              {accounts.length > 1 && list.length > 0 && (
                <Menu
                  align="end"
                  width={240}
                  trigger={
                    <button aria-label={`Show connectors for ${account ? account.name : 'every account'}`} className="flex h-8 max-w-[200px] shrink-0 items-center gap-1.5 rounded-[9px] bg-surface px-2.5 text-[12.5px] text-ink-2 shadow-[inset_0_0_0_1px_var(--line-2)] hover:bg-hover">
                      <UsersRound className="size-3.5 shrink-0 text-ink-3" />
                      <span className="truncate">{account ? account.name : 'Every account'}</span>
                      <ChevronDown className="size-3 shrink-0 text-ink-4" />
                    </button>
                  }
                >
                  <MenuLabel>Show what an account's agents get</MenuLabel>
                  <MenuItem checked={!forAccount} hint={`${list.length} connected`} onSelect={() => setForAccount(null)}>
                    Every account
                  </MenuItem>
                  <MenuSeparator />
                  {accounts.map((a) => {
                    const n = list.filter((c) => c.enabled && reaches(c, a.id)).length
                    return (
                      <MenuItem key={a.id} checked={forAccount === a.id} hint={`${n} in use`} onSelect={() => setForAccount(a.id)}>
                        {a.name}
                      </MenuItem>
                    )
                  })}
                </Menu>
              )}
            </div>
            {showBrowser && <BrowserConnector />}
            <SocialSection list={list} query={query} onOpen={(service) => setStep({ kind: 'social', service })} />
            {list.length > 0 && (
              <>
                <div className="mb-0.5 flex items-baseline justify-between gap-3">
                  <span className="text-[12px] font-medium text-ink-3">{account ? `What ${account.name}'s agents get` : 'Connected'}</span>
                  <span className="truncate text-[11.5px] text-ink-4">{healthLine(shown.map((c) => (socialNeedsSignIn(c) && !wantsSignIn(c) ? { ...c, test: { ok: false, tools: [], needsSignIn: true, at: 0 } } : c)))}</span>
                </div>
                {shown.length > 0 ? (
                  <div className="divide-y divide-line">
                    {shown.map((c) => (
                      <ConnectorRow key={c.id} c={c} query={query} onChange={load} onEdit={() => edit(c)} />
                    ))}
                  </div>
                ) : (
                  <p className="py-2 text-[12.5px] text-ink-3">
                    {account && !query ? `No connector reaches ${account.name} yet. Edit one to add it, or connect a new one below.` : 'No connected service matches.'}
                  </p>
                )}
              </>
            )}
            {shownFound.length > 0 && (
              <div className="mt-5">
                <div className="mb-1.5 text-[12px] font-medium text-ink-3">Already set up in your other apps</div>
                <div className="divide-y divide-line rounded-[12px] px-3 shadow-[inset_0_0_0_1px_var(--line)]">
                  {shownFound.map((f) => (
                    <div key={f.key} className="flex items-center gap-3 py-2">
                      <Import className="size-4 shrink-0 text-ink-3" strokeWidth={1.8} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium">{f.name}</span>
                        <span className="block truncate text-[11.5px] text-ink-4">
                          {f.where} · {f.spec.kind === 'stdio' ? 'a program' : 'an address'}
                          {f.mayNeedSignIn ? ' · you sign in once in your browser' : ''}
                        </span>
                      </span>
                      <Button size="sm" onClick={() => void bring(f)}>
                        <Plus className="size-3" /> Bring in
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="mt-5 mb-1.5 flex items-baseline justify-between">
              <span className="text-[12px] font-medium text-ink-3">Add a connector</span>
              <button onClick={() => setStep({ kind: 'custom' })} className="text-[12px] font-medium text-link hover:underline">
                Add one by hand…
              </button>
            </div>
            {shownCatalog.length > 0 ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {shownCatalog.map((e) => (
                  <button
                    key={e.id}
                    disabled={have.has(e.id)}
                    onClick={() => setStep({ kind: 'catalog', entry: e })}
                    className="group/c flex min-w-0 flex-col items-start rounded-[12px] bg-surface px-3 py-2.5 text-left shadow-card transition-shadow hover:shadow-float disabled:opacity-50 disabled:hover:shadow-card"
                  >
                    <span className="flex w-full items-center gap-1.5">
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{e.name}</span>
                      {have.has(e.id) ? <Check className="size-3.5 text-ok" strokeWidth={2.5} /> : <span className="text-[10.5px] text-ink-4">{e.fields.some((f) => !f.optional) ? (e.fields.some((f) => f.secret) ? 'key' : 'folder') : 'free'}</span>}
                    </span>
                    <span className="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-ink-3">{e.blurb}</span>
                  </button>
                ))}
              </div>
            ) : (
              !(socialShown && query.trim()) && <p className="text-[12.5px] text-ink-3">{nothing ? `Nothing matches “${query.trim()}”. A service that is not listed can be added by hand.` : 'No catalog entry matches.'}</p>
            )}
            <p className="mt-3 text-[11.5px] leading-relaxed text-ink-4">
              Only connect services you trust. Check which accounts have access and what the service lets them change.
            </p>
          </div>
        )}
      </div>
    </Modal>
  )
}
