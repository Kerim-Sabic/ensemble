import { useEffect, useState } from 'react'
import { ArrowLeft, RefreshCw } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { FilePreview } from '@shared/types'
import { api } from '@/lib/util'
import { useStore } from '@/store'
import { Button, IconButton, Modal, Segmented, Spinner } from './ui'
import { ChangesSection } from './Inspector'
import { PagePreview } from './iui/AppFrame'

export function DeliverablesDialog() {
  const modal = useStore(s => s.modal)
  const setModal = useStore(s => s.setModal)
  if (modal?.kind === 'deliverables') return (
    <Modal open title="Project files" width={630} onClose={() => setModal(null)}>
      <div className="min-h-0 overflow-y-auto px-2 pb-2" data-deliverables>
        <ChangesSection chatId={modal.chatId} />
      </div>
    </Modal>
  )
  if (modal?.kind !== 'preview') return null
  return <Preview key={modal.chatId + ':' + modal.path} chatId={modal.chatId} path={modal.path} />
}

function Preview({ chatId, path }: { chatId: string; path: string }) {
  const setModal = useStore(s => s.setModal)
  const [data, setData] = useState<FilePreview>()
  const [size, setSize] = useState<'full' | 'phone'>('full')
  const [version, reload] = useState(0)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    let live = true
    setNotice('')
    setData(undefined)
    api.previewDeliverable(chatId, path).then(
      result => live && setData(result),
      () => live && setData({ error: 'Preview unavailable. Check the project and try again.' }),
    )
    return () => { live = false }
  }, [chatId, path, version])

  const page = data && 'text' in data && data.format === 'html'
  return (
    <Modal open bare title="File preview" width={1120} onClose={() => setModal(null)}>
      <div className="flex min-h-0 flex-col" data-file-preview>
        <div className="flex shrink-0 items-center gap-3 px-4 py-3">
          <Button variant="ghost" onClick={() => setModal({ kind: 'deliverables', chatId })}>
            <ArrowLeft className="size-4" /> Deliverables
          </Button>
          <span title={path} className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{path}</span>
          {page && <Segmented<'full' | 'phone'> value={size} onChange={setSize} options={[{ value: 'full', label: 'Full width' }, { value: 'phone', label: 'Phone' }]} />}
          <IconButton label="Reload preview" onClick={() => reload(n => n + 1)}><RefreshCw className="size-4" /></IconButton>
          <Button variant="ghost" onClick={() => setModal(null)}>Close</Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto border-t border-line bg-surface">
          {!data ? <div className="grid h-48 place-items-center"><Spinner /></div>
            : 'error' in data ? <p role="alert" className="p-10 text-center text-sm text-ink-2">{data.error}</p>
            : data.format === 'html' ? (
              <div className="flex h-[min(72vh,800px)] justify-center bg-surface-2">
                <div className="max-w-full shadow-card" style={{ width: size === 'phone' ? 390 : '100%' }}>
                  <PagePreview key={version} html={data.text} onNote={setNotice} />
                </div>
              </div>
            ) : data.format === 'markdown' ? (
              <article className="md mx-auto max-w-[760px] px-9 py-8 [overflow-wrap:anywhere]">
                <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={{
                  a: ({ children }) => <span className="text-ink-2">{children}</span>,
                  img: ({ alt }) => <em>{alt || 'Image'}</em>,
                }}>{data.text}</ReactMarkdown>
              </article>
            ) : <pre className="mx-auto max-w-[840px] px-8 py-6 text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{data.text}</pre>}
        </div>
        {page && <p className="shrink-0 border-t border-line px-5 py-2 text-xs text-ink-2" role="status">
          Offline preview · Only embedded content loads{size === 'phone' && ' · 390 px'}{notice && <span className="ml-3 text-warn">{notice}</span>}
        </p>}
      </div>
    </Modal>
  )
}
