// The checks of each piece of work, in the order they run after the main file's own.
// Do not edit this list to add checks: put them in your own file.
import type { Checks } from './ctx'
import integrity from './integrity'
import { copies as buttonCopies } from './button100-copies'
import { held as buttonHeld, rules as buttonRules, runs as buttonRuns, whole as buttonWhole } from './button100'
import { rules as stayRules, engine as stayEngine, whole as stayWhole } from './stay100'
import details10 from './details10'
import codexsave100 from './codexsave100'
import known100 from './known100'
import warm100 from './warm100'
import lead100 from './lead100'
import tune10 from './tune10'
import long100 from './long100'
import { kept as saverKept, outside as saverOutside, sums as saverSums } from './saver100'
import nowait90 from './nowait90'
import pace90 from './pace90'
import side90 from './side90'
import ask901 from './ask901'
import speed90 from './speed90'
import circles90 from './circles90'
import answers100 from './answers100'
import away85 from './away85'
import codexlive90 from './codexlive90'
import code90, { code90chat } from './code90'
import clock90 from './clock90'
import resources from './resources'
import routing from './routing'
import trace from './trace'
import remote from './remote'
import rooms from './rooms'
import { duoApart, duoBeside, duoClashes, duoCutGiving, duoCutHalf, duoCutTaking, duoJoinCut, duoLine, duoPieces, duoTogether } from './duo10'
import { duoAttack, duoCodes, duoEnds, duoLinks, duoNames, duoRemoved, duoStays, duoWithout, duoWords } from './duo10-attack'
import { duoOneLock, duoTray, duoTrayRestart } from './duo10-tray'
import platform from './platform'
import voice, { voiceModels } from './voice'
import orchestration703 from './orchestration703'
import modes from './modes'
import first100 from './first100'
import github from './github'
import goals from './goals'
import speed from './speed'
import load from './load'
import history57 from './history57'
import project57 from './project57'
import deliver57 from './deliver57'
import workspace62 from './workspace62'
import recovery63 from './recovery63'
import studio63 from './studio63'
import setup63 from './setup63'
import channel63 from './channel63'
import astra63 from './astra63'
import live64 from './live64'
import channel64 from './channel64'
import gemini65 from './gemini65'
import placement8 from './placement8'
import waves8 from './waves8'
import conversation8 from './conversation8'
import fast83 from './fast83'
import request8 from './request8'
import gemini8 from './gemini8'
import gemini86 from './gemini86'
import grok91 from './grok91'
import colab86 from './colab86'
import update86 from './update86'
import setup100 from './setup100'
import handoff8 from './handoff8'
import live90 from './live90'
import stage90 from './stage90'
import result90 from './result90'
import timeline90 from './timeline90'
import preview90 from './preview90'
import point10 from './point10'
import look90 from './look90'
import phone10 from './phone10'
import onphone10 from './onphone10'
import thing10 from './thing10'
import versions90 from './versions90'
import made90 from './made90'
import scene90 from './scene90'
import outcome90 from './outcome90'
import settle90 from './settle90'
import calm10 from './calm10'
import box90 from './box90'
import calmbox90 from './calmbox90'
import review90 from './review90'
import quick90 from './quick90'
import models90 from './models90'
import mediaIntervals8 from './mediaIntervals8'
import signin65 from './signin65'
import social65 from './social65'
import socialui65 from './socialui65'
import progress65 from './progress65'
import astra57 from './astra57'
import mediaReceipts8 from './mediareceipts8'
import videoAccounts from './video-accounts'
import connectorScope from './connector-scope'
import mcp57 from './mcp57'
import connect57 from './connect57'
import routing57 from './routing57'
import film57 from './film57'
import film83 from './film83'
import studio57 from './studio57'
import director58 from './director58'
import review59 from './review59'
import opening59 from './opening59'
import export60 from './export60'
import cinema60 from './cinema60'
import launch651 from './launch651'
import animatic60 from './animatic60'
import intent60 from './intent60'
import craft60 from './craft60'
import recovery61 from './recovery61'
import context61 from './context61'
import signals61 from './signals61'
import learning61 from './learning61'
import livestudy81 from './livestudy81'
import time84 from './time84'
import vercel70 from './vercel70'
import services70 from './services70'
import youtube70 from './youtube70'
import updateui60 from './updateui60'
import scan58 from './scan58'
import cutui58 from './cutui58'
import filmlab58 from './filmlab58'
import activity57 from './activity57'
import team81 from './team81'
import lab57 from './lab57'
import effortui57 from './effortui57'
import watches from './watches'
import guard from './guard'
import fullaccess from './fullaccess'
import { attackButton, attackCommands, attackDuo, attackDuoIgnored, attackRights, attackTray } from './attack10-out'
import safe10 from './safe10'
import { rehearseTwenty } from './rehearse10'
import { rehearseChat, rehearseMore } from './rehearse10-more'
import swift100 from './swift100'
import after10 from './after10'
import tests10 from './tests10'
import ownfile10 from './ownfile10'
import { culprit10asked, culprit10reading, culprit10real } from './culprit10'
import safe10tools, { safe10chat } from './safe10-tools'
import reach from './reach'
import four10 from './four10'
import noted100 from './noted100'
import hand100 from './hand100'
import recall from './recall'
import inboxui from './inboxui'
import links from './links'
import images from './images'
import skills from './skills'
import intel from './intel'
import travel from './travel'
import continuity from './continuity'
import readable from './readable'
import cortex from './cortex'
import operator from './operator'
import replay from './replay'
import cortexui from './cortexui'
import cortexflow from './cortexflow'
import cortexeditor from './cortexeditor'
import usageview from './usageview'
import cortexImport from './cortex-import'
import cortexdiagnose from './cortexdiagnose'
import cortexgraph from './cortexgraph'
import worktrees from './worktrees'
import operatorShell from './operator-shell'
import operatorComputer from './operator-computer'
import browserclose from './browserclose'
import resetschecks from './resets'
import cortexresort from './cortexresort'
import cortexmcp from './cortexmcp'
import spend from './spend'
import brave from './brave'
import yourbrowser from './yourbrowser'
import youtubewatch from './youtubewatch'
import astrasteer from './astrasteer'
import stopall from './stopall'
import sound166 from './sound166'
import avrevoke707 from './avrevoke707'
import playback168 from './playback168'
import nativeMedia from './native-media'
import work8 from './work8'
import resume176 from './resume176'
import ready180 from './ready180'
import estimate from './review-estimate8'
import stress189 from './stress189'
import keep82 from './keep82'
import light10 from './light10'
import elsewhere10 from './elsewhere10'
import clock901 from './clock901'
import honest10 from './honest10'
import three10 from './three10'
import light90 from './light90'
import disk901 from './disk901'
import home90 from './home90'
import tour90 from './tour90'
import undo90 from './undo90'
import proof100 from './proof100'
import soon100 from './soon100'
import why10 from './why10'
import differ10 from './differ10'
import repair100 from './repair100'
import points100 from './points100'
import time100 from './time100'
import { storage as attackStorage, time as attackTime } from './attack10-files'
import { storage as keepsafeStorage, time as keepsafeTime } from './keepsafe10'
import engine10 from './engine10'
import running10 from './running10'
import join10 from './join10'
import joins10, { joinsTexts } from './joins10'
import folder10 from './folder10'
import presses10 from './presses10'
import { papersRead, papersTold } from './papers10'
import nogit10 from './nogit10'
import { findFinds, findOpens, findReads } from './find10'
import { folderFinds, folderHostile, folderThread, folderTool } from './folderask10'
import { photosFound, photosHere, photosPace, photosRows } from './photos10'
import lead10 from './lead10'
import copies10 from './copies10'
import records10 from './records10'
import night10 from './night10'
import owed10 from './owed10'
import decide10 from './decide10'
import decide10hands from './decide10-hands'
import away10 from './away10'
import { laterApp, laterFence, laterNights, laterRules } from './later10'
import { blanks as keysBlanks, commands as keysCommands, hooks as keysHooks, inApp as keysInApp, openOnes as keysOpen, phone as keysPhone, safe as keysSafe } from './keys10'
import { closed as runnerClosed, commands as runnerCommands, edges as runnerEdges, hung as runnerHung, inApp as runnerInApp, kills as runnerKills, limits as runnerLimits, restarts as runnerRestarts, rules as runnerRules, slow as runnerSlow, sweeps as runnerSweeps } from './runner10'
import iui85 from './iui85'
import sources90 from './sources90'
import { going, staying } from './cleanup81'
import { explains as storageExplains, own as storageOwn, presses as storagePresses } from './storage10-map'
import tasks10 from './storage10-tasks'
import { agents as storageAgents, folders as storageFolders, holding as storageHolding } from './storage10-agents'
import { attack as storageAttack, inApp as storageInApp, room as storageRoom } from './storage10'
import { aside, days30, fullDisk, killed, roundTrips } from './cleanup81-aside'
import { losses, noFreeze } from './cleanup81-loss'
import backAgain from './cleanup82-back'
import browser652 from './browser652'
import { better100 } from './better100'
import modelRefresh from './model-refresh'

export const CHECKS: [string, Checks][] = [
  ['Live model discovery and Claude aliases', modelRefresh],
  ['state integrity and the tool server', integrity],
  ['measured resources and team size', resources],
  ['model routing', routing],
  ['execution trace and evidence', trace],
  ['phone and remote access', remote],
  ['shared projects', rooms],
  ['duo10 one code', duoTogether],
  ['duo10 finished pieces', duoPieces],
  ['duo10 beside ordinary Git', duoBeside],
  ['duo10 apart and clashing', duoApart],
  ['duo10 other clashes', duoClashes],
  ['duo10 line cut', duoLine],
  ['duo10 cut off giving', duoCutGiving],
  ['duo10 cut off taking', duoCutTaking],
  ['duo10 cut off half written', duoCutHalf],
  ['duo10 joining cut off', duoJoinCut],
  ['duo10 wrong codes', duoCodes],
  ['duo10 hostile pieces', duoAttack],
  ['duo10 hostile words', duoWords],
  ['duo10 linked folders', duoLinks],
  ['duo10 lying remote', duoNames],
  ['duo10 somebody removed', duoRemoved],
  ['duo10 leaving and ending', duoEnds],
  ['duo10 without a remote', duoWithout],
  ['duo10 what stays here', duoStays],
  ['duo10 waits for the press', duoTray],
  ['duo10 waits over a restart', duoTrayRestart],
  ['duo10 one hand in the folder', duoOneLock],
  ['platforms and distribution', platform],
  ['voice', voice],
  ['model and account orchestration', orchestration703],
  ['voice models and recordings', voiceModels],
  ['ways of working and first run', modes],
  ['GitHub workflows', github],
  ['goals that finish', goals],
  ['a responsive window', speed],
  ['a light engine', load],
  ['time machine and restore confirmation', history57],
  ['project memory freshness and recall', project57],
  ['deliverables and offline previews', deliver57],
  ['project workspace copies, feedback and resume', workspace62],
  ['First goal save on a slow disk', recovery63],
  ['Studio shot timing', studio63],
  ['Windows setup readability', setup63],
  ['YouTube channel study and evidence', channel63],
  ['Astra 6.3 model selection and SDK settings', astra63],
  ['Live run activity and local checks', live64],
  ['Channel comparisons and timing beyond the top five', channel64],
  ['Gemini accounts, attachments, permissions and conversation recovery', gemini65],
  ['Idle account placement and the signed-in Gemini model', placement8],
  ['Reviewed parallel work and exact Git ownership', waves8],
  ['Quick replies and local activity checks', conversation8],
  ['Fast replies: simple messages and the program started while typing (fast83)', fast83],
  ['Choosing a result for one message', request8],
  ['Gemini live follow-ups on a single ACP turn', gemini8],
  ['Gemini allowance, asked once and never guessed', gemini86],
  ['Grok as a team member: turn, sign-in, accounts (grok91)', grok91],
  ['Google Colab, one notebook for the whole team', colab86],
  ['Updates made ready before the restart (update86)', update86],
  ['Installer and updater: a restart that waits for the team (setup100)', setup100],
  ['Protected handoffs keep operations unique and pause at an uncertain boundary', handoff8],
  ['Native video repair of separate timestamped picture and sound gaps', mediaIntervals8],
  ['Connector browser sign-in and cancellation', signin65],
  ['Social and ad requests, reviews and account isolation', social65],
  ['Social connection setup, scope and access', socialui65],
  ['watch it work: the line finished work folds into (progress65)', progress65],
  ['Astra native effort and video attachments', astra57],
  ['Astra shortened media labels and cursor boundaries', mediaReceipts8],
  ['Video attachments across multiple accounts', videoAccounts],
  ['Connector changes across multiple accounts', connectorScope],
  ['Connector checks across sign-ins and service changes', mcp57],
  ['Connector search, account visibility and access changes', connect57],
  ['Persistent effort in the account and model menus', effortui57],
  ['Film production, editing and review guidance', film57],
  ['Quick replies: software work that names video is not a film', film83],
  ['Studio video review and revision drafts', studio57],
  ['Studio film planning, safe export and cancellation', director58],
  ['Studio measured cut comparison and revision notes', review59],
  ['Opening workspace and project selection', opening59],
  ['Studio export specifications and production intent', export60],
  ['Go crazy launches, local tracks and frame cues', launch651],
  ['Studio camera planning and exact frame coverage', cinema60],
  ['Studio planning preview playback, framing, seeking and sound cues', animatic60],
  ['Auto and Max distinguish advice from requests to act', intent60],
  ['Coding and design verification for mixed requests', craft60],
  ['Restart dependency recovery and retry after sign-in', recovery61],
  ['Project hints at the provider boundary', context61],
  ['Local project signals and script names', signals61],
  ['Learned routing for consequential work', learning61],
  ['Vercel projects and deployments', vercel70],
  ['Ensemble 7 permissions and sign-in', services70],
  ['YouTube channel and video data', youtube70],
  ['Windows update progress and restart choices', updateui60],
  ['Studio local film analysis', scan58],
  ['Studio analysis timeline and blind playback', cutui58],
  ['Studio blind film review benchmark', filmlab58],
  ['Activity groups and returning to a chat', activity57],
  ['Team stage: where everyone stands, the lines between them, and what passes along', team81],
  ['Intelligence Lab offline paired comparisons', lab57],
  ['routing by measured cost', routing57],
  ['watches and the inbox', watches],
  ['safe unattended runs', guard],
  ['safe10: nothing leaves and nothing is lost without the person knowing', safe10],
  ['rehearse10: twenty risky commands, what was said and what then happened', rehearseTwenty],
  ['rehearse10 more: other commands and silence and projects that want something started', rehearseMore],
  ['rehearse10 in a chat: the question at once and the sentence after it', rehearseChat],
  ['safe10 tools: several changes at once and the tests named and a result that still holds', safe10tools],
  ['safe10 in the app: the tray and the new tools in a chat', safe10chat],
  ['after10: one list of what is added to the answer of an edit or a command', after10],
  ['tests10: the tests of a change run beside the work', tests10],
  ['ownfile10: an agent takes its own helper file away without a question, and nothing else', ownfile10],
  ['culprit10: reads the changes and finds one among many in few runs', culprit10reading],
  ['culprit10 for real: made-up projects with one planted fault, and when it keeps quiet', culprit10real],
  ['culprit10 asked for: by a repair that did not help, and by an agent', culprit10asked],
  ['attack10 the tray', attackTray],
  ['attack10 rights and own words', attackRights],
  ['attack10 commands', attackCommands],
  ['attack10 a saved button', attackButton],
  ['attack10 two people', attackDuo],
  ['attack10 what is ignored here', attackDuoIgnored],
  ['full access that never waits: a second model decides at once, logged, refusals to the lead', fullaccess],
  ['phone from anywhere', reach],
  ['memory with receipts', recall],
  ['four10: four places with everything of before in them and every setting found by the words people use', four10],
  ['noted100: what was corrected once is known next time', noted100],
  ['hand100: it learns from what the person changes by hand', hand100],
  ['watches and inbox in the window', inboxui],
  ['the room beside the chat: how it is shared, what opens there and when (stage90)', stage90],
  ['the result beside the chat: pages, programs and pointing (preview90)', preview90],
  ['the result beside the chat: versions, their pictures and the card under an answer (made90)', made90],
  ['the result beside the chat: the app opens every page itself and says what is broken (look90)', look90],
  ['what a job made: one answer for every job (thing10)', thing10],
  ['the phone shows what a job made and never asks for an OK without it (phone10)', phone10],
  ['a result opens on a phone in the same network, and nothing else does (onphone10)', onphone10],
  ['the result beside the chat: every version within reach, and brought back (versions90)', versions90],
  ['watch it work: code, commands and output as they happen (live90)', live90],
  ['the result beside the chat: scaling, pins, versions and the words of a message (result90)', result90],
  ['pointing and talking: twenty spoken changes, late words, corrections and one microphone (point10)', point10],
  ['watch it work: who did what when, and where the time went (timeline90)', timeline90],
  ['watch it work: what an agent\'s window shows at a moment (scene90)', scene90],
  ['watch it work: what came out, whose window is large, the scale and the colours (outcome90)', outcome90],
  ['watch it work: finished work folds, and where it ended (settle90)', settle90],
  ['calm10: waiting and technical detail fold and what a person has to read never does', calm10],
  ['watch it work: the message box, the time you give, and an agent that waits (box90)', box90],
  ['a quiet message box: its lists, what was pasted, and files by name (calmbox90)', calmbox90],
  ['watch it work: finished changes that wait for a review (review90)', review90],
  ['ask from anywhere: the quick bar (quick90)', quick90],
  ['the model list an agent chooses from (models90)', models90],
  ['links in replies', links],
  ['picture work', images],
  ['skills the team has learned', skills],
  ['live study: a study watched as it happens', livestudy81],
  ['time travel in Cortex: when notes were written and where they came from', time84],
  ['cheaper and steadier turns (cost audit L0 to L3)', intel],
  ['keyboard travel between chats', travel],
  ['picking work up again: what waits for you, Mission control search, drafts per project', continuity],
  ['readable previews and plain errors', readable],
  ['Cortex: vault tools, locking, words-only fallback, chat index', cortex],
  ['the Operator engine (no n8n strings, live start and stop, client contract)', operator],
  ['the replay harness (verified tasks per dollar)', replay],
  ['cortex window service', cortexui],
  ['cortex import flow', cortexflow],
  ['cortex editor helpers', cortexeditor],
  ['cost and usage over time', usageview],
  ['Cortex: bring your knowledge over from Obsidian', cortexImport],
  ['cortex diagnose: the notes behind a symptom (traces, honest no, checked model, actions)', cortexdiagnose],
  ['cortex graph: what the window does with a Rewire, an accept and a diagnosis', cortexgraph],
  ['each coding task in its own worktree', worktrees],
  ['the Operator as a teammate: errands, approvals in the Inbox, Live, Settings (OpShell)', operatorShell],
  ['the Operator’s own computer: setup, cancel, remove, what the engine is handed (fake PC)', operatorComputer],
  ['the agents’ browsers close when unused (idle, viewers, a reloaded page)', browserclose],
  ['limit resets an account holds (read, worded, kept with the allowance)', resetschecks],
  ['Cortex Rewire: every note placed, topics, better connections, links written and taken back', cortexresort],

  ['Cortex in Claude Code: the MCP server over stdio, its search, the lease, connect', cortexmcp],
  ['spend: what everything cost, at list prices (prices, sums, earlier history, CSV)', spend],
  ['your own browser: the Ensemble extension, its protocol and the bridge door', brave],
  ['your own browser: one pairing on Claude, ChatGPT and Gemini', browser652],
  ['your own browser: what agents are offered, what the person is asked, tabs and results', yourbrowser],
  ['watching YouTube links: watch_video, what the agent is told, what stays the same', youtubewatch],
  ['a busy Astra takes a message: steering approved clips, Send now, Stop, stuck runs, native video bounds', astrasteer],
  ['Stop all ends the work in a chat and every working indicator, whatever the programs do', stopall],
  ['models take sound, pictures and video by what their own runtime carries: listen_audio, Gemini audio, honest refusals', sound166],
  ['offline revokes approved sound and native video at once (7.0.7)', avrevoke707],
  ['YouTube playback after review: offline directions, stopped tools, caption tracks', playback168],
  ['Native media review with Gemini across chat providers', nativeMedia],
  ['Work: where the latest job stands, from the record, and what the model is told when you carry on', work8],
  ['Resume review: a native review’s checkpoint, kept through Stop and reload, and picking one clip up again', resume176],
  ['Native video readiness: clips above the published size, unreadable sizes and long batches, said before a review starts', ready180],
  ['Local review estimate for picture and sound before a full pass', estimate],
  ['Native review handoff under stress: 16 clips picked up across replies, orders, renamed twins, replaced files, older receipts, accounts, offline and a restart', stress189],
  ['Keep 8.2: requests survive a crash, work near its limit is reported, costs in plain words', keep82],
  ['A light app: only what changed is saved, and nothing is lost by it', light90],
  ['Every agent starts light and knows its current role (light10)', light10],
  ['elsewhere10: what was begun in another app goes on here, and nothing changes there', elsewhere10],
  ['disk901: all transcripts together write little and nothing is less safe', disk901],
  ['answers100: live answers put right, tied to their file, known to the team, and choices while it works', answers100],
  ['Live answers 8.5: priorities, asking about a point, kept answers, unfinished and hostile blocks, the locked box', iui85],
  ['Cleaning up old work copies, what stays: every reason to keep one, each with something to lose', staying],
  ['Cleaning up old work copies, what goes: links, races, crashes, and everything committed can come back', going],
  ['Cleaning up old work copies, nothing lost: each way the first version lost something, once', losses],
  ['Cleaning up old work copies, no freeze: 431 copies and 335 tasks never hold the app for 50 ms', noFreeze],
  ['Cleaning up old work copies, there and back: every file, link and hidden note, byte for byte', roundTrips],
  ['Cleaning up old work copies, set aside: where, whose, and who else needs it', aside],
  ['Cleaning up old work copies, 30 days: never early, whatever the clock says, and Delete now', days30],
  ['Cleaning up old work copies, killed: ended by the system at every step, nothing lost', killed],
  ['Cleaning up old work copies, no room: a full disk and a second drive, everything stays where it is', fullDisk],
  ['Cleaning up old work copies, back again: staged work, a cut-off return, the same answer twice, a renamed project', backAgain],
  ['away85: while you were away, and a message moved to another chat', away85],
  ['nowait90: reports land at once, and work keeps to the time it was given', nowait90],
  ['pace90: how long such work usually took and when too little time was given', pace90],
  ['speed90: large libraries are read when they are needed, not before the window opens', speed90],
  ['side90: a question on the side knows the chat and leaves the work alone', side90],
  ['ask901: a question to a teammate is answered while they work and never holds anyone up', ask901],
  ['circles90: an agent that goes in circles is told once, then someone else hears of it', circles90],
  ['codexlive90: ChatGPT agents over one lasting program: words mid-reply, live steps, Stop, and the older way when needed', codexlive90],
  ['sources90: where an answer comes from: every search and page of the three programs, and only words that were really read', sources90],
  ['code90: the project map: which files a request is about, find_code, and a project that means harm', code90],
  ['code90 in a chat: places with a request and with a task, the setting, and how long it takes here', code90chat],
  ['clock90: how long each project’s commands take: the same command, the usual time, the warning, the line and the row', clock90],
  ['home90: the start page knows what is next from facts on this computer, and keeps its order', home90],
  ['tour90: what is new as a tour: when it comes first, what each button does, and only what the notes say', tour90],
  ['undo90: what a whole request changed is taken back, byte for byte', undo90],
  ['button100: the form, the numbers, the offer and the words', buttonRules],
  ['button100: real scripts: a right result or a hand-over, never a wrong one', buttonRuns],
  ['button100: a step reaches nothing, starts nothing and changes nothing of the project', buttonHeld],
  ['button100: what a step reads are copies, databases as well', buttonCopies],
  ['button100: from a finished job to the second run, by the clock, and what does not fit', buttonWhole],
  ['stay100: what a page was made from, and what is unlike the last time', stayRules],
  ['stay100: made anew when the source changes, and never a wrong page that says it is current', stayEngine],
  ['stay100: from a finished job to a page that stays true, a source that changed, and the repair', stayWhole],
  ['points100: a larger job is held to points that are proven', points100],
  ['repair100: a failed check repairs itself and done means proven', repair100],
  ['proof100: the self-repair as real models met it and a hand-over in one line', proof100],
  ['details10: the small things felt every day: typing lands in the box, one press answers, results drag out', details10],
  ['known100: Claude Code’s own notes in the team’s memory, and what is known about a project', known100],
  ['codexsave100: ChatGPT’s own program summarises earlier, and is handed back what matters (the real program, a scripted model)', codexsave100],
  ['saver100: long output in short form: no error lost, the whole always there, 200 made-up logs', saverOutside],
  ['saver100: what matters survives a shorter conversation, word for word', saverKept],
  ['long100: after a summary a chat’s own past is one search away', long100],
  ['saver100: what work costs and what was saved, in honest sums', saverSums],
  ['warm100: a large conversation at rest is kept at hand, and a new chat is briefed alike in every folder of one kind', warm100],
  ['lead100: a plain request starts on the mid-sized model, steps up for good at the first sign, and a picked model is never touched', lead100],
  ['time100: one line of time: back to every moment and on again with nothing of the person’s touched', time100],
  ['time100: anything in any order and still nothing of the person’s touched', (c) => time100(c, 'order')],
  ['engine10: a job outlives a crash and Stop wins and off means off', engine10],
  ['folder10: one waiting line for each project folder', folder10],
  ['join10: many hands and one result', (c) => join10(c, 'twelve')],
  ['join10: the app ends at every moment of a join', (c) => join10(c, 'killed')],
  ['join10: what the lead saves in the joined copy', (c) => join10(c, 'lead')],
  ['join10: Stop and taking turns without git', (c) => join10(c, 'stop')],
  ['join10: checks that fail twice take a part one model up', (c) => join10(c, 'twice')],
  ['nogit10: four at once in a folder without Git', (c) => nogit10(c, 'hands')],
  ['nogit10: where the parts still take turns', (c) => nogit10(c, 'turns')],
  ['nogit10: files and links and somebody at the same file', (c) => nogit10(c, 'files')],
  ['nogit10: the checks of the project before a part goes in', (c) => nogit10(c, 'red')],
  ['nogit10: the app ends at every moment of putting a part in', (c) => nogit10(c, 'ended')],
  ['nogit10: the app ends at every moment and the person goes on working', (c) => nogit10(c, 'at work')],
  ['lead10: the right number of hands for a request', lead10],
  ['copies10: a copy of the lead instead of a fresh helper, where several are wanted anyway', copies10],
  ['records10: the agents’ own conversation records are named, packed on a press and back by themselves', records10],
  ['tune10: it tunes itself to this person’s work', tune10],
  ['decide10: “You decide” and nobody is asked anything', decide10],
  ['decide10 hands: “You decide” with several at work whose parts join by themselves', decide10hands],
  ['away10: a job handed over and taken back in the morning', away10],
  ['later10 rules: when a wish may be worked on and with how much', laterRules],
  ['later10 fence: what an agent on a wish may do', laterFence],
  ['later10 nights: a made-up clock and the app ends at every step', laterNights],
  ['later10 app: a wish from the list to Take it', laterApp],
  ['owed10: a part of a job counts as done when its report was read', owed10],
  ...([0, 1, 2, 3].map((k) => [`night10 ${k + 1} of 4: a job of six hours through everything that can end it`, (c) => night10(c, k, 4)]) as [string, Checks][]),
  ['keys10 blanks: a key in every writing it takes on by itself', keysBlanks],
  ['keys10 safe: who may use a key and for what, and a lock that does not open', keysSafe],
  ['keys10 open: keys that lie in files are found and moved', keysOpen],
  ['keys10 commands: a program has its key and nothing it leaves behind does', keysCommands],
  ['keys10 in the app: asked once, and in no record', keysInApp],
  ['keys10 hooks: the own tools of Claude and ChatGPT', keysHooks],
  ['keys10 phone: a missing key is typed in at the computer only', keysPhone],
  ['runner10 rules: who goes first and with which rights', runnerRules],
  ['runner10 sweeps: what a killed keeper left is found and nothing else', runnerSweeps],
  ['runner10 commands: output and codes and one that never ends', runnerCommands],
  ['runner10 hung: programs of others that give no answer', runnerHung],
  ['runner10 limits: heavy commands and agents wait for room', runnerLimits],
  ['runner10 kills: the app ended at every step of a start', runnerKills],
  ['runner10 restarts: ended or running or lost', runnerRestarts],
  ['runner10 in the app: the agent is woken once and Stop ends all', runnerInApp],
  ['runner10 edges: a lost parent and hours alone and sleepers', runnerEdges],
  ['runner10 slow: a full computer and what a command left behind', runnerSlow],
  ['running10: everything that runs in one list and it says that it stopped', running10],
  ['runner10 while closed: what ended is told once', runnerClosed],
  ['storage10 room: a tight drive is cleaned of the app’s own things and the job goes on', storageRoom],
  ['storage10 in the app: a task on a drive without room gets its copy and one sentence', storageInApp],
  ['storage10 agents: their commands’ temporary files have a place of their own and an end', storageAgents],
  ['storage10 holding: on a full drive a big command waits and goes on by itself', storageHolding],
  ['storage10 folders: a new project goes beside the others and never gets a second folder', storageFolders],
  ['storage10 explains: what fills the drives in plain words with what it costs to get back', storageExplains],
  ['storage10 presses: other programs’ caches go by their own command and only what the drive shows is called freed', storagePresses],
  ['storage10 own: the person’s files go one at a time and survive every interruption', storageOwn],
  ['storage10 tasks: only the rows that changed are written and a crash finds them all', tasks10],
  ['storage10 attack: ended in the middle or changed or linked or locked: nothing is lost', storageAttack],
  ['attack10: the storage page never talks a person out of a file', attackStorage],
  ['attack10: the line of time never costs what it promised to keep', attackTime],
  ['keepsafe10: the storage page and the kept copies, the sisters of the ten', keepsafeStorage],
  ['keepsafe10: a way back whose drive is away, and files from outside', keepsafeTime],
  ['first100: the first start asks one thing and ends with something real', first100],
  ['clock901: the time limit of a task counts the work and not the waiting', clock901],
  ['honest10: what is done and left and what it waits for is one record on every screen', honest10],
  ['swift100: ten new parts and no more to read, to ask the disk or to tick than before', swift100],
  ['better100: a guide for the kind of thing that is asked for', better100],
  ['three10: three versions to choose from, looked over first, mixed and taken', three10],
  ['presses10: every button is pressed before the person sees the page: words and waiting and what goes to the repair', presses10],
  ['papers10 read: what is wrong with a document is read from its file', papersRead],
  ['papers10 told: the agent hears it and what is left goes to the repair', papersTold],
  ['find10 reads: days and kinds and small words, and the order of the list', findReads],
  ['find10 finds: everything in one list, nothing that is gone, and away again', findFinds],
  ['find10 opens: words made of words, and Enter at the right place', findOpens],
  ['folderask10 finds: PDF and Word and tables and talks and mails with the exact place', folderFinds],
  ['folderask10 hostile: keys stay out and a document can order nobody about', folderHostile],
  ['folderask10 thread: read beside the app and cleaned and forgotten', folderThread],
  ['folderask10 tool: one tool for code and papers and the numbers in Sources', folderTool],
  ['photos10 rows: words with places become a page, and back', photosRows],
  ['photos10 finds: pictures and scans answer like any other paper', photosFound],
  ['photos10 pace: gently, on battery not at all, and without recognition said so', photosPace],
  ['photos10 here: ten pages read by the recognition of this computer', photosHere],
  ['why10: every line knows which request it is from', why10],
  ['soon100: something to look at while it is written, its pictures with it, and a small project comes along', soon100],
  ['joins10 texts: two changes in one place join by themselves and a contradiction never does', joinsTexts],
  ['joins10 places: a copy that is brought back', (c) => joins10(c, 'copies')],
  ['joins10 places: the parts of a job', (c) => joins10(c, 'job')],
  ['joins10 places: the parts of a job in a folder without Git', (c) => joins10(c, 'plain')],
  ['joins10 places: two people on one project', (c) => joins10(c, 'two')],
  ['differ10: what is different between two moments, as it is seen and nothing else', differ10],
]
