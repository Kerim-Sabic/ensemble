// Who keeps a library's index up to date, when more than one program has it open: Ensemble and the
// Cortex MCP server that Claude Code or Claude Desktop starts. Reading is safe for any number of
// programs (SQLite in WAL mode, busy_timeout); scanning the notes, following the folder and making
// vectors is one program's job at a time. That program holds the lease: a small file beside the
// index, renewed while it runs. Ensemble always takes it; the MCP server takes it only when nobody
// alive holds it, and gives it back when Ensemble starts. Writing a note is not covered by the lease:
// each write is locked per note (vault.ts `locked`) and refreshes only that note.
import fs from 'node:fs'
import path from 'node:path'

export interface LeaseInfo {
  pid: number
  /** 'ensemble' or 'cortex-mcp'. */
  who: string
  /** When it was last renewed (ms). */
  at: number
}

/** A lease not renewed for this long is free, even if its process seems alive (a hung program). */
export const LEASE_MS = 90_000
/** How often a holder renews it. */
export const RENEW_MS = 30_000

export const leaseFile = (indexDir: string): string => path.join(indexDir, 'writer.lease')

export function readLease(indexDir: string): LeaseInfo | null {
  try {
    const l = JSON.parse(fs.readFileSync(leaseFile(indexDir), 'utf8')) as LeaseInfo
    return typeof l?.pid === 'number' && typeof l.at === 'number' ? l : null
  } catch {
    return null
  }
}

/** Whether a process is running (a process of another user counts as running). */
export function alive(pid: number): boolean {
  if (!pid || pid < 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** The lease's holder when it is someone else who is alive and has renewed it lately; null when it is free (or ours). */
export function heldByOther(indexDir: string, now = Date.now()): LeaseInfo | null {
  const l = readLease(indexDir)
  if (!l || l.pid === process.pid) return null
  return alive(l.pid) && now - l.at < LEASE_MS ? l : null
}

function put(indexDir: string, info: LeaseInfo): void {
  fs.mkdirSync(indexDir, { recursive: true })
  const file = leaseFile(indexDir)
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(info))
  fs.renameSync(tmp, file)
}

/**
 * Takes the lease when it is free, or always with `force` (Ensemble). Returns whether this process
 * holds it afterwards: two programs taking it at once both write, and the read back says who won.
 */
export function takeLease(indexDir: string, who: string, force = false): boolean {
  if (!force && heldByOther(indexDir)) return false
  try {
    put(indexDir, { pid: process.pid, who, at: Date.now() })
  } catch {
    return false
  }
  return readLease(indexDir)?.pid === process.pid
}

/** Renews the lease if this process still holds it. Returns whether it does. */
export function renewLease(indexDir: string, who: string): boolean {
  const l = readLease(indexDir)
  if (l && l.pid !== process.pid && alive(l.pid) && Date.now() - l.at < LEASE_MS) return false
  try {
    put(indexDir, { pid: process.pid, who, at: Date.now() })
    return true
  } catch {
    return false
  }
}

/** Gives the lease back, if this process holds it. */
export function releaseLease(indexDir: string): void {
  if (readLease(indexDir)?.pid !== process.pid) return
  try {
    fs.rmSync(leaseFile(indexDir), { force: true })
  } catch {
    /* the next taker sees it is stale */
  }
}
