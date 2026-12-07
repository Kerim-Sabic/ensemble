// detectObsidianVaults: finds the vaults a person has, from Obsidian's own list and by looking for .obsidian folders.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import type { VaultCandidate } from './types'

export interface DetectOptions {
  /** For tests: pretend to be another system. */
  platform?: NodeJS.Platform
  home?: string
  env?: Record<string, string | undefined>
  /** Look for .obsidian folders in the usual places as well as reading Obsidian's list. Default true. */
  scan?: boolean
  /** More folders to look in (one level of vaults, up to 3 deep). */
  extraRoots?: string[]
  /** How deep to look below each root. Default 3. */
  depth?: number
}

/** Where Obsidian keeps its list of vaults, for each system. Several on Linux: plain, Flatpak, Snap. */
export function registryFiles(o: Pick<DetectOptions, 'platform' | 'home' | 'env'> = {}): string[] {
  const platform = o.platform ?? process.platform
  const home = o.home ?? os.homedir()
  const env = o.env ?? process.env
  if (platform === 'win32') {
    const appdata = env.APPDATA ?? path.join(home, 'AppData', 'Roaming')
    return [path.join(appdata, 'obsidian', 'obsidian.json')]
  }
  if (platform === 'darwin') return [path.join(home, 'Library', 'Application Support', 'obsidian', 'obsidian.json')]
  const xdg = env.XDG_CONFIG_HOME || path.join(home, '.config')
  const files = [path.join(xdg, 'obsidian', 'obsidian.json'), path.join(home, '.config', 'obsidian', 'obsidian.json'), path.join(home, '.var', 'app', 'md.obsidian.Obsidian', 'config', 'obsidian', 'obsidian.json'), path.join(home, 'snap', 'obsidian', 'current', '.config', 'obsidian', 'obsidian.json')]
  try {
    for (const rev of fs.readdirSync(path.join(home, 'snap', 'obsidian'))) {
      if (/^\d+$/.test(rev)) files.push(path.join(home, 'snap', 'obsidian', rev, '.config', 'obsidian', 'obsidian.json'))
    }
  } catch {
    /* no snap */
  }
  return [...new Set(files)]
}

function readRegistry(file: string): VaultCandidate[] {
  let json: { vaults?: Record<string, { path?: string; ts?: number; open?: boolean }> }
  try {
    json = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''))
  } catch {
    return []
  }
  const out: VaultCandidate[] = []
  for (const v of Object.values(json.vaults ?? {})) {
    if (!v || typeof v.path !== 'string') continue
    out.push({
      path: v.path,
      name: path.basename(v.path) || v.path,
      lastOpened: typeof v.ts === 'number' ? new Date(v.ts).toISOString() : undefined,
      open: v.open === true ? true : undefined,
      exists: isDir(v.path),
      source: 'registry',
      registry: file,
    })
  }
  return out
}

const isDir = (p: string): boolean => {
  try {
    return fs.statSync(p).isDirectory()
  } catch {
    return false
  }
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'appdata', 'library', '$recycle.bin', 'windows', 'program files', 'program files (x86)', 'programdata', '.cache', '.npm', '.cargo', '.rustup', '.nvm', '.cortex', 'venv', '.venv'])

function scanFor(roots: string[], depth: number, seen: Set<string>): VaultCandidate[] {
  const out: VaultCandidate[] = []
  const walk = (dir: string, left: number): void => {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    if (entries.some((e) => e.name === '.obsidian' && e.isDirectory())) {
      const key = process.platform === 'win32' ? dir.toLowerCase() : dir
      if (!seen.has(key)) {
        seen.add(key)
        let mtime: string | undefined
        try {
          mtime = fs.statSync(path.join(dir, '.obsidian')).mtime.toISOString()
        } catch {
          /* ignore */
        }
        out.push({ path: dir, name: path.basename(dir), lastOpened: mtime, exists: true, source: 'scan' })
      }
      return // a vault inside a vault is part of the outer one
    }
    if (left <= 0) return
    for (const e of entries) {
      if (!e.isDirectory() || SKIP_DIRS.has(e.name.toLowerCase()) || (e.name.startsWith('.') && e.name !== '.obsidian')) continue
      walk(path.join(dir, e.name), left - 1)
    }
  }
  for (const r of roots) if (isDir(r)) walk(r, depth)
  return out
}

/** Folders where people keep vaults. */
function commonRoots(platform: NodeJS.Platform, home: string, env: Record<string, string | undefined>): string[] {
  const roots = [home, path.join(home, 'Documents'), path.join(home, 'Desktop'), path.join(home, 'Downloads')]
  for (const k of ['OneDrive', 'OneDriveConsumer', 'OneDriveCommercial']) if (env[k]) roots.push(env[k] as string)
  roots.push(path.join(home, 'OneDrive'), path.join(home, 'Dropbox'), path.join(home, 'Google Drive'), path.join(home, 'iCloud Drive'))
  if (platform === 'darwin') roots.push(path.join(home, 'Library', 'Mobile Documents', 'iCloud~md~obsidian', 'Documents'), path.join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs'))
  return [...new Set(roots)]
}

async function scanForAsync(roots: string[], depth: number, seen: Set<string>): Promise<VaultCandidate[]> {
  const out: VaultCandidate[] = []
  const walk = async (dir: string, left: number): Promise<void> => {
    let entries: fs.Dirent[]
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    if (entries.some((e) => e.name === '.obsidian' && e.isDirectory())) {
      const key = process.platform === 'win32' ? dir.toLowerCase() : dir
      if (!seen.has(key)) {
        seen.add(key)
        let mtime: string | undefined
        try {
          mtime = (await fs.promises.stat(path.join(dir, '.obsidian'))).mtime.toISOString()
        } catch {
          /* ignore */
        }
        out.push({ path: dir, name: path.basename(dir), lastOpened: mtime, exists: true, source: 'scan' })
      }
      return
    }
    if (left <= 0) return
    const subs = entries.filter((e) => e.isDirectory() && !SKIP_DIRS.has(e.name.toLowerCase()) && !e.name.startsWith('.'))
    await Promise.all(subs.map((e) => walk(path.join(dir, e.name), left - 1)))
  }
  await Promise.all(roots.map((r) => (isDir(r) ? walk(r, depth) : Promise.resolve())))
  return out
}

/** Same result as detectObsidianVaults, but the folder scan yields to the event loop (use this in the app's main process). */
export async function detectObsidianVaultsAsync(o: DetectOptions = {}): Promise<VaultCandidate[]> {
  const platform = o.platform ?? process.platform
  const home = o.home ?? os.homedir()
  const env = o.env ?? process.env
  const found = detectObsidianVaults({ ...o, scan: false })
  if (o.scan === false) return found
  const seen = new Set(found.map((v) => (platform === 'win32' ? path.resolve(v.path).toLowerCase() : path.resolve(v.path))))
  const scanned = await scanForAsync([...(o.extraRoots ?? []), ...commonRoots(platform, home, env)], o.depth ?? 3, new Set())
  for (const v of scanned) {
    const k = platform === 'win32' ? path.resolve(v.path).toLowerCase() : path.resolve(v.path)
    if (seen.has(k)) continue
    seen.add(k)
    found.push(v)
  }
  return found.sort((a, b) => Number(b.exists) - Number(a.exists) || (b.lastOpened ?? '').localeCompare(a.lastOpened ?? ''))
}

export function detectObsidianVaults(o: DetectOptions = {}): VaultCandidate[] {
  const platform = o.platform ?? process.platform
  const home = o.home ?? os.homedir()
  const env = o.env ?? process.env
  const found: VaultCandidate[] = []
  const seen = new Set<string>()
  const norm = (p: string): string => (platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p))
  for (const file of registryFiles({ platform, home, env })) {
    for (const v of readRegistry(file)) {
      if (seen.has(norm(v.path))) continue
      seen.add(norm(v.path))
      found.push(v)
    }
  }
  if (o.scan !== false) {
    const scanned = scanFor([...(o.extraRoots ?? []), ...commonRoots(platform, home, env)], o.depth ?? 3, new Set())
    for (const v of scanned) {
      if (seen.has(norm(v.path))) continue
      seen.add(norm(v.path))
      found.push(v)
    }
  }
  // Vaults that exist first, the most recently opened first.
  return found.sort((a, b) => Number(b.exists) - Number(a.exists) || (b.lastOpened ?? '').localeCompare(a.lastOpened ?? ''))
}
