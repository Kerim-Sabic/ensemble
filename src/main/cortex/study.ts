import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import type { SkillLibrary } from '../skills'
import type { Library } from './library'
import {
  studyAddresses, skillTitle, relatedStudies, type StudyNeighbor, type StudyRevision, type StudySnapshot, type StudySaved,
} from '../../shared/study-map'

type StudyLibrary = Pick<SkillLibrary, 'scan' | 'list' | 'studyRevisions'>
const digest = (s: string) => createHash('sha256').update(s).digest('hex')
const MAX_NEIGHBORS = 500
const MAX_BACKLINKS = 20

// A study may quote untrusted pages. Never produce an image embed, executable link or
// frontmatter from their contents. Only app-resolved neighbors can create wiki links.
const literal = (s: string): string => s.replace(/[\r\n]/g, ' ').replace(/[\u0000-\u0008\u000b-\u001f]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/([\[\]\\\x60])/g, '\\$1')

export function studyNoteText(revision: StudyRevision, neighbors: StudyNeighbor[]): string {
  const { meta, body } = revision.file
  const related = relatedStudies(revision, neighbors)
    .filter(n => n.kind === 'note' && !n.copy && !/[\r\n#|^[\]<>]/.test(n.ref))
    .slice(0, MAX_BACKLINKS)
  const lines = [
    '---', 'type: study', 'ensemble_skill: ' + meta.name, 'revision: ' + revision.n, '---',
    '# ' + skillTitle(meta.name), '', literal(meta.description), '',
    'Saved on ' + meta.learned + ' · ' + literal(meta.checked), '',
    ...body.replace(/^#\s[^\n]+\n+/, '').split(/\r?\n/).map(line => literal(line)),
  ]
  if (meta.sources.length) lines.push('', '## Sources', '', ...meta.sources.map((s, i) => (i + 1) + '. ' + literal(s)))
  if (related.length) {
    lines.push('', '## Notes with a shared source', '',
      ...related.map(n => '- [[' + n.ref.replace(/\.md$/i, '') + ']] · ' + (n.refs.length > 1 ? 'sources ' : 'source ') + n.refs.join(', ')))
  }
  return lines.join('\n') + '\n'
}

// The only input from the window is the name of a skill. Recreate the snapshot
// from local records. The renderer cannot supply a path, text or links to write.
export function studySnapshot(skills: StudyLibrary, library: Library | null, name: string, pageNumber = 1): StudySnapshot | null {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) || name.length > 48) return null
  const history = skills.studyRevisions(name)
  const all = skills.list()
  const skill = all.find(s => !s.curated && s.name === name)
  if (!history || !skill) return null
  const wanted = new Set(history.revisions.flatMap(r => r.file.meta.sources.flatMap(studyAddresses)))
  const found: StudyNeighbor[] = []
  for (const other of all) {
    if (other.name === name || other.status !== 'active' || other.curated) continue
    const urls = [...new Set(other.sources.flatMap(studyAddresses).filter(u => wanted.has(u)))]
    if (urls.length) found.push({ kind: 'skill', ref: other.name, title: skillTitle(other.name), urls })
  }
  if (library) for (const n of library.studyNotes(name, wanted)) found.push(n)
  // Preserve explicit study copies even in a large library. Filesystem iteration
  // order can change on refresh. Use a stable order for both paging and export.
  const rank = (n: StudyNeighbor) => n.copy ? 0 : n.kind === 'skill' ? 1 : 2
  const pages = Math.max(1, Math.ceil(found.length / MAX_NEIGHBORS))
  const number = Number.isSafeInteger(pageNumber) ? Math.min(pages, Math.max(1, pageNumber)) : 1
  if (pages > 1) found.sort((a,b) => rank(a) - rank(b) || (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0))
  const neighbors = found.slice((number - 1) * MAX_NEIGHBORS, number * MAX_NEIGHBORS)
  const extra = found.length - neighbors.length
  const page = pages > 1 ? { number, pages, total: found.length } : undefined
  let preview: StudySnapshot['preview']
  const current = history.revisions.find(r => r.role === 'current')
  if (library && current && skill.status === 'active' && current.file.meta.checked) {
    // A preview never depends on the visible page or links back to its own copy.
    const content = studyNoteText(current, found.filter(n => n.kind === 'note' && !n.copy))
    const file = 'Study - ' + skillTitle(skill.name) + ' (v' + current.n + ').md'
    preview = { path: file, content, fingerprint: digest(JSON.stringify([fs.realpathSync(library.root), file, content])) }
  }
  return { ...history, skill, library: library?.root, neighbors, extra, page, preview }
}

export function saveStudy(skills: StudyLibrary, library: Library | null, name: string, fingerprint: string): StudySaved {
  if (!library) return { ok: false, error: 'Choose a library first.' }
  try {
    skills.scan()
    library.refresh(true)
    const preview = studySnapshot(skills, library, name)?.preview
    if (!preview || preview.fingerprint !== fingerprint) return { ok: false, error: 'The study or the library changed. Refresh to check the new preview.' }
    const file = path.join(library.root, preview.path)
    // A hard link installs a fully synced file atomically and refuses *any* existing entry.
    // In particular, never replace a note with the same title or follow a link at its path.
    const tmp = path.join(library.root, '.study-' + randomUUID() + '.tmp')
    const fd = fs.openSync(tmp, 'wx', 0o600)
    let existing = false
    try {
      try {
        fs.writeFileSync(fd, preview.content, 'utf8')
        fs.fsyncSync(fd)
      } finally { fs.closeSync(fd) }
      try { fs.linkSync(tmp, file) } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
        const st = fs.lstatSync(file)
        if (!st.isFile() || st.size !== Buffer.byteLength(preview.content) || fs.readFileSync(file, 'utf8') !== preview.content) {
          return { ok: false, error: 'A different note already has that name. Your note was left unchanged.' }
        }
        existing = true
      }
    } finally {
      try { fs.unlinkSync(tmp) } catch { /* A private temporary file is never a visible note. */ }
    }
    library.refresh(true)
    return { ok: true, path: preview.path, existing }
  } catch {
    return { ok: false, error: 'Could not safely create the note. Check the folder and its write permissions, then refresh.' }
  }
}

/**
 * Takes back a note a study made, only while it is still exactly what was written. Anything else (edited,
 * replaced, moved, a link in its place) is left alone. The file is moved aside first, so an edit that lands
 * between the look and the removal is put back rather than lost.
 */
export function undoStudy(library: Library | null, note: { path: string; hash: string; library: string }): { ok: true } | { ok: false; error: string } {
  const changed = { ok: false as const, error: 'The note was changed after it was saved, so it was left as it is.' }
  try {
    if (!library || fs.realpathSync(library.root) !== note.library) return { ok: false, error: 'That note is in another library. Open it to undo.' }
    // A study note is always one file at the top of the library.
    if (path.basename(note.path) !== note.path) return changed
    const file = path.join(library.root, note.path)
    const same = (f: string): boolean => fs.lstatSync(f).isFile() && digest(fs.readFileSync(f, 'utf8')) === note.hash
    if (!fs.existsSync(file)) return { ok: false, error: 'The note is no longer there.' }
    if (!same(file)) return changed
    const aside = path.join(library.root, '.study-' + randomUUID() + '.tmp')
    fs.renameSync(file, aside)
    if (!same(aside)) {
      try { fs.linkSync(aside, file) } catch { fs.linkSync(aside, file.replace(/\.md$/i, ' (your edit).md')) }
      fs.unlinkSync(aside)
      return changed
    }
    fs.unlinkSync(aside)
    library.refresh(true)
    return { ok: true }
  } catch {
    return { ok: false, error: 'The note could not be removed. Check the folder and its write permissions.' }
  }
}

export const studyDigest = digest
