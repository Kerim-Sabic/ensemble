// Reads a vault's .obsidian settings: which plugins are on, where attachments go, how links are written.

import fs from 'node:fs'
import path from 'node:path'
import { fsPath } from './fsx'

export interface PluginInfo {
  id: string
  name: string
  version?: string
  /** The plugin saved its own settings or data in the vault. */
  hasData: boolean
}

export interface ObsidianSettings {
  /** True when the folder has a .obsidian folder at all. */
  present: boolean
  app: Record<string, unknown>
  appearance: Record<string, unknown>
  corePlugins: string[]
  communityPlugins: PluginInfo[]
  dailyNotes?: Record<string, unknown>
  templates?: Record<string, unknown>
  attachments: { mode: 'vault-root' | 'folder' | 'same-folder' | 'subfolder-of-note'; folder?: string }
  links: { format: 'wikilink' | 'markdown'; relative: boolean; autoUpdate: boolean }
  newNoteLocation: { mode: string; folder?: string }
  /** Folders and patterns the user told Obsidian to ignore. */
  excludedFilters: string[]
  templatesFolder?: string
}

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse((await fs.promises.readFile(fsPath(file), 'utf8')).replace(/^﻿/, ''))
  } catch {
    return undefined
  }
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

export async function readObsidianSettings(root: string): Promise<ObsidianSettings> {
  const dir = path.join(root, '.obsidian')
  let present = false
  try {
    present = (await fs.promises.stat(fsPath(dir))).isDirectory()
  } catch {
    /* no .obsidian */
  }
  const app = obj(await readJson(path.join(dir, 'app.json')))
  const appearance = obj(await readJson(path.join(dir, 'appearance.json')))
  const coreRaw = await readJson(path.join(dir, 'core-plugins.json'))
  // Newer Obsidian writes { name: true|false }; older versions wrote a list of enabled names.
  const corePlugins = Array.isArray(coreRaw)
    ? coreRaw.filter((x): x is string => typeof x === 'string')
    : Object.entries(obj(coreRaw))
        .filter(([, on]) => on === true)
        .map(([k]) => k)
  const communityRaw = await readJson(path.join(dir, 'community-plugins.json'))
  const ids = Array.isArray(communityRaw) ? communityRaw.filter((x): x is string => typeof x === 'string') : []
  const communityPlugins: PluginInfo[] = []
  for (const id of ids) {
    const pdir = path.join(dir, 'plugins', id)
    const manifest = obj(await readJson(path.join(pdir, 'manifest.json')))
    let hasData = false
    try {
      hasData = (await fs.promises.stat(fsPath(path.join(pdir, 'data.json')))).isFile()
    } catch {
      /* no data */
    }
    communityPlugins.push({ id, name: typeof manifest.name === 'string' ? manifest.name : id, version: typeof manifest.version === 'string' ? manifest.version : undefined, hasData })
  }
  const dailyNotes = await readJson(path.join(dir, 'daily-notes.json'))
  const templates = await readJson(path.join(dir, 'templates.json'))

  const attachRaw = typeof app.attachmentFolderPath === 'string' ? app.attachmentFolderPath : '/'
  let attachments: ObsidianSettings['attachments']
  if (attachRaw === '/' || attachRaw === '') attachments = { mode: 'vault-root' }
  else if (attachRaw === './') attachments = { mode: 'same-folder' }
  else if (attachRaw.startsWith('./')) attachments = { mode: 'subfolder-of-note', folder: attachRaw.slice(2) }
  else attachments = { mode: 'folder', folder: attachRaw.replace(/^\/+|\/+$/g, '') }

  const markdown = app.useMarkdownLinks === true
  const newLinkFormat = typeof app.newLinkFormat === 'string' ? app.newLinkFormat : 'shortest'
  const newLoc = typeof app.newFileLocation === 'string' ? app.newFileLocation : 'root'
  const tpl = obj(templates)
  const corePluginTpl = typeof tpl.folder === 'string' ? tpl.folder : undefined

  return {
    present,
    app,
    appearance,
    corePlugins,
    communityPlugins,
    dailyNotes: dailyNotes ? obj(dailyNotes) : undefined,
    templates: templates ? tpl : undefined,
    attachments,
    links: { format: markdown ? 'markdown' : 'wikilink', relative: newLinkFormat === 'relative', autoUpdate: app.alwaysUpdateLinks === true },
    newNoteLocation: { mode: newLoc, folder: typeof app.newFileFolderPath === 'string' ? app.newFileFolderPath : undefined },
    excludedFilters: Array.isArray(app.userIgnoreFilters) ? app.userIgnoreFilters.filter((x): x is string => typeof x === 'string') : [],
    templatesFolder: corePluginTpl,
  }
}
