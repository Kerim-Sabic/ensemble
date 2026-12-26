import { useCallback, useMemo } from 'react'
import { restsOf } from '@shared/worktime'
import { teamBeats } from '@/lib/teamflow'
import { Ribbon } from '../live/Ribbon'
import { freshLook, useLiveUi } from '../live/ui'
import { useWork } from '../live/useWork'
import { useStagePick } from '../stage/pick'

/** The same line opened wider: who did what, beside whatever is on show. Taking hold of it shows the work at that moment. */
export function Work({ chatId }: { chatId: string }) {
  const { run: wanted, set } = useLiveUi()
  const work = useWork(chatId, wanted)
  const { lanes, run, runs, rows, leadId, now } = work
  const pick = useStagePick()
  const rests = useMemo(() => (run ? restsOf(lanes.map((l) => l.lane), run.from, run.live ? now : run.to) : []), [lanes, run, now])
  const beats = useMemo(() => (run ? teamBeats(rows, leadId).filter((b) => b.ts >= run.from - 500 && b.ts <= run.to + 500 && b.kind !== 'said' && b.kind !== 'reply') : []), [rows, leadId, run])
  const watch = useCallback((patch: Parameters<typeof set>[0]) => { set({ tab: 'work', playing: false, ...patch }); pick('live') }, [set, pick])
  if (!run) return <p className="tm-quiet">Nobody has worked here yet.</p>
  return (
    <Ribbon
      lanes={lanes} rests={rests} run={run} runs={runs} now={now} at={null} playing={false} beats={beats} active={null} leadId={leadId}
      onAt={(at) => watch({ at })} onWho={(who) => watch({ who })} onPlay={() => watch({ playing: true, at: run.from })} onRun={(id) => set({ ...freshLook, run: id })}
    />
  )
}
