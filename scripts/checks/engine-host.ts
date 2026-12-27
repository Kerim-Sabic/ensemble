// The app as the job engine sees it, for checks that have no hub: everything the engine can ask, with the answer of an app
// where nothing is going on. A check gives what it is about. Whoever lets the engine ask more adds it here.
import type { EngineHost } from '../../src/main/engine/part'

export function engineHost(own: Partial<EngineHost> & Pick<EngineHost, 'dataDir'>): EngineHost {
  const none = (): never => { throw new Error('This check has nothing of the kind.') }
  const all: EngineHost = {
    dataDir: own.dataDir, demo: true,
    emit: () => {}, chat: () => undefined, chats: () => [], lead: () => null, account: () => undefined, baseOf: (id) => id,
    tasks: () => [], rights: () => ({ permission: 'auto', accounts: [], folder: own.dataDir }), cut: () => [], atWork: () => 0, busy: () => false,
    wake: () => false, notice: () => {}, ask: async () => ({ decision: 'deny' }), gate: () => undefined, waitsFor: () => {}, runtime: () => null,
    begin: () => {}, next: () => {}, proven: () => {}, free: () => undefined, moveTo: () => false, sendBack: async () => ({ ok: false }), saveTask: () => true,
    judge: none, evidence: none, results: none,
    // A drive with room, and nobody who clears up.
    storage: () => ({ room: async (r: { at: string }) => ({ ok: true, at: r.at, done: () => {} }), keeper: () => {} }) as never, times: () => null, rows: () => [],
    now: () => ({ busy: false, asks: [], open: false, held: false, commands: false, repairing: false, cut: false, unread: false }),
    relevel: () => {},
    // A close by the app's own update: what was going on goes on at once, without a minute to say "Not now".
    updating: () => true, bootedAfter: () => false,
    bringIn: async (_c, _a, work) => work(), alone: async (_f, _w, work) => work(), copies: () => true, noted: async () => false,
    resume: async () => '', takeUp: () => {}, overdue: () => {}, dropHeld: () => {}, providerName: (a) => a.name, other: () => undefined,
    hand: () => undefined, leaving: async () => [], finish: () => {}, answer: () => {}, tell: () => {}, goalAnswered: () => '',
  }
  return { ...all, ...own }
}
