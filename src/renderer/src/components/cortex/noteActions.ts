// What the switcher, the palette, Today and New note share: make a note (from a template or not), open today's note,
// and list the templates. Obsidian's own settings, carried over by an import, decide the folder, the date format and
// the template, so a person who moved keeps their habits.
import type { CortexNoteRow, CortexNoteSettings } from '@shared/cortex-types'
import { api } from '@/lib/util'
import { useStore } from '@/store'
import { useCortex } from './cortexStore'
import { dailyPath, fillTemplate, templatePath, templatesFolder } from './notesKit'

/** A file name a person can type: no path characters, no ".md" at the end, single spaces. */
export const cleanName = (s: string): string => s.trim().replace(/[\\/:*?"<>|#^[\]]+/g, ' ').replace(/\s+/g, ' ').replace(/\.md$/i, '').trim()

const nameOf = (p: string): string => p.replace(/\.md$/i, '').split('/').pop() || p

let settings: { at: number; v: CortexNoteSettings } | null = null
export async function noteSettings(): Promise<CortexNoteSettings> {
  if (settings && Date.now() - settings.at < 15000) return settings.v
  const v = await api.cortexNoteSettings().catch(() => ({}) as CortexNoteSettings)
  settings = { at: Date.now(), v }
  return v
}

/** The exact note at this path, or null. (cortexRead also finds notes by name; here only this path counts.) */
async function exists(path: string): Promise<boolean> {
  const n = await api.cortexRead(path).catch(() => null)
  return !!n && n.path.toLowerCase() === path.toLowerCase()
}

async function templateText(ref: string | null, title: string, s: CortexNoteSettings): Promise<string | null> {
  if (!ref) return null
  const t = await api.cortexRead(ref).catch(() => null)
  return t ? fillTemplate(t.content, { title, date: new Date(), dateFormat: s.templates?.dateFormat, timeFormat: s.templates?.timeFormat }) : null
}

/**
 * Makes a note and opens it for writing. Never overwrites: a note that is already there is opened instead.
 * Returns the note's path, or null when it could not be made (the person is told why).
 */
export async function createNote(name: string, folder: string, template?: string | null): Promise<string | null> {
  const toast = useStore.getState().toast
  const clean = cleanName(name)
  if (!clean) {
    toast('Give the note a name first.', 'info')
    return null
  }
  const path = `${folder ? folder + '/' : ''}${clean}.md`
  const { open, bump } = useCortex.getState()
  if (await exists(path)) {
    open(path)
    return path
  }
  const s = await noteSettings()
  const body = (await templateText(template ?? null, clean, s)) ?? `# ${clean}\n\n`
  const r = await api.cortexSave(path, body, 'create-only').catch(() => null)
  if (!r || (!r.ok && !r.conflict)) {
    toast(r && !r.ok && 'error' in r && r.error ? r.error : 'That note could not be made.', 'error')
    return null
  }
  bump()
  open(path, { edit: true })
  return path
}

/** Opens today's note, making it first (from the daily template) when it is not there yet. */
export async function openToday(): Promise<string | null> {
  const s = await noteSettings()
  const path = dailyPath(s.daily, new Date())
  const { open, bump } = useCortex.getState()
  if (await exists(path)) {
    open(path)
    return path
  }
  const title = nameOf(path)
  const body = (await templateText(templatePath(s.daily?.template), title, s)) ?? `# ${title}\n\n`
  const r = await api.cortexSave(path, body, 'create-only').catch(() => null)
  if (!r || (!r.ok && !r.conflict)) {
    useStore.getState().toast('Today’s note could not be made.', 'error')
    return null
  }
  bump()
  open(path, { edit: true })
  return path
}

/** The notes in the templates folder (the Templates setting, else a top-level folder called Templates). */
export async function listTemplates(): Promise<{ folder: string | null; rows: CortexNoteRow[] }> {
  const [s, tree] = await Promise.all([noteSettings(), api.cortexTree().catch(() => null)])
  const folder = templatesFolder(s, (tree?.children || []).map((c) => c.path))
  if (!folder) return { folder: null, rows: [] }
  const rows = await api.cortexList(folder).catch(() => [] as CortexNoteRow[])
  return { folder, rows: rows.filter((r) => r.folder === folder || r.folder.startsWith(folder + '/')) }
}
