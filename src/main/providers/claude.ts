import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { inside } from '@shared/guard'
import { isLimitNotice, isLimitText } from '@shared/limits'
import type { McpServerConfig, ModelInfo, Options, PermissionMode, Query, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { claudeSdk } from '../lazy'
import type { AccountUsage, CommandInfo, ModelOption, PermissionLevel, QuestionSpec, RewindPreview, UsageWindow } from '@shared/types'
import type { TurnUsage } from '@shared/usage'
import { AsyncQueue, cleanEnv, clip, mimeOf, uid } from '../util'
import { NO_QUESTION_WORDS } from '@shared/fullaccess'
import { claudePays, type Pays } from '@shared/billing'
import { nativeSocial } from '../connectors'
import { PartialInput } from '@shared/partial-input'
import { PageWriting } from '@shared/page-writing'
import { holdBack } from '../storage/hold'
import { withTemp } from '../storage/temp'
import { CommandOutput, tempRoots } from './claude-output'
import { textOf } from '../tool-text'
import { cleanHook, restOwnNotes, saverHooks } from '../saver/claude-hooks'
import { StepMeter } from '../saver/meter'
import { toolContent, type AgentRuntime, type RuntimeEvent, type RuntimeHost, type RuntimeOptions, type TeamTool, type TurnInput } from './types'

const MODE: Record<PermissionLevel, PermissionMode> = {
  ask: 'default',
  edits: 'acceptEdits',
  auto: 'auto',
  full: 'bypassPermissions',
}

/**
 * Claude Code's own helpers, team, timers and review list. Ensemble has all of these where the person can see and stop
 * them (spawn_agent, message, loop, goal), and what these made was on no screen: with both, an agent had two sets of rules
 * for one thing. The reader of web pages stays (Agent with web-fetch): it stands in for a tool some accounts do not have.
 */
const OWN_TEAM = ['Workflow', 'ListAgents', 'SendMessage', 'TeamCreate', 'TeamDelete', 'ScheduleWakeup', 'CronCreate', 'CronDelete', 'CronList', 'ReportFindings', 'ShareOnboardingGuide',
  ...['claude', 'general-purpose', 'Explore', 'Plan', 'fork', 'statusline-setup'].map((n) => `Agent(${n})`)]

export function claudeEnv(configDir: string | null): Record<string, string> {
  return cleanEnv({
    CLAUDE_CONFIG_DIR: configDir ?? undefined,
    CLAUDE_AGENT_SDK_CLIENT_APP: 'ensemble/3.4.3',
    CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING: '1',
  })
}

/**
 * With a model picked by hand, the helpers Claude starts on its own (searching, reading web pages) run on the
 * agent's model too, never on a smaller one of Claude's choosing. Forced, because the built-in search helpers
 * ignore the plain variable: https://code.claude.com/docs/en/sub-agents#run-every-subagent-on-one-model
 */
export function helperModelEnv(picked: string | null | undefined, running: string | null | undefined): Record<string, string> {
  const model = picked ? running || picked : ''
  return model && model !== 'default' ? { CLAUDE_CODE_SUBAGENT_MODEL: model, CLAUDE_CODE_SUBAGENT_MODEL_FORCE: '1' } : {}
}

/** How much of each skill's description an agent begins with (characters). Claude Code's own limit is 1536. */
const SKILL_LINE = 100

/**
 * Skills that come with Claude Code and that an agent here has no use for by itself: its own settings, timers and plugins,
 * and reviews the app has buttons for. In 490 recorded conversations hardly one was ever opened by an agent, and their list
 * is written anew in every chat. The person can still type them.
 */
const TYPED_ONLY = Object.fromEntries(['update-config', 'keybindings-help', 'fewer-permission-prompts', 'loop', 'schedule', 'plugin-authoring', 'workflow-authoring', 'claude-approvals', 'eval-builder', 'init', 'run', 'code-review', 'simplify', 'security-review'].map((n) => [n, 'user-invocable-only' as const]))

/** Tools that change files, which is what makes a turn worth an undo point. */
const EDITING = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
/** Commands, whose output the live view follows while they run. */
const SHELLS = new Set(['Bash', 'PowerShell'])
/** What a step's input says so far is worked out at most this often. */
const WRITING_MS = 90
/** How long the reply's own result may take to arrive after a result that was not its own (the first words of a long reply can take a while). */
const STRAY_WAIT_MS = 90_000

// Commands that only make sense inside Claude Code's own terminal window.
const HIDDEN_COMMANDS = new Set(
  'login logout exit quit clear config theme vim terminal-setup ide doctor upgrade resume model effort permissions help status statusline install-github-app mobile desktop chrome bug feedback release-notes privacy-settings extra-usage rename export copy add-dir agents hooks mcp plugin memory output-style sandbox tasks todos rewind fast keybindings stickers passes think-back usage cost stats color btw voice remote-control teleport tag fork plan schedule loop workflows artifacts heapdump workflow-launch-exec design-consent design-revoke design-sync reload-plugins reload-skills auto-mode-setup autocompact usage-credits team-onboarding list-agents run-skill-generator import focus advisor update-config fewer-permission-prompts plugin-authoring workflow-authoring skill-doctor'.split(
    ' ',
  ),
)

/** A turn's tokens by kind from the SDK's per-turn usage, or undefined when it reported none. */
export function claudeUsage(
  u:
    | {
        input_tokens?: number | null
        cache_creation_input_tokens?: number | null
        cache_read_input_tokens?: number | null
        output_tokens?: number | null
        cache_creation?: { ephemeral_1h_input_tokens?: number | null } | null
        output_tokens_details?: { thinking_tokens?: number | null } | null
      }
    | undefined
    | null,
): TurnUsage | undefined {
  if (!u) return undefined
  const usage: TurnUsage = { input: u.input_tokens || 0, cacheWrite: u.cache_creation_input_tokens || 0, cacheRead: u.cache_read_input_tokens || 0, output: u.output_tokens || 0 }
  // How much of the cache write was for the long time (it costs more), and how much of the output was thinking, when the program says.
  const long = Math.min(u.cache_creation?.ephemeral_1h_input_tokens || 0, usage.cacheWrite)
  if (long > 0) usage.cacheWrite1h = long
  const thinking = Math.min(u.output_tokens_details?.thinking_tokens || 0, usage.output)
  if (thinking > 0) usage.reasoning = thinking
  return usage.input || usage.cacheWrite || usage.cacheRead || usage.output ? usage : undefined
}

function teamServer(tools: TeamTool[]) {
  const { createSdkMcpServer, tool } = claudeSdk()
  return createSdkMcpServer({
    name: 'team',
    version: '1.0.0',
    tools: tools.map((t) =>
      tool(
        t.name,
        t.description,
        t.schema,
        async (args, extra) => {
          try {
            const signal = (extra as { signal?: unknown } | undefined)?.signal
            const out = await t.run(args as Record<string, unknown>, signal instanceof AbortSignal ? signal : undefined)
            // Claude takes no sound (no audio content block in the Messages API): say so rather than send what it would drop.
            if (typeof out !== 'string' && out.audio?.length) return toolContent({ ...out, audio: undefined, text: `${out.text}

(${out.audio.length} sound clip${out.audio.length === 1 ? ' was' : 's were'} not sent: Claude does not take sound. Do not describe how it sounds.)` })
            return toolContent(out)
          } catch (e) {
            return { content: [{ type: 'text' as const, text: `Failed: ${(e as Error).message}` }], isError: true }
          }
        },
        { alwaysLoad: !t.rare },
      ),
    ),
  })
}

type Windows = Record<string, { utilization?: number | null; resetsAt?: number | null; status?: UsageWindow['status'] } | undefined>

/** Rate-limit events carry fractions and epoch seconds. */
function usageFromEvent(info: Record<string, unknown>): Omit<AccountUsage, 'accountId' | 'updatedAt'> | null {
  const out: Omit<AccountUsage, 'accountId' | 'updatedAt'> = {}
  const win = (w: Windows[string]): UsageWindow | undefined =>
    w && typeof w.utilization === 'number'
      ? { utilization: Math.min(1, Math.max(0, w.utilization)), resetsAt: w.resetsAt ? w.resetsAt * 1000 : null, status: w.status }
      : undefined
  const unified = info.unifiedWindows as Windows | undefined
  if (unified) {
    out.session = win(unified.five_hour)
    out.weekly = win(unified.seven_day)
  } else if (typeof info.utilization === 'number') {
    const w = win({
      utilization: info.utilization as number,
      resetsAt: info.resetsAt as number | undefined,
      status: info.status as UsageWindow['status'],
    })
    if (info.rateLimitType === 'five_hour') out.session = w
    else if (info.rateLimitType === 'seven_day') out.weekly = w
  }
  return out.session || out.weekly ? out : null
}

function resultText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const b of content as Record<string, unknown>[]) {
    if (b.type === 'text' && typeof b.text === 'string') parts.push(b.text)
    else if (b.type === 'image') parts.push('[picture]')
  }
  return parts.join('\n')
}

/** Tools that run commands. An unattended run has them only inside the program's own sandbox. */
export const CLAUDE_SHELL_TOOLS = ['Bash', 'PowerShell', 'BashOutput', 'KillShell', 'KillBash', 'Monitor']

/**
 * Buffer and Meta Ads servers set up in the account's own Claude Code load by themselves beside
 * the team's (only a JSON-only run is strict). Their tools would change a social account with no
 * review card, and with no prompt at all at Full access, so the whole server is taken away by name.
 * Names are spelled as the program spells them in tool names.
 */
export function claudeSocialBlocks(o: Pick<RuntimeOptions, 'configDir' | 'cwd'>): string[] {
  const names = nativeSocial({ provider: 'claude', configDir: o.configDir }, o.cwd).map((n) => n.replace(/[^a-zA-Z0-9_-]/g, '_'))
  return [...new Set(names)].filter((n) => n && n !== 'team').map((n) => `mcp__${n}`)
}

/**
 * The settings of a run nobody is watching (src/main/guard.ts). Nothing here is left to the model:
 *  - `dontAsk`: whatever is not approved beforehand is refused, and nobody is asked.
 *  - Nothing is approved beforehand by a list. Every tool call goes to the guard through a
 *    pre-tool hook, which runs before any rule; if the hook fails, the call is blocked.
 *  - No shell, unless the program can keep commands in its sandbox (macOS, Linux, WSL2; there is
 *    none on native Windows), and then commands that cannot be sandboxed do not run at all.
 *  - Asking the user a question is not offered: there is nobody to answer.
 */
export function guarded(options: Options, gate: NonNullable<RuntimeOptions['guard']>): void {
  options.permissionMode = 'dontAsk'
  options.allowDangerouslySkipPermissions = false
  options.allowedTools = []
  options.disallowedTools = ['AskUserQuestion', ...(gate.shell ? [] : CLAUDE_SHELL_TOOLS)]
  if (gate.shell) {
    options.sandbox = { enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false, autoAllowBashIfSandboxed: false, ...(gate.network ? {} : { network: { allowedDomains: [], strictAllowlist: true } }) }
  }
  options.hooks = {
    ...options.hooks,
    PreToolUse: [
      {
        onFailure: 'block',
        hooks: [
          async (input) => {
            if (input.hook_event_name !== 'PreToolUse') return {}
            // The team's own tools are checked where they run (the same check, for every provider).
            const r = input.tool_name.startsWith('mcp__team__') ? { allow: true } : await gate.check(input.tool_name, input.tool_input)
            return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: r.allow ? 'allow' : 'deny', permissionDecisionReason: r.allow ? 'Allowed by the rules for unattended runs.' : r.message || 'Not allowed in a run nobody is watching.' } }
          },
        ],
      },
    ],
  }
}

/**
 * A foreground command that usually takes longer than the call will wait (Claude Code: 2 minutes unless the
 * agent sets `timeout`, 10 at most) is refused once, with the reason, before it runs. The host decides which.
 */
export function warnSlow(options: Options, slow: NonNullable<RuntimeHost['slowCommand']>, env: Record<string, string | undefined> = {}): void {
  const standard = Number(env.BASH_DEFAULT_TIMEOUT_MS) || 120_000
  const most = Math.max(Number(env.BASH_MAX_TIMEOUT_MS) || 600_000, standard)
  options.hooks = {
    ...options.hooks,
    PreToolUse: [
      ...(options.hooks?.PreToolUse || []),
      {
        matcher: 'Bash|PowerShell',
        hooks: [
          async (input) => {
            if (input.hook_event_name !== 'PreToolUse') return {}
            const i = (input.tool_input || {}) as { command?: unknown; timeout?: unknown; run_in_background?: unknown }
            if (typeof i.command !== 'string' || i.run_in_background) return {}
            const words = slow(i.command, Math.min(Number(i.timeout) || standard, most))
            return words ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: words } } : {}
          },
        ],
      },
    ],
  }
}

/**
 * Each command, file change and connector's tool is put to the app before it runs, in every mode (RuntimeHost.before).
 * The person may be asked, so it has time; if the asking itself fails, the step is not taken.
 */
export function askFirst(options: Options, before: NonNullable<RuntimeHost['before']>, cwd: string): void {
  options.hooks = {
    ...options.hooks,
    PreToolUse: [
      ...(options.hooks?.PreToolUse || []),
      {
        matcher: 'Bash|PowerShell|Edit|MultiEdit|Write|NotebookEdit|mcp__.*',
        timeout: 6 * 3600,
        onFailure: 'block',
        hooks: [
          async (input, _id, { signal }) => {
            if (input.hook_event_name !== 'PreToolUse' || input.tool_name.startsWith('mcp__team__')) return {}
            const r = await before({ tool: input.tool_name, input: input.tool_input, cwd: input.cwd || cwd, ...(input.tool_name === 'Bash' ? { shell: 'sh' } : input.tool_name === 'PowerShell' ? { shell: 'ps' } : {}), signal })
            if (!r) return {}
            // The person has just said yes to exactly this step: the program does not ask them a second time.
            const say = r.no !== undefined ? { permissionDecision: 'deny' as const, permissionDecisionReason: r.no } : r.asked ? { permissionDecision: 'allow' as const, permissionDecisionReason: 'The person allowed this step.' } : {}
            return { hookSpecificOutput: { hookEventName: 'PreToolUse', ...say, ...(r.tell ? { additionalContext: r.tell } : {}) } }
          },
        ],
      },
    ],
  }
}

/**
 * After its steps it hears what the app knows about them (src/main/after-step.ts): once for all steps it took at the
 * same time, so a file changed three times in one go is looked at after the third. The answers stay as they are.
 */
export function tellAfter(options: Options, after: NonNullable<RuntimeHost['after']>, cwd: string): void {
  // One that was turned away before it ran is in neither, and nothing happened.
  const ran = new Map<string, boolean>()
  options.hooks = {
    ...options.hooks,
    PostToolUse: [
      ...(options.hooks?.PostToolUse || []),
      { matcher: OWN_STEPS, timeout: 5, hooks: [async (input) => { if (input.hook_event_name === 'PostToolUse') ran.set(input.tool_use_id, false); return {} }] },
    ],
    PostToolUseFailure: [
      ...(options.hooks?.PostToolUseFailure || []),
      { matcher: OWN_STEPS, timeout: 5, hooks: [async (input) => { if (input.hook_event_name === 'PostToolUseFailure') ran.set(input.tool_use_id, true); return {} }] },
    ],
    PostToolBatch: [
      ...(options.hooks?.PostToolBatch || []),
      {
        timeout: 5,
        hooks: [
          async (input, _id, { signal }) => {
            if (input.hook_event_name !== 'PostToolBatch') return {}
            const calls = input.tool_calls.filter((c) => ran.has(c.tool_use_id))
              .map((c) => ({ tool: c.tool_name, input: c.tool_input, output: textOf(c.tool_response), failed: ran.get(c.tool_use_id), cwd: input.cwd || cwd }))
            ran.clear()
            const words = calls.length ? await after(calls, signal).catch(() => '') : ''
            return words ? { hookSpecificOutput: { hookEventName: 'PostToolBatch', additionalContext: words } } : {}
          },
        ],
      },
    ],
  }
}
const OWN_STEPS = 'Bash|PowerShell|Edit|MultiEdit|Write|NotebookEdit'

/** What a question on the side may use of the program's own tools. */
const SIDE_READS = new Set(['Read', 'Grep', 'Glob', 'LS', 'NotebookRead', 'ToolSearch'])
const SIDE_WEB = new Set(['WebSearch', 'WebFetch'])

/**
 * A question on the side (src/main/side.ts). The tools stay listed as the conversation knows them, so what it has read
 * is not read again at full price; every one that is not a reading one is refused before it runs, whatever the
 * account's own rules allow. If the refusal itself fails, the call is blocked. Nothing is written to the account's history.
 */
export function sideOnly(options: Options, side: NonNullable<RuntimeOptions['side']>): void {
  const reads = (tool: string, input: unknown): boolean => (SIDE_READS.has(tool) && (!side.within || staysIn(side.within, input, options.cwd))) || (side.web && SIDE_WEB.has(tool)) || (tool.startsWith('mcp__team__') && side.tools.has(tool.slice(11)))
  options.permissionMode = 'default'
  options.allowDangerouslySkipPermissions = false
  options.persistSession = false
  options.enableFileCheckpointing = false
  options.canUseTool = async (tool, input) => (reads(tool, input) ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: SIDE_REFUSED })
  options.hooks = {
    ...options.hooks,
    PreToolUse: [
      {
        onFailure: 'block',
        hooks: [
          async (input) => {
            if (input.hook_event_name !== 'PreToolUse') return {}
            const ok = reads(input.tool_name, input.tool_input)
            return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: ok ? 'allow' : 'deny', permissionDecisionReason: ok ? 'Reading is allowed.' : SIDE_REFUSED } }
          },
        ],
      },
    ],
  }
}
/** Every place a reading tool is pointed at lies in one of these folders, links followed. */
function staysIn(folders: string[], input: unknown, cwd = process.cwd()): boolean {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  // What is not there (yet) lies where the nearest folder that is there truly lies: the project itself may be reached through a link.
  const real = (p: string): string => {
    for (let at = p, rest = ''; ; ) {
      try { return path.join(fs.realpathSync.native(at), rest) } catch { /* not there */ }
      const up = path.dirname(at)
      if (up === at) return p
      rest = path.join(path.basename(at), rest)
      at = up
    }
  }
  const win = process.platform === 'win32'
  // The program reads ~ as the home folder.
  if ([i.file_path, i.notebook_path, i.path].some((p) => typeof p === 'string' && p.trim().startsWith('~'))) return false
  const base = typeof i.path === 'string' && i.path ? path.resolve(cwd, i.path) : cwd
  const places = [i.file_path, i.notebook_path, i.path].filter((x): x is string => typeof x === 'string' && !!x).map((p) => path.resolve(cwd, p))
  // A pattern can lead out of the folder as well: what comes before its first wildcard counts.
  for (const g of [i.pattern, i.glob]) if (typeof g === 'string' && (path.isAbsolute(g) || /^~|(^|[\\/{,])\.\.([\\/]|$)/.test(g))) {
    if (!path.isAbsolute(g) || g.includes('..')) return false
    places.push(path.resolve(base, g.split(/[*?{[]/)[0]))
  }
  return places.every((p) => folders.some((f) => inside(real(p), real(path.resolve(f)), cwd, win)))
}
const SIDE_REFUSED = 'Not done: this is a question on the side, where nothing is changed, run or handed out. Answer the question.'

export class ClaudeRuntime implements AgentRuntime {
  static effortWaitMs = 1500
  static steerWaitMs = 20_000
  /** The lighter effort the running program was last given, or null at its own. */
  private lighter: string | null = null
  /** A message waits for that change, so nothing may go to the program ahead of it. */
  private held = false
  private q: Query | null = null
  private input = new AsyncQueue<SDKUserMessage>()
  private disposed = false
  private interrupted = false
  private turnStart = 0
  private inTurn = false
  private lastError: string | null = null
  /** The program said this account is past its plan's allowance and on extra usage. */
  private extra = false
  private pendingText: string[] = []
  private pendingThinking: string[] = []
  private blocks = new Map<number, { id: string; kind: 'text' | 'thinking' }>()
  private seenTools = new Set<string>()
  /** Steps that look into a text kept outside the conversation. */
  private looks = new Set<string>()
  /** Steps the model is writing right now, by their place in its message. */
  private writing = new Map<number, { id: string; input: PartialInput; page: PageWriting; at: number }>()
  private terminal = new CommandOutput(
    () => this.o.resumeId || null,
    (id, text) => this.emit({ type: 'tool-live', id, live: { kind: 'output', text } }),
    () => tempRoots(process.env, this.o.temp),
  )
  private level: PermissionLevel
  /** True once the current turn has touched a file, so there is something to undo. */
  private edited = false
  private turnId: ReturnType<typeof randomUUID> | null = null
  /**
   * Messages steered into the turn under way and not yet taken in. The agent program folds a
   * message sent at priority 'next' into the running turn between its steps, and lists every
   * message a turn has consumed in `user_message_uuids` on its frames; one it did not get to runs
   * as a turn of its own straight after, which the app counts as part of the same turn.
   */
  private steered = new Map<string, { ref?: string; note: boolean }>()
  /** What a reply had said, and used, when words it had not read yet kept it going. */
  private sofar: { text: string; usage?: ReturnType<typeof claudeUsage>; steps: number; tokens: number } | null = null
  /** A steered message the person stopped before it was taken in: its turn is let go unseen. */
  private swallow = 0
  private swallowUntil = 0
  private steerWait: ReturnType<typeof setTimeout> | null = null
  /** The model has produced something in the reply under way. */
  private moved = false
  /** The reply under way is a typed command. */
  private typed = false
  /** A result that was not the reply's own arrived: how long the real one may still take. */
  private strayWait: ReturnType<typeof setTimeout> | null = null
  /** What each step does to the conversation (src/main/saver/meter.ts). */
  private metered?: StepMeter
  private get meter(): StepMeter {
    return (this.metered ??= new StepMeter())
  }

  /**
   * A briefing this conversation has not been told. Claude Code keeps the system prompt a conversation began with until the
   * conversation is compacted, and passes over a different one without a word (Options.systemPrompt, `snapshot`), so a new
   * role or team has to be said. It goes with the next words that reach the model.
   */
  private untold = ''

  /** Its tool servers as they are now: openServices adds to them while it runs. */
  private servers: Record<string, McpServerConfig> = {}

  constructor(private o: RuntimeOptions) {
    this.level = o.permission
    if (o.resumeId && o.briefing && (o.passing || o.briefed === false)) {
      const why = o.passing ? 'For this reply only. After it, the briefing you already have holds again.' : 'Your role or the team has changed. This briefing replaces the one you were given earlier.'
      this.untold = `<team-briefing>\n${why}\n\n${o.briefing}\n</team-briefing>\n\n`
    }
    this.start()
  }

  private emit(ev: RuntimeEvent): void {
    if (!this.disposed) this.o.host.emit(ev)
  }

  private start(): void {
    const { o } = this
    this.servers = { ...((o.connectors || {}) as Record<string, McpServerConfig>), ...(o.tools.length ? { team: teamServer(o.tools) } : {}) }
    const options: Options = {
      cwd: o.cwd,
      env: withTemp({ ...claudeEnv(o.configDir), ...helperModelEnv(o.account.model, o.model) }, o.temp),
      includePartialMessages: true,
      permissionMode: MODE[this.level],
      allowDangerouslySkipPermissions: this.level === 'full',
      // The folder, its notes and its git state come with the first message instead: a system prompt that names them is another one
      // in every folder, and all of it, the briefing included, is then written anew where it could be read again for a fortieth.
      systemPrompt: { type: 'preset', preset: 'claude_code', excludeDynamicSections: true, ...(o.briefing ? { append: o.briefing } : {}) },
      thinking: { type: 'adaptive', display: 'summarized' },
      enableFileCheckpointing: true,
      promptSuggestions: !!o.suggestions,
      additionalDirectories: o.extraDirs?.length ? o.extraDirs : undefined,
      mcpServers: Object.keys(this.servers).length ? this.servers : undefined,
      settingsDelivery: 'argv', // Works with a Claude Code of the person's own choosing too; nothing secret is in them.
      settings: {
        // Every skill keeps its name and what it is for; the rest of its text comes when it is used.
        skillListingMaxDescChars: SKILL_LINE,
        skillOverrides: TYPED_ONLY,
        ...(o.shelved?.cloud ? { disableClaudeAiConnectors: true } : {}),
        ...(o.shelved?.deny.length ? { deniedMcpServers: o.shelved.deny.map((serverName) => ({ serverName })) } : {}),
      },
      // Searching and reading the web only reads, so it never waits on a permission card:
      // without this, the 'ask' and 'edits' levels stop at every search and every new site.
      // `run` is a shell command by another name: the program decides about it as about any step of its own.
      allowedTools: ['WebSearch', 'WebFetch', ...o.tools.filter((t) => t.name !== 'run').map((t) => `mcp__team__${t.name}`)],
      stderr: () => {},
      canUseTool: async (toolName, input, opts) => {
        // Nobody is watching: nothing is asked here. (In that mode the program does not call this at all; this is the backstop.)
        if (o.guard) return { behavior: 'deny', message: 'Nobody is watching this run, so this was not done.' }
        // Full access: nothing waits for the person, a question mid-step included.
        if (toolName === 'AskUserQuestion' && this.level === 'full') return { behavior: 'deny', message: NO_QUESTION_WORDS }
        if (toolName === 'AskUserQuestion') {
          const questions = ((input.questions as QuestionSpec[]) || []).map((q) => ({
            question: q.question,
            header: q.header,
            multiSelect: q.multiSelect,
            options: (q.options || []).map((x) => ({ label: x.label, description: x.description })),
          }))
          const answers = await o.host.askQuestion(questions, opts.signal)
          if (!answers) return { behavior: 'deny', message: 'The user dismissed the question without answering.' }
          return { behavior: 'allow', updatedInput: { ...input, answers } }
        }
        // Shown as the command it is. A yes is for this one only: remembered, it would be a yes to every command.
        const command = toolName === 'mcp__team__run'
        const { decision, note, auto } = await o.host.askPermission({
          toolName: command ? 'Bash' : toolName,
          title: command ? '' : opts.title || '',
          detail: command ? String(input.what || '') : opts.description || opts.decisionReason,
          input: command ? { command: input.command, description: input.what, ...(input.cwd ? { cwd: input.cwd } : {}) } : input,
          canRemember: !command && !!opts.suggestions?.length && !opts.suppressAlwaysAllowRule,
          signal: opts.signal,
        })
        if (decision === 'deny') {
          // Decided at Full access by the second model, not by the user: its words go as they are.
          if (auto) return { behavior: 'deny', message: note || 'Not done: it goes beyond what was asked.' }
          return {
            behavior: 'deny',
            message: note ? `The user declined this action and said: ${note}` : 'The user declined this action.',
            decisionClassification: 'user_reject',
          }
        }
        return {
          behavior: 'allow',
          updatedInput: input,
          updatedPermissions: decision === 'always' && !command ? opts.suggestions : undefined,
          decisionClassification: decision === 'always' ? 'user_permanent' : 'user_temporary',
        }
      },
    }
    if (o.guard) guarded(options, o.guard)
    if (o.side) sideOnly(options, o.side)
    if (!o.guard && !o.side && !o.jsonOnly && o.host.slowCommand) warnSlow(options, o.host.slowCommand, options.env)
    if (!o.guard && !o.side && !o.jsonOnly && o.host.before) askFirst(options, o.host.before, o.cwd)
    if (!o.guard && !o.side && !o.jsonOnly && o.host.after) tellAfter(options, o.host.after, o.cwd)
    if (!o.side && !o.jsonOnly && o.host.untilRoom) holdBack(options, o.host.untilRoom)
    if (!o.guard && !o.side && !o.jsonOnly && o.saver) saverHooks(options, o.saver, this.meter, o.host.clean)
    else if (o.host.clean) cleanHook(options, o.host.clean)
    if (o.ownNotes) restOwnNotes(options)
    if (o.jsonOnly) {
      options.tools = []
      options.allowedTools = []
      options.mcpServers = {}
      options.strictMcpConfig = true
    }
    if (o.tools.length || o.direct) options.disallowedTools = [...(options.disallowedTools || []), ...OWN_TEAM]
    // Full access asks nothing mid-step (canUseTool above refuses it), so the tool only took room.
    if (this.level === 'full' && !o.guard) options.disallowedTools = [...(options.disallowedTools || []), 'AskUserQuestion']
    const social = claudeSocialBlocks(o)
    if (social.length) options.disallowedTools = [...(options.disallowedTools || []), ...social]
    if (o.executable) options.pathToClaudeCodeExecutable = o.executable
    if (o.resumeId) {
      options.resume = o.resumeId
      if (o.forkSession) options.forkSession = true
    }
    if (o.model) options.model = o.model
    if (o.effort) options.effort = o.effort as Options['effort']

    this.q = claudeSdk().query({ prompt: this.input, options })
    void this.consume(this.q)
  }

  /** Its tools and its manual are there from the next step of the same reply; nothing read before is read again. */
  async openServices(more: Record<string, Record<string, unknown>>): Promise<string | null> {
    if (!this.q) return 'the agent is not running'
    this.servers = { ...(more as Record<string, McpServerConfig>), ...this.servers }
    const r = await this.q.setMcpServers(this.servers)
    const bad = Object.keys(more).filter((n) => r.errors[n])
    return bad.length ? bad.map((n) => `${n}: ${r.errors[n]}`).join('; ') : null
  }

  private async consume(q: Query): Promise<void> {
    let error: string | undefined
    try {
      for await (const m of q) this.onMessage(m)
    } catch (e) {
      error = (e as Error).message
    }
    if (this.q !== q) return
    this.q = null
    if (this.inTurn) {
      this.inTurn = false
      this.emit({
        type: 'turn-end',
        status: this.interrupted ? 'interrupted' : 'error',
        resultText: '',
        durationMs: Date.now() - this.turnStart,
        reason: 'other',
        error: error || 'The agent process stopped unexpectedly.',
      })
    }
    this.emit({ type: 'exit', error })
  }

  private onMessage(m: SDKMessage): void {
    // Steered messages a frame says the turn has taken in.
    const took = (m as { user_message_uuids?: string[]; user_message_uuid?: string }).user_message_uuids || [(m as { user_message_uuid?: string }).user_message_uuid]
    for (const u of took) {
      if (u) this.stamps = true
      if (u && u === this.turnId) this.turnSeen = true
      const ref = u && this.steered.get(u)?.ref
      if (u && this.steered.delete(u) && ref) this.emit({ type: 'steered', ref })
    }
    if (this.steerWait && m.type !== 'result') {
      // The turn that carries a steered message has started: it ends with its own result.
      clearTimeout(this.steerWait)
      this.steerWait = null
    }
    // After a Stop, a steered message the program still held runs as a turn nobody asked for:
    // it is stopped as soon as it starts and nothing of it is shown.
    if (this.swallow && !this.inTurn && Date.now() < this.swallowUntil) {
      if (m.type === 'result') this.swallow--
      else if ((m.type === 'stream_event' || m.type === 'assistant') && this.q) void this.q.interrupt().catch(() => {})
      if (m.type !== 'system') return
    }
    this.actsAlone(m)
    // Anything the model itself produces means the reply we are waiting for is under way.
    if (this.inTurn && (m.type === 'stream_event' || m.type === 'assistant')) {
      this.moved = true
      if (this.strayWait) {
        clearTimeout(this.strayWait)
        this.strayWait = null
      }
    }
    switch (m.type) {
      case 'tool_progress':
        if (this.inTurn) this.emit({ type: 'tool-heartbeat', id: m.parent_tool_use_id || m.tool_use_id })
        if (m.task_id) this.terminal.known(m.tool_use_id, m.task_id)
        return
      case 'stream_event': {
        if (m.parent_tool_use_id) return
        const e = m.event
        if (e.type === 'message_start') {
          if (this.inTurn) this.emit({ type: 'progress', kind: 'accepted' })
          this.blocks.clear()
          this.writing.clear()
        } else if (e.type === 'content_block_start') {
          const b = e.content_block as { type: string; id?: string; name?: string }
          if (b.type === 'text') {
            const id = uid('a')
            this.blocks.set(e.index, { id, kind: 'text' })
            this.pendingText.push(id)
            this.emit({ type: 'text-start', id })
          } else if (b.type === 'thinking' || b.type === 'redacted_thinking') {
            const id = uid('r')
            this.blocks.set(e.index, { id, kind: 'thinking' })
            this.pendingThinking.push(id)
            this.emit({ type: 'thinking-start', id })
          } else if (b.id && b.name && /tool_use$/.test(b.type)) {
            this.seenTools.add(b.id)
            if (EDITING.has(b.name)) this.edited = true
            this.emit({ type: 'tool-start', id: b.id, name: b.name })
            const page = new PageWriting()
            this.writing.set(e.index, { id: b.id, input: new PartialInput(b.name, (key, text) => page.hear(key, text)), page, at: 0 })
          }
        } else if (e.type === 'content_block_delta') {
          if (e.delta.type === 'input_json_delta' && e.delta.partial_json) {
            if (this.inTurn) this.emit({ type: 'progress', kind: 'tool' })
            const w = this.writing.get(e.index)
            if (!w) return
            w.input.push(e.delta.partial_json)
            if (Date.now() - w.at >= WRITING_MS) this.wrote(w)
          }
          const blk = this.blocks.get(e.index)
          if (!blk) return
          const d = e.delta as { type: string; text?: string; thinking?: string }
          if (d.type === 'text_delta' && d.text) this.emit({ type: 'text-delta', id: blk.id, text: d.text })
          else if (d.type === 'thinking_delta' && d.thinking) this.emit({ type: 'thinking-delta', id: blk.id, text: d.thinking })
        } else if (e.type === 'content_block_stop') {
          const blk = this.blocks.get(e.index)
          if (blk?.kind === 'thinking') this.emit({ type: 'thinking-end', id: blk.id })
          const w = this.writing.get(e.index)
          if (w) {
            w.page.done()
            this.wrote(w)
          }
          this.writing.delete(e.index)
        }
        return
      }

      case 'assistant': {
        if (m.error) this.lastError = m.error
        const sub = m.parent_tool_use_id
        if (!sub) this.meter.step(m.message as unknown as Parameters<StepMeter['step']>[0])
        for (const b of m.message.content as unknown as Record<string, unknown>[]) {
          if (b.type === 'tool_use' || b.type === 'server_tool_use' || b.type === 'mcp_tool_use') {
            const id = b.id as string
            if (EDITING.has(b.name as string)) this.edited = true
            if (!sub && this.o.saver && JSON.stringify(b.input || '').replace(/\\\\|\\/g, '/').includes(this.o.saver.folder.replace(/\\/g, '/'))) this.looks.add(id)
            if (!this.seenTools.has(id)) {
              this.seenTools.add(id)
              this.emit({ type: 'tool-start', id, name: b.name as string, input: b.input, parentId: sub || undefined })
            } else {
              this.emit({ type: 'tool-input', id, input: b.input })
            }
            // A command of its own, not one that goes on in the background: that one reports back later.
            if (!sub && SHELLS.has(b.name as string) && !(b.input as { run_in_background?: boolean } | undefined)?.run_in_background) this.terminal.start(id)
          } else if (sub) {
            continue
          } else if (b.type === 'text') {
            const text = (b.text as string) || ''
            let id = this.pendingText.shift()
            if (!id) {
              if (!text.trim()) continue
              id = uid('a')
              this.emit({ type: 'text-start', id })
            }
            this.emit({ type: 'text-end', id, text })
          } else if (b.type === 'thinking') {
            const text = (b.thinking as string) || ''
            const id = this.pendingThinking.shift()
            if (id) this.emit({ type: 'thinking-end', id, text })
          }
        }
        return
      }

      case 'user': {
        const content = m.message.content
        if (!Array.isArray(content)) return
        for (const b of content as unknown as Record<string, unknown>[]) {
          if (b.type === 'tool_result' && typeof b.tool_use_id === 'string') {
            this.terminal.end(b.tool_use_id)
            const text = resultText(b.content)
            if (!m.parent_tool_use_id) this.meter.result(text.length)
            if (this.looks.delete(b.tool_use_id)) this.meter.lookedUp(text.length)
            this.emit({
              type: 'tool-end',
              id: b.tool_use_id,
              output: clip(text, 16000),
              isError: b.is_error === true,
            })
          }
        }
        return
      }

      case 'rate_limit_event': {
        const usage = usageFromEvent(m.rate_limit_info as unknown as Record<string, unknown>)
        if (usage) this.emit({ type: 'usage', usage })
        if (m.rate_limit_info.status === 'rejected') this.lastError = 'rate_limit'
        if (typeof m.rate_limit_info.isUsingOverage === 'boolean') this.extra = m.rate_limit_info.isUsingOverage
        return
      }

      case 'result': {
        // The end of what the program did by itself with a helper's report.
        if (this.waking) this.emit({ type: 'background', helpers: this.helpersOpen(), waking: (this.waking = null) })
        if (!this.inTurn) return
        // A steered message the turn did not get to runs next, as part of this same piece of work.
        if (this.steered.size && !this.interrupted) {
          // An answer that was complete when only the app's own words came in still counts: what follows is added to it.
          const said = [...this.steered.values()].every((x) => x.note) && m.subtype === 'success' && !m.is_error ? m.result || '' : ''
          this.sofar = {
            text: [this.sofar?.text, said].filter(Boolean).join('\n\n'),
            usage: sumUsage(this.sofar?.usage, claudeUsage(m.usage as Parameters<typeof claudeUsage>[0])),
            steps: (this.sofar?.steps || 0) + (m.num_turns || 0),
            tokens: (this.sofar?.tokens || 0) + (m.usage?.output_tokens || 0),
          }
          this.awaitSteered()
          return
        }
        // A result with no model step, no text and nothing produced is not the end of the reply we
        // are waiting for: the program reports one for things of its own (a background command
        // reporting in, a session picking up again). Taken as ours, it closed a task with "left no
        // report" while the agent went on working (seen 2026-11-20). The real one is still to come;
        // if nothing follows, the reply ends after a wait rather than hanging.
        // So is the end of what it did by itself with something that ended just before our message reached it: a program that
        // names the messages a reply has read has not named ours yet.
        const other = !!this.ended && !!this.turnId && this.stamps && !this.turnSeen && !this.interrupted && !m.is_error
        this.ended = undefined
        if (other) this.moved = false
        if (other || (!this.moved && !this.typed && !this.interrupted && !m.is_error && m.subtype === 'success' && !(m.num_turns || 0) && !(m.result || '').trim())) {
          if (!this.strayWait) {
            this.strayWait = setTimeout(() => {
              this.strayWait = null
              if (!this.inTurn || this.moved) return
              this.inTurn = false
              this.emit({ type: 'turn-end', status: 'done', resultText: '', durationMs: Date.now() - this.turnStart })
            }, STRAY_WAIT_MS)
          }
          return
        }
        if (this.strayWait) {
          clearTimeout(this.strayWait)
          this.strayWait = null
        }
        this.inTurn = false
        // A limit notice can arrive as an ordinary answer ("You've hit your … limit · resets …"): it is a failure on the limit.
        const noticed = !m.is_error && m.subtype === 'success' && isLimitNotice(m.result || '')
        const failed = m.is_error || m.subtype !== 'success' || noticed
        const text = m.subtype === 'success' ? m.result : (m.errors || []).join('\n')
        const limit = this.lastError === 'rate_limit' || (failed && isLimitText(text))
        const before = this.sofar
        this.sofar = null
        const auth =
          this.lastError === 'authentication_failed' || (failed && /not logged in|please run \/login|authentication|invalid api key/i.test(text))
        this.emit({
          type: 'turn-end',
          status: this.interrupted ? 'interrupted' : failed ? 'error' : 'done',
          resultText: [before?.text, text].filter(Boolean).join('\n\n'),
          durationMs: before ? Date.now() - this.turnStart : m.duration_ms || Date.now() - this.turnStart,
          steps: (before?.steps || 0) + m.num_turns,
          tokens: (before?.tokens || 0) + (m.usage?.output_tokens || 0) || undefined,
          // The main loop's tokens for this turn (the SDK reports them per turn), and the running cost total for the conversation.
          usage: paidExtra(sumUsage(before?.usage, claudeUsage(m.usage as Parameters<typeof claudeUsage>[0])), this.extra),
          context: this.meter.take(),
          costTotal: typeof m.total_cost_usd === 'number' ? m.total_cost_usd : undefined,
          checkpoint: this.edited ? m.user_message_uuid || this.turnId || undefined : undefined,
          reason: failed ? (limit ? 'limit' : auth ? 'auth' : 'other') : undefined,
          error: failed && !this.interrupted ? text || 'The turn ended with an error.' : undefined,
        })
        this.pendingText = []
        this.pendingThinking = []
        this.writing.clear()
        this.terminal.rest()
        this.lastError = null
        this.interrupted = false
        this.edited = false
        void this.reportContext()
        return
      }

      case 'prompt_suggestion': {
        const text = (m.suggestion || '').trim()
        if (text && text.length <= 200 && !this.inTurn) this.emit({ type: 'suggestion', text })
        return
      }

      case 'system': {
        this.background(m as unknown as Record<string, unknown>)
        if (this.inTurn && m.subtype === 'thinking_tokens' && m.estimated_tokens_delta > 0) {
          this.emit({ type: 'progress', kind: 'thinking' })
        } else if (m.subtype === 'task_progress' && m.tool_use_id) {
          this.emit({ type: 'tool-heartbeat', id: m.tool_use_id })
        }
        // The program has read the message and is asking the model: said while the first words are on their way.
        if (m.subtype === 'init' && this.inTurn && !this.moved) this.emit({ type: 'status', text: 'Waiting for the model' })
        if (m.subtype === 'init') {
          // Once the copy exists it is ours: later restarts carry on in it rather than copying again.
          if (this.o.forkSession && this.o.resumeId && m.session_id !== this.o.resumeId) this.o.forkSession = false
          this.o.resumeId = m.session_id
          this.emit({ type: 'session', sessionId: m.session_id, model: m.model })
        } else if (m.subtype === 'status') {
          if (m.status === 'compacting') this.emit({ type: 'status', text: 'Tidying up the conversation' })
        } else if (m.subtype === 'api_retry') {
          this.emit({ type: 'status', text: `Connection hiccup, retrying (${m.attempt}/${m.max_retries})`, waiting: true })
        } else if (m.subtype === 'compact_boundary') {
          this.emit({ type: 'notice', level: 'info', text: 'Earlier messages were summarized to free up room.' })
          this.meter.summarised()
          const sum = m.compact_metadata
          if (typeof sum?.pre_tokens === 'number') this.emit({ type: 'summarised', trigger: sum.trigger === 'manual' ? 'manual' : 'auto', pre: sum.pre_tokens, post: sum.post_tokens })
        } else if (m.subtype === 'model_refusal_no_fallback') {
          this.emit({ type: 'notice', level: 'warn', text: m.content || 'The model declined this request.' })
        }
        return
      }

      case 'auth_status': {
        if (m.error) this.emit({ type: 'notice', level: 'error', text: m.error })
        return
      }
    }
  }

  /** Helpers at work in the background: their task, and the step that started each. Other background jobs are not work on a reply. */
  private helpers = new Map<string, string>()
  private starters = new Map<string, string>()
  private waking: string | null = null
  /** Everything of the agent's own that still runs in the background: commands and watches too. */
  private jobs: { id: string; by?: string; type?: string; what?: string }[] = []
  /** The last of them that ended, and whether the program could have acted on it by itself since. */
  private ended: string | undefined
  /** The program has shown that it names the messages a reply has read, and has named the one it was last sent. */
  private stamps = false
  private turnSeen = false
  private helpersOpen(): string[] {
    return [...this.helpers.values()].filter(Boolean)
  }

  async setAside(step: string): Promise<boolean> {
    // The program can only do it once it has said that the command began, which takes seconds on a busy computer.
    for (let i = 0; i < 100 && this.inTurn && ![...this.starters.values()].includes(step); i++) await new Promise((r) => setTimeout(r, 50))
    return this.inTurn && (await this.q?.backgroundTasks(step).catch(() => false)) === true
  }

  async endJob(id: string): Promise<boolean> {
    const { q } = this
    if (!q) return false
    const job = [...this.starters].find(([task, step]) => task === id || step === id)?.[0]
    if (!job) return false
    await q.stopTask(job)
    return true
  }

  private background(m: Record<string, unknown>): void {
    const id = String(m.task_id || '')
    let over: { by: string; how: 'ok' | 'fail' | 'cut' } | undefined
    if (m.subtype === 'task_started' && typeof m.tool_use_id === 'string') {
      this.terminal.known(m.tool_use_id, id)
      this.starters.set(id, m.tool_use_id)
      const job = this.jobs.find((j) => j.id === id)
      if (job) job.by = m.tool_use_id
      if (this.helpers.has(id)) this.helpers.set(id, m.tool_use_id)
      else if (!job) return
    } else if (m.subtype === 'background_tasks_changed' && Array.isArray(m.tasks)) {
      const now = (m.tasks as { task_id?: string; task_type?: string; description?: string; parent_task_id?: string; ambient?: boolean }[]).filter((t) => t.task_id && !t.ambient)
      // The whole list each time, as the program documents it.
      this.helpers = new Map(now.filter((t) => /agent|workflow/.test(t.task_type || '')).map((t) => [t.task_id!, this.starters.get(t.task_id!) || '']))
      // What a helper started is the helper's to wait for.
      this.jobs = now.filter((t) => !t.parent_task_id).map((t) => ({ id: t.task_id!, by: this.starters.get(t.task_id!), type: t.task_type, what: t.description }))
    } else if (m.subtype === 'task_notification') {
      const by = typeof m.tool_use_id === 'string' ? m.tool_use_id : this.starters.get(id)
      if (!by || !this.starters.has(id)) return
      const helper = this.helpers.delete(id)
      this.jobs = this.jobs.filter((j) => j.id !== id)
      if (m.reason !== 'unfinished_at_resume') {
        this.ended = id
        over = { by, how: m.status === 'completed' ? 'ok' : m.status === 'failed' ? 'fail' : 'cut' }
        // Inside a reply the report joins it. Between replies the program answers it in a turn of its own, which ends with a result.
        if (!this.inTurn && helper) this.waking = by
      }
    } else return
    this.emit({ type: 'background', helpers: this.helpersOpen(), waking: this.waking, jobs: this.jobs.map((j) => ({ ...j })), ...(over ? { over } : {}) })
  }

  /** The program started a reply nobody sent it a message for: something of the agent's own ended, and it acts on that. */
  private actsAlone(m: SDKMessage): void {
    if (this.inTurn || !this.starters.size || (m.type !== 'assistant' && m.type !== 'stream_event') || m.parent_tool_use_id) return
    if (m.type === 'stream_event' && m.event.type !== 'message_start') return
    this.inTurn = true
    this.moved = true
    this.interrupted = this.edited = this.typed = false
    this.sofar = null
    this.turnId = null
    this.turnStart = Date.now()
    const job = this.ended
    this.ended = undefined
    this.emit({ type: 'woke', job })
  }

  /** Reads how full the context window is. Answered locally, so it costs nothing. */
  private async reportContext(): Promise<void> {
    const q = this.q
    if (!q) return
    try {
      const u = await q.getContextUsage({ detail: 'summary' })
      if (this.q === q && u.maxTokens > 0) this.emit({ type: 'context', used: u.totalTokens, max: u.maxTokens })
    } catch {
      /* a nice-to-have */
    }
  }

  async rewind(checkpoint: string, apply: boolean): Promise<RewindPreview> {
    const no = (error: string): RewindPreview => ({ ok: false, error, files: [], added: 0, removed: 0 })
    if (this.disposed) return no('This agent is no longer running.')
    if (this.inTurn) return no('Wait for the current reply to finish first.')
    if (!this.q) this.restart()
    try {
      const r = await (this.q as Query).rewindFiles(checkpoint, { dryRun: !apply })
      return { ok: r.canRewind, error: r.error, files: r.filesChanged || [], added: r.insertions || 0, removed: r.deletions || 0 }
    } catch (e) {
      return no((e as Error).message)
    }
  }

  /** The program starts and waits for its first message: nothing reaches the model until send. */
  prepare(): void {
    if (!this.disposed && !this.q) this.restart()
  }

  send(input: TurnInput): void {
    if (this.disposed) return
    if (!this.q) this.restart()
    const content: unknown[] = []
    for (const p of input.images || []) {
      try {
        content.push({ type: 'image', source: { type: 'base64', media_type: mimeOf(p), data: fs.readFileSync(p).toString('base64') } })
      } catch {
        /* unreadable attachment: skip it rather than fail the turn */
      }
    }
    // A typed command (/compact) can rightly end with no model step and no text.
    this.typed = input.origin.kind === 'human' && !content.length && input.text.trimStart().startsWith('/')
    const text = this.typed ? input.text : this.untold + input.text
    content.push({ type: 'text', text })
    this.inTurn = true
    this.sofar = null
    this.turnSeen = false
    this.interrupted = false
    this.edited = false
    this.moved = false
    this.turnStart = Date.now()
    // Text on its own goes as a plain string, the form the agent expects for
    // typed commands such as /compact.
    const plain = content.length === 1 && input.origin.kind === 'human'
    // Naming the message ourselves gives the turn an undo point we can refer to later.
    this.turnId = randomUUID()
    const message: SDKUserMessage = {
      type: 'user',
      uuid: this.turnId as SDKUserMessage['uuid'],
      message: { role: 'user', content: (plain ? text : content) as never },
      parent_tool_use_id: null,
      origin: input.origin.kind === 'human' ? { kind: 'human' } : { kind: 'peer', from: input.origin.name, name: input.origin.name },
    }
    const queue = this.input
    const push = (): void => {
      if (!this.typed) this.untold = ''
      queue.push(message)
    }
    // A light turn lowers the effort of the running program, and the next ordinary one puts it back.
    const q = this.q
    if (!q || (input.effort || null) === this.lighter) return push()
    this.lighter = input.effort || null
    // The change goes first; one that does not answer never holds the message.
    this.held = true
    let gone = false
    const go = (): void => {
      if (gone) return
      gone = true
      clearTimeout(limit)
      // A later message has taken this one's place: it stays unsent.
      if (this.turnId !== message.uuid) return
      this.held = false
      // Stopped while the change was on its way: the message is not sent after all.
      if (!this.interrupted) return push()
      this.inTurn = false
      this.emit({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: Date.now() - this.turnStart })
    }
    const limit = setTimeout(go, ClaudeRuntime.effortWaitMs)
    void Promise.resolve()
      .then(() => q.applyFlagSettings({ effortLevel: this.lighter as 'low' | null }))
      .catch(() => {})
      .then(go)
  }

  readonly steersAtStep = true

  steer(input: TurnInput): boolean {
    if (this.disposed || !this.q || !this.inTurn || this.interrupted || this.held) return false
    const content: unknown[] = []
    for (const p of input.images || []) {
      try {
        content.push({ type: 'image', source: { type: 'base64', media_type: mimeOf(p), data: fs.readFileSync(p).toString('base64') } })
      } catch {
        /* unreadable attachment: skip it */
      }
    }
    content.push({ type: 'text', text: input.text })
    const id = randomUUID()
    this.steered.set(id, { ref: input.ref, note: input.origin.kind === 'peer' })
    this.input.push({
      type: 'user',
      uuid: id,
      // 'next': taken into the turn under way at its next step, not after it ends ('later').
      priority: 'next',
      message: { role: 'user', content: (content.length === 1 ? input.text : content) as never },
      parent_tool_use_id: null,
      origin: { kind: 'human' },
    })
    return true
  }

  /**
   * The turn ended with a steered message still waiting: the program runs it as its next turn at
   * once. Should that turn not come (an older program that reports nothing), the work ends after a
   * short wait rather than hanging.
   */
  private awaitSteered(): void {
    if (this.steerWait) clearTimeout(this.steerWait)
    this.steerWait = setTimeout(() => {
      this.steerWait = null
      if (!this.inTurn) return
      const missed = [...this.steered.values()].flatMap((x) => x.ref || [])
      const before = this.sofar
      this.sofar = null
      this.steered.clear()
      this.inTurn = false
      // The app gives those words again with the next turn. This program still has them too, so it is let go: they are read once.
      if (missed.length) this.letGo()
      this.emit({ type: 'turn-end', status: 'done', resultText: before?.text || '', durationMs: Date.now() - this.turnStart, steps: before?.steps, usage: paidExtra(before?.usage, this.extra), ...(missed.length ? { missed } : {}) })
    }, ClaudeRuntime.steerWaitMs)
  }

  /** Closes the program; the next message starts one that carries the conversation on. */
  private letGo(): void {
    const q = this.q
    this.q = null
    this.input.close()
    q?.close()
  }

  private restart(): void {
    // A new program starts at the effort it was built with.
    this.lighter = null
    this.input = new AsyncQueue<SDKUserMessage>()
    this.start()
  }

  /** A question the program answers itself, between or during steps. One that says no is still an answer. */
  async answers(ms: number): Promise<boolean | undefined> {
    const q = this.q
    if (!q) return undefined
    let timer: NodeJS.Timeout | undefined
    const late = new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), ms) })
    try {
      return await Promise.race([q.getContextUsage({ detail: 'summary' }).then(() => true, () => true), late])
    } finally {
      clearTimeout(timer)
    }
  }

  async interrupt(): Promise<void> {
    if (!this.q || !this.inTurn) return
    this.interrupted = true
    // A steered message not yet taken in would otherwise run on its own after the Stop.
    if (this.steered.size) {
      this.swallow = this.steered.size
      this.swallowUntil = Date.now() + 8000
    }
    this.steered.clear()
    if (this.steerWait) {
      clearTimeout(this.steerWait)
      this.steerWait = null
    }
    try {
      await this.q.interrupt()
    } catch {
      /* the process may already be gone */
    }
  }

  async setPermission(level: PermissionLevel): Promise<void> {
    const wasFull = this.level === 'full'
    this.level = level
    this.o.permission = level
    // A run nobody is watching keeps its own strict mode whatever the chat is set to.
    if (this.o.guard) return
    if (!this.q) return
    // Full access has to be granted when the process starts, so crossing that
    // line means a fresh process that resumes the same conversation.
    if (level === 'full' || wasFull) {
      if (this.inTurn) {
        // Stepping down takes effect in the reply under way; the session replaces the process
        // once the reply ends, so the next turn starts without full access for certain.
        if (wasFull && level !== 'full') await this.q.setPermissionMode(MODE[level]).catch(() => {})
        return
      }
      this.letGo()
      return
    }
    try {
      await this.q.setPermissionMode(MODE[level])
    } catch {
      /* applied on next start */
    }
  }

  /** Shows what the model has written of a step so far. */
  private wrote(w: { id: string; input: PartialInput; page: PageWriting; at: number }): void {
    for (const piece of w.page.take()) this.emit({ type: 'tool-page', id: w.id, piece })
    const live = w.input.live()
    if (!live) return
    w.at = Date.now()
    this.emit({ type: 'tool-live', id: w.id, live })
  }

  dispose(): void {
    this.disposed = true
    this.terminal.close()
    this.input.close()
    const q = this.q
    this.q = null
    try {
      q?.close()
    } catch {
      /* already closed */
    }
  }
}

/** The tokens of a reply that went on after its first ending. */
function sumUsage(a: ReturnType<typeof claudeUsage>, b: ReturnType<typeof claudeUsage>): ReturnType<typeof claudeUsage> {
  return a && b ? { ...b, input: a.input + b.input, cacheWrite: a.cacheWrite + b.cacheWrite, cacheRead: a.cacheRead + b.cacheRead, output: a.output + b.output } : b || a
}

/** A turn that ran past the plan's allowance says so (src/shared/billing.ts). */
const paidExtra = (u: ReturnType<typeof claudeUsage>, extra: boolean): ReturnType<typeof claudeUsage> => (u && extra ? { ...u, paid: 'extra' } : u)

export interface ClaudeProbe {
  email?: string
  plan?: string
  pays?: Pays
  organization?: string
  models: ModelOption[]
  commands: CommandInfo[]
  usage: Omit<AccountUsage, 'accountId' | 'updatedAt'> | null
}

/** Keep the CLI's selectable alias, but show its actual target in every picker and briefing.
 * Older clients sometimes put the version only in the first part of the description. */
export function claudeModelOption(m: ModelInfo): ModelOption {
  const { value, resolvedModel, supportedEffortLevels: efforts } = m
  let label = m.displayName || value
  let description = m.description || ''
  const id = /^claude-([a-z]+)-(\d+)(?:[-.](\d{1,2}))?(?:-\d{8})?(?:\[1m\])?$/i.exec(resolvedModel || value)
  const prefix = /^(?:Claude )?([a-z]+) (\d+(?:\.\d+)?)(?:\s*·\s*|$)/i.exec(description)
  const name = /^(?:Claude )?([a-z]+)(?: \d+(?:\.\d+)?)?(.*)$/i.exec(label)
  if (value !== 'default' && name) {
    const family = name[1].toLowerCase()
    const version = id?.[1].toLowerCase() === family ? id[2] + (id[3] ? '.' + id[3] : '')
      : prefix?.[1].toLowerCase() === family && !resolvedModel ? prefix[2] : null
    if (version) {
      label = name[1] + ' ' + version + name[2]
      if (prefix?.[1].toLowerCase() === family) description = description.slice(prefix[0].length)
    }
  }
  return { value, resolvedModel, label, description, efforts }
}

const pct = (w: { utilization: number | null; resets_at: string | null } | null | undefined): UsageWindow | undefined =>
  w && typeof w.utilization === 'number'
    ? { utilization: Math.min(1, Math.max(0, w.utilization / 100)), resetsAt: w.resets_at ? Date.parse(w.resets_at) : null }
    : undefined

/**
 * Starts a session without sending anything, reads the account, its models and
 * its plan usage, then closes. Costs no usage.
 */
export async function probeClaude(configDir: string | null, cwd: string, executable?: string | null, modelsOnly = false): Promise<ClaudeProbe> {
  const input = new AsyncQueue<SDKUserMessage>()
  const q = claudeSdk().query({
    prompt: input,
    options: {
      cwd,
      env: claudeEnv(configDir),
      persistSession: false,
      settingSources: [],
      mcpServers: {},
      ...(modelsOnly ? { strictMcpConfig: true, tools: [] } : {}),
      stderr: () => {},
      ...(executable ? { pathToClaudeCodeExecutable: executable } : {}),
    },
  })
  const drain = (async () => {
    try {
      for await (const _ of q) void _
    } catch {
      /* closed */
    }
  })()
  try {
    const timeout = <T>(p: Promise<T>, ms: number): Promise<T> => {
      let timer: ReturnType<typeof setTimeout>
      const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Timed out talking to Claude Code')), ms)
      })
      return Promise.race([p, deadline]).finally(() => clearTimeout(timer))
    }
    const init = await timeout(q.initializationResult(), 25000)
    const models = (init.models || []).map(claudeModelOption)
    if (modelsOnly) return { models, email: init.account?.email, commands: [], usage: null }
    let usage: ClaudeProbe['usage'] = null
    try {
      const u = await timeout(q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }), 20000)
      if (u.rate_limits_available && u.rate_limits) {
        usage = {
          session: pct(u.rate_limits.five_hour),
          weekly: pct(u.rate_limits.seven_day),
          scoped: (u.rate_limits.model_scoped || [])
            .filter((s) => typeof s.utilization === 'number')
            .map((s) => ({ label: s.display_name, utilization: (s.utilization as number) / 100, resetsAt: s.resets_at ? Date.parse(s.resets_at) : null })),
        }
      }
    } catch {
      /* usage is a nice-to-have */
    }
    return {
      email: init.account?.email,
      plan: init.account?.subscriptionType,
      pays: claudePays(init.account),
      organization: init.account?.organization,
      models,
      commands: (init.commands || [])
        .filter((c) => c.name && !c.name.startsWith('_') && !HIDDEN_COMMANDS.has(c.name))
        .slice(0, 80)
        .map((c) => ({ name: c.name, description: (c.description || '').split('\n')[0].slice(0, 140), hint: c.argumentHint || undefined })),
      usage,
    }
  } finally {
    input.close()
    q.close()
    await Promise.race([drain, new Promise((r) => setTimeout(r, 1500))])
  }
}

/**
 * The answer in a one-shot call's result. An error (a usage limit, a failed request) can arrive
 * marked as a success with is_error set: it is thrown, never passed off as an answer.
 */
export function onceResult(m: { subtype: string; is_error?: boolean; result?: string; errors?: string[] }): string {
  if (m.is_error || m.subtype !== 'success') throw new Error((m.subtype === 'success' ? m.result : (m.errors || []).join('\n')) || 'The request failed.')
  return m.result || ''
}

/** One short, tool-less call: chat titles, rewrites, checks. Rejects on an error, on `timeoutMs`, or when `signal` aborts. */
export async function askClaudeOnce(o: {
  configDir: string | null
  cwd: string
  executable?: string | null
  system: string
  prompt: string
  model?: string
  effort?: 'low' | 'medium' | 'high'
  timeoutMs?: number
  signal?: AbortSignal
  /** What it cost at list prices, when the program says. */
  cost?(usd: number): void
}): Promise<string> {
  // Ending the wait also ends the call, so a stalled one does not keep running and spending.
  const abort = new AbortController()
  const stop = (): void => abort.abort()
  if (o.signal?.aborted) throw new Error('Cancelled.')
  o.signal?.addEventListener('abort', stop)
  const timer = o.timeoutMs ? setTimeout(stop, o.timeoutMs) : null
  const q = claudeSdk().query({
    prompt: o.prompt,
    options: {
      cwd: o.cwd,
      // Asked once and never read again: written into the cache it would cost twice as much.
      env: { ...claudeEnv(o.configDir), DISABLE_PROMPT_CACHING: '1' },
      model: o.model || 'haiku',
      systemPrompt: o.system,
      tools: [],
      mcpServers: {},
      strictMcpConfig: true,
      settingSources: [],
      persistSession: false,
      maxTurns: 1,
      effort: o.effort || 'low',
      stderr: () => {},
      abortController: abort,
      ...(o.executable ? { pathToClaudeCodeExecutable: o.executable } : {}),
    },
  })
  const why = (): Error => new Error(o.signal?.aborted ? 'Cancelled.' : 'Timed out.')
  const read = (async (): Promise<string> => {
    let out = ''
    for await (const m of q) {
      if (m.type !== 'result') continue
      if (m.total_cost_usd) o.cost?.(m.total_cost_usd)
      out = onceResult(m)
    }
    return out
  })()
  // The caller hears at once; the process is shut down in the background, which can take a few seconds.
  const ended = new Promise<never>((_, no) => abort.signal.addEventListener('abort', () => no(why()), { once: true }))
  read.catch(() => {})
  ended.catch(() => {})
  try {
    const out = await Promise.race([read, ended])
    if (abort.signal.aborted) throw why()
    return out.trim()
  } catch (e) {
    throw abort.signal.aborted ? why() : e
  } finally {
    if (timer) clearTimeout(timer)
    o.signal?.removeEventListener('abort', stop)
  }
}
