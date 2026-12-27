// What agents read comes in blocks whose tags say who speaks: a task, a teammate's report, the person's way of working.
// Whatever is quoted inside one (a report, what a command printed, a file's name, a page's words) may have been written
// by anyone, so it can neither end the block it stands in nor begin one of its own.

const OURS = [
  'repair', 'points', 'task', 'task-result', 'team-message', 'team-now', 'question', 'answer', 'handoff', 'recovery', 'recalled', 'memory', 'skills', 'note', 'way-of-working', 'goal', 'goal-check', 'loop',
  'page-marks', 'on-the-side', 'right-now', 'record-of-the-chat', 'asked-earlier-on-the-side',
  'first-request', 'brought-back', 'own-command', 'team-briefing', 'team-balance', 'time-limit', 'project-times', 'from-github', 'imported-conversation', 'shared-project-message', 'shared-project-memory',
  'you-decide', 'understand-first', 'understood-changed', 'three-ways', 'shared-project-state', 'service-open', 'shared-files', 'changed-in-answers', 'native-review-open', 'full-access-refusal', 'full-access-held',
  'media-review', 'video-review', 'sound-review', 'video-link', 'channel-study', 'film-direction', 'project-signals', 'project-map', 'project-files', 'wish-copy', 'team-tools', 'local-timing', 'requested-result', 'documents',
  // What the agents' own programs put around words of theirs.
  'system', 'system-reminder', 'task-notification',
]
/** With whatever can be put between the bracket and the name without a reader seeing a difference. */
const TAG = new RegExp(`<(?=[\\s/\\\\\\u200b-\\u200f\\u2060\\ufeff]{0,8}(?:${OURS.join('|')})(?![\\w.:-]))`, 'gi')

/** Text to stand inside one of the app's blocks: every tag of ours in it is shown as text. Other tags (a page's markup, code) stay as they are. */
export const untagged = (text: string): string => text.replace(TAG, '&lt;')
