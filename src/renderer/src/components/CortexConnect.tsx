import { useCallback, useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import type { CortexConnectPlan, CortexConnectStatus, CortexConnectTarget } from '@shared/cortex-types'
import { useStore } from '@/store'
import { api, errorText } from '@/lib/util'
import { Button, Spinner } from './ui'

// Settings › Knowledge › "Use Cortex in Claude Code" (and Claude Desktop, when it is installed):
// registers the Cortex MCP server that ships with Ensemble, so Claude can search, read and add to the
// library when Ensemble is not open. The change is shown before it is made (src/main/cortex/connect.ts).

const LABEL: Record<CortexConnectTarget, string> = { 'claude-code': 'Claude Code', 'claude-desktop': 'Claude Desktop' }

type RowLike = ComponentType<{ label: string; hint?: string; children: ReactNode }>

export function CortexConnectRows({ Row }: { Row: RowLike }) {
  const vault = useStore((s) => s.vault)
  const toast = useStore((s) => s.toast)
  const [list, setList] = useState<CortexConnectStatus[] | null>(null)
  const [plan, setPlan] = useState<CortexConnectPlan | null>(null)
  const [busy, setBusy] = useState<CortexConnectTarget | null>(null)
  const [skill, setSkill] = useState(true)

  const load = useCallback(() => {
    void api.cortexConnectStatus().then(setList, () => setList([]))
  }, [])
  useEffect(load, [load])

  if (!vault || !list) return null
  const shown = list.filter((s) => s.target === 'claude-code' || s.installed || s.connected)

  const act = async (target: CortexConnectTarget, how: 'connect' | 'disconnect'): Promise<void> => {
    setBusy(target)
    try {
      const r = how === 'connect' ? await api.cortexConnect(target, { skill: skill && !!plan?.skill?.allowed }) : await api.cortexDisconnect(target)
      if (!r.ok) toast(r.error || 'That did not work.', 'error')
      else toast(how === 'connect' ? `Your notes are connected to ${LABEL[target]}.${r.backup ? ' The old file was kept as a backup.' : ''}` : `Your notes are no longer in ${LABEL[target]}.`)
      setPlan(null)
      load()
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      {shown.map((s) => {
        const name = LABEL[s.target]
        const hint = s.error
          ? s.error
          : s.current
            ? `Connected. ${name} can search, read and add to "${vault.name}", even when Ensemble is closed.`
            : s.connected && !s.foreign
              ? `Connected to an older copy of Ensemble. Connect again to point it at this one.`
              : !s.installed
                ? `${name} was not found on this computer. Connecting still adds the entry, ready for when it is installed.`
                : `${name} gets tools for your notes: the best passages for a question, search, read, links, related notes, recent changes and locked writes. It works when Ensemble is closed.`
        return (
          <div key={s.target}>
            <Row label={`Use the notes in ${name}`} hint={hint}>
              {s.current && (
                <span className="flex items-center gap-1 text-[12px] text-ok">
                  <Check className="size-3.5" strokeWidth={2.75} /> Connected
                </span>
              )}
              {s.connected && !s.foreign ? (
                <Button size="sm" variant="ghost" disabled={busy === s.target} onClick={() => void act(s.target, 'disconnect')}>
                  Remove
                </Button>
              ) : null}
              {!s.current && (
                <Button size="sm" disabled={busy === s.target || !!s.error} onClick={() => void api.cortexConnectPlan(s.target).then(setPlan, (e) => toast(errorText(e), 'error'))}>
                  {s.connected ? 'Connect again…' : 'Connect…'}
                </Button>
              )}
            </Row>
            {plan?.target === s.target && (
              <div className="mb-3 rounded-[12px] bg-surface-2 px-4 py-3 shadow-[inset_0_0_0_1px_var(--line)]">
                <div className="text-[12.5px] text-ink-2">
                  {plan.creates ? 'Makes' : 'Adds to'} <span className="font-mono text-[11.5px]">{plan.file}</span>
                  {plan.keeps.length ? `, keeping its ${plan.keeps.length} other ${plan.keeps.length === 1 ? 'server' : 'servers'}` : ''}
                  {plan.creates ? '' : '. A backup of the file is made first'}:
                </div>
                <pre className="selectable mt-2 max-h-[180px] overflow-auto rounded-[8px] bg-[var(--code-bg)] px-3 py-2 font-mono text-[11.5px] leading-[1.55] whitespace-pre text-ink-2">{plan.add}</pre>
                {plan.error && <div className="mt-2 text-[12px] text-warn">{plan.error}</div>}
                {plan.skill && (
                  <label className="mt-3 flex cursor-pointer items-start gap-2 text-[12.5px] text-ink-2">
                    <input type="checkbox" className="mt-0.5" checked={skill && plan.skill.allowed} disabled={!plan.skill.allowed} onChange={(e) => setSkill(e.target.checked)} />
                    <span>
                      Also add a short skill, so Claude reaches for your notes before it answers or plans
                      <span className="block font-mono text-[11px] text-ink-3">{plan.skill.allowed ? plan.skill.file : `${plan.skill.file} is yours already and stays as it is`}</span>
                    </span>
                  </label>
                )}
                <div className="mt-2 text-[12px] text-ink-3">{plan.restart}</div>
                <div className="mt-3 flex justify-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setPlan(null)}>
                    Cancel
                  </Button>
                  <Button size="sm" variant="primary" disabled={busy === s.target} onClick={() => void act(s.target, 'connect')}>
                    {busy === s.target ? <Spinner className="size-3.5" /> : null} Add it
                  </Button>
                </div>
              </div>
            )}
          </div>
        )
      })}
    </>
  )
}
