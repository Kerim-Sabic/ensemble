// An invented library for the Rewire tests: Northwind, Harbor Audio and Ada. Nothing here is real.
//
// Special cases planted in this library (the tests rely on them):
//  a. ORPHANS (no wikilink in the text, and no other note links to them), 15 in total:
//     Northwind/Routenplanung Benchmark Nord, Notes/Wochenrückblick KW 11, Inbox/Notas sobre Almacenes Sendero,
//     Notes/Reading challenge plan, Inbox/Reply to returns complaint, Inbox/How to pair Tide with a phone,
//     Harbor Audio/App icon set, Inbox/Weekly chores list, Notes/What is a vehicle routing problem,
//     Notes/Slow mornings - essay draft, Inbox/Lena - freelance photographer, Inbox/Product page hero image directions,
//     Inbox/API rate limits per plan, Writing/Welcome email to new Northwind customers (and its near-duplicate v2).
//  b. WRONG-LOOKING cross links (a note linking to an unrelated note of another cluster):
//     1. Journal 2026-02-11 -> [[Invoice template]]
//     2. Solver benchmark March run -> [[Tide launch film storyboard]]
//     3. Handling a Tide return -> [[Northwind hiring scorecard]]
//     4. Attention carryover -> [[Warehouse zone map schema]]
//     5. 2026-02-24 Onboarding retro -> [[Tide ear-cushion fatigue test]]
//     6. Commuter Cleo -> [[Subscriptions and renewals 2026]]
//  c. LINKS TO MISSING NOTES (no such note exists):
//     [[Pricing FAQ]] from Q3 pricing decision, Plan tiers and limits, Northwind pricing announcement;
//     [[Returns policy]] from Returns window decision, Audio retail report 2025 - summary;
//     [[Tide firmware notes]] from Tide launch plan, Tide driver specification;
//     [[Carrier contracts]] from Carrier surcharge glossary;
//     [[Brand photography brief]] from Brand refresh milestones.
//  d. NEAR-DUPLICATE pairs (same text, two or three words changed, same lobe label):
//     Playbooks/Tide launch checklist.md  <->  Inbox/Tide launch checklist copy.md  (cerebellum)
//     Writing/Welcome email to new Northwind customers.md  <->  Inbox/Welcome email to new Northwind customers v2.md  (language)
//  e. SAME FILE NAME in two folders: Northwind/Overview.md and Harbor Audio/Overview.md (both lobe null);
//     other notes link to them by path: [[Northwind/Overview]] and [[Harbor Audio/Overview]].
//  f. Own brain_region frontmatter (exactly four):
//     Prefrontal cortex (decisions): Northwind/Q3 pricing decision.md, Decisions/Hire a second support engineer.md
//     Amygdala (threat detection): Northwind/Dockside Freight churn risk.md (labelled limbic)
//     Cerebellum (feedback and correction): Northwind/Fix for duplicate stops in route exports.md
//  g. Foreign-language notes (labelled, neutral): Northwind/Routenplanung Benchmark Nord.md (German),
//     Notes/Wochenrückblick KW 11.md (German), Inbox/Notas sobre Almacenes Sendero.md (Spanish).
export type LobeKey = 'prefrontal' | 'temporal' | 'parietal' | 'language' | 'hippocampus' | 'limbic' | 'visual' | 'cerebellum' | 'brainstem'
export interface FixtureNote {
  /** Path in the library, forward slashes, ends in .md. The file name (without .md) is the note's title. */
  path: string
  /** The lobe a careful person would put it in, or null when it is honestly cross-cutting. */
  lobe: LobeKey | null
  /** True when neither the folder nor frontmatter gives the lobe away: only the words do. */
  neutral: boolean
  text: string
}
export const REWIRE_NOTES: FixtureNote[] = [
  // ---------------------------------------------------------------- prefrontal
  { path: 'Projects/Northwind pricing relaunch.md', lobe: 'prefrontal', neutral: false, text: `---
type: project
tags: [northwind, pricing]
created: 2026-01-12
---
# Northwind pricing relaunch

## Goal
Move Northwind from per-seat pricing to three plans based on warehouses and monthly routes. Live for new signups on 1 June 2026 and for existing customers at their renewal.

## Milestones
- 2026-02-20: finance model signed off by Rafael
- 2026-03-15: final plan names and limits, see [[Plan tiers and limits]]
- 2026-04-30: pricing page live in beta
- 2026-06-01: new plans open to everyone

## Open risk
About 41 customers sit on legacy contracts and need a grandfathering rule. The call on when to raise their prices is recorded in [[Q3 pricing decision]].
` },
  { path: 'Northwind/Q3 pricing decision.md', lobe: 'prefrontal', neutral: false, text: `---
brain_region: Prefrontal cortex (decisions)
created: 2026-03-05
---
# Q3 pricing decision

## Decision
Legacy per-seat contracts rise 12% on 1 July 2026. Customers who move to a new plan before 30 June keep their current price for twelve months.

## Why
- Rafael's model shows legacy accounts cost 31% more to serve than plan customers.
- Only 9 of 41 legacy accounts pay less than the new Starter price.
- Waiting past Q3 would delay the whole relaunch by a quarter.

## Rejected
A flat 20% rise: the model predicted seven cancellations. Customer-facing answers belong in the [[Pricing FAQ]]; limits are in [[Plan tiers and limits]].
` },
  { path: 'Projects/Routing engine v2 roadmap.md', lobe: 'prefrontal', neutral: false, text: `---
type: roadmap
tags: [northwind, routing]
created: 2026-01-20
---
# Routing engine v2 roadmap

## Q2 2026
- Incremental re-solve when a stop is added after dispatch (target: under 3 seconds)
- Time-window penalties tuned per customer
- Cold-chain rule: at most 25 minutes of door-open time per route

## Q3 2026
- Multi-depot balancing
- Driver break rules by region

Owner: Priya. Success means a 15% shorter median solve time and zero timeouts on the 1,200-stop reference set. The design changes are described in [[Route solver architecture]] and progress is measured with the [[Solver benchmark March run]].
` },
  { path: 'Northwind/Onboarding revamp plan.md', lobe: 'prefrontal', neutral: true, text: `---
tags: [northwind, onboarding]
created: 2026-02-09
---
# Onboarding revamp plan

We will cut the median time from signature to first optimised route from 19 days to 7 by the end of June.

## What changes
1. A fixed kickoff call in week one, run by Milan's team.
2. Depot data imported by us, not by the customer, for Starter and Growth plans.
3. A 14-day success check with a named owner on both sides.

## Budget and owners
Two contractors for six weeks (USD 18,000). Milan owns the outcome and Henrik owns the importer. Start date 2026-03-23. Working documents: [[Onboarding checklist for new warehouses]] and [[Kickoff call template]].
` },
  { path: 'Decisions/Hire a second support engineer.md', lobe: 'prefrontal', neutral: false, text: `---
type: decision
brain_region: Prefrontal cortex (decisions)
created: 2026-02-20
---
# Hire a second support engineer

## Decision
Yes. Open one support engineer role now, base salary band USD 68,000 to 82,000, with a start date no later than 1 June 2026.

## Reasoning
- Median first reply time grew from 3.1 to 6.4 hours since January.
- Priya's team loses about 9 hours a week to escalations.
- A contractor was considered and rejected: onboarding costs the same and the knowledge leaves with them.

Candidates are scored on the [[Northwind hiring scorecard]]; the schedule sits in [[Q2 hiring plan]]. Revisit if monthly tickets fall below 300.
` },
  { path: 'Notes/Q2 hiring plan.md', lobe: 'prefrontal', neutral: true, text: `---
tags: [northwind, hiring]
---
# Q2 hiring plan

Three open roles for the second quarter, in priority order:
1. Support engineer (offer in March, start in May)
2. Backend engineer for the solver (May, one seat)
3. Customer success associate (June, only if the onboarding revamp ships)

Total new payroll: about USD 24,500 a month once all three have started. Henrik runs screening calls and Milan sits in every final round. Everyone is scored on the [[Northwind hiring scorecard]]. Company context and who does what: [[Northwind/Overview]].

The offer for the first role goes out on 2026-03-20.
` },
  { path: 'Projects/Tide launch plan.md', lobe: 'prefrontal', neutral: false, text: `---
type: project
tags: [tide, launch, harbor-audio]
created: 2026-02-02
---
# Tide launch plan

## Target
Ship 3,200 Tide headphones to retail and the first 1,100 preorders by 2026-04-28. Launch day is 21 April.

## Workstreams
- Product page and press email (Ada, due 2026-04-07)
- Launch film in four cuts, 45 seconds down to 6, see [[Tide launch film storyboard]]
- Firmware freeze on 2026-03-30; open issues sit in [[Tide firmware notes]]
- Returns and support readiness (Tomas)

## Gate
Go or no-go on 2026-04-14 using the [[Tide launch checklist]]. Budget: USD 46,000 for media and film.
` },
  { path: 'Harbor Audio/Tide launch timeline.md', lobe: 'prefrontal', neutral: true, text: `---
tags: [tide, harbor-audio]
---
# Tide launch timeline

| Date | Milestone |
|---|---|
| 2026-03-30 | Firmware freeze |
| 2026-04-03 | Launch film locked |
| 2026-04-07 | Preorders open, press embargo email sent |
| 2026-04-14 | Go or no-go |
| 2026-04-21 | Public launch at 09:00 |
| 2026-04-28 | First preorder shipments land |

A buffer of one week sits between film lock and preorders. If the film slips past 4 April, preorders open without it. The press note is drafted in [[Tide press email draft]]; the umbrella schedule is [[Tide launch plan]].
` },
  { path: 'Decisions/Switch Tide ear cushions to memory foam.md', lobe: 'prefrontal', neutral: false, text: `---
type: decision
tags: [tide, cushions]
created: 2026-03-02
---
# Switch Tide ear cushions to memory foam

## Decision
From the second production run (2026-06), Tide ships with slow-recovery memory foam cushions instead of the original soft polyurethane.

## Evidence
After 400 hours of wear simulation the polyurethane lost 22% of its height and the memory foam lost 9%. Unit cost rises by USD 1.40. Comfort complaints are 14% of all returns so far.

## Consequences
Run one stock (about 900 units) keeps the old cushions and gets a free replacement offer. Test results: [[Tide ear-cushion fatigue test]]. Background: [[Ear-cushion compression set]].
` },
  { path: 'Harbor Audio/Returns window decision.md', lobe: 'prefrontal', neutral: true, text: `---
tags: [harbor-audio, returns]
created: 2026-02-27
---
# Returns window decision

We keep a 30-day returns window for Tide and add a free 60-day swap for ear cushions. A 45-day window was rejected because it would tie up about USD 38,000 of refund reserve in the launch quarter.

Rules agreed with Tomas:
- Refund to the original payment method within 5 working days of the parcel scan
- Return label is prepaid inside the home market, customer pays elsewhere
- Opened but undamaged units count as returnable

Customer-facing wording goes in the [[Returns policy]]. Volumes behind the choice: [[Support ticket volume Feb 2026]].
` },
  { path: 'Inbox/Goals for spring 2026.md', lobe: 'prefrontal', neutral: true, text: `---
tags: [ada, spring]
created: 2026-03-01
---
# Goals for spring 2026

Ada's three goals until 31 May:
1. Tide ships on time and under the USD 46,000 media budget.
2. The Northwind pricing relaunch is signed off before June signups open.
3. Two mornings a week stay free of meetings, 08:00 to 11:30.

Measures: preorders above 1,800 by launch day, Northwind MRR above USD 195,000, eight focus mornings logged each month.

If a goal slips by more than two weeks I drop the lowest-ranked one instead of stretching all three. Progress is checked every Friday, starting with the [[Weekly review 2026-03-06]].
` },
  { path: 'Notes/Reading challenge plan.md', lobe: 'prefrontal', neutral: true, text: `# Reading challenge plan

Twelve books in 2026, one per month, alternating between craft and ideas. January and February are done.

## Rules
- Finish or drop a book within three weeks; no half-reads that linger.
- Write a one-page summary within two days of finishing.
- Never buy the next book before the previous summary exists.

## Shortlist
March: a book on attention. April: a book on learning that sticks. May: something unrelated to work, ideally a novel. Target pace is 25 pages a day, read after the 08:00 coffee and before email.

Budget: USD 15 a month, secondhand preferred. Revisit the whole plan on 2026-06-30.
` },
  { path: 'Projects/Workspace tidy-up project.md', lobe: 'prefrontal', neutral: false, text: `---
type: project
created: 2026-02-16
---
# Workspace tidy-up project

Finish by 2026-03-31: one clean notes library instead of three scattered ones.

## Steps
1. Merge the old Northwind and Harbor Audio folders (about 340 notes)
2. Retire 60 duplicate tags
3. Standardise every meeting note with the [[Meeting note template]]
4. Set a monthly slot for the [[Tag cleanup routine]]

## Done means
Fewer than 25 tags in use, no note older than a year without a clear home, and a front page that fits on one screen.

Time budget: two Saturday mornings. Status: step 1 is half done.
` },
  { path: 'Notes/Brand refresh milestones.md', lobe: 'prefrontal', neutral: true, text: `---
tags: [harbor-audio, refresh]
---
# Brand refresh milestones

The Harbor Audio refresh must be finished before the Tide packaging goes to print on 2026-03-27.

- 2026-02-23: palette locked, see [[Harbor Audio colour palette]]
- 2026-03-06: new wordmark approved by Ada
- 2026-03-13: photography commissioned from the [[Brand photography brief]]
- 2026-03-20: guideline pages published to the team
- 2026-03-27: packaging files to the printer

Risks: photography slips a week (mitigation: use the existing studio shots for pre-launch) and the printer proof arrives late. Budget used so far: USD 5,200 of 12,000.
` },

  // ---------------------------------------------------------------- temporal
  { path: 'Sources/The Slow Lever - summary.md', lobe: 'temporal', neutral: false, text: `---
type: source
tags: [reading, habits]
created: 2026-01-26
---
# The Slow Lever - summary

Book by Corin Eastvale, 2024, 280 pages. Argument: lasting habits come from tiny, boring changes repeated for months, not from bursts of motivation.

## Key ideas
- The two-minute floor: shrink a habit until it takes two minutes, then keep it unbroken for 30 days.
- Environment beats willpower; move the cue, not the person.
- Review streaks weekly, never daily, to avoid daily guilt.

## My take
Strong first half, repetitive second half. The weekly review idea is the most useful part. Related: [[Spaced repetition explained]] and [[How to take notes from a book]].
` },
  { path: 'Notes/A Field Guide to Attention - reading notes.md', lobe: 'temporal', neutral: true, text: `---
tags: [reading, focus]
---
# A Field Guide to Attention - reading notes

Author Wren Aldous-Tamm. Short chapters, each ending with a one-line field rule.

## Chapter highlights
- Chapter 3: attention is not a fuel tank but a spotlight; switching costs are paid on re-entry. See [[Attention carryover]].
- Chapter 5: a four-hour morning block outperforms eight scattered hours by roughly 30% on output, according to the author's small study of 60 office workers.
- Chapter 8: phones belong in another room, not on silent.

## Verdict
Worth rereading. I turned chapter 5 into the habit described in [[Focus blocks]].
` },
  { path: 'Concepts/Attention carryover.md', lobe: 'temporal', neutral: false, text: `---
type: concept
tags: [focus]
---
# Attention carryover

Attention carryover is the part of your mind that stays on the previous task after you switch to a new one. It shows up as slower reading, more errors and a feeling of being busy without finishing anything.

## How it works
Unfinished tasks keep a background loop alive. Writing down the next step before switching, a closing note of one sentence, lowers carryover noticeably in small studies.

## Practical
Batch email, close tabs and use a focus block, see [[Focus blocks]]. The same effect appears in dispatch rooms when people jump between depots; zones are described in [[Warehouse zone map schema]].
` },
  { path: 'Concepts/Spaced repetition explained.md', lobe: 'temporal', neutral: false, text: `---
type: concept
---
# Spaced repetition explained

Spaced repetition is a way to schedule reviews so each one happens just before you would forget. Intervals grow after every successful recall: 1 day, 3 days, 7 days, 16 days, 35 days.

## Why it works
Retrieving a fact when it is slightly hard strengthens the memory more than rereading it. Missed items reset to a short interval.

## Limits
It suits facts, vocabulary and definitions; it works poorly for skills that need practice. Each card should hold one idea. Chapter-level notes from one book on the subject are in [[Spaced and Found - chapter notes]].
` },
  { path: 'Inbox/Spaced and Found - chapter notes.md', lobe: 'temporal', neutral: true, text: `# Spaced and Found - chapter notes

Dagny Pell, 2023. Seven chapters on how adults learn faster by planning forgetting.

1. The forgetting curve is steeper than we think: half of new material is gone in a day.
2. Interleave topics; blocked practice feels good and teaches less.
3. Test yourself before you feel ready.
4. Sleep is part of the schedule, not a reward.
5. Keep cards small, one idea per card.
6. Review in the same place at the same time.
7. Teach what you learned within a week.

Ideas to apply: a 10-minute card review after lunch and 20 new cards a week. Method details: [[Spaced repetition explained]].
` },
  { path: 'Concepts/Last-mile cost.md', lobe: 'temporal', neutral: false, text: `---
type: concept
---
# Last-mile cost

Last-mile cost is the expense of moving a parcel or pallet from the final depot to the customer's door. It is usually the largest slice of delivery cost, often 40 to 55 percent, because stops are small, scattered and time-bound.

## Drivers
- Stop density (stops per route hour)
- Failed first attempts
- Time windows and driver breaks

## Why it matters at Northwind
Every minute shaved from a route lowers this number directly. The solver targets it, as described in [[Route solver architecture]].
` },
  { path: 'Notes/What is a vehicle routing problem.md', lobe: 'temporal', neutral: true, text: `# What is a vehicle routing problem

A vehicle routing problem asks: given a depot, a fleet and a list of stops, which vehicle visits which stops in which order so the total cost is lowest? The cost is usually distance or time.

## Common variants
- Capacity limits: each van holds only so much.
- Time windows: a stop must be served between 09:00 and 11:00.
- Multiple depots and mixed fleets.
- Pickups and deliveries on the same route.

Exact answers become impossible quickly. With 200 stops there are more orderings than atoms in the observable universe, so practical engines use heuristics that find good answers in seconds rather than perfect ones in years.
` },
  { path: 'Northwind/Carrier surcharge glossary.md', lobe: 'temporal', neutral: true, text: `---
tags: [northwind, logistics]
---
# Carrier surcharge glossary

Short definitions used in quotes and invoices.

- Fuel surcharge: a percentage added to the base rate when fuel passes an agreed index level, currently 6.5% on most lanes.
- Accessorial: any extra service such as liftgate, inside delivery or appointment booking.
- Dimensional weight: billed weight derived from volume rather than scale weight.
- Detention: a fee when a driver waits more than two hours at a dock.
- Residential surcharge: an extra fee for non-commercial addresses, about USD 4.10 per stop.

Rates by carrier are agreed individually; open items are tracked under [[Carrier contracts]].
` },
  { path: 'Sources/Article - Why per-seat pricing struggles in logistics.md', lobe: 'temporal', neutral: false, text: `---
type: source
tags: [pricing, northwind]
created: 2026-01-14
---
# Article - Why per-seat pricing struggles in logistics

Summary of a piece in Dockline Quarterly, issue 14, by Hanne Brask.

Claim: logistics tools have many casual users (drivers, dock staff) and few power users, so charging per seat either punishes adoption or leaves revenue on the table.

Evidence: across 12 vendors surveyed, those pricing by volume (routes, shipments) grew expansion revenue 1.6 times faster than seat-based vendors.

Takeaways for us: price on routes and warehouses, keep seats unlimited. Compare with the limits in [[Plan tiers and limits]].
` },
  { path: 'Harbor Audio/Return reason codes explained.md', lobe: 'temporal', neutral: true, text: `---
tags: [harbor-audio, returns]
---
# Return reason codes explained

Codes used at the support desk when a pair of Skiff or Tide headphones comes back.

- DOA: dead on arrival, no power or no pairing at first use.
- CMF: comfort, usually clamp force or heat around the ears.
- SND: sound not as expected, often a fit or seal issue.
- BRM: buyer's remorse, no fault found.
- DMG: shipping damage.

For Skiff returns in 2025 the split was BRM 38%, CMF 27%, SND 19%, DOA 9% and DMG 7%. The code is set when the parcel is scanned, never later. How a return is processed is covered in [[Handling a Tide return]].
` },
  { path: 'Concepts/Ear-cushion compression set.md', lobe: 'temporal', neutral: false, text: `---
type: concept
---
# Ear-cushion compression set

Compression set is the permanent loss of thickness a foam suffers after being pressed for a long time. For ear cushions it means the pad goes flat, the seal around the ear leaks and the bass drops.

## Measuring it
Common practice: press a sample to 50% of its height for 22 hours, release it and measure how much thickness is not recovered. Under 10% is good; above 20% is poor.

## Why we care
Flat cushions raise comfort complaints and sound complaints at the same time. Our own numbers are in [[Tide ear-cushion fatigue test]].
` },
  { path: 'Notes/Audio retail report 2025 - summary.md', lobe: 'temporal', neutral: true, text: `# Audio retail report 2025 - summary

Summary of an industry report from Soundfield Insights on consumer headphones. Key figures:
- The premium over-ear category grew 11% in units; the average price was USD 231.
- Typical online return rate for wireless headphones: 9% to 14%.
- The top two reasons for returns are comfort and "not what I expected".
- Brands with a 30-day window plus a free fit swap saw 3 points fewer returns.

Takeaways: our 10% target is realistic, and clear return rules help buyers decide with confidence, so wording matters. The draft wording lives in [[Returns policy]].
` },
  { path: 'Sources/Paper - Time to first value and B2B retention.md', lobe: 'temporal', neutral: false, text: `---
type: source
---
# Paper - Time to first value and B2B retention

Summary of a 2024 working paper from an independent research lab that analysed 86 B2B software firms.

## Findings
- Customers who reached first value within 10 days renewed at 91%; those taking more than 30 days renewed at 64%.
- Hand-held onboarding raised first-value speed by about a third for complex products.
- Self-serve setup works only when data import takes under an hour.

## Use for Northwind
Our median is 19 days, so the retention gap is probably real. The matching working document is the [[Onboarding checklist for new warehouses]].
` },
  { path: 'Inbox/Structured interviews in short.md', lobe: 'temporal', neutral: true, text: `# Structured interviews in short

Same questions, same order, same scoring for every candidate. That is the whole idea.

Why bother: unstructured chats predict job performance poorly; scored work-sample questions predict it roughly twice as well in the studies I read.

What it looks like:
- 5 to 7 questions written before the first interview
- Each answer scored 1 to 5 against written anchors
- Scores recorded before the panel talks, so nobody anchors on the loudest voice

Common trap: adding a "culture fit" gut score at the end. Keep gut feel as a comment, not a number. The way we run the whole process is in [[Structured interview loop]].
` },

  // ---------------------------------------------------------------- parietal
  { path: 'Systems/Route solver architecture.md', lobe: 'parietal', neutral: false, text: `---
type: system
tags: [northwind, routing]
created: 2026-02-03
---
# Route solver architecture

## Overview
Requests arrive at the route API and are queued per depot. A solver worker loads the depot's zones and vehicle fleet, builds an initial route set with a savings heuristic, then improves it with local search until the time budget runs out.

## Components
- Request gateway (stateless, 3 replicas)
- Queue with per-depot ordering
- Solver workers (4 vCPU each, 12 in production)
- Zone store, see [[Warehouse zone map schema]]
- Result cache keyed by depot and stop hash, 15 minute lifetime

## Limits
Time budget defaults to 8 seconds with a hard cap of 30. Interface: [[Route request API]]. Performance figures: [[Solver benchmark March run]].
` },
  { path: 'Systems/Route request API.md', lobe: 'parietal', neutral: false, text: `---
type: spec
---
# Route request API

POST /v2/routes accepts a depot id, a list of stops (id, lat, lon, window_start, window_end, service_seconds) and a fleet block (vehicles, capacity_kg, shift_start, shift_end).

## Responses
- 202 with a job id when the request is queued
- 200 with the finished plan when the result is cached
- 422 when a window ends before it starts
- 429 when the plan's rate limit is exceeded

Polling: GET /v2/routes/{job} every 2 seconds; plans stay available for 24 hours. An idempotency key header is required for retries. Internals are described in [[Route solver architecture]].
` },
  { path: 'Data/Solver benchmark March run.md', lobe: 'parietal', neutral: false, text: `---
type: data
tags: [northwind, routing, benchmark]
created: 2026-03-14
---
# Solver benchmark March run

Reference set: 1,200 stops, 14 vehicles, 3 depots, build of 2026-03-12.

| Metric | v1.8 | v2.0 candidate |
|---|---|---|
| Median solve time | 11.2 s | 9.4 s |
| 95th percentile | 27.9 s | 18.3 s |
| Timeouts | 14 of 500 | 2 of 500 |
| Total distance vs v1.8 | 100% | 96.4% |

Memory per worker peaked at 1.9 GB. The run used the shared render laptop that also exports the [[Tide launch film storyboard]] previews, so absolute times are pessimistic. Design context: [[Route solver architecture]].
` },
  { path: 'Northwind/Routenplanung Benchmark Nord.md', lobe: 'parietal', neutral: true, text: `# Routenplanung Benchmark Nord

Benchmark der Routenplanung für das Lager Nord, durchgeführt am 2026-03-10 mit dem neuen Solver.

## Ergebnisse
- 1.200 Stopps, 14 Fahrzeuge, ein Depot
- Laufzeit: 38 Sekunden mit dem alten Verfahren, 11 Sekunden mit dem neuen
- Gesamtstrecke: minus 9,4 Prozent
- Zeitfenster-Verletzungen: von 23 auf 4

## Auffälligkeiten
Bei Stopps mit sehr engen Zeitfenstern (unter 30 Minuten) bleibt die Lösung instabil. Henrik prüft, ob eine feinere Gewichtung hilft. Nächster Lauf am 2026-03-24 mit Daten vom Standort Süd.
` },
  { path: 'Notes/Dwell time by depot.md', lobe: 'parietal', neutral: true, text: `---
tags: [northwind, depots]
---
# Dwell time by depot

Average minutes a vehicle spends at the dock before departure, last 30 days to 2026-03-10.

| Depot | Avg dwell | Share over 45 min |
|---|---|---|
| Brightwater | 28 | 6% |
| Eastgate | 41 | 19% |
| Kestrel Yard | 52 | 31% |
| Marlow Park | 33 | 11% |

Kestrel Yard is the outlier: cold-chain loading checks add roughly 15 minutes. If dwell were capped at 35 minutes there, we estimate 4 extra routes a day. Same reference period as the [[Solver benchmark March run]].
` },
  { path: 'Data/Plan tiers and limits.md', lobe: 'parietal', neutral: false, text: `---
type: reference
tags: [northwind, pricing]
created: 2026-03-08
---
# Plan tiers and limits

| | Starter | Growth | Scale |
|---|---|---|---|
| Price per month | USD 490 | USD 1,450 | from USD 3,900 |
| Warehouses | 1 | 5 | unlimited |
| Routes per month | 5,000 | 40,000 | 250,000 |
| API calls per minute | 30 | 120 | 600 |
| Support | email | email and chat | named manager |

Annual billing gives two months free. Overage costs USD 0.04 per route above the limit. Customer questions are collected in the [[Pricing FAQ]]; the reasoning for the legacy increase is in [[Q3 pricing decision]].
` },
  { path: 'Northwind/MRR and churn Q1 2026.md', lobe: 'parietal', neutral: true, text: `# MRR and churn Q1 2026

| Month | MRR (USD) | New | Churned | Net |
|---|---|---|---|---|
| Jan | 182,400 | 6,900 | 3,100 | +3,800 |
| Feb | 188,600 | 8,200 | 2,000 | +6,200 |
| Mar (forecast) | 196,000 | 9,100 | 1,700 | +7,400 |

Gross monthly churn averaged 1.2%. Of the January churn, 70% came from one legacy customer. Average revenue per account is USD 1,380 and the Growth plan holds 58% of revenue. Targets by plan are in [[Plan tiers and limits]].
` },
  { path: 'Data/Tide ear-cushion fatigue test.md', lobe: 'parietal', neutral: false, text: `---
type: data
tags: [tide, cushions]
created: 2026-03-01
---
# Tide ear-cushion fatigue test

Wear simulation on 12 pairs, 400 hours, one press cycle every 90 seconds at 4 N, run in the lab by Jonas between 2026-02-09 and 2026-03-01.

| Material | Height lost | Seal leak (dB at 80 Hz) |
|---|---|---|
| Soft polyurethane | 22% | -3.1 |
| Slow memory foam | 9% | -0.8 |
| Protein leather cover over foam | 7% | -0.6 |

Surface temperature on the cushion peaked at 33.5 C for the leather version and 31.2 C for plain foam. Theory behind the numbers: [[Ear-cushion compression set]].
` },
  { path: 'Harbor Audio/Tide driver specification.md', lobe: 'parietal', neutral: true, text: `---
tags: [tide, harbor-audio]
---
# Tide driver specification

| Item | Value |
|---|---|
| Driver | 40 mm dynamic |
| Impedance | 32 ohm |
| Sensitivity | 101 dB SPL per mW |
| Frequency response | 12 Hz to 35 kHz |
| Distortion | below 0.3% at 94 dB |
| Battery | 38 hours, 2.5 hours to charge |
| Weight | 262 g |
| Latency | 68 ms wireless, 4 ms wired |

The tuning curve was signed off on 2026-03-03. Known deviation: a 2 dB dip around 6 kHz on early units; the fix ships with the next build described in [[Tide firmware notes]].
` },
  { path: 'Notes/Support ticket volume Feb 2026.md', lobe: 'parietal', neutral: true, text: `# Support ticket volume Feb 2026

Harbor Audio help desk, 1 to 28 February 2026, mostly the older Skiff headphones.

| Category | Tickets | Share |
|---|---|---|
| Pairing and connection | 131 | 32% |
| Returns and refunds | 74 | 18% |
| Comfort and fit | 61 | 15% |
| Order status | 88 | 21% |
| Other | 58 | 14% |

Total: 412 tickets, median first reply 5.2 hours, 91% resolved in one touch. January had 356 tickets. The returns share is the reason for the new window in [[Returns window decision]].
` },
  { path: 'Data/Onboarding time to first route.md', lobe: 'parietal', neutral: false, text: `---
type: data
---
# Onboarding time to first route

Days from signed contract to the first optimised route, for customers who started in the last two quarters (n = 38).

| Segment | Median days | Slowest quartile |
|---|---|---|
| Starter | 11 | 17 |
| Growth | 19 | 31 |
| Scale | 34 | 52 |

Main delays: depot data clean-up (46% of cases), missing vehicle lists (22%), waiting for the customer's IT contact (19%). Target after the revamp is a median of 7 days for Starter and Growth. Process details: [[Onboarding checklist for new warehouses]].
` },
  { path: 'Inbox/API rate limits per plan.md', lobe: 'parietal', neutral: true, text: `# API rate limits per plan

Limits are applied per API key using a token bucket that refills every second.

| Plan | Sustained | Burst |
|---|---|---|
| Starter | 30 per minute | 10 |
| Growth | 120 per minute | 40 |
| Scale | 600 per minute | 200 |

Exceeding the bucket returns HTTP 429 with a Retry-After header in seconds. Polling endpoints count as one fifth of a call. Customers on legacy contracts get the Growth values until their renewal date.

Proposal for 2026-Q3: separate buckets for read and write calls, since dashboards poll heavily while dispatch posts rarely. Henrik estimates two days of work.
` },
  { path: 'Notes/Warehouse zone map schema.md', lobe: 'parietal', neutral: true, text: `---
tags: [northwind, routing]
---
# Warehouse zone map schema

Tables in the zone store:
- depot(id, name, timezone, opens_at, closes_at)
- zone(id, depot_id, name, polygon, max_vehicles)
- dock(id, zone_id, label, door_height_cm, cold_chain)
- restriction(id, zone_id, kind, start_time, end_time)

Rules: every dock belongs to exactly one zone; zones may not overlap; polygons are stored as simplified shapes with at most 40 points. A nightly job validates overlaps and posts errors to the ops channel. The data is filled by the CSV importer and consumed by the solver, see [[Route solver architecture]].
` },
  { path: 'Systems/Workspace sync and storage limits.md', lobe: 'parietal', neutral: false, text: `---
type: system
---
# Workspace sync and storage limits

How the notes library syncs between laptop and phone.

## Flow
Every save writes a local copy first, then queues an upload. Conflicts are resolved by keeping the newer file and moving the older one into a conflicts folder with a timestamp.

## Limits
- 5 GB total storage on the current plan (3.4 GB used)
- Single file maximum 50 MB
- Version history for 30 days
- Sync interval: 20 seconds on wifi, 5 minutes on mobile data

Account options sit in [[Workspace settings overview]]. Large video assets stay outside the library.
` },

  // ---------------------------------------------------------------- language
  { path: 'Writing/Tide launch announcement.md', lobe: 'language', neutral: false, text: `---
type: draft
---
# Tide launch announcement

Draft v3, for the website and the first social post, 21 April 2026.

Meet Tide. Wireless headphones tuned for the long way home. 38 hours of battery, memory foam that does not give up, and a sound that stays honest at any volume. Tide is available today for USD 249 in three colours: Deep Harbour, Sandbar and Kelp.

We built Tide because commutes are the only quiet hour many of us get. Every detail, from the 40 mm drivers to the cushion shape, was tested on real heads and real trains.

Order now and the first 1,000 buyers get a free travel case. Context: [[Tide launch plan]].
` },
  { path: 'Inbox/Tide press email draft.md', lobe: 'language', neutral: true, text: `# Tide press email draft

Subject: Tide, the headphones for the long way home - embargo 21 April 08:00

Hi [first name],

Harbor Audio will launch Tide on 21 April: a wireless over-ear headphone with 38 hours of battery and a USD 249 price. Ada, our founder, designed the shape after two years of testing on commuter lines.

I have attached three images and a 20-second clip. Review units can be with you by 7 April; reply with an address and I will send one the same day.

Facts at a glance: 40 mm drivers, 262 g, three colours.

Best,
Ada

Timing details: [[Tide launch timeline]].
` },
  { path: 'Drafts/Tide product page copy.md', lobe: 'language', neutral: false, text: `---
type: draft
---
# Tide product page copy

## Headline
The long way home just got better.

## Sub-headline
Tide wireless headphones: 38 hours, memory foam comfort, honest sound.

## Feature blocks
Sound you can trust. 40 mm drivers tuned flat enough for studios and warm enough for Mondays.
All-day comfort. Slow-recovery foam cushions that keep their shape for years.
Battery for the whole week. Charge for 2.5 hours, listen for 38.

## Call to action
Order Tide for USD 249 - 30-day returns, free cushion swap.

Spec figures come from the [[Tide driver specification]]. Open question: do we mention the 68 ms latency?
` },
  { path: 'Writing/Welcome email to new Northwind customers.md', lobe: 'language', neutral: false, text: `# Welcome email to new Northwind customers

Subject: Your first routes are closer than you think

Hi there,

Welcome to Northwind. Your account is live and your depot is waiting for its first optimised route. Here is what happens next:
- Within one business day Milan, your customer success lead, will book a 45-minute kickoff call.
- Upload your depot file before the call and we will plot your first plan with you.
- Your first month includes up to 5,000 routes on the Starter plan.

If anything looks off, just reply to this email. A real person reads every reply.

Warm regards,
The Northwind team
` },
  { path: 'Inbox/Welcome email to new Northwind customers v2.md', lobe: 'language', neutral: true, text: `# Welcome email to new Northwind customers v2

Subject: Your first routes are closer than you expect

Hi there,

Welcome to Northwind. Your account is live and your depot is waiting for its first optimised route. Here is what happens next:
- Within one business day Milan, your customer success lead, will book a 30-minute kickoff call.
- Upload your depot file before the call and we will plot your first plan with you.
- Your first month includes up to 5,000 routes on the Starter plan.

If anything looks off, just reply to this email. A real person reads every reply.

Warm regards,
The Northwind team
` },
  { path: 'Drafts/Northwind pricing announcement.md', lobe: 'language', neutral: false, text: `---
type: draft
tags: [northwind, pricing]
---
# Northwind pricing announcement

Subject: Simpler plans for Northwind, starting 1 June

Dear customer,

From 1 June 2026 Northwind moves from per-seat pricing to three plans built around the size of your operation: Starter, Growth and Scale. Everyone on your team keeps access, since seats are now unlimited on every plan.

What stays the same: your data, your integrations and your support contacts.
What changes: your price, which now follows warehouses and monthly routes.

We have gathered the most common questions in our [[Pricing FAQ]], and the full numbers are in [[Northwind pricing relaunch]]. Reply to this email and Noor will call you within two working days.
` },
  { path: 'Notes/Newsletter - March update.md', lobe: 'language', neutral: true, text: `---
tags: [northwind, march]
---
# Newsletter - March update

Northwind customer newsletter, goes out Thursday 26 March 2026.

Opening line: spring is peak season for cold-chain routes, so this month we shipped the changes you asked for most.

Sections:
1. Faster plans: median solve time down 16 percent (more in [[Routing engine v2 roadmap]]).
2. New importer for depot files, now accepting regional address formats.
3. Customer spotlight: Kestrel Cold Storage cut empty miles by 12%.
4. Coming in April: webinar on dwell time with Priya, 2 April, 15:00.

Sign-off from Ada. Keep it under 300 words and link every number to a source.
` },
  { path: 'Northwind/Job post - Support engineer.md', lobe: 'language', neutral: true, text: `---
tags: [northwind, hiring]
---
# Job post - Support engineer

Northwind builds routing software for warehouses and fleets. We are hiring a support engineer to help customers get value from their first routes and keep it.

## You will
- Answer technical questions from dispatchers and IT teams
- Reproduce issues and write clear bug reports for Priya's team
- Improve our help articles every week

## You bring
Two years in a support or solutions role, comfort reading logs and a calm voice on the phone.

## We offer
Salary USD 68,000 to 82,000, four-day weeks in July and August, remote within three time zones of our office. Apply by 2026-03-02. Background: [[Hire a second support engineer]].
` },
  { path: 'Writing/Blog post - Why we rebuilt the solver.md', lobe: 'language', neutral: false, text: `---
type: draft
---
# Blog post - Why we rebuilt the solver

Draft for the engineering blog, about 900 words in final form.

## Hook
Last November one of our customers sent us a route with 1,200 stops and our solver gave up after 30 seconds. We knew then that patching would not be enough.

## Outline
1. What the old solver did well and where it broke
2. The three changes: incremental re-solve, smarter starting routes, per-depot queues
3. Results from our benchmark: timeouts down from 14 in 500 to 2 in 500
4. What we learned about testing with messy customer data

Closing line: fast is a feature, but predictable is a promise. Technical background: [[Route solver architecture]].
` },
  { path: 'Inbox/Reply to returns complaint.md', lobe: 'language', neutral: true, text: `# Reply to returns complaint

Hi Karin,

I am sorry your Skiff arrived with a creaking left hinge, and sorry again that your first message went unanswered for three days. That is slower than we promise.

Here is what I can do today: I will send a replacement pair with a prepaid label for the old one, shipping tomorrow, and refund the USD 12 you paid for express postage on the first order. You do not need to wait for the faulty pair to arrive back.

If the replacement has any problem at all, reply to this email and I will handle it myself.

With apologies,
Tomas
Harbor Audio support
` },
  { path: 'Harbor Audio/Newsletter - Tide is here.md', lobe: 'language', neutral: true, text: `---
tags: [tide, harbor-audio]
---
# Newsletter - Tide is here

Subject line options: (A) Tide is here, (B) The long way home starts today, (C) 38 hours. One pair.

Preview text: meet the headphones we spent two years tuning.

Body outline:
- Ada's letter on why we made Tide (120 words)
- Three product shots with one line each
- A 6-second clip of the launch film
- Offer: free travel case for the first 1,000 orders
- Footer: 30-day returns and the free cushion swap

Send time: 2026-04-21, 10:00, to 14,800 subscribers. Test B against A on a 20% sample. Source copy: [[Tide launch announcement]].
` },
  { path: 'Drafts/Harbor Audio brand voice.md', lobe: 'language', neutral: false, text: `---
type: draft
---
# Harbor Audio brand voice

We sound like a friend who happens to know a lot about sound: warm, plain, a little dry.

## Say
- Short sentences and concrete numbers: 38 hours, 262 g.
- Verbs from the sea, sparingly: steady, drift, anchor.

## Avoid
- Superlatives such as "ultimate" or "best ever"
- Technical jargon without a human translation
- Exclamation marks, with one exception per campaign

Sample line: "Quiet is not the absence of noise. It is the room to hear what you chose." The look that goes with this voice is described in the [[Harbor Audio design system overview]].
` },
  { path: 'Notes/Slow mornings - essay draft.md', lobe: 'language', neutral: true, text: `# Slow mornings - essay draft

For three months I have started the day without a screen. The first hour belongs to coffee, a notebook and a window. Nothing about it is productive, which is exactly the point.

At first the quiet felt wasteful. By week three I noticed I made fewer errors in the afternoon and stopped checking my phone at red lights. The habit formed around one cue: the kettle.

Draft problem: the middle section lists too many benefits. Cut to two. The ending needs a concrete scene, maybe the morning in January when it snowed and I forgot to open my laptop until ten.

Word count: 1,150 of 1,500. Send to the weekend paper by 2026-04-05.
` },
  { path: 'Writing/Script - Tide launch film voiceover.md', lobe: 'language', neutral: false, text: `---
type: script
---
# Script - Tide launch film voiceover

Length: 45 seconds. Voice: Ada, recorded at the sound lab, warm and close to the microphone.

00:00 Every day has a long way home.
00:06 Sometimes it is a train. Sometimes a walk. Sometimes just the loudest street in town.
00:15 We made something for that stretch.
00:22 Tide. Thirty-eight hours of battery. Memory foam that keeps its shape. Sound that stays honest.
00:36 The long way home, made better.
00:42 Tide. From Harbor Audio. Order today.

Picture cues are in the [[Tide launch film storyboard]]. Leave one second of silence before the final line.
` },

  // ---------------------------------------------------------------- hippocampus
  { path: 'Journal/Journal 2026-02-11.md', lobe: 'hippocampus', neutral: false, text: `---
type: journal
tags: [ada]
created: 2026-02-11
---
# Journal 2026-02-11

Wednesday. Slept badly, up at 06:40.

Morning: two hours of uninterrupted work on the Tide page and the headline finally became something I can live with. Lunch with Odette, who asked what I am avoiding. Honest answer: the Northwind pricing call.

Afternoon: three meetings, one of which should have been an email. Sent the Harbor Audio invoice to the lab with the [[Invoice template]] after twenty minutes of hunting for the right version.

Evening: walked the long way home. Mood 7 of 10, energy 6. Tomorrow finish the hiring notes, then write the [[Weekly review 2026-02-13]] on Friday.
` },
  { path: 'Journal/Journal 2026-03-02.md', lobe: 'hippocampus', neutral: false, text: `---
type: journal
tags: [ada]
created: 2026-03-02
---
# Journal 2026-03-02

Monday. Up at 06:15, ran 5 km before sunrise.

Northwind standup went long because the benchmark numbers surprised everyone in a good way. Priya showed the p95 solve time falling to 18 seconds. Rafael is nervous about the legacy price rise; I told him we will decide this week.

Harbor Audio: Jonas sent the ear-cushion graphs. Memory foam looks like the answer.

Mood 8, energy 7. Gratitude: the quiet half hour with tea. Worry: I said yes to three things today and they all need Thursday. Review on Friday: [[Weekly review 2026-03-06]].
` },
  { path: 'Notes/Weekly review 2026-03-06.md', lobe: 'hippocampus', neutral: true, text: `---
tags: [ada, friday]
---
# Weekly review 2026-03-06

## Wins
- Pricing decision closed (12% legacy rise from 1 July)
- Tide firmware freeze date confirmed
- Two mornings protected from meetings

## Misses
- Skipped the reading hour three days in a row
- Did not answer the photographer's email

## Numbers
Focus mornings: 2 of 3. Hours in meetings: 14. Sleep average: 6 h 50 min.

## Next week
Hire sync on Wednesday, press email draft on Thursday, finish the book. The working notes are in [[Journal 2026-03-02]] and the quarter's targets in [[Goals for spring 2026]].
` },
  { path: 'Inbox/Weekly review 2026-02-13.md', lobe: 'hippocampus', neutral: true, text: `# Weekly review 2026-02-13

Went well: first full draft of the Tide launch timeline, a calm one-to-one with Milan, three workouts.

Went badly: Wednesday afternoon vanished into email, the Northwind pricing decision is still undecided, and I slept under seven hours four nights.

Metrics this week: 11 hours in meetings, 6 focus hours, 2 evenings working late, mood average 6.5.

Lesson: when a decision keeps coming back, schedule it with a deadline instead of hoping it resolves itself.

Next week: put a 45-minute decision slot on Tuesday and send the invoice that has been sitting since the weekend. More detail from midweek is in [[Journal 2026-02-11]].
` },
  { path: 'Notes/Wochenrückblick KW 11.md', lobe: 'hippocampus', neutral: true, text: `# Wochenrückblick KW 11

Montag bis Freitag, 9. bis 13. März 2026.

## Was gut lief
Der Benchmark für den neuen Solver war überzeugend, und das Treffen mit Milan über die Einarbeitung neuer Kunden hat Klarheit gebracht. Ich habe drei Morgen ohne Termine geschafft.

## Was nicht
Zu viele Abende am Laptop, zu wenig Schlaf (Durchschnitt 6 Stunden 20). Die E-Mail an die Fotografin ist immer noch offen.

## Zahlen
Fokusstunden: 9. Besprechungen: 13 Stunden. Stimmung im Schnitt: 7 von 10.

## Nächste Woche
Pressemail für Tide fertigstellen, Spaziergang am Mittwoch, Telefonat mit Odette.
` },
  { path: 'Meetings/2026-03-04 Pricing sync.md', lobe: 'hippocampus', neutral: false, text: `---
type: meeting
tags: [northwind, pricing]
created: 2026-03-04
---
# 2026-03-04 Pricing sync

Attendees: Ada, Rafael, Noor, Milan
Time: 10:00 to 10:50

## Agenda
1. Legacy price rise: 12% or 20%
2. Grandfathering window
3. Page layout for the pricing page

## Notes
Rafael showed the cancellation model: 20% loses 7 accounts, 12% loses 2. Noor wants a 12-month price lock for customers who switch early. Milan warns that Dockside Freight will push back.

## Action items
- Rafael: final numbers by Friday
- Noor: draft customer email
- Ada: record the outcome in [[Q3 pricing decision]]
` },
  { path: 'Northwind/Standup 2026-03-04.md', lobe: 'hippocampus', neutral: true, text: `# Standup 2026-03-04

Present: Priya, Henrik, Milan, Rafael (remote).

Yesterday: Henrik finished the CSV importer fix for regional address formats. Priya ran the first full benchmark on the reference set.
Today: Priya will tune time-window penalties. Henrik starts the rate-limit split. Milan has two kickoff calls.
Blockers: the staging solver restarts overnight and loses its cache; Henrik to look at memory limits.

Numbers: median solve 9.4 s, 2 timeouts out of 500. Next standup is Thursday because of the pricing sync. Design questions about workers go to [[Route solver architecture]].
` },
  { path: 'Meetings/2026-02-24 Onboarding retro.md', lobe: 'hippocampus', neutral: false, text: `---
type: meeting
tags: [northwind, onboarding]
created: 2026-02-24
---
# 2026-02-24 Onboarding retro

Attendees: Milan, Henrik, Noor, Ada (first 20 minutes)
Agenda: what slowed the last six customer launches.

## Findings
- Four of six waited more than a week for depot data
- Vehicle lists arrived as photographs of spreadsheets twice
- Nobody owned the 14-day check-in

## Decisions
Run the importer ourselves, add a named owner on both sides, and start the clock at signature, not at kickoff.

## Action items
- Milan: rewrite the [[Onboarding checklist for new warehouses]] by 2026-03-06
- Henrik: importer estimate
- Ada: unrelated, asked Jonas for the numbers in [[Tide ear-cushion fatigue test]] before Friday
` },
  { path: 'Harbor Audio/Tide launch war room 2026-04-14.md', lobe: 'hippocampus', neutral: true, text: `# Tide launch war room 2026-04-14

Go or no-go meeting, 09:00 to 10:15. Present: Ada, Tomas, Jonas, Lena, Rafael.

Status by area:
- Stock: 3,200 retail units in the warehouse, 1,100 preorders packed. Green.
- Firmware 1.4.2: one pairing bug left, fix due 15 April. Amber.
- Support macros: ready. Green.
- Launch film: four cuts approved. Green.

Decision: go, with a rule that if the pairing bug is not fixed by 18:00 on 15 April we delay preorders by 48 hours. Rafael will hold paid ads until then.

Log of changes after the call: press email moved to 08:30. Reference: [[Tide launch plan]].
` },
  { path: 'Meetings/Brand sync 2026-01-29.md', lobe: 'hippocampus', neutral: false, text: `---
type: meeting
---
# Brand sync 2026-01-29

Attendees: Ada, Lena, Jonas
Duration: 45 minutes

## Agenda
- Harbor Audio wordmark: two options
- Packaging colour for Tide
- Chime for the app launch screen

## Discussion
Lena prefers the lowercase wordmark; Ada wants the heavier weight. The deep blue looks black on cheap monitors, so we will test on three screens.

## Actions
- Lena: export both wordmarks at 3 sizes by 2 February
- Jonas: send three chime options
- Ada: publish the decision in the [[Harbor Audio design system overview]]
` },
  { path: 'Notes/Interview debrief - Katarina 2026-03-09.md', lobe: 'hippocampus', neutral: true, text: `---
tags: [northwind, hiring]
---
# Interview debrief - Katarina 2026-03-09

Candidate for the support engineer role. Panel: Henrik, Milan, Priya. Interview ran 60 minutes.

Scores (1 to 5): troubleshooting 4, communication 5, product sense 3, calm under pressure 4.

Highlights: she reproduced our test bug in under ten minutes and explained it to a pretend customer without jargon. Weaker on routing concepts, but said she had never worked in logistics.

Next steps: work-sample task due 2026-03-13; references call on 2026-03-16. Decision at the hiring sync on 2026-03-18. Role background: [[Hire a second support engineer]].
` },
  { path: 'Inbox/Support log 2026-03-12.md', lobe: 'hippocampus', neutral: true, text: `---
tags: [harbor-audio, support]
---
# Support log 2026-03-12

08:40 Ticket 3190, Skiff left earcup rattle, replacement approved.
09:15 Order status spike: carrier scan delay in the northern region, 23 tickets in one hour.
10:30 Macro "carrier delay" created and sent to all 23; backlog cleared by 11:45.
13:05 Customer asked about Tide preorders, told the date is 7 April.
15:20 Refund of USD 189 issued for ticket 3201.
16:45 Pairing complaint on firmware 1.3 for Skiff; asked for logs.

Total tickets today: 41. First reply median: 3.8 hours. Weekly pattern in [[Support ticket volume Feb 2026]].
` },
  { path: 'Journal/Reading log Q1 2026.md', lobe: 'hippocampus', neutral: false, text: `---
type: log
---
# Reading log Q1 2026

- 2026-01-04 to 01-24: The Slow Lever (finished, 280 pages), 4 of 5
- 2026-01-25 to 02-15: The Salt Orchard, a novel (finished), 5 of 5
- 2026-02-16 to 03-08: A Field Guide to Attention (finished), 4 of 5
- 2026-03-09 onward: Spaced and Found (page 96 of 240)

Pages per week: 160 in January, 190 in February.

Notes: reading before email works; reading after 21:00 does not. A summary is written for each finished book, for example [[The Slow Lever - summary]].
` },
  { path: 'Meetings/2026-03-18 Hiring sync.md', lobe: 'hippocampus', neutral: false, text: `---
type: meeting
created: 2026-03-18
---
# 2026-03-18 Hiring sync

Attendees: Milan, Henrik, Priya, Ada
Agenda: support engineer shortlist, backend role scope, budget.

## Discussion
Three finalists for support. Katarina leads on communication and Oskar on technical depth. The backend role could start in May if the solver roadmap holds.

## Decisions
Make an offer to Katarina at the top of the band and keep Oskar warm for the associate role.

## Action items
- Milan: send the offer by 2026-03-20, see [[Hire a second support engineer]]
- Henrik: write the take-home for the backend role
- Ada: confirm the budget in [[Q2 hiring plan]]
` },

  // ---------------------------------------------------------------- limbic
  { path: 'People/Milan - head of customer success.md', lobe: 'limbic', neutral: false, text: `---
type: person
---
# Milan - head of customer success

Joined Northwind in 2023 and leads a team of four. Calm, direct, remembers every customer's depot layout. Prefers a phone call over a long message and dislikes surprises on Friday afternoons.

## Working with Milan
- Needs bad news early; give him the draft, not the polished version.
- Cares about onboarding speed more than feature count.
- Birthday 14 August; coffee with oat milk.

## Current focus
The onboarding revamp and keeping Dockside Freight happy. Team and responsibilities: [[Northwind team - who owns what]].
` },
  { path: 'People/Priya - solver lead.md', lobe: 'limbic', neutral: false, text: `---
type: person
---
# Priya - solver lead

Leads the routing engine team of five. Background in operations research, writes the clearest design notes in the company. Joined Northwind in 2022 after a decade in warehouse planning.

## What she values
Evidence before opinions, small experiments, quiet mornings. Dislikes meetings without an agenda.

## How to work with her
Send questions in writing the day before. She answers in detail within 24 hours. Praise her team's work publicly; she will deflect, but it matters.

Current focus: the v2 solver rollout, see [[Route solver architecture]]. Ownership map: [[Northwind team - who owns what]].
` },
  { path: 'Customers/Dockside Freight.md', lobe: 'limbic', neutral: false, text: `---
type: customer
---
# Dockside Freight

Regional freight handler with three depots and 60 vehicles. On the Growth plan since 2025-06, legacy price USD 1,380 a month. Main contact: Marta, operations director; secondary: Yusuf in IT.

## History
- Onboarded in 24 days, slower than average because of a depot data clean-up
- Praised the time-window feature in October
- Raised two escalations about timeouts in January

## Preferences
Marta wants a monthly call and hates PDF reports. Yusuf only answers email after 14:00.

Renewal: 2026-09-01. Their launch checklist: [[Onboarding checklist for new warehouses]]. Open worries: [[Dockside Freight churn risk]].
` },
  { path: 'Customers/Kestrel Cold Storage.md', lobe: 'limbic', neutral: false, text: `---
type: customer
---
# Kestrel Cold Storage

Cold-chain operator with five depots and 90 vehicles, on the Growth plan since 2025-11. Sponsor: Imogen, head of logistics; day-to-day contact: Bram, dispatcher lead.

## What they care about
Door-open time limits, temperature logs and priority solves in the morning peak between 04:00 and 07:00.

## Relationship notes
- Happy with the March benchmark results
- Asked for a Scale quote with priority queues
- Imogen likes short voice notes more than emails

Opportunity: upgrade to Scale for USD 3,900 a month. Roadmap items they want: [[Routing engine v2 roadmap]]. Plan comparison: [[Plan tiers and limits]].
` },
  { path: 'Northwind/Dockside Freight churn risk.md', lobe: 'limbic', neutral: false, text: `---
brain_region: Amygdala (threat detection)
created: 2026-03-10
---
# Dockside Freight churn risk

Warning signs since January:
- Two escalations about solver timeouts, answered in 4 and 9 hours
- Marta skipped the last quarterly call
- Milan saw a competitor demo on their calendar

Threat level: high. The account is worth USD 16,600 a year and is a reference customer for cold storage prospects.

## Mitigation
Milan calls Marta this week, Priya shares the benchmark results, and we offer a price lock if they renew early. If they leave we lose one reference and about 2% of MRR. Profile and history: [[Dockside Freight]].
` },
  { path: 'Personas/Commuter Cleo.md', lobe: 'limbic', neutral: false, text: `---
type: persona
---
# Commuter Cleo

Primary persona for Tide. 34, project coordinator, a 55-minute train commute each way, lives in a small flat with thin walls.

## Needs
- Comfort for two hours at a time, hot carriages included
- A battery that survives a week without charging
- Clear voices; she listens to audiobooks and podcasts as much as music

## Frustrations
Earbuds that fall out, cases that never fit a bag, overpriced accessories.

## Quote
"I just want it to be quiet and not hurt after an hour."

She tracks her monthly costs closely, much like the [[Subscriptions and renewals 2026]] sheet. Launch angle: [[Tide launch plan]].
` },
  { path: 'Notes/Persona - warehouse shift lead.md', lobe: 'limbic', neutral: true, text: `---
tags: [northwind, onboarding]
---
# Persona - warehouse shift lead

Name: Dario, 41, shift lead at a mid-size distribution centre. Manages 12 drivers and the morning dispatch board.

## Goals
Get vans out by 06:30, avoid phone calls from drivers stuck at gates, show his manager fewer late deliveries.

## Fears
A tool that needs training sessions; an update that changes the screen the night before peak.

## What would delight him
A route he can print, a map that matches the yard he knows, and a number to call that answers in two rings.

Implication: first-week screens must be calm and printable, see [[Onboarding revamp plan]].
` },
  { path: 'Harbor Audio/Jonas at the sound lab.md', lobe: 'limbic', neutral: true, text: `# Jonas at the sound lab

Acoustic engineer who runs a small lab by the harbour and has tested every Harbor Audio prototype since 2024. Contractor, invoices monthly, USD 95 an hour.

## Background
Trained as a luthier before moving to acoustics. Hears a 2 dB dip by ear and then proves it with measurements. Loves old reggae records and bad puns.

## Working style
Reachable on weekday afternoons, slow to answer messages on Mondays. Brings graphs, never opinions alone.

Recent work: tuned the Tide curve and composed three candidate chimes, see [[Brand sound - the Harbor Audio chime]].
` },
  { path: 'Inbox/Lena - freelance photographer.md', lobe: 'limbic', neutral: true, text: `# Lena - freelance photographer

Product and lifestyle photographer based near the docks; shot the Skiff catalogue in 2025. Day rate USD 650, usually available on two weeks' notice.

## Style
Natural light, muted colour, real commuters instead of models. Dislikes retouching skin, happy to retouch metal.

## Contact notes
Prefers messages in the morning and replies fast to a phone call. Her studio has a good espresso machine. Dog: Pepper, a black Labrador, often present on shoots.

Relationship: friendly, reliable, occasionally late with invoices. Ask about her sister's wedding in May.
` },
  { path: 'Notes/Northwind team - who owns what.md', lobe: 'limbic', neutral: true, text: `---
tags: [northwind, team]
---
# Northwind team - who owns what

Twelve people in March 2026.
- Ada: co-founder, product and design direction
- Milan: customer success, a team of four
- Priya: solver and routing engine, a team of five that includes Henrik on the importer and API
- Rafael: finance and operations
- Noor: sales and partnerships

Gaps: a second support engineer, a backend hire, and no clear owner for the help centre. Culture notes: Thursday lunch is shared, and Fridays have no internal meetings after 14:00.

For the bigger picture see [[Northwind/Overview]]; Milan's profile is [[Milan - head of customer success]].
` },
  { path: 'People/Ada.md', lobe: 'limbic', neutral: false, text: `---
type: person
---
# Ada

Founder and designer. Co-founded Northwind, the logistics software company, and started Harbor Audio, the headphone brand. Splits the week: Northwind from Monday to Wednesday morning, Harbor Audio in the afternoons and on Thursdays.

## Strengths and traps
Excellent eye for detail and for the one sentence that matters. Tends to say yes to everything on Mondays; protect her focus mornings.

## Relationships
Mentor: Odette. Closest collaborators: Milan at Northwind, Jonas and Lena at Harbor Audio.

## Notes to self
Ask for help earlier. Everything about the second company lives in [[Harbor Audio/Overview]].
` },
  { path: 'Inbox/Notas sobre Almacenes Sendero.md', lobe: 'limbic', neutral: true, text: `# Notas sobre Almacenes Sendero

Cliente nuevo desde el 2 de marzo de 2026, plan Growth, cuatro almacenes y 35 vehículos. Contacto principal: Carmen, directora de operaciones; segundo contacto: Joaquín, jefe de tráfico.

## Lo que hay que recordar
- Carmen prefiere llamadas cortas por la mañana y no contesta mensajes después de las 18:00.
- Joaquín quiere ver el mapa de las zonas antes de aprobar nada.
- Hablan poco inglés, así que toda la documentación debe ir en español.

## Relación
Entusiasmo alto, pero temen perder tiempo con la migración. Prometimos una llamada de seguimiento cada dos semanas hasta el primer mes completo.
` },
  { path: 'Notes/Odette - my mentor.md', lobe: 'limbic', neutral: true, text: `---
tags: [ada]
---
# Odette - my mentor

Odette ran a small hardware company for twenty years before moving into advising. We meet on the first Tuesday of each month, 08:00, same café.

## Why it works
She asks one question and then waits. She has seen every version of the problems I think are unique. She never tells me what to do, only what she would watch for.

## Recent conversations
- January: how to say no to good ideas
- February: what to ask Rafael about cash
- March: whether to hire for strength or for fit

I bring a one-page agenda and send a thank-you note afterwards. Next meeting 2026-04-07; I will bring my [[Weekly review 2026-03-06]].
` },
  { path: 'Harbor Audio/Support team roster.md', lobe: 'limbic', neutral: true, text: `# Support team roster

Harbor Audio support, March 2026:
- Tomas: support lead, handles escalations and refunds above USD 150
- Sunniva: weekday agent, 08:00 to 16:00, fluent in German and English
- Ibrahim: weekend and evening agent, part-time, 20 hours

Strengths: Tomas calms angry customers, Sunniva writes clear macros, Ibrahim spots patterns in tickets.

Coverage gap: Sunday mornings. Plan for launch week: one extra contractor for 10 days. New agents learn the [[Handling a Tide return]] playbook first and the rules in [[Returns window decision]] second.
` },

  // ---------------------------------------------------------------- visual
  { path: 'Design/Harbor Audio colour palette.md', lobe: 'visual', neutral: false, text: `---
type: design
tags: [harbor-audio, colour]
---
# Harbor Audio colour palette

| Name | Hex | Use |
|---|---|---|
| Deep Harbour | #0B2A3C | Backgrounds, packaging |
| Foam | #F2EFE6 | Page background, cards |
| Buoy Orange | #F26B3A | Calls to action, single accent |
| Kelp | #3F7D6B | Success states, secondary charts |
| Fog | #C9D3D6 | Borders and disabled states |

Rules: orange never touches kelp, text on Deep Harbour is Foam only, and the accent stays below 10% of any layout. The contrast of Foam on Deep Harbour is 12.4 to 1. Part of the [[Harbor Audio design system overview]].
` },
  { path: 'Design/Harbor Audio design system overview.md', lobe: 'visual', neutral: false, text: `---
type: design
---
# Harbor Audio design system overview

The system exists so a new page can be built in an hour without asking Ada.

## Layers
1. Foundations: colour ([[Harbor Audio colour palette]]), type ([[Typography scale]]), spacing in multiples of 8 px
2. Components: buttons, cards, product tiles, announcement bar
3. Patterns: product page, checkout, support article

## Principles
Calm, generous whitespace, one accent per screen, photography of real people. Components live in a shared file and tokens are exported weekly.

Status: 18 of 24 components documented; owner Ada, with Lena reviewing the photography rules.
` },
  { path: 'Design/Typography scale.md', lobe: 'visual', neutral: false, text: `---
type: design
---
# Typography scale

Base size 16 px with a 1.25 ratio.

| Level | Size | Line height | Weight |
|---|---|---|---|
| Display | 49 px | 56 px | 700 |
| H1 | 39 px | 48 px | 700 |
| H2 | 31 px | 40 px | 600 |
| H3 | 25 px | 32 px | 600 |
| Body | 16 px | 26 px | 400 |
| Caption | 13 px | 20 px | 400 |

Headlines use the rounded serif chosen in January; body copy uses a humanist sans. Never set more than 70 characters per line. Overview: [[Harbor Audio design system overview]].
` },
  { path: 'Media/Tide launch film storyboard.md', lobe: 'visual', neutral: false, text: `---
type: storyboard
tags: [tide, launch]
---
# Tide launch film storyboard

45-second master in 16:9, with 9:16 and 1:1 cutdowns.

1. 0:00-0:06 Dawn platform, grey crowd, a hand reaches into a coat pocket. Hard city sound, low.
2. 0:06-0:15 Close on the headphones sliding on; the sound drops to a soft hum.
3. 0:15-0:22 Slow dolly along the train window; the city turns gold.
4. 0:22-0:36 Product macro shots: foam cushion, hinge, battery light.
5. 0:36-0:42 Cleo smiles at a doorstep and puts the headphones in her bag.
6. 0:42-0:45 End card in Deep Harbour blue with the wordmark.

Shot details: [[Tide launch film shot list]]. Overall schedule: [[Tide launch plan]].
` },
  { path: 'Media/Tide launch film shot list.md', lobe: 'visual', neutral: false, text: `---
type: shot-list
---
# Tide launch film shot list

Shoot days: 2026-03-24 and 2026-03-25. Locations: a regional train and a platform near the docks. Crew of six.

| Shot | Lens | Notes |
|---|---|---|
| 1A Platform wide | 24 mm | Dawn light, 05:50 call |
| 2B Headphones on | 85 mm | Use the Sandbar colour |
| 3C Window dolly | 35 mm | Rig on the carriage rail |
| 4D Macro foam | 100 mm macro | Two takes, slow rack focus |
| 5E Doorstep | 50 mm | Natural light only |

Spare time: 40 minutes for weather. Every frame maps back to the [[Tide launch film storyboard]].
` },
  { path: 'Harbor Audio/Tide packaging mockup.md', lobe: 'visual', neutral: true, text: `# Tide packaging mockup

Box mockup v4, approved to print on 2026-03-27.

Outer sleeve: Deep Harbour blue with a single foil line of the wave mark. The inner box opens like a book and the headphones sit in a moulded tray the colour of foam. A pull ribbon lifts the case out without scratching. Size 210 x 190 x 85 mm, 320 g.

Print notes: matte laminate, orange foil for the logo only, soy-based inks. The back panel shows three icons: battery, foam, wireless, set at 12 mm. Colours must match the [[Harbor Audio colour palette]].
` },
  { path: 'Notes/Route map dashboard mockup.md', lobe: 'visual', neutral: true, text: `---
tags: [northwind, dispatch]
---
# Route map dashboard mockup

Screen for dispatchers in the Northwind web app, wireframe version 3.

Left: list of routes, each with a coloured stripe per driver and lateness shown as a small clock. Centre: map with zones shaded softly; selecting a route highlights its stops in order and shows travel time in the label. Right: details drawer with driver name, vehicle and the next three stops.

Interaction notes: drag a stop to another route and the numbers update in under a second; late stops pulse once, never continuously. Dark mode keeps the stripes but dims the map. Zone shapes come from the [[Warehouse zone map schema]]. Open question: amber or orange for the clock icon?
` },
  { path: 'Design/Pricing page layout.md', lobe: 'visual', neutral: false, text: `---
type: design
tags: [northwind, pricing]
---
# Pricing page layout

Three columns on desktop, stacked cards on mobile.

- Growth is the middle card with a "Most teams choose this" tag and a slightly larger shadow.
- Prices appear with a monthly and annual toggle; annual saves two months.
- Under each plan: three headline limits only (warehouses, routes, support), with the full table behind a "Compare in detail" link.
- Footer band: "Need more than 250,000 routes? Talk to Noor."

Style: Northwind teal for the selected plan, grey for the others, no gradients. Tooltips explain what a route is. The numbers shown come from [[Plan tiers and limits]]. Five-second test with 8 people on 2026-04-02.
` },
  { path: 'Inbox/Brand sound - the Harbor Audio chime.md', lobe: 'visual', neutral: true, text: `# Brand sound - the Harbor Audio chime

Three candidates from Jonas, each under 2 seconds, played when the app opens or the headphones power on.

1. Buoy: a single soft bell at 523 Hz with a long decay. Friendly, a bit nautical.
2. Tide pool: two rising notes, glassy, like drops. Most modern.
3. Low horn: a quiet foghorn fifth. Memorable but could startle at night.

Listening tests on three speakers and two headphones: Tide pool won 7 of 11 listeners, Buoy was the favourite among the over-40s. The final mix needs a peak 6 dB lower than the draft. It should sit comfortably next to the interface style in the [[Harbor Audio design system overview]].
` },
  { path: 'Harbor Audio/Moodboard - harbour at dusk.md', lobe: 'visual', neutral: true, text: `---
tags: [harbor-audio, spring]
---
# Moodboard - harbour at dusk

Reference set for the spring campaign, 24 images, collected 2026-02-12.

Colours read from the images: blue-grey water, warm window light, small touches of orange from buoys and coats. Textures: wet rope, brushed steel, worn wood. Faces: mostly turned away, shoulders relaxed, no posed smiles.

Composition rules we extracted: generous empty sky, horizon low in the frame, a single warm light as the focal point. Avoid stock-photo handshakes, neon and anything with lens flare.

The closest match to our swatches is the second row; exact values are in the [[Harbor Audio colour palette]]. Share the board with Lena before the shoot.
` },
  { path: 'Notes/Onboarding screen sketches.md', lobe: 'visual', neutral: true, text: `# Onboarding screen sketches

Five screens for the first-run flow in the Northwind app, hand-drawn and then traced.

1. Welcome: a depot illustration and one button, "Add your first depot".
2. Upload: drop a file and see rows validated live with friendly error messages.
3. Vehicles: pick from presets (van, rigid, refrigerated) or copy from a spreadsheet.
4. Review: a map with zones drawn; confirm or adjust.
5. First route: a big green button, "Plan today's routes".

Progress shows as a four-dot bar at the top. No tutorial pop-ups; hints appear inline in lighter grey text. Sketch scans sit in the folder next to this note. The flow supports the goals in the [[Onboarding revamp plan]].
` },
  { path: 'Harbor Audio/App icon set.md', lobe: 'visual', neutral: true, text: `# App icon set

Icons for the Harbor Audio companion app, 24 px grid, 2 px stroke, rounded caps.

Set of 18: battery, wireless pairing (a simple radio wave glyph), equaliser, ear-cushion wear, firmware update, noise mode, find my headphones, volume, case, share, settings, help and six states for connection status.

Rules: single weight, no fills except the selected tab, corner radius 3 px on enclosed shapes. Each icon is exported in Foam and Deep Harbour variants. The launcher icon is a white wave on a deep blue tile with an orange dot, tested at 29, 40, 60 and 1024 px.

Review status: 14 of 18 finished; help, share, case and connection error remain.
` },
  { path: 'Inbox/Product page hero image directions.md', lobe: 'visual', neutral: true, text: `# Product page hero image directions

Goal: a hero image that reads as calm in under a second.

Option A: Tide on a wooden table beside a window, steam from a cup, soft morning light. Option B: a commuter's profile on a train, the headphones in sharp focus, background blurred to blue. Option C: a flat lay with the case, cable and cushions in a grid.

Direction: choose B for the main hero and A for the second block. Crop for 16:9 and 4:5. Keep the left third of the frame clear for the headline. Keep the orange accent in the call to action, not in the picture. Shoot with an 85 mm lens at f/2, ISO 200, daylight.

Ask Lena whether the train can be booked on a weekday morning; deadline 2026-03-20.
` },
  { path: 'Design/Return label and insert layout.md', lobe: 'visual', neutral: false, text: `---
type: design
---
# Return label and insert layout

Two printed pieces go in every Tide box.

## Return label
100 x 150 mm, black on white, QR code top left (28 mm), return address in 10 pt and a big return ID in 24 pt. A perforated line lets the customer keep the receipt strip.

## Insert card
A5, folded once. Front: a friendly illustration of the box being repacked in three steps. Inside: the 30-day window and the free cushion swap. Back: Tomas's team contact and opening hours.

Colour: Deep Harbour on Foam, with one orange line for the key deadline. Cost: USD 0.31 per set at 10,000 copies. The rules printed here come from [[Returns window decision]].
` },

  // ---------------------------------------------------------------- cerebellum
  { path: 'Playbooks/Tide launch checklist.md', lobe: 'cerebellum', neutral: false, text: `# Tide launch checklist

Before the launch on 21 April 2026, confirm each item and tick it off in order.

1. Firmware 1.4.2 flashed on all 3,200 retail units.
2. Press email scheduled for 08:00 on 2026-04-21.
3. Product page copy approved by Ada.
4. Returns labels printed for the first 300 orders.
5. Support macros loaded and tested by Tomas.
6. Launch film uploaded in four cuts.

Owner: Ada. Backup: Tomas. Full plan: [[Tide launch plan]].
` },
  { path: 'Inbox/Tide launch checklist copy.md', lobe: 'cerebellum', neutral: true, text: `# Tide launch checklist copy

Ahead of the launch on 21 April 2026, confirm each item and tick it off in order.

1. Firmware 1.4.2 flashed on all 3,000 retail units.
2. Press email scheduled for 08:00 on 2026-04-21.
3. Product page copy approved by Ada.
4. Returns labels printed for the first 300 orders.
5. Support macros loaded and tested by Tomas.
6. Launch film uploaded in four cuts.

Owner: Ada. Backup: Tomas. Full plan: [[Tide launch plan]].
` },
  { path: 'Playbooks/Onboarding checklist for new warehouses.md', lobe: 'cerebellum', neutral: false, text: `---
type: playbook
tags: [northwind, onboarding]
created: 2026-03-06
---
# Onboarding checklist for new warehouses

Use for every Growth and Starter customer. Target: first optimised route in 7 days.

## Before the kickoff
- [ ] Contract signed and an owner named on both sides
- [ ] Depot file requested (template in the kickoff mail)
- [ ] Vehicle list and shift hours collected

## Week one
1. Run the kickoff call with the [[Kickoff call template]]
2. Import depot data, fix address errors, draw zones
3. Dry-run three routes with the dispatcher
4. Go live on one depot

## Day 14
Success check: 80% of routes planned inside the tool. Log the result in [[Onboarding time to first route]].
` },
  { path: 'Guides/How to import a depot CSV.md', lobe: 'cerebellum', neutral: false, text: `---
type: guide
tags: [northwind]
---
# How to import a depot CSV

1. Download the template from the app (Settings, Depots, Template).
2. Fill one row per stop or dock: id, name, address, zone, window_start, window_end.
3. Save as UTF-8 with commas as separators and avoid merged cells.
4. Upload on the Depots screen and wait for the validation bar.
5. Fix rows flagged in red: missing postcode, window ends before it starts, zone not found.
6. Press Import; the first run takes about 90 seconds for 5,000 rows.

Tip: keep a copy of the cleaned file because the app does not store the original. Zone names must match exactly, see [[Warehouse zone map schema]]. If more than 5% of rows fail, stop and call customer success.
` },
  { path: 'Notes/How to run a pricing experiment.md', lobe: 'cerebellum', neutral: true, text: `---
tags: [northwind, pricing]
---
# How to run a pricing experiment

1. Write the question as a single sentence: "Does the annual toggle raise annual signups by 10%?"
2. Choose one metric and one guardrail, for example trial-to-paid and refund rate.
3. Split traffic 50/50 by visitor, not by session, and keep it for at least two full weeks.
4. Agree the stopping rule up front: 95% confidence or 4 weeks, whichever comes first.
5. Log the result in one sentence, whatever it says.

Mistakes to avoid: changing two things at once, peeking daily, and calling a result on 20 conversions. For a 4% base rate and a 10% lift you need about 40,000 visitors per arm. First candidate: the new tiers in [[Northwind pricing relaunch]].
` },
  { path: 'Playbooks/Handling a Tide return.md', lobe: 'cerebellum', neutral: false, text: `---
type: playbook
tags: [harbor-audio, returns]
---
# Handling a Tide return

1. Open the ticket and set the reason code (DOA, CMF, SND, BRM, DMG).
2. Check the order date: inside 30 days is a full refund; between 31 and 60 days offer a free cushion swap only.
3. Send the prepaid label and the repacking card.
4. On parcel scan, refund within 5 working days.
5. If the unit looks faulty, send it to Jonas's lab for inspection before restocking.
6. Close with the satisfaction question, scored 1 to 5.

Escalate to Tomas when the refund is above USD 150 or the customer has written twice. The 1 to 5 scoring style is borrowed from the [[Northwind hiring scorecard]]. Rules behind the steps: [[Returns window decision]].
` },
  { path: 'Inbox/How to pair Tide with a phone.md', lobe: 'cerebellum', neutral: true, text: `# How to pair Tide with a phone

1. Hold the power button for 4 seconds until the light flashes blue and white.
2. On the phone, open wireless settings and choose "Tide" from the list.
3. Wait for the two rising tones; the light turns solid blue.
4. To add a second device, hold the button again for 4 seconds.

If Tide does not appear: charge for 15 minutes, hold power and volume-down together for 10 seconds to reset, then retry. Delete old Tide entries on the phone first. The pairing list holds up to 8 devices and the ninth replaces the oldest. For two phones at once, turn on multipoint in the app under Connections. The whole routine takes about 30 seconds when everything works.
` },
  { path: 'Northwind/Runbook - solver timeout.md', lobe: 'cerebellum', neutral: true, text: `# Runbook - solver timeout

Alert: more than 3 timeouts per hour on one depot.

1. Open the queue dashboard and check the job age for that depot.
2. If the oldest job is over 60 seconds, scale workers from 12 to 16 (takes 2 minutes).
3. Look at the stop count of the last request: above 1,500 stops means an oversized plan. Ask the customer to split it.
4. Clear the depot's cache entry; stale zones cause loops.
5. If it persists after 15 minutes, restart the workers one at a time.
6. Write a short incident note and tag Priya.

Escalation: page Priya after 30 minutes and Ada after 90. Background on queues: [[Route solver architecture]].
` },
  { path: 'Guides/Focus blocks.md', lobe: 'cerebellum', neutral: false, text: `---
type: guide
tags: [focus]
---
# Focus blocks

A focus block is a protected 90-minute stretch for one hard task.

## How to run one
1. Pick the single task the night before and write its first step.
2. Phone in another room, notifications off, door closed or headphones on.
3. Set a timer for 90 minutes; if distracted, jot the thought down and return.
4. Afterwards rest for 15 minutes away from screens.

## Rules of thumb
Two blocks a day is the maximum for most people; schedule them before 12:00. Use the closing-sentence habit from [[Attention carryover]] before switching to email. Start with three blocks a week and track completion.
` },
  { path: 'Notes/How to take notes from a book.md', lobe: 'cerebellum', neutral: true, text: `---
tags: [reading, learning]
---
# How to take notes from a book

1. Read a chapter with a pencil only; mark, do not write.
2. Close the book and write three sentences from memory.
3. Check against the marks and correct what you got wrong.
4. Turn one idea into a question you could answer in a month.
5. Write the one-page summary within two days.

A good summary holds the argument in two lines, five ideas with page numbers, one thing to try, one quote and a score out of five. Example output for a habits book: [[The Slow Lever - summary]]. Time cost: about 25 extra minutes per chapter, repaid when you need to recall the idea.
` },
  { path: 'Playbooks/Structured interview loop.md', lobe: 'cerebellum', neutral: false, text: `---
type: playbook
tags: [northwind, hiring]
---
# Structured interview loop

Five steps for every Northwind hire.

1. Screening call, 20 minutes, the same four questions.
2. Work sample due in 4 days, capped at 2 hours of effort.
3. Panel interview of 60 minutes with three interviewers; each scores alone.
4. Reference calls with two people the candidate did not choose.
5. Debrief within 24 hours; scores are revealed together and then discussed.

Rules: nobody interviews without having read the role brief, feedback is written within 2 hours, and the hiring manager decides after the debrief. Score sheet: [[Northwind hiring scorecard]]. Typical time from first call to offer: 17 days.
` },
  { path: 'Notes/How to run a weekly review.md', lobe: 'cerebellum', neutral: true, text: `---
tags: [ada, friday]
---
# How to run a weekly review

Forty minutes, Friday at 15:30, same chair.

1. Empty the inbox of loose notes into proper places (10 minutes).
2. Look at the calendar for the past week and write one win and one miss per day.
3. Count focus hours, meeting hours, sleep average and mood average.
4. Pick one lesson and write it as an instruction to next week's self.
5. Choose the three outcomes for next week and block time for each.

Do not skip it after a bad week; those are the weeks it pays off. Keep the filled review in the same folder every time, named by date. The blank form is the [[Ada weekly review template]].
` },
  { path: 'Notes/Pre-shoot checklist.md', lobe: 'cerebellum', neutral: true, text: `# Pre-shoot checklist

Run through this the evening before every shoot day.

- Batteries charged: 6 camera, 4 audio recorder, 2 light panels
- Cards formatted, spare cards in the pocket
- Shot list printed twice, one for the director and one for the camera
- Call sheet sent to every crew member by 18:00
- Weather forecast checked; backup indoor location confirmed
- Product samples cleaned and counted (three pairs of Tide in each colour)
- Water, snacks and a first-aid kit in the car

Call time: 05:15 for the platform shoot. Shot details are in the [[Tide launch film shot list]].
` },
  { path: 'Guides/Exporting design tokens.md', lobe: 'cerebellum', neutral: false, text: `---
type: guide
---
# Exporting design tokens

Run weekly, or whenever Ada approves a change to colour, type or spacing.

1. Open the master design file and select the Tokens page.
2. Check that every colour name matches the palette and has no copy suffix.
3. Export to JSON; the file is called tokens.json.
4. Run the build script in the web repo; it generates the stylesheet and the app theme.
5. Compare screenshots of the home page before and after; differences above 1% need a look.
6. Post the changelog in the team channel.

If an export fails, the most likely cause is a duplicated token name. Background: [[Harbor Audio design system overview]].
` },
  { path: 'Northwind/Fix for duplicate stops in route exports.md', lobe: 'cerebellum', neutral: false, text: `---
brain_region: Cerebellum (feedback and correction)
created: 2026-03-19
---
# Fix for duplicate stops in route exports

Symptom: customers see the same stop twice in the CSV export, usually after a re-solve.

## Cause
Re-solved routes were appended to the export instead of replacing the old rows, so the export contained both versions.

## Correction
1. Export the route again with the latest job id.
2. Dedupe on stop id, keeping the row with the highest sequence version.
3. Add the check "one row per stop" to the export test.

## Feedback loop
Two customers noticed before we did, so we added an automated check to the nightly job. It compares the stop counts of request and result. Related: [[Route request API]], import side in [[How to import a depot CSV]].
` },

  // ---------------------------------------------------------------- brainstem
  { path: 'Templates/Meeting note template.md', lobe: 'brainstem', neutral: false, text: `---
type: template
---
# Meeting note template

Copy this for every meeting and fill the blanks.

Title: YYYY-MM-DD Topic
Attendees: names
Time: start to end
Purpose: one sentence

## Agenda
1.
2.

## Notes
Key points, numbers, quotes.

## Decisions
One line each, with an owner.

## Action items
- Owner: task, due date

Reminder: the weekly form is separate, see the [[Ada weekly review template]]. Store meetings in the Meetings folder and link decisions to their record.
` },
  { path: 'Templates/Kickoff call template.md', lobe: 'brainstem', neutral: false, text: `---
type: template
---
# Kickoff call template

Agenda for the first 45-minute call with a new Northwind customer.

1. Introductions and roles (5 min)
2. Their goals for the first 30 days (10 min)
3. Walk through the depot data needed (10 min)
4. Vehicle list and shift hours (5 min)
5. Timeline: first route target date (10 min)
6. Questions and next steps (5 min)

Fields to fill during the call: customer name, depot count, number of vehicles, data owner, IT contact, go-live date.

Send the recap email within 2 hours. Master checklist: [[Onboarding checklist for new warehouses]].
` },
  { path: 'Templates/Invoice template.md', lobe: 'brainstem', neutral: false, text: `---
type: template
---
# Invoice template

Invoice number: INV-2026-####
Date: YYYY-MM-DD
Bill to: company name and address
Payment terms: 14 days

| Item | Quantity | Unit price | Total |
|---|---|---|---|
| Description | 1 | 0.00 | 0.00 |

Subtotal, tax rate and total are filled automatically in the sheet. Bank details sit at the bottom: account holder, IBAN placeholder and a reference line with the invoice number. Late fee clause: 1.5% per month after day 14.

Save the PDF under the invoice number and record it in [[Subscriptions and renewals 2026]] if it is a recurring charge.
` },
  { path: 'Admin/Subscriptions and renewals 2026.md', lobe: 'brainstem', neutral: false, text: `---
type: admin
tags: [renewals]
---
# Subscriptions and renewals 2026

| Service | Cost | Renews | Owner |
|---|---|---|---|
| Notes library storage | USD 96 a year | 2026-08-12 | Ada |
| Design file hosting | USD 15 a month | 1st of month | Ada |
| Team chat | USD 8 per person | 2026-06-01 | Rafael |
| Accounting software | USD 45 a month | 15th of month | Rafael |
| Domains and certificates | USD 140 a year | 2026-11-03 | Henrik |

Rule: set a calendar alert 14 days before every renewal. Cancel the unused video editor trial before 2026-04-09. Details on domains and licences are in [[Domain and licence renewals]].
` },
  { path: 'Admin/Workspace settings overview.md', lobe: 'brainstem', neutral: false, text: `---
type: settings
---
# Workspace settings overview

Current configuration of the notes workspace, reviewed 2026-03-01.

- Default folder for new notes: Inbox
- Date format: YYYY-MM-DD in every file name
- Daily note: created at 06:00 from a template
- Spellcheck: English and German
- Auto-save every 5 seconds
- Backup: nightly at 02:00 to an external drive, kept 30 days
- Link style: shortest path when unambiguous
- Attachments: stored next to the note, capped at 25 MB

Retention rules are in the [[Data retention policy]]; storage behaviour is explained in [[Workspace sync and storage limits]]. Change settings only on the first Sunday of the month.
` },
  { path: 'Inbox/Weekly chores list.md', lobe: 'brainstem', neutral: true, text: `# Weekly chores list

Monday: empty the inbox folder, water the plants at the office.
Tuesday: back up the phone photos, reply to every message older than two days.
Wednesday: check the invoice sheet, pay anything due within 7 days.
Thursday: clear the downloads folder, update the shared shopping list.
Friday: tidy the desk, charge the camera batteries, send the timesheet to Rafael.

Monthly: on the first Sunday update expired passwords; on the third Friday order printer paper and coffee beans.

Rule: if a chore is skipped twice in a row, either delete it or move it to a day with more space. Total time: about 70 minutes a week. Last audit 2026-03-08, removed two chores that nobody noticed.
` },
  { path: 'Notes/Tag cleanup routine.md', lobe: 'brainstem', neutral: true, text: `---
tags: [workspace, monthly]
---
# Tag cleanup routine

First Sunday of each month, 25 minutes.

1. Open the tag list sorted by count.
2. Merge near-duplicates, for example "pricing" and "prices".
3. Delete tags used once unless they mark a project.
4. Rename anything longer than two words.
5. Write the new count in the settings log.

Target: fewer than 25 tags. Current count (2026-03-01): 61 in use, 38 used only once. A merged tag keeps the oldest spelling. Keep the short rule list in the [[Workspace settings overview]]. Do tags first and folders second.
` },
  { path: 'Northwind/Index of Northwind notes.md', lobe: 'brainstem', neutral: true, text: `# Index of Northwind notes

Start here.

## Company
- [[Northwind/Overview]]

## Plans and pricing
- [[Northwind pricing relaunch]]

## Engineering
- [[Routing engine v2 roadmap]]

## Customers
- [[Onboarding revamp plan]]

Each section lists the note to open first. Newer notes appear at the top of each section. Updated by Ada on the first Sunday of each month; the last pass was on 2026-03-01 and added 14 notes. Notes older than a year live in the archive folder.
` },
  { path: 'Harbor Audio/Harbor Audio index.md', lobe: 'brainstem', neutral: true, text: `---
tags: [harbor-audio]
---
# Harbor Audio index

Entry points to the Harbor Audio notes, newest first.

- [[Harbor Audio/Overview]]: what the company is and where it stands
- [[Tide launch plan]]: schedule, budget and owners
- [[Harbor Audio design system overview]]: colour, type and components
- [[Returns window decision]]: the rules support follows

Folders: Tide (launch assets), Brand (palette and moodboards), Support (logs and playbooks), Press (embargoed drafts). Naming rule: lowercase for folders, sentence case for notes. Last updated 2026-03-08 after the packaging approval.
` },
  { path: 'Inbox/Ada weekly review template.md', lobe: 'brainstem', neutral: true, text: `# Ada weekly review template

Date: YYYY-MM-DD (Friday)

## Wins
-

## Misses
-

## Numbers
Focus hours:
Meeting hours:
Sleep average:
Mood average (1 to 10):

## Lesson
One sentence, written as an instruction.

## Next week
Three outcomes, each with a time block.

Copy, rename with the date and keep the filled version in the same folder. Takes 40 minutes. Simplified on 2026-01-09 when the gratitude section was removed because it felt forced.
` },
  { path: 'Admin/Data retention policy.md', lobe: 'brainstem', neutral: false, text: `---
type: policy
---
# Data retention policy

Applies to the notes library and linked storage.

- Meeting notes: kept 3 years, then archived
- Journals: kept indefinitely, never shared
- Customer notes: kept for the contract term plus 12 months
- Invoices and receipts: kept 7 years
- Chat exports and logs: deleted after 90 days
- Drafts: deleted 30 days after publication unless starred

Personal data about customers may be stored only inside the customer folder and must not appear in titles. Review the policy each January. Every deletion runs from the monthly checklist, see [[Workspace settings overview]].
` },
  { path: 'Notes/Domain and licence renewals.md', lobe: 'brainstem', neutral: true, text: `# Domain and licence renewals

Items that expire in 2026 and who handles them.

- Two domains (company site and shop): renew 2026-11-03, auto-renew on
- Security certificate for the support portal: 2026-07-19, Henrik
- Design font licence: 2026-09-30, USD 380 for 5 seats
- Business insurance: 2026-12-01, the broker sends a quote 30 days before
- Music licence for the launch film: perpetual, paid in March

Calendar alerts are set 21 days before each date. If a payment card changes, update the payment sheet the same day. Recurring charges are listed in [[Subscriptions and renewals 2026]].
` },
  { path: 'Notes/Folder structure index.md', lobe: 'brainstem', neutral: true, text: `# Folder structure index

Map of the library after the March clean-up.

- Inbox: new, unsorted notes (empty it weekly)
- Projects: one note per project with its goal and deadline
- Meetings and Journal: dated entries, never edited later
- People and Customers: profiles and call notes
- Playbooks and Guides: how-tos
- Templates and Admin: blank forms, renewals and policies
- Archive: anything untouched for 12 months

How to use: file by what the note is, not by who asked. If a note could live in two places, pick one and link from the other. Settings and sync rules: [[Workspace settings overview]]; monthly tags: [[Tag cleanup routine]].
` },
  { path: 'Templates/Northwind hiring scorecard.md', lobe: 'brainstem', neutral: false, text: `---
type: template
tags: [northwind, hiring]
---
# Northwind hiring scorecard

Candidate:
Role:
Interviewer:
Date:

Score each line from 1 (weak) to 5 (excellent) and write one sentence of evidence.

| Criterion | Score | Evidence |
|---|---|---|
| Job skills | | |
| Communication | | |
| Problem solving | | |
| Calm under pressure | | |
| Ownership | | |

Overall recommendation: strong yes, yes, no or strong no. Submit before the debrief and do not read other scorecards first. The procedure around it is the [[Structured interview loop]].
` },

  // ---------------------------------------------------------------- cross-cutting (lobe: null)
  { path: 'Northwind/Overview.md', lobe: null, neutral: true, text: `# Overview

Northwind makes routing and dispatch software for warehouses and delivery fleets. Founded in 2021 by Ada and two colleagues; today twelve people and about USD 196,000 of monthly recurring revenue.

## Where we are
- Product: the routing engine, now moving to v2 ([[Routing engine v2 roadmap]])
- Pricing: new plans open on 1 June ([[Northwind pricing relaunch]])
- People: two roles open, ownership in [[Northwind team - who owns what]]
- Customers: 41 legacy accounts and about 100 on the new plans; the biggest risk is Dockside Freight

Quarter goal: onboarding in 7 days. Everything else starts from the index.
` },
  { path: 'Harbor Audio/Overview.md', lobe: null, neutral: true, text: `# Overview

Harbor Audio designs and sells headphones for people who travel. Founded in 2023 by Ada; five people plus contractors. Current line: Skiff (2024, USD 149) and the new Tide (launching 21 April 2026, USD 249).

## State of play
- Launch: schedule, budget and owners in [[Tide launch plan]]
- Brand: palette, type and components in [[Harbor Audio design system overview]]
- Support: about 410 tickets a month, rules in [[Returns window decision]]
- Money: media budget USD 46,000, preorder target 1,800

Quarter goal: ship Tide on time with a return rate under 10%. Biggest open risk: the last firmware pairing bug.
` },
  { path: 'Notes/Northwind Q1 2026 snapshot.md', lobe: null, neutral: true, text: `# Northwind Q1 2026 snapshot

One page for the board call on 2026-04-02.

Numbers: MRR USD 196,000 (forecast for March), net new MRR USD 17,400 for the quarter, gross churn 1.2% a month, 141 paying accounts. See [[MRR and churn Q1 2026]].

People: 12 on the team, two hires open; Priya's solver team delivered the benchmark ahead of schedule. Hiring is tracked in [[Q2 hiring plan]].

Customers: Kestrel wants Scale, Dockside is at risk, Almacenes Sendero started in March.

Product: the v2 solver candidate cuts median solve time by 16%.

Next: pricing relaunch by 1 June, onboarding revamp by the end of June.
` },
  { path: 'Inbox/Founder memo - both companies at a glance.md', lobe: null, neutral: true, text: `# Founder memo - both companies at a glance

From Ada, Sunday 2026-03-15, for my own thinking.

Northwind is steady: revenue is growing, the team is stretched, and every decision this quarter is about speed of onboarding and a fair price. Harbor Audio is bumpy: the launch is the first big bet, and one pairing bug could cost a week.

What I must not lose: two mornings a week for deep work, and the monthly talk with Odette.

Decided this month: pricing, the support hire and the Tide cushion switch. Open: the photography budget and who covers support on launch Sunday.

See the overviews: [[Northwind/Overview]] and [[Harbor Audio/Overview]].
` },
  { path: 'Harbor Audio/Tide one-page summary.md', lobe: null, neutral: true, text: `# Tide one-page summary

Product: wireless closed-back over-ear headphones, USD 249, three colours.

Schedule: launch 21 April 2026, film shot on 24 and 25 March, preorders open 7 April, see [[Tide launch plan]].
Spec: 40 mm drivers, 38 hours of battery, 262 g, memory foam cushions from run two, see [[Tide driver specification]].
People: Ada owns the launch, Tomas support, Jonas the sound and Lena the photography.
Numbers: 3,200 retail units, 1,100 preorders packed, media budget USD 46,000.
Risks: one open pairing bug, cushion wear on run-one units, late printer proofs.
Tagline: "The long way home, made better."
` },
  { path: 'Northwind/Team offsite 2026 - one page.md', lobe: null, neutral: true, text: `# Team offsite 2026 - one page

Two days on 21 and 22 May, a lakeside lodge two hours from the office, twelve people, budget USD 7,800.

Day one: morning review of the numbers (MRR, churn, onboarding days), an afternoon workshop on the pricing relaunch results, dinner with no laptops. Day two: planning for the second half, a hiring debrief and a half-day hike.

People: Priya runs the engineering session, Milan the customer one, Ada closes. New hires join for day two; see [[Q2 hiring plan]].

Open questions: who minds the support inbox, whether to invite Dockside Freight's operations lead for an hour, and how to keep the budget under USD 8,000. Book by 2026-04-10.
` },
  { path: 'Notes/Support and returns - state of play.md', lobe: null, neutral: true, text: `# Support and returns - state of play

March 2026, Harbor Audio.

Volume: 412 tickets in February, median first reply 5.2 hours, target 3 hours by launch ([[Support ticket volume Feb 2026]]).
Rules: 30-day returns plus a free cushion swap ([[Returns window decision]]).
People: Tomas, Sunniva, Ibrahim, plus a launch-week contractor.
Process: reason codes at scan, refunds within 5 working days.
Print: new label and insert card at USD 0.31 a set.
Risks: a pairing bug on firmware 1.3, cushion wear on early units.
Money: refund reserve USD 38,000 for the quarter.
Next: finish the macros and test them on 2026-04-10.
` },
  { path: 'Inbox/My focus and reading system - one page.md', lobe: null, neutral: true, text: `# My focus and reading system - one page

Morning: 08:00 coffee, 25 pages of a book, then a 90-minute block as in [[Focus blocks]]. Email after 11:30.
Learning: a ten-minute card review after lunch, twenty new cards a week.
Notes: a one-page summary within two days of finishing a book, filed like [[The Slow Lever - summary]].
Habits: tiny and boring, with a two-minute floor for each one.
Weekly: Friday review, three outcomes for next week.
Measures: pages per week (160 to 190), focus mornings (2 or 3), cards reviewed (150).
Working: the kettle cue and the phone in another room. Not working: reading late in the evening.
` },
  { path: 'Notes/Kestrel Cold Storage - the whole story.md', lobe: null, neutral: true, text: `# Kestrel Cold Storage - the whole story

2025-09: first call with Imogen after a conference; interested because of door-open limits.
2025-11: signed on Growth at USD 1,450 a month ([[Plan tiers and limits]]). Onboarding took 21 days, with the depot data slowest ([[Onboarding time to first route]]).
2026-01: asked for morning-peak priority solves, which went into the v2 backlog.
2026-03: the benchmark showed an 18-second p95 and Kestrel cut empty miles by 12%.
2026-04: Scale quote sent at USD 3,900.

Shape of the account: a happy customer who may upgrade, a reference for cold-chain prospects and a driver of our solver roadmap. Contact profile: [[Kestrel Cold Storage]]. Next step: renewal talk in June.
` },
]
