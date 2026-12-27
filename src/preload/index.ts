import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { EnsembleApi, HubEvent, ScreenFrame } from '@shared/types'
import { JOB_METHODS } from '@shared/job'
import { WISH_METHODS } from '@shared/wishes'
import { KEY_METHODS } from '@shared/keys'
import { RUNNING_METHODS } from '@shared/running'
import { OPERATOR_METHODS } from '@shared/operator-ui'

const call =
  (method: string) =>
  (...args: unknown[]): Promise<never> =>
    ipcRenderer.invoke('ensemble', method, ...args) as Promise<never>

const METHODS = [
  'bootstrap',
  'switchDemo',
  'updateSettings',
  'previewPlacement',
  'side',
  'sidePrepare',
  'sideAsk',
  'sideStop',
  'sideClear',
  'sideTold',
  'result',
  'figuresRead',
  'figuresAge',
  'forkPick',
  'forkPage',
  'previewOpen',
  'previewBack',
  'previewClose',
  'previewOnline',
  'previewPoint',
  'previewWhere',
  'previewScroll',
  'previewTry',
  'previewShot',
  'devStart',
  'devStop',
  'phoneNow',
  'phoneBefore',
  'phoneOn',
  'phoneOff',
  'discoverAccounts',
  'setupStatus',
  'installClaude',
  'addAccount',
  'updateAccount',
  'removeAccount',
  'refreshAccounts',
  'refreshModels',
  'geminiAllowance',
  'grokBot',
  'grokBotSave',
  'grokBotForget',
  'grokBotSend',
  'grokBotOpen',
  'login',
  'submitLoginCode',
  'cancelLogin',
  'logout',
  'createChat',
  'createFolder',
  'updateFolder',
  'deleteFolder',
  'importScan',
  'importRun',
  'removeAgent',
  'learning',
  'browserSites',
  'connectors',
  'connectorsFound',
  'connectorSave',
  'connectorRemove',
  'connectorTest',
  'connectorSignIn',
  'connectorCancelSignIn',
  'connectorSignOut',
  'browserForget',
  'resetLearning',
  'tuned',
  'forgetTuned',
  'paceFor',
  'roomFor',
  'waysFor',
  'paceKnown',
  'openChat',
  'openChatPart',
  'checkActivity',
  'updateChat',
  'deleteChat',
  'searchChats',
  'findOpen',
  'findAll',
  'usageLedger',
  'usageSpend',
  'approvedForYou',
  'usageSpendCsv',
  'usageSpendSave',
  'usageSpendHistory',

  'setChatLead',
  'setYouDecide',
  'dequeue',
  'sendNow',
  'remoteInfo',
  'remotePair',
  'remoteRemove',
  'remoteReach',
  'remoteReachSet',
  'remoteTailscaleCert',
  'roomInfo',
  'roomShare',
  'roomJoin',
  'roomRemove',
  'roomStop',
  'roomLeave',
  'roomNote',
  'space',
  'trace',
  'evidence',
  'tracePath',
  'unattendedToday',
  'steer',
  'resumeChat',
  'dismissRecovery',
  'homeFacts',
  'things',
  'dismissNextStep',
  'resumeClips',
  'olderClips',
  'reuseClips',
  'repairNow',
  'exportChat',
  'folderChanges',
  'folderProbe',
  'firstFolders',
  'makeFirstFolder',
  'fileDiff',
  'previewDeliverable',
  'openDoc',
  'saveDeliverableCopy',
  'videoCapability',
  'clipSizes',
  'estimateClips',
  'cancelEstimate',
  'soundReach',
  'rewind',
  'outboxView',
  'outboxSend',
  'outboxDrop',
  'outboxAllow',
  'outboxForbid',
  'outboxClear',
  'keptList',
  'keptBack',
  'wayBack',
  'undoList',
  'undoPreview',
  'undoDiff',
  'undoApply',
  'undoRedo',
  'whyLine',
  'timeLine',
  'joinedLook',
  'timePlan',
  'timeGo',
  'timeThing',
  'timeText',
  'timeDiffer',
  'listImages',
  'saveImage',
  'saveText',
  'fileNames',
  'screenWatch',
  'screenInput',
  'screenGo',
  'screenOpen',
  'screenClose',
  'vaultList',
  'createVault',
  'vaultSearch',
  'vaultRead',
  'vaultOpen',
  'cortexLibrary',
  'cortexStudy',
  'cortexSaveStudy',
  'liveStudy',
  'liveStudySave',
  'liveStudyUndo',
  'cortexTree',
  'cortexList',
  'cortexRecent',
  'cortexSearch',
  'cortexRead',
  'cortexSave',
  'cortexAsset',
  'cortexReview',
  'cortexDecide',
  'cortexGraph',
  'cortexTime',
  'cortexActivity',
  'cortexNoteSettings',
  'cortexPropertyIndex',
  'cortexResort',
  'cortexResortLast',
  'cortexAcceptLinks',
  'cortexRelated',
  'cortexUndoLinks',
  'cortexResortCancel',
  'cortexConnectStatus',
  'cortexConnectPlan',
  'cortexConnect',
  'cortexDisconnect',
  'cortexDiagnose',
  'cortexDiagnosisLast',
  'cortexTumors',
  'cortexTumorAct',
  'cortexDiagnoseCancel',
  'cortexImportDetect',
  'cortexImportPreview',
  'cortexImportStart',
  'cortexImportCancel',
  'cortexImportResult',
  'cortexImportUpdate',
  'cortexImportStatus',
  'cortexImportDefaultDestination',
  'cortexImportPickDestination',
  'cortexImportVerify',
  'cortexImportReport',
  'cortexImportLibraries',
  'cortexImportAsk',
  'cortexImportDismiss',
  'send',
  'prepareChat',
  'stop',
  'setGoal',
  'goalAction',
  'addLoop',
  'updateLoop',
  'removeLoop',
  'runLoop',
  'enhance',
  'setUltra',
  'setChatWorktrees',
  'setPace',
  'setTimeBox',
  'worktreeReview',
  'worktreeDiff',
  'worktreeMerge',
  'worktreeChanges',
  'worktreeLoss',
  'worktreeDiscard',
  'worktreeSummary',
  'newProject',
  'storageView',
  'storageLine',
  'storageClean',
  'storageAlways',
  'storageTrash',
  'storageMove',
  'recordsView',
  'recordsPack',
  'recordsUnpack',
  'recordsDays',
  'workCopies',
  'cleanWorkCopies',
  'bringBackCopy',
  'deleteSetAside',
  'workCopiesOffer',
  'workCopiesAnswered',
  'githubList',
  'githubItem',
  'buttons',
  'keepButton',
  'stays',
  'stayOffer',
  'keepCurrent',
  'checkStay',
  'repairStay',
  'removeStay',
  'checkButton',
  'runButton',
  'stopButton',
  'handButton',
  'buttonSteps',
  'renameButton',
  'removeButton',
  'watches',
  'saveWatch',
  'removeWatch',
  'runWatch',
  'moveMessage',
  'openMoves',
  'settleMoves',
  'awayOffer',
  'awayDigest',
  'awayAnswered',
  'inbox',
  'markInbox',
  'respondPermission',
  'respondSocial',
  'braveStatus',
  'bravePair',
  'braveUnpair',
  'braveOpenFolder',
  'respondQuestion',
  'respondParallel',
  'cancelTask',
  'saveMemory',
  'deleteMemory',
  'forgetMemory',
  'undoMemory',
  'decideMemory',
  'toldMemory',
  'memoryCore',
  'reviewMemory',
  'skillText',
  'skillSet',
  'skillRemove',
  'skillVersions',
  'skillRestore',
  'skillProblems',
  'pickFolder',
  'pickFiles',
  'scanFilm',
  'cancelFilmScan',
  'saveFilmProject',
  'openPath',
  'openLocal',
  'showInFolder',
  'copyImage',
  'openExternal',
  'checkUpdates',
  'dimWindowButtons',
  'presentLaunch',
  'installUpdate',
] as const

const api: Record<string, unknown> = {}
for (const m of METHODS) api[m] = call(m)
// The Operator's calls (src/main/operator/ipc.ts). Its engine's port and token never reach the window.
for (const m of OPERATOR_METHODS) api[m] = call(m)
// Jobs and their commands (src/shared/job.ts), and the list of wishes (src/shared/wishes.ts).
for (const m of [...JOB_METHODS, ...RUNNING_METHODS, ...WISH_METHODS, ...KEY_METHODS]) api[m] = call(m)

api.onCortexImport = (cb: (ev: unknown) => void): (() => void) => {
  const listener = (_e: unknown, ev: unknown): void => cb(ev)
  ipcRenderer.on('cortex:import', listener)
  return () => ipcRenderer.removeListener('cortex:import', listener)
}
// Progress of Re-sort and Diagnose (src/main/cortex/resort-ipc.ts, diagnose-ipc.ts send these channels).
api.onCortexResort = (cb: (ev: unknown) => void): (() => void) => {
  const listener = (_e: unknown, ev: unknown): void => cb(ev)
  ipcRenderer.on('cortex:resort', listener)
  return () => ipcRenderer.removeListener('cortex:resort', listener)
}
api.onCortexDiagnose = (cb: (ev: unknown) => void): (() => void) => {
  const listener = (_e: unknown, ev: unknown): void => cb(ev)
  ipcRenderer.on('cortex:diagnose', listener)
  return () => ipcRenderer.removeListener('cortex:diagnose', listener)
}
api.onEvent = (cb: (ev: HubEvent) => void): (() => void) => {
  const listener = (_e: unknown, ev: HubEvent): void => cb(ev)
  ipcRenderer.on('hub', listener)
  return () => ipcRenderer.removeListener('hub', listener)
}

// The quick ask bar (src/main/quick.ts): its window's own calls, and the one that opens it.
for (const [name, channel] of Object.entries({ quickOpen: 'quick-open', quickReady: 'quick-ready', quickShown: 'quick-shown', quickHide: 'quick-hide', quickSize: 'quick-size', quickWatch: 'quick-watch', quickScreen: 'quick-screen', quickClip: 'quick-clip', quickMain: 'quick-main', quickTell: 'quick-tell' })) {
  api[name] = (...args: unknown[]) => ipcRenderer.invoke(channel, ...args)
}
for (const [name, channel] of Object.entries({ onQuickShow: 'quick-show', onQuickHidden: 'quick-hidden', onQuickBlur: 'quick-blur' })) {
  api[name] = (cb: (v: unknown) => void): (() => void) => {
    const listener = (_e: unknown, v: unknown): void => cb(v)
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.removeListener(channel, listener)
  }
}

api.onFrame = (cb: (f: ScreenFrame) => void): (() => void) => {
  const listener = (_e: unknown, f: ScreenFrame): void => cb(f)
  ipcRenderer.on('frame', listener)
  return () => ipcRenderer.removeListener('frame', listener)
}

api.frameSeen = (key: string): void => ipcRenderer.send('frame-seen', key)
api.dragOut = (p: string): void => ipcRenderer.send('drag-out', p)
api.onChime = (cb: (kind: 'done' | 'needs') => void): (() => void) => {
  const listener = (_e: unknown, kind: 'done' | 'needs'): void => cb(kind)
  ipcRenderer.on('chime', listener)
  return () => ipcRenderer.removeListener('chime', listener)
}

// A mini app from an answer is handed over and comes back as an address in the locked box.
api.appFrame = (req: { html: string; theme: Record<string, string>; dark: boolean }): Promise<string> => ipcRenderer.invoke('iui-app', req) as Promise<string>

api.fileUrl = (p: string): string => `media://local/${encodeURIComponent(p)}`

// Dropped files only reveal their path through this call.
api.pathForFile = (f: File): string => {
  try {
    return webUtils.getPathForFile(f)
  } catch {
    return ''
  }
}

contextBridge.exposeInMainWorld('ensemble', api as unknown as EnsembleApi)
