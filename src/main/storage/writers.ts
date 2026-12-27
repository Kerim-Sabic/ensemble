import { execFile } from 'node:child_process'
import path from 'node:path'
import type { Writer } from '@shared/disk-map'
import { win } from '../copy-base'

// Who fills the drive this moment. Asking the system what each program has written, twice, takes seconds; walking folders
// for the same answer takes minutes. The command line often names the folder it goes to.

interface Row { pid: number; name: string; bytes: number; line: string }

const ASK = "$ErrorActionPreference='SilentlyContinue'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; function a { Get-CimInstance Win32_Process -Property ProcessId,Name,WriteTransferCount,CommandLine | % { \"$($_.ProcessId)`t$($_.Name)`t$($_.WriteTransferCount)`t$($_.CommandLine -replace '\\s+',' ')\" } }; a; '=='; Start-Sleep -Seconds SECS; a"

export const readRows = (text: string): Row[] => text.split(/\r?\n/).flatMap((l) => {
  const [pid, name, bytes, ...line] = l.split('\t')
  return Number(pid) > 0 && name && Number.isFinite(Number(bytes)) ? [{ pid: Number(pid), name, bytes: Number(bytes), line: line.join(' ') }] : []
})

/** A folder the command line names for what it writes, or the last absolute one in it. Never anything else of it: it may hold keys. */
export function folderIn(line: string): string | undefined {
  const words = [...line.matchAll(/"([^"]+)"|(\S+)/g)].map((m) => m[1] ?? m[2]).slice(1)
  const absolute = (w: string): string | undefined => {
    const at = /^(?:--?[\w-]+=)?["']?([a-z]:[\\/][^"'|<>*?]+|\/[^"'|<>*?]+)["']?$/i.exec(w)?.[1]
    return at && path.isAbsolute(at) && !/\.(?:exe|js|mjs|cjs|ts|py|cmd|bat|dll|jar|sh)$/i.test(at) ? at : undefined
  }
  const named = words.findIndex((w) => /^--?(?:basetemp|out(?:put|dir|-dir)?|o|d|dest|destination|target(?:-dir)?|dir|to|cache-dir|temp|tmp)(?:=|$)/i.test(w))
  if (named >= 0) {
    const at = absolute(words[named]) ?? (words[named + 1] && !words[named].includes('=') ? absolute(words[named + 1]) : undefined)
    if (at) return at
  }
  const last = words.map(absolute).filter(Boolean).pop()
  return last && path.extname(last) ? path.dirname(last) : last
}

/** The one that wrote most between two looks, when it was much. The system and virus scanners write for others. */
export function most(before: readonly Row[], after: readonly Row[], seconds: number): Writer | null {
  const was = new Map(before.map((r) => [r.pid, r]))
  let best: { row: Row; bytes: number } | null = null
  for (const r of after) {
    if (/^(?:system|registry|memory compression|memcompression|msmpeng\.exe|searchindexer\.exe|svchost\.exe|idle)$/i.test(r.name)) continue
    const old = was.get(r.pid)
    const bytes = r.bytes - (old && old.name === r.name ? old.bytes : 0)
    if (bytes > (best?.bytes ?? 0)) best = { row: r, bytes }
  }
  const perMinute = best ? Math.round((best.bytes / seconds) * 60) : 0
  return best && perMinute > 60 * 1024 ** 2 ? { name: best.row.name.replace(/\.exe$/i, ''), perMinute, folder: folderIn(best.row.line) } : null
}

export async function writer(seconds = 5): Promise<Writer | null> {
  if (!win) return null
  const text = await new Promise<string>((done) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ASK.replace('SECS', String(seconds))], { windowsHide: true, timeout: 40_000, maxBuffer: 16 * 1024 * 1024 }, (_e, out) => done(String(out || ''))))
  const [a, b] = text.split(/^==\r?$/m)
  return a && b ? most(readRows(a), readRows(b), seconds) : null
}
