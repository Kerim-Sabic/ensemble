// Full access, engine side: every step that would have waited for the person is decided here at
// once (src/shared/fullaccess.ts holds the rule's words and the judge's prompt). One place for all
// of it: the guard's unattended runs, a watched agent's leftover permission prompts (Claude Code's
// safety checks), and the Operator's approvals. Each decision goes to the chat's trace and to the
// "Approved for you" list; a refusal is passed on to the lead, never put to the person.
import path from 'node:path'
import { AUTO_KEPT, GRAVE_JUDGE_MS, JUDGE_MS, JUDGE_SYSTEM, askJudge, decisionLine, graveStep, heldLeadNote, heldMessage, judgePrompt, leadNote, readJudge, refusalMessage, type AutoDecision, type Judge, type JudgeInput } from '@shared/fullaccess'
import type { Chat } from '@shared/types'
import { readJson, uid, writeJson } from './util'

export interface FullAccessHost {
  dataDir: string
  chat(chatId: string): Chat | undefined
  agentName(agentId: string): string
  /** What was asked of this agent: its task, or the person's last words to the lead. */
  request(chatId: string, agentId: string): string
  /** The last few lines of the agent's work. */
  context(chatId: string, agentId: string): string[]
  /** The real judge: a quick model through a connected account. Null when none is free. */
  judge: Judge
  trace(chatId: string, rec: Record<string, unknown>): void
  /** Tells the chat's lead about a refusal (between its turns). Answers the lead's name, or null when the agent is the lead or there is none. */
  tellLead(chatId: string, agentId: string, text: string): string | null
  /** The list changed: the window reads it again. */
  changed(): void
}

/** One tool-less answer from a light model: the text and the model that gave it, or null when no account is free. */
export type AskOnce = (system: string, prompt: string, o: { attempt: number; timeoutMs: number; signal: AbortSignal }) => Promise<{ text: string; model?: string } | null>

/**
 * The real judge: the fixed system words and the step's prompt, sent through `ask` (the hub's
 * route to a connected account's lightest model), and the one-line answer read back. The same
 * function the hub wires in and scripts/judge-live.ts calls.
 */
export function realJudge(ask: AskOnce): Judge {
  return async (input, signal, o) => {
    const attempt = o?.attempt ?? 1
    const r = await ask(JUDGE_SYSTEM, judgePrompt(input), { attempt, timeoutMs: attempt > 1 ? GRAVE_JUDGE_MS : JUDGE_MS, signal })
    if (!r) return null
    const a = readJudge(r.text)
    return a ? { ...a, model: r.model } : null
  }
}

export interface StepToDecide {
  chatId: string
  agentId: string
  tool: string
  summary: string
  input?: unknown
  unattended?: boolean
  errand?: string
}

export class FullAccess {
  /** A judge that replaces the real one (the checks: allow, refuse, never answer). */
  fake: Judge | null = null
  timeoutMs = JUDGE_MS
  /** The second try for a step that cannot be undone. */
  graveTimeoutMs = GRAVE_JUDGE_MS
  private list: AutoDecision[] | null = null
  private saveTimer: NodeJS.Timeout | null = null

  constructor(private host: FullAccessHost) {}

  private file(): string {
    return path.join(this.host.dataDir, 'approved-for-you.json')
  }

  private load(): AutoDecision[] {
    if (!this.list) {
      const raw = readJson<unknown>(this.file(), [])
      this.list = Array.isArray(raw) ? (raw.filter((d) => d && typeof (d as AutoDecision).id === 'string') as AutoDecision[]) : []
    }
    return this.list
  }

  /** The "Approved for you" list, newest first. */
  recent(limit = 60): AutoDecision[] {
    return this.load().slice(0, Math.max(1, Math.min(AUTO_KEPT, limit)))
  }

  forget(chatId: string): void {
    const l = this.load()
    const kept = l.filter((d) => d.chatId !== chatId)
    if (kept.length === l.length) return
    this.list = kept
    this.save()
  }

  private save(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      writeJson(this.file(), this.load())
    }, 150)
    this.saveTimer.unref?.()
  }

  /** The demo team's record, so the list has something to show (the trial, or a screenshot run that asks for it). */
  seedDemo(entries: Omit<AutoDecision, 'id'>[]): void {
    if (this.load().length) return
    this.list = entries.map((e) => ({ ...e, id: uid('fa') })).sort((a, b) => b.at - a.at)
    this.save()
  }

  flush(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = null
    if (this.list) writeJson(this.file(), this.list)
  }

  /**
   * Decides one step now. It goes ahead unless the judge says it clearly goes beyond the request.
   * With no answer in time it goes ahead and that is noted, except a step that cannot be undone
   * (paying, sending in the person's name, deleting): the judge gets a second, longer try, and if
   * it is still silent the step is held back, not run unchecked. Never waits on a person.
   */
  async decide(step: StepToDecide): Promise<{ allow: boolean; message?: string; decision: AutoDecision }> {
    const chat = this.host.chat(step.chatId)
    const input: JudgeInput = {
      request: safe(() => this.host.request(step.chatId, step.agentId), ''),
      step: step.summary,
      input: step.input,
      context: safe(() => this.host.context(step.chatId, step.agentId), []),
      errand: step.errand,
    }
    const judge = this.fake || this.host.judge
    const first = await askJudge(judge, input, this.timeoutMs, 1)
    let { answer, reason } = first
    const grave = answer ? null : graveStep(step)
    if (grave) {
      const again = await askJudge(judge, input, this.graveTimeoutMs, 2)
      answer = again.answer
      reason = again.reason || reason
    }
    const d: AutoDecision = {
      id: uid('fa'),
      at: Date.now(),
      chatId: step.chatId,
      chatTitle: chat?.title,
      agentId: step.agentId,
      agentName: safe(() => this.host.agentName(step.agentId), step.agentId),
      tool: step.tool,
      summary: step.summary,
      verdict: answer ? (answer.verdict === 'refuse' ? 'refused' : 'allowed') : grave ? 'held' : 'allowed',
      why: answer ? answer.why : `${grave ? `${grave}; tried twice, ` : ''}${reason || 'the second model could not be asked'}`,
      by: answer ? 'judge' : 'no-judge',
      model: answer?.model,
      unattended: step.unattended || undefined,
    }
    if (d.verdict !== 'allowed') {
      const note = d.verdict === 'held' ? heldLeadNote(d.agentName || 'an agent', d.summary, grave || '') : leadNote(d.agentName || 'an agent', d.summary, d.why)
      const lead = safe(() => this.host.tellLead(step.chatId, step.agentId, note), null)
      if (lead) d.toldLead = lead
    }
    safe(() => this.host.trace(step.chatId, { t: 'guard', ts: d.at, agent: step.agentId, tool: step.tool, c: 'full-access', v: d.verdict === 'allowed' ? 'auto-allowed' : d.verdict === 'held' ? 'auto-held' : 'auto-refused', why: `${decisionLine(d)}${d.model ? ` (${d.model})` : ''}${d.toldLead ? ` The lead (${d.toldLead}) was told.` : ''}`, summary: d.summary }), undefined)
    const l = this.load()
    l.unshift(d)
    if (l.length > AUTO_KEPT) l.length = AUTO_KEPT
    this.save()
    safe(() => this.host.changed(), undefined)
    if (d.verdict === 'allowed') return { allow: true, decision: d }
    return { allow: false, message: d.verdict === 'held' ? heldMessage(d.summary) : refusalMessage(d.summary, d.why), decision: d }
  }
}

function safe<T>(f: () => T, fallback: T): T {
  try {
    return f()
  } catch {
    return fallback
  }
}
