// An invented launch brief and budget for trying the benchmark (the same text is in brief.txt). Nothing here is real.
import type { Budget } from './core'

export const EXAMPLE_BRIEF = `Northwind Notes 2.0: launch film

Make a 45-second, 16:9 launch film for Northwind Notes 2.0, a notes app for small design studios. The audience is studio owners who keep project notes in many places.

The film must show, in this order:
1. The problem, in the first 5 seconds: notes scattered across chats, files and sticky notes.
2. The product: one search box that finds a client decision from last spring (Harbor Audio, the packaging brief), then the same note linked from this week's plan.
3. Proof: three short captions (one idea each) that a viewer can read at normal speed.
4. The ending: the Northwind Notes 2.0 name, the line "Everything your studio decided, in one place.", and the date 3 March, held for at least 3 seconds.

Style: calm, confident, warm; no stock footage; type that stays legible on a phone. Sound: soft music that ducks under any voice; no voice-over is required.

Do not claim anything the app does not do. Deliver one MP4.
`

export const EXAMPLE_TEASER = `Northwind Notes 2.0: teaser

Make a 15-second, 9:16 teaser for Northwind Notes 2.0, for a studio owner scrolling a phone. One idea: finding last spring's client decision in a second. Open on the question "Where did we decide that?" (first 2 seconds), show the search and the answer, end on the Northwind Notes 2.0 name held for 2 seconds. Soft music, captions on, no voice-over. Deliver one MP4.
`

/** What each cut was allowed to use, declared by everyone who supplies one. */
export const EXAMPLE_BUDGET: Budget = { minutes: 45, usd: 3, revisions: 2 }
