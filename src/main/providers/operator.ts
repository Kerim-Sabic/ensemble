// The Operator as a teammate: an AgentRuntime beside ClaudeRuntime and CodexRuntime. A turn is one
// errand: the brief goes to the Operator engine, its steps and words stream into the transcript,
// each approval it asks for becomes an ordinary approval card (and so an Inbox item and a phone
// card), and the turn ends when the errand is done or needs the person, with a report that carries
// the evidence: what it did, on which sites, what was approved and by whom, what it cost.
//
// Below Full access every Operator approval waits for a person's yes or no. At Full access the
// session decides it at once (src/main/fullaccess.ts): a step that fits the errand goes ahead, one
// that clearly goes beyond it is declined, and either way it is logged; only spending money or
// sending messages in the person's name still waits, and only when they turned that on in Settings ›
// Permissions. A run nobody is watching never gets the Operator at all.
import { randomUUID } from 'node:crypto'
import {
  OperatorApiError,
  type OperatorApproval,
  type OperatorClient,
  type OperatorEvent,
  type OperatorMessage,
  type OperatorTask,
} from '../../shared/operator-api'
import { OPERATOR_TOOL, usd, type OperatorStep, type OperatorStepKind } from '../../shared/operator-ui'
import type { PermissionLevel } from '@shared/types'
import type { AgentRuntime, RuntimeHost, TurnInput } from './types'
import type { ActiveErrand, OperatorService } from '../operator/service'

export interface OperatorRuntimeOptions {
  service: OperatorService
  host: RuntimeHost
  chatId: string
  accountId: string
  /** Set for a run nobody is watching (a watch, an unattended loop): the Operator refuses it. */
  unattended: boolean
  log?(line: string): void
}

/** Words the teammate says when it cannot think yet. */
export const NO_MODEL_WORDS =
  'I can’t start this errand yet: no model is connected for me to think with. Connect one in Settings › Team and usage (an API key, or a ChatGPT sign-in), then hand it to me again.'
export const UNATTENDED_WORDS = 'I don’t work on runs nobody is watching: every errand of mine needs a person who can say yes or no to what I do. Hand it to me from a chat.'

interface Decision {
  title: string
  site?: string
  answer: 'approved' | 'declined' | 'lapsed'
  by?: string
  at: number
}

const FINISHED_TASK = new Set<OperatorTask['status']>(['done', 'failed', 'cancelled'])
const FINISHED_TURN = new Set(['succeeded', 'failed', 'cancelled'])

/** The brief as a person would write it: Ensemble's own wrapper tags taken off. */
export function cleanBrief(text: string): string {
  return text
    .replace(/<\/?(task|brief|handoff)\b[^>]*>/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** A step's icon, guessed from its words. */
export function stepKind(label: string): OperatorStepKind {
  const l = label.toLowerCase()
  if (/\b(pay|paid|buy|bought|checkout|card)\b/.test(l)) return 'pay'
  if (/\b(open|opened|went to|visit)/.test(l)) return 'open'
  if (/\b(search|searched|look up|looked up|find|found)\b/.test(l)) return 'search'
  if (/\b(read|checked|compared|reviewed)\b/.test(l)) return 'read'
  if (/\b(pick|picked|chose|choose|select)/.test(l)) return 'pick'
  if (/\b(fill|filled|typed|type|entered|wrote)\b/.test(l)) return 'type'
  if (/\b(save|saved|download|stored)\b/.test(l)) return 'save'
  if (/\b(tell|told|reply|report|send|sent)\b/.test(l)) return 'tell'
  return 'think'
}

const siteOf = (s: string | null | undefined): string | undefined => {
  if (!s) return undefined
  try {
    return new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`).hostname.replace(/^www\./, '')
  } catch {
    return s
  }
}

/** What the inbox, the chat card and Live show for one engine approval. */
export function approvalWords(a: OperatorApproval): { title: string; detail: string; action: string[]; what?: string; site?: string; lapses: string } {
  const lower = a.title ? a.title.charAt(0).toLowerCase() + a.title.slice(1) : 'do something that needs your OK'
  const site = siteOf(a.slug) || a.app || undefined
  const fields = a.fields || []
  const what = fields.find((f) => /^(what|summary|item|order)$/i.test(f.label))?.value || fields[0]?.value
  const action = [
    // Where is said once, in the detail; the rest is the exact action, a line each.
    ...fields.filter((f) => f.value !== what && !/^(where|site)$/i.test(f.label) && siteOf(f.value) !== site).map((f) => `${f.label.toLowerCase()} · ${f.value}`),
    ...(a.body ? a.body.split(/\r?\n/).filter(Boolean).slice(0, 6) : []),
  ]
  return {
    title: `Operator wants to ${lower}`,
    detail: `${what ? `${what}, ` : ''}on ${site || a.app}. It stops here until you decide.${a.decline ? ` If you say no: ${a.decline.charAt(0).toLowerCase()}${a.decline.slice(1)}` : ''}`,
    action: action.length ? action : [a.title],
    what,
    site,
    lapses: 'Open until you answer. It lapses if the errand is stopped or the Operator is turned off.',
  }
}

export class OperatorRuntime implements AgentRuntime {
  private running = false
  private stopRequested = false
  private finish: ((status: 'done' | 'interrupted' | 'error', text: string, error?: string) => void) | null = null
  private stopEngine: (() => Promise<void>) | null = null
  private abort: AbortController | null = null

  constructor(private o: OperatorRuntimeOptions) {}

  send(input: TurnInput): void {
    void this.run(input).catch((e) => {
      this.o.log?.(`errand failed: ${(e as Error).stack || e}`)
      this.finish?.('error', '', (e as Error).message)
    })
  }

  async interrupt(): Promise<void> {
    this.stopRequested = true
    this.abort?.abort()
    if (this.stopEngine) await this.stopEngine().catch(() => {})
    this.finish?.('interrupted', '')
  }

  /** The Operator asks for each action that needs a yes. No permission level answers for the person. */
  async setPermission(_level: PermissionLevel): Promise<void> {}

  dispose(): void {
    this.abort?.abort()
    this.finish?.('interrupted', '')
  }

  private async run(input: TurnInput): Promise<void> {
    const { host, service, chatId } = this.o
    if (this.running) return
    this.running = true
    this.stopRequested = false
    const started = Date.now()
    const abort = new AbortController()
    this.abort = abort
    const brief = cleanBrief(input.text)
    const title = (brief.split('\n').find((l) => l.trim()) || 'Errand').replace(/^(title|task)\s*:\s*/i, '').slice(0, 90)
    let ended = false
    const cleanups: (() => void)[] = []
    let steps = 0
    let textOpen: { id: string; text: string } | null = null
    const said: string[] = []

    const say = (text: string) => {
      const id = randomUUID()
      host.emit({ type: 'text-start', id })
      host.emit({ type: 'text-delta', id, text })
      host.emit({ type: 'text-end', id, text })
      said.push(text)
    }

    let errand: ActiveErrand | null = null
    const end = (status: 'done' | 'interrupted' | 'error', resultText: string, error?: string) => {
      if (ended) return
      ended = true
      this.finish = null
      this.stopEngine = null
      this.running = false
      for (const c of cleanups.splice(0)) {
        try {
          c()
        } catch {
          /* best effort */
        }
      }
      if (textOpen) {
        host.emit({ type: 'text-end', id: textOpen.id, text: textOpen.text })
        textOpen = null
      }
      if (errand) service.setActive(null)
      host.emit({ type: 'turn-end', status, resultText, durationMs: Date.now() - started, steps, ...(error ? { error, reason: 'other' as const } : {}) })
    }
    this.finish = end

    if (this.o.unattended) {
      say(UNATTENDED_WORDS)
      return end('error', UNATTENDED_WORDS, UNATTENDED_WORDS)
    }

    // One errand at a time: the engine has one conversation per owner.
    const ahead = service.ahead()
    if (ahead > 0) host.emit({ type: 'status', text: `Waiting its turn: another errand is under way${ahead > 1 ? ` and ${ahead - 1} more ${ahead - 1 === 1 ? 'is' : 'are'} lined up` : ''}`, waiting: true })
    try {
      await service.turn(chatId, title, abort.signal)
    } catch {
      return end('interrupted', '')
    }
    if (this.stopRequested) return end('interrupted', '')

    const view: ActiveErrand['view'] = {
      chatId,
      accountId: this.o.accountId,
      title,
      brief,
      status: 'starting',
      now: 'Starting',
      startedAt: started,
      steps: [],
      browser: { open: false, handoff: false },
    }
    const active: ActiveErrand = {
      view,
      stop: () => this.interrupt(),
    }
    errand = active
    service.setActive(active)
    host.emit({ type: 'status', text: 'Starting the Operator' })

    let client: OperatorClient
    try {
      client = await service.ready()
    } catch (e) {
      const words = (e as Error).message
      say(words)
      return end('error', words, words)
    }
    if (this.stopRequested) return end('interrupted', '')

    const noModel = () => {
      say(NO_MODEL_WORDS)
      end('error', NO_MODEL_WORDS, NO_MODEL_WORDS)
    }
    let baseline: Set<string>
    let baseTurns: Set<string>
    try {
      const st = await client.state()
      if (!st.configuration.llmReady) return noModel()
      baseline = new Set(st.messages.map((m) => m.id))
      baseTurns = new Set(st.turns.map((t) => t.id))
    } catch (e) {
      const words = `The Operator did not answer: ${(e as Error).message}`
      say(words)
      return end('error', words, words)
    }

    // ---------------------------------------------------------------- following it
    let taskId: string | null = null
    let userMessageId: string | null = null
    let lastWords = ''
    const seen = new Set<string>()
    const streamed = new Map<string, { id: string; text: string }>()
    const streamedText = new Set<string>()
    const asks = new Map<string, AbortController>()
    const decisions: Decision[] = []
    const stepIds = new Map<string, string>()
    const stepEnded = new Set<string>()
    const sites = new Set<string>()
    let handoffSaid = false
    let reconciling = false
    let again = false

    const stepRow = (label: string, state: OperatorStep['state'], site?: string) => {
      const key = label.trim()
      if (!key) return
      if (site) sites.add(site)
      if (!stepIds.has(key) && (state === 'running' || state === 'done' || state === 'needs-you')) {
        const id = randomUUID()
        stepIds.set(key, id)
        steps++
        host.emit({ type: 'tool-start', id, name: OPERATOR_TOOL, input: { description: label, ...(site ? { site } : {}) } })
        if (state === 'done') {
          stepEnded.add(id)
          host.emit({ type: 'tool-end', id, output: label, isError: false })
        }
        return
      }
      const id = stepIds.get(key)
      // Each step ends once: a second end would tell the session the agent went back to thinking.
      if (id && state === 'done' && !stepEnded.has(id)) {
        stepEnded.add(id)
        host.emit({ type: 'tool-end', id, output: label, isError: false })
      }
    }
    const closeRunning = (except?: string) => {
      for (const s of view.steps) if (s.state === 'running' && s.label !== except) {
        s.state = 'done'
        stepRow(s.label, 'done', s.site)
      }
    }

    const finishErrand = async (outcome: 'done' | 'needs-you' | 'failed' | 'stopped', text: string) => {
      if (ended) return
      view.status = outcome === 'done' ? 'done' : outcome === 'needs-you' ? 'needs-you' : outcome === 'stopped' ? 'stopped' : 'failed'
      closeRunning()
      const evidence = await this.evidence(client, taskId, started, decisions, sites, view.steps).catch(() => '')
      const words = text.trim() || lastWords || (outcome === 'done' ? 'Done.' : outcome === 'stopped' ? 'The errand was stopped.' : 'The errand did not finish.')
      if (!said.some((s) => s.trim() === words.trim()) && !streamedText.has(words.trim())) say(words)
      const head =
        outcome === 'needs-you'
          ? `Needs the person: ${words}`
          : outcome === 'failed'
            ? `Did not finish: ${words}`
            : outcome === 'stopped'
              ? `Stopped: ${words}`
              : words
      const report = evidence ? `${head}\n\n${evidence}` : head
      end(outcome === 'failed' ? 'error' : outcome === 'stopped' ? 'interrupted' : 'done', report, outcome === 'failed' ? words : undefined)
    }

    const ask = (m: OperatorMessage, a: OperatorApproval) => {
      if (asks.has(a.id)) return
      const ctrl = new AbortController()
      asks.set(a.id, ctrl)
      const w = approvalWords(a)
      const askedAt = Date.now()
      view.approval = { title: w.title, detail: w.detail, action: w.action, site: w.site, lapses: w.lapses, askedAt }
      view.status = 'needs-you'
      view.now = 'Waiting for your OK'
      for (const s of view.steps) if (s.state === 'running') s.state = 'needs-you'
      if (w.site) sites.add(w.site)
      service.update(active)
      void host
        .askPermission({ toolName: OPERATOR_TOOL, title: w.title, detail: w.detail, input: { site: w.site, what: w.what, errand: view.title, action: w.action, lapses: w.lapses }, canRemember: false, signal: ctrl.signal })
        .then(async (r) => {
          if (ctrl.signal.aborted || ended) return
          const approved = r.decision === 'allow' || r.decision === 'always'
          decisions.push({ title: a.title, site: w.site, answer: approved ? 'approved' : 'declined', by: r.left ? 'nobody, it is on your list' : r.auto ? 'full access, checked by a second model' : 'you, in Ensemble', at: Date.now() })
          view.approval = undefined
          view.status = 'working'
          view.now = approved ? 'Carrying on' : 'Stopping that action'
          for (const s of view.steps) if (s.state === 'needs-you') s.state = approved ? 'running' : 'failed'
          service.update(active)
          try {
            await client.answerApproval(a.id, approved)
          } catch (e) {
            host.emit({ type: 'notice', level: 'warn', text: `The answer did not reach the Operator: ${(e as Error).message}` })
          }
        })
      void m
    }

    const reconcile = async (): Promise<void> => {
      if (ended) return
      if (reconciling) {
        again = true
        return
      }
      reconciling = true
      try {
        const [st, tasks] = await Promise.all([client.state(), client.tasks()])
        if (ended) return
        const pendingAsks: [OperatorMessage, OperatorApproval][] = []
        if (!st.configuration.llmReady && !taskId && !seen.size) return noModel()
        for (const m of st.messages) {
          if (baseline.has(m.id) || m.role !== 'assistant') continue
          if (!seen.has(m.id)) {
            seen.add(m.id)
            if (m.work?.kind === 'task' && !taskId) taskId = m.work.id
            const text = m.text?.trim()
            if (text) {
              lastWords = text
              const open = m.turnId ? streamed.get(m.turnId) : undefined
              if (open && !streamedText.has(text)) {
                // The streamed words become the full message.
                host.emit({ type: 'text-end', id: open.id, text })
                streamedText.add(text)
                streamed.delete(m.turnId!)
                if (textOpen?.id === open.id) textOpen = null
              } else if (!streamedText.has(text) && !m.approval) say(text)
            }
          }
          const a = m.approval
          // Asked once the step it belongs to is drawn (below), so the card follows its step.
          if (a?.state === 'pending') pendingAsks.push([m, a])
          else if (a && asks.has(a.id) && !decisions.some((d) => d.title === a.title)) {
            // Ended without an answer from here (stopped, superseded): the card goes, nothing was done.
            asks.get(a.id)!.abort()
            decisions.push({ title: a.title, site: siteOf(a.slug), answer: 'lapsed', at: Date.now() })
            view.approval = undefined
          }
        }
        const task = (taskId && tasks.find((t) => t.id === taskId)) || (userMessageId ? tasks.find((t) => t.messageId === userMessageId) : undefined)
        const askNow = () => {
          for (const [m, a] of pendingAsks.splice(0)) ask(m, a)
        }
        if (task) {
          taskId = task.id
          view.title = task.title || view.title
          view.now = view.approval ? 'Waiting for your OK' : task.now || view.now
          if (task.steps?.length) {
            const at = task.stepIndex ?? 0
            view.steps = task.steps.map((label, i) => {
              const prev = view.steps.find((s) => s.label === label)
              const state: OperatorStep['state'] =
                FINISHED_TASK.has(task.status) && task.status === 'done'
                  ? 'done'
                  : i < at
                    ? 'done'
                    : i === at
                      ? view.approval || pendingAsks.length
                        ? 'needs-you'
                        : FINISHED_TASK.has(task.status)
                          ? 'failed'
                          : 'running'
                      : 'todo'
              return { id: prev?.id || randomUUID(), label, kind: stepKind(label), state, site: prev?.site, at: prev?.at ?? (state !== 'todo' ? Date.now() : undefined) }
            })
            for (const s of view.steps) if (s.state === 'done' || s.state === 'running' || s.state === 'needs-you') stepRow(s.label, s.state === 'done' ? 'done' : 'running', s.site)
          }
          askNow()
          view.browser.handoff = !!task.browserHandoff
          if (task.browserHandoff && !handoffSaid) {
            handoffSaid = true
            host.emit({ type: 'notice', level: 'info', text: 'The Operator has handed you its browser in Live: take the mouse, do what it asks, then give it back.' })
          }
          if (!task.browserHandoff) handoffSaid = false
          if (task.status === 'done') return void (await finishErrand('done', task.result || lastWords))
          if (task.status === 'failed') return void (await finishErrand('failed', task.result || lastWords))
          if (task.status === 'cancelled') return void (await finishErrand(this.stopRequested ? 'stopped' : decisions.some((d) => d.answer === 'declined') ? 'done' : 'stopped', task.result || lastWords))
          if (task.status === 'needs_you' && task.question && !view.approval && !task.browserHandoff) return void (await finishErrand('needs-you', task.question))
          view.status = view.approval ? 'needs-you' : 'working'
        } else {
          askNow()
          const mine = st.turns.filter((t) => !baseTurns.has(t.id))
          const pending = st.messages.some((m) => !baseline.has(m.id) && m.approval?.state === 'pending')
          if (mine.length && !pending && seen.size && mine.every((t) => FINISHED_TURN.has(t.status))) {
            const failed = mine.find((t) => t.status === 'failed')
            const cancelled = mine.every((t) => t.status === 'cancelled')
            return void (await finishErrand(failed ? 'failed' : cancelled ? 'stopped' : 'done', failed?.error || lastWords))
          }
          if (mine.some((t) => t.status === 'waiting') && !pending && seen.size) return void (await finishErrand('needs-you', lastWords))
          view.status = pending ? 'needs-you' : 'working'
        }
        service.update(active)
      } catch (e) {
        if (e instanceof OperatorApiError && e.code === 'not_ready') {
          const words = 'The Operator stopped while it was working. Turn it on again in Settings › Team and usage.'
          say(words)
          return end('error', words, words)
        }
        this.o.log?.(`reconcile failed: ${(e as Error).message}`)
      } finally {
        reconciling = false
        if (again && !ended) {
          again = false
          void reconcile()
        }
      }
    }

    let timer: ReturnType<typeof setTimeout> | null = null
    const soon = () => {
      if (timer) return
      timer = setTimeout(() => {
        timer = null
        void reconcile()
      }, 150)
    }
    cleanups.push(() => timer && clearTimeout(timer))
    for (const [, c] of asks) cleanups.push(() => c.abort())
    cleanups.push(() => {
      for (const [, c] of asks) c.abort()
    })

    const onEvent = (ev: OperatorEvent) => {
      if (ended) return
      if (ev.type === 'refresh') return soon()
      if (ev.type === 'delta') {
        if (baseTurns.has(ev.turnId)) return
        let open = streamed.get(ev.turnId)
        if (!open && ev.text) {
          open = { id: randomUUID(), text: '' }
          streamed.set(ev.turnId, open)
          textOpen = open
          host.emit({ type: 'text-start', id: open.id })
        }
        if (open && ev.text) {
          open.text += ev.text
          host.emit({ type: 'text-delta', id: open.id, text: ev.text })
        }
        if (open && ev.done) {
          host.emit({ type: 'text-end', id: open.id, text: open.text })
          streamedText.add(open.text.trim())
          lastWords = open.text.trim() || lastWords
          streamed.delete(ev.turnId)
          if (textOpen?.id === open.id) textOpen = null
        }
        return
      }
      if (ev.type === 'activity') {
        for (const item of ev.items) {
          if (baseTurns.has(item.turnId)) continue
          if (item.taskId && !taskId) taskId = item.taskId
          const label = item.step?.trim()
          if (!label) continue
          const site = siteOf(item.site)
          if (site) {
            sites.add(site)
            view.browser.open = true
            view.browser.url = item.site?.startsWith('http') ? item.site : `https://${site}/`
          }
          view.now = view.approval ? 'Waiting for your OK' : label
          // Steps the task did not plan show as they happen.
          if (!view.steps.some((s) => s.label === label)) {
            closeRunning(label)
            view.steps.push({ id: randomUUID(), label, kind: stepKind(label), state: 'running', site, at: Date.now() })
            stepRow(label, 'running', site)
          } else {
            const s = view.steps.find((x) => x.label === label)!
            if (site) s.site = site
          }
        }
        service.update(active)
      }
    }
    cleanups.push(service.onEvent(onEvent))

    this.stopEngine = async () => {
      if (taskId) await client.stopTask(taskId).catch(() => client.stopAll())
      else await client.stopAll()
    }

    // ---------------------------------------------------------------- the brief
    try {
      const r = await client.send({ text: brief, clientMessageId: randomUUID() })
      userMessageId = r.messageId
      active.turnId = r.turnId
      baseline.add(r.messageId)
    } catch (e) {
      if (e instanceof OperatorApiError && e.code === 'no_model') return noModel()
      const words = `The Operator did not take the errand: ${(e as Error).message}`
      say(words)
      return end('error', words, words)
    }
    view.status = 'working'
    view.now = 'Planning'
    host.emit({ type: 'status', text: 'Working on the errand' })
    service.update(active)
    await reconcile()
    // A slow tick in case an event is missed: the stream reconnects, but state is the truth.
    const tick = setInterval(() => void reconcile(), 5000)
    cleanups.push(() => clearInterval(tick))
  }

  /** The evidence block of the report, from the engine's own record of the errand. */
  private async evidence(client: OperatorClient, taskId: string | null, since: number, decisions: Decision[], sites: Set<string>, steps: OperatorStep[]): Promise<string> {
    const lines: string[] = ['Evidence']
    let did: string[] = steps.filter((s) => s.state === 'done').map((s) => s.label)
    if (taskId) {
      try {
        const d = await client.task(taskId)
        const events = d.events.filter((e) => e.summary)
        if (events.length) did = events.map((e) => e.summary)
        for (const e of d.events) if (e.site) sites.add(siteOf(e.site) || e.site)
      } catch {
        /* steps as seen here */
      }
    }
    lines.push(`- What it did: ${did.length ? did.join('; ') : 'nothing that left a record'}.`)
    lines.push(`- Sites: ${sites.size ? [...sites].join(', ') : 'none'}.`)
    lines.push(
      `- Approvals: ${
        decisions.length
          ? decisions.map((d) => `${d.title}: ${d.answer === 'lapsed' ? 'lapsed with no answer, not done' : `${d.answer} by ${d.by || 'you'} at ${new Date(d.at).toTimeString().slice(0, 5)}`}`).join('; ')
          : 'none were needed'
      }.`,
    )
    try {
      const page = await client.trustEntries()
      const mine = page.entries.filter((e) => Date.parse(e.at) >= since - 1000)
      const priced = mine.filter((e) => typeof e.costUsd === 'number')
      const total = priced.reduce((s, e) => s + (e.costUsd || 0), 0)
      const plan = mine.some((e) => e.costUsd === null)
      lines.push(`- Cost: ${priced.length ? usd(total) : plan ? 'on a plan, no per-call price' : usd(0)}${priced.length && plan ? ' (some of it on a plan, not priced)' : ''}.`)
    } catch {
      lines.push('- Cost: not known (the ledger did not answer).')
    }
    return lines.join('\n')
  }
}
