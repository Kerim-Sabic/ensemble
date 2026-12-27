// The files of a piece, each to open and read before and after: in the shared project and in the tray "Going out".
import { useEffect, useMemo, useState } from 'react'
import type { PieceView } from '@shared/duo'
import { cn } from '@/lib/util'
import { DiffTable, parseDiff } from '../Inspector'
import { Spinner } from '../ui'

/** One file, before and after. Read when it is opened. `of`: which state it is read from, so a newer one is read again. */
function FileDiff({ read, of, file }: { read(file: string): Promise<string>; of: string; file: string }) {
  const [raw, setRaw] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    setRaw(null)
    void read(file).then(
      (d) => live && setRaw(d),
      () => live && setRaw(''),
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [of, file])
  const lines = useMemo(() => (raw ? parseDiff(raw) : []), [raw])
  if (raw === null)
    return (
      <div className="flex items-center gap-2 px-3 py-2 text-[12px] text-ink-3">
        <Spinner className="size-3" /> Reading…
      </div>
    )
  if (!lines.length) return <p className="px-3 py-2 text-[12px] text-ink-3">Nothing to show here: it is empty, a picture or another file that is not text.</p>
  return (
    <div className="max-h-[260px] overflow-auto bg-[var(--code-bg)]">
      <DiffTable lines={lines} />
    </div>
  )
}

export function PieceFiles({ files, most = files.length, read, of }: { files: PieceView['files']; most?: number; read(file: string): Promise<string>; of: string }) {
  const [file, setFile] = useState<string | null>(null)
  return (
    <>
      {files.slice(0, most).map((f) => (
        <li key={f.path} className="border-t border-line first:border-t-0">
          <button className="flex h-7 w-full items-center gap-2 px-2.5 text-left hover:bg-hover" aria-expanded={file === f.path} title={f.path} onClick={() => setFile(file === f.path ? null : f.path)}>
            <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-ink-2">{f.path}</span>
            <span className={cn('text-[11.5px]', f.how === 'gone' ? 'text-bad' : f.how === 'new' ? 'text-ok' : 'text-ink-3')}>{f.how === 'gone' ? 'deleted' : f.how}</span>
          </button>
          {file === f.path && <FileDiff read={read} of={of} file={f.path} />}
        </li>
      ))}
    </>
  )
}
