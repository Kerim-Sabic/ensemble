import { useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, GraduationCap, Power, Trash2 } from 'lucide-react'
import type { SkillInfo } from '@shared/skills'
import { dayLabel } from '@shared/memory'
import { useStore } from '@/store'
import { api, cn } from '@/lib/util'
import { Button } from '../ui'
import { useCortex } from '../cortex/cortexStore'

const ORIGIN: Record<SkillInfo['origin'], string> = { curated: 'Ships with the app', studied: 'Studied', lesson: 'Studied, with lessons' }

/** "3 days ago", "today", "never". */
function when(ts: number | null): string {
  if (!ts) return 'never used'
  const days = Math.floor((Date.now() - ts) / 86_400_000)
  if (days <= 0) return 'last used today'
  if (days === 1) return 'last used yesterday'
  return days < 14 ? `last used ${days} days ago` : `last used ${dayLabel(ts)}`
}

const times = (n: number): string => (n === 1 ? 'once' : `${n} times`)

/** Counts only: what the skill was read for, and how that work ended. Nothing is claimed beyond them. */
export function usageLine(s: SkillInfo): string {
  const u = s.usage
  if (!u.reads) return 'Not used yet'
  const out: string[] = []
  if (u.good) out.push(`${u.good} ended with proof it worked`)
  if (u.bad) out.push(`${u.bad} failed`)
  if (u.corrected) out.push(`${u.corrected} corrected by you`)
  return `Read ${times(u.reads)}, ${when(u.last)}${out.length ? `. After reading: ${out.join(', ')}` : ''}`
}

function SkillCard({ skill }: { skill: SkillInfo }) {
  const run = useStore((s) => s.run)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState<string | null>(null)
  const [versions, setVersions] = useState<{ n: number; learned: string }[]>([])
  const [sure, setSure] = useState(false)
  const waiting = skill.status === 'proposed'
  const off = skill.status === 'off'

  useEffect(() => {
    if (!open) return
    let live = true
    void api.skillText(skill.name, skill.update ? 'proposed' : 'use').then((t) => live && setText(t))
    if (!skill.curated) void api.skillVersions(skill.name).then((v) => live && setVersions(v))
    return () => {
      live = false
    }
  }, [open, skill.name, skill.learned, skill.versions, skill.status, skill.update, skill.curated])

  const body = text ? text.replace(/^---[\s\S]*?\n---\n+/, '') : null
  return (
    <div className={cn('rounded-[14px] bg-surface px-4 py-3.5 shadow-card', waiting && 'ring-1 ring-warn', off && 'opacity-70')}>
      <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
        <span className="rounded-full bg-hover px-2 py-0.5 font-medium text-ink-2">{ORIGIN[skill.origin]}</span>
        {waiting ? (
          <span className="rounded-full bg-warn-soft px-2 py-0.5 font-medium text-warn">{skill.check && !skill.check.ok ? 'Check not passed' : 'Waiting for the check'}</span>
        ) : off ? (
          <span className="rounded-full bg-hover px-2 py-0.5 text-ink-3">Off</span>
        ) : (
          <span className="rounded-full bg-ok-soft px-2 py-0.5 font-medium text-ok">In use</span>
        )}
        {skill.update && !waiting && <span className="rounded-full bg-warn-soft px-2 py-0.5 font-medium text-warn">A change waits for its check</span>}
        {!skill.curated && <span className="ml-auto text-ink-3 tabular-nums">Learned {dayLabel(Date.parse(skill.learned) || Date.now())}</span>}
      </div>
      <div className="mt-2 text-[13.5px] font-semibold">{skill.name}</div>
      <p className="mt-0.5 text-[13px] leading-relaxed text-ink-2">{skill.description}</p>
      <p className="mt-1.5 text-[12px] leading-relaxed text-ink-3">
        {skill.sources.length ? `${skill.sources.length} ${skill.sources.length === 1 ? 'source' : 'sources'}` : 'No sources listed'}
        {skill.checked ? ` · checked: ${skill.checked}` : ''}
        {skill.versions ? ` · ${skill.versions} earlier ${skill.versions === 1 ? 'version' : 'versions'} kept` : ''}
        {skill.lessons ? ` · ${skill.lessons} ${skill.lessons === 1 ? 'lesson' : 'lessons'} added` : ''}
      </p>
      <p className="mt-0.5 text-[12px] text-ink-3">{usageLine(skill)}</p>
      {skill.check && (waiting || skill.update) && (
        <div className="mt-2 rounded-[10px] bg-warn-soft px-3 py-2 text-[12.5px] leading-relaxed text-ink-2">
          <div className="font-medium text-warn">What the check said</div>
          <p className="mt-0.5">{skill.check.said}</p>
          {skill.check.fix.length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {skill.check.fix.map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="mt-2.5 flex flex-wrap items-center gap-1">
        <Button size="sm" variant="ghost" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />} {open ? 'Close' : 'Read it'}
        </Button>
        {!skill.curated && <Button size="sm" variant="ghost" onClick={() => useCortex.getState().study(skill.name)}>See connections</Button>}
        <div className="flex-1" />
        {!waiting && (
          <Button size="sm" variant="ghost" onClick={() => void run(api.skillSet(skill.name, off))}>
            <Power className="size-3.5" /> {off ? 'Turn on' : 'Turn off'}
          </Button>
        )}
        {!skill.curated &&
          (sure ? (
            <>
              <Button size="sm" variant="danger" onClick={() => void run(api.skillRemove(skill.name))}>
                Remove for good
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSure(false)}>
                Keep
              </Button>
            </>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => setSure(true)}>
              <Trash2 className="size-3.5" /> Remove
            </Button>
          ))}
      </div>
      {open && (
        <div className="mt-2 border-t border-line pt-3">
          {body === null ? (
            <p className="text-[12.5px] text-ink-3">Reading…</p>
          ) : (
            <pre className="selectable max-h-[340px] overflow-y-auto font-sans text-[12.5px] leading-relaxed whitespace-pre-wrap text-ink-2">{body}</pre>
          )}
          {skill.sources.length > 0 && (
            <div className="mt-3 text-[12px] leading-relaxed text-ink-3">
              <div className="font-medium text-ink-2">Sources</div>
              <ol className="selectable mt-0.5 list-decimal space-y-0.5 pl-4 break-words">
                {skill.sources.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
            </div>
          )}
          {versions.length > 0 && (
            <div className="mt-3 text-[12px] text-ink-3">
              <div className="font-medium text-ink-2">Earlier versions</div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {versions.map((v) => (
                  <Button key={v.n} size="sm" variant="soft" onClick={() => void run(api.skillRestore(skill.name, v.n))}>
                    Bring back version {v.n} ({dayLabel(Date.parse(v.learned) || Date.now())})
                  </Button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** The skills the team has: methods it studied and a model that did none of the work checked, and the ones that ship with the app. */
export function SkillsSection() {
  const skills = useStore((s) => s.skills)
  const [problems, setProblems] = useState<string[]>([])
  useEffect(() => {
    let live = true
    void api.skillProblems().then((p) => live && setProblems(p))
    return () => {
      live = false
    }
  }, [skills])
  const inUse = skills.filter((s) => s.status === 'active').length
  const waiting = skills.filter((s) => s.status === 'proposed').length

  return (
    <section aria-label="Skills">
      <div className="flex items-baseline gap-2 px-1">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em]">Skills</h2>
        <span className="text-[12px] text-ink-3">
          {skills.length ? `${inUse} in use${waiting ? `, ${waiting} waiting for the check` : ''}` : 'None yet'}
        </span>
      </div>
      <p className="mt-1 max-w-[520px] px-1 text-[12.5px] leading-relaxed text-ink-3">
        A skill is a method the team studied for one kind of work. A model that did none of the study checks it before it is used, and the team reads it before it starts that kind of work. Type <span className="font-medium text-ink-2">/learn</span> and what to learn to make one.
      </p>
      <div className="mt-3 space-y-2.5">
        {skills.map((s) => (
          <SkillCard key={s.name} skill={s} />
        ))}
        {!skills.length && (
          <div className="flex flex-col items-center rounded-[14px] border border-dashed border-line-2 px-8 py-10 text-center">
            <GraduationCap className="size-6 text-ink-4" strokeWidth={1.5} />
            <div className="mt-3 text-[13.5px] font-medium">No skills yet</div>
            <p className="mt-1 max-w-[340px] text-[12.5px] leading-relaxed text-ink-3">Tell the lead "/learn how to make viral thumbnails" and the team researches it, tries it, and keeps one checked skill.</p>
          </div>
        )}
        {problems.length > 0 && (
          <div className="rounded-[14px] bg-warn-soft px-4 py-3 text-[12.5px] leading-relaxed text-ink-2">
            <div className="font-medium text-warn">{problems.length === 1 ? 'A skill file could not be read and was skipped' : `${problems.length} skill files could not be read and were skipped`}</div>
            <ul className="selectable mt-1 space-y-0.5 break-words">
              {problems.slice(0, 5).map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  )
}
