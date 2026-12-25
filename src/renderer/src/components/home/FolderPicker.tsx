import { useMemo } from 'react'
import { ChevronDown, FolderOpen, FolderPlus, ScrollText, Search } from 'lucide-react'
import { useStore } from '@/store'
import { api, folderLabel, tildify } from '@/lib/util'
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '../ui'

// Where a new chat will work: the folder, and the sidebar folder it is filed under. Moved here from chat/ChatView.tsx (9.0).

export function FolderPicker() {
  const cwd = useStore((s) => s.draftCwd)
  const home = useStore((s) => s.env.home)
  const chats = useStore((s) => s.chats)
  const setDraftCwd = useStore((s) => s.setDraftCwd)
  const recent = useMemo(() => {
    const seen = new Set<string>()
    const out: string[] = []
    for (const c of chats) {
      const k = c.cwd.toLowerCase()
      if (seen.has(k) || k === (cwd || '').toLowerCase()) continue
      seen.add(k)
      out.push(c.cwd)
      if (out.length >= 6) break
    }
    return out
  }, [chats, cwd])
  const named = !!cwd && folderLabel(cwd, home) !== 'Home folder'
  // The folder's name only: a long path (a temporary folder, a deep project) stays in the tooltip and the menu.
  const here = named ? folderLabel(cwd as string, home) : 'your home folder'
  const pick = async (): Promise<void> => {
    const p = await api.pickFolder()
    if (p) setDraftCwd(p)
  }
  return (
    <Menu
      align="start"
      width={300}
      trigger={
        <button className="lp-quiet" aria-label={`Working in ${here}. Change the folder`} title={named ? tildify(cwd as string, home) : undefined}>
          <FolderOpen className="size-3.5" strokeWidth={1.8} />
          <span className="truncate">
            Working in <b>{here}</b>
          </span>
          <ChevronDown className="size-3 text-ink-4" />
        </button>
      }
    >
      {recent.length > 0 && (
        <>
          <MenuLabel>Recent folders</MenuLabel>
          {recent.map((p) => (
            <MenuItem key={p} icon={<FolderOpen className="size-3.5" />} hint={tildify(p, home)} onSelect={() => setDraftCwd(p)}>
              {folderLabel(p, home)}
            </MenuItem>
          ))}
          <MenuSeparator />
        </>
      )}
      <MenuItem icon={<FolderPlus className="size-3.5" />} onSelect={() => void pick()}>
        Choose a folder…
      </MenuItem>
      {named && (
        <MenuItem icon={<Search className="size-3.5" />} onSelect={() => void api.openPath(cwd as string)}>
          Open in File Explorer
        </MenuItem>
      )}
    </Menu>
  )
}


/** On the new-chat screen started from a folder: which folder the chat goes in, and whether it has instructions. */
export function DraftFolder() {
  const folder = useStore((s) => s.folders.find((f) => f.id === s.draftFolder))
  const setModal = useStore((s) => s.setModal)
  if (!folder) return null
  return (
    <button
      onClick={() => setModal({ kind: 'folder', id: folder.id })}
      className="mt-3 flex h-7 max-w-full animate-rise items-center gap-1.5 rounded-full px-3 text-[12px] text-ink-2 shadow-[inset_0_0_0_1px_var(--line-2)] hover:bg-hover hover:text-ink"
    >
      <ScrollText className="size-3.5 shrink-0" />
      <span className="truncate">
        Goes in <span className="font-medium text-ink">{folder.name}</span>
        {folder.instructions ? ' · follows its instructions' : ' · add instructions for this folder'}
      </span>
    </button>
  )
}
