// "Bring your knowledge to Cortex": the main-process side. It wraps the importer (src/cortex/import) for the
// window: detect Obsidian vaults, preview, transfer with progress, cancel and resume, update, verify, read the
// last report, remember which libraries came from which vault, and say whether the app should ask.
//
// The vault is only ever read. A finished, verified transfer is recorded in the settings as a Cortex
// library; the team's vault path is NOT switched here, that stays the user's choice.

import path from 'node:path'
import type { CortexImportService, CortexImportServiceOptions } from '../cortex/import'
import type { CortexImportAsk, CortexLibraryRecord } from '../shared/cortex-import-types'
import type { Settings } from '../shared/types'

export interface CortexImportHost {
  settings(): Settings
  updateSettings(patch: Partial<Settings>): unknown
  /** Pushes an event to the window (channel 'cortex:import'). */
  send(channel: string, payload: unknown): void
  /** The folder picker. */
  pickFolder(): Promise<string | null>
  /** Index the new library (the "index" step). Optional: without it the transfer ends after the links check. */
  afterImport?: CortexImportServiceOptions['afterImport']
  /** For checks. */
  detectVaults?: CortexImportServiceOptions['detectVaults']
  defaultDestination?: CortexImportServiceOptions['defaultDestination']
}

const same = (a: string, b: string): boolean => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()

export function cortexImportApi(host: CortexImportHost) {
  let made: Promise<CortexImportService> | undefined
  /** Once it is there. Without it nothing was begun: there is nothing to stop and nothing to tell of. */
  let there: CortexImportService | undefined
  // Read when it is first asked for: most people bring their notes once, or never.
  const svc = (): Promise<CortexImportService> => (made ??= import('../cortex/import').then(({ createCortexImportService }) => there = createCortexImportService({
    emit: (e) => host.send('cortex:import', e),
    afterImport: host.afterImport,
    detectVaults: host.detectVaults,
    defaultDestination: host.defaultDestination,
    onFinish: ({ source, destination, result }) => {
      // Only a transfer that copied everything, matched every hash and kept every link counts as a library.
      if (!result.ok) return
      const rep = result.report
      const libs = host.settings().cortexLibraries ?? []
      const prev = libs.find((l) => same(l.path, destination))
      const rec: CortexLibraryRecord = {
        path: destination,
        name: path.basename(destination),
        source,
        importedAt: prev?.importedAt ?? Date.now(),
        verifiedAt: Date.now(),
        notes: rep.breakdown.notes.total,
        attachments: rep.breakdown.attachments.total,
        bytes: rep.counts.bytes,
        reportPath: path.join(destination, '.cortex', 'import-report.txt'),
      }
      host.updateSettings({ cortexLibraries: [...libs.filter((l) => !same(l.path, destination)), rec] })
    },
  })))

  const transferred = (vault: string): boolean => (host.settings().cortexLibraries ?? []).some((l) => same(l.source, vault))

  return {
    cortexImportDetect: async () => (await svc()).detect(),
    cortexImportPreview: async (p: string) => (await svc()).preview(String(p || '')),
    cortexImportStart: async (p: string, dest?: string): Promise<{ id: string }> => (await svc()).start(String(p || ''), dest ? String(dest) : undefined),
    cortexImportUpdate: async (p: string, dest: string): Promise<{ id: string }> => (await svc()).start(String(p || ''), String(dest || ''), { mode: 'update' }),
    cortexImportCancel: (id: string): void => there?.cancel(String(id)),
    cortexImportResult: (id: string) => there?.result(String(id)) ?? null,
    cortexImportStatus: async (p: string, dest?: string) => (await svc()).status(String(p || ''), dest ? String(dest) : undefined),
    cortexImportDefaultDestination: async (p: string) => (await svc()).destinationFor(String(p || '')),
    cortexImportPickDestination: () => host.pickFolder(),
    cortexImportVerify: async (p: string, dest: string, quick?: boolean) => (await svc()).verify(String(p || ''), String(dest || ''), { quick: quick === true }),
    cortexImportReport: async (dest: string) => (await svc()).report(String(dest || '')),
    cortexImportLibraries: (): CortexLibraryRecord[] => host.settings().cortexLibraries ?? [],

    /** Ask when there is an Obsidian vault that has not been transferred and the user has not said no to it. */
    cortexImportAsk: async (): Promise<CortexImportAsk> => {
      const dismissed = (host.settings().cortexImportDismissed ?? []).map((d) => d.toLowerCase())
      const vaults = (await (await svc()).detect()).filter((v) => !transferred(v.path) && !dismissed.includes(path.resolve(v.path).toLowerCase()))
      return { ask: vaults.length > 0, vaults }
    },
    cortexImportDismiss: async (p?: string): Promise<void> => {
      const now = (host.settings().cortexImportDismissed ?? []).map((d) => d.toLowerCase())
      const add = p ? [String(p)] : (await (await svc()).detect()).map((v) => v.path)
      const merged = [...new Set([...now, ...add.map((x) => path.resolve(x).toLowerCase())])]
      host.updateSettings({ cortexImportDismissed: merged })
    },
  }
}

export type CortexImportApi = ReturnType<typeof cortexImportApi>
