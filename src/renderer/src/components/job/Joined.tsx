// Two changes in one place that the app joined by itself: what each of the two did, one under the other. Only to look
// at. Going back is on the line of time, like for everything else.
import { useEffect, useMemo, useState } from 'react'
import type { JoinedFile, JoinedOnce } from '@shared/joins'
import { useStore } from '@/store'
import { api } from '@/lib/util'
import { DiffTable, parseDiff } from '../Inspector'
import { Modal } from '../ui'

export function JoinedDialog() {
  const target = useStore((s) => (s.modal?.kind === 'joined' ? s.modal : null))
  const setModal = useStore((s) => s.setModal)
  const [one, setOne] = useState<JoinedOnce | null | undefined>()
  useEffect(() => {
    if (!target) return
    setOne(undefined)
    let live = true
    void api.joinedLook(target.chatId, target.id).then((j) => live && setOne(j), () => live && setOne(null))
    return () => { live = false }
  }, [target])
  const close = (): void => setModal(null)
  if (!target) return <Modal open={false} onClose={close} title="Joined" children={null} />
  return (
    <Modal open onClose={close} title="Two changes, joined" bare width={880}>
      <header className="shrink-0 border-b border-line py-3.5 pr-12 pl-5">
        <h2 className="text-[13.5px] font-semibold">Two changes, joined</h2>
        <p className="mt-0.5 text-[12.5px] text-ink-3">Both were made in the same place and did not contradict each other, so both are in.</p>
      </header>
      <div className="min-h-[200px] flex-1 overflow-auto" data-joined>
        {one === null && <p className="px-8 py-16 text-center text-[13px] text-ink-3">What each of the two did is not kept any more.</p>}
        {one?.files.map((f) => <Both key={f.file} file={f} />)}
      </div>
    </Modal>
  )
}

function Both({ file }: { file: JoinedFile }) {
  const [mine, theirs] = useMemo(() => [parseDiff(file.mine), parseDiff(file.theirs)], [file])
  const name = file.file.split('/').pop()
  const dir = file.file.slice(0, -(name!.length + 1))
  return (
    <section>
      <h3 className="px-5 pt-4 text-[13px] font-medium">{name}{dir && <span className="ml-2 font-normal text-ink-3">{dir}</span>}</h3>
      {([['The first change', mine], ['The second change', theirs]] as const).map(([title, lines]) => (
        <div key={title}>
          <h4 className="px-5 pt-3 pb-1.5 text-[12px] text-ink-3">{title}</h4>
          <div className="overflow-x-auto border-y border-line bg-[var(--code-bg)]"><DiffTable lines={lines} /></div>
        </div>
      ))}
    </section>
  )
}
