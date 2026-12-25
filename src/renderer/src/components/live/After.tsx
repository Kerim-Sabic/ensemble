import { memo, useMemo } from 'react'
import { Check, FileText, MessageSquareText, Play, X } from 'lucide-react'
import { spentOn, WORK_NAMES, type Share } from '@shared/worktime'
import { useStore } from '@/store'
import { accentVars, api, cn, duration } from '@/lib/util'
import { outcomeOf } from '@/lib/outcome'
import { within } from '@/lib/scene'
import { Orb, OrbStack } from '../Orb'
import { Button, Tip } from '../ui'
import { Markdown } from '../Markdown'
import { viewFrom } from '../Viewer'
import { Since } from '../team/parts'
import { Counts } from './AgentWindow'
import { KindMark } from './Ribbon'
import type { Work } from './useWork'

// When the work is over: what came out of it, and where the time went. The two things people look for first, and
// the two that take longest to piece together from a log.

function Split({ shares, total, tall, label }: { shares: Share[]; total: number; tall?: boolean; label: string }) {
  return (
    <div className="la-split" data-tall={tall || undefined} role="img" aria-label={label}>
      {shares.map((s) => (
        <Tip key={s.kind} side="top" label={<span><b className="tabular">{duration(s.ms)}</b> {WORK_NAMES[s.kind].toLowerCase()}</span>}>
          <span data-kind={s.kind} style={{ flexGrow: Math.max(s.ms / total, 0.004) }} />
        </Tip>
      ))}
    </div>
  )
}

const pct = (n: number): string => (n < 0.01 ? '<1%' : `${Math.round(n * 100)}%`)

export const After = memo(function After({ work, cwd, onLook, onPlay, onAnswer }: { work: Work; cwd?: string; onLook(who: string, at: number): void; onPlay(): void; onAnswer(id: string): void }) {
  const { run, rows, lanes, leadId } = work
  const accounts = useMemo(() => new Map(work.team.map((a) => [a.id, a])), [work.team])
  const from = run?.from || 0
  const to = run?.to || 0
  const out = useMemo(() => outcomeOf(rows, from, to + 1500, leadId), [rows, from, to, leadId])
  const spent = useMemo(() => spentOn(Object.fromEntries(lanes.map((l) => [l.account.id, l.lane])), from, to), [lanes, from, to])
  const dark = useStore((s) => s.dark)
  if (!run) return null
  const files = out.files.slice(0, 8)
  const plus = out.files.reduce((n, f) => n + f.plus, 0)
  const minus = out.files.reduce((n, f) => n + f.minus, 0)
  const longest = spent.longest.filter((l) => l.ms >= 1000)
  const most = Math.max(1, ...spent.people.map((p) => p.ms))
  const nothing = !out.files.length && !out.pictures.length && !out.checks.length
  return (
    <div className="la" data-dark={dark || undefined}>
      <header className="la-top">
        <div className="min-w-0 flex-1">
          <h2>
            {run.live ? <>At work for <Since at={run.from} /></> : <>Done in <span className="tabular">{duration(run.to - run.from)}</span></>}
          </h2>
          <p className="truncate">{run.title}</p>
        </div>
        <Button size="sm" variant="ghost" onClick={onPlay}>
          <Play className="size-3 fill-current" strokeWidth={0} />
          {run.live ? 'Watch from the start' : 'Watch it again'}
        </Button>
        {out.answer && !run.live && (
          <Button size="sm" onClick={() => onAnswer(out.answer!.id)}>
            <MessageSquareText className="size-3.5" />
            Go to the answer
          </Button>
        )}
      </header>
      <div className="la-cols">
        <section aria-labelledby="la-out">
          <h3 id="la-out">{run.live ? 'What has come out so far' : 'What came out'}</h3>
          {out.pictures.length > 0 && (
            <div className="la-pics" data-view-scope>
              {out.pictures.slice(0, 4).map((p) => (
                <button key={p.path} type="button" data-view-path={p.path} onClick={(e) => viewFrom(e.currentTarget, p.path)} aria-label={`Open ${p.caption || 'the picture'}`}>
                  <img src={api.fileUrl(p.path)} alt={p.caption || ''} draggable={false} />
                </button>
              ))}
            </div>
          )}
          {out.checks.map((c) => (
            <button key={c.what} type="button" className="la-row" onClick={() => onLook(c.who, c.at)} title={c.command}>
              <span className={cn('la-tick', !c.ok && 'la-tick-bad')}>{c.ok ? <Check className="size-3" strokeWidth={2.8} /> : <X className="size-3" strokeWidth={2.8} />}</span>
              <span className={cn('shrink-0 font-medium', c.ok ? 'text-ink' : 'text-bad')}>{c.sum}</span>
              <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-ink-3">{c.command.split('\n')[0]}</span>
              <Orb account={accounts.get(c.who)} size={14} live={false} />
            </button>
          ))}
          {files.map((f) => {
            const p = within(f.path, cwd)
            const i = p.lastIndexOf('/')
            return (
              <button key={f.path} type="button" className="la-row" onClick={() => onLook(f.who[f.who.length - 1], f.at)} title={`${f.path}\nSee it being written`}>
                <FileText className="size-3.5 shrink-0 text-ink-3" strokeWidth={1.8} />
                <span className="min-w-0 flex-1 truncate font-mono text-[12px]">
                  <span className="text-ink-4">{p.slice(0, i + 1)}</span>
                  {p.slice(i + 1)}
                </span>
                {f.counted && <Counts plus={f.plus} minus={f.minus} className="font-mono text-[11.5px]" />}
                <OrbStack accounts={f.who.map((w) => accounts.get(w)).filter((a) => !!a)} size={14} max={3} />
              </button>
            )
          })}
          {out.files.length > 1 && (
            <p className="la-sum">
              {out.files.length} files changed <Counts plus={plus} minus={minus} className="font-mono text-[11.5px]" />
              {out.files.length > files.length && ` · ${out.files.length - files.length} not listed`}
            </p>
          )}
          {out.answer && !run.live && (
            <button type="button" className="la-answer" data-alone={nothing || undefined} onClick={() => onAnswer(out.answer!.id)} aria-label="Go to the answer">
              <Markdown text={out.answer.text.length > 1400 ? `${out.answer.text.slice(0, 1400)}…` : out.answer.text} compact />
            </button>
          )}
          {nothing && (run.live || !out.answer) && <p className="la-sum">{run.live ? 'No files, pictures or checks yet.' : 'No files, pictures or checks are on record for this work.'}</p>}
        </section>
        <section aria-labelledby="la-time">
          <h3 id="la-time">
            {run.live ? 'Where the time has gone' : 'Where the time went'}
            <span>
              {duration(spent.work)} of work{spent.most > 1 ? `, up to ${spent.most} at once` : ''}
            </span>
          </h3>
          <Split shares={spent.shares} total={spent.work} tall label={spent.shares.map((s) => `${WORK_NAMES[s.kind]} ${duration(s.ms)}`).join(', ')} />
          <ul className="la-kinds">
            {spent.shares.map((s) => (
              <li key={s.kind}>
                <KindMark kind={s.kind} />
                <span className="flex-1">{WORK_NAMES[s.kind]}</span>
                <span className="tabular text-ink-3">{pct(s.ms / spent.work)}</span>
                <span className="tabular w-[64px] text-right">{duration(s.ms)}</span>
              </li>
            ))}
          </ul>
          {spent.people.length > 1 && (
            <>
              <h4>By agent</h4>
              <ul className="la-people">
                {spent.people.map((p) => {
                  const a = accounts.get(p.who)
                  return (
                    <li key={p.who} style={accentVars(a?.accent)}>
                      <Orb account={a} size={15} live={false} />
                      <span className="la-name truncate">{a?.name || 'An agent'}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block" style={{ width: `${Math.max(3, (p.ms / most) * 100)}%` }}>
                          <Split shares={p.shares} total={p.ms} label={p.shares.map((s) => `${WORK_NAMES[s.kind]} ${duration(s.ms)}`).join(', ')} />
                        </span>
                      </span>
                      <span className="tabular w-[64px] shrink-0 text-right">{duration(p.ms)}</span>
                    </li>
                  )
                })}
              </ul>
            </>
          )}
          {longest.length > 0 && (
            <>
              <h4>What took longest</h4>
              <div>
                {longest.map((l) => (
                  <button key={l.item + l.text} type="button" className="la-row" onClick={() => onLook(l.who, l.at + 1)}>
                    <KindMark kind={l.kind} />
                    <span className="min-w-0 flex-1 truncate">
                      {l.text}
                      {l.times > 1 && <span className="text-ink-3"> · {l.times} times</span>}
                    </span>
                    <Orb account={accounts.get(l.who)} size={14} live={false} />
                    <span className="tabular w-[64px] shrink-0 text-right">{duration(l.ms)}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  )
})
