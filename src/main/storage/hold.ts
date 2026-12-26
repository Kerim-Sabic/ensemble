import type { HookCallbackMatcher, Options } from '@anthropic-ai/claude-agent-sdk'

// A command that may write a lot waits while its drive is full, and goes on by itself once there is room. What only
// reads, and what makes room, is never held.

/** First words that write little or nothing, or take away. */
const LIGHT = /^(?:cd|pushd|popd|set-location|ls|dir|get-childitem|gci|cat|type|get-content|head|tail|less|more|wc|sort|uniq|cut|tr|grep|rg|findstr|select-string|find|fd|where|which|get-command|echo|printf|write-output|write-host|pwd|get-location|df|du|get-psdrive|get-volume|stat|file|test|true|false|sleep|start-sleep|date|get-date|whoami|hostname|uname|env|export|set|unset|ps|tasklist|get-process|kill|pkill|taskkill|stop-process|jobs|wait|rm|rmdir|del|erase|rd|remove-item|clear-recyclebin|jq|awk|sed|diff|cmp|tree|xargs|select-object|where-object|sort-object|measure-object|format-table|format-list|out-string|mkdir|touch|exit|return)$/i
const LIGHT_GIT = /^(?:status|log|diff|show|branch|rev-parse|rev-list|ls-files|ls-tree|ls-remote|remote|config|blame|grep|describe|tag|add|commit|push|gc|prune|worktree\s+(?:list|remove|prune)|cat-file|for-each-ref)\b/i
/** The clean-up commands of package managers and the like. */
const CLEANS = /\b(?:cache\s+(?:clean|purge|prune|rm|verify|dir|list)|clean|prune|purge|uninstall|--version|-v|--help)\b/i

export function writesMuch(command: string): boolean {
  // Text behind a redirection can be of any size, but what a light command prints is not.
  return command.split(/&&|\|\||[;|\n&]/).some((part) => {
    const words = part.trim().replace(/^[({\s]+/, '').replace(/^(?:\w+=(?:"[^"]*"|'[^']*'|\S*)\s+)+/, '').replace(/^\$\w+\s*=\s*/, '')
    if (!words || words.startsWith('#')) return false
    const first = (/^(?:"([^"]+)"|'([^']+)'|(\S+))/.exec(words)?.slice(1).find(Boolean) || '').replace(/^.*[\\/]/, '').replace(/\.(?:exe|cmd|bat)$/i, '')
    if (LIGHT.test(first)) return false
    if (/^git$/i.test(first)) return !LIGHT_GIT.test(words.replace(/^\S+\s+(?:-C\s+(?:"[^"]*"|\S+)\s+|-c\s+\S+\s+|--\S+\s+)*/, ''))
    return !CLEANS.test(words)
  })
}

/** Longest that a command is held. After that it is turned down in words, so the agent can say so. */
export const HOLD_MS = 6 * 3_600_000

/** Claude Code asks here before each command. `room` answers when there is some: nothing, or why the command is not to run. */
export function holdBack(options: Options, room: (signal: AbortSignal) => Promise<string | undefined>): void {
  const hook: HookCallbackMatcher = {
    matcher: 'Bash|PowerShell',
    timeout: HOLD_MS / 1000 + 60,
    hooks: [
      async (input, _id, { signal }) => {
        if (input.hook_event_name !== 'PreToolUse') return {}
        const command = (input.tool_input as { command?: unknown } | undefined)?.command
        if (typeof command !== 'string' || !writesMuch(command)) return {}
        const no = await room(signal).catch(() => undefined)
        return no ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: no } } : {}
      },
    ],
  }
  options.hooks = { ...options.hooks, PreToolUse: [...(options.hooks?.PreToolUse || []), hook] }
}
