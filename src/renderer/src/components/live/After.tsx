import { memo, useMemo } from 'react'
import { Check, CircleHelp, FileText, MessageSquareText, X } from 'lucide-react'
import { spentOn, WORK_NAMES, type Rest, type Share } from '@shared/worktime'
import { evidenceShown, evidenceStamp, evidenceWanted } from '@shared/trace'
import { agentKey, useStore } from '@/store'
import { accentVars, api, cn, duration } from '@/lib/util'
import { outcomeOf } from '@/lib/outcome'
import { within } from '@/lib/scene'
import { ENDINGS, plainPaths, replyOf, replyRows } from '@/lib/stage'
import { saidFor } from '@/lib/pace'
import { estimateLine } from '@shared/pace'
import { Orb, OrbStack } from '../Orb'
import { Button, Tip } from '../ui'
import { Markdown } from '../Markdown'
import { rowsIn, useEvidence } from '../evidence/Evidence'
import { viewFrom } from '../Viewer'
import { Since } from '../team/parts'
import { Counts } from './AgentWindow'
import { KindMark } from './Ribbon'
import type { Work } from './useWork'
import { useStage } from '../stage/state'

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

/**
 * What nobody has checked, and where each review stands: the same record the line under the answer reads from.
 * A tick is an approval that stands (accepted, by someone who did none of the work, on the version that is still
 * there) or a goal a fresh checker found met. That a review finished earns none: a rejection is a row of its own
 * with a cross and the reviewer's words, and a review that settled nothing is one of the things not verified.
 * Every row says in words what its mark means.
 */
function Unsure({ chatId, leadId, from, to, cwd }: { chatId: string; leadId: string; from: number; to: number; cwd?: string }) {
  const turn = useStore((s) => s.items[agentKey(chatId, leadId)]?.findLast((i) => i.kind === 'turn' && i.ts > from && i.ts <= to + 1500))
  const wanted = turn?.kind === 'turn' && evidenceWanted(turn)
  const stamp = useStore((s) => (wanted ? evidenceStamp({ goal: s.chats.find((c) => c.id === chatId)?.goal, tasks: s.tasks[chatId] || [], records: rowsIn(s.items, chatId) }) : ''))
  const ev = useEvidence(chatId, wanted ? { kind: 'turn', accountId: leadId, itemId: turn.id } : null, wanted, stamp)
  if (!ev || !wanted || !evidenceShown(turn, ev)) return null
  const now = ev.reviewed.filter((r) => !r.earlier)
  const good = now.filter((r) => r.ok)
  const rejected = now.filter((r) => r.standing === 'needs changes')
  // A rejection has its own row: the same line among the things not verified would say it twice.
  const said = new Set(rejected.map((r) => `${r.by} asked for changes`))
  const open = ev.uncertain.filter((u) => !said.has(u.what))
  if (!good.length && !rejected.length && !open.length) return null
  return (
    <div className="la-sure">
      {rejected.slice(0, 3).map((r) => (
        <div key={`no-${r.task || r.by}-${r.ts}`} className="la-row la-still" title={r.findings && plainPaths(r.findings, cwd)}>
          <span className="la-tick la-tick-bad"><X className="size-3" strokeWidth={2.8} /></span>
          <span className="min-w-0 flex-1">
            <span className="block truncate"><span className="font-medium text-bad">{r.by} asked for changes</span><span className="text-ink-3"> · {plainPaths(r.scope || r.what, cwd)}</span></span>
            {r.findings && <span className="line-clamp-2 text-[11.5px] leading-[16px] text-ink-3">{plainPaths(r.findings, cwd)}</span>}
          </span>
        </div>
      ))}
      {good.slice(0, 3).map((r) => (
        <div key={`ok-${r.task || r.by}-${r.ts}`} className="la-row la-still">
          <span className="la-tick"><Check className="size-3" strokeWidth={2.8} /></span>
          <span className="min-w-0 flex-1 truncate">{r.standing ? `Accepted by ${r.by}` : 'The goal was checked from the report'}<span className="text-ink-3"> · {plainPaths(r.standing ? r.scope || r.what : r.what, cwd)}</span></span>
        </div>
      ))}
      {open.slice(0, 4).map((u, i) => (
        <div key={`${i}-${u.what}`} className="la-row la-still" title={u.detail && plainPaths(u.detail, cwd)}>
          <CircleHelp className="size-4 shrink-0 text-warn" strokeWidth={2} />
          <span className="min-w-0 flex-1">
            <span className="block truncate">{plainPaths(u.what, cwd)}</span>
            {u.detail && <span className="block truncate text-[11.5px] leading-[16px] text-ink-3">{plainPaths(u.detail, cwd)}</span>}
          </span>
        </div>
      ))}
      {open.length > 4 && <p className="la-sum">{open.length - 4} more under the answer</p>}
    </div>
  )
}

const pct = (n: number): string => (n < 0.01 ? '<1%' : `${Math.round(n * 100)}%`)

export const After = memo(function After({ chatId, work, rests, cwd, onLook, onAnswer }: { chatId: string; work: Work; rests: Rest[]; cwd?: string; onLook(who: string, at: number): void; onAnswer(id: string): void }) {
  const { run, rows, lanes, leadId } = work
  const accounts = useMemo(() => new Map(work.team.map((a) => [a.id, a])), [work.team])
  const from = run?.from || 0
  const to = run?.to || 0
  const out = useMemo(() => outcomeOf(rows, from, to + 1500, leadId), [rows, from, to, leadId])
  const spent = useMemo(() => spentOn(Object.fromEntries(lanes.map((l) => [l.account.id, l.lane])), from, to), [lanes, from, to])
  const dark = useStore((s) => s.dark)
  // Beside the chat the answer is already on screen, a hand's width away.
  const beside = useStage((s) => s.both)
  // The same word and the same time as the card under the answer.
  const reply = useMemo(() => replyOf(replyRows(rows, leadId, from, to), work.tasks, from, to), [rows, leadId, work.tasks, from, to])
  if (!run) return null
  const estimated = run.live ? undefined : saidFor(chatId, run.from, run.to)
  // Waiting for the person is no work, and was no part of what was estimated.
  const waitedForYou = rests.reduce((ms, r) => ms + (/ for you$/.test(r.why || '') ? r.to - r.from : 0), 0)
  const files = out.files.slice(0, 8)
  const plus = out.files.reduce((n, f) => n + f.plus, 0)
  const minus = out.files.reduce((n, f) => n + f.minus, 0)
  const longest = spent.longest.filter((l) => l.ms >= 1000)
  const still = rests.reduce((ms, r) => ms + r.to - r.from, 0)
  const yours = rests.reduce((ms, r) => ms + (/ for you$/.test(r.why || '') ? r.to - r.from : 0), 0)
  const most = Math.max(1, ...spent.people.map((p) => p.ms))
  const nothing = !out.files.length && !out.pictures.length && !out.checks.length
  // Only the answer came out, and it is being read right beside this: it is not said twice.
  const said = nothing && beside && !run.live && !!out.answer
  return (
    <div className="la" data-dark={dark || undefined}>
      <header className="la-top">
        <div className="min-w-0 flex-1">
          <h2>
            {run.live ? <>At work for <Since at={run.from} /></> : <>{ENDINGS[reply.ending]} <span className="tabular">{duration(reply.took)}</span></>}
          </h2>
          <p className="truncate">{run.title}</p>
          {estimated && !run.live && reply.ending === 'done' && <p className="tabular">{estimateLine(estimated, Math.max(0, reply.took - waitedForYou))}</p>}
        </div>
        {out.answer && !run.live && !beside && (
          <Button size="sm" onClick={() => onAnswer(out.answer!.id)}>
            <MessageSquareText className="size-3.5" />
            Go to the answer
          </Button>
        )}
      </header>
      <div className="la-cols">
        {!said && <section aria-labelledby="la-out">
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
            <button key={c.what} type="button" className="la-row" onClick={() => onLook(c.who, c.at)} title={plainPaths(c.command, cwd)}>
              <span className={cn('la-tick', !c.ok && 'la-tick-bad')}>{c.ok ? <Check className="size-3" strokeWidth={2.8} /> : <X className="size-3" strokeWidth={2.8} />}</span>
              <span className={cn('shrink-0 font-medium', c.ok ? 'text-ink' : 'text-bad')}>{c.sum}</span>
              <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-ink-3">{plainPaths(c.command.split('\n')[0], cwd)}</span>
              <Orb account={accounts.get(c.who)} size={14} live={false} />
            </button>
          ))}
          {files.map((f) => {
            const p = within(f.path, cwd)
            const i = p.lastIndexOf('/')
            return (
              <button key={f.path} type="button" className="la-row" onClick={() => onLook(f.who[f.who.length - 1], f.at)} title={`${p}\nSee it being written`}>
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
          {!run.live && leadId && <Unsure chatId={chatId} leadId={leadId} from={from} to={to} cwd={cwd} />}
          {out.answer && !run.live && !beside && (
            <button type="button" className="la-answer" data-alone={nothing || undefined} onClick={() => onAnswer(out.answer!.id)} aria-label="Go to the answer">
              <Markdown text={out.answer.text.length > 1400 ? `${out.answer.text.slice(0, 1400)}…` : out.answer.text} compact />
            </button>
          )}
          {nothing && (run.live || !out.answer) && <p className="la-sum">{run.live ? 'No files, pictures or checks yet.' : 'No files, pictures or checks are on record for this work.'}</p>}
        </section>}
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
          {/* Waiting is no work, and hours of it would leave nothing of the rest to see. */}
          {spent.waited >= 1000 && (
            <p className="la-wait">
              <KindMark kind="wait" />
              <span className="min-w-0 flex-1">
                Waiting
                {still >= 15_000 && <span className="text-ink-3"> · {duration(still)} with nobody at work{yours < 15_000 ? '' : yours > still * 0.95 ? ', waiting for you' : `, ${duration(yours)} of it for you`}</span>}
              </span>
              <span className="tabular w-[64px] text-right">{duration(spent.waited)}</span>
            </p>
          )}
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
                      {plainPaths(l.text, cwd)}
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
