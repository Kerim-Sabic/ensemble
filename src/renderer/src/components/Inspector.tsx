import { ActivityLabel } from './ActivityLabel'
import { memo, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowRight, Ban, Check, ChevronRight, CircleAlert, CircleDashed, Coins, ExternalLink, FilePen, FileText, FolderOpen, Gauge, GitBranch, GitMerge, Globe, Pause, RefreshCw, Search, ShieldQuestion } from 'lucide-react'
import type { Account, AgentState, ChangedFile, Item, Task } from '@shared/types'
import { taskUsageLine } from '@shared/usage-report'
import { TaskEstimateDetails } from './usage/TaskEstimateDetails'
import { agentKey, focusOf, isBusy, leadOf, useStore, useTeam } from '@/store'
import { accentVars, api, cn, duration, prettyModel, runLabel, siteOf, until } from '@/lib/util'
import { compactNumber, planFrom, samePath, splitPath, touchedFiles, vaultTouches, type PlanStep } from '@/lib/derive'
import { LiveFrame, Pointer, SurfaceIcon } from './screen/Screen'
import { useScreens, type ScreenEntry } from './screen/LiveView'
import { Button, IconButton, Modal, Spinner, Tip } from './ui'
import { Orb, OrbStack } from './Orb'
import { useWhy, WhyBar } from './why/Why'
import { Markdown } from './Markdown'
import { EvidenceBlock } from './evidence/Evidence'
import { useElapsed, waitingLabel } from './chat/Cards'
import { MediaTile } from './Media'
import { mediaKind } from '@shared/tools'
import { reportWords } from '@shared/outcome'
import { tierOfModel } from '@shared/budget'
import { groupAgents } from './ultra/groups'
import { GroupRow, usePhases } from './ultra/Team'
import { began, Done, rendered } from '@/lib/perf'
import { useLazyStore } from '@/lib/lazy'
import { askWords } from '@/lib/stage'
import { askLine } from './live/asks'
import { awaitsReview, finishedOpen, needLine, seenKey, workLine, workOf, type AgentNow, type Need } from './activity'
import { deliverables, type Deliverable } from './deliverables'
import { DeliverablesList } from './DeliverablesList'

const EMPTY: Item[] = []
const NO_TASKS: Task[] = []

function Section({ title, right, children, startOpen = true }: { title: ReactNode; right?: ReactNode; children: ReactNode; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen)
  return (
    <section className="border-b border-line last:border-b-0">
      <div className="flex h-10 items-center gap-1 pr-2.5 pl-2">
        <button onClick={() => setOpen((o) => !o)} className="flex h-7 min-w-0 flex-1 items-center gap-1 rounded-[7px] px-1.5 text-left text-[12px] font-medium text-ink-2 hover:text-ink">
          <ChevronRight className={cn('size-3.5 shrink-0 text-ink-4 transition-transform duration-200', open && 'rotate-90')} />
          <span className="truncate">{title}</span>
        </button>
        {right}
      </div>
      {open && <div className="animate-fade-in px-3.5 pb-3.5">{children}</div>}
    </section>
  )
}

// ───────────── plan ─────────────

function StepRow({ step, live }: { step: PlanStep; live: boolean }) {
  const doing = step.status === 'in_progress'
  return (
    <li className="flex items-start gap-2.5 py-[3px] text-[12.5px] leading-snug">
      <span className="mt-[2px] flex size-[15px] shrink-0 items-center justify-center">
        {step.status === 'completed' ? (
          <span className="flex size-[15px] items-center justify-center rounded-full bg-ok text-white">
            <Check className="size-2.5" strokeWidth={3.5} />
          </span>
        ) : doing ? (
          live ? (
            <span className="plan-doing size-[15px] rounded-full" />
          ) : (
            <span className="flex size-[15px] items-center justify-center rounded-full border-[1.5px] border-ink-2">
              <span className="size-[5px] rounded-full bg-ink-2" />
            </span>
          )
        ) : (
          <span className="size-[15px] rounded-full border-[1.5px] border-ink-4" />
        )}
      </span>
      <span className={cn('min-w-0', step.status === 'completed' ? 'text-ink-3' : doing ? 'font-medium text-ink' : 'text-ink-2')}>
        {doing && live && step.active ? <span className="shimmer-text">{step.active}</span> : step.text}
      </span>
    </li>
  )
}

function PlanSection({ chatId, account, isLead }: { chatId: string; account: Account; isLead: boolean }) {
  const items = useLazyStore((s) => s.items[agentKey(chatId, account.id)] ?? EMPTY, `${chatId}|${account.id}`)
  const live = useLazyStore((s) => isBusy(s.agents[agentKey(chatId, account.id)]), `${chatId}|${account.id}`)
  const steps = useMemo(() => planFrom(items), [items])
  if (!steps.length) return null
  const done = steps.filter((s) => s.status === 'completed').length
  return (
    <Section
      title={isLead ? 'Plan' : `${account.name}'s plan`}
      right={
        <span className="tabular flex items-center gap-2 text-[11.5px] text-ink-3">
          {done} of {steps.length}
          <span className="h-1 w-10 overflow-hidden rounded-full bg-line-2">
            <span className="block h-full rounded-full bg-ok transition-[width] duration-500 ease-out" style={{ width: `${(done / steps.length) * 100}%` }} />
          </span>
        </span>
      }
    >
      <ol style={accentVars(account.accent)}>
        {steps.map((s, i) => (
          <StepRow key={i} step={s} live={live} />
        ))}
      </ol>
    </Section>
  )
}

// ───────────── who is doing what ─────────────

const TeamRow = memo(function TeamRow({ chatId, account, lead, focused, nested }: { chatId: string; account: Account; lead: boolean; focused: boolean; nested?: boolean }) {
  const st = useLazyStore((s): AgentState | undefined => s.agents[agentKey(chatId, account.id)], `${chatId}|${account.id}`)
  const out = useStore((s) => s.statuses[account.id]?.state === 'signed-out')
  const task = useLazyStore((s) => (st?.taskId ? s.tasks[chatId]?.find((t) => t.id === st.taskId) : undefined), `${chatId}|${st?.taskId || ''}`)
  const setFocus = useStore((s) => s.setFocus)
  const dry = useStore((s) => {
    const u = s.usage[account.id]
    return [u?.session, u?.weekly].find((w) => w && (w.status === 'rejected' || w.utilization >= 1) && w.resetsAt && w.resetsAt > Date.now())?.resetsAt
  })
  const busy = isBusy(st)
  const elapsed = useElapsed(busy ? st?.turnStartedAt : undefined)
  const waiting = st?.phase === 'waiting'
  return (
    <button
      onClick={() => setFocus(account.id)}
      style={accentVars(account.accent)}
      className={cn('flex w-full items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-left transition-colors', focused ? 'bg-active' : 'hover:bg-hover')}
    >
      {/* A sub-agent is set in a little, under whoever started it. */}
      {account.spawned && !nested && <span className={cn('shrink-0 border-b border-l border-line-2', account.spawned.depth > 1 ? 'ml-3.5 h-3 w-2.5' : 'ml-0.5 h-3 w-1.5', '-mt-2 rounded-bl-[5px]')} />}
      <Orb account={account} size={account.spawned ? 17 : 20} phase={st?.phase} off={out} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-1.5">
          <span className={cn('text-[12.5px] font-medium', account.spawned ? 'shrink-0' : 'truncate')}>{account.name}</span>
          {lead && <span className="text-[10.5px] text-ink-3">Lead</span>}
          {account.spawned && <span className="min-w-0 truncate text-[10.5px] text-ink-4">{account.role}</span>}
        </span>
        <span className={cn('block text-[11.5px] leading-[15px]', waiting ? 'break-words' : 'truncate')}>
          {out ? (
            <span className="text-warn">Signed out</span>
          ) : waiting ? (
            <span className="flex items-start gap-1 font-medium text-warn">
              <ShieldQuestion className="mt-0.5 size-3 shrink-0" /> <span className="min-w-0">{st?.activity || 'Needs your OK'}</span>
            </span>
          ) : busy ? (
            <ActivityLabel state={st} />
          ) : dry ? (
            <span className="text-warn">Out of allowance · back in {until(dry)}</span>
          ) : st?.phase === 'error' ? (
            <span className="text-bad">Stopped with a problem</span>
          ) : (
            <span className="text-ink-3">{task ? task.title : 'Idle'}</span>
          )}
        </span>
      </span>
      {busy && !waiting && elapsed > 3000 && <span className="tabular shrink-0 text-[11px] text-ink-4">{duration(elapsed)}</span>}
    </button>
  )
})

// ───────────── screens in use ─────────────

function MiniScreen({ entry }: { entry: ScreenEntry }) {
  const watch = useStore((s) => s.watch)
  const sc = entry.screen as NonNullable<ScreenEntry['screen']>
  const last = entry.steps[entry.steps.length - 1]
  const shot = [...entry.steps].reverse().find((s) => s.shot)?.shot
  return (
    <button
      onClick={() => watch(entry.key)}
      style={accentVars(entry.account.accent)}
      className={cn(
        'group/ms block w-full overflow-hidden rounded-[11px] bg-surface text-left shadow-card transition-shadow hover:shadow-float',
        sc.active && 'shadow-[0_0_0_1px_color-mix(in_oklab,var(--a2)_45%,var(--line)),0_10px_26px_-14px_color-mix(in_oklab,var(--a2)_55%,transparent)]',
      )}
    >
      <div className="relative w-full overflow-hidden bg-surface-3" style={{ aspectRatio: String(sc.width / sc.height) }}>
        <LiveFrame screenKey={entry.key} still={shot} className="absolute inset-0 size-full object-fill" />
        {sc.pointer && <Pointer pointer={sc.pointer} account={entry.account} small />}
        {sc.active && (
          <span className="absolute top-1.5 left-1.5 flex h-[18px] items-center gap-1 rounded-full bg-black/60 pr-2 pl-1.5 text-[10px] font-medium text-white">
            <span className="size-1.5 animate-pulse-soft rounded-full bg-[#ff5b4f]" /> Live
          </span>
        )}
      </div>
      <div className="flex h-8 items-center gap-1.5 px-2.5 text-[11.5px]">
        <Orb account={entry.account} size={13} live={sc.active} />
        <span className="shrink-0 font-medium">{entry.account.name}</span>
        <span className={cn('min-w-0 flex-1 truncate', sc.active && last?.status === 'running' ? 'shimmer-text' : 'text-ink-3')}>
          {sc.active && last ? last.label : entry.kind === 'desktop' ? 'This computer' : entry.kind === 'brave' ? ['Your browser', siteOf(sc.url)].filter(Boolean).join(' · ') : siteOf(sc.url) || 'Browser'}
        </span>
        <SurfaceIcon kind={entry.kind} className="size-3 shrink-0 text-ink-4" />
      </div>
    </button>
  )
}

function ScreensSection({ chatId }: { chatId: string }) {
  const entries = useScreens(chatId)
  const watch = useStore((s) => s.watch)
  if (!entries.length) return null
  const open = entries.filter((e) => e.screen)
  const live = open.filter((e) => e.screen?.active).length
  const recorded = entries.filter((e) => !e.screen)
  return (
    <Section title="Screens" right={<span className="tabular text-[11.5px] text-ink-3">{live ? `${live} live` : open.length ? `${open.length} open` : ''}</span>}>
      <div className="space-y-2">
        {open.map((e) => (
          <MiniScreen key={e.key} entry={e} />
        ))}
        {recorded.map((e) => (
          <button key={e.key} onClick={() => watch(e.key, e.steps[e.steps.length - 1]?.id)} className="-mx-2 flex w-[calc(100%+16px)] items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-left transition-colors hover:bg-hover">
            <SurfaceIcon kind={e.kind} className="size-3.5 shrink-0 text-ink-3" />
            <span className="min-w-0 flex-1 truncate text-[12.5px]">
              {e.account.name}'s {e.kind === 'browser' ? 'browser' : e.kind === 'brave' ? 'time in your browser' : 'time on the computer'}
            </span>
            <span className="tabular shrink-0 text-[11px] text-ink-4">{e.steps.length} steps</span>
          </button>
        ))}
      </div>
    </Section>
  )
}

// ───────────── notes in the vault ─────────────

function NotesSection({ chatId }: { chatId: string }) {
  const team = useTeam()
  const vault = useStore((s) => s.vault)
  const setView = useStore((s) => s.setView)
  const sig = useLazyStore((s) => team.map((a) => `${s.items[agentKey(chatId, a.id)]?.length || 0}${s.agents[agentKey(chatId, a.id)]?.phase || ''}`).join('|'), `${chatId}|${team.map((a) => a.id).join()}`)
  const notes = useMemo(() => {
    if (!vault) return []
    const st = useStore.getState()
    const all = new Map<string, { path: string; how: 'read' | 'wrote'; ts: number; who: Account[] }>()
    for (const a of team) {
      for (const t of vaultTouches(st.items[agentKey(chatId, a.id)] || EMPTY, vault.path)) {
        const k = t.path.toLowerCase()
        const e = all.get(k) || { path: t.path, how: t.how, ts: 0, who: [] }
        if (t.how === 'wrote') e.how = 'wrote'
        e.ts = Math.max(e.ts, t.ts)
        if (!e.who.includes(a)) e.who.push(a)
        all.set(k, e)
      }
    }
    // What was written matters more than what was only looked at.
    return [...all.values()].sort((x, y) => Number(y.how === 'wrote') - Number(x.how === 'wrote') || y.ts - x.ts)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, chatId, team, vault])
  const [all, setAll] = useState(false)
  if (!vault || !notes.length) return null
  const wrote = notes.filter((n) => n.how === 'wrote').length
  return (
    <Section
      title={vault.name}
      right={
        <button onClick={() => setView('memory')} className="rounded-full bg-hover px-2 py-0.5 text-[11px] text-ink-2 hover:text-ink">
          {wrote ? `${wrote} written` : `${notes.length} read`}
        </button>
      }
    >
      <div className="-mx-2 space-y-px">
        {(all ? notes : notes.slice(0, 8)).map((n) => {
          const { dir, name } = splitPath(n.path.replace(/\.md$/i, ''))
          return (
            <button key={n.path} onClick={() => void api.vaultOpen(n.path)} className="flex w-full items-center gap-2 rounded-[9px] px-2 py-[5px] text-left transition-colors hover:bg-hover">
              <Tip label={n.how === 'wrote' ? 'Written to' : 'Read'} side="left">
                <span className="flex w-3.5 shrink-0 justify-center">{n.how === 'wrote' ? <FilePen className="size-3.5 text-ok" strokeWidth={1.9} /> : <FileText className="size-3.5 text-ink-4" strokeWidth={1.75} />}</span>
              </Tip>
              <span className="min-w-0 flex-1 truncate text-[12.5px]">
                {name}
                {dir && <span className="ml-1.5 text-[11.5px] text-ink-4">{dir}</span>}
              </span>
              <span className="flex shrink-0">
                <OrbStack accounts={n.who} size={12} max={3} />
              </span>
            </button>
          )
        })}
      </div>
      {notes.length > 8 && (
        <button onClick={() => setAll((a) => !a)} className="mt-1 text-[11.5px] font-medium text-ink-3 hover:text-ink">
          {all ? 'Show fewer' : `Show all ${notes.length}`}
        </button>
      )}
    </Section>
  )
}

// ───────────── what this chat has spent ─────────────

/** Rough relative cost of a token at each tier, from the usual price steps between model sizes. */
const WEIGHT: Record<string, number> = { top: 1, strong: 0.6, mid: 0.2, light: 0.067 }

function SpendSection({ chatId }: { chatId: string }) {
  const team = useTeam(true)
  const sig = useLazyStore((s) => team.map((a) => s.items[agentKey(chatId, a.id)]?.length || 0).join('|'), `${chatId}|${team.map((a) => a.id).join()}`)
  const spend = useMemo(() => {
    const st = useStore.getState()
    const by = new Map<string, { label: string; tier: string; tokens: number; turns: number }>()
    for (const a of team) {
      for (const it of st.items[agentKey(chatId, a.id)] || EMPTY) {
        if (it.kind !== 'turn' || !it.tokens || !it.model) continue
        const label = prettyModel(it.model) || it.model
        const tier = tierOfModel(it.model) || 'mid'
        const e = by.get(label) || { label, tier, tokens: 0, turns: 0 }
        e.tokens += it.tokens
        e.turns++
        by.set(label, e)
      }
    }
    const rows = [...by.values()].sort((x, y) => (WEIGHT[y.tier] || 0) - (WEIGHT[x.tier] || 0) || y.tokens - x.tokens)
    const total = rows.reduce((n, r) => n + r.tokens, 0)
    const cost = rows.reduce((n, r) => n + r.tokens * (WEIGHT[r.tier] || 0.2), 0)
    const saved = total ? 1 - cost / total : 0
    return { rows, total, saved }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, chatId, team])
  if (!spend.total) return null
  const max = Math.max(...spend.rows.map((r) => r.tokens))
  return (
    <Section title="Spent in this chat" right={<span className="tabular text-[11.5px] text-ink-3">{compactNumber(spend.total)} tokens written</span>}>
      <div className="space-y-1.5">
        {spend.rows.map((r) => (
          <div key={r.label} className="flex items-center gap-2 text-[12px]">
            <span className="w-[74px] shrink-0 truncate">{r.label}</span>
            <span className="h-[5px] min-w-0 flex-1 overflow-hidden rounded-full bg-line">
              <span className={cn('block h-full rounded-full', r.tier === 'top' ? 'bg-[#d97757]' : r.tier === 'strong' ? 'bg-[#8b6cf0]' : r.tier === 'mid' ? 'bg-[#2ea89a]' : 'bg-ink-4')} style={{ width: `${(r.tokens / max) * 100}%` }} />
            </span>
            <span className="tabular w-10 shrink-0 text-right text-[11px] text-ink-3">{compactNumber(r.tokens)}</span>
          </div>
        ))}
      </div>
      {spend.saved >= 0.05 && (
        <Tip side="top" label="A rough estimate from the usual price steps between model sizes: what this chat's work would have used had every reply run the strongest model.">
          <div className="mt-2.5 rounded-[9px] bg-ok-soft px-2.5 py-1.5 text-[12px] text-ok">About {Math.round(spend.saved * 100)}% less than if every agent had run the strongest model</div>
        </Tip>
      )}
    </Section>
  )
}

// ───────────── what was searched and read on the web ─────────────

function WebSection({ chatId }: { chatId: string }) {
  const team = useTeam(true)
  const sig = useLazyStore((s) => team.map((a) => s.items[agentKey(chatId, a.id)]?.length || 0).join('|'), `${chatId}|${team.map((a) => a.id).join()}`)
  const rows = useMemo(() => {
    const st = useStore.getState()
    const out: { id: string; kind: 'search' | 'page'; text: string; url?: string; ts: number; who: Account; running: boolean }[] = []
    for (const a of team) {
      for (const it of st.items[agentKey(chatId, a.id)] || EMPTY) {
        if (it.kind === 'tool' && (it.name === 'WebSearch' || it.name === 'WebFetch')) {
          const inp = (it.input && typeof it.input === 'object' ? it.input : {}) as Record<string, unknown>
          if (it.name === 'WebSearch' && typeof inp.query === 'string') out.push({ id: it.id, kind: 'search', text: inp.query, ts: it.ts, who: a, running: it.status === 'running' })
          else if (typeof inp.url === 'string') out.push({ id: it.id, kind: 'page', text: siteOf(inp.url) || inp.url, url: inp.url, ts: it.ts, who: a, running: it.status === 'running' })
        } else if (it.kind === 'screen' && it.surface !== 'desktop' && it.url && it.action === 'open') {
          out.push({ id: it.id, kind: 'page', text: siteOf(it.url) || it.url, url: it.url, ts: it.ts, who: a, running: it.status === 'running' })
        }
      }
    }
    return out.sort((x, y) => y.ts - x.ts)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, chatId, team])
  const [all, setAll] = useState(false)
  if (!rows.length) return null
  const searches = rows.filter((r) => r.kind === 'search').length
  return (
    <Section title="Searched and read" right={<span className="tabular text-[11.5px] text-ink-3">{searches ? `${searches} searches · ` : ''}{rows.length - searches} pages</span>}>
      <div className="-mx-2 space-y-px">
        {(all ? rows : rows.slice(0, 10)).map((r) => (
          <button
            key={r.id}
            onClick={() => (r.url ? void api.openExternal(r.url) : undefined)}
            title={r.url || r.text}
            className={cn('flex w-full items-center gap-2 rounded-[9px] px-2 py-[5px] text-left transition-colors', r.url ? 'hover:bg-hover' : 'cursor-default')}
          >
            {r.kind === 'search' ? <Search className="size-3.5 shrink-0 text-ink-3" strokeWidth={1.9} /> : <Globe className="size-3.5 shrink-0 text-ink-4" strokeWidth={1.75} />}
            <span className={cn('min-w-0 flex-1 truncate text-[12.5px]', r.running && 'shimmer-text')}>{r.kind === 'search' ? `“${r.text}”` : r.text}</span>
            <Orb account={r.who} size={12} live={r.running} />
          </button>
        ))}
      </div>
      {rows.length > 10 && (
        <button onClick={() => setAll((a) => !a)} className="mt-1 text-[11.5px] font-medium text-ink-3 hover:text-ink">
          {all ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      )}
    </Section>
  )
}

// ───────────── what was made ─────────────

function MadeSection({ chatId }: { chatId: string }) {
  const team = useTeam(true)
  const sig = useLazyStore((s) => team.map((a) => s.items[agentKey(chatId, a.id)]?.length || 0).join('|'), `${chatId}|${team.map((a) => a.id).join()}`)
  const made = useMemo(() => {
    const st = useStore.getState()
    const all: { path: string; ts: number; who: Account }[] = []
    for (const a of team) for (const it of st.items[agentKey(chatId, a.id)] || EMPTY) if (it.kind === 'image') all.push({ path: it.path, ts: it.ts, who: a })
    const seen = new Set<string>()
    return all.sort((x, y) => y.ts - x.ts).filter((m) => !seen.has(m.path.toLowerCase()) && !!seen.add(m.path.toLowerCase()))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, chatId, team])
  const [all, setAll] = useState(false)
  if (!made.length) return null
  const sounds = made.filter((m) => mediaKind(m.path) === 'audio')
  const tiles = made.filter((m) => mediaKind(m.path) !== 'audio')
  return (
    <Section title="Made in this chat" right={<span className="tabular text-[11.5px] text-ink-3">{made.length}</span>}>
      {tiles.length > 0 && (
        <div data-view-scope className="grid grid-cols-3 gap-1.5">
          {(all ? tiles : tiles.slice(0, 9)).map((m) => (
            <MediaTile key={m.path} path={m.path} />
          ))}
        </div>
      )}
      {sounds.length > 0 && (
        <div className={cn('space-y-1.5', tiles.length > 0 && 'mt-2')}>
          {(all ? sounds : sounds.slice(0, 4)).map((m) => (
            <MediaTile key={m.path} path={m.path} />
          ))}
        </div>
      )}
      {(tiles.length > 9 || sounds.length > 4) && (
        <button onClick={() => setAll((a) => !a)} className="mt-1.5 text-[11.5px] font-medium text-ink-3 hover:text-ink">
          {all ? 'Show fewer' : `Show all ${made.length}`}
        </button>
      )}
    </Section>
  )
}

// ───────────── tasks ─────────────

export function TaskStatusIcon({ status, className }: { status: Task['status']; className?: string }) {
  if (status === 'running') return <Spinner className={cn('size-3.5 text-[var(--a2)]', className)} />
  if (status === 'queued') return <CircleDashed className={cn('size-3.5 text-ink-3', className)} />
  if (status === 'done') return <Check className={cn('size-3.5 text-ok', className)} strokeWidth={2.75} />
  if (status === 'failed') return <CircleAlert className={cn('size-3.5 text-bad', className)} />
  if (status === 'interrupted') return <Pause className={cn('size-3.5 text-warn', className)} />
  return <Ban className={cn('size-3.5 text-ink-3', className)} />
}

// A task whose worktree waits for the person: finished, not merged or discarded yet (kept exported from here too).
export { awaitsReview }

const TaskLine = memo(function TaskLine({ task, fresh }: { task: Task; fresh?: boolean }) {
  const to = useStore((s) => s.members[task.to])
  const setModal = useStore((s) => s.setModal)
  const live = task.status === 'running'
  const elapsed = useElapsed(live ? task.startedAt : undefined)
  const took = task.startedAt && task.finishedAt ? task.finishedAt - task.startedAt : 0
  const timer = live ? (elapsed >= 1000 ? duration(elapsed) : '') : took > 1500 ? duration(took) : ''
  const wait = task.status === 'queued' && task.parkedUntil ? until(task.parkedUntil) : ''
  const dependency = task.status === 'queued' && task.waitingOn?.length
    ? task.waitingFor || (task.waitingOn.length === 1 ? 'another task' : `${task.waitingOn.length} tasks`)
    : ''
  return (
    <button
      onClick={() => setModal({ kind: 'task', taskId: task.id })}
      style={accentVars(to?.accent)}
      className="flex w-full items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-left transition-colors hover:bg-hover"
    >
      <span className="flex size-4 shrink-0 items-center justify-center">
        <TaskStatusIcon status={task.status} />
      </span>
      <span className={cn('min-w-0 flex-1 break-words text-[12.5px] leading-snug', task.status === 'done' || task.status === 'cancelled' ? 'text-ink-2' : 'text-ink')}>
        {task.title}
        {wait ? (
          <span className="block text-[11.5px] text-ink-3">{wait === 'now' ? 'Starting soon' : `Starts in ${wait}`}</span>
        ) : dependency && (
          <span className="block text-[11.5px] text-ink-3">After {dependency}</span>
        )}
      </span>
      {awaitsReview(task) && <span className="shrink-0 rounded-[6px] bg-hover px-1.5 py-px text-[10.5px] font-medium text-ink-2">Review</span>}
      {fresh && (
        <Tip label="Finished while you were away" side="left">
          <span aria-label="New since you last looked" className="size-1.5 shrink-0 rounded-full bg-[var(--action)]" />
        </Tip>
      )}
      {timer && <span className="tabular shrink-0 text-[11px] text-ink-3">{timer}</span>}
      <Tip label={[to?.name || 'Teammate', runLabel(task)].filter(Boolean).join(' · ')} side="left">
        <span className="flex">
          <Orb account={to} size={14} live={live} />
        </span>
      </Tip>
    </button>
  )
})

const NEED_ICON: Record<Need['kind'], { icon: typeof CircleAlert; tone: string }> = {
  approval: { icon: ShieldQuestion, tone: 'text-warn' },
  failed: { icon: CircleAlert, tone: 'text-bad' },
  interrupted: { icon: Pause, tone: 'text-warn' },
  stopped: { icon: CircleAlert, tone: 'text-bad' },
  review: { icon: GitMerge, tone: 'text-link' },
}

/** One thing that waits for the person: it opens where they can act on it. */
const NeedRow = memo(function NeedRow({ chatId, need }: { chatId: string; need: Need }) {
  const who = useStore((s) => s.members[need.accountId])
  const setModal = useStore((s) => s.setModal)
  const setFocus = useStore((s) => s.setFocus)
  const { icon: Icon, tone } = NEED_ICON[need.kind]
  const name = who?.name || 'A teammate'
  // What it asks, to say it as the status line does: an approval, a question or a sign-in, and the thing itself.
  const asked = useStore((s) => {
    if (need.kind !== 'approval') return undefined
    const key = agentKey(chatId, need.accountId)
    const id = s.agents[key]?.pendingItemId
    const it = id ? s.items[key]?.findLast((i) => i.id === id) : undefined
    return it?.kind === 'permission' || it?.kind === 'question' || it?.kind === 'signin' ? it : undefined
  })
  const title = need.task ? need.task.title : need.kind === 'approval' ? askWords(name, asked?.kind ?? 'permission') : name
  // An approval or a stopped agent is answered in its own transcript; a task opens in full.
  const open = (): void => (need.task ? setModal({ kind: 'task', taskId: need.task.id }) : setFocus(need.accountId))
  return (
    <button onClick={open} style={accentVars(who?.accent)} className="flex w-full items-start gap-2.5 rounded-[10px] px-2 py-1.5 text-left transition-colors hover:bg-hover">
      <span className="flex size-4 shrink-0 items-center justify-center pt-0.5">
        <Icon className={cn('size-3.5', tone)} strokeWidth={2} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block break-words text-[12.5px] font-medium text-ink">{title}</span>
        <span className="block break-words text-[11.5px] leading-snug text-ink-3">{asked ? askLine(asked) : needLine(need, name)}</span>
      </span>
      <span className="flex pt-0.5">
        <Orb account={who} size={14} />
      </span>
    </button>
  )
})

const Heading = ({ children, count, tone }: { children: ReactNode; count: number; tone?: string }) => (
  <h4 className={cn('flex items-center justify-between px-2 pt-2 pb-0.5 text-[10.5px] font-medium tracking-[0.04em] uppercase', tone || 'text-ink-4')}>
    {children}
    <span className="tabular tracking-normal">{count}</span>
  </h4>
)

/**
 * The chat's work as someone coming back wants it: what needs them (approvals, unfinished or stopped
 * work, reviews), what is under way, and what finished, folded while something else is going on, with
 * what finished while they were away marked. All from the real tasks and agents; nothing estimated.
 */
function TasksSection({ chatId }: { chatId: string }) {
  const tasks = useLazyStore((s) => s.tasks[chatId] ?? NO_TASKS, chatId)
  const team = useTeam()
  // The agents that wait for the person or stopped, as one string: other changes do not redraw this.
  const agentSig = useLazyStore(
    (s) =>
      JSON.stringify(team.flatMap((a) => {
          const st = s.agents[agentKey(chatId, a.id)]
          return st?.phase === 'waiting' || st?.phase === 'error'
            ? [{ accountId: a.id, phase: st.phase, activity: st.activity, taskId: st.taskId }]
            : []
        })),
    `${chatId}|${team.map((a) => a.id).join()}`,
  )
  // "While you were away": from the last time this chat's panel was looked at to now; stamped again on leaving.
  const [away] = useState(() => {
    try {
      const last = Number(localStorage.getItem(seenKey(chatId)) || 0)
      return last > 0 ? { from: last, to: Date.now() } : null
    } catch { return null }
  })
  useEffect(() => () => {
    try { localStorage.setItem(seenKey(chatId), String(Date.now())) } catch { /* Optional local history. */ }
  }, [chatId])
  const work = useMemo(() => {
    const agents: AgentNow[] = JSON.parse(agentSig)
    return workOf(tasks, agents, away)
  }, [tasks, agentSig, away])
  const [allActive, setAllActive] = useState(false)
  const [allDone, setAllDone] = useState(false)
  const [doneOpen, setDoneOpen] = useState<boolean | null>(null)
  if (!work.total && !work.needs.length) return null
  const showDone = doneOpen ?? finishedOpen(work)
  const active = allActive ? work.active : work.active.slice(0, 6)
  const finished = allDone ? work.finished : work.finished.slice(0, 6)
  const issues = work.needs.filter((n) => n.kind === 'failed' || n.kind === 'interrupted').length
  return (
    <Section title="Work" right={<span className="tabular truncate pr-1 text-[11.5px] text-ink-2">{workLine(work)}</span>}>
      {work.total > 0 && (
        <div className="mb-1 flex h-1 overflow-hidden rounded-full bg-active" aria-hidden>
          <span className="bg-ok" style={{ width: `${(100 * work.done) / work.total}%` }} />
          <span className="bg-link" style={{ width: `${(100 * work.active.length) / work.total}%` }} />
          <span className="bg-bad" style={{ width: `${(100 * issues) / work.total}%` }} />
        </div>
      )}
      <div className="-mx-2">
        {work.needs.length > 0 && (
          <section aria-label="Needs you">
            <Heading count={work.needs.length} tone="text-warn">
              Needs you
            </Heading>
            <div className="space-y-px">
              {work.needs.map((n) => (
                <NeedRow key={`${n.kind}:${n.task?.id || n.accountId}`} chatId={chatId} need={n} />
              ))}
            </div>
          </section>
        )}
        {work.active.length > 0 && (
          <section aria-label="Under way">
            <Heading count={work.active.length}>Under way</Heading>
            <div className="space-y-px">
              {active.map((t) => (
                <TaskLine key={t.id} task={t} />
              ))}
            </div>
            {work.active.length > 6 && (
              <button onClick={() => setAllActive((a) => !a)} className="ml-2 py-1 text-[11.5px] font-medium text-ink-3 hover:text-ink">
                {allActive ? 'Show fewer' : `Show all ${work.active.length}`}
              </button>
            )}
          </section>
        )}
        {work.finished.length > 0 && (
          <section aria-label="Finished">
            <button
              aria-expanded={showDone}
              onClick={() => setDoneOpen(!showDone)}
              className="flex w-full items-center gap-1 rounded-[8px] px-2 pt-2 pb-0.5 text-left text-[10.5px] font-medium tracking-[0.04em] text-ink-4 uppercase hover:text-ink-2"
            >
              <ChevronRight className={cn('size-3 shrink-0 transition-transform duration-200', showDone && 'rotate-90')} />
              <span className="flex-1">Finished</span>
              {work.fresh.size > 0 && <span className="tracking-normal text-[var(--action)] normal-case">{work.fresh.size} while you were away</span>}
              <span className="tabular ml-1.5 tracking-normal">
                {work.done}
                {work.cancelled > 0 && ` + ${work.cancelled} cancelled`}
              </span>
            </button>
            {showDone && (
              <>
                <div className="space-y-px">
                  {finished.map((t) => (
                    <TaskLine key={t.id} task={t} fresh={work.fresh.has(t.id)} />
                  ))}
                </div>
                {work.finished.length > 6 && (
                  <button onClick={() => setAllDone((a) => !a)} className="ml-2 py-1 text-[11.5px] font-medium text-ink-3 hover:text-ink">
                    {allDone ? 'Show fewer' : `Show all ${work.finished.length}`}
                  </button>
                )}
              </>
            )}
          </section>
        )}
      </div>
    </Section>
  )
}

// ───────────── changed files ─────────────

const LETTER: Record<ChangedFile['status'], { letter: string; tone: string; label: string }> = {
  modified: { letter: 'M', tone: 'text-warn', label: 'Changed' },
  added: { letter: 'A', tone: 'text-ok', label: 'New' },
  untracked: { letter: 'N', tone: 'text-ok', label: 'New' },
  deleted: { letter: 'D', tone: 'text-bad', label: 'Deleted' },
  renamed: { letter: 'R', tone: 'text-link', label: 'Renamed' },
}

export function FileRow({ file, who, onOpen, active }: { file: { path: string; status?: ChangedFile['status']; added?: number; removed?: number }; who: Account[]; onOpen(): void; active?: boolean }) {
  const { dir, name } = splitPath(file.path)
  const tag = file.status ? LETTER[file.status] : null
  return (
    <button onClick={onOpen} className={cn('group/f flex w-full items-center gap-2 rounded-[9px] px-2 py-[5px] text-left transition-colors hover:bg-hover', active && 'bg-active hover:bg-active')}>
      {tag && (
        <Tip label={tag.label} side="left">
          <span className={cn('w-3 shrink-0 text-center font-mono text-[10.5px] font-semibold', tag.tone)}>{tag.letter}</span>
        </Tip>
      )}
      <span className="min-w-0 flex-1 truncate text-[12.5px]">
        <span className={cn(file.status === 'deleted' && 'text-ink-3 line-through')}>{name}</span>
        {dir && <span className="ml-1.5 text-[11.5px] text-ink-4">{dir}</span>}
      </span>
      {(file.added || file.removed) !== undefined && !!((file.added || 0) + (file.removed || 0)) && (
        <span className="tabular shrink-0 font-mono text-[10.5px]">
          {!!file.added && <span className="text-ok">+{file.added}</span>}
          {!!file.removed && <span className="ml-1 text-bad">−{file.removed}</span>}
        </span>
      )}
      {who.length > 0 && (
        <Tip label={who.length > 1 ? `Edited by ${who.map((a) => a.name).join(' and ')}` : `Edited by ${who[0].name}`} side="left">
          <span className="flex shrink-0">
            <OrbStack accounts={who} size={12} max={3} />
          </span>
        </Tip>
      )}
    </button>
  )
}

/**
 * What the chat made, organised (DeliverablesList): with git, its list of changes is the truth and the
 * agents' writes add when and who; without git, what the agents wrote is the list.
 */
export function ChangesSection({ chatId }: { chatId: string }) {
  const team = useTeam(true)
  const changes = useStore((s) => s.changes[chatId])
  const cwd = useStore((s) => s.chats.find((c) => c.id === chatId)?.cwd || '')
  const refresh = useStore((s) => s.refreshChanges)
  // Recomputed when a transcript grows or an agent changes phase, not on every streamed word.
  const sig = useLazyStore((s) => team.map((a) => `${s.items[agentKey(chatId, a.id)]?.length || 0}${s.agents[agentKey(chatId, a.id)]?.phase || ''}`).join('|'), `${chatId}|${team.map((a) => a.id).join()}`)
  const touched = useMemo(() => {
    const st = useStore.getState()
    return team.map((a) => ({ account: a, files: touchedFiles(st.items[agentKey(chatId, a.id)] || EMPTY) })).filter((x) => x.files.length)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, chatId, team])
  const list = useMemo(
    () => deliverables({ base: changes?.root || cwd, changed: changes?.repo ? changes.files : undefined, touched: touched.flatMap((t) => t.files) }),
    [cwd, changes, touched],
  )
  const whoOf = (d: Deliverable): Account[] => touched.filter((t) => t.files.some((f) => samePath(f.path, d.path))).map((t) => t.account)
  const checking = changes === undefined && list.length === 0

  return (
    <Section
      title={
        <span className="flex items-center gap-1.5">
          Deliverables
          {list.length > 0 && <span className="tabular font-normal text-ink-3">{list.length}</span>}
        </span>
      }
      right={
        <span className="flex items-center gap-1">
          {changes?.branch && (
            <Tip label="Current branch">
              <span className="flex max-w-[120px] items-center gap-1 rounded-full bg-hover px-2 py-0.5 text-[11px] text-ink-2">
                <GitBranch className="size-3 shrink-0" />
                <span className="truncate">{changes.branch}</span>
              </span>
            </Tip>
          )}
          <IconButton label="Check again" side="left" className="size-6" onClick={() => refresh(chatId)}>
            <RefreshCw className="size-3" />
          </IconButton>
        </span>
      }
    >
      {checking ? (
        <p className="flex items-center gap-2 py-1 text-[12px] text-ink-3">
          <Spinner className="size-3" /> Looking at what changed in the folder…
        </p>
      ) : list.length === 0 ? (
        <p className="py-1 text-[12px] leading-relaxed text-ink-3">{changes?.repo ? 'Nothing has changed since the last commit.' : 'Pages, documents, data and code the team makes will be listed here, ready to open.'}</p>
      ) : (
        <DeliverablesList list={list} chatId={chatId} whoOf={whoOf} />
      )}
    </Section>
  )
}

// ───────────── working memory ─────────────

export function ContextMeter({ context, className }: { context: { used: number; max: number }; className?: string }) {
  const pct = Math.min(1, context.used / context.max)
  const tone = pct >= 0.85 ? 'bg-warn' : 'bg-ink-3'
  return (
    <div className={className}>
      <div className="mb-1.5 flex items-baseline justify-between text-[11.5px]">
        <span className="text-ink-2">Working memory</span>
        <span className="tabular text-ink-3">
          {compactNumber(context.used)} of {compactNumber(context.max)}
        </span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-line-2">
        <div className={cn('h-full rounded-full transition-[width] duration-700 ease-out', tone)} style={{ width: `${Math.max(pct * 100, 1.5)}%` }} />
      </div>
    </div>
  )
}

/** The panel beside the chat: the plan, who is doing what, and what changed. */
/**
 * Everyone in the chat. Agents that belong together (Scout, Scout 2, ...) share one line that
 * opens to them, those at work first, so twenty agents still read as a short list.
 */
function TeamSection({ chatId, team, leadId, focusId }: { chatId: string; team: Account[]; leadId?: string; focusId?: string }) {
  const phases = usePhases(chatId, team)
  const { groups } = useMemo(() => groupAgents(team, new Set(leadId ? [leadId] : [])), [team, leadId])
  const firstOf = useMemo(() => new Map(groups.map((g) => [g.members[0].id, g])), [groups])
  const inGroup = useMemo(() => new Set(groups.flatMap((g) => g.members.map((a) => a.id))), [groups])
  const busy = team.filter((a) => isBusy({ phase: phases.get(a.id) || 'idle' } as AgentState)).length
  return (
    <Section title="In this chat" right={team.length > 4 ? <span className="tabular text-[11.5px] text-ink-3">{busy ? `${busy} of ${team.length} working` : `${team.length} agents`}</span> : undefined}>
      <div className="-mx-2 space-y-px">
        {team.map((a) => {
          const g = firstOf.get(a.id)
          if (g)
            return (
              <GroupRow key={g.key} group={g} phases={phases} focusId={focusId}>
                {(members) => members.map((m) => <TeamRow key={m.id} chatId={chatId} account={m} lead={false} focused={m.id === focusId} nested />)}
              </GroupRow>
            )
          if (inGroup.has(a.id)) return null
          return <TeamRow key={a.id} chatId={chatId} account={a} lead={a.id === leadId} focused={a.id === focusId} />
        })}
      </div>
    </Section>
  )
}

export function Inspector({ chatId }: { chatId: string }) {
  began('Inspector')
  rendered('Inspector')
  const team = useTeam()
  const focusId = useStore(focusOf)
  const leadId = useStore((s) => leadOf(s)?.id)
  const focused = team.find((a) => a.id === focusId)
  const context = useLazyStore((s) => (focusId ? s.agents[agentKey(chatId, focusId)]?.context : undefined), `${chatId}|${focusId || ''}`)
  return (
    <aside className="flex h-full w-[296px] shrink-0 flex-col border-l border-line bg-surface-2/60">
      <div className="min-h-0 flex-1 overflow-y-auto">
        {focused && <PlanSection chatId={chatId} account={focused} isLead={focused.id === leadId} />}
        <TasksSection key={chatId} chatId={chatId} />
        <TeamSection chatId={chatId} team={team} leadId={leadId} focusId={focusId} />
        <ScreensSection chatId={chatId} />
        <MadeSection chatId={chatId} />
        <SpendSection chatId={chatId} />
        <WebSection chatId={chatId} />
        <ChangesSection chatId={chatId} />
        <NotesSection chatId={chatId} />
      </div>
      {context && focused && (
        <Tip side="top" label={`How much of ${focused.name}'s working memory this chat fills. It tidies itself up when it gets full.`}>
          <div className="shrink-0 border-t border-line px-4 py-3">
            <ContextMeter context={context} />
          </div>
        </Tip>
      )}
      <Done name="Inspector" />
    </aside>
  )
}

// ───────────── one task, in full ─────────────

export function TaskDialog() {
  const taskId = useStore((s) => (s.modal?.kind === 'task' ? s.modal.taskId : null))
  const task = useStore((s) => (taskId && s.chatId ? s.tasks[s.chatId]?.find((t) => t.id === taskId) : undefined))
  const from = useStore((s) => (task ? s.members[task.from] : undefined))
  const to = useStore((s) => (task ? s.members[task.to] : undefined))
  const moved = useStore((s) => (task?.movedFrom ? s.members[task.movedFrom] : undefined))
  const setModal = useStore((s) => s.setModal)
  const setFocus = useStore((s) => s.setFocus)
  const showChat = useStore((s) => s.showChat)
  const live = task?.status === 'running'
  const elapsed = useElapsed(live ? task?.startedAt : undefined)
  const close = (): void => setModal(null)
  if (!task) return <Modal open={false} onClose={close} title="Task" children={null} />
  const took = task.startedAt && task.finishedAt ? task.finishedAt - task.startedAt : 0
  const label = waitingLabel(task) || { queued: 'Waiting to start', running: 'In progress', done: 'Done', failed: 'Did not finish', cancelled: 'Stopped', interrupted: 'Cut short when the app closed' }[task.status]
  return (
    <Modal open onClose={close} title={task.title} width={620}>
      <div className="overflow-y-auto px-6 pt-2 pb-6" style={accentVars(to?.accent)}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-ink-2">
          <Orb account={from} size={15} />
          <span>{from?.name || 'You'}</span>
          <ArrowRight className="size-3.5 text-ink-4" />
          <Orb account={to} size={15} live={live} />
          <span className="font-medium text-ink">{to?.name}</span>
          <span className="mx-1 text-ink-4">·</span>
          <span className="flex items-center gap-1.5">
            <TaskStatusIcon status={task.status} className={task.stopped === 'limit' ? 'text-warn' : undefined} />
            {label}
            <span className="tabular text-ink-3">{live ? duration(elapsed) : took ? duration(took) : ''}</span>
          </span>
          {runLabel(task) && (
            <>
              <span className="mx-1 text-ink-4">·</span>
              <Tip label={task.modelWhy || 'Chosen for this task by whoever handed it out'}>
                <span className="flex items-center gap-1.5">
                  <Gauge className="size-3.5 text-ink-3" strokeWidth={1.9} /> {runLabel(task)}
                </span>
              </Tip>
            </>
          )}
        </div>
        {task.usage && task.usage.turns > 0 && (
          <div className="mt-2 text-[12px] text-ink-3">
            <p className="tabular flex items-start gap-1.5">
              <Coins className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.9} /> <span>{taskUsageLine(task.usage)}</span>
            </p>
            <TaskEstimateDetails key={task.chatId + '/' + task.id} task={task} />
          </div>
        )}
        {moved && (
          <p className="mt-2 text-[12px] text-ink-3">
            {moved.name} started this and ran out of allowance, so {to?.name} picked it up.
          </p>
        )}
        {!!task.after?.length && (
          <p className="mt-2 text-[12px] text-ink-3">
            {task.waitingOn?.length
              ? `Lined up behind ${task.afterFor || (task.after.length === 1 ? 'another task' : `${task.after.length} other tasks`)}. It starts by itself when ${task.waitingFor || 'they'} ${task.waitingOn.length === 1 ? 'is' : 'are'} done, and gets their reports with the brief.`
              : `Started by itself once ${task.afterFor || (task.after.length === 1 ? 'another task' : `${task.after.length} other tasks`)} ${task.after.length === 1 ? 'was' : 'were'} done, with ${task.after.length === 1 ? 'its report' : 'their reports'} attached to the brief.`}
          </p>
        )}
        <div className="mt-5">
          <div className="mb-1.5 text-[11.5px] font-medium text-ink-3">What was asked</div>
          <div className="rounded-[12px] bg-surface-2 px-3.5 py-3 shadow-[inset_0_0_0_1px_var(--line)]">
            <Markdown text={task.brief} compact />
          </div>
        </div>
        {task.result && (
          <div className="mt-5">
            <div className="mb-1.5 text-[11.5px] font-medium text-ink-3">{task.status === 'done' ? 'Report' : 'What happened'}</div>
            <Markdown text={reportWords(task.result)} compact replyTo={task.to} msg={task.id} />
          </div>
        )}
        {task.status !== 'queued' && task.status !== 'running' && <EvidenceBlock chatId={task.chatId} evidenceRef={{ kind: 'task', taskId: task.id }} className="mt-4" />}
        {task.worktree && (
          <div className="mt-4 flex items-center gap-2 rounded-[12px] bg-surface-2 px-3.5 py-2.5 text-[12.5px] shadow-[inset_0_0_0_1px_var(--line)]">
            <GitBranch className="size-3.5 shrink-0 text-ink-3" />
            <span className="min-w-0 flex-1 truncate">
              {task.worktree.plain ? <span>A copy of the folder</span> : <span className="font-mono text-[12px]">{task.worktree.branch}</span>}
              <span className="ml-2 text-ink-3">
                {task.worktree.state === 'merged'
                  ? task.worktree.plain ? 'what changed in it is in your folder' : 'added to your project'
                  : task.worktree.state === 'discarded'
                    ? 'discarded'
                    : task.worktree.state === 'kept'
                      ? task.worktree.cleanedAt ? 'cleaned up, its work is kept' : 'set aside, with all its files'
                    : awaitsReview(task)
                      ? 'waits for your review before it goes into your project'
                      : task.worktree.plain
                        ? task.status === 'done' ? 'goes into your folder by itself as soon as it fits' : 'what changes in it goes into your folder by itself'
                        : 'works in a copy of its own'}
              </span>
            </span>
          </div>
        )}
        <div className="mt-6 flex gap-2">
          {task.worktree && (
            <Button variant={awaitsReview(task) ? 'primary' : 'secondary'} onClick={() => setModal({ kind: 'review', chatId: task.chatId, taskId: task.id })}>
              {awaitsReview(task) ? 'Review the change' : 'See the changes'}
            </Button>
          )}
          <Button
            variant={awaitsReview(task) ? 'secondary' : 'primary'}
            onClick={() => {
              close()
              setFocus(task.to)
              showChat()
            }}
          >
            {to ? `See ${to.name}'s work` : 'See the work'}
          </Button>
          {(task.status === 'running' || task.status === 'queued') && (
            <Button variant="ghost" onClick={() => void api.cancelTask(task.chatId, task.id)}>
              Cancel task
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}

// ───────────── one file's changes ─────────────

interface DiffLine {
  kind: 'add' | 'del' | 'ctx' | 'hunk'
  text: string
  a?: number
  b?: number
}

export function parseDiff(raw: string): DiffLine[] {
  const out: DiffLine[] = []
  let a = 0
  let b = 0
  let body = false
  for (const line of raw.split('\n')) {
    if (line.startsWith('@@')) {
      const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line)
      a = m ? Number(m[1]) : 0
      b = m ? Number(m[2]) : 0
      body = true
      out.push({ kind: 'hunk', text: line.replace(/^@@[^@]*@@ ?/, '') })
    } else if (!body) continue
    else if (line.startsWith('+')) out.push({ kind: 'add', text: line.slice(1), b: b++ })
    else if (line.startsWith('-')) out.push({ kind: 'del', text: line.slice(1), a: a++ })
    else if (line.startsWith('\\')) continue
    else out.push({ kind: 'ctx', text: line.slice(1), a: a++, b: b++ })
  }
  return out
}

/** One file's diff as a table: line numbers before and after, added lines green, removed red. `why`: whose file it is, for saying where a line is from. */
export function DiffTable({ lines, why }: { lines: DiffLine[]; why?: { chatId: string; file: string } }) {
  const reason = useWhy(why?.chatId, why?.file)
  const table = (
    <table
      className="selectable w-full border-collapse font-mono text-[12px] leading-[1.6]"
      onMouseMove={why && ((e) => { const n = Number((e.target as HTMLElement).closest('tr')?.dataset.line); if (n) reason.at(String(n), { line: n }); else reason.away() })}
      onMouseLeave={why && reason.away}
    >
      <tbody>
        {lines.map((l, i) =>
          l.kind === 'hunk' ? (
            <tr key={i} className="bg-hover text-ink-3">
              <td colSpan={3} className="px-4 py-1 text-[11.5px]">
                {l.text || '…'}
              </td>
            </tr>
          ) : (
            <tr key={i} data-line={l.b} className={cn(l.kind === 'add' && 'bg-ok-soft', l.kind === 'del' && 'bg-bad-soft', why && l.b && 'hover:shadow-[inset_2px_0_0_var(--ink-3)]')}>
              <td className="tabular w-[1%] min-w-10 px-2 text-right text-[11px] whitespace-nowrap text-ink-4 select-none">{l.a ?? ''}</td>
              <td className="tabular w-[1%] min-w-10 px-2 text-right text-[11px] whitespace-nowrap text-ink-4 select-none">{l.b ?? ''}</td>
              <td className="pr-4 pl-2 whitespace-pre">
                <span className={cn('mr-2 inline-block w-2 select-none', l.kind === 'add' ? 'text-ok' : l.kind === 'del' ? 'text-bad' : 'text-transparent')}>{l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}</span>
                {l.text || ' '}
              </td>
            </tr>
          ),
        )}
      </tbody>
    </table>
  )
  return why ? <>{table}<WhyBar said={reason.said} hint="Point at a line to see which request it is from." /></> : table
}

export function DiffDialog() {
  const target = useStore((s) => (s.modal?.kind === 'diff' ? s.modal : null))
  const cwd = useStore((s) => s.chats.find((c) => c.id === target?.chatId)?.cwd)
  const setModal = useStore((s) => s.setModal)
  const [raw, setRaw] = useState<string | null>(null)

  useEffect(() => {
    if (!target) return
    setRaw(null)
    let live = true
    void api.fileDiff(target.chatId, target.path).then(
      (d) => live && setRaw(d),
      () => live && setRaw(''),
    )
    return () => {
      live = false
    }
  }, [target])

  const lines = useMemo(() => (raw ? parseDiff(raw) : []), [raw])
  const close = (): void => setModal(null)
  if (!target) return <Modal open={false} onClose={close} title="Changes" children={null} />
  const { dir, name } = splitPath(target.path)
  const added = lines.filter((l) => l.kind === 'add').length
  const removed = lines.filter((l) => l.kind === 'del').length
  const full = cwd ? `${cwd.replace(/[\\/]+$/, '')}/${target.path}` : target.path

  return (
    <Modal open onClose={close} title={name} bare width={880}>
      <div className="flex h-[52px] shrink-0 items-center gap-3 border-b border-line pr-3 pl-5">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] font-semibold">
            {name}
            {dir && <span className="ml-2 font-normal text-ink-3">{dir}</span>}
          </div>
        </div>
        {raw !== null && (added > 0 || removed > 0) && (
          <span className="tabular shrink-0 font-mono text-[11.5px]">
            <span className="text-ok">+{added}</span>
            {removed > 0 && <span className="ml-1.5 text-bad">−{removed}</span>}
          </span>
        )}
        <IconButton label="Open the file" onClick={() => void api.openPath(full)}>
          <ExternalLink className="size-[14px]" />
        </IconButton>
        <IconButton label="Show in folder" onClick={() => void api.showInFolder(full)}>
          <FolderOpen className="size-[14px]" />
        </IconButton>
      </div>
      <div className="min-h-[200px] flex-1 overflow-auto bg-[var(--code-bg)]">
        {raw === null ? (
          <div className="flex h-[200px] items-center justify-center gap-2 text-[13px] text-ink-3">
            <Spinner /> Reading the changes…
          </div>
        ) : !lines.length ? (
          <div className="flex h-[200px] items-center justify-center px-8 text-center text-[13px] text-ink-3">There is nothing to show for this file. It may be unchanged, binary, or too large.</div>
        ) : (
          <DiffTable lines={lines} why={{ chatId: target.chatId, file: target.path }} />
        )}
      </div>
    </Modal>
  )
}
