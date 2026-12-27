import { useEffect, useState } from 'react'
import { RECORD_DAYS, type RecordsDid, type RecordsView } from '@shared/records'
import { sizeWords } from '@shared/work-copies'
import { useStore } from '@/store'
import { api, relative } from '@/lib/util'
import { Button, Segmented, Spinner } from '../ui'

const when = (t: number): string => relative(t).replace(/^now$/, 'just now').replace(/^(\d+[mhd])$/, '$1 ago').replace(/^(?!just now$|\d+[mhd] ago$)/, 'on ')
const count = (n: number): string => `${n.toLocaleString('en-US')} ${n === 1 ? 'conversation' : 'conversations'}`

/** What the agents' own programs keep of every conversation: how large, whose, and packed when the person says so. */
export function RecordsPart() {
  const tick = useStore((s) => s.storageTick)
  const toast = useStore((s) => s.toast)
  const [v, setV] = useState<RecordsView | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    void api.recordsView().then((x) => live && setV(x), () => {})
    return () => {
      live = false
    }
  }, [tick])
  if (!v) return <p role="status" className="mt-6 text-[12px] text-ink-3">Counting the conversations of your agents…</p>
  const all = v.open.bytes + v.ready.bytes + v.other.bytes + v.packed.bytes + v.month.bytes + v.base
  if (!all) return null
  const act = async (f: () => Promise<RecordsDid>): Promise<void> => {
    setBusy(true)
    try {
      const r = await f()
      toast(r.words, r.ok ? undefined : 'warn')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  const working = busy || !!v.work
  return (
    <section aria-label="Conversations of your agents" className="mt-6" data-records>
      <div className="flex items-baseline gap-2">
        <h4 className="text-[12px] font-medium text-ink-2">Conversations of your agents</h4>
        <span className="tabular text-[12px] text-ink-2">{sizeWords(all)}</span>
      </div>
      <p className="mt-0.5 max-w-[66ch] text-[12px] leading-[1.5] text-ink-3">Claude Code and Codex write down everything an agent reads and does, so that it can go on later. Pictures take the most. Claude Code deletes what nobody touched for 30 days, unless you set it otherwise; what is packed stays.{v.month.n > 0 && <> Of chats you still have, Ensemble keeps a packed copy before that: {count(v.month.n)}, <span className="tabular text-ink-2">{sizeWords(v.month.bytes)}</span>.</>}{v.month.out > 0 && <> {v.month.out === 1 ? 'The oldest and largest one is' : `The ${v.month.out} oldest and largest are`} left out, to keep room free.</>}</p>
      <div className="mt-2 grid grid-cols-1 items-center gap-x-6 gap-y-2 border-t border-line py-3 @min-[540px]/pane:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <div className="flex items-baseline gap-2 text-[13px]">
            <span className="min-w-0 font-medium text-ink">Finished and deleted chats</span>
            <span className="tabular shrink-0 text-[12px] text-ink-2">{sizeWords(v.ready.bytes)}</span>
          </div>
          <div role="status" className="mt-0.5 max-w-[62ch] text-[12px] leading-[1.5] text-ink-3">
            {v.work ? `${v.work.back ? 'Unpacking' : 'Packing'}, ${sizeWords(v.work.done)} of ${sizeWords(v.work.of)}. You can go on working.` : v.ready.n ? `${count(v.ready.n)}. Nothing is lost: each unpacks by itself when its chat goes on.` : 'Nothing to pack now.'}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Pack finished chats after how many days" className="flex items-center gap-2 text-[12px] text-ink-3">
            After <Segmented value={String(v.days)} options={RECORD_DAYS.map((d) => ({ value: String(d), label: String(d) }))} onChange={(d) => void api.recordsDays(Number(d))} /> days
          </div>
          <Button size="sm" variant="secondary" disabled={working || !v.ready.n} aria-label={`Pack ${count(v.ready.n)}, ${sizeWords(v.ready.bytes)}`} onClick={() => void act(api.recordsPack)}>
            {working && !v.work?.back ? <Spinner className="size-3" /> : null} Pack
          </Button>
        </div>
      </div>
      {v.packed.n > 0 && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line py-3 text-[12px] leading-[1.5]">
          <span className="min-w-0 flex-1 text-ink-3"><span className="text-[13px] font-medium text-ink">Packed</span> <span className="tabular text-ink-2">{sizeWords(v.packed.bytes)}</span> · {count(v.packed.n)}, before {sizeWords(v.packed.was)}</span>
          <Button size="sm" variant="ghost" disabled={working} onClick={() => void act(api.recordsUnpack)}>Unpack all</Button>
        </div>
      )}
      {v.chats.length > 0 && (
        <ul aria-label="Largest chats" className="divide-y divide-line border-t border-line">
          {v.chats.map((c, i) => (
            <li key={i} className="flex items-baseline gap-3 py-2 text-[12.5px]">
              <span className="min-w-0 flex-1 truncate text-ink">{c.title}</span>
              <span className="shrink-0 text-[11.5px] text-ink-3">{c.state === 'gone' ? 'deleted' : `last used ${when(c.used)}`}</span>
              <span className="tabular w-16 shrink-0 text-right text-[12px] text-ink-2">{sizeWords(c.bytes)}</span>
            </li>
          ))}
          {v.more > 0 && <li className="py-2 text-[12px] text-ink-3">And {v.more} more, smaller.</li>}
        </ul>
      )}
      {(v.other.n > 0 || v.base > 0) && (
        <p className="border-t border-line pt-2 text-[12px] leading-[1.5] text-ink-3">
          {v.other.n > 0 && <>Not from a chat Ensemble knows: <span className="tabular text-ink-2">{sizeWords(v.other.bytes)}</span> in {count(v.other.n)}. Yours from Claude Code or Codex, or from chats deleted in an earlier version. Ensemble never touches them. </>}
          {v.base > 0 && <>Codex’s own databases: <span className="tabular text-ink-2">{sizeWords(v.base)}</span>. Codex looks after them itself.</>}
        </p>
      )}
    </section>
  )
}
