import { Bug, GitCompareArrows, Globe, ImagePlus, ListChecks, ListTree, Map as MapIcon, Monitor, Repeat, Search, Target, Telescope, UsersRound } from 'lucide-react'

// The ways to start a chat. Each puts words in the message box; nothing is sent until the person sends it.

export const STARTERS = [
  { icon: ListTree, tone: 'clay', title: 'Build a feature', blurb: 'Plan it, split it across the team, check the result', text: 'Build this. Inspect the project first, then implement and verify the result end to end:\n\n' },
  { icon: Bug, tone: 'rose', title: 'Fix a bug', blurb: 'Find the cause, fix it, show what was wrong', text: 'Find the cause of this bug, fix it, and show me what was wrong:\n\n' },
  { icon: GitCompareArrows, tone: 'violet', title: 'Review code', blurb: 'Two teammates review independently', text: 'Have two teammates review this project independently, one looking for bugs and one at design and maintainability. Then give me one combined list, most important first.' },
  { icon: Telescope, tone: 'blue', title: 'Research in parallel', blurb: 'One teammate per angle, one summary back', text: 'Research this from several angles at once, one teammate per angle, then give me one summary with sources:\n\n' },
  { icon: MapIcon, tone: 'teal', title: 'Explain this project', blurb: 'How it is organised and where things live', text: 'Walk me through how this project is organised: the main parts, how they fit together, and where I would look to change something.' },
  { icon: ImagePlus, tone: 'green', title: 'Make an image', blurb: 'ChatGPT draws, the lead puts it to use', text: 'Create an image of ', needs: 'gpt' },
  { icon: Globe, tone: 'amber', title: 'Browse the web', blurb: 'Open it, click through it, report back. Watch live.', text: 'Open the browser and ', needs: 'browser' },
  { icon: Monitor, tone: 'slate', title: 'Use my computer', blurb: 'Do it in an app, with your OK', text: 'On my computer, ', needs: 'computer' },
] as const

/** Ways to start that the app runs itself: they put the command in the message box, ready to finish. */
export const MODE_STARTERS = [
  { icon: Target, label: 'Set a goal', text: '/goal ', tip: 'The team keeps working until it is done, checked after every reply' },
  { icon: Repeat, label: 'Start a loop', text: '/loop 15m ', tip: 'A message sent again by itself, every 15 minutes or at its own pace' },
  { icon: UsersRound, label: 'Ask the council', text: '/council ', tip: 'Every model answers on its own, then the lead compares them' },
  { icon: ListChecks, label: 'Plan first', text: '/plan ', tip: 'You get a plan to approve before any work starts' },
] as const

/** Research is worth more when it is kept: with a vault, the starter asks for it to be filed. */
export const RESEARCH_FILED = 'Research this in depth, one teammate per angle. Check the vault first for what we already know, then write what we learn into it and give me a summary with sources:\n\n'

/**
 * For someone with no chats yet: the three requests that show best what a team is for. Each is complete as it
 * stands, changes nothing in the folder, and can be sent without a word added.
 */
export const FIRST = [
  { icon: MapIcon, title: 'Get shown around', says: 'Walk me through this folder: the main parts, how they fit together, and where I would look to change something.' },
  { icon: Search, title: 'Find what is unfinished', says: 'Look through this folder for unfinished work: TODO notes, failing tests, half-done changes. Give me a short list, most useful first. Change nothing.' },
  { icon: GitCompareArrows, title: 'Get a second opinion', says: 'Have two teammates review this folder independently, one for bugs and one for how it is built. Give me one list, most important first. Change nothing.' },
] as const
