import { api } from '@/lib/util'
import { Button, Toggle } from '../ui'
import { loadWishes, openWishes, useWishes } from './state'

/** The switch, as Settings shows it: with the way to the list. */
export function WishSwitch() {
  const view = useWishes()
  return (
    <>
      <Button size="sm" variant="ghost" onClick={openWishes}>The list</Button>
      <Toggle checked={!!view?.on} onChange={(on) => void api.wishesOn(on).then(() => loadWishes())} label="When there is room" />
    </>
  )
}
