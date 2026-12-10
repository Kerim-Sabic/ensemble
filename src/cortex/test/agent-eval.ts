// A second, harder search eval: 40 questions an agent asks in the middle of a task, over the invented library in
// rewire-fixture.ts (Northwind, Harbor Audio, Ada; nothing real). Written from the notes' contents, worded the way
// an agent asks, not with the notes' titles, so a gain here is not an overfit to one real vault's titles.
//
// Types: fact (a value to look up), how (the steps for something), why (a reason or a decision), two (needs two
// notes; each target counts for its share). For 'any' a single target is enough (two notes say the same thing).
import type { EvalQuery } from '../eval'

const q = (id: string, type: string, query: string, targets: string[], mode: 'any' | 'all' = 'any'): EvalQuery => ({ id, type, query, targets, mode })

export const AGENT_EVAL: EvalQuery[] = [
  // ── fact
  q('a01', 'fact', 'How much more will legacy per-seat customers pay from July?', ['Northwind/Q3 pricing decision.md']),
  q('a02', 'fact', 'What is the salary range for the new support hire?', ['Decisions/Hire a second support engineer.md']),
  q('a03', 'fact', 'How much height did the polyurethane cushions lose in the wear simulation?', ['Data/Tide ear-cushion fatigue test.md', 'Decisions/Switch Tide ear cushions to memory foam.md']),
  q('a04', 'fact', 'Within how many working days must a refund reach the customer after the parcel is scanned?', ['Harbor Audio/Returns window decision.md', 'Playbooks/Handling a Tide return.md']),
  q('a05', 'fact', 'What fuel surcharge percentage applies on most lanes right now?', ['Northwind/Carrier surcharge glossary.md']),
  q('a06', 'fact', 'Which return code do we use when the customer just changed their mind?', ['Harbor Audio/Return reason codes explained.md']),
  q('a07', 'fact', 'How many solver workers run in production and how many CPUs does each get?', ['Systems/Route solver architecture.md']),
  q('a08', 'fact', 'What status code does the routing endpoint send back when a customer goes over their call limit?', ['Systems/Route request API.md', 'Inbox/API rate limits per plan.md']),
  q('a09', 'fact', 'What was the 95th percentile solve time of the new solver candidate in the March benchmark?', ['Data/Solver benchmark March run.md']),
  q('a10', 'fact', 'Which depot keeps vehicles waiting at the dock the longest before they leave?', ['Notes/Dwell time by depot.md']),
  q('a11', 'fact', 'How much does a Growth customer pay a month and how many routes do they get?', ['Data/Plan tiers and limits.md']),
  q('a12', 'fact', 'What was gross monthly churn in the first quarter?', ['Northwind/MRR and churn Q1 2026.md']),
  q('a13', 'fact', 'What is the wireless latency of the new headphones?', ['Harbor Audio/Tide driver specification.md']),
  q('a14', 'fact', 'How many help desk tickets came in during February and what share were about pairing?', ['Notes/Support ticket volume Feb 2026.md']),
  q('a15', 'fact', 'How many days does a Scale customer usually wait before their first optimised route?', ['Data/Onboarding time to first route.md']),
  q('a16', 'fact', 'What hex value should I use for call-to-action buttons on Harbor Audio pages?', ['Design/Harbor Audio colour palette.md']),
  q('a17', 'fact', 'What line height goes with body text?', ['Design/Typography scale.md']),
  q('a18', 'fact', 'How big is the QR code on the return label?', ['Design/Return label and insert layout.md']),
  q('a19', 'fact', 'How long do we keep invoices and receipts?', ['Admin/Data retention policy.md']),
  q('a20', 'fact', 'When does the design font licence expire and what does it cost?', ['Notes/Domain and licence renewals.md']),
  // ── how
  q('a21', 'how', 'A depot is throwing more than three timeouts an hour, what do I do first?', ['Northwind/Runbook - solver timeout.md']),
  q('a22', 'how', 'A customer says the same stop shows up twice in their export, how do I fix it?', ['Northwind/Fix for duplicate stops in route exports.md']),
  q('a23', 'how', 'What format must the stop spreadsheet be saved in before uploading it?', ['Guides/How to import a depot CSV.md']),
  q('a24', 'how', 'A customer wants to send back headphones after 45 days, what can we offer?', ['Playbooks/Handling a Tide return.md', 'Harbor Audio/Returns window decision.md']),
  q('a25', 'how', "The headphones don't show up in the phone's wireless list, how do I reset them?", ['Inbox/How to pair Tide with a phone.md']),
  q('a26', 'how', 'I changed a colour in the master file, how do I get it into the website stylesheet?', ['Guides/Exporting design tokens.md']),
  q('a27', 'how', 'What are the steps of our hiring process and how long is the work sample?', ['Playbooks/Structured interview loop.md']),
  q('a28', 'how', 'How long should one deep work session last and how many per day?', ['Guides/Focus blocks.md']),
  q('a29', 'how', 'What should be prepared the night before filming?', ['Notes/Pre-shoot checklist.md']),
  q('a30', 'how', 'How should review intervals grow when memorising facts?', ['Concepts/Spaced repetition explained.md']),
  // ── why
  q('a31', 'why', 'Why did we not choose a longer returns period for the headphones?', ['Harbor Audio/Returns window decision.md']),
  q('a32', 'why', 'Why are we hiring an employee instead of a contractor for support?', ['Decisions/Hire a second support engineer.md']),
  q('a33', 'why', 'Why do pads that go flat make the headphones sound worse?', ['Concepts/Ear-cushion compression set.md']),
  q('a34', 'why', 'Why does the final delivery leg cost so much?', ['Concepts/Last-mile cost.md']),
  q('a35', 'why', 'Why do people feel busy without finishing anything after switching tasks?', ['Concepts/Attention carryover.md']),
  q('a36', 'why', 'Does getting customers to value quickly really change renewals?', ['Sources/Paper - Time to first value and B2B retention.md']),
  // ── two notes
  q('a37', 'two', 'What plan is Kestrel on, and how long does setup usually take for customers on that plan?', ['Notes/Kestrel Cold Storage - the whole story.md', 'Data/Onboarding time to first route.md'], 'all'),
  q('a38', 'two', 'Is Dockside Freight at risk of leaving, and what did the March benchmark show about timeouts?', ['Northwind/Dockside Freight churn risk.md', 'Data/Solver benchmark March run.md'], 'all'),
  q('a39', 'two', 'Which renewals fall in November, and what do domains and certificates cost a year?', ['Notes/Domain and licence renewals.md', 'Admin/Subscriptions and renewals 2026.md'], 'all'),
  q('a40', 'two', 'What sound plays when the headphones power on, and which brand colour goes on calls to action?', ['Inbox/Brand sound - the Harbor Audio chime.md', 'Design/Harbor Audio colour palette.md'], 'all'),
]
