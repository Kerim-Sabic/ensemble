import { useState } from 'react'
import { FolderPlus, FolderTree, Plus, Trash2, X } from 'lucide-react'
import type { MemoryNote, Settings } from '@shared/types'
import { NOTE_KINDS, type NoteKind } from '@shared/memory'
import {
  addProjectScope,
  addProjectSubfolder,
  normalizeProjectRoot,
  parentScopeAfterRemoval,
  projectScopeLabel,
  projectScopesPatch,
  readProjectScopes,
  relativeSubfolderLabel,
  removeProjectScope,
  removeProjectSubfolder,
  resolveProjectScope,
  scopeKey,
  setProjectScopeMode,
  type ProjectScopeRule,
} from '@shared/project-scope'
import { useStore } from '@/store'
import { api, cn } from '@/lib/util'
import { Button, Toggle, inputClass } from './ui'
import { LearnedFeed } from './memory/Learned'
import { SkillsSection } from './memory/Skills'

const KIND_LABEL: Record<NoteKind, string> = {
  preference: 'How you like it',
  fact: 'Fact',
  decision: 'Decision',
  lesson: 'Lesson',
}

function Editor({ note, onDone }: { note?: MemoryNote; onDone(): void }) {
  const run = useStore((s) => s.run)
  const settings = useStore((s) => s.settings)
  const cwd = useStore((s) => s.chats.find((c) => c.id === s.chatId)?.cwd || null)
  const [title, setTitle] = useState(note?.title || '')
  const [body, setBody] = useState(note?.body || '')
  const [kind, setKind] = useState<NoteKind>(note?.kind || 'preference')
  const [everywhere, setEverywhere] = useState(note ? !note.scope : !scopeKey(cwd))
  const projectScopes = readProjectScopes(settings)
  const folderTarget = note ? (note.scope ?? cwd) : cwd
  const effectiveScope = folderTarget ? resolveProjectScope(folderTarget, projectScopes) : null
  const exactFolder = scopeKey(folderTarget)
  const sharedByRoot = !!effectiveScope && !!exactFolder && effectiveScope !== exactFolder

  const save = async (): Promise<void> => {
    if (!body.trim()) return
    await run(
      api.saveMemory({
        id: note?.id,
        title: title.trim() || body.trim().split('\n')[0].slice(0, 60),
        body,
        kind,
        scope: everywhere ? null : (exactFolder ?? folderTarget),
      }),
    )
    onDone()
  }
  return (
    <div className="animate-rise rounded-[14px] bg-surface p-4 shadow-float">
      <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Short label, for example: Code style" className={inputClass} />
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="What should the team know next time? For example: Always use pnpm in this project, never npm."
        rows={4}
        className={cn(inputClass, 'mt-2 h-auto resize-none py-2.5 leading-relaxed')}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void save()
        }}
      />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as NoteKind)}
          aria-label="Note kind"
          className="h-7 rounded-[8px] bg-surface-2 px-2 text-[12.5px] text-ink shadow-card outline-none"
        >
          {NOTE_KINDS.map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </select>
        {folderTarget && effectiveScope && (
          <label className="flex items-center gap-2 text-[12.5px] text-ink-2">
            <Toggle checked={everywhere} onChange={setEverywhere} label="For every project" />
            <span title={everywhere ? 'Applies to every project' : (exactFolder ?? effectiveScope)}>
              {everywhere
                ? 'For every project'
                : sharedByRoot
                  ? `Shared within ${projectScopeLabel(effectiveScope)}`
                  : `For ${projectScopeLabel(effectiveScope)}`}
            </span>
          </label>
        )}
        <div className="flex-1" />
        <Button variant="ghost" size="sm" onClick={onDone}>
          Cancel
        </Button>
        <Button variant="primary" size="sm" disabled={!body.trim()} onClick={() => void save()}>
          Save
        </Button>
      </div>
    </div>
  )
}

function ProjectScopesSection({ enabled }: { enabled: boolean }) {
  const settings = useStore((s) => s.settings)
  const cwd = useStore((s) => s.chats.find((c) => c.id === s.chatId)?.cwd || null)
  const run = useStore((s) => s.run)
  const [error, setError] = useState<string | null>(null)
  const [confirmRemove, setConfirmRemove] = useState<{ root: string; parent: string } | null>(null)
  const scopes = readProjectScopes(settings)
  const currentRoot = normalizeProjectRoot(cwd)
  const currentAlreadyAdded = !!currentRoot && scopes.some((r) => r.root === currentRoot)

  const commit = async (next: ProjectScopeRule[]): Promise<void> => {
    setError(null)
    setConfirmRemove(null)
    await run(api.updateSettings(projectScopesPatch(next) as Partial<Settings>))
  }

  const pickRoot = async (): Promise<void> => {
    const picked = await api.pickFolder()
    if (!picked) return
    const res = addProjectScope(scopes, picked, [])
    if (!res.ok) {
      setError(res.reason)
      return
    }
    await commit(res.scopes)
  }

  const addCurrent = async (): Promise<void> => {
    if (!currentRoot) return
    const res = addProjectScope(scopes, currentRoot, [])
    if (!res.ok) {
      setError(res.reason)
      return
    }
    await commit(res.scopes)
  }

  const requestRemove = (root: string): void => {
    const parent = parentScopeAfterRemoval(scopes, root)
    if (parent) {
      setConfirmRemove({ root, parent })
      return
    }
    void commit(removeProjectScope(scopes, root))
  }

  const pickSubfolder = async (root: string): Promise<void> => {
    const picked = await api.pickFolder()
    if (!picked) return
    const res = addProjectSubfolder(scopes, root, picked)
    if (!res.ok) {
      setError(res.reason)
      return
    }
    await commit(res.scopes)
  }

  return (
    <section aria-labelledby="project-scopes-heading" className={cn('mt-7 transition-opacity', !enabled && 'opacity-55')}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-1">
        <div className="min-w-0 flex-1">
          <h2 id="project-scopes-heading" className="text-[15px] font-semibold tracking-[-0.01em]">
            Project folders
          </h2>
          <p className="mt-1 text-[12.5px] leading-relaxed text-ink-3">
            Each folder keeps its own notes. Add a project here to share its notes with selected subfolders. Notes marked “For every project” apply everywhere.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {currentRoot && !currentAlreadyAdded && (
            <Button variant="secondary" size="sm" title={currentRoot} onClick={() => void addCurrent()}>
              <FolderPlus className="size-3.5 shrink-0" />
              <span className="max-w-[160px] truncate">Share {projectScopeLabel(currentRoot)}</span>
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => void pickRoot()}>
            <FolderTree className="size-3.5" /> Choose project folder
          </Button>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-2.5 rounded-[10px] bg-warn-soft px-3 py-2 text-[12.5px] font-medium text-warn">
          {error}
        </p>
      )}

      {scopes.length > 0 ? (
        <div className="mt-3 divide-y divide-line rounded-[14px] bg-surface shadow-card">
          {scopes.map((rule) => {
            const label = projectScopeLabel(rule.root)
            const selectedOnly = rule.include !== undefined
            return (
              <div key={rule.root} className="px-4 py-3.5">
                <div className="flex flex-wrap items-start gap-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[13px] font-medium text-ink">{label}</span>
                      <span className="rounded-full bg-hover px-2 py-0.5 text-[11px] text-ink-3">
                        {selectedOnly ? 'Selected subfolders only' : 'All nested subfolders'}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[11.5px] text-ink-3" title={rule.root}>
                      {rule.root}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button variant="ghost" size="sm" onClick={() => void pickSubfolder(rule.root)}>
                      <FolderPlus className="size-3.5" /> Add subfolder
                    </Button>
                    {selectedOnly && (
                      <Button variant="ghost" size="sm" onClick={() => void commit(setProjectScopeMode(scopes, rule.root, 'all-subfolders'))}>
                        Share all subfolders
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Stop sharing subfolders for ${label}`}
                      onClick={() => requestRemove(rule.root)}
                    >
                      <Trash2 className="size-3.5" /> Remove
                    </Button>
                  </div>
                </div>
                {confirmRemove?.root === rule.root && (
                  <div role="alert" className="mt-2.5 flex flex-wrap items-center gap-2 rounded-[10px] bg-warn-soft px-3 py-2 text-[12px] text-warn">
                    <span className="min-w-0 flex-1">
                      Removing <strong>{label}</strong> will let it inherit shared notes from parent project &quot;{projectScopeLabel(confirmRemove.parent)}&quot; (<span className="font-mono">{confirmRemove.parent}</span>).
                    </span>
                    <Button variant="danger" size="sm" onClick={() => void commit(removeProjectScope(scopes, rule.root))}>
                      Remove anyway
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmRemove(null)}>
                      Keep separate
                    </Button>
                  </div>
                )}
                {selectedOnly && (
                  <div className="mt-2.5">
                    {rule.include!.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5" aria-label={`Selected subfolders for ${label}`}>
                        {rule.include!.map((sub) => {
                          const rel = relativeSubfolderLabel(rule.root, sub)
                          return (
                            <span key={sub} className="inline-flex max-w-full items-center gap-1 rounded-full bg-hover px-2.5 py-0.5 text-[11.5px] text-ink-2" title={sub}>
                              <span className="max-w-[200px] truncate">{rel}</span>
                              <button
                                type="button"
                                aria-label={`Remove subfolder ${rel} from ${label}`}
                                onClick={() => void commit(removeProjectSubfolder(scopes, rule.root, sub))}
                                className="rounded-full p-0.5 text-ink-3 hover:bg-surface-2 hover:text-ink"
                              >
                                <X className="size-3" />
                              </button>
                            </span>
                          )
                        })}
                      </div>
                    ) : (
                      <p className="text-[12px] text-ink-3">Only this folder uses these notes. Add a subfolder to include it.</p>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        <div className="mt-3 rounded-[14px] border border-dashed border-line-2 px-4 py-3 text-[12.5px] text-ink-3">
          No shared project roots yet. Each folder only sees its own notes plus your general preferences.
        </div>
      )}
    </section>
  )
}

/** What I learned: what the team keeps between chats, each note with where it came from. */
export function MemoryView() {
  const notes = useStore((s) => s.memory)
  const enabled = useStore((s) => s.settings.memoryEnabled)
  const review = useStore((s) => s.settings.memoryReview !== false)
  const perDay = useStore((s) => s.settings.memoryReviewsPerDay ?? 12)
  const run = useStore((s) => s.run)
  const [adding, setAdding] = useState(false)

  return (
    <div className="page-ground h-full overflow-y-auto bg-surface-2">
      <div className="mx-auto max-w-[680px] px-7 py-8">
        <div className="flex items-start gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="text-[22px] font-semibold tracking-[-0.02em]">What I learned</h1>
            <p className="mt-1.5 max-w-[500px] text-[13.5px] leading-relaxed text-ink-2">
              What the team keeps from one chat to the next, each with where it came from. Only what you said or confirmed, or what a check proved, is used in every chat. Undo any change, or forget a note for good.
            </p>
          </div>
          <Button variant="primary" onClick={() => setAdding(true)} disabled={adding}>
            <Plus className="size-3.5" /> Add a note
          </Button>
        </div>

        <div className="mt-5 divide-y divide-line rounded-[14px] bg-surface shadow-card">
          <div className="flex items-center gap-4 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium">Use memory</div>
              <div className="mt-0.5 text-[12px] text-ink-3">When off, agents neither read nor save notes. Your notes are kept.</div>
            </div>
            <Toggle checked={enabled} onChange={(v) => void run(api.updateSettings({ memoryEnabled: v }))} label="Use memory" />
          </div>
          <div className={cn('flex items-center gap-4 px-4 py-3', !enabled && 'opacity-55')}>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium">Look back at chats</div>
              <div className="mt-0.5 text-[12px] text-ink-3">
                When a chat has gone quiet, the fastest model reads what is new and keeps what will still matter, each with the words it rests on. Up to {perDay} a day, on an account with allowance to spare.
              </div>
            </div>
            <Toggle checked={review} onChange={(v) => void run(api.updateSettings({ memoryReview: v }))} label="Look back at chats" />
          </div>
        </div>

        <ProjectScopesSection enabled={enabled} />

        <div className="mt-7">
          <SkillsSection />
        </div>

        <h2 className="mt-8 px-1 text-[15px] font-semibold tracking-[-0.01em]">Notes</h2>
        <div className={cn('mt-3 space-y-2.5 transition-opacity', !enabled && 'opacity-55')}>
          {adding && <Editor onDone={() => setAdding(false)} />}
          <LearnedFeed notes={notes} />
        </div>
      </div>
    </div>
  )
}
