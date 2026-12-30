import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createHash } from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { Codex, type CodexOptions, type Input, type Thread, type ThreadItem, type ThreadOptions } from '@openai/codex-sdk'
import type { PermissionLevel } from '@shared/types'
import { rateLimited, VIDEO_BOUNDS, videoBudget, videoFailure, videoReceipt, videoToolInput, videoToolKind, type VideoToolKind } from '@shared/astra'
import { isLimitText } from '@shared/limits'
import { isChatgptSignInText } from '@shared/signin'
import { IMAGE_EXT } from '@shared/tools'
import { cleanEnv, clip, uid } from '../util'
import { nativeSocial } from '../connectors'
import type { AgentRuntime, RuntimeEvent, RuntimeOptions, TurnInput } from './types'
import type { TurnUsage } from '@shared/usage'
import { NativeTimeline, videoSourcesCurrent } from './video-timeline'
import { TaskReport } from './task-report'
import { codexFresh, codexLeave } from './codex-signin'
import { mediaRecord, shortenedReceipt, type MediaRecord } from './codex-media'

/**
 * What each changed file holds right now, as a short fingerprint ('gone' for a file that is not there). The ChatGPT
 * runtime reports the path and the kind of a file change but not the change itself, so this is how the loop guard tells
 * a new edit from the same contents again. Large files are told apart by size alone; nothing is kept but the fingerprint.
 */
export function fingerprints(paths: string[], cwd: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const p of paths.slice(0, 24)) {
    const full = path.isAbsolute(p) ? p : path.join(cwd, p)
    try {
      const st = fs.statSync(full)
      out[p] = st.size > 4 * 1024 * 1024 ? `size:${st.size}` : createHash('sha1').update(fs.readFileSync(full)).digest('hex').slice(0, 12)
    } catch {
      out[p] = 'gone'
    }
  }
  return out
}

export function codexEnv(configDir: string | null): Record<string, string> {
  return cleanEnv({ CODEX_HOME: configDir ?? undefined })
}

export const codexHome = (configDir: string | null): string => configDir || path.join(os.homedir(), '.codex')

/**
 * The model an account's own settings file names, when it names one. That is what the account
 * runs when nothing is chosen for it, whatever the provider calls its default.
 */
export function codexOwnModel(configDir: string | null): string | undefined {
  try {
    const text = fs.readFileSync(path.join(codexHome(configDir), 'config.toml'), 'utf8')
    // Only the top of the file, before the first [section], holds the account-wide setting.
    const top = text.split(/^\s*\[/m)[0]
    return /^\s*model\s*=\s*["']([^"']+)["']/m.exec(top)?.[1] || undefined
  } catch {
    return undefined
  }
}

/**
 * What every ChatGPT agent's program is started with: the team's tool server and connectors, and
 * none of the program's own agent tools. Codex has helpers of its own (`collaboration.spawn_agent`
 * and the rest, its "multi_agent" feature) that a model reaches for before the team's
 * `spawn_agent`: agents started that way are invisible to the app, so a ChatGPT lead in Go crazy
 * looked as if it had started only one or two. `[agents].enabled = false` takes those tools away
 * (as the program's own config docs say), and the old `[features].multi_agent` switch covers its
 * fallback. The sleep tool goes too: reports are handed over between turns, so waiting holds them back.
 */
export function codexConfig(servers: Record<string, unknown>, nativeVideo = false): Record<string, unknown> {
  return {
    ...(Object.keys(servers).length ? { mcp_servers: servers } : {}),
    // Permission to use the account's existing connector never turns it on in account settings.
    ...(!nativeVideo ? { apps: { connector_openai_video_tool: { enabled: false } } } : {}),
    features: { sleep_tool: false, multi_agent: false }, agents: { enabled: false },
  }
}

/**
 * Buffer and Meta Ads servers in the account's own config.toml start with every run. Codex asks
 * nobody before a tool runs, so each is switched off for the run with its own `enabled` setting;
 * the file itself is left as it is.
 */
export function codexSocialBlocks(o: Pick<RuntimeOptions, 'configDir'>): Record<string, { enabled: false }> {
  const out: Record<string, { enabled: false }> = {}
  for (const name of nativeSocial({ provider: 'chatgpt', configDir: o.configDir })) if (/^[a-zA-Z0-9_-]+$/.test(name) && name !== 'team') out[name] = { enabled: false }
  return out
}

export function allowNativeVideo(o: RuntimeOptions, input: TurnInput): boolean {
  return !o.guard && !o.jsonOnly && input.origin.kind === 'human' && input.nativeVideoFor === o.account.id
}

/**
 * The tool servers a ChatGPT agent is started with: the team's own, and the user's outside
 * services. In a run nobody is watching the outside services are left out: Codex runs a tool
 * without asking anyone first, so the only calls it may make are the team's, which the hub checks
 * where they run.
 */
export function codexServers(o: Pick<RuntimeOptions, 'connectors' | 'toolsUrl' | 'guard'>): Record<string, unknown> {
  return { ...(o.guard ? {} : o.connectors || {}), ...(o.toolsUrl ? { team: { url: o.toolsUrl, default_tools_approval_mode: 'approve', tool_timeout_sec: 900 } } : {}) }
}

export function threadOptions(o: RuntimeOptions, level: PermissionLevel): ThreadOptions {
  // Codex has no way to ask for approval when driven from another app, so the
  // permission level is expressed purely as how tight the sandbox is.
  const opts: ThreadOptions = {
    // The SDK starts non-interactive exec sessions, excluded from the desktop recent list.
    // Tag new conversations as well for clients that use the source to filter history.
    threadSource: 'chatgpt_hidden',
    workingDirectory: o.cwd,
    skipGitRepoCheck: true,
    approvalPolicy: 'never',
    sandboxMode: level === 'ask' ? 'read-only' : level === 'full' ? 'danger-full-access' : 'workspace-write',
    networkAccessEnabled: level === 'auto' || level === 'full',
    // Codex otherwise searches a cached index (live only at full access). Live search runs on
    // OpenAI's side, so it works at every sandbox level and gives current results.
    webSearchMode: 'live',
  }
  if (o.model) opts.model = o.model
  if (o.effort) opts.modelReasoningEffort = o.effort as ThreadOptions['modelReasoningEffort']
  if (o.extraDirs?.length) opts.additionalDirectories = o.extraDirs
  if (o.guard) {
    // A run nobody is watching (src/main/guard.ts). Codex cannot ask before a tool runs, so its
    // own sandbox does the holding, whatever the chat's level says: commands and edits stay in
    // the working folder, commands get no network, and no folder is added to what may be written.
    // Its own web search is off: a search runs before anyone could be asked, and a query can carry
    // out what the run has read.
    opts.sandboxMode = 'workspace-write'
    opts.networkAccessEnabled = o.guard.network
    opts.webSearchMode = 'disabled'
    delete opts.additionalDirectories
  }
  if (o.jsonOnly) {
    opts.sandboxMode = 'read-only'
    opts.webSearchMode = 'disabled'
    opts.networkAccessEnabled = false
    delete opts.additionalDirectories
  }
  return opts
}

/** Codex wraps every command in a PowerShell invocation on Windows. Show the inner command. */
/**
 * Codex reads the web with one tool and says in `action` what it did: a search, a page it opened, or a look
 * for words inside a page. The SDK's types leave the field out. Without it, a search stays a search: the
 * words alone never count as an opened page.
 */
export function openedPage(item: unknown): { opened?: string; reading?: true; queries?: string[] } {
  const a = (item as { action?: { type?: unknown; url?: unknown; queries?: unknown } | null })?.action
  const type = typeof a?.type === 'string' ? a.type.replace(/_/g, '').toLowerCase() : ''
  if (type === 'openpage' || type === 'findinpage') return { reading: true, ...(typeof a?.url === 'string' && /^https?:\/\//i.test(a.url) ? { opened: a.url } : {}) }
  const queries = Array.isArray(a?.queries) ? a.queries.filter((q): q is string => typeof q === 'string' && !!q.trim()) : []
  return queries.length > 1 ? { queries } : {}
}

export function prettyCommand(cmd: string): string {
  const m = /powershell(?:\.exe)?"?\s+(?:-NoProfile\s+)?-Command\s+(.*)$/is.exec(cmd)
  let inner = m ? m[1].trim() : cmd
  if (inner.length > 1 && ((inner.startsWith('"') && inner.endsWith('"')) || (inner.startsWith("'") && inner.endsWith("'")))) {
    inner = inner.slice(1, -1)
  }
  return inner.replace(/\\"/g, '"')
}

/** The SDK's event stream one step at a time, so a wait on it can be raced and given up (a scripted stream may be a plain list). */
function stepsOf<T>(events: AsyncIterable<T> | Iterable<T>): AsyncIterator<T> | Iterator<T> {
  return Symbol.asyncIterator in events ? (events as AsyncIterable<T>)[Symbol.asyncIterator]() : (events as Iterable<T>)[Symbol.iterator]()
}

/** Images the built-in generator saved for a conversation since a moment. */
export function generatedImages(configDir: string | null, threadId: string | null, since: number): string[] {
  if (!threadId) return []
  const dir = path.join(codexHome(configDir), 'generated_images', threadId)
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => IMAGE_EXT.test(f))
      .map((f) => path.join(dir, f))
      .filter((f) => fs.statSync(f).mtimeMs >= since - 1000)
  } catch {
    return []
  }
}

export class CodexRuntime implements AgentRuntime {
  private nativeVideo = false
  private thread: Thread
  private abort: AbortController | null = null
  private disposed = false
  private interrupted = false
  /**
   * Words the person sent while a turn ran. A ChatGPT turn takes no input once it has started, so
   * the run is stopped at the next safe point and the same conversation carries on at once with
   * them: one piece of work for the app, two runs underneath.
   */
  private steerQueue: TurnInput[] = []
  /** The run under way was stopped to take in steered words, not by the person. */
  private steering = false
  /**
   * Ends the wait on a run that was asked to stop and did not (stopRun). Without it a run whose SDK
   * ignores the abort leaves the agent "working" for good, and steered words never arrive.
   */
  private release: (() => void) | null = null
  private graceTimer: ReturnType<typeof setTimeout> | undefined
  /** Native video was switched off for the rest of this turn, and why (watchVideo). */
  private videoCut: string | null = null
  /** Set when the person asks for offline work during the run: native video stays off until the run ends. */
  private offlineCut = false
  /**
   * This turn's native timeline, until its receipt is given. A run that is let go (Stop past its grace, the app
   * closing) gives the receipt on the way out instead, so the checkpoint is kept (dispose).
   */
  private timeline: NativeTimeline | null = null
  /** How long a run that was asked to stop gets to do so before the app moves on without it. Never applies to a run nobody asked to stop. */
  static abortGraceMs = 15_000
  /** Reads an approved clip's own timing before its review (ffprobe on the local file). Checks give fixed timing here. */
  static clipTiming: ConstructorParameters<typeof NativeTimeline>[0] = undefined
  private briefed: boolean
  private level: PermissionLevel
  private threadId: string | null

  constructor(private o: RuntimeOptions) {
    this.level = o.permission
    this.threadId = o.resumeId || null
    // A resumed conversation already has its briefing, unless the role or the team changed since.
    this.briefed = !!o.resumeId && o.briefed !== false
    this.thread = this.makeThread()
  }

  private makeThread(nativeVideo = false): Thread {
    const o = this.o
    // The team tools are ours and only touch the hub, so they never need a prompt
    // (Codex cannot show one when driven from another app anyway).
    // A tool call can wait on the person (the OK to use the computer), so it gets a long leash.
    // In a run nobody is watching, outside services are left out: their calls cannot be checked
    // before they run here (the team's own tools can, where the hub runs them).
    const servers = { ...codexSocialBlocks(o), ...codexServers(o) }
    // Codex gives its models a sleep tool, and they use it to wait for a teammate's report. Reports
    // are only handed over between turns, so that waiting holds back the very thing it waits for.
    const config = { ...codexConfig(servers, nativeVideo), ...(o.speed ? { service_tier: o.speed } : {}) } as unknown as CodexOptions['config']
    const codex = new Codex({
      env: codexEnv(o.configDir),
      ...(o.executable ? { codexPathOverride: o.executable } : {}),
      config,
    })
    const opts = threadOptions(this.o, this.level)
    return this.threadId ? codex.resumeThread(this.threadId, opts) : codex.startThread(opts)
  }

  private emit(ev: RuntimeEvent): void {
    if (!this.disposed) this.o.host.emit(ev)
  }

  send(input: TurnInput): void {
    void this.run(input)
  }

  /**
   * Asks the run under way to stop, and gives it a bounded time to do so. Slow thinking or a long
   * silence never comes here: only an explicit stop, steer or video cut does.
   */
  private stopRun(): void {
    try {
      this.abort?.abort()
    } catch {
      /* nothing left to stop */
    }
    if (this.graceTimer || !this.release) return
    this.graceTimer = setTimeout(() => {
      this.graceTimer = undefined
      this.release?.()
    }, CodexRuntime.abortGraceMs)
  }

  /** Native video goes off for the rest of the turn; the agent is told why and answers from what it has. */
  private cutVideo(why: string): void {
    if (this.videoCut || !this.nativeVideo) return
    this.videoCut = why
    if (this.timeline?.changed()) this.emit({ type: 'notice', level: 'warn', text: 'Native review stopped because the approved file changed or could not be verified. Disregard this review.' })
    else this.emit({ type: 'notice', level: 'info', text: `Native video review paused for the rest of this reply: ${why}. The agent was asked to answer from what it has already seen.` })
    if (this.abort && !this.steering && !this.interrupted) {
      this.steering = true
      this.stopRun()
    }
  }

  private async run(first: TurnInput): Promise<void> {
    const started = Date.now()
    this.interrupted = false
    this.steering = false
    this.videoCut = null
    this.offlineCut = false
    let cutTold = false
    // Native video calls this turn: clips described, windows asked for, rate limits in a row.
    let clips = 0
    let views = 0
    let limitsInRow = 0
    const windows = new Map<string, number>()
    const timeline = new NativeTimeline(CodexRuntime.clipTiming, this.o.host.reviewCheckpoints?.() === true)
    this.timeline = timeline
    const watchVideo = (kind: VideoToolKind, args: Record<string, unknown> | undefined, failed: boolean,
      result: Extract<ThreadItem, { type: 'mcp_tool_call' }>['result'], message?: string, record?: MediaRecord): void => {
      const parts = failed ? [] : result?.content || []
      if (kind === 'view' && failed) timeline.failedRequest(args)
      limitsInRow = failed && rateLimited(message) ? limitsInRow + 1 : 0
      if (limitsInRow >= VIDEO_BOUNDS.limitsInRow) return this.cutVideo('OpenAI rate-limited ' + limitsInRow + ' video calls in a row')
      // A failed call delivered nothing, whatever its result holds: it binds no reference and advances nothing.
      if (kind === 'metadata') {
        timeline.metadata(failed ? undefined : args, parts, failed ? undefined : result?.structured_content)
        if (!failed) clips++
        return
      }
      // Kept in memory as a fingerprint only: the reference and cursor never leave this function.
      const key = createHash('sha1').update(JSON.stringify([args?.source_ref, args?.start, args?.end, args?.fps, args?.modalities, args?.cursor])).digest('hex')
      const seen = (windows.get(key) || 0) + 1
      windows.set(key, seen)
      const page = failed ? undefined : timeline.view(args, parts, result?.structured_content, record)
      if (page && !this.disposed && this.timeline === timeline && this.o.host.reviewActivity) {
        const step = timeline.activity()
        if (step) this.o.host.reviewActivity(step)
      }
      if (page?.stop) return this.cutVideo(page.stop)
      if (page?.advanced) {
        windows.delete(key)
        return
      }
      if (!page) views++
      const budget = videoBudget(clips)
      const why = seen >= VIDEO_BOUNDS.repeats ? `the same video window was requested ${seen} times`
        : views >= budget ? `this reply reached its limit of ${budget} video calls`
        : null
      if (why) this.cutVideo(why)
    }
    this.abort = new AbortController()
    let input: TurnInput = first
    const ids = new Map<string, string>()
    const idFor = (raw: string): string => {
      let id = ids.get(raw)
      if (!id) ids.set(raw, (id = uid('x')))
      return id
    }
    const open = new Set<string>()
    const taskReport = TaskReport.for(first)
    let last = ''
    /** `last` is an answer, not a word along the way. */
    let complete = false
    /** Answers that were complete when only the app's own words came in after them. What follows is added to them. */
    const said: string[] = []
    /** The names of steered words the run about to start carries. */
    let carried: string[] = []
    let steps = 0
    let error: string | undefined
    let ended = false
    let tokens: number | undefined
    let usage: TurnUsage | undefined

    for (;;) {
      let text = input.text
      let opening = ''
      if (!this.briefed && this.o.briefing) {
        const again = this.threadId ? 'Your role or the team has changed. This briefing replaces the one you were given earlier.\n\n' : ''
        opening = `<team-briefing>\n${again}${this.o.briefing}\n</team-briefing>\n\n`
        text = opening + text
        this.briefed = true
      }
      const completedVideo = new Set<string>()
      const onItem = (phase: 'started' | 'updated' | 'completed', item: ThreadItem): void => {
        const id = idFor(item.id)
        const begin = (name: string, inp: unknown): void => {
          complete = false
          if (open.has(id)) this.emit({ type: 'tool-input', id, input: inp })
          else {
            taskReport?.tool()
            open.add(id)
            steps++
            this.emit({ type: 'tool-start', id, name, input: inp })
          }
        }
        const finish = (output: string, isError: boolean): boolean => {
          if (!open.has(id)) return false
          open.delete(id)
          this.emit({ type: 'tool-end', id, output: clip(output, 16000), isError })
          return true
        }
        switch (item.type) {
          case 'agent_message':
            if (phase !== 'completed') return this.emit({ type: 'progress', kind: 'writing' })
            last = item.text
            taskReport?.message(item.text)
            complete = item.phase === 'final_answer'
            this.emit({ type: 'text-start', id })
            this.emit({ type: 'text-end', id, text: item.text })
            return
          case 'reasoning':
            if (phase !== 'completed') return this.emit({ type: 'progress', kind: 'thinking' })
            this.emit({ type: 'thinking-start', id })
            this.emit({ type: 'thinking-end', id, text: item.text })
            return
          case 'command_execution':
            begin('Shell', { command: prettyCommand(item.command) })
            if (phase === 'completed') finish(item.aggregated_output || '', item.status === 'failed' || (item.exit_code ?? 0) !== 0)
            return
          case 'file_change': {
            const names = item.changes.map((c) => path.basename(c.path))
            const summary = names.length > 2 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(', ')
            // What each file holds now, as a short fingerprint: the runtime names the file and the kind of change, not the change,
            // and without this the loop guard cannot tell a third edit from a repeat of the first.
            begin('FileChange', { summary, changes: item.changes, after: phase === 'completed' ? fingerprints(item.changes.map((c) => c.path), this.o.cwd) : undefined })
            finish(item.changes.map((c) => `${c.kind}  ${c.path}`).join('\n'), item.status === 'failed')
            return
          }
          case 'mcp_tool_call': {
            // Native Video Understanding arrives as "video_understanding.video_view" (a dot) or with an underscore.
            // One name for both, and nothing of its reference, cursor, folders or returned bytes is passed on.
            const kind = videoToolKind(item.tool, item.server)
            const args = item.arguments as Record<string, unknown> | undefined
            if (kind) {
              if (completedVideo.has(id)) return
              const requested = kind === 'metadata' && typeof args?.path === 'string' ? args.path : undefined
              if (this.nativeVideo && timeline.changed(requested)) {
                completedVideo.add(id)
                if (open.has(id)) finish('The approved source could not be verified.', true)
                this.cutVideo('the approved file changed or could not be verified during review')
                last = ''
                return
              }
              begin(`mcp__${item.server}__video_understanding_${kind === 'view' ? 'video_view' : 'get_metadata'}`, videoToolInput(kind, args))
              if (phase !== 'completed') return
              const parts = item.result?.content || []
              const record = kind === 'view' ? mediaRecord(parts) : undefined
              const failed = item.status === 'failed' || !!item.error || !!record?.failed
              const out = failed ? videoFailure(item.error?.message) : kind === 'metadata' ? 'Requested video details.'
                : record?.shortened ? shortenedReceipt(record) : videoReceipt(parts)
              completedVideo.add(id)
              if (finish(out, failed)) watchVideo(kind, args, failed, item.result, item.error?.message, failed ? undefined : record)
              return
            }
            begin(`mcp__${item.server}__${item.tool}`, item.arguments)
            if (phase === 'completed') {
              const content = item.result?.content || []
              // Large listen_audio and watch_video events can contain encoded media inside text.
              const record = mediaRecord(content)
              if (record.shortened) {
                finish(shortenedReceipt(record), item.status === 'failed' || !!item.error || !!record.failed)
                return
              }
              // Pictures and sound a tool returned are counted, never copied into the activity.
              const media = content.some((c) => c.type === 'image' || c.type === 'audio') ? `\n${videoReceipt(content as { type: string; data?: string }[])}` : ''
              const out = item.error
                ? item.error.message
                : content.map((c) => ('text' in c && typeof c.text === 'string' ? c.text : '')).filter(Boolean).join('\n') + media
              finish(out, item.status === 'failed')
            }
            return
          }
          case 'web_search':
            begin('WebSearch', { query: item.query, ...openedPage(item) })
            if (phase === 'completed') finish('', false)
            return
          case 'todo_list':
            begin('Todo', { todos: item.items.map((t) => ({ content: t.text, status: t.completed ? 'completed' : 'pending' })) })
            if (phase === 'completed') finish('', false)
            return
          case 'error':
            // A task may ask for another model than the one before it: that is the app's doing, not a problem to report.
            if (phase === 'completed' && !/recorded with model .+ but is resuming with/i.test(item.message)) this.emit({ type: 'notice', level: 'warn', text: item.message })
            return
        }
      }

      // Resolves only if this run was asked to stop and did not within the grace (stopRun).
      const gone = new Promise<null>((resolve) => {
        this.release = () => resolve(null)
      })
      let abandoned = false
      let preparingVideo = false
      try {
        let allowed = !this.offlineCut && allowNativeVideo(this.o, input)
        if (allowed && input.nativeTimeline?.length && videoSourcesCurrent(input.nativeSources, input.nativeTimeline)) {
          preparingVideo = true
          const signal = this.abort.signal
          const timing = await timeline.prepare(input.nativeTimeline, signal, input.nativeClips)
          signal.throwIfAborted()
          if (timing) text = timing + text
          preparingVideo = false
        }
        // A different teammate can receive the offline direction during the local probe,
        // before the first client with video access has even been constructed.
        if (allowed && input.nativeSources) timeline.bind(input.nativeSources)
        if (allowed && (!videoSourcesCurrent(input.nativeSources, input.nativeTimeline) || timeline.changed())) {
          allowed = false
          this.videoCut = 'an approved file changed before review'
          this.emit({ type: 'notice', level: 'warn', text: 'A clip changed before review started. The video connector is off. Attach the current file and approve it again.' })
          text = opening + 'Keep media local. The approved file changed before review. Do not open it or use online media tools.\n\n' + (input.localText ?? input.text)
        }
        if (this.offlineCut) {
          allowed = false
          text = opening + 'Media approval was withdrawn. Keep all clips local and do not use online media tools.\n\n' +
            (input.localText ?? input.text)
        }
        const payload: Input = input.images?.length
          ? [{ type: 'text', text }, ...input.images.map((p) => ({ type: 'local_image' as const, path: p }))]
          : text
        if (allowed !== this.nativeVideo) {
          // Config belongs to the SDK client. Resume the same conversation under the new policy.
          this.thread = this.makeThread(allowed)
          this.nativeVideo = allowed
        }
        const fresh = codexFresh(this.o.executable, this.o.configDir)
        if (fresh) await Promise.race([fresh, gone])
        const run = await Promise.race([this.thread.runStreamed(payload, { signal: this.abort.signal }), gone])
        const events = run ? stepsOf(run.events) : null
        if (!events) abandoned = true
        let drained = false
        while (events) {
          const next = await Promise.race([events.next(), gone])
          if (!next) {
            // Left behind, not awaited: whatever it still says is never read.
            abandoned = true
            void Promise.resolve().then(() => events.return?.(undefined)).catch(() => {})
            break
          }
          if (next.done) {
            drained = true
            break
          }
          const ev = next.value
          // A stream may deliver a final answer despite being told to stop. Drop
          // it if the source changed after the last observable media event.
          if (this.nativeVideo && (ev.type === 'turn.completed' || ev.type === 'turn.started') && timeline.changed()) {
            this.cutVideo('the approved file changed or could not be verified during review')
            last = ''
            break
          }
          if (ev.type === 'thread.started') {
            this.threadId = ev.thread_id
            this.emit({ type: 'session', sessionId: ev.thread_id, model: this.o.model || this.o.defaultModel || undefined })
          } else if (ev.type === 'turn.started') {
            this.emit({ type: 'progress', kind: 'accepted' })
            for (const ref of carried.splice(0)) this.emit({ type: 'steered', ref })
          } else if (ev.type === 'item.started') onItem('started', ev.item)
          else if (ev.type === 'item.updated') onItem('updated', ev.item)
          else if (ev.type === 'item.completed') onItem('completed', ev.item)
          else if (ev.type === 'turn.failed') {
            error = ev.error.message
            ended = true
            break
          } else if (ev.type === 'error') {
            error = ev.message
          } else if (ev.type === 'turn.completed') {
            ended = true
            complete = true
            tokens = ev.usage?.output_tokens || undefined
            // Codex gives the conversation's running total here, not the turn's own (its numbers only ever grow
            // from turn to turn, and match total_token_usage in its session file): the latest one is kept, and the
            // session works out the turn's share (usageRunning below).
            usage = codexUsage(ev.usage)
            // The process can linger after the turn (it does after image
            // generation), so the event is the signal, not the exit.
            break
          }
        }
        // Leaving the stream early lets the SDK clean up its process, as a for-await break would (not awaited: it may be the stuck part).
        if (events && !drained && !abandoned) void Promise.resolve().then(() => events.return?.(undefined)).catch(() => {})
      } catch (e) {
        if (!this.interrupted && !this.steering) error = (e as Error).message
      } finally {
        clearTimeout(this.graceTimer)
        this.graceTimer = undefined
        this.release = null
        try {
          this.abort?.abort()
        } catch {
          /* nothing left to stop */
        }
        this.abort = null
      }
      if (this.disposed) return
      if (abandoned) {
        // The SDK did not let go when asked. A fresh client carries the conversation on; the old one is not listened to again.
        // Native video stays off after an offline cut, even for the replacement client.
        if (this.offlineCut) this.nativeVideo = false
        this.thread = this.makeThread(this.nativeVideo)
        if (!this.interrupted) this.emit({ type: 'notice', level: 'warn', text: `The run did not stop within ${Math.round(CodexRuntime.abortGraceMs / 1000)} seconds of being asked, so the app carried on without waiting for it.` })
      }
      // Stopped to take in what the person just said, or to put native video away: the same conversation carries on at once.
      const more = this.steerQueue.splice(0)
      const cutNow = !!this.videoCut && !cutTold && !(ended && !error)
      if ((!more.length && !cutNow) || this.interrupted || (error && !this.steering)) break
      for (const id of open) this.emit({ type: 'tool-end', id, output: more.length ? 'Stopped here to read your new message.' : 'Stopped here: native video review was paused.', isError: false })
      open.clear()
      taskReport?.reset()
      error = undefined
      ended = false
      this.steering = false
      this.abort = new AbortController()
      carried.push(...more.flatMap((m) => m.ref || []))
      if (complete && last && more.length && more.every((m) => m.origin.kind === 'peer')) {
        said.push(last)
        last = ''
      }
      complete = false
      // The approval this turn started with stays for its own work when the person adds words; a cut ends it for the turn.
      const approvedTurns = [input, ...more].filter(m => allowNativeVideo(this.o, m))
      const keep = !this.offlineCut && !this.videoCut && approvedTurns.length > 0
      const nativeSources = keep && approvedTurns.every(m => m.nativeSources?.length)
        ? approvedTurns.flatMap(m => m.nativeSources || []) : undefined
      const words = more.length ? [`${more.map((m) => m.text).join('\n\n')}\n\n(${more.every((m) => m.origin.kind === 'peer') ? 'This reached you' : 'The person sent this'} while you were working, so your last step was stopped to let you read it. Carry on from where you were, taking it into account.)`] : []
      let cutNotice = ''
      if (this.videoCut && !cutTold) {
        cutTold = true
        cutNotice = `(Ensemble: native video review is off for the rest of this reply because ${this.videoCut}. Do not call video_view or get_metadata again now. Answer from the frames and sound you already received, and list the clips and times you did not inspect so the person can ask again later.)`
        if (timeline.changed()) cutNotice = '(Ensemble: the approved file changed or could not be verified. Discard prior media observations. Do not open the media again, use online media tools or claim coverage. Ask for a new selection and approval.)'
        words.push(cutNotice)
      }
      // If steered before runStreamed, the SDK has never seen this prompt or its images.
      // Include them exactly once. As soon as the SDK starts, resume normally instead.
      if (preparingVideo) words.unshift(this.offlineCut ? opening + (input.localText ?? input.text) : text)
      input = {
        nativeVideoFor: keep ? this.o.account.id : undefined,
        nativeSources,
        localText: [preparingVideo ? opening + (input.localText ?? input.text) : '', ...more.map(m => m.localText ?? m.text), cutNotice].filter(Boolean).join('\n\n'),
        nativeTimeline: this.offlineCut ? [] : more.filter(m => allowNativeVideo(this.o, m)).flatMap(m => m.nativeTimeline || []),
        nativeClips: this.offlineCut ? [] : more.filter(m => allowNativeVideo(this.o, m)).flatMap(m => m.nativeClips || []),
        text: words.join('\n\n'),
        images: [...(preparingVideo ? input.images || [] : []), ...more.flatMap((m) => m.images || [])],
        origin: { kind: 'human' },
      }
    }
    if (this.disposed) return

    for (const id of open) this.emit({ type: 'tool-end', id, output: '', isError: false })
    for (const p of this.newImages(started)) this.emit({ type: 'image', path: p })
    this.timeline = null
    const receipt = timeline.receipt(this.interrupted ? 'stopped' : error ? 'error' : this.videoCut ? 'paused' : 'done', this.videoCut)
    if (receipt) this.emit({ type: 'notice', ...receipt })

    const limit = !!error && (/usage limit|rate limit|quota|too many requests/i.test(error) || isLimitText(error))
    const auth = isChatgptSignInText(error)
    const answer = [...said, last].filter(Boolean).join('\n\n')
    this.emit({
      type: 'turn-end',
      requestedEffort: this.o.effort || undefined,
      status: this.interrupted ? 'interrupted' : error || !ended ? 'error' : 'done',
      resultText: taskReport?.result(answer, ended && !error && !this.interrupted) ?? answer,
      durationMs: Date.now() - started,
      steps,
      tokens,
      usage,
      usageRunning: usage ? true : undefined,
      reason: error ? (limit ? 'limit' : auth ? 'auth' : 'other') : undefined,
      error: this.interrupted ? undefined : error || (!ended ? 'The agent stopped before finishing.' : undefined),
    })
  }

  /** Images the built-in generator saved during this turn. */
  private newImages(since: number): string[] {
    return generatedImages(this.o.configDir, this.threadId, since)
  }

  revokeMedia(why: string): void {
    if (!this.abort) return
    this.offlineCut = true
    this.cutVideo(why)
  }

  steer(input: TurnInput): boolean {
    if (this.disposed || !this.abort || this.interrupted) return false
    this.steerQueue.push(input)
    // A ChatGPT run takes no input once started: stop it where it is (a command or search is cut
    // short; files already written stay written) and carry on with the new words.
    if (!this.steering) {
      this.steering = true
      this.stopRun()
    }
    return true
  }

  async interrupt(): Promise<void> {
    if (!this.abort) return
    this.interrupted = true
    // What was steered in and not yet read goes with the stopped work.
    this.steerQueue = []
    this.stopRun()
  }

  reviewCheckpoint() {
    return this.timeline?.liveSnapshot()
  }

  async setPermission(level: PermissionLevel): Promise<void> {
    this.level = level
    this.o.permission = level
    if (!this.abort) {
      this.thread = this.makeThread()
      this.nativeVideo = false
    }
  }

  dispose(): void {
    // A review under way keeps its checkpoint: told once, before anything else of this run stops being heard.
    const left = this.timeline
    this.timeline = null
    const receipt = left?.receipt(this.interrupted ? 'stopped' : 'closed', this.videoCut)
    if (receipt && !this.disposed) this.o.host.emit({ type: 'notice', ...receipt })
    this.disposed = true
    try {
      this.abort?.abort()
    } catch {
      /* nothing running */
    }
    // A run still waiting on an SDK that ignored its abort is let go at once.
    clearTimeout(this.graceTimer)
    this.graceTimer = undefined
    this.release?.()
  }
}

/**
 * One answer from a ChatGPT account that knows nothing of any chat: a check, a rewrite, a title.
 * It runs the account's program directly for one turn: read-only, on no settings but the app's
 * own (so none of the user's connectors are started for it), and leaving no session behind in
 * the account's history. This is what lets a team with no Claude account have a fresh checker,
 * titles and the improver.
 */
export async function askCodexOnce(o: {
  configDir: string | null
  cwd: string
  executable?: string | null
  system: string
  prompt: string
  model?: string
  effort?: 'low' | 'medium' | 'high'
  timeoutMs?: number
  signal?: AbortSignal
}): Promise<string> {
  const from = Date.now()
  const fresh = codexFresh(o.executable, o.configDir)
  if (fresh) {
    const stop = AbortSignal.any([...(o.signal ? [o.signal] : []), ...(o.timeoutMs ? [AbortSignal.timeout(o.timeoutMs)] : [])])
    await Promise.race([fresh, new Promise((r) => (stop.aborted ? r(null) : stop.addEventListener('abort', r, { once: true })))])
  }
  return new Promise((resolve, reject) => {
    if (o.signal?.aborted) return reject(new Error('Cancelled.'))
    if (o.timeoutMs && Date.now() - from >= o.timeoutMs) return reject(new Error('Timed out.'))
    if (!o.executable) return reject(new Error('The ChatGPT runtime was not found.'))
    const args = ['exec', '--ephemeral', '--ignore-user-config', '--skip-git-repo-check', '--json', '-s', 'read-only', '-c', `model_reasoning_effort=${o.effort || 'low'}`, '-c', 'features.sleep_tool=false']
    if (o.model) args.push('-m', o.model)
    // The message itself comes in on standard input, so its length is never a problem.
    args.push('-')
    const child = spawn(o.executable, args, { cwd: o.cwd, env: codexEnv(o.configDir), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let error: string | undefined
    let settled = false
    let buffer = ''
    let stderr = ''
    const finish = (fail?: Error): void => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      o.signal?.removeEventListener('abort', onAbort)
      // The process can linger after its turn; this ends it, but not while it may be renewing the sign-in.
      const end = (): void => {
        try {
          child.kill()
        } catch {
          /* already gone */
        }
      }
      const ms = codexLeave(o.configDir)
      if (ms) child.once('exit', clearTimeout.bind(null, setTimeout(end, ms)))
      else end()
      if (fail) reject(fail)
      // An error is thrown, never passed off as the answer.
      else if (!out.trim()) reject(new Error(error || stderr.trim().split('\n').pop() || 'No answer came back.'))
      else resolve(out.trim())
    }
    const onAbort = (): void => finish(new Error('Cancelled.'))
    o.signal?.addEventListener('abort', onAbort)
    const timer = o.timeoutMs ? setTimeout(() => finish(new Error('Timed out.')), Math.max(0, o.timeoutMs - (Date.now() - from))) : null
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk
      let nl: number
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim()
        buffer = buffer.slice(nl + 1)
        if (!line.startsWith('{')) continue
        try {
          const ev = JSON.parse(line) as { type?: string; item?: { type?: string; text?: string }; error?: { message?: string }; message?: string }
          if (ev.type === 'item.completed' && ev.item?.type === 'agent_message' && typeof ev.item.text === 'string') out = ev.item.text
          else if (ev.type === 'turn.failed') {
            error = ev.error?.message || 'The reply failed.'
            finish()
          } else if (ev.type === 'error') error = ev.message
          else if (ev.type === 'turn.completed') finish()
        } catch {
          /* not an event line */
        }
      }
    })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      if (stderr.length < 4000) stderr += chunk
    })
    child.on('error', (e) => finish(e))
    child.on('close', () => finish())
    const text = `<instructions>\n${o.system}\n\nAnswer from what is written in this message alone, in one reply. Do not run commands, read files or search: there is nothing to look at.\n</instructions>\n\n${o.prompt}`
    child.stdin.on('error', () => undefined)
    child.stdin.end(text, 'utf8')
  })
}

export function codexLoginStatus(executable: string, configDir: string | null): Promise<{ signedIn: boolean; method?: string; /** It gave no answer that can be read (it timed out, or printed something else): not the same as signed out. */ unread?: boolean }> {
  return new Promise((resolve) => {
    execFile(executable, ['login', 'status'], { env: codexEnv(configDir), windowsHide: true, timeout: 15000 }, (_err, stdout, stderr) => {
      const out = `${stdout}\n${stderr}`
      const m = /Logged in using (.+)/i.exec(out)
      resolve(m ? { signedIn: true, method: m[1].trim() } : /not logged in/i.test(out) ? { signedIn: false } : { signedIn: false, unread: true })
    })
  })
}

/**
 * A Codex turn's tokens by kind, added to `prev` when one turn was steered into several runs.
 * OpenAI counts cached input inside input_tokens, so fresh input is what is left after the cached
 * reads and writes are taken out. Codex reports no cost, so `usd` stays absent (unpriced).
 */
export function codexUsage(u: { input_tokens?: number; cached_input_tokens?: number; cache_write_input_tokens?: number; output_tokens?: number; reasoning_output_tokens?: number } | undefined | null, prev?: TurnUsage): TurnUsage | undefined {
  if (!u) return prev
  const cacheRead = u.cached_input_tokens || 0
  const cacheWrite = u.cache_write_input_tokens || 0
  const input = Math.max(0, (u.input_tokens || 0) - cacheRead - cacheWrite)
  const output = u.output_tokens || 0
  if (!input && !cacheRead && !cacheWrite && !output) return prev
  // Reasoning is a part of the output (OpenAI counts it inside output_tokens); kept so the spend page can show it.
  const reasoning = Math.min(u.reasoning_output_tokens || 0, output) + (prev?.reasoning || 0)
  return { input: input + (prev?.input || 0), cacheWrite: cacheWrite + (prev?.cacheWrite || 0), cacheRead: cacheRead + (prev?.cacheRead || 0), output: output + (prev?.output || 0), ...(reasoning > 0 ? { reasoning } : {}) }
}
