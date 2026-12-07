// Reads every note once: resolves its links with the engine's resolver, and counts the syntax that
// needs attention (Dataview, Templater, plugin notes). Used by the preview, the import report and
// the link-parity check, so "unresolved" means the same thing everywhere.

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { Resolver, parseNote, frontmatter } from './engine'
import { extOf, fsPath, pool } from './fsx'
import type { ScanFile } from './scan'

export interface LinkExample {
  from: string
  line: number
  target: string
  embed: boolean
}

export interface LinkStats {
  total: number
  embeds: number
  /** Links that reach a note. */
  toNotes: number
  /** Links that reach an attachment, canvas or base file. */
  toFiles: number
  unresolved: number
  /** How many different targets are unresolved (the same missing note linked ten times counts once). */
  unresolvedTargets: number
  unresolvedExamples: LinkExample[]
  /** SHA-1 over every link and the file it resolves to. Equal digests mean identical link resolution. */
  digest: string
}

export interface SyntaxStats {
  dataview: { blocks: number; jsBlocks: number; inlineQueries: number; inlineFields: number; notes: number; examples: string[] }
  templater: { occurrences: number; notes: number; examples: string[] }
  tasksBlocks: number
  queryBlocks: number
  baseBlocks: number
  excalidrawNotes: number
  kanbanNotes: number
  unclosedFrontmatter: string[]
  /** Notes too large to read for this analysis. */
  notesNotRead: string[]
}

export interface Analysis {
  notes: number
  /** Notes with no link to or from another note. */
  orphans: number
  /** Different tags in use (frontmatter and inline). */
  tags: number
  links: LinkStats
  syntax: SyntaxStats
}

export interface AnalyzeOptions {
  signal?: AbortSignal
  concurrency?: number
  /** Notes larger than this are not read. Default 8 MB. */
  maxNoteBytes?: number
  /** Only resolve links; skip the syntax scan. */
  linksOnly?: boolean
  /** Label notes in the digest and examples by this path instead of the one on disk (used to compare a renamed copy). */
  label?: (rel: string) => string
  /** Every file in the vault that is not a note. */
  otherFiles?: readonly string[]
  onProgress?: (done: number, total: number) => void
}

const EXAMPLES = 25

const lower = (s: string): string => s.normalize('NFC').toLowerCase()
const stripMd = (p: string): string => p.replace(/\.md$/i, '')

const FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([\w-]*)/
const INLINE_FIELD = /^\s*(?:[-*+]\s+|\d+[.)]\s+)?(?:\[.\]\s+)?([A-Za-z0-9_][\w \-./]{0,60}?):: ?\S/
const BRACKET_FIELD = /[[(]([A-Za-z0-9_][\w \-]{0,40}?):: [^\])]+[\])]/g
const INLINE_QUERY = /`\$?=[^`\n]+`/g
const TEMPLATER = /<%[-_*+]?/g
const INLINE_CODE = /`[^`]*`/g
// #tag, #nested/tag: not a heading (needs no space after #), not part of a URL, link or word, not only digits.
const INLINE_TAG = /(?<![\w&#/(\[])#([\p{L}\p{N}_\-/]*[\p{L}_\-/][\p{L}\p{N}_\-/]*)/gu

export async function analyzeNotes(root: string, files: readonly ScanFile[], opts: AnalyzeOptions = {}): Promise<Analysis> {
  const notes = files.filter((f) => extOf(f.rel) === 'md')
  const others = opts.otherFiles ?? files.filter((f) => extOf(f.rel) !== 'md').map((f) => f.rel)
  const label = opts.label ?? ((r: string) => r)
  const noteResolver = new Resolver(notes.map((n, i) => ({ id: i, lpath: lower(stripMd(n.rel)) })))
  const fileResolver = new Resolver(others.map((r, i) => ({ id: i, lpath: lower(r) })))
  const max = opts.maxNoteBytes ?? 8 * 1024 * 1024

  const links: LinkStats = { total: 0, embeds: 0, toNotes: 0, toFiles: 0, unresolved: 0, unresolvedTargets: 0, unresolvedExamples: [], digest: '' }
  const syntax: SyntaxStats = {
    dataview: { blocks: 0, jsBlocks: 0, inlineQueries: 0, inlineFields: 0, notes: 0, examples: [] },
    templater: { occurrences: 0, notes: 0, examples: [] },
    tasksBlocks: 0,
    queryBlocks: 0,
    baseBlocks: 0,
    excalidrawNotes: 0,
    kanbanNotes: 0,
    unclosedFrontmatter: [],
    notesNotRead: [],
  }
  const digests: string[] = new Array(notes.length).fill('')
  const inbound = new Uint32Array(notes.length)
  const outbound = new Uint32Array(notes.length)
  const missing = new Set<string>()
  const tagSet = new Set<string>()
  let done = 0

  await pool(
    notes,
    opts.concurrency ?? 32,
    async (n, i) => {
      let raw: string
      try {
        if (n.size > max) {
          syntax.notesNotRead.push(n.rel)
          return
        }
        raw = await fs.promises.readFile(fsPath(path.join(root, ...n.rel.split('/'))), 'utf8')
      } catch {
        syntax.notesNotRead.push(n.rel)
        return
      }
      const parsed = parseNote(n.rel, raw)
      const h = createHash('sha1')
      const from = lower(stripMd(n.rel))
      for (const l of parsed.links) {
        const target = l.target.normalize('NFC')
        links.total++
        if (l.embed) links.embeds++
        let resolvedTo = ''
        const noteId = noteResolver.resolve(target, from)
        if (noteId !== null) {
          links.toNotes++
          if (noteId !== i) {
            inbound[noteId]++
            outbound[i]++
          }
          resolvedTo = 'n:' + label(notes[noteId].rel)
        } else {
          const fileId = fileResolver.resolve(target, from)
          if (fileId !== null) {
            links.toFiles++
            resolvedTo = 'f:' + label(others[fileId])
          } else {
            links.unresolved++
            missing.add(target.toLowerCase())
            resolvedTo = '!'
            if (links.unresolvedExamples.length < 200) links.unresolvedExamples.push({ from: label(n.rel), line: l.line, target: l.target, embed: l.embed })
          }
        }
        h.update(`${l.line}\u0001${l.target}\u0001${l.heading ?? ''}\u0001${l.embed ? 1 : 0}\u0001${resolvedTo}\n`)
      }
      digests[i] = h.digest('hex')
      if (!opts.linksOnly) scanSyntax(n.rel, raw, parsed.props, syntax, tagSet)
      if (++done % 200 === 0) opts.onProgress?.(done, notes.length)
    },
    opts.signal,
  )
  opts.onProgress?.(notes.length, notes.length)

  // The digest depends on the notes in a fixed order, not on which finished first. Notes in the
  // renamed copy are ordered by their source label so the two digests can be compared.
  const order = notes.map((n, i) => ({ k: label(n.rel), d: digests[i] })).sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0))
  const top = createHash('sha1')
  for (const o of order) top.update(`${o.k}\u0002${o.d}\n`)
  links.digest = top.digest('hex')
  links.unresolvedTargets = missing.size
  let orphans = 0
  for (let i = 0; i < notes.length; i++) if (!inbound[i] && !outbound[i]) orphans++
  links.unresolvedExamples.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : a.line - b.line))
  syntax.notesNotRead.sort()
  syntax.unclosedFrontmatter.sort()
  return { notes: notes.length, orphans, tags: tagSet.size, links, syntax }
}

function scanSyntax(rel: string, raw: string, props: Record<string, string | string[]>, s: SyntaxStats, tags: Set<string>): void {
  const text = raw.replace(/^﻿/, '')
  if (text.startsWith('---') && frontmatter(text).endLine === 0 && /^---[ \t]*\r?\n/.test(text)) s.unclosedFrontmatter.push(rel)
  if ('excalidraw-plugin' in props || /\.excalidraw$/i.test(stripMd(rel))) s.excalidrawNotes++
  if ('kanban-plugin' in props) s.kanbanNotes++

  const fmTags = props.tags ?? props.tag
  for (const t of Array.isArray(fmTags) ? fmTags : fmTags ? String(fmTags).split(/[,\s]+/) : []) {
    const clean = String(t).replace(/^#/, '').trim().toLowerCase()
    if (clean) tags.add(clean)
  }
  let inDv = false
  let fence = ''
  let dvHere = 0
  let tpHere = 0
  const lines = text.split(/\r?\n/)
  for (const line of lines) {
    const f = FENCE.exec(line)
    if (f) {
      if (!fence) {
        fence = f[1][0]
        const lang = f[2].toLowerCase()
        if (lang === 'dataview') {
          s.dataview.blocks++
          dvHere++
          inDv = true
          if (s.dataview.examples.length < 5) s.dataview.examples.push(rel)
        } else if (lang === 'dataviewjs') {
          s.dataview.jsBlocks++
          dvHere++
          if (s.dataview.examples.length < 5) s.dataview.examples.push(rel)
        } else if (lang === 'tasks') s.tasksBlocks++
        else if (lang === 'query') s.queryBlocks++
        else if (lang === 'base') s.baseBlocks++
      } else if (f[1][0] === fence) {
        fence = ''
        inDv = false
      }
    }
    if (!fence && line.includes('#')) for (const m of line.replace(INLINE_CODE, '').matchAll(INLINE_TAG)) tags.add(m[1].toLowerCase())
    if (line.includes('<%')) {
      const c = line.match(TEMPLATER)?.length ?? 0
      s.templater.occurrences += c
      tpHere += c
    }
    if (fence || inDv || !line.includes('::') && !line.includes('`')) continue
    if (INLINE_FIELD.test(line)) {
      s.dataview.inlineFields++
      dvHere++
    }
    const br = line.match(BRACKET_FIELD)
    if (br) {
      s.dataview.inlineFields += br.length
      dvHere++
    }
    const iq = line.match(INLINE_QUERY)
    if (iq) {
      s.dataview.inlineQueries += iq.length
      dvHere++
    }
  }
  if (dvHere) s.dataview.notes++
  if (tpHere) {
    s.templater.notes++
    if (s.templater.examples.length < 10) s.templater.examples.push(rel)
  }
}
