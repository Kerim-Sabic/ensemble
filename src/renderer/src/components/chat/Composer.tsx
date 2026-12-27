import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowUp, ChevronDown, CornerDownLeft, FileText, Flame, Folder, Maximize2, MessageCircleQuestion, Minimize2, Repeat, Square, Target, TriangleAlert, X } from 'lucide-react'
import type { Attachment, Pace, WorkMode } from '@shared/types'
import { limitedWindow, videoOptions, type VideoChoice } from '@shared/video-accounts'
import { VideoReviewers } from './composer/VideoReviewers'
import { ReviewEstimate } from './composer/ReviewEstimate'
import { ResultLine, ResultPicker, useRequestResult } from './composer/RequestResult'
import { Along } from '../iui/Along'
import { GeminiReviewRow, useGeminiReview } from './composer/GeminiReview'
import { goalOpen, parseEvery } from '@shared/auto'
import { startsMessage } from '@shared/details'
import { Typed } from '@shared/decide'
import { localVideoOnly, nativeClip, selectedModel, videoFile, videoModel, asksNativeReview, requestsTimeline } from '@shared/astra'
import { shareable, soundFile, wholeFile, type SoundReach } from '@shared/media'
import { useShallow } from 'zustand/react/shallow'
import { agentKey, chatShown, focusOf, isBusy, leadOf, uiBus, useStore, useTeam, workingIn, type SendOptions } from '@/store'
import { localStatusQuestion } from '@shared/conversation'
import { api, baseName, cn, errorText, until } from '@/lib/util'
import { Kbd, Menu, Tip } from '../ui'
import { Orb } from '../Orb'
import { ModelPill } from './composer/ModelPill'
import { AddMenu, SendTo } from './composer/Add'
import { LeadHint } from './composer/LeadHint'
import { HowPill, ReadyChip, useSpeeds } from './composer/How'
import { AskAside, WhenMenu } from './composer/When'
import { outWords } from './composer/out'
import { offersSide, workGoesOn } from './composer/side'
import { WhereLine } from './composer/Where'
import { RoomLine } from './composer/Room'
import { WaysLine } from './composer/WaysLine'
import { asksWays } from '@shared/ways'
import { TightLine, useUsual } from './composer/Usual'
import { BetterLine } from './BetterLine'
import { GoalOptions, LoopOptions } from './composer/Options'
import { runsMax, showsModelPicker } from './composer/modes'
import { ComposerPopup, LIST_ID, optionId, type Popup } from './composer/Popup'
import { addRecentCommand, askedFor, commandRows, readRecentCommands, RECENT_COMMANDS, thingsFor, thingText, type Asked } from './composer/commands'
import { ERROR_FILE, ERROR_IN_FILE, pasteOffer, pasteWords, stillFits, type PasteOffer } from './composer/paste'
import { useNames } from './composer/useNames'
import { NudgeChip, PasteChip, PreviewChip, UndoChip } from './composer/Chips'
import { LATER_PREVIEW, NO_EXTRAS, commandOf, goalOf, gocrazyAllowed, loopOf, nudgeOf, previewOf, type Extras } from './composer/extras'
import { openGithub } from '../github/FromGithub'
import { openWatchEditor, useWatches } from '../watches/state'
import { goNeedsMe, wantInput } from '@/lib/goto'
import { wants } from '@/lib/travel'
import { putOff, saysLater, useCanWait } from '../wishes/state'
import { askSide, closeSide, openSide, setSideDraft, takeIntoChat, useSide } from '../side/thread'
import { tellText } from '@shared/side'
import './composer/ultra'
import { useBoxStops } from './composer/stop'
import { startVoice, VoiceButton } from './composer/VoiceButton'
import { VOICE_READY_KEY } from './composer/voice'
import { useClipSizes } from './composer/useClipSizes'
import { usePrepare } from './composer/usePrepare'
import { attachmentsFrom } from './composer/files'
import { plainFile } from '@shared/tools'
import { viewFrom } from '../Viewer'
import { NATIVE_VIDEO_BYTES, distinctNames, readiness, readinessLines, sizeLabel } from '@shared/clip-readiness'
import { olderWords, resumeWords } from '@shared/review-progress'
import { draftLine, drafts, failedTarget, hasBox, isNewSlot, newSlot, onSlotChange, restoreMode, type Draft } from './drafts'
import { ArrivedLine } from './MoveMessage'
import { joinDictation, type Heard } from './composer/voice-commands'
import { began, Done, rendered, useRenderTime } from '@/lib/perf'
import { MOVE } from '@/lib/motion'

/** Lets other parts of the screen put text into the message box. */
export const composerBus = new EventTarget()
/** Puts words (and the files that went with them) into the message box. Files come back without any review approval: that is given again for each message. */
export const seedComposer = (text: string, attachments?: Attachment[]): void =>
  void composerBus.dispatchEvent(new CustomEvent('seed', { detail: attachments?.length ? { text, attachments } : text }))

/**
 * A Work move (src/shared/work.ts) into the message box, for the person to read, change and send. Whatever was
 * in the box is set aside above it first, never overwritten; files, a way of working or a goal are not carried.
 * `requestId` is the request it follows up: sent with the message, the lead then gets the app's record of it.
 */
export const seedWork = (chatId: string, text: string, requestId: string): void =>
  void composerBus.dispatchEvent(new CustomEvent('seed-work', { detail: { chatId, text, requestId } }))

/**
 * Picking clips of a native review up again (ReviewCheckpoint, or a receipt from before checkpoints): plain words go
 * in the box with the files the engine verified, a draft already there is set aside above it, and no approval comes
 * with them. The box then says what the message still needs: Native review and Full timeline + sound, chosen again.
 * Nothing here says where a clip restarts: the engine finds that in its own record when the message is sent.
 */
export const seedReview = (chatId: string, text: string, put: ResumeSeed): void =>
  void composerBus.dispatchEvent(new CustomEvent('seed-review', { detail: { chatId, text, ...put } }))

/** What a resume puts in the box besides its words: the verified files (unapproved), which clips they are, and what was left out. */
export interface ResumeSeed {
  clips: number[]
  files: { name: string; path: string; kind: 'file' }[]
  left: { n: number; why: string }[]
  /** The account the earlier review was with: on another one, nothing of it applies. */
  by?: string
  /** For one clip, where its record says each stream restarts: shown beside the box, never sent. */
  from?: { picture?: number; sound?: number }
  /** From a receipt made before checkpoints: what its words list, and nothing about which file is which. */
  older?: { clips: number; complete: number }
}

/** A resume in each message box, while the message it filled is there (this window only; nothing of it is saved or sent). */
const resumesKept = new Map<string, ResumeSeed>()

/** The words the app itself puts in the box for a resume: a box holding only these was not written by the person. */
const SEEDED = [resumeWords(1), resumeWords(2), olderWords(1), olderWords(2)]

/** Why a clip was not put back, in plain words. */
const LEFT_WHY: Record<string, string> = {
  'changed or missing': 'the file has changed or is no longer there',
  'not recorded': 'the earlier review kept no link to its file',
  'not found': 'the message it was attached to is no longer here',
  ambiguous: 'it is the same file as another clip',
}

/** Clips from one of the person's earlier messages, added to the box as plain attachments (approved again for the new message). */
export const reuseFiles = (chatId: string, files: { name: string; path: string; kind: 'file' }[]): void =>
  void composerBus.dispatchEvent(new CustomEvent('reuse-files', { detail: { chatId, files } }))

// What you were typing in each chat, and for a new chat in each project, survives switching away and back,
// and a restart, with what goes with it (drafts.ts).

const stored = (key: string): string | null => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/** The box is the person's own: it wears the app's colour, whoever it writes to and whoever is at work. */
const BOX_COLOUR = {
  '--a1': 'var(--action)',
  '--a2': 'var(--action)',
  '--a-soft': 'color-mix(in oklab, var(--action) 9%, transparent)',
  '--a-line': 'color-mix(in oklab, var(--action) 28%, transparent)',
} as CSSProperties

const sameAsk = (a: Asked | null, b: Asked | null): boolean => a === b || (!!a && !!b && a.kind === b.kind && a.q === b.q && a.from === b.from && a.to === b.to)

/** A message needs about this much to it before it is worth improving. */
const ENHANCE_MIN = 12

/** What Esc is for before the work: anything open over it. */
const OVER = '[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"]'

/** One for the message box, wherever it is shown next: going to another view and back does not make a pasted text a typed one. */
const boxWords = new Typed()
const seenSlots = new Set<string>()
/** A draft from before this start may have been pasted: nobody knows any more. One short line is the person's own, as always. */
const fromBefore = (slot: string, text: string | undefined): void => {
  if (text && !seenSlots.has(slot)) boxWords.add(text)
  seenSlots.add(slot)
}

export function Composer() {
  began('Composer')
  rendered('Composer')
  useRenderTime('Composer')
  // For measuring how often the message box draws (a step script sets window.__renders).
  const probe = (window as { __renders?: Record<string, number> }).__renders
  if (probe) probe.composer = (probe.composer || 0) + 1
  const chatId = useStore((s) => s.chatId)
  const accounts = useStore((s) => s.accounts)
  // Everyone who can be written to here: the accounts, and the agents that were started in this chat.
  const team = useTeam()
  const statuses = useStore((s) => s.statuses)
  // Of everyone's use only who is out: the numbers themselves change all the time, and nothing here shows them.
  const limits = useStore(
    useShallow((s) => {
      const out: Record<string, ReturnType<typeof limitedWindow>> = {}
      for (const id in s.usage) {
        const w = limitedWindow(s.usage[id])
        if (w) out[id] = w
      }
      return out
    }),
  )
  const focusId = useStore(focusOf)
  const leadId = useStore((s) => leadOf(s)?.id)
  // Another lead picked for this new chat only: whose place it takes.
  const insteadOf = useStore((s) => {
    const usual = !s.chatId && s.draftLead ? leadOf(s, null, true) : undefined
    return usual && usual.id !== leadOf(s)?.id ? usual.name : undefined
  })
  // Only what the box shows of the agent's state, so its every new activity line does not redraw the box.
  const busy = useStore((s) => isBusy(s.chatId && focusId ? s.agents[agentKey(s.chatId, focusId)] : undefined))
  const stateSuggestion = useStore((s) => (s.chatId && focusId ? s.agents[agentKey(s.chatId, focusId)]?.suggestion : undefined))
  const errored = useStore((s) => !!s.chatId && !!focusId && s.agents[agentKey(s.chatId, focusId)]?.phase === 'error')
  // Anyone at work in this chat, not only whoever the box is writing to: Stop stays in reach.
  const working = useStore((s) => workingIn(s, s.chatId))
  const boxStops = useBoxStops()
  const leadBusy = useStore((s) => {
    const lead = leadOf(s)?.id
    return !!s.chatId && !!lead && isBusy(s.agents[agentKey(s.chatId, lead)])
  })
  const hasGoal = useStore((s) => goalOpen(s.chats.find((c) => c.id === s.chatId)?.goal))
  const chatUltra = useStore((s) => !!s.chats.find((c) => c.id === s.chatId)?.ultra)
  const chatPace = useStore((s) => s.chats.find((c) => c.id === s.chatId)?.pace ?? null)
  const chatDecides = useStore((s) => !!s.chats.find((c) => c.id === s.chatId)?.youDecide)
  /** What in the box was typed, and what came from somewhere else: only their own words can say "you decide". */
  const typed = useRef(boxWords)
  const speeds = useSpeeds()
  const storeUltra = useStore((s) => s.setUltra)
  const settings = useStore((s) => s.settings)
  const setFocus = useStore((s) => s.setFocus)
  const send = useStore((s) => s.send)
  const setModal = useStore((s) => s.setModal)
  const run = useStore((s) => s.run)
  const toast = useStore((s) => s.toast)

  // A chat keeps its own draft; a new chat keeps one per project, so words and files written for one project
  // never wait, ready to send, in a new chat that opens on another.
  const windows = useStore((s) => s.env.platform === 'win32')
  const draftCwd = useStore((s) => s.draftCwd)
  const carry = useStore((s) => s.draftCarry)
  const slot = chatId || newSlot(draftCwd, windows)
  const [text, setText] = useState(() => drafts.load(slot, chatId ? undefined : draftCwd)?.text || '')
  useEffect(() => fromBefore(slot, drafts.get(slot)?.text), [slot])
  const [attachments, setAttachments] = useState<Attachment[]>(() => drafts.get(slot)?.attachments || [])
  const [extras, setExtras] = useState<Extras>(() => drafts.get(slot)?.extras || NO_EXTRAS)
  // Ultra belongs to the chat and stays on until turned off. Before the chat exists, the draft keeps it.
  const ultra = chatId ? chatUltra : extras.ultra
  // What was written before it was improved, while it can still be put back.
  const [undo, setUndo] = useState<string | null>(() => drafts.get(slot)?.undo ?? null)
  // The chat whose message is being improved right now. The result goes back to that chat's draft.
  const [improving, setImproving] = useState<string | null>(null)
  const enhancing = improving === slot
  // The message in the box was taken back from the queue to be changed.
  const [recalled, setRecalled] = useState(false)
  // The box holds a Work move for this request (seedWork): sent with it, the lead gets the record of that work.
  const [workRef, setWorkRef] = useState<{ slot: string; requestId: string } | null>(null)
  // Emptied, or another chat shown: it is no longer that follow-up.
  useEffect(() => {
    if (workRef && (workRef.slot !== slot || !text.trim())) setWorkRef(null)
  }, [workRef, slot, text])
  // The box holds a resumed native review (seedReview): it shows what the message still needs. Kept per message box
  // for this window, so coming back to the chat still shows it. It carries nothing that is sent.
  const [resumeRef, setResumeRef] = useState<(ResumeSeed & { slot: string }) | null>(() => {
    const kept = resumesKept.get(slot)
    return kept ? { ...kept, slot } : null
  })
  // Gemini queues unless the person chooses to steer this particular reply.
  const [timing, setTiming] = useState<{ key: string; after: boolean } | null>(null)
  // Esc put away the list of commands or teammates for what is typed now.
  const [popupOff, setPopupOff] = useState<string | null>(null)
  const [at, setAt] = useState(0)
  // The "/" or "@" being typed at the cursor.
  const [asked, setAsked] = useState<Asked | null>(null)
  // What was just pasted, while what one usually does with it is offered.
  const [paste, setPaste] = useState<PasteOffer | null>(null)
  const pasted = useRef('')
  const ref = useRef<HTMLTextAreaElement>(null)
  const card = useRef<HTMLDivElement>(null)
  // While a question on the side is open, its box is the one box on the screen: this one keeps its place, unseen.
  const sideOpen = useSide((s) => !!chatId && s.open === chatId)
  // An answer from the side, going with the next message.
  const taken = useSide((s) => (chatId ? s.taken[chatId] : undefined))
  const slotRef = useRef(slot)
  // What the box holds right now, for a Work move arriving from outside (it never overwrites what is there).
  const textRef = useRef(text)
  textRef.current = text
  const filesRef = useRef(attachments)
  filesRef.current = attachments
  const extrasRef = useRef(extras)
  extrasRef.current = extras
  slotRef.current = slot

  const patch = useCallback((p: Partial<Extras>) => setExtras((x) => ({ ...x, ...p })), [])

  // An agent that was sent home is no longer on the team, but what it did can still be read.
  const former = useStore((s) => (focusId ? s.members[focusId] : undefined))
  const target = team.find((a) => a.id === focusId) || former
  const draftFolder = useStore((s) => s.draftFolder)
  usePrepare(chatId, target?.id, text, !chatId && extras.mode === 'chat' && !extras.kind && !ultra && !attachments.length ? { cwd: draftCwd, folderId: draftFolder } : null)
  const reply = useStore(s => chatId && focusId ? s.agents[agentKey(chatId, focusId)]?.runId : undefined)
  const timingKey = JSON.stringify([slot, focusId, target?.provider, busy, reply])
  const afterReply = timing?.key === timingKey ? timing.after : target?.provider === 'gemini'
  useEffect(() => { setTiming(t => t?.key === timingKey ? t : null) }, [timingKey])
  const lead = team.find((a) => a.id === leadId)
  const gone = !!target?.spawned?.gone
  const signedOut = target ? statuses[target.id]?.state === 'signed-out' : false
  const limited = target ? limits[target.id] : undefined
  const hasClips = attachments.some(a => videoFile(a.path))
  const supportsClips = attachments.some(a => nativeClip(a.path))
  const currentModel = selectedModel(target && statuses[target.id]?.models, target?.model)
  const [showReviewers, setShowReviewers] = useState(false)
  const [choice, setChoice] = useState<(VideoChoice & { slot: string; original?: string }) | null>(null)
  const oneOff = choice && choice.slot === slot && choice.id === target?.id && choice.original === currentModel?.value
    ? videoOptions(statuses[choice.id]).find(m => m.value === choice.model) : undefined
  const reviewModel = oneOff || currentModel
  const videoAccount = supportsClips && target?.provider === 'chatgpt' && videoModel(reviewModel) ? target.id : undefined
  const [videoState, setVideoState] = useState<'checking' | 'ready' | 'unavailable' | 'unknown'>('checking')
  const [approved, approve] = useState<string[]>([])
  const [timelineChoice, setTimelineChoice] = useState<boolean>()
  const timeline = timelineChoice ?? requestsTimeline(text)
  const single = !extras.kind && !hasGoal && !text.trim().startsWith('/') && !text.trim().startsWith('@')
  // The chat itself may keep media on this computer (a request carried over from earlier messages).
  const chatOffline = useStore((s) => !!chatId && !!s.chats.find((c) => c.id === chatId)?.videoOffline)
  const offline = hasClips && (localVideoOnly(text) || chatOffline)
  const canChoose = supportsClips && single && !offline
  const eligible = !!videoAccount && canChoose && !limited && !gone && statuses[videoAccount]?.state === 'ready'
  useEffect(() => {
    if (!canChoose || !oneOff) setChoice(null)
    if (!canChoose) setShowReviewers(false)
  }, [canChoose, oneOff])
  useEffect(() => {
    approve([])
    setTimelineChoice(undefined)
  }, [slot, attachments, videoAccount, reviewModel?.value, eligible])
  useEffect(() => {
    if (!videoAccount || !eligible) return
    let live = true
    setVideoState('checking')
    void api.videoCapability(videoAccount).then(result => { if (live) setVideoState(result) }, () => { if (live) setVideoState('unknown') })
    return () => { live = false }
  }, [videoAccount, eligible, videoAccount && statuses[videoAccount]?.checkedAt])
  const offerReview = eligible && (videoState === 'ready' || videoState === 'unknown')
  // Sound files: how the selected model (or one chosen for this message) can hear them, and which ones may be sent.
  // Gemini takes a video or a PDF the same way, after the same yes.
  const sounds = attachments.filter(a => soundFile(a.path) || (target?.provider === 'gemini' && wholeFile(a.path)))
  const [heardOk, allowHearing] = useState<string[]>([])
  const [hearWith, setHearWith] = useState<string | null>(null)
  const [reach, setReach] = useState<SoundReach | null>(null)
  // On a ChatGPT account whose own model cannot hear, a model it offers that can (for this message only).
  const hearer = target?.provider === 'chatgpt' ? statuses[target.id]?.models?.find(m => m.value && m.value !== 'default' && m.inputModalities?.includes('audio')) : undefined
  const hearingModel = hearWith || oneOff?.value || currentModel?.value
  const canHear = !!reach?.model && (!hearingModel || reach.model === hearingModel) && (reach.route !== 'local' || !!reach.files) && single && !localVideoOnly(text) && !chatOffline && !limited && !gone && !signedOut
  // A consent is for one model as well: a new target, files or model asks again.
  useEffect(() => {
    allowHearing([])
    setHearWith(null)
  }, [slot, target?.id, attachments, target?.model, oneOff?.value])
  useEffect(() => {
    allowHearing([])
  }, [hearingModel, canHear])
  useEffect(() => {
    if (!sounds.length || !target) return setReach(null)
    let live = true
    setReach(null)
    void api.soundReach(target.id, hearingModel).then(r => { if (live) setReach(r) }, () => { if (live) setReach(null) })
    return () => { live = false }
  }, [sounds.length, target?.id, target?.model, hearingModel])
  // Gemini media review (Google's API, through its connector): opt-in per message, never by default. A file goes one
  // way only: a file picked for Gemini is not also approved for OpenAI video or hearing, and the reverse.
  const geminiAllowed = single && extras.mode === 'chat' && !commandOf(text.trim()) && !!target && !gone && !signedOut && !limited
  const gemini = useGeminiReview({ text, attachments, target, model: currentModel?.value, slot, allowed: geminiAllowed, offline: chatOffline || localVideoOnly(text), taken: [...approved, ...heardOk] })
  const geminiFiles = gemini.sources.flatMap(s => s.path && gemini.picked.includes(s.key) ? [s.path] : [])
  const otherSounds = sounds.filter(s => !geminiFiles.includes(s.path))
  const wholes = otherSounds.some(s => wholeFile(s.path))
  // A film the agent itself can be given: nothing then says that it only gets the file's name.
  const takesFilm = (path: string): boolean => canHear && !!reach && shareable(path, reach)
  // Every clip native review can take, for one "review all" choice (10 clips need not be 10 ticks).
  const reviewable = offerReview ? attachments.filter(a => nativeClip(a.path) && !geminiFiles.includes(a.path)).map(a => a.path) : []
  const allApproved = reviewable.length > 0 && reviewable.every(p => approved.includes(p))
  // The words ask for a native review: say so plainly while nothing is approved, so it is never quietly done with local tools.
  const askedNative = hasClips && asksNativeReview(text)
  // The model the agent's reply under way runs on. Approved clips join that reply only when it is already the review model.
  const agentModel = useStore((s) => (s.chatId && focusId ? s.agents[agentKey(s.chatId, focusId)]?.model : undefined))
  const reviewing = offerReview && approved.some(p => reviewable.includes(p))
  const clipList = hasClips && attachments.length > 3
  const reviewJoins = reviewing && busy && !!reviewModel?.value && agentModel === reviewModel.value
  // Native video readiness: the size of each clip that could go to native review, read locally once; advice only.
  const readyClips = canChoose && videoAccount ? attachments.filter(a => nativeClip(a.path) && !geminiFiles.includes(a.path)) : []
  const clipSizes = useClipSizes(readyClips.map(a => a.path))
  const sizeOf = (path: string) => clipSizes[readyClips.findIndex(a => a.path === path)]
  // Files that share a name are told apart by their folder, wherever they are named.
  const fileLabels = useMemo(() => distinctNames(attachments), [attachments])
  const labelOf = (path: string): string => fileLabels[attachments.findIndex(a => a.path === path)] ?? baseName(path)
  const ready = readinessLines(readiness(readyClips.map(a => ({ name: labelOf(a.path) })), clipSizes, reviewing && timeline))
  const planning = supportsClips ? attachments.filter(a => nativeClip(a.path) && !geminiFiles.includes(a.path))
    .map(a => ({ path: a.path, label: labelOf(a.path) })) : []
  // Only a running ChatGPT reply on the approved model can accept a listen request.
  // Gemini needs a fresh prompt because the audio travels with it.
  const soundWaits = canHear && heardOk.length > 0 && busy && (target?.provider !== 'chatgpt' || reach.model !== agentModel)
  useEffect(() => {
    if (videoState === 'unavailable') approve([])
  }, [videoState])
  const suggestion = !text && !busy && attachments.length === 0 && !extras.kind ? stateSuggestion : undefined

  const command = useMemo(() => commandOf(text), [text])
  const localAllowed = useStore(s => {
    const c = s.chats.find(c => c.id === s.chatId)
    return !!c && !c.shared && !c.watchId && !Object.values(s.agents).some(a => a.chatId === c.id && a.phase === 'waiting')
  })
  const activity = command?.kind === 'progress' || (!command && !ultra && !hasGoal && working > 0 && localAllowed &&
    !extras.kind && !attachments.length && !workRef && focusId === leadId &&
    (extras.mode === 'quick' || extras.mode === 'chat' && settings.quickReplies === true) && localStatusQuestion(text))
  const privateComposer = useStore(s => {
    const chat = s.chats.find(c => c.id === s.chatId)
    return !chat || (!chat.shared && !chat.watchId && !chat.recovery)
  })
  const canPickResult = single && privateComposer && !activity && !workRef && !!text.trim() && !command &&
    target && target.id === leadId && !target.spawned && target.provider !== 'operator' && !signedOut && !gone && !limited &&
    extras.mode === 'chat' && !ultra
  const result = useRequestResult(canPickResult && target ? JSON.stringify([slot, target.id, currentModel?.value, target.effort,
    attachments, approved, heardOk, gemini.picked, hearingModel, timeline, chatOffline]) : null, text)
  const canWait = useCanWait()
  const waits = canWait && !extras.kind && !!saysLater(text)
  const preview = useMemo(() => (waits ? LATER_PREVIEW : previewOf(activity ? { kind: 'progress' } : command, ultra)), [activity, command, ultra, waits])
  const nudge = useMemo(() => (extras.kind || extras.nudgeOff || command ? null : nudgeOf(text)), [text, extras.kind, extras.nudgeOff, command])
  // A goal is the lead's to carry: whoever is selected, it goes to them.
  const notLead = extras.kind === 'goal' && !!target && !!leadId && target.id !== leadId

  // When whoever you are writing to has run dry, the best person to take over.
  const standIn = useMemo(() => {
    if (!limited || !target) return undefined
    // Anyone signed in with allowance left can take over; a Claude account first when there is one.
    const able = accounts.filter((a) => a.enabled && a.id !== target.id && statuses[a.id]?.state === 'ready' && !limits[a.id])
    return able.find((a) => a.provider === 'claude') || able[0]
  }, [limited, target, accounts, statuses, limits])

  // Messages kept beside the box in this slot: one that did not send, or a folder's earlier draft.
  const draftSig = useSyncExternalStore(drafts.subscribe, drafts.signature)
  const aside = useMemo(() => (void draftSig, drafts.get(slot)?.aside || []), [draftSig, slot])
  const putBack = (i: number): void => {
    const one = drafts.takeAside(slot, i)
    if (!one) return
    const had = drafts.get(slot)
    // Whatever is in the box now is set aside in its place: putting back never drops or joins anything.
    if (hasBox({ text, attachments, extras })) drafts.setAside(slot, { text, attachments, extras, why: 'earlier', moves: had?.moves })
    // Which moved messages are in the box goes with the words, before they are drawn.
    drafts.set(slot, { text: one.text, attachments: one.attachments, extras: one.extras, undo: null, moves: one.moves || [], ...(isNewSlot(slot) ? { cwd: draftCwd } : {}) })
    setText(one.text)
    setAttachments(one.attachments)
    setExtras(one.extras)
    setUndo(null)
    focusEnd()
  }

  /**
   * A slot whose box is empty and that holds a message that did not send: the newest such message goes back into
   * the box it was written in (with its own files and options), and the person is told. It is never sent by itself,
   * and never lands on words typed since.
   */
  const backInBox = useCallback(
    (at: string, d: Draft | undefined): Draft | undefined => {
      if (!d || hasBox(d) || !d.aside?.length) return d
      let i = -1
      for (let j = d.aside.length - 1; j >= 0 && i < 0; j--) if (d.aside[j].why === 'failed') i = j
      if (i < 0) return d
      const one = drafts.takeAside(at, i)
      if (!one) return d
      drafts.set(at, { ...d, text: one.text, attachments: one.attachments, extras: one.extras, undo: null, moves: one.moves, aside: drafts.get(at)?.aside || [] })
      toast('A message you wrote here did not send. It is back in the box, unsent.', 'warn')
      return drafts.get(at)
    },
    [toast],
  )

  // Swap drafts when the chat changes, or the project of a new chat. A folder picked for the message being
  // written takes the message along; a new chat opened on another project shows that project's own draft.
  const prevSlot = useRef(slot)
  const carried = useRef(carry?.seq ?? 0)
  // In the first drawing after a swap the box still holds the old draft: it must not be saved under the new slot.
  const swapping = prevSlot.current !== slot
  // The resume line belongs to the message the action filled, not to the box: it shows while one of the files it put
  // back is still attached (or, when it put none back, while there are words), so a draft set aside or put back in
  // its place never wears it. It goes for good once the box is empty.
  useEffect(() => {
    if (swapping) return
    const kept = resumesKept.get(slot)
    const live = !!kept && (kept.files.length ? attachments.some((a) => kept.files.some((f) => f.path === a.path)) : !!text.trim())
    if (live) {
      if (!resumeRef || resumeRef.slot !== slot) setResumeRef({ ...kept!, slot })
      return
    }
    if (resumeRef) setResumeRef(null)
    if (kept && !text.trim() && !attachments.length) resumesKept.delete(slot)
  }, [resumeRef, slot, text, attachments, swapping])
  useEffect(() => {
    if (prevSlot.current === slot) return
    const from = prevSlot.current
    prevSlot.current = slot
    const action = onSlotChange(from, slot, carry, carried.current, windows)
    carried.current = carry?.seq ?? 0
    if (action === 'carry' && drafts.carry(from, slot, carry!.to) === 'kept-both')
      toast('Your message moved to this folder. The draft it already had is kept just above the box: put it back whenever you like.')
    const d = backInBox(slot, drafts.load(slot, isNewSlot(slot) ? draftCwd : undefined))
    setText(d?.text || '')
    setAttachments(d?.attachments || [])
    setExtras(d?.extras || NO_EXTRAS)
    setUndo(d?.undo ?? null)
    setRecalled(false)
    setPopupOff(null)
    setAsked(null)
    setPaste(null)
    ref.current?.focus()
  }, [slot, carry, windows, toast, draftCwd, backInBox])
  // Opened on a slot whose box is empty and that holds a message that did not send: it comes back into the box.
  useEffect(() => {
    if (hasBox({ text, attachments, extras })) return
    const d = backInBox(slot, drafts.get(slot))
    if (!d || !hasBox(d)) return
    setText(d.text)
    setAttachments(d.attachments)
    setExtras(d.extras)
    // Once, when the box first shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (swapping) return
    const was = drafts.get(slot)
    if (was && was.text === text && was.attachments === attachments && was.extras === extras && was.undo === undo) return
    if (!was && !text && !attachments.length && extras === NO_EXTRAS && !undo) return
    drafts.set(slot, { text, attachments, extras, undo, ...(isNewSlot(slot) ? { cwd: draftCwd } : {}) })
  }, [slot, text, attachments, extras, undo, swapping, draftCwd])

  const focusEnd = useCallback((): void => {
    requestAnimationFrame(() => {
      const el = ref.current
      if (!el) return
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    })
  }, [])

  /** Other words are about to take the box. A message that was moved here is never written over: it waits above the box. */
  const keepMoved = useCallback((): void => {
    const box = { text: textRef.current, attachments: filesRef.current, extras: extrasRef.current }
    const moves = drafts.get(slotRef.current)?.moves
    if (!moves?.length || !hasBox(box)) return
    drafts.setAside(slotRef.current, { ...box, why: 'earlier', moves })
    drafts.clearBox(slotRef.current)
    setAttachments([])
    setExtras(NO_EXTRAS)
    toast('Your message is kept above the box.')
  }, [toast])

  useEffect(() => {
    const onSeed = (e: Event): void => {
      const detail = (e as CustomEvent<string | { text: string; attachments: Attachment[] }>).detail
      const seed = typeof detail === 'string' ? detail : detail.text
      keepMoved()
      // A message taken back from the queue brings its files; a native review is approved again before it goes.
      if (typeof detail !== 'string') setAttachments(detail.attachments.map(plainFile))
      // A bare "/goal ", "/loop 15m " or "/plan " from a starter turns the switch on instead,
      // so the options are there to see and the message is written in plain words.
      const bare = /^\/(goal|loop|plan|quick|direct|thorough|council|research)(?:\s+(\S+))?\s*$/i.exec(seed)
      const pace = bare?.[2] ? parseEvery(bare[2]) : undefined
      if (bare && (!bare[2] || (bare[1].toLowerCase() === 'loop' && pace))) {
        const name = bare[1].toLowerCase()
        setExtras((x) =>
          name === 'goal' ? { ...x, kind: 'goal' } : name === 'loop' ? { ...x, kind: 'loop', every: pace ?? x.every } : { ...x, mode: name as WorkMode },
        )
        setText('')
      } else {
        // A starter is the app's own words. A message taken back from the queue was heard when it was sent.
        typed.current.add(seed)
        setText(seed)
      }
      setUndo(null)
      focusEnd()
    }
    // An explicit Studio handoff appends to the open draft. Never send it or inherit a clip approval.
    const onReview = (e: Event): void => {
      const data = (e as CustomEvent<{ chatId: string | null; text: string; file?: Attachment }>).detail
      if (data.chatId !== chatId || e.defaultPrevented) return
      e.preventDefault()
      typed.current.add(data.text)
      setText(prev => prev ? prev + '\n\n' + data.text : data.text)
      const file = data.file
      if (file) setAttachments(files => [...files.filter(f => f.path !== file.path), file])
      approve([])
      setUndo(null)
      focusEnd()
    }
    composerBus.addEventListener('studio-review', onReview)
    const onWork = (e: Event): void => {
      const d = (e as CustomEvent<{ chatId: string; text: string; requestId: string }>).detail
      if (!d || d.chatId !== chatId) return
      const box = { text: textRef.current, attachments: filesRef.current, extras: extrasRef.current }
      if (hasBox(box)) {
        drafts.setAside(slotRef.current, { ...box, why: 'earlier', moves: drafts.get(slotRef.current)?.moves })
        drafts.clearBox(slotRef.current)
        toast('Your message is kept above the box.')
      }
      setText(d.text)
      setAttachments([])
      setExtras(NO_EXTRAS)
      setUndo(null)
      setWorkRef({ slot: slotRef.current, requestId: d.requestId })
      focusEnd()
    }
    composerBus.addEventListener('seed-work', onWork)
    const onResume = (e: Event): void => {
      const d = (e as CustomEvent<ResumeSeed & { chatId: string; text: string }>).detail
      if (!d || d.chatId !== chatId) return
      const box = { text: textRef.current, attachments: filesRef.current, extras: extrasRef.current }
      // An earlier Resume still in the box exactly as the app put it there (its words, its files, nothing added) is
      // replaced: nothing of the person's is in it. Anything they wrote or attached is set aside, as always.
      const was = resumesKept.get(slotRef.current)
      const untouched = !!was && SEEDED.includes(box.text.trim()) && box.attachments.length === was.files.length && box.attachments.every((a) => was.files.some((f) => f.path === a.path)) && !hasBox({ text: '', attachments: [], extras: box.extras })
      if (hasBox(box) && !untouched) {
        drafts.setAside(slotRef.current, { ...box, why: 'earlier', moves: drafts.get(slotRef.current)?.moves })
        drafts.clearBox(slotRef.current)
      }
      setText(d.text)
      // Only files the engine verified come with it, as plain attachments: each is approved again for this message.
      setAttachments(d.files.map(plainFile))
      setExtras(NO_EXTRAS)
      setUndo(null)
      setWorkRef(null)
      const seed: ResumeSeed = { clips: d.clips, files: d.files, left: d.left, by: d.by, from: d.from, older: d.older }
      resumesKept.set(slotRef.current, seed)
      setResumeRef({ ...seed, slot: slotRef.current })
      focusEnd()
    }
    composerBus.addEventListener('seed-review', onResume)
    const onReuse = (e: Event): void => {
      const d = (e as CustomEvent<{ chatId: string; files: { name: string; path: string; kind: 'file' }[] }>).detail
      if (!d || d.chatId !== chatId || !d.files.length) return
      setAttachments((now) => [...now, ...d.files.filter((f) => !now.some((a) => a.path === f.path)).map(plainFile)])
      focusEnd()
    }
    composerBus.addEventListener('reuse-files', onReuse)
    // Files dropped anywhere in the window (DropFiles).
    const onFiles = (e: Event): void => {
      const files = (e as CustomEvent<Attachment[]>).detail
      if (!files?.length || e.defaultPrevented) return
      e.preventDefault()
      setAttachments((now) => [...now, ...files.filter((f) => !now.some((a) => a.path === f.path))])
      focusEnd()
    }
    composerBus.addEventListener('add-files', onFiles)
    composerBus.addEventListener('seed', onSeed)
    uiBus.addEventListener('focus-composer', focusEnd)
    return () => {
      composerBus.removeEventListener('seed', onSeed)
      composerBus.removeEventListener('seed-work', onWork)
      composerBus.removeEventListener('seed-review', onResume)
      composerBus.removeEventListener('reuse-files', onReuse)
      composerBus.removeEventListener('add-files', onFiles)
      composerBus.removeEventListener('studio-review', onReview)
      uiBus.removeEventListener('focus-composer', focusEnd)
    }
  }, [focusEnd, chatId, keepMoved])

  // A long draft: the box can grow to most of the window, and back. It goes back by itself once the box is empty.
  const [tall, setTall] = useState(false)
  const [overflow, setOverflow] = useState(false)
  const fit = useCallback(() => {
    const el = ref.current
    if (!el) return
    const cap = tall ? Math.round(window.innerHeight * 0.6) : 240
    el.style.height = '0px'
    el.style.height = `${Math.min(el.scrollHeight, cap)}px`
    setOverflow(el.scrollHeight > 240)
  }, [tall])
  // A narrower box needs more lines: a panel opened beside the chat, or the window made smaller.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let width = el.clientWidth
    const seen = new ResizeObserver(() => {
      if (el.clientWidth === width) return
      width = el.clientWidth
      fit()
    })
    seen.observe(el)
    return () => seen.disconnect()
  }, [fit])

  // Steering: the person's words reach the agent's work under way. Plain words only: a goal, a loop,
  // a way of working or a command is sent the usual way.
  const steerable = busy && !!chatId && !result.value && !activity && !extras.kind && extras.mode === 'chat' && !commandOf(text.trim()) && !gone && !signedOut &&
    !(target?.provider === 'gemini' && (attachments.length || text.trimStart().startsWith('/') || workRef?.slot === slot))

  /** Asks on the side of this chat, or only opens it. The work is not touched. False: it holds files, which only the work can take. */
  const onTheSide = useCallback((question: string): boolean => {
    if (!chatId) return false
    if (question && attachments.length) {
      toast('Files cannot go with a question on the side. Your files are still here.', 'warn')
      return false
    }
    // The box is emptied where it is kept too. Only opened: what is in it waits there.
    if (question) drafts.clearBox(slot)
    openSide(chatId)
    // One that could not be asked waits in the box there.
    if (question) void askSide(chatId, question).then((ok) => ok || setSideDraft(chatId, question))
    return true
  }, [chatId, attachments.length, toast, slot])

  /** On the list of what can wait, instead of now. The words stay in the box when it could not be put there. */
  const forLater = useCallback(async (words: string) => {
    if (await putOff(words, { chatId, files: attachments.length })) {
      setText('')
      setUndo(null)
      drafts.clearBox(slot)
    }
  }, [chatId, attachments.length, slot])

  const submit = useCallback(async (wait = false) => {
    // Keep a local activity check local even when the last worker finishes just before Send.
    if (activity && attachments.length) {
      toast('Use /progress without files. Your attachments are still here.', 'warn')
      return
    }
    let body = activity ? '/progress' : text.trim()
    if (!body && !attachments.length && !taken) return
    // "/loop 15m" and nothing more would start a loop whose whole job is "15m"; "/gocrazy" needs Max pinned.
    if (previewOf(commandOf(body), ultra)?.incomplete) return
    // "Later: …" goes on the list of what can wait. Nothing is sent.
    const later = canWait && !extras.kind ? saysLater(body) : null
    if (later) return forLater(later)
    // "/github" and an address (or nothing) opens From GitHub: an issue, a pull request or a failed run to start from.
    const gh = commandOf(body)
    if (gh?.kind === 'github') {
      if (!gh.ok) {
        toast('That is not a GitHub address. Type /github and a repository, issue, pull request or Actions run link, or /github alone.', 'warn')
        return
      }
      openGithub(gh.address)
      setText('')
      return
    }
    // "/watch" (and what to keep an eye on) opens the make-a-watch screen; nothing is sent.
    if (gh?.kind === 'watch') {
      openWatchEditor(undefined, gh.text ? { prompt: gh.text } : undefined)
      setText('')
      return
    }
    // "/side" (and a question) opens the questions on the side; nothing reaches the work.
    if (gh?.kind === 'side') {
      if (!chatId) toast('Start the chat first. Then you can ask on the side.', 'warn')
      else if (onTheSide(gh.text)) setText('')
      return
    }
    // "@Name do this" sends straight to that teammate.
    let to: string | undefined
    if (body.startsWith('@')) {
      const lower = body.toLowerCase()
      const match = [...team].sort((a, b) => b.name.length - a.name.length).find((a) => lower.startsWith(`@${a.name.toLowerCase()}`) && /^[\s,:]/.test(body.slice(a.name.length + 1) || ' '))
      if (match) {
        to = match.id
        body = body.slice(match.name.length + 1).replace(/^[\s,:]+/, '')
      }
    }
    // A typed command says it all: the engine reads it, and the switches below stay out of its way.
    const opts: SendOptions = {}
    if (!commandOf(body)) {
      if (extras.mode !== 'chat' && (extras.mode !== 'gocrazy' || gocrazyAllowed(ultra))) opts.mode = extras.mode
      if (extras.kind === 'goal' && body) {
        opts.goal = goalOf(extras, { rounds: settings.goalRounds ?? 12, check: settings.goalCheck ?? 'fresh' })
        if (leadId) to = leadId
      } else if (extras.kind === 'loop' && body) opts.loop = loopOf(extras)
    }
    // An answer taken from the side goes along, after the person's own words. A command keeps it for the next message.
    const answer = taken && !commandOf(body) ? taken : undefined
    // Improved by a model, it is what they wrote before that which counts as theirs.
    const sentBody = body
    if (answer) body = tellText(answer, body)
    // Messages moved here from another chat arrive with this one; until it is saved there, they still count as a draft.
    const moves = drafts.get(slot)?.moves
    const sent: Draft = { text, attachments, extras, undo, moves }
    const sentGemini = gemini.request()
    const scope = result.value
    result.clear()
    gemini.clear()
    setText('')
    setAttachments([])
    setExtras(NO_EXTRAS)
    setUndo(null)
    if (answer && chatId) takeIntoChat(chatId, null)
    // Messages set aside in this slot stay; only what was in the box went.
    drafts.clearBox(slot)
    const sentFrom = slot
    let created: string | null = null
    setRecalled(false)
    if (!chatId && extras.ultra) opts.ultra = true
    // The speed belongs to the chat this message starts, and the time to the message itself.
    const more: SendOptions = { ...(!chatId && extras.pace ? { pace: extras.pace } : {}), ...(extras.readyIn ? { readyIn: extras.readyIn } : {}), ...(!chatId && extras.youDecide ? { youDecide: true } : {}), ...(extras.ways !== null ? { ways: extras.ways } : {}), typed: typed.current.words(undo ?? sentBody) }
    // The agent is at work: plain words reach the work under way, unless they were asked to wait.
    if (steerable && !soundWaits && !afterReply && !wait && !opts.mode && !opts.goal && !opts.loop) {
      opts.steer = true
      if (target?.provider === 'gemini') opts.liveGemini = true
    }
    // Three versions are a piece of work of their own, never something the reply under way is told on the side.
    if (extras.ways || (extras.ways === null && asksWays(body))) delete opts.steer
    setTiming(null)
    const outgoing = sent.attachments.map(plainFile).map((a): Attachment => offerReview && approved.includes(a.path) && nativeClip(a.path)
      ? { ...a, nativeVideoFor: videoAccount, nativeVideoModel: reviewModel?.value, nativeTimeline: timeline }
      : canHear && heardOk.includes(a.path) && shareable(a.path, reach) && target
        ? { ...a, nativeAudioFor: target.id, nativeAudioModel: reach.model }
        : a)
    // A review joins the reply under way only when that reply already runs on the review model; otherwise it
    // starts fresh on that model after it (the queued message then offers Send now).
    if (outgoing.some(a => a.nativeVideoFor) && !reviewJoins) delete opts.steer
    // Gemini review goes only with a plain message the person sends here, and never into the reply under way:
    // it waits for a new turn. The choice is used once and dropped.
    const geminiReview = !commandOf(body) && !opts.mode && !opts.goal && !opts.loop ? sentGemini : undefined
    if (geminiReview) delete opts.steer
    // A Work follow-up goes as a new message to the lead with the record of that work, never into a reply under way.
    const work = !activity && workRef && workRef.slot === sentFrom && chatId && body && !opts.mode && !opts.goal && !opts.loop ? { requestId: workRef.requestId } : undefined
    setWorkRef(null)
    // A resume sends nothing of its own: the engine finds each approved file's record itself when the message arrives.
    resumesKept.delete(sentFrom)
    setResumeRef(null)
    if (work) delete opts.steer
    const ok = await send(body, outgoing, to, { ...(opts.mode || opts.goal || opts.loop || opts.ultra || opts.steer ? opts : {}), ...more, ...(geminiReview ? { geminiReview } : {}), ...(work ? { work } : {}), ...(scope ? { scope } : {}), ...(moves?.length ? { moves: moves.map((m) => m.id) } : {}), onCreated: (id) => (created = id) })
    if (answer && chatId) {
      if (ok) void api.sideTold(chatId, answer.id).catch(() => undefined)
      else takeIntoChat(chatId, answer)
    }
    if (!ok) {
      // It goes back where it was written (or to the chat made for it): into the box only if the person is still
      // there and has typed nothing since; otherwise beside that box, never over newer words or into another project.
      const home = moves?.[0].cwd ?? draftCwd
      const target = failedTarget(sentFrom, created, { chats: useStore.getState().chats.map((c) => c.id), slot: newSlot(home, windows) })
      // Going to another place unmounts this composer. Its last slot still has a name,
      // but updating local React state there would lose the message.
      const showing = ref.current ? slotRef.current : null
      const box = showing ? drafts.get(showing) : undefined
      if (restoreMode(target, showing, hasBox(box)) === 'box') {
        drafts.set(target, { ...sent, ...(isNewSlot(target) ? { cwd: draftCwd } : {}) })
        setText(sent.text)
        setAttachments(sent.attachments)
        setExtras(sent.extras)
        setUndo(sent.undo)
      } else {
        // Keep the folder from the send, including for the link in Continue working.
        drafts.setAside(target, { text: sent.text, attachments: sent.attachments, extras: sent.extras, why: 'failed', moves }, isNewSlot(target) ? (target === sentFrom ? draftCwd : home) : undefined)
        if (target !== showing) toast('Your message didn’t send. Open the original chat or project to recover it.', 'warn')
      }
    }
  }, [text, activity, attachments, extras, undo, team, send, slot, draftCwd, chatId, leadId, ultra, settings.goalRounds, settings.goalCheck, steerable, afterReply, taken, offerReview, approved, timeline, videoAccount, reviewModel?.value, reviewJoins, toast, canHear, heardOk, reach, soundWaits, target, gemini, workRef, result, windows, onTheSide, forLater, canWait])

  // Whoever you are writing to, if they are at work; otherwise the lead; otherwise everyone in the chat.
  const stop = useCallback(() => {
    if (!chatId) return
    if (focusId && busy) void api.stop(chatId, focusId)
    else if (leadId && leadBusy) void api.stop(chatId, leadId)
    else if (working) void api.stop(chatId)
  }, [chatId, focusId, busy, leadId, leadBusy, working])
  // Esc is easy to press by accident, and stopping the lead takes back all the work it handed out. So when a stop
  // would end more than one agent's work, the first Esc only says so and the second one, soon after, does it.
  const stopsMore = working > 1 && (busy ? focusId === leadId : true)
  const [askStop, setAskStop] = useState(false)
  useEffect(() => {
    if (!askStop) return
    const t = setTimeout(() => setAskStop(false), 3500)
    return () => clearTimeout(t)
  }, [askStop])
  useEffect(() => setAskStop(false), [chatId, stopsMore])
  const escape = (): void => {
    setAskStop(stopsMore && !askStop)
    if (!stopsMore || askStop) stop()
  }
  const stopLabel = busy && target ? `Stop ${target.name}` : leadBusy && lead ? `Stop ${lead.name}` : working > 1 ? 'Stop everyone at work here' : 'Stop'

  /** Up in an empty box: your last message back, to change it if it has not started, or to send again. */
  const recallLast = useCallback(async (): Promise<boolean> => {
    if (!chatId || !focusId) return false
    const list = useStore.getState().items[agentKey(chatId, focusId)] || []
    let last: Extract<(typeof list)[number], { kind: 'user' }> | undefined
    for (let i = list.length - 1; i >= 0 && !last; i--) {
      const it = list[i]
      if (it.kind === 'user' && !it.withdrawn) last = it
    }
    if (!last) return false
    const taken = last.queued ? await useStore.getState().dequeue(chatId, focusId, last.id, true) : null
    const from = taken || last
    keepMoved()
    setText(from.text)
    if (from.attachments?.length) setAttachments(from.attachments)
    setUndo(null)
    setRecalled(!!taken)
    focusEnd()
    return true
  }, [chatId, focusId, focusEnd, keepMoved])

  const enhance = useCallback(async () => {
    const original = text
    if (improving || original.trim().length < ENHANCE_MIN) return
    const from = slot
    setImproving(from)
    try {
      const better = (await api.enhance(original, chatId))?.trim()
      if (!better || better === original.trim()) {
        toast('It already reads clearly.')
        return
      }
      if (slotRef.current === from) {
        setText(better)
        setUndo(original)
        focusEnd()
      } else {
        // The chat was switched while it worked: the result waits in that chat's draft.
        const d = drafts.get(from)
        if (d && d.text === original) drafts.set(from, { ...d, text: better, undo: original })
      }
    } catch (e) {
      const why = errorText(e)
      toast(/unknown method|not a function/i.test(why) ? 'Improving a message is not available in this version yet.' : why, /unknown method|not a function/i.test(why) ? 'warn' : 'error')
    } finally {
      setImproving(null)
    }
  }, [text, improving, slot, chatId, toast, focusEnd])

  const toggle = useCallback(
    (kind: 'goal' | 'loop') => {
      setExtras((x) => ({ ...x, kind: x.kind === kind ? null : kind }))
      ref.current?.focus()
    },
    [],
  )

  const flipUltra = useCallback(
    (on: boolean) => {
      if (chatId) void storeUltra(chatId, on)
      else patch({ ultra: on })
      ref.current?.focus()
    },
    [chatId, storeUltra, patch],
  )

  const setPace = useCallback(
    (pace: Pace | null) => {
      if (chatId) void run(api.setPace(chatId, pace))
      else patch({ pace })
    },
    [chatId, run, patch],
  )

  // Voice: what was said goes into the box to be read first; a spoken command then acts on it.
  const newChat = useStore((s) => s.newChat)
  const [voiceSend, setVoiceSend] = useState(0)
  const submitRef = useRef(submit)
  submitRef.current = submit
  useEffect(() => {
    if (voiceSend) void submitRef.current()
  }, [voiceSend])
  const heard = useCallback(
    (h: Heard) => {
      if (h.text) setText((t) => joinDictation(t, h.text))
      if (h.command === 'send') setVoiceSend((n) => n + 1)
      else if (h.command === 'stop') stop()
      else if (h.command === 'new-chat') newChat()
      else if (h.command === 'ultra-on' || h.command === 'ultra-off') {
        flipUltra(h.command === 'ultra-on')
        // Heard, not clicked: say so, in case it was heard wrong. Max uses allowance very fast.
        if (h.command === 'ultra-on') useStore.getState().toast('Max is pinned for this chat, from what you said: every message uses allowance very fast. Say "Unpin Max" or press Alt+U to unpin it.', 'warn')
      }
      else if (h.command === 'goal') setExtras((x) => ({ ...x, kind: 'goal' }))
      ref.current?.focus()
    },
    [stop, newChat, flipUltra],
  )
  // Go crazy only goes out in Ultra: once Ultra is off, however that happened, it falls back.
  useEffect(() => {
    if (!ultra && extras.mode === 'gocrazy') patch({ mode: 'chat' })
  }, [ultra, extras.mode, patch])

  // Alt+G, Alt+L, Alt+U and Ctrl+Shift+E work wherever the focus is, as long as nothing is open on top.
  const keys = useRef({ toggle, enhance, ultra: () => flipUltra(!ultra), escape, working, choosing: result.open })
  keys.current = { toggle, enhance, ultra: () => flipUltra(!ultra), escape, working, choosing: result.open }
  useEffect(() => {
    let closed = -Infinity
    const before = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && document.querySelector(OVER)) closed = e.timeStamp
    }
    const onKey = (e: KeyboardEvent): void => {
      const s = useStore.getState()
      if (s.modal || s.viewer || keys.current.choosing || e.defaultPrevented) return
      // Just start typing: with no box chosen, the first letter opens the message box and lands in it.
      if (startsMessage({ key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, altGraph: e.getModifierState('AltGraph') })) {
        const el = ref.current
        const t = e.target as HTMLElement | null
        if (!el || t === el || !s.settings.onboarded || e.isComposing) return
        if (t?.closest?.('input, textarea, select, [contenteditable="true"], [role="textbox"], .ws-stage') || document.querySelector(OVER)) return
        // B and P already do something while a result is on show.
        if (/^[bp]$/i.test(e.key) && document.querySelector('[data-rv]')) return
        // So do the digits while Live is: they make one agent's window large.
        if (/^[1-9]$/.test(e.key) && document.querySelector('.lv:not(:has(.lv-quiet))')) return
        // Only a box that can be seen: not under a page that covers the window, and not in a view that is hidden.
        const at = el.getBoundingClientRect()
        if (document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2) !== el) return
        el.focus()
        el.setSelectionRange(el.value.length, el.value.length)
        return
      }
      // Esc stops the work from anywhere in the chat, as the Stop button does. Not while a menu or
      // dialog is open (Esc is theirs), not mid-way through composing a character, and not from
      // another text field, which uses Esc for itself.
      if (e.key === 'Escape') {
        if (e.isComposing || e.keyCode === 229 || !keys.current.working) return
        const t = e.target as HTMLElement | null
        const here = !!t && t === ref.current
        if (!here && !chatShown(s) && s.view !== 'flow' && s.view !== 'team') return
        // Esc in the work beside the chat is about what is being looked at there. The message box under Live is the box.
        if (!here && t?.closest?.('.ws-stage')) return
        if (t && !here && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
        if (document.querySelector(OVER)) return
        e.preventDefault()
        // The same press, or one right after it, that closed something: not a word about the work.
        if (e.timeStamp - closed < 700) return
        // With the keys in the chats' list or the title bar it comes back to the message box first.
        if (t && !here && t !== document.body && !t.closest('.ws-chat')) return ref.current?.focus()
        // A key held down is one press.
        if (!e.repeat) keys.current.escape()
        return
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.code === 'KeyG' || e.code === 'KeyL')) {
        e.preventDefault()
        keys.current.toggle(e.code === 'KeyG' ? 'goal' : 'loop')
      } else if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyU') {
        e.preventDefault()
        keys.current.ultra()
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === 'KeyE') {
        e.preventDefault()
        void keys.current.enhance()
      }
    }
    window.addEventListener('keydown', before, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', before, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  const attach = (next: Attachment[]): void => {
    if (next.length) setAttachments((a) => [...a, ...next.filter((n) => !a.some((x) => x.path === n.path))])
  }

  const addFiles = (files: FileList): void => void attachmentsFrom([...files]).then(({ list }) => attach(list))

  // Asked at the cursor, and still what stands in the text (words can also be put in from outside).
  const live = asked && text.slice(asked.from, asked.to).toLowerCase() === (asked.kind === 'command' ? '/' : '@') + asked.q.toLowerCase() ? asked : null
  const cwd = useStore((s) => s.chats.find((c) => c.id === s.chatId)?.cwd) ?? draftCwd
  const { names, reading } = useNames(cwd, live?.kind === 'thing')
  const known = target ? statuses[target.id]?.commands : undefined
  const popup = useMemo((): Popup | null => {
    if (!live || popupOff === text) return null
    if (live.kind === 'command') {
      const items = commandRows(live.q, known, { pinned: ultra, recent: readRecentCommands(stored(RECENT_COMMANDS)) })
      return items.length ? { ...live, kind: 'command', items } : null
    }
    const s = useStore.getState()
    const items = thingsFor(live.q, {
      team: team.filter((a) => !a.spawned?.gone),
      leadId,
      results: (chatId && s.results[chatId]?.shown) || [],
      touched: ((chatId && s.changes[chatId]?.files) || []).filter((f) => f.status !== 'deleted').map((f) => f.path),
      names,
    })
    return items.length || reading ? { ...live, kind: 'thing', items, reading } : null
  }, [live?.kind, live?.q, live?.from, live?.to, popupOff === text, known, ultra, team, leadId, chatId, names, reading]) // eslint-disable-line react-hooks/exhaustive-deps
  const count = popup?.items.length || 0
  const index = Math.min(at, Math.max(0, count - 1))
  const look = (el: HTMLTextAreaElement): void => {
    const next = el.selectionStart === el.selectionEnd ? askedFor(el.value, el.selectionStart) : null
    setAsked((was) => (sameAsk(was, next) ? was : next))
  }

  /** Puts words in at the cursor's place and leaves the cursor after them. */
  const putIn = (from: number, to: number, words: string): void => {
    const rest = text.slice(to)
    const next = text.slice(0, from) + words + (words.endsWith(' ') && rest.startsWith(' ') ? rest.slice(1) : rest)
    setText(next)
    setAt(0)
    requestAnimationFrame(() => {
      const el = ref.current
      if (!el) return
      el.focus()
      el.setSelectionRange(from + words.length, from + words.length)
      look(el)
    })
  }
  /** "@" or "/" from the menu: its list opens as if it had been typed. */
  const typeMark = (mark: '@' | '/'): void => {
    setPopupOff(null)
    // A command is the whole message. Words already there are kept: they come after it.
    if (mark === '/') return text.trim() ? toast('A command starts the message. Clear the box first, or type / at its start.') : putIn(0, text.length, '/')
    const el = ref.current
    const caret = el?.selectionStart ?? text.length
    putIn(caret, caret, (caret && !/\s$/.test(text.slice(0, caret)) ? ' ' : '') + '@')
  }

  const choose = (i: number): void => {
    const row = popup?.items[i]
    if (!popup || !row) return
    if (popup.kind === 'thing') return putIn(popup.from, popup.to, thingText(popup.items[i]))
    const c = popup.items[i]
    if (c.disabled) return
    try {
      localStorage.setItem(RECENT_COMMANDS, JSON.stringify(addRecentCommand(readRecentCommands(stored(RECENT_COMMANDS)), c.name)))
    } catch {
      /* Not kept: the list only starts in its usual order. */
    }
    const whole = text.trim().toLowerCase() === '/' + c.name
    // Typed out in full and Enter: it needs nothing more, so it opens at once.
    if (c.app && c.name === 'github' && whole) {
      openGithub('')
      setText('')
    } else if (c.app && c.name === 'watch' && whole) {
      openWatchEditor()
      setText('')
    } else if (c.app && c.name === 'side') {
      if (!chatId) toast('Start the chat first. Then you can ask on the side.', 'warn')
      else if (onTheSide('')) setText('')
    } else if (c.app && !c.then) {
      setText('/' + c.name)
      setVoiceSend((n) => n + 1)
    } else putIn(0, text.length, `/${c.name} `)
    setAt(0)
  }

  // What was pasted, and what one usually does with it. Gone once the words around it say something else.
  const offer = paste && stillFits(paste, text) ? paste : null
  const takeOffer = async (): Promise<void> => {
    if (!offer) return
    setPaste(null)
    if (offer.kind === 'link' || (offer.kind === 'error' && offer.text.length <= ERROR_FILE)) {
      setText(pasteWords(offer))
      return focusEnd()
    }
    const from = slot
    try {
      const file = await api.saveText(offer.text)
      // Another chat was opened, or the words were changed in the meantime: nothing is taken out of them.
      if (slotRef.current !== from || !textRef.current.includes(offer.text)) return
      if (!file) return
      attach([file])
      const i = textRef.current.indexOf(offer.text)
      setText(offer.kind === 'error' ? ERROR_IN_FILE : (textRef.current.slice(0, i) + textRef.current.slice(i + offer.text.length)).trim())
      focusEnd()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  const canSend = (!!text.trim() || attachments.length > 0 || !!taken) && !!target && !signedOut && !gone && !enhancing && !preview?.incomplete
  // Plain words, or none yet, can also be a question on the side.
  const canAside = !!chatId && !!target && !gone && !signedOut && !enhancing && !attachments.length && !extras.kind && !activity && !taken && !text.trimStart().startsWith('/')
  const goesOn = useStore((s) => workGoesOn(s, chatId))
  const askAside = (): void => {
    if (onTheSide(text.trim())) setText('')
  }
  const canEnhance = text.trim().length >= ENHANCE_MIN && !!target && !gone
  const kind = command ? null : extras.kind
  // Max for this message, Max pinned for the chat, or Go crazy: the composer wears Max's ring.
  const highEffort = runsMax({ mode: extras.mode, pinned: ultra })
  const placeholder = !target
    ? 'Add an account to get started'
    : gone
      ? `${target.name} was sent home and takes no more messages`
      : signedOut
        ? target.provider === 'operator'
          ? 'The Operator is off. Turn it on in Settings › Team and usage.'
          : `${target.name} is signed out`
        : extras.kind === 'goal'
          ? 'Describe what done looks like. The team keeps going until it is.'
          : extras.mode === 'gocrazy' && ultra
            ? 'Go crazy: describe what to make. Every top model builds its own version, then the best one wins.'
          : extras.kind === 'loop'
            ? 'What should happen each time? It runs now, then again by itself.'
            : suggestion
              ? suggestion
              : limited
                ? outWords({ name: target.name, standIn: standIn?.name, handsOver: target.id === leadId && settings.handover !== false })
              : target.id === leadId && extras.mode !== 'direct'
                ? highEffort
                  ? `Ask ${target.name} to solve and verify a task…`
                  : `Ask ${target.name} anything, or describe a task…`
                : `Message ${target.name} directly`
  const voiceUsed = !!stored(VOICE_READY_KEY)
  // The words that stand in the empty box take room too, and they change with the chat.
  useLayoutEffect(() => {
    fit()
    if (!text && tall) setTall(false)
  }, [fit, text, tall, placeholder, extras.kind])

  // One quiet thing at a time beside the buttons: what is happening, or what could.
  const usual = useUsual({ text, files: attachments, way: ultra && extras.mode === 'chat' ? 'ultra' : extras.mode, readyIn: extras.readyIn, chatId, to: focusId ?? undefined, cwd: chatId ? null : draftCwd, off: working > 0 || !!extras.kind || hasGoal || enhancing })
  const status = recalled && text ? (
    <Tip label="Taken back before it started. Change it and send it again" side="top">
      <span className="flex h-6 min-w-0 animate-fade-in items-center gap-1.5 rounded-full bg-hover px-2 text-[11.5px] font-medium whitespace-nowrap text-ink-2">
        <CornerDownLeft className="size-3 shrink-0" strokeWidth={2.1} />
        <span className="truncate">Taken back</span>
      </span>
    </Tip>
  ) : enhancing ? (
    <span className="shimmer-text truncate text-[11.5px] font-medium">Improving your message</span>
  ) : undo !== null ? (
    <UndoChip
      onUndo={() => {
        setText(undo)
        setUndo(null)
        focusEnd()
      }}
    />
  ) : preview ? (
    <PreviewChip preview={preview} />
  ) : offer ? (
    <PasteChip
      kind={offer.kind}
      onTake={() => void takeOffer()}
      onDismiss={() => {
        setPaste(null)
        ref.current?.focus()
      }}
    />
  ) : nudge ? (
    <NudgeChip
      kind={nudge.kind}
      onTake={() => {
        patch({ kind: nudge.kind, ...(nudge.every ? { every: nudge.every } : {}) })
        ref.current?.focus()
      }}
      onDismiss={() => {
        patch({ nudgeOff: true })
        ref.current?.focus()
      }}
    />
  ) : null

  // The model has a place of its own only where one model is the choice; everywhere else it is in the menus.
  const ownModel = !!target && !signedOut && extras.mode === 'direct'
  const strongest = (highEffort || (ultra && extras.mode === 'direct')) && !!target && target.id === leadId
  /** Whose model can be chosen in the menus for this message: Direct has a button of its own for it. */
  const model = target && !signedOut && !ownModel && showsModelPicker({ mode: extras.mode, pinned: ultra }, target.provider === 'chatgpt' && target.id === leadId) ? { account: target, strongest } : undefined
  const crazy = !kind && !command && extras.mode === 'gocrazy' && gocrazyAllowed(ultra)
  // Approved clips that cannot join the reply under way wait for it, and the button says so rather than "Steer".
  // Gemini review never joins the reply under way: it waits for a new turn, like a review on another model.
  const geminiWaits = busy && gemini.picked.length > 0
  const reviewWaits = reviewing && busy && !reviewJoins || soundWaits || geminiWaits
  const steering = steerable && !afterReply && canSend && !reviewWaits
  const sendLabel = activity ? 'Check activity locally' : kind === 'goal' ? 'Start goal' : kind === 'loop' ? 'Start loop' : crazy ? 'Go crazy'
    : steering ? (reviewJoins ? 'Send now: adds the approved clips to the review under way' : `Send now: ${target?.name || 'the lead'} reads it at the next step`)
    : soundWaits ? 'Send: the approved audio goes with the next reply'
    : geminiWaits && !reviewing ? 'Send: the Gemini review starts when the current reply ends'
    : reviewWaits ? `Send: the native review on ${reviewModel?.label || 'the review model'} starts when the current reply ends`
    : busy ? 'Send when the current reply ends' : highEffort ? 'Send in Max' : 'Send'
  const SendIcon = kind === 'goal' ? Target : kind === 'loop' ? Repeat : ArrowUp

  return (
    <div className={cn('ws-side prompt-wrap relative mx-auto w-full max-w-[820px] px-7', chatId ? 'pb-2' : 'pb-5')}>
      {sideOpen && (
        <div className="absolute inset-x-7 bottom-2 flex h-[30px] animate-fade-in items-center">
          <button type="button" data-back-to-box onClick={() => closeSide('box')} className="lp-quiet"><CornerDownLeft className="size-3.5" strokeWidth={1.8} />{text.trim() || attachments.length ? 'Back to your message' : 'Back to the message box'}</button>
        </div>
      )}
      <div inert={sideOpen} className={cn(sideOpen && 'invisible')}>
      {/* Right after a failed reply the transcript already offers the way out. */}
      {limited && target && !errored && (
        <div className="mb-2 flex animate-rise items-center gap-2.5 rounded-[14px] bg-warn-soft py-2 pr-2 pl-3.5 text-[12.5px] shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--warn)_28%,transparent)]">
          <TriangleAlert className="size-4 shrink-0 text-warn" strokeWidth={1.9} />
          <span className="min-w-0 flex-1 leading-snug">
            <span className="font-medium">{target.name} has used up its allowance.</span> <span className="text-ink-2">It is back in {until(limited.resetsAt as number)}.</span>
          </span>
          {standIn && chatId && target.id === leadId ? (
            <button
              onClick={() => void run(api.setChatLead(chatId, standIn.id)).then((c) => c && setFocus(standIn.id))}
              className="flex h-7 shrink-0 items-center gap-1.5 rounded-[8px] bg-surface px-2.5 font-medium shadow-card transition-colors hover:bg-surface-2"
            >
              <Orb account={standIn} size={14} /> Let {standIn.name} lead
            </button>
          ) : (
            standIn && (
              <button onClick={() => setFocus(standIn.id)} className="flex h-7 shrink-0 items-center gap-1.5 rounded-[8px] bg-surface px-2.5 font-medium shadow-card transition-colors hover:bg-surface-2">
                <Orb account={standIn} size={14} /> Ask {standIn.name} instead
              </button>
            )
          )}
        </div>
      )}
      <ArrivedLine slot={slot} empty={!hasBox({ text, attachments, extras }) || !drafts.get(slot)?.moves?.length} aside={aside.some((a) => a.why === 'moved')} />
      {aside.length > 0 && (
        <div data-aside className="mb-2 animate-rise rounded-[14px] bg-surface py-1.5 pr-1.5 pl-3.5 text-[12.5px] shadow-card">
          {aside.map((a, i) => (
            <div key={`${a.at}-${i}`} className="flex min-w-0 items-center gap-2.5 py-0.5">
              {a.why === 'failed' ? <TriangleAlert aria-hidden className="size-3.5 shrink-0 text-warn" strokeWidth={2} /> : <FileText aria-hidden className="size-3.5 shrink-0 text-ink-3" strokeWidth={2} />}
              <span className="min-w-0 flex-1 truncate text-ink-2">
                <span className="font-medium text-ink">{a.why === 'failed' ? 'Did not send:' : a.why === 'moved' ? 'Moved here, not sent:' : 'Kept aside:'}</span> {draftLine({ ...a, aside: undefined }, 70)}
                {a.attachments.length > 0 && <span className="text-ink-3"> · {a.attachments.length} {a.attachments.length === 1 ? 'file' : 'files'}</span>}
              </span>
              <button type="button" onClick={() => putBack(i)} className="h-7 shrink-0 rounded-[8px] px-2.5 font-medium text-ink-2 transition-colors hover:bg-hover hover:text-ink">
                {hasBox({ text, attachments, extras }) ? 'Swap with the box' : 'Put it back'}
              </button>
              <button type="button" aria-label="Discard this message" onClick={() => drafts.discardAside(slot, i)} className="flex size-7 shrink-0 items-center justify-center rounded-[8px] text-ink-4 transition-colors hover:bg-hover hover:text-ink">
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
      {askStop && (
        <div role="status" data-ask-stop className="mb-2 flex animate-rise items-center gap-2.5 rounded-[14px] bg-surface px-3.5 py-2.5 text-[12.5px] leading-snug text-ink-2 shadow-card">
          <Square className="size-3 shrink-0 fill-current text-ink-3" strokeWidth={0} />
          <span className="min-w-0 flex-1">
            <span className="font-medium text-ink">{working} agents are at work.</span> Press <Kbd>Esc</Kbd> again to stop {leadBusy && lead ? `${lead.name} and the work handed out` : 'them all'}.
          </span>
        </div>
      )}
      <div
        ref={card}
        style={BOX_COLOUR}
        data-busy={busy ? 'true' : undefined}
        data-auto={extras.kind || undefined}
        data-ultra={highEffort || undefined}
        className={cn('composer relative flow-root rounded-[22px] bg-surface shadow-float transition-shadow duration-200', highEffort && 'cu-card')}
      >
        {highEffort && (
          <span aria-hidden className="cu-ring">
            <span className="cu-spin" />
          </span>
        )}
        {popup && !sideOpen && <ComposerPopup popup={popup} index={index} onPick={choose} onHover={setAt} box={card} />}
        <AnimatePresence initial={false}>
          {extras.kind && (
            <motion.div
              key="auto"
              initial={{ height: 0, opacity: 0 }}
              // A typed command overrides the switches: the row stays, faded, until the command goes.
              animate={{ height: 'auto', opacity: command ? 0.45 : 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: MOVE, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden"
            >
              <div className="pb-1">
                {extras.kind === 'goal' ? (
                  <GoalOptions x={extras} set={patch} onSubmit={() => void submit()} onDone={focusEnd} replaces={hasGoal} lead={lead} notLead={notLead} />
                ) : (
                  <LoopOptions x={extras} set={patch} onSubmit={() => void submit()} onDone={focusEnd} />
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        {taken && chatId && (
          <div className="mt-3 flex px-3.5">
            <span data-taken className="flex h-8 max-w-full animate-pop items-center gap-1.5 rounded-[9px] bg-surface-2 pr-1 pl-2.5 text-[12px] shadow-[inset_0_0_0_1px_var(--line)]">
              <MessageCircleQuestion aria-hidden className="size-3.5 shrink-0 text-ink-3" strokeWidth={1.8} />
              <span className="shrink-0 font-medium">Answer from the side</span>
              <span className="min-w-0 truncate text-ink-3" title={taken.question}>{taken.question}</span>
              <button type="button" aria-label="Leave the answer out" onClick={() => { takeIntoChat(chatId, null); ref.current?.focus() }} className="flex size-6 shrink-0 items-center justify-center rounded-[6px] text-ink-3 transition-colors hover:bg-surface-3 hover:text-ink"><X className="size-3.5" /></button>
            </span>
          </div>
        )}
        {attachments.length > 0 && (
          <div role="group" aria-label="Attachments" data-view-scope className={cn(
            'mt-3 max-h-[calc(9.125rem+2px)] scroll-py-2 gap-1.5 overflow-y-auto overscroll-contain px-3.5 py-px [@media(min-height:800px)]:max-h-[calc(13.875rem+2px)]',
            clipList ? 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,265px),1fr))]' : 'flex flex-wrap',
          )}>
            {attachments.map((a) => (
              <span key={a.path} data-attachment={a.path} className="group/att relative flex h-8 animate-pop items-center gap-1.5 overflow-hidden rounded-[9px] bg-surface-2 pr-1 text-[12px] shadow-[inset_0_0_0_1px_var(--line)]">
                {a.kind === 'image' ? (
                  <button data-view-path={a.path} aria-label={`Open ${labelOf(a.path)}`} onClick={(e) => viewFrom(e.currentTarget, a.path)} className="shrink-0 cursor-zoom-in">
                    <img src={api.fileUrl(a.path)} alt="" className="size-8 object-cover" />
                  </button>
                ) : a.folder ? <Folder className="ml-2 size-3.5 shrink-0 text-ink-3" /> : <FileText className="ml-2 size-3.5 shrink-0 text-ink-3" />}
                <span className={cn('truncate', clipList ? 'min-w-0 flex-1' : 'max-w-[160px]')} title={labelOf(a.path)}>{labelOf(a.path)}</span>
                {(() => {
                  const sz = readyClips.some(r => r.path === a.path) ? sizeOf(a.path) : undefined
                  if (!sz) return null
                  const over = typeof sz.size === 'number' && sz.size > NATIVE_VIDEO_BYTES
                  return (
                    <span data-clip-size={over ? 'over' : typeof sz.size === 'number' ? 'ok' : 'unknown'} className={cn('shrink-0 tabular-nums', over || sz.size === undefined ? 'font-medium text-warn' : 'text-ink-4')}
                      title={over ? 'Above the 512 MB per video that OpenAI lists for video understanding' : sz.size === undefined ? 'Size could not be read' : undefined}>
                      {typeof sz.size === 'number' ? sizeLabel(sz.size) : 'size ?'}
                    </span>
                  )
                })()}
                {offerReview && nativeClip(a.path) && (
                  <label className={cn('flex shrink-0 cursor-pointer items-center gap-1.5 border-l border-line pl-2 font-medium text-ink-2', geminiFiles.includes(a.path) && 'cursor-not-allowed opacity-45')}>
                    <input type="checkbox" className="accent-[var(--link)]" checked={approved.includes(a.path)}
                      disabled={geminiFiles.includes(a.path)} title={geminiFiles.includes(a.path) ? 'Picked for Gemini review' : undefined}
                      aria-label={`Use native video review for ${labelOf(a.path)}`}
                      onChange={e => approve(e.target.checked ? [...approved, a.path] : approved.filter(p => p !== a.path))} />
                    Native review
                  </label>
                )}
                {canHear && shareable(a.path, reach) && (
                  <label className={cn('flex cursor-pointer items-center gap-1.5 border-l border-line pl-2 font-medium text-ink-2', geminiFiles.includes(a.path) && 'cursor-not-allowed opacity-45')}>
                    <input type="checkbox" className="accent-[var(--link)]" checked={heardOk.includes(a.path)}
                      disabled={geminiFiles.includes(a.path)} title={geminiFiles.includes(a.path) ? 'Picked for Gemini review' : undefined}
                      aria-label={`${soundFile(a.path) ? 'Let the model hear' : 'Let Gemini have'} ${labelOf(a.path)}`}
                      onChange={e => allowHearing(e.target.checked ? [...heardOk, a.path] : heardOk.filter(p => p !== a.path))} />
                    {soundFile(a.path) ? 'Let it hear' : /\.pdf$/i.test(a.path) ? 'Let it read' : 'Let it watch'}
                  </label>
                )}
                <button aria-label={`Remove ${labelOf(a.path)}`} onClick={() => setAttachments((x) => x.filter((y) => y.path !== a.path))} className="flex size-6 shrink-0 items-center justify-center rounded-[6px] text-ink-3 transition-colors hover:bg-surface-3 hover:text-ink">
                  <X className="size-3.5" />
                </button>
              </span>
            ))}
          </div>
        )}
        {showReviewers && canChoose && <VideoReviewers current={focusId} close={() => setShowReviewers(false)} choose={next => {
          const a = accounts.find(item => item.id === next.id)
          if (!a) return
          const original = selectedModel(statuses[a.id]?.models, a.model)?.value
          approve([])
          setChoice(original === next.model ? null : { ...next, slot, original })
          setFocus(a.id)
          setShowReviewers(false)
        }} />}
        {resumeRef && resumeRef.slot === slot && (() => {
          const clips = attachments.filter(a => nativeClip(a.path))
          const mine = clips.filter(a => resumeRef.files.some(f => f.path === a.path)).length
          const want = resumeRef.clips.length
          const older = resumeRef.older
          const which = older ? (clips.length === 1 ? 'the clip' : `${clips.length} clips`) : want === 1 ? `clip ${resumeRef.clips[0]}` : `${mine || want} clips`
          const step = !clips.length ? (want === 1 ? `Please attach clip ${resumeRef.clips[0]} again (MP4 or WebM).` : 'Attach the clips again (MP4 or WebM).')
            : offline ? 'Media stays on this computer.'
            : geminiFiles.some(p => clips.some(a => a.path === p)) ? 'A Gemini review is separate. It starts from the beginning.'
            : !videoAccount ? 'Choose a ChatGPT model with video and sound.'
            : !offerReview ? 'Native review is unavailable for this message.'
            : !reviewing ? 'Approve the clips you want to resume for this message.'
            : !timeline ? 'Turn on Full timeline + sound to resume both tracks.'
            : !allApproved ? 'Only the selected clips will resume.'
            : null
          // Where the review restarts, in a line: the engine reads it again from its own record when the message is sent.
          const elsewhere = !older && !!resumeRef.by && !!target && target.id !== resumeRef.by
          const t = (x: number): string => `${Number(x.toFixed(3))}s`
          const where = older ? null
            : elsewhere ? `The earlier review was with another account, so ${target?.name || 'this one'} starts ${mine === 1 ? 'the clip' : 'each clip'} from the beginning.`
            : want === 1 && resumeRef.from && mine === 1 ? `From its record, ${[resumeRef.from.picture !== undefined ? `pictures restart at ${t(resumeRef.from.picture)}` : '', resumeRef.from.sound !== undefined ? `sound restarts at ${t(resumeRef.from.sound)}` : ''].filter(Boolean).join(' and ')}. A file that changed since is reviewed from the start.`
            : mine && !offline && !geminiFiles.length ? 'Unchanged clips keep their individual restart points.'
            : null
          const left = resumeRef.left.filter(l => LEFT_WHY[l.why])
          return (
            <div role="status" data-resume-step={step ? 'todo' : 'ready'} className="px-4 pt-2 text-[12px] leading-relaxed">
              <p className={step ? 'text-warn' : 'text-ink-2'}>
                <span className="font-medium text-ink">{older ? 'New review' : 'Resume'} · {which} </span>
                {step ?? 'Full timeline + sound approved for this message.'}
              </p>
              {where && <p className="text-ink-3" data-resume-where>{where}</p>}
              {older && (
                <p className="text-ink-3" data-resume-older>
                  From a record made before Ensemble 8: it lists {older.clips === 1 ? '1 clip' : `${older.clips} clips`}{older.complete ? `, ${older.complete} with nothing missing,` : ''} but not which file each was, or whether a file changed since.
                  So {mine === 1 ? 'the clip' : `all ${mine} clips`} of that message {mine === 1 ? 'is' : 'are'} here and each starts from the beginning. Remove any you do not want reviewed again.
                </p>
              )}
              {left.length > 0 && (
                <p className="text-ink-3" data-resume-left>
                  Not put back: {left.map(l => `clip ${l.n} (${LEFT_WHY[l.why]})`).join('; ')}. Attach {left.length === 1 ? 'it' : 'them'} yourself to include {left.length === 1 ? 'it' : 'them'}.
                </p>
              )}
            </div>
          )
        })()}
        {hasClips && attachments.some(f => videoFile(f.path) && !geminiFiles.includes(f.path) && !(!videoAccount && takesFilm(f.path) && heardOk.includes(f.path))) && <div className="flex flex-wrap items-start gap-x-3 gap-y-1 px-4 pt-2 text-[12px] leading-relaxed text-ink-2">
          <p role="status" className="min-w-0 flex-[1_1_260px]">
          {reviewing && reviewable.length > 1 && <span className="font-medium text-ink">{approved.length} of {reviewable.length} clips approved. </span>}
          {canChoose && oneOff && <span className="font-medium text-ink">{oneOff.label} for this review only. </span>}
          {offline ? 'Native review is off. The agent will be asked to inspect the clips locally.'
            : !supportsClips ? 'Native review accepts MP4 or WebM. The agent will be asked to use local tools.'
            : !single || limited || signedOut || gone || (videoAccount && !eligible) ? 'Native review requires a single message and an available account.'
            : !videoAccount && attachments.every(f => !videoFile(f.path) || takesFilm(f.path)) ? 'A ChatGPT model with video support can review it too.'
            : !videoAccount ? 'File only. Choose a ChatGPT model with video support, such as GPT-6.3-Astra, for native review.'
            : videoState === 'unavailable' ? 'Video Understanding is unavailable on this account. The agent will be asked to use local tools.'
            : <>{videoState === 'checking' ? 'Checking video access… ' : videoState === 'unknown' ? 'Video access unconfirmed. ' : ''}
              {approved.length ? 'OpenAI may receive video and audio from selected clips.' : 'Native review is off. Selecting a clip allows review by OpenAI for this message.'}</>}
          </p>
          {reviewable.length > 1 && (
            <button type="button" aria-pressed={allApproved} className="shrink-0 font-medium text-link hover:underline"
              onClick={() => approve(allApproved ? [] : reviewable)}>
              {allApproved ? 'Clear approvals' : `Review all ${reviewable.length} clips natively`}
            </button>
          )}
          {canChoose && <button type="button" className="shrink-0 font-medium text-link hover:underline" onClick={() => setShowReviewers(true)}>Choose reviewer</button>}
          {planning.length > 0 && <ReviewEstimate key={JSON.stringify([slot, target?.id, planning])} files={planning} />}
          {reviewing && (
            <div className="flex w-full flex-wrap items-baseline gap-x-3 gap-y-1">
              <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 font-medium text-ink">
                <input type="checkbox" className="accent-[var(--link)]" checked={timeline}
                  onChange={e => setTimelineChoice(e.target.checked)} />
                Full timeline + sound
              </label>
              <span className="min-w-0 flex-[1_1_230px]">{timeline
                ? 'Requests video and audio in sections. May use much more allowance. Continuous playback isn’t available.'
                : 'Quick review samples the clip and checks key moments.'}</span>
            </div>
          )}
          {ready.map(line => (
            <p key={line.text} role="status" data-readiness={line.tone} className={cn('basis-full', line.tone === 'warn' ? 'text-warn' : 'text-ink-3')}>{line.text}</p>
          ))}
          {askedNative && !reviewing && !geminiFiles.length && !(resumeRef && resumeRef.slot === slot) && (
            <p role="alert" className="basis-full text-warn">
              {offerReview
                ? `You asked for a native review, and no clip is approved yet. ${reviewable.length > 1 ? `Choose “Review all ${reviewable.length} clips natively”` : 'Tick Native review'} to let OpenAI receive them for this message only; sent as it is, the agent inspects them locally.`
                : 'You asked for a native review, which is not available here (see above). Sent as it is, the agent inspects the clips locally and says so.'}
            </p>
          )}
          {reviewing && busy && !reviewJoins && !soundWaits && (
            <p role="status" className="basis-full text-ink-3">
              The reply under way runs on another model, so this review starts after it. To start it at once, send it and choose Send now on the queued message.
            </p>
          )}
        </div>}
        {otherSounds.length > 0 && reach && <div className="flex flex-wrap items-start gap-x-3 gap-y-1 px-4 pt-2 text-[12px] leading-relaxed text-ink-2" data-sound-route={reach.route}>
          <p role="status" className="min-w-0 flex-[1_1_260px]">
            {hearWith && hearer && <span className="font-medium text-ink">{hearer.label} for this message only. </span>}
            {localVideoOnly(text) ? `Your message keeps the ${wholes ? 'files' : 'audio'} on this computer.`
              : chatOffline ? 'This chat keeps media on this computer.'
              : reach.route === 'local' && !(wholes && reach.files) ? wholes ? 'Gemini gets the path of these files, not the files themselves.' : reach.why
              : !canHear ? `Choose an available model and send a single message to approve ${wholes ? 'files' : 'audio'}.`
              : heardOk.length ? <><span className="font-medium text-ink">{wholes ? otherSounds.length === 1 ? 'Approved for this message.' : `${heardOk.length} of ${otherSounds.length} files approved.` : otherSounds.length === 1 ? 'Audio approved.' : `${heardOk.length} of ${otherSounds.length} audio files approved.`} </span>{reach.why}</>
              : `${reach.why} Select “${!wholes ? 'Let it hear' : otherSounds.every(s => /\.pdf$/i.test(s.path)) ? 'Let it read' : 'Let it watch'}” to allow this.`}
            {soundWaits && (wholes ? ' It gets them with the next reply. Choose Send now on the queued message to start sooner.' : ' Audio review starts with the next reply. Choose Send now on the queued message to start sooner.')}
          </p>
          {reach.route === 'local' && hearer && !hearWith && !chatOffline && !localVideoOnly(text) && (
            <button type="button" className="shrink-0 font-medium text-link hover:underline" onClick={() => setHearWith(hearer.value)}>
              Hear it with {hearer.label}
            </button>
          )}
          {canHear && (otherSounds.length > 1 || heardOk.length > 0) && (
            <button type="button" className="shrink-0 font-medium text-link hover:underline"
              onClick={() => allowHearing(heardOk.length === otherSounds.length ? [] : otherSounds.filter(f => shareable(f.path, reach)).map(f => f.path))}>
              {heardOk.length === otherSounds.length ? wholes ? 'Clear' : 'Clear audio' : wholes ? `Allow all ${otherSounds.length}` : `Let it hear all ${otherSounds.length}`}
            </button>
          )}
          {hearWith && (
            <button type="button" className="shrink-0 font-medium text-ink-3 hover:text-ink" onClick={() => setHearWith(null)}>Use the usual model</button>
          )}
        </div>}
        <Along chatId={chatId ?? null} />
        <ResultLine result={result} busy={busy} />
        {result.open && <ResultPicker result={result} text={text} hasClip={hasClips} approved={!!(approved.length || heardOk.length || gemini.picked.length)} />}
        <GeminiReviewRow g={gemini} allowed={geminiAllowed} offline={chatOffline || localVideoOnly(text)} busy={busy} who={target?.name || 'your chat'} />
        <div className="relative">
          <textarea
            ref={ref}
            value={text}
            rows={1}
            autoFocus
            data-asks-side
            data-composer
            readOnly={enhancing}
            aria-busy={enhancing || undefined}
            disabled={!target || gone}
            placeholder={taken && !text ? 'Add your own words, or send the answer as it is' : placeholder}
            aria-autocomplete="list"
            aria-haspopup="listbox"
            aria-controls={popup ? LIST_ID : undefined}
            aria-activedescendant={popup && count ? optionId(index) : undefined}
            onSelect={(e) => look(e.currentTarget)}
            onChange={(e) => {
              typed.current.changed(text, e.target.value, (e.nativeEvent as InputEvent).inputType)
              setText(e.target.value)
              setAt(0)
              look(e.target)
              if (pasted.current) {
                setPaste(pasteOffer(pasted.current, e.target.value))
                pasted.current = ''
              }
              if (undo !== null) setUndo(null)
              if (recalled && !e.target.value) setRecalled(false)
            }}
            onPaste={(e) => {
              if (e.clipboardData.files.length) {
                e.preventDefault()
                addFiles(e.clipboardData.files)
              } else pasted.current = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n')
            }}
            onKeyDown={(e) => {
              if (popup && e.key === 'Escape') {
                e.preventDefault()
                setPopupOff(text)
                return
              }
              if (e.key === 'ArrowUp' && !text && !popup && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void recallLast()
                return
              }
              if (popup && count) {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault()
                  setAt((index + (e.key === 'ArrowDown' ? 1 : count - 1)) % count)
                  return
                }
                if ((e.key === 'Enter' && !e.altKey && !e.shiftKey) || (e.key === 'Tab' && !e.shiftKey)) {
                  e.preventDefault()
                  choose(index)
                  return
                }
              }
              if (e.key === 'Tab' && suggestion && !e.shiftKey) {
                e.preventDefault()
                setText(suggestion)
                return
              }
              if (e.key === 'Enter' && e.altKey && !e.shiftKey && popup) setPopupOff(text)
              if (e.key === 'Enter' && (!e.shiftKey || e.altKey) && !e.nativeEvent.isComposing) {
                e.preventDefault()
                // Alt+Enter: a question on the side. Alt+Shift+Enter: after the reply.
                if (e.altKey && !e.shiftKey && canAside) askAside()
                // Nothing to send on the start page: Enter opens the first thing that needs the person, if there is one.
                else if (!chatId && !hasBox({ text, attachments, extras })) {
                  if (!e.repeat && wants(wantInput(useStore.getState(), useWatches.getState().inbox)).length) goNeedsMe()
                }
                else void submit(e.altKey)
              }
            }}
            className={cn(
              'selectable block w-full resize-none bg-transparent px-[18px] pb-1 text-[14.5px] leading-[1.5] text-ink outline-none transition-colors duration-200 placeholder:text-ink-3',
              extras.kind ? 'pt-[9px]' : 'pt-[15px]',
              suggestion && 'pr-[70px] placeholder:text-ink-4',
              clipList ? (tall ? 'max-h-[32vh]' : 'max-h-[min(24vh,240px)]') : (tall ? 'max-h-[60vh]' : 'max-h-[240px]'),
              (overflow || tall) && 'pr-11',
              enhancing && 'text-ink-3',
            )}
          />
          {(overflow || tall) && (
            <Tip label={tall ? 'Make the box smaller' : 'Make the box taller'} side="top">
              <button
                type="button"
                aria-label={tall ? 'Make the box smaller' : 'Make the box taller'}
                aria-pressed={tall}
                onClick={() => {
                  setTall(!tall)
                  ref.current?.focus()
                }}
                className="absolute top-2.5 right-2.5 flex size-7 animate-fade-in items-center justify-center rounded-[8px] text-ink-3 transition-colors hover:bg-hover hover:text-ink"
              >
                {tall ? <Minimize2 className="size-3.5" strokeWidth={1.8} /> : <Maximize2 className="size-3.5" strokeWidth={1.8} />}
              </button>
            </Tip>
          )}
          {suggestion && (
            <span className="pointer-events-none absolute top-[15px] right-4 flex animate-fade-in items-center gap-1 text-[11.5px] text-ink-4">
              <Kbd>Tab</Kbd>
            </span>
          )}
        </div>
        <WaysLine text={text} value={extras.ways} onChange={(ways) => { patch({ ways }); ref.current?.focus() }} chatId={chatId} cwd={draftCwd} off={working > 0 || enhancing || !!extras.kind || hasGoal || attachments.length > 0 || extras.mode !== 'chat' || (!!focusId && focusId !== leadId)} />
        {!!chatId && !command && <BetterLine text={text} onText={(t) => { setText(t); focusEnd() }} />}
        <TightLine guess={usual} readyIn={extras.readyIn} />
        <RoomLine text={text} way={ultra && extras.mode === 'chat' ? 'ultra' : extras.mode} chatId={chatId} to={focusId ?? leadId} off={working > 0 || enhancing} />
        <div className="@container flex items-center gap-0.5 px-2.5 pt-1 pb-2.5">
          <AddMenu
            onFiles={() => void api.pickFiles().then(attach)}
            onType={typeMark}
            onImprove={() => void enhance()}
            canImprove={canEnhance && !enhancing}
            onSpeak={voiceUsed || !target || gone ? undefined : startVoice}
            kind={extras.kind}
            onKind={(k) => {
              toggle(k)
              focusEnd()
            }}
            people={{ team, focusId, leadId, statuses, onPick: setFocus, fresh: !chatId, to: target?.name }}
            model={model}
          />

          {/* Only when it is not the usual lead: that is who a message goes to unless you say otherwise. */}
          {target && (target.id !== leadId || insteadOf) && (
            <Menu
              side="top"
              width={264}
              trigger={
                <button type="button" data-send-to aria-label={target.id !== leadId ? `This goes to ${target.name}, not to the lead` : `${target.name} leads this chat instead of ${insteadOf}`} className="flex h-7 min-w-0 shrink items-center gap-1.5 rounded-[8px] px-1.5 text-[12.5px] font-medium text-ink-2 transition-colors hover:bg-hover hover:text-ink data-[state=open]:bg-hover data-[state=open]:text-ink">
                  <Orb account={target} size={15} />
                  <span className="truncate">{target.id !== leadId ? `To ${target.name}` : `${target.name} leads`}</span>
                  <ChevronDown aria-hidden className="size-3 shrink-0 text-ink-4" />
                </button>
              }
            >
              {!chatId && <LeadHint />}
              <SendTo team={team} focusId={focusId} leadId={leadId} statuses={statuses} onPick={setFocus} />
            </Menu>
          )}

          <span className="flex min-w-0" data-steps-back>
          <HowPill
            chooseResult={result.choose}
            ultra={ultra}
            onUltra={flipUltra}
            mode={extras.mode}
            onChange={(mode) => {
              result.clear()
              patch({ mode })
              focusEnd()
            }}
            speeds={speeds}
            pace={chatId ? chatPace : extras.pace}
            onPace={setPace}
            decides={chatId ? chatDecides : !!extras.youDecide}
            onDecides={(on) => {
              if (chatId) void run(api.setYouDecide(chatId, on))
              else patch({ youDecide: on })
            }}
            fresh={!chatId}
            readyIn={extras.readyIn}
            onReadyIn={(readyIn) => patch({ readyIn })}
            onRoom={canWait ? { put: () => void forLater(saysLater(text) ?? text.trim()), empty: !text.trim() || !!command } : undefined}
            model={model}
          />
          </span>
          {extras.readyIn && <ReadyChip minutes={extras.readyIn} onClear={() => { patch({ readyIn: null }); ref.current?.focus() }} />}

          {/* One model, chosen for this message: which one is what the choice is about. */}
          {ownModel && target && <ModelPill account={target} strongest={strongest} />}

          <span className="flex min-w-0 flex-1 basis-auto items-center justify-end pl-1.5">{status}</span>
          {busy && canSend && !status && steerable && !reviewWaits && (
            <WhenMenu
              who={target?.name || 'the lead'}
              after={afterReply}
              onAfter={(after) => {
                setTiming({ key: timingKey, after })
                focusEnd()
              }}
            />
          )}
          {busy && canSend && !status && !activity && (!steerable || reviewWaits) && (
            <Tip label={geminiWaits && !reviewing ? 'The Gemini review starts when the current reply ends' : reviewWaits ? 'The review starts on its own model when the current reply ends. Send now on the queued message starts it at once' : 'Sends when the current reply ends'} side="top">
              <span className="ml-1.5 shrink-0 text-[12px] text-ink-4">After the reply</span>
            </Tip>
          )}
          {!status && offersSide({ working: goesOn, words: text, can: canAside }) && <AskAside onAsk={askAside} />}
          <VoiceButton quiet={!voiceUsed} onHeard={heard} language={settings.voice?.language || 'english'} commands={settings.voice?.commands !== false} disabled={!target || gone} />

          {/* One Stop on the screen: here while no team is out, else in the title bar (composer/stop.ts). */}
          {boxStops && canSend && (
            <Tip label={stopLabel} kbd="Esc" side="top">
              <button
                type="button"
                data-stop
                onClick={stop}
                aria-label={stopLabel}
                className="ml-1.5 flex size-8 shrink-0 animate-pop items-center justify-center rounded-full bg-hover text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] transition-colors duration-150 hover:bg-active hover:text-ink"
              >
                <Square className="size-2.5 fill-current" strokeWidth={0} />
              </button>
            </Tip>
          )}
          {boxStops && !canSend ? (
            <Tip label={stopLabel} kbd="Esc" side="top">
              <button
                type="button"
                data-stop
                onClick={stop}
                aria-label={stopLabel}
                className="ml-1.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-ink text-inverse transition-opacity duration-150 hover:opacity-85"
              >
                <Square className="size-3 fill-current" strokeWidth={0} />
              </button>
            </Tip>
          ) : (
            <Tip label={sendLabel} kbd="Enter" side="top">
              <button
                type="button"
                data-steers={steering || undefined}
                onClick={() => void submit()}
                disabled={!canSend}
                aria-label={sendLabel}
                className={cn(
                  'send-task ml-1.5 flex h-8 shrink-0 items-center justify-center rounded-full transition-all duration-150 hover:scale-105 active:scale-95 disabled:scale-100 disabled:bg-active disabled:text-ink-4 disabled:shadow-none disabled:[background-image:none]',
                  crazy ? 'gap-1.5 pr-3.5 pl-3 text-[12.5px] font-semibold hover:scale-[1.03]' : 'w-8',
                  kind ? 'bg-accent text-white' : highEffort ? 'cu-send' : 'bg-ink text-inverse',
                )}
              >
                {crazy ? (
                  <>
                    <Flame key="crazy" className="size-[15px] animate-pop" strokeWidth={2.2} />
                    Go crazy
                  </>
                ) : (
                  <SendIcon key={kind || 'send'} className="size-4 animate-pop" strokeWidth={kind ? 2.2 : 2.4} />
                )}
              </button>
            </Tip>
          )}
        </div>
      </div>
      {/* On the start page the page itself draws this line. */}
      {chatId && <div className="flex h-[34px] items-center px-1 pt-1" data-steps-back><WhereLine /></div>}
      </div>
      <Done name="Composer" />
    </div>
  )
}
