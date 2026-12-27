# Four places

Ensemble has four places: **Home**, **the work** (a chat with what it makes beside it), **Memory** and **Settings**.
This is every place, page, key and command of 9.0 and where it is now. Two checks read this file: `scripts/checks/four10.ts`
holds the app's own addresses to it, and `scripts/visual/four10.mjs` opens every line in the demo and looks for what the last
column names. A line whose way in is `-` is reached by looking, not by an address.

Ways in: `view:` an address inside the window, `settings:` a page or part of Settings by its old name, `modal:` a window that opens
over the app, `memory:` a tab Cortex had, `key:` a key, `tab:` a tab of Mission control.

## Places and pages

| Was here | Is here now | Old way in | On screen |
|---|---|---|---|
| New chat, the start page | Home, Today | `view:chat` | `[data-page="today"]` |
| Mission control, Now: chats at work | Home, Running | `view:now` | `[data-page="running"] [data-mission]` |
| Mission control, Now: on autopilot | Home, Running, On autopilot | `view:now` | `[data-page="running"] [data-mission]` |
| Mission control, Now: recent chats and the chat search | Home, Running, Recent | `view:now` | `[data-page="running"] [data-find-chat]` |
| Mission control, Now: accounts | Settings, Team and usage, Accounts | `tab:accounts` | `[data-settings-page="Team and usage"] [data-accounts]` |
| Mission control, Inbox: replies to read | Home, Running, Ready to read | `view:inbox` | `[data-page="running"] [data-mission]` |
| Mission control, Inbox: what the watches found | Home, Running, Watches | `view:inbox` | `[data-page="running"] [data-watches]` |
| Mission control, Inbox: approved for you | Home, Running, at the foot | `view:inbox` | `[data-page="running"] [data-mission]` |
| Mission control, Watches | Home, Running, Watches | `tab:watches` | `[data-page="running"] [data-watches]` |
| Mission control, Usage | Settings, Team and usage, What it cost | `tab:usage` | `[data-settings-page="Team and usage"] [data-cost]` |
| While you were away | Home, opened from Running and by the note when you come back | `view:away` | `[data-away-page]` |
| Library: every picture | Home, Made, Pictures | `view:library` | `[data-page="made"]` |
| Finished lately, on the start page | Home, Made | `view:library` | `[data-page="made"] [data-made-search]` |
| Live, Work | The work, Live, Work | `view:live` | `[data-view="live"] .lv-hub` |
| Live, Summary | The work, Live, Summary | `view:live` | `[data-view="live"] .lv-hub` |
| Live, Screens | The work, Live, Screens | `view:live` | `[data-view="live"] .lv-hub` |
| Live, Side by side | The work, Live, Team, Side by side | `view:team` | `[data-view="live"] [data-team-way="side"]` |
| Team, Map and List | The work, Live, Team | `view:flow` | `[data-view="live"] [data-team-way="map"]` |
| Result | The work, Result | `view:result` | `[data-view="result"]` |
| On my phone: a result opened for a phone in the same Wi-Fi (new in 10.0) | The work, Result, the code sign over it, or More | `view:result` | `[data-view="result"]` |
| Sources | The work, Sources | `view:sources` | `[data-view="sources"]` |
| Cortex | Memory | `view:memory` | `[data-memory-page]` |
| Cortex, Notes | Memory, Notes | `memory:notes` | `[data-memory-page="notes"]` |
| Cortex, Review | Memory, Notes, To review | `memory:review` | `[data-memory-page="notes"]` |
| Cortex, Graph | Memory, Map | `memory:graph` | `[data-memory-page="map"]` |
| Cortex, Learning map | Memory, Map, Studies | `memory:studies` | `[data-memory-page="map"]` |
| Cortex, What I learned | Memory, Remembered | `memory:learned` | `[data-memory-page="remembered"]` |
| Connectors | Settings, Connected apps | `modal:connectors` | `[data-settings-page="Connected apps"] [data-connectors]` |

## Settings

| Was here | Is here now | Old way in | On screen |
|---|---|---|---|
| Settings, General | Settings, General | `settings:General` | `[data-settings-page="General"]` |
| Settings, Team | Settings, Team and usage | `settings:Team` | `[data-settings-page="Team and usage"]` |
| Settings, Permissions | Settings, Permissions | `settings:Permissions` | `[data-settings-page="Permissions"]` |
| Settings, Operator | Settings, Team and usage, More | `settings:Operator` | `[data-settings-page="Team and usage"] [data-part="Operator"]` |
| What it has learned, now with how it works for you and "Forget this" | Settings, Team and usage, More | `settings:How the team works` | `[data-settings-page="Team and usage"] [data-part="How the team works"]` |
| Settings, Models and allowance | Settings, Team and usage, More | `settings:Models and allowance` | `[data-settings-page="Team and usage"] [data-part="Models and allowance"]` |
| Settings, Video review | Settings, Connected apps, More | `settings:Video review` | `[data-settings-page="Connected apps"] [data-part="Video review"]` |
| Settings, Goals | Settings, Team and usage, More | `settings:Goals` | `[data-settings-page="Team and usage"] [data-part="Goals"]` |
| Settings, Browser and computer | Settings, Permissions, Browser and computer | `settings:Browser and computer` | `[data-settings-page="Permissions"] [data-part="Browser and computer"]` |
| Keys and passwords in the app's safe (new in 10.0) | Settings, Permissions, Keys | `settings:Keys` | `[data-settings-page="Permissions"] [data-part="Keys"]` |
| Settings, Knowledge | Settings, Memory and storage, Knowledge | `settings:Knowledge` | `[data-settings-page="Memory and storage"] [data-part="Knowledge"]` |
| Settings, Phone and remote | Settings, Connected apps, Phone and remote | `settings:Phone and remote` | `[data-settings-page="Connected apps"] [data-part="Phone and remote"]` |
| Settings, On this computer | Settings, General, On this computer | `settings:On this computer` | `[data-settings-page="General"] [data-part="On this computer"]` |
| Settings, On this computer: storage | Settings, Memory and storage, Storage | `settings:Storage` | `[data-settings-page="Memory and storage"] [data-part="Storage"]` |
| Settings, On this computer: work copies | Settings, Memory and storage, More | `settings:Work copies` | `[data-settings-page="Memory and storage"] [data-part="Work copies"]` |
| Settings, About | Settings, General, More | `settings:About` | `[data-settings-page="General"] [data-part="About"]` |

## Keys

| Was here | Is here now | Old way in | On screen |
|---|---|---|---|
| Mission control | Home, Running | `key:Ctrl+0` | `[data-page="running"]` |
| Chat | The work, the chat alone | `key:Ctrl+1` | `.ws-chat` |
| Live | The work, Live | `key:Ctrl+2` | `[data-view="live"]` |
| Result | The work, Result | `key:Ctrl+3` | `[data-view="result"]` |
| Team | The work, Live, Team | `key:Ctrl+4` | `[data-view="live"] [data-team-way]` |
| Sources | The work, Sources | `key:Ctrl+5` | `[data-view="sources"]` |
| New chat | Home, Today | `key:Ctrl+N` | `[data-page="today"]` |
| Settings | Settings | `key:Ctrl+,` | `[data-settings-page]` |
| Search and commands (in Cortex: its own search) | The search for everything (in Memory: its own search, whose last line and a second Ctrl+K lead on to it) | `key:Ctrl+K` | `[cmdk-root]` |

## Commands

Shown when you type `/`: plan, goal, loop, watch, research, side, github, learn. What was used lately comes first, and it is
always eight. Everything else shows as soon as its first letters are typed, and does what it always did.

| Was here | Is here now | Old way in | On screen |
|---|---|---|---|
| /auto | by typing | `command:auto` | - |
| /direct | by typing | `command:direct` | - |
| /max | by typing | `command:max` | - |
| /quick | by typing | `command:quick` | - |
| /progress | by typing | `command:progress` | - |
| /verified | by typing | `command:verified` | - |
| /goal | shown | `command:goal` | - |
| /loop | shown | `command:loop` | - |
| /plan | shown | `command:plan` | - |
| /council | by typing | `command:council` | - |
| /research | shown | `command:research` | - |
| /gocrazy | by typing | `command:gocrazy` | - |
| /github | shown | `command:github` | - |
| /watch | shown | `command:watch` | - |
| /side | shown | `command:side` | - |
| /learn | shown | `command:learn` | - |
| /ultra | by typing, means /max | `command:ultra` | - |
| /team | by typing, means /auto | `command:team` | - |
| /thorough | by typing, means /verified | `command:thorough` | - |
