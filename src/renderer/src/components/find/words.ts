// Every command of the search on Ctrl+K: what it says, and the words people look for it by. What each does is in
// commands.tsx. Pure, so the engine's checks can read it.
export interface CommandWords {
  id: string
  label: string
  words: string
  keys?: string[]
  /** Stands there before anything is typed: under "Go to", or under "This chat". */
  first?: 'go' | 'chat'
  /** Only with a chat open. */
  chat?: true
}

export const COMMAND_WORDS: readonly CommandWords[] = [
  { id: 'new-chat', label: 'New chat', words: 'start begin fresh empty neuer chat', keys: ['Ctrl', 'N'], first: 'go' },
  { id: 'needs-me', label: 'Jump to what needs you', words: 'needs me you waiting for you ok approval inbox jump next review', keys: ['Alt', 'J'], first: 'go' },
  { id: 'running', label: 'See what is running', words: 'what is running now at work working home mission control inbox watches autopilot overview all chats dashboard status', keys: ['Ctrl', '0'], first: 'go' },
  { id: 'made', label: 'See what was made', words: 'results library pictures images gallery finished pages documents earlier last week home', first: 'go' },
  { id: 'memory', label: 'Memory', words: 'remembered remember learned cortex knowledge vault notes notebook obsidian map graph review', first: 'go' },
  { id: 'account', label: 'Add an account', words: 'sign in new claude chatgpt gemini grok', first: 'go' },
  { id: 'quick', label: 'Quick ask, in a small bar', words: 'quick ask bar small window question anywhere', keys: ['Alt', 'Shift', 'Space'], first: 'go' },
  { id: 'settings', label: 'Settings', words: 'preferences options einstellungen', keys: ['Ctrl', ','], first: 'go' },
  { id: 'stop-all', label: 'Stop everything', words: 'all chats everyone cancel halt' },
  { id: 'model', label: 'Change the model', words: 'effort opus sonnet lead which model switch' },
  { id: 'next', label: 'Next chat', words: 'switch go forward', keys: ['Alt', '↓'] },
  { id: 'previous', label: 'Previous chat', words: 'switch go back', keys: ['Alt', '↑'] },
  { id: 'away', label: 'While you were away', words: 'what happened overnight finished night summary' },
  { id: 'wishes', label: 'When there is room', words: 'later list wishes can wait unused allowance expires runs out overnight' },
  { id: 'outbox', label: 'Going out', words: 'tray outbox send mail post publish waiting approve' },
  { id: 'connect', label: 'Connect an app', words: 'connectors mcp github gitlab supabase stripe notion slack integrations services tools' },
  { id: 'extension', label: 'Browser extension', words: 'set up browser plugin brave chrome connect pairing tabs' },
  { id: 'import', label: 'Go on with something from another app', words: 'import claude code codex gemini grok conductor sections folders projects conversations bring in elsewhere other apps' },
  { id: 'grok-bot', label: 'Send work to Grok Bot', words: 'cloud routine webhook' },
  { id: 'theme', label: 'Switch appearance', words: 'theme dark light appearance' },
  { id: 'demo', label: 'Try the demo team', words: 'scripted show someone' },
  { id: 'shortcuts', label: 'Keyboard shortcuts', words: 'keys help tastenkürzel' },
  { id: 'stop', label: 'Stop everyone in this chat', words: 'all cancel halt', first: 'chat', chat: true },
  { id: 'side', label: 'Ask on the side', words: 'question while it works what is left why', keys: ['Alt', 'Enter'], first: 'chat', chat: true },
  { id: 'back', label: 'Go back to an earlier moment', words: 'time machine history restore checkpoint changes undo versions compare replay files line of time', first: 'chat', chat: true },
  { id: 'live', label: 'Live: watch the work', words: 'view code terminal timeline replay what is it doing', keys: ['Ctrl', '2'], chat: true },
  { id: 'result', label: 'Result: what the team made', words: 'page preview open point at change compare', keys: ['Ctrl', '3'], chat: true },
  { id: 'summary', label: 'What came out, and where the time went', words: 'results how long replay', chat: true },
  { id: 'screens', label: 'Live: the screens agents use', words: 'browser computer watch screen sign in', chat: true },
  { id: 'team', label: 'Team: see how they work together', words: 'map flow communication who is talking to whom handoffs', keys: ['Ctrl', '4'], chat: true },
  { id: 'sources', label: 'Sources: what the answer stands on', words: 'pages cited links where the answer comes from research', keys: ['Ctrl', '5'], chat: true },
  { id: 'side-by-side', label: 'Everyone’s chats side by side', words: 'team view transcripts', chat: true },
  { id: 'panel', label: 'Show or hide the activity panel', words: 'plan tasks changes files', keys: ['Ctrl', 'I'], chat: true },
  { id: 'export', label: 'Save this chat as a document', words: 'export markdown', chat: true },
  { id: 'deliverables', label: 'Deliverables', words: 'preview pages files documents', chat: true },
  { id: 'film', label: 'Studio · Plan a film', words: 'video launch director storyboard movie animation', chat: true },
  { id: 'studio', label: 'Studio · Review video', words: 'clip movie film markers timing animation', chat: true },
  { id: 'goal', label: 'Set a goal for this chat', words: 'keep working until done', keys: ['Alt', 'G'], chat: true },
  { id: 'loop', label: 'Start a loop', words: 'repeat again timer schedule every', keys: ['Alt', 'L'], chat: true },
  { id: 'max', label: 'Pin Max for this chat', words: 'unpin ultra mode strongest models effort', chat: true },
  { id: 'worktrees', label: 'Copies of the project for coding tasks', words: 'worktree worktrees branch each task own review merge git', chat: true },
  { id: 'pin', label: 'Pin this chat to the top', words: 'unpin', chat: true },
]
