// Every setting there is: where it stands, and the words a person might look for it by. The search in Settings and the one
// on Ctrl+K both read it (find.ts). scripts/checks/four10.ts fails when a row is drawn that is not here. Pure.
import type { SettingsPage } from './pages'

export interface Setting {
  /** What the row says. */
  label: string
  /** The same setting under another name: on a Mac, with a program's name in it, or by what people call it. */
  also?: string[]
  page: SettingsPage
  part: string
  words: string
  /** It is drawn only then: said where the search finds it and there is no row. */
  when?: string
}

const at = (page: SettingsPage, part: string, rows: [label: string, words: string, more?: Pick<Setting, 'also' | 'when'>][]): Setting[] => rows.map(([label, words, more]) => ({ label, page, part, words, ...more }))

const OPERATOR = 'It shows once the Operator is on.'
const COPIES = 'disk space free space storage full drive clean up cleanup worktree worktrees git stale old remove delete folders automatic bring back restore history'

export const SETTINGS: readonly Setting[] = [
  ...at('General', 'Look and chats', [
    ['Appearance', 'theme dark mode light mode night black white bright colour color colours look style system auto skin eyes screen'],
    ['Default folder', 'new chats start directory path project location working directory workspace where files saved begin usual documents wrong place'],
    ['Open the work beside the chat', 'live result preview split side by side panel stage automatic open by itself right appears popping up window next to'],
    ['Show files, code and checks', 'details technical answer end of a job fold open always record programmer developer hide clutter less simple under finished'],
    ['Suggest my next message', 'suggestions autocomplete follow-up predict prompt completion ideas tab key propose guess say next reply smart what to write'],
  ]),
  ...at('General', 'Notices and voice', [
    ['Notifications', 'notify notification alerts alert desktop ping popup banner tell me finished done bother disturb quiet windows messages away when ready'],
    ['Notice sounds', 'sound audio chime mute quiet silent beep notice finished needs you noise ding bell volume'],
    ['Voice', 'speech dictation dictate microphone mic talk speak language transcribe transcription speech to text spoken commands hands free say instead of typing words out loud'],
  ]),
  ...at('General', 'On this computer', [
    ['Software updates', 'check for updates update app download install restart version latest newer later release notes upgrade automatic mac downloads apple silicon intel dmg newest get'],
    ['Keep working when the window is closed', 'background tray menu bar minimize minimise close quit exit keep running hide continue x button shut after closing'],
    ['Ask from anywhere', 'quick bar ask bring up hotkey global keyboard shortcut shortcuts keys summon show window quick open alt shift space question box over other programs spotlight search popup small'],
    ['Open when I sign in to Windows', 'startup start up autostart auto start boot booting login log in launch at login run at startup turn on computer automatically by itself every morning', { also: ['Open when I log in to my Mac'] }],
  ]),
  ...at('General', 'Extras', [
    ['Full-screen animation for Go crazy', 'effects motion animations animation launch send go crazy reduce visual effect mode show fireworks'],
    ['Sound for Go crazy', 'audio mute volume noise quiet silent sfx launch sound go crazy loud effect start', { when: 'It shows while the full-screen animation is on.' }],
    ['Name chats automatically', 'titles title rename naming chat names headline label each'],
  ]),
  ...at('General', 'About', [
    ['Ensemble', 'about version build number release which mit licence'],
    ['Licences', 'licenses license open source credits legal third party attribution notices apache'],
    ['Brain model', 'credits attribution licenses license creative commons graph anatomy 3d picture artwork author made by'],
  ]),

  ...at('Team and usage', 'Accounts', [
    ['Accounts', 'add an account new account claude chatgpt openai gemini google grok sign in signed out log in login subscription connect member teammate allowance left quota remaining refill reset usage limit remove rename colour how much is this week list who is on the team change model opus sonnet effort'],
  ]),
  ...at('Team and usage', 'What it cost', [
    ['What it cost', 'monthly cost costs price money spend spent spending usage tokens bill billing invoice month budget dollars euro expensive statistics report estimate plan price how much per day export csv'],
  ]),
  ...at('Team and usage', 'Team', [
    ['Team lead', 'leader default account main who answers boss in charge first talk to pick choose me'],
    ['Use idle accounts', 'second account does nothing automatic routing balance spare worker free unused google sign in provider share work spread workload waste subscriptions others evenly'],
    ['Extra agents per chat', 'subagents helpers parallel spawn how many concurrency limit maximum number of agents more bigger team conversation size large'],
  ]),
  ...at('Team and usage', 'Models and allowance', [
    ['Model', 'change choose pick model models which other different opus sonnet gpt gemini grok use for the lead stronger smaller'],
    ['Choose models by allowance', 'automatic model selection picker change model quota usage rate limit tokens opus sonnet smaller lighter downgrade step down cheaper weaker running low short'],
    ['Hand over when an account runs out', 'backup takes over auto handover failover fallback switch accounts quota rate limit usage limit takeover other account continue keep going after hitting the login by itself empty'],
    ['When there is room', 'later list wishes wish can wait overnight night idle leftover left over unused expires expire expiring runs out wasted waste use up rest before refill reset weekly while away asleep queue backlog'],
    ['Saving allowance', 'economy saver save most ensemble decides best quality cheaper cheap budget tokens usage cost mode strongest smartest model eating plan less careful top always how much is used'],
  ]),
  ...at('Team and usage', 'Operator', [
    ['Use the Operator', 'operator web agent errands tasks automation enable turn on book order shop buy forms things online assistant chores'],
    ['Engine', 'operator status running start restart failed stopped errand errands responding working broken', { when: OPERATOR }],
    ['The model it thinks with', 'operator api key keys provider openai anthropic chatgpt sign in subscription connect brain errand errands which ai login powers', { when: OPERATOR }],
    ['Monthly spending limit', 'operator budget cost cap dollars money per month price spend maximum web assistant errands most', { when: OPERATOR }],
    ['The Operator’s computer', 'operator computer linux wsl browser setup set up install space disk downloads remove virtual machine sandbox separate pc errands own'],
  ]),
  ...at('Team and usage', 'Goals', [
    ['Rounds before it stops and asks', 'goal goals loop iterations repeat maximum limit how long keep going attempts tries retry count check with me after give up'],
    ['Who says a goal is met', 'goal goals checker verify verification judge review done complete finished fresh check decides second opinion success checks'],
  ]),
  ...at('Team and usage', 'How the team works', [
    ['Quick replies', 'slow hi hello fast short chat effort progress light conversation small talk speed faster answers overthink simple questions snappy'],
    ['Know my projects', 'wrong files code index search files map find context faster start project learn folder layout where things are documents pdf word excel mail'],
    ['Notice when an agent goes in circles', 'loop looping stuck repeat same error failing test step back second look thing over and over endless'],
    ['Ask before work runs side by side', 'review parallel work swarm plan group approval tasks sign-ins branches worktrees at the same time who does what confirm before start together show me'],
    ['Agents one agent may start', 'subagents helpers depth nested fan out limit maximum helper creating more delegate how many'],
    ['Keep team talk light', 'messages chatter usage tokens cheaper questions teammate each other small model wasting asking'],
    ['Read finished reports together', 'results wait batch slow fast speed allowance for all bundle updates helpers less at once'],
    ['Save tasks in case of a crash', 'protect handoffs recovery crash retry deduplicate tasks disk failure power cut resume interrupted safely lost'],
    ['What it has learned', 'learning models allowance rated ratings task cheaper falling short start over reset history track record which ai is good at what best model for each job performance scores several agents or one alone checker pays tunes itself adapts to my work forget this'],
  ]),
  ...at('Team and usage', 'Limits on one task', [
    ['Task limits: Same step repeated', 'loop looping stuck circles retry retries runaway guard identical attempts repeating doing the same thing stop kill'],
    ['Task limits: Steps failing in a row', 'errors failures stuck retry retries runaway guard give up after many keeps breaking stop'],
    ['Task limits: Steps in one task', 'maximum max tool calls long runaway guard actions per job too many things'],
    ['Task limits: Time for one task', 'longer timeout time limit minutes duration maximum max long runaway guard running too stop how hours'],
    ['Task limits: Cost of one task', 'budget money price dollars spend spending cap maximum max guard per job expensive single one'],
    ['Task limits: back to the usual', 'reset defaults default restore runaway guard messed up limits original undo', { when: 'It shows once a limit was changed.' }],
  ]),

  ...at('Permissions', 'Permissions', [
    ['New chats start with', 'default permission permissions approval approve confirm safety sandbox access full access level privacy security allow ask first auto how much may do on its own free trust control freedom', { also: ['Full access'] }],
    ['At full access, ask me before spending money', 'pay payments purchase buy order card checkout approve approval confirm buying without asking'],
    ['At full access, ask me before sending messages in my name', 'email mail post posts sms publish approve approval confirm send mails without asking behalf'],
  ]),
  ...at('Permissions', 'Browser and computer', [
    ['Give the team a browser', 'web internet built-in browsing websites automation online surf click through sites separate watch own window agents'],
    ['Let the team use this computer', 'computer use desktop control mouse keyboard screen remote apps off ask first always privacy security clicking in programs take over'],
    ['Let the team use your browser', 'brave chrome extension your browser my tabs pair pairing code off ask first always profile logins privacy security agents into own access'],
    ['Your browser', 'brave chrome extension pair pairing code tabs disconnect reload connected link not working connection status'],
    ['Sites the team is signed in to', 'sites signed in browser cookies sign-ins forget logins log out logout sign out sessions passwords websites privacy security clear which can it access', { when: 'It shows while the team has a browser.' }],
  ]),
  ...at('Permissions', 'Keys', [
    ['Keys and passwords', 'add a key api keys password secret secrets token tokens safe vault credentials env environment variable variables lock locked away ssh private certificate take back revoke which chat may use'],
    ['Look for open keys', 'scan find search leaked leak exposed plain text in my code files lying around open env file committed git repository take out', { when: 'It shows when this computer has a lock the app can use.' }],
  ]),

  ...at('Connected apps', 'Connectors', [
    ['Connected apps', 'connectors connector mcp server github gitlab supabase stripe notion slack linear figma google drive cloudflare database databases search integrations integration services plugins tools api key connect buffer meta ads social youtube link my other apps accounts'],
  ]),
  ...at('Connected apps', 'Phone and remote', [
    ['Use Ensemble from your phone', 'phone and remote encrypted page pair device qr code scan access from anywhere mobile iphone android tablet away privacy security smartphone check couch outside home elsewhere distance'],
  ]),
  ...at('Connected apps', 'Video review', [
    ['Video and sound', 'native review clip mp4 webm full timeline 512 mb film astra gpt chatgpt openai upload media audio access picture reviewers model watch video hear movies allow'],
    ['Keep progress during review', 'native video sound timeline crash resume restart checkpoints labels time'],
    ['Sound files', 'voice audio music wav mp3 listen let it hear native review soundtrack hearing attach memo recording song podcast'],
    ['Online video', 'video and sound youtube yt public links captions gemini media review google api key audio connector watching clips internet'],
  ]),

  ...at('Memory and storage', 'Knowledge', [
    ['Shared memory', 'remember remembers memories forget context between chats learn about me across conversations facts everything knows'],
    ['Look back at chats', 'memory remember review learn quiet keeps notes by itself old conversations important bits afterwards past'],
    ['Notes folder', 'read my vault obsidian notes markdown folder library knowledge base cortex choose documents my own writing lives where'],
    ['Look in the notes before work', 'recall vault search notes memory context remember lookup check first read background starting use my'],
    ['Keep a note of every chat', 'chat notes summary summaries log history journal diary what we did conversation save written record'],
    ['Write down what it learns', 'notes research decisions automatically save journal record after big jobs discoveries document obsidian findings'],
  ]),
  ...at('Memory and storage', 'Storage', [
    ['Storage', 'disk space free space full drive hard disk ssd room clean up cleanup cache caches npm docker downloads large files temporary installers recycle bin move what fills make room delete hogging gigabytes eating'],
  ]),
  ...at('Memory and storage', 'A way back', [
    ['Keep a way back', 'undo changes restore files time machine copies take back revert backup go back before edits mistake wrong earlier'],
    ['Always keep these folders', 'protect folder copies backup restore put back safe delete outside important never my photos files unasked extra safety'],
  ]),
  ...at('Memory and storage', 'Work copies', [
    ['Give each coding task its own copy of the project', 'git worktree worktrees branch branches checkout repository repo isolation parallel merge review conflicts overwriting each other isolate separate'],
    ['Where the copies go', 'move elsewhere git worktree worktrees folder location path drive disk directory duplicates put save them', { when: 'It shows while coding tasks have copies of their own.' }],
    ['Copies waiting', 'git worktree worktrees disk space review pending changes unmerged code awaiting my approval', { when: 'It shows while copies wait for a review.' }],
    ['Clean up finished work copies', `${COPIES} tidy done duplicates by itself how long they stay days`],
    ['Work copies', `${COPIES} manage list old project duplicates`],
  ]),
  ...at('Memory and storage', 'Other apps', [
    ['Use the notes in Claude Code', 'cortex mcp connect integration tools server claude code codex cursor other apps external', { also: ['Use the notes in Claude Desktop', 'Use the notes in Claude'], when: 'It shows once a folder of notes is chosen.' }],
  ]),
]

export const settingOf = (label: string): Setting | undefined => SETTINGS.find((s) => s.label === label || s.also?.includes(label))
