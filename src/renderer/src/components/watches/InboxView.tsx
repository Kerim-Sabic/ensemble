// The address 'inbox' (9.0): Mission control on its Inbox or Watches tab. The page itself is components/NowView.tsx;
// the lists are InboxList.tsx and WatchList.tsx, which read their own small store.
import { MissionControl } from '../NowView'

export function InboxView() {
  return <MissionControl at="inbox" />
}
