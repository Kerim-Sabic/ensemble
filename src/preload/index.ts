import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { EnsembleApi, HubEvent, ScreenFrame } from '@shared/types'

const call =
  (method: string) =>
  (...args: unknown[]): Promise<never> =>
    ipcRenderer.invoke('ensemble', method, ...args) as Promise<never>

const METHODS = [
  'bootstrap',
  'switchDemo',
  'updateSettings',
  'discoverAccounts',
  'setupStatus',
  'installClaude',
  'addAccount',
  'updateAccount',
  'removeAccount',
  'refreshAccounts',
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
  'openChat',
  'updateChat',
  'deleteChat',
  'searchChats',
  'setChatLead',
  'dequeue',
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
  'trace',
  'evidence',
  'tracePath',
  'unattendedToday',
  'steer',
  'resumeChat',
  'dismissRecovery',
  'exportChat',
  'folderChanges',
  'folderProbe',
  'firstFolders',
  'makeFirstFolder',
  'fileDiff',
  'rewind',
  'listImages',
  'saveImage',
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
  'send',
  'stop',
  'setGoal',
  'goalAction',
  'addLoop',
  'updateLoop',
  'removeLoop',
  'runLoop',
  'enhance',
  'setUltra',
  'githubList',
  'githubItem',
  'watches',
  'saveWatch',
  'removeWatch',
  'runWatch',
  'inbox',
  'markInbox',
  'respondPermission',
  'respondQuestion',
  'cancelTask',
  'saveMemory',
  'deleteMemory',
  'forgetMemory',
  'undoMemory',
  'decideMemory',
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
  'openPath',
  'openLocal',
  'showInFolder',
  'copyImage',
  'openExternal',
  'installUpdate',
] as const

const api: Record<string, unknown> = {}
for (const m of METHODS) api[m] = call(m)

api.onEvent = (cb: (ev: HubEvent) => void): (() => void) => {
  const listener = (_e: unknown, ev: HubEvent): void => cb(ev)
  ipcRenderer.on('hub', listener)
  return () => ipcRenderer.removeListener('hub', listener)
}

api.onFrame = (cb: (f: ScreenFrame) => void): (() => void) => {
  const listener = (_e: unknown, f: ScreenFrame): void => cb(f)
  ipcRenderer.on('frame', listener)
  return () => ipcRenderer.removeListener('frame', listener)
}

api.frameSeen = (key: string): void => ipcRenderer.send('frame-seen', key)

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
