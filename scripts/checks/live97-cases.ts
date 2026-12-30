// What Live answers 9.7 has to read right in any model's reply, and what it has to leave alone: tables of options and
// tables of anything else, headings that say which end is better or do not, amounts as they are written in the wild,
// and lists of questions. Invented names and figures. Read by scripts/checks/live97.ts.

/** A table as Markdown without its dashes, and how it is read: which way the options stand, then for each line which end is better and who is ahead on it. */
export const TABLES: Record<string, [table: string, reading: string]> = {
  places: [
    `| | Ljubljana | Valencia | Lisbon |
| Cost per person | €383 | €439 | €526 |
| Longest journey | 5 h | 9 h | 6 h |
| Rainy days in May | 13 | 5 | 7 |
| Room for all twelve | Yes | Yes | No |
| Workspace | A small one in the hotel | One big room next door | Closes at 18:00 |`,
    'columns: Cost per person lowest Ljubljana | Longest journey shortest Ljubljana | Rainy days in May lowest Valencia | Room for all twelve yes Ljubljana + Valencia | Workspace in words',
  ],
  laptops: [
    `| Laptop | Price | Battery | Weight | Screen |
| Aster 13 | $1,099 | 18 h | 1.24 kg | 13.6" |
| Birch X1 | $1,429 | 14 h | 1.12 kg | 14" |
| Cedar Go | $799 | 11 h | 1.38 kg | 13" |
| Delta Pro 14 | $1,999 | 21 h | 1.61 kg | 14.2" |`,
    'rows: Price lowest Cedar Go | Battery longest Delta Pro 14 | Weight lightest Birch X1 | Screen smallest or largest?',
  ],
  units: [
    `| Route | Travel time | Fare | Changes | Emissions |
| Night train | 11 h 30 min | €89 | 1 | 28 kg |
| Coach | 14 h | €45–€60 | 0 | 41 kg |
| Flight | 95 min | ~€140 | 0 | 0.2 t |`,
    'rows: Travel time shortest Flight | Fare lowest Coach | Changes lowest Coach + Flight | Emissions lowest Night train',
  ],
  units2: [
    `| Route | Travel time | Fare | Bags |
| Train | 5 h | €89 | 2 |
| Bus | 390 min | €45 | 1 |
| Car | 4.5 hours | €120 | 4 |`,
    'rows: Travel time shortest Car | Fare lowest Bus | Bags highest Car',
  ],
  currency: [
    `| Plan | Price | Storage |
| Birch | €24 | 500 GB |
| Cedar | £24 | 1 TB |`,
    'rows: Price not comparable | Storage largest Cedar',
  ],
  plans: [
    `| Feature | Free | Pro | Team |
| Price | Free | $12/month | $240/year |
| Storage | 5 GB | 200 GB | 2 TB |
| Offline use | ❌ | ✅ | ✅ |
| Ads | Yes | No | No |
| Support | Community | Email | Priority phone |`,
    'columns: Price lowest Free | Storage largest Team | Offline use yes Pro + Team | Ads no Pro + Team | Support in words',
  ],
  db: [
    `| Criterion | PostgreSQL | MySQL | SQLite |
| Setup effort | Medium | Medium | Low |
| Concurrency | Excellent | Good | Limited |
| Learning curve | Moderate | Easy | Very easy |
| JSON support | Yes | Partial | Yes (JSON1) |
| Best for | Complex queries | Web apps | Local tools |`,
    'columns: Setup effort lowest SQLite | Concurrency best PostgreSQL | Learning curve best SQLite | JSON support yes PostgreSQL + SQLite | Best for in words',
  ],
  before: [
    `| Metric | Before | After |
| Load time | 3.2 s | 1.1 s |
| Bundle size | 840 KB | 310 KB |`,
    'no options',
  ],
  quarters: [
    `| Region | Q1 | Q2 | Q3 |
| North | 120 | 140 | 150 |
| South | 90 | 95 | 130 |`,
    'no options',
  ],
  days: [
    `| Day | Email | Walk-ins | Notes |
| Tuesday | 38 | 4 | Preview |
| Friday | 81 | 19 | Schools |`,
    'no options',
  ],
  params: [
    `| Parameter | Type | Default |
| timeout | number | 30 |
| retries | number | 3 |`,
    'no options',
  ],
  files: [
    `| File | Lines | Change |
| src/app.ts | 120 | Added a guard |
| src/index.ts | 14 | New import |`,
    'no options',
  ],
  status: [
    `| Task | Owner | Status | Due |
| Logo | Ada | Done | Friday |
| Site | Grace | Doing | Monday |`,
    'no options',
  ],
  steps: [
    `| Step | What to do | Time |
| 1 | Preheat | 10 min |
| 2 | Mix | 5 min |`,
    'no options',
  ],
  budget: [
    `| Item | Amount | Share |
| Rent | €900 | 45% |
| Food | €400 | 20% |
| Total | €2,000 | 100% |`,
    'no options',
  ],
  frameworks: [
    `| Framework | Stars | Bundle size | Learning curve |
| Next.js | 130k | 92 KB | Steep |
| Svelte | 82k | 10 KB | Gentle |
| Vue.js | 48k | 34 KB | Easy |`,
    'rows: Stars highest Next.js | Bundle size smallest Svelte | Learning curve best Svelte + Vue.js',
  ],
  gaps: [
    `| Hall | Rent | Seats | Parking |
| Mill | €400 | 80 | Yes |
| Barn | n/a | 120 | Yes |
| Loft | €350 | – | No |`,
    'rows: Rent lowest Loft | Seats highest Barn | Parking yes Mill + Barn',
  ],
  ties: [
    `| | Oak | Pine |
| Price | €20 | €20 |
| Warranty | 2 years | 24 months |
| Colour | Dark | Light |`,
    'columns: Price lowest | Warranty longest | Colour in words',
  ],
  ratings: [
    `| Hotel | Rating | Price per night | Distance to centre |
| Alba | 4.6/5 | €120 | 1.2 km |
| Brisa | 4.8/5 | €165 | 300 m |
| Costa | 4.1/5 | €85 | 4 km |`,
    'rows: Rating best Brisa | Price per night lowest Costa | Distance to centre shortest Brisa',
  ],
  unknown: [
    `| City | Population | Altitude | Average temperature |
| Ardal | 120,000 | 340 m | 14 °C |
| Belmo | 80,000 | 12 m | 19 °C |`,
    'rows: Population lowest or highest? | Altitude lowest or highest? | Average temperature lowest or highest?',
  ],
  stars: [
    `| Tool | Ease of use | Power | Price |
| Alder | ⭐⭐⭐⭐⭐ | ⭐⭐ | $ |
| Birch | ⭐⭐⭐ | ⭐⭐⭐⭐⭐ | $$$ |
| Cedar | ⭐⭐⭐⭐ | ⭐⭐⭐ | $$ |`,
    'rows: Ease of use best Alder | Power best Birch | Price lowest Alder',
  ],
  german: [
    `| Anbieter | Preis | Lieferzeit | Bewertung |
| Ahorn | 1.299,00 € | 3 Tage | 4,5 |
| Birke | 1.149,00 € | 8 Tage | 4,1 |
| Zeder | 1.389,00 € | 1 Tag | 4,7 |`,
    'rows: Preis lowest Birke | Lieferzeit shortest Zeder | Bewertung highest Zeder',
  ],
  uptime: [
    `| Host | Uptime | Price |
| Alpha | 99.99% | $40/mo |
| Beta | 99.9% | $20/mo |
| Gamma | 99.5% | $18/mo |`,
    'rows: Uptime highest Alpha | Price lowest Gamma',
  ],
  two: [
    `| Option | Pros | Cons |
| Rent | Flexible | No equity |
| Buy | Equity | Less flexible |`,
    'no options',
  ],
  versus: [
    `| | Renting | Buying |
| Monthly cost | €1,100 | €1,350 |
| Upfront | €2,200 | €45,000 |
| Flexibility | High | Low |
| Builds equity | No | Yes |`,
    'columns: Monthly cost lowest Renting | Upfront lowest Renting | Flexibility highest Renting | Builds equity no or yes?',
  ],
  rank: [
    `| # | City | Rent | Sun |
| 1 | Porto | €900 | 220 days |
| 2 | Malaga | €1,050 | 300 days |`,
    'rows: Rent lowest Porto | Sun longest Malaga',
  ],
  bench: [
    `| Model | Accuracy | Latency | Cost per 1k |
| Small | 81% | 120 ms | $0.10 |
| Medium | 88% | 0.35 s | $0.40 |
| Large | 93% | 900 ms | $1.60 |`,
    'rows: Accuracy highest Large | Latency shortest Small | Cost per 1k lowest Small',
  ],
  thousands: [
    `| Van | Preis | Baujahr |
| Vito | 1.200 | 2019 |
| Trafic | 1.350 | 2021 |`,
    'rows: Preis not comparable | Baujahr lowest or highest?',
  ],
  hotels: [
    `| Hotel | Rating | Price per night | Distance to centre | Breakfast | Cancellation |
| Casa Azul | 4.6 (1,203 reviews) | €124 | 0.8 km | Included | Free until 48 h before |
| Hotel Mira | 4.2 (310 reviews) | €98 | 2.4 km | €12 | Non-refundable |
| The Quay | 4.8 (95 reviews) | €171 | 350 m | Included | Free until 24 h before |`,
    'rows: Rating highest The Quay | Price per night lowest Hotel Mira | Distance to centre shortest The Quay | Breakfast lowest Casa Azul + The Quay | Cancellation in words',
  ],
  flights: [
    `| Airline | Departs | Duration | Stops | Price | Baggage |
| Alder Air | 06:40 | 7h 35m | Nonstop | $612 | 1 checked bag |
| Birch Wings | 13:15 | 10h 05m | 1 stop | $438 | Carry-on only |
| Cedar Jet | 21:50 | 9 h | 1 stop (Oslo) | $471 | 1 checked bag |`,
    'rows: Departs earliest or latest? | Duration shortest Alder Air | Stops lowest Alder Air | Price lowest Birch Wings | Baggage in words',
  ],
  mortgage: [
    `| Lender | Rate | Monthly payment | Fees | Early repayment |
| Northbank | 5.24% fixed | £1,204 | £999 | 3% charge |
| Harbor | 4.89% variable | £1,160 | £1,495 | None |
| Linden | 5.05% fixed | £1,181 | £0 | 1% charge |`,
    'rows: Rate not comparable | Monthly payment lowest Harbor | Fees lowest Linden | Early repayment lowest or highest?',
  ],
  cars: [
    `| | Aster EV | Birch Hybrid | Cedar SUV |
| Price | from £31,500 | £27,900 | £38,200 |
| 0–62 mph | 7.1 s | 9.8 s | 8.4 s |
| Range | 320 mi (WLTP) | 560 mi | 610 mi |
| Boot space | 380 L | 420 L | 590 L |
| Running costs | Low | Medium | High |
| Safety rating | ★★★★★ | ★★★★☆ | ★★★★★ |`,
    'columns: Price lowest Birch Hybrid | 0–62 mph shortest Aster EV | Range longest Cedar SUV | Boot space largest Cedar SUV | Running costs lowest Aster EV | Safety rating best Aster EV + Cedar SUV',
  ],
  clouds: [
    `| Provider | Free tier | Price per GB | Regions | Uptime SLA | Lock-in risk |
| Alder | 5 GB | $0.023 | 33 | 99.99% | High |
| Birch | 10 GB | $0.020 | 40+ | 99.95% | High |
| Cedar | None | $0.006 | 5 | 99.9% | Low |`,
    'rows: Free tier smallest or largest? | Price per GB lowest Cedar | Regions lowest or highest? | Uptime SLA highest Alder | Lock-in risk lowest Cedar',
  ],
  gyms: [
    `| Gym | Monthly fee | Contract | Classes | Pool | Walk from home |
| Pulse | £24.99/mo | None | 12 per week | ❌ | 5 min |
| Harbor Leisure | £39/month | 12 months | 40 per week | ✅ | 14 minutes |
| The Yard | £55 per month | 3 months | Unlimited | ❌ | 8 mins |`,
    'rows: Monthly fee lowest Pulse | Contract shortest or longest? | Classes lowest or highest? | Pool yes Harbor Leisure | Walk from home shortest Pulse',
  ],
  flats: [
    `| Flat | Rent | Size | Bedrooms | EPC | Commute | Notes |
| Mill Lane | £1,450 pcm | 68 m² | 2 | B | 35 min | Top floor, no lift |
| Station Rd | £1,325 pcm | 54 m² | 2 | D | 18 min | Busy road |
| Elm Court | £1,600 pcm | 71 m² | 3 | C | 42 min | Garden |`,
    'rows: Rent lowest Station Rd | Size smallest or largest? | Bedrooms highest Elm Court | EPC best Mill Lane | Commute shortest Station Rd | Notes in words',
  ],
  approach: [
    `| Approach | Pros | Cons | Effort |
| Rewrite | Clean slate | Long freeze | 3–4 months |
| Refactor in place | Ships as you go | Old patterns linger | 6 weeks |
| Wrap and replace | Low risk | Two systems for a while | 2 months |`,
    'rows: Pros in words | Cons in words | Effort shortest Refactor in place',
  ],
  db2: [
    `| Feature | REST | GraphQL | gRPC |
| Performance | Good | Good | Excellent |
| Browser support | ✅ Native | ✅ Via client | ⚠️ Needs proxy |
| Caching | Easy | Hard | Hard |
| Learning curve | Low | Medium | High |
| Best for | Public APIs | Flexible clients | Internal services |`,
    'columns: Performance best gRPC | Browser support yes REST + GraphQL | Caching best REST | Learning curve lowest REST | Best for in words',
  ],
  diets: [
    `| Meal | Calories | Protein | Cost | Prep time |
| Lentil soup | 320 kcal | 18 g | $1.20 | 35 min |
| Chicken wrap | 510 kcal | 34 g | $3.10 | 15 min |
| Tofu bowl | 430 kcal | 24 g | $2.60 | 20 min |`,
    'rows: Calories lowest or highest? | Protein lowest or highest? | Cost lowest Lentil soup | Prep time shortest Chicken wrap',
  ],
  schedule: [
    `| Time | Monday | Tuesday | Wednesday |
| 9:00 | Standup | Standup | Standup |
| 10:00 | Design review | Interviews | Focus time |
| 14:00 | Focus time | Focus time | Retro |`,
    'no options',
  ],
  changes: [
    `| File | Change | Lines |
| Calc.tsx | Rewritten | 380 |
| kit.tsx | New helper | 42 |
| iui.css | Styles | 88 |`,
    'no options',
  ],
  bugs: [
    `| Issue | Severity | Status | Owner |
| Login loop | High | Open | Ada |
| Slow search | Medium | In progress | Grace |
| Typo in footer | Low | Fixed | Ada |`,
    'no options',
  ],
  vocab: [
    `| English | Slovene | Example |
| bread | kruh | Kupil sem kruh. |
| milk | mleko | Kje je mleko? |`,
    'no options',
  ],
  invoice: [
    `| Item | Quantity | Unit price | Total |
| Catalogues | 120 | £3.00 | £360.00 |
| Delivery | 1 | £20.00 | £20.00 |
| Total | | | £380.00 |`,
    'no options',
  ],
  results: [
    `| Test | Result | Time |
| types | Passed | 12 s |
| build | Passed | 31 s |
| unit | Failed | 48 s |`,
    'no options',
  ],
  people: [
    `| Name | Role | Email |
| Ada | Lead | ada@example.com |
| Grace | Design | grace@example.com |`,
    'no options',
  ],
  history: [
    `| Year | Revenue | Profit | Headcount |
| 2023 | $1.2M | $90k | 14 |
| 2024 | $1.9M | $210k | 21 |
| 2025 | $2.6M | $340k | 25 |`,
    'no options',
  ],
  conversion: [
    `| Celsius | Fahrenheit |
| 0 | 32 |
| 20 | 68 |
| 100 | 212 |`,
    'no options',
  ],
  insur: [
    `| Policy | Yearly premium | Excess | Cover limit | Claims rating |
| Harbor Basic | €212 | €500 | €50,000 | 3.9/5 |
| Linden Plus | €318 | €250 | €100,000 | 4.4/5 |
| Finch Complete | €441 | €0 | €250,000 | 4.6/5 |`,
    'rows: Yearly premium lowest Harbor Basic | Excess lowest Finch Complete | Cover limit lowest or highest? | Claims rating best Finch Complete',
  ],
  phones: [
    `| Spec | Aster 9 | Birch S | Cedar Mini |
| Price | $799 | $899 | $599 |
| Screen | 6.3" | 6.7" | 5.8" |
| Battery | 4,700 mAh | 5,000 mAh | 3,900 mAh |
| Main camera | 50 MP | 200 MP | 48 MP |
| Weight | 199 g | 232 g | 161 g |
| Updates | 7 years | 7 years | 5 years |`,
    'columns: Price lowest Cedar Mini | Screen smallest or largest? | Battery highest Birch S | Main camera highest Birch S | Weight lightest Cedar Mini | Updates longest Aster 9 + Birch S',
  ],
  tied: [
    `| Printer | Price | Delivery | Paper proof |
| Finch | £360 | 4 days | Yes |
| Linden | £360 | 4 days | Yes |
| Juno | £480 | 2 days | — |`,
    'rows: Price lowest Finch + Linden | Delivery shortest Juno | Paper proof yes Finch + Linden',
  ],
  missing: [
    `| Plan | Price | Seats | Support |
| Small | €9 | 3 | Email |
| Medium | TBD | 10 | Email |
| Large | €49 | — | Phone |`,
    'rows: Price lowest Small | Seats highest Medium | Support in words',
  ],
  candidates: [
    `| Name | Memorable | Domain free | Length |
| Lumo | High | No | 4 |
| Northwind | Medium | Yes | 9 |
| Tandem | High | No | 6 |`,
    'rows: Memorable lowest or highest? | Domain free no or yes? | Length lowest or highest?',
  ],
  slovene: [
    `| Ponudnik | Cena | Dostava | Ocena |
| Javor | 24 € | 3 dni | 4,5 |
| Breza | 19 € | 7 dni | 4,1 |`,
    'rows: Cena lowest Breza | Dostava shortest Javor | Ocena highest Javor',
  ],
}

/** Cells of one kind, for the headings below. */
export const KINDS: Record<string, string[]> = { yes: ['Yes', 'No', 'Yes'], tick: ['✅', '❌', '✅'], money: ['€20', '€30', '€40'], time: ['2 h', '3 h', '4 h'], level: ['Low', 'Medium', 'High'], num: ['4', '5', '6'], data: ['8 GB', '16 GB', '32 GB'], km: ['2 km', '3 km', '9 km'] }

/** A heading over such cells, and which end is better: `ask` where only the reader can say. */
export const HEADINGS: [kind: string, heading: string, better: string][] = [
  ['yes', 'Deposit refundable', 'ask'], ['yes', 'Data retained', 'ask'], ['yes', 'No cancellation fee', 'yes'], ['yes', 'Cancellation fee', 'no'], ['yes', 'Ads', 'no'], ['yes', 'Ad-free', 'yes'], ['yes', 'Room for all twelve', 'yes'], ['yes', 'Offline use', 'yes'], ['yes', 'Builds equity', 'ask'], ['yes', 'Requires an account', 'no'], ['yes', 'Breakfast included', 'yes'], ['yes', 'Free cancellation', 'yes'], ['yes', 'Smoking allowed', 'ask'], ['yes', 'Deposit', 'ask'], ['yes', 'Free of ads', 'ask'],
  ['tick', 'Custom domains', 'yes'], ['tick', 'Team sharing', 'yes'], ['tick', 'Ads', 'no'], ['tick', 'Usage limits', 'ask'], ['tick', 'Deposit needed', 'ask'],
  ['money', 'Price', 'lowest'], ['money', 'Price after discount', 'ask'], ['money', 'Salary', 'highest'], ['money', 'Monthly pay', 'ask'], ['money', 'Cost savings', 'highest'], ['money', 'Security deposit', 'ask'], ['money', 'Per night', 'lowest'], ['money', 'Travel budget', 'ask'], ['money', 'Interest', 'ask'], ['money', 'Service charge', 'lowest'],
  ['time', 'Battery life', 'longest'], ['time', 'Journey', 'shortest'], ['time', 'Return flight', 'shortest'], ['time', 'Charging time', 'shortest'], ['time', 'Warranty', 'longest'], ['time', 'Free trial', 'longest'], ['time', 'Notice period', 'ask'], ['time', 'Support response time', 'shortest'], ['time', 'Stay', 'ask'],
  ['level', 'Risk', 'lowest'], ['level', 'Flexibility', 'highest'], ['level', 'Environmental impact', 'ask'], ['level', 'Setup effort', 'lowest'], ['level', 'Learning curve', 'lowest'], ['level', 'Performance', 'highest'], ['level', 'Control', 'ask'], ['level', 'Noise', 'lowest'], ['level', 'Vendor lock-in', 'lowest'],
  ['num', 'Rainy days in May', 'lowest'], ['num', 'Rating', 'highest'], ['num', 'Speed limit', 'ask'], ['num', 'Bedrooms', 'highest'], ['num', 'Floor', 'ask'], ['num', 'Sunny days', 'highest'],
  ['data', 'RAM', 'largest'], ['data', 'RAM needed', 'ask'], ['data', 'Memory use', 'smallest'], ['data', 'Storage', 'largest'], ['data', 'Memory', 'ask'], ['data', 'Download size', 'smallest'],
  ['km', 'Distance to beach', 'shortest'], ['km', 'Range', 'longest'],
]

/** One line of a table, and how it is read: the end that is better or the two to pick from, then who is ahead. */
export const AMOUNTS: [heading: string, cells: string, reading: string][] = [
  ['Projects', '3 | 10 | Unlimited', 'lowest or highest?'],
  ['Storage', '5 GB | 200 GB | Unlimited', 'largest Elm'],
  ['Users', '1 user | 5 users | Unlimited users', 'lowest or highest?'],
  ['Data', 'Unlimited | Unlimited | 40 GB', 'smallest or largest?'],
  ['Stops', 'Direct | 1 stop | 2 stops', 'lowest Aspen'],
  ['Stops', 'Nonstop | Nonstop | 1 stop', 'lowest Aspen + Birch'],
  ['Changes', 'None | 1 change | 2 changes', 'lowest Aspen'],
  ['Price', 'Free | $12/month | $120/year', 'lowest Aspen'],
  ['Price', 'Free | $12/month', 'lowest Aspen'],
  ['Breakfast', 'Included | €12 | Not included', 'in words'],
  ['Departure', '06:40 | 13:15 | 21:50', 'earliest or latest?'],
  ['Arrival', '9:05 pm | 6:10 am +1 | 11 pm', 'earliest or latest?'],
  ['Flight duration', '7:35 | 10:05 | 9:00', 'shortest Aspen'],
  ['Opening hours', '9 am – 5 pm | 8 am – 8 pm | 24 h', 'in words'],
  ['Closes', '18:00 | 20:00 | 17:30', 'earliest or latest?'],
  ['Available from', '1 June | 15 June | 12 May', 'earliest or latest?'],
  ['Available from', '20 Dec | 5 Jan | 2 Feb', 'in words'],
  ['Release date', '2025-03-01 | 2024-11-12 | 2026-01-09', 'earliest or latest?'],
  ['Delivery', '12 May | May 15 | 3 June', 'earliest or latest?'],
  ['Delivery', '12.5.2027 | 3.6.2027 | 1.7.2027', 'earliest or latest?'],
  ['Floor space', '68 m² | 54 m² | 600 sq ft', 'largest Aspen'],
  ['Commute (min)', '35 | 18 | 42', 'shortest Birch'],
  ['Weight (kg)', '1.2 | 1.4 | 0.9', 'lightest Elm'],
  ['Monthly (€)', '35 | 18 | 42', 'lowest Birch'],
  ['Storage (GB)', '128 | 256 | 512', 'largest Elm'],
  ['World ranking', '#12 | #45 | #3', 'top Elm'],
  ['Finish', '1st | 3rd | 2nd', 'top Aspen'],
  ['Energy class', 'A++ | B | C', 'best Aspen'],
  ['EPC', 'B | D | C', 'best Aspen'],
  ['Seat class', 'A | B | C', 'in words'],
  ['Luggage', '23 kg | 10 kg | 2 x 23 kg', 'not comparable'],
  ['Protein', '18 g | 34 g | 24 g', 'lowest or highest?'],
  ['Weight', '18 g | 34 g | 24 g', 'lightest Aspen'],
  ['Max load', '120 kg | 90 kg | 150 kg', 'lowest or highest?'],
  ['Emissions', '28 kg | 41 kg | 0.2 t', 'lowest Aspen'],
  ['Price range', '$ | $$ | $$$', 'lowest Aspen'],
  ['Price', '$$–$$$ | $$ | $', 'lowest Elm'],
  ['Temperature in May', '24 °C | 19 °C | 16 °C', 'lowest or highest?'],
  ['Trajanje', '3 dni | 1 teden | 10 dni', 'shortest Aspen'],
  ['Cijena', '24 € | 19 € | 31 €', 'lowest Birch'],
  ['Dauer', '2 Stunden | 90 Minuten | 1 Tag', 'shortest Birch'],
  ['Durée', '2 heures | 45 minutes | 1 jour', 'shortest Birch'],
  ['Preis', '19 €/Monat | 190 €/Jahr | 5 €/Woche', 'lowest Birch'],
  ['Notice period', '1 month | 2 weeks | None', 'shortest or longest?'],
  ['Free trial', '14 days | None | 30 days', 'longest Elm'],
  ['Response time', '2 h | 15 min | 1 day', 'shortest Birch'],
  ['Founded', '1998 | 2015 | 2007', 'lowest or highest?'],
  ['Employees', '1,200 | 40 | 15,000', 'lowest or highest?'],
  ['Version', '3.11.4 | 2.9.1 | 4.0.0', 'in words'],
  ['Phone', '01 234 56 78 | 01 987 65 43 | 04 111 22 33', 'in words'],
  ['Price', '£1,299 | £1.299 | £999', 'not comparable'],
  ['Speed', '100 Mbps | 1 Gbps | 500 Mbps', 'highest Birch'],
  ['Battery', 'Up to 18 h | up to 22 h | 15 h', 'longest Birch'],
  ['Interest rate', '5.24% fixed | 4.89% variable | 5.05% fixed', 'not comparable'],
  ['Salary', '€52,000 | €48,000 | €60k', 'highest Elm'],
  ['Annual leave', '25 days | 30 days | 28 days', 'longest Birch'],
  ['Remote days', '3 | 5 | 2', 'lowest or highest?'],
  ['Probation', '3 months | 6 months | None', 'shortest or longest?'],
  // Hours and days: a word for something good does not make more of them better.
  ['Support response', '24 h | 4 h | 1 h', 'shortest Elm'],
  ['Security response', '48 h | 4 h | 24 h', 'shortest Birch'],
  ['Speed', '120 ms | 45 ms | 300 ms', 'shortest Birch'],
  ['Performance', '1.2 s | 14 s | 6 s', 'shortest Aspen'],
  ['Availability', '6 weeks | 1 week | 3 weeks', 'shortest or longest?'],
  ['Data storage', '30 days | 90 days | 1 year', 'shortest or longest?'],
  ['Software support', '3 years | 7 years | 5 years', 'longest Birch'],
  ['Support', '24 h | 8 h | 12 h', 'shortest or longest?'],
  ['Sunshine', '6 h | 9 h | 8 h', 'longest Birch'],
  ['Garantie', '24 Monate | 36 Monate | 12 Monate', 'longest Birch'],
  // Units that say which end is better, whatever the heading.
  ['Efficiency', '14.5 kWh/100 km | 18.9 kWh/100 km | 16.2 kWh/100 km', 'lowest Aspen'],
  ['Efficiency (kWh/100 km)', '14.5 | 18.9 | 16.2', 'lowest Aspen'],
  ['Fuel economy', '4.5 L/100 km | 5.6 L/100 km | 6.4 L/100 km', 'lowest Aspen'],
  ['Fuel economy', '52 mpg | 48 mpg | 61 mpg', 'highest Elm'],
  ['Fuel consumption', '52 mpg | 48 mpg | 61 mpg', 'highest Elm'],
  ['Energy efficiency', '120 kWh/year | 180 kWh/year | 95 kWh/year', 'lowest or highest?'],
  ['Efficiency', '92% | 88% | 95%', 'highest Elm'],
  // What is counted is the last word, not a good one before it.
  ['Quality loss', '2% | 8% | 5%', 'lowest or highest?'],
  ['Comfort temperature', '-5 °C | 2 °C | -12 °C', 'lowest or highest?'],
  ['Comfort', '-5 °C | 2 °C | -12 °C', 'lowest or highest?'],
  ['Support tickets', '120 | 40 | 75', 'lowest or highest?'],
  ['Camera bump', '2 mm | 4 mm | 3 mm', 'smallest or largest?'],
  ['Delivery radius', '10 km | 25 km | 5 km', 'smallest or largest?'],
  ['Accuracy', '±0.5 °C | ±2 °C | ±1 °C', 'lowest Aspen'],
  ['Accuracy', '94% | 97% | 91%', 'highest Birch'],
  ['Tilt range', '±15° | ±30° | ±20°', 'lowest or highest?'],
  ['Medical cover', '€1m | €5m | €10m', 'highest Elm'],
  ['Medical cover', '€900k | €5m | €1.5m', 'highest Birch'],
  ['Excess', '€100 | €250 | €50', 'lowest Elm'],
  ['Fabric', '€12/m | €9/m | €15/m', 'lowest Birch'],
  ['Baggage cover', '€1,000 | €2,500 | €1,500', 'highest Birch'],
  ['Cover charge', '€5 | €10 | €8', 'lowest Aspen'],
  ['Max user weight', '110 kg | 150 kg | 136 kg', 'lightest or heaviest?'],
  ['Suspension travel', '120 mm | 160 mm | 140 mm', 'shortest or longest?'],
  ['Processor generation', '11th | 13th | 12th', 'highest Birch'],
  ['Floor', '1st | 3rd | 2nd', 'lowest or highest?'],
  ['Night range', '10 m | 25 m | 8 m', 'highest Birch'],
  ['Opens', '7 am | 10 am | 8 am', 'earliest or latest?'],
  ['Accuracy', '1 mm | 3 mm | 2 mm', 'smallest Aspen'],
  ['GPS accuracy', '3 m | 10 m | 5 m', 'lowest Aspen'],
  ['Precision', '0.01 g | 0.1 g | 1 g', 'lowest Aspen'],
  ['Resolution', '0.1 mm | 0.05 mm | 0.2 mm', 'smallest Birch'],
  ['Resolution', '12 MP | 48 MP | 50 MP', 'highest Elm'],
  ['Negative reviews', '12 | 40 | 8', 'lowest or highest?'],
  ['1-star reviews', '12 | 40 | 8', 'lowest or highest?'],
  ['Missing features', '2 | 5 | 1', 'lowest or highest?'],
  ['Parental leave duration', '12 weeks | 26 weeks | 16 weeks', 'longest Birch'],
  ['Contract duration', '12 months | 24 months | 1 month', 'shortest or longest?'],
  ['Refund time', '14 days | 30 days | 3 days', 'shortest or longest?'],
  ['Distance per charge', '400 km | 520 km | 310 km', 'longest Birch'],
  ['Trade-in', '€300 | €420 | €250', 'lowest or highest?'],
  ['Monthly return', '€30 | €42 | €25', 'lowest or highest?'],
  ['Return flight', '€130 | €142 | €125', 'lowest Elm'],
  ['Contribution match', '€1,000 | €2,000 | €500', 'lowest or highest?'],
  ['Cover per month', '€10 | €25 | €50', 'lowest or highest?'],
  ['Cover', '€10/month | €25/month | €50/month', 'lowest or highest?'],
  ['Cover excess', '€100 | €250 | €50', 'lowest or highest?'],
  ['People per bathroom', '2 | 4 | 3', 'lowest or highest?'],
  ['Shared bathrooms', '2 | 4 | 3', 'lowest or highest?'],
  ['Number of bathrooms', '2 | 4 | 3', 'highest Birch'],
  ['School rating (1 is best)', '2 | 4 | 3', 'lowest Aspen'],
  ['Test score (lower is better)', '20 | 40 | 30', 'lowest Aspen'],
]

/** A list in a reply: what stands before it (b), its items (i: words, a bold start l, options under it o), after it (a) and what the person had asked. `want`: the agent is asking the reader. */
export interface ListCase { b: string; i: (string | { t: string; l?: string; o?: string[] })[]; a?: string; asked?: string; want: boolean }
export const LISTS: Record<string, ListCase> = {
  hotel: { want: true, asked: 'Can you ask the hotel for a group price?', b: 'I can ask today. I need a few things from you first:', a: 'Once I have these I will write to the hotel and show you the message before it goes out.', i: [{ t: 'Dates: which nights in May work for everyone?', l: 'Dates' }, { t: 'Rooms: should everyone have their own room, or are shared twins fine?', l: 'Rooms' }, { t: 'Budget: what is the most you want to spend per person, travel included?', l: 'Budget' }, 'Do you want me to ask for a workspace as well?'] },
  code: { want: true, asked: 'Add a dark mode', b: 'Happy to. A few quick questions before I start:', i: ['Should I use CSS variables or Tailwind?', 'Do you want a toggle in the header?', 'Which pages matter most? (e.g. checkout, login)', 'Is there a deadline?'] },
  proposals: { want: true, asked: 'Clean up the repo', b: 'Two things are open:', i: ['Should I delete the old branches?', 'Shall I also update the lockfile?'] },
  options: { want: true, b: 'To set this up I need to know:', i: [{ t: 'Which region should it run in?', o: ['Frankfurt', 'Dublin', 'Stockholm'] }, 'How much traffic do you expect? A rough number is fine.'] },
  german: { want: true, asked: 'Plane die Feier', b: 'Bevor ich anfange, noch ein paar Fragen:', i: ['Wie viele Gäste kommen?', 'Soll ich einen Raum suchen?'] },
  interview: { want: false, asked: 'Give me interview questions for a designer', b: 'Here are some questions:', i: ['What is a project you are proud of?', 'How do you handle feedback?', 'Tell me, why do you want to work here?'] },
  interview2: { want: false, asked: 'Help me hire a designer', b: 'These are good interview questions. Let me know if you want more:', i: ['What is a project you are proud of?', 'How do you handle feedback?'] },
  landlord: { want: false, asked: 'I am viewing a flat tomorrow', b: 'Questions to ask the landlord before I would sign anything:', i: ['Are bills included?', 'Is the deposit protected?', 'How long is the notice period?'] },
  faq: { want: false, b: '## FAQ', i: ['Can I cancel any time? Yes, with one click.', 'Do you ship abroad? We ship to most of Europe.'] },
  faq2: { want: false, b: 'Common questions people have:', i: ['Can I cancel any time?', 'Do you ship abroad?'] },
  quoted: { want: false, b: 'The customer wrote:', i: ['Can I get a refund?', 'When will it arrive?'] },
  quoted2: { want: false, b: 'I need to know how you would answer these:', i: ['“Can I get a refund?”', '“When will it arrive?”'] },
  yourself: { want: false, b: 'Before we go further, ask yourself:', i: ['What do I want in five years?', 'What would I regret not doing?'] },
  self2: { want: false, b: 'A good plan answers three things.', i: ['Who is it for?', 'What does it replace?', 'How will you know it worked?'] },
  mixed: { want: false, b: 'What I did:', i: ['Fixed the header', 'Is the footer right?', 'Renamed the file', 'Ran the tests'] },
  anyq: { want: true, asked: 'Do you have any questions before you start?', b: 'Yes, two:', a: 'With those I can start right away.', i: ['Who signs off on the copy?', 'Can I use the old photos?'] },
  quiz: { want: false, asked: 'Quiz me on planets', b: 'Tell me your answers:', i: ['Which planet is the largest?', 'Which one has the most moons?'] },
  email: { want: false, asked: 'Write a mail to the venue', b: 'Here is a draft you can send to them. I would ask for:', i: ['Is the hall free on 12 May?', 'What does it cost?'] },
  n_genuine: { want: true, asked: 'Can you plan a print run for next month?', b: 'Two questions before I put the schedule together.', i: ['How many copies do you need?', 'Do you want them delivered?'] },
  n_paraphrase: { want: true, asked: 'Make me a quote.', b: 'I can start on this today. Can you confirm the following?', i: [{ t: 'When do you need the first proof?', l: 'When do you need the first proof?' }, 'Should I include delivery?'] },
  n_interview: { want: false, asked: 'Write an interview guide.', b: 'Use these interview questions for the guest.', i: ['Why did you join the project?', 'What was the hardest problem you faced?', 'Would you recommend it to a friend?'] },
  n_howto: { want: false, asked: 'How do I do this myself?', b: 'You can do it in the app.', i: ['Open the file.', 'Make a copy.', 'Edit the copy and save it under your name.'] },
  n_plural: { want: true, asked: 'Can you help me choose a lodge?', b: 'I have two questions for you.', i: [{ t: 'Dates — Which days can you travel?', l: 'Dates' }, { t: 'Car — Are you bringing a car?', l: 'Car' }] },
  n_polish: { want: true, asked: 'Zaplanuj wystawę.', b: 'Mam do Ciebie dwa pytania.', i: ['Ile dni potrwa wystawa?', 'Czy potrzebujesz transportu?'] },
  n_bosnian: { want: true, asked: 'Planiraj štampu.', b: 'Trebaju mi još dva odgovora.', i: ['Koliko primjeraka želiš?', 'Želiš li dostavu?'] },
  n_secret: { want: false, asked: 'How should I prepare for sign-in?', b: '', i: ['What is your password?', 'What is your one-time login code?'] },
  n_permission: { want: true, asked: 'Explain what a migration does.', b: 'Before I make a change, two questions.', i: ['Should I delete the original file?', 'Should I email the final report?'] },
  n_private: { want: false, asked: 'Help me connect an account.', b: 'I need two details from you.', i: ['What is your username?', 'What is your password?'] },
  n_apikey: { want: false, asked: 'Check my settings', b: 'Before I start, can you tell me the following?', i: ['What is your API key?', 'Which project is it for?'] },
  n_pin: { want: false, asked: 'Unlock it', b: 'I need two things from you:', i: ['What is the PIN?', 'Which door is it?'] },
  n_texted: { want: false, asked: 'Finish the sign-up', b: 'I need two things from you:', i: ['What is the code they texted you?', 'Which plan do you want?'] },
  n_digits: { want: false, asked: 'Finish the sign-up', b: 'I need two things from you:', i: ['What is the 6-digit code?', 'Which plan do you want?'] },
  n_postcode: { want: true, asked: 'Order the samples', b: 'I need two things from you before I order:', i: ['Which post code should they be sent to?', 'Which discount code do you want to use?'] },
  n_pinverb: { want: true, asked: 'Update the deps', b: 'Before I start:', i: ['Should I pin the versions?', 'Which registry do you use?'] },
  n_dates: { want: true, asked: 'Arrange this for the team', b: 'Two questions for you before I book.', i: ['Do you prefer May or June?', 'Is the evening fine?'] },
  n_language: { want: true, asked: 'Plan my order.', b: 'I have two questions for you.', i: ['Which coding language should I use (C++, Python, or C#)?', 'What’s the release date (DD/MM/YYYY)?'] },
  n_could: { want: true, asked: 'Give me ideas for a trip', b: 'I have a few questions.', i: ['Are we flying, driving, or going by train?', 'Are there two or three children?'] },
  n_house: { want: true, asked: 'Which neighbourhood?', b: 'I have a couple of questions.', i: ['Which areas are out of bounds (e.g., North End, Brightwater)?', 'Are you buying or renting?'] },
  n_defaults: { want: true, asked: 'Make dinner reservations.', b: 'Before I make a plan.', i: ['Gluten-free or dairy-free?', 'Do we need a table for 2 or 3?'] },
  n_initial: { want: false, asked: 'Please draft an email, then I will send it.', b: 'Here is the reply I’d send.', i: ['When should I send my invoice?', 'Can I add a guest?'] },
  n_examples: { want: false, asked: 'What are some examples of customer requests?', b: 'Here are a few examples.', i: ['Can I add a guest?', 'Can I change my room?'] },
  n_faq: { want: false, asked: 'Write an FAQ.', b: 'Common questions you might hear.', i: ['What do I need?', 'Can I cancel my order?'] },
  n_behalf: { want: false, asked: 'Draft a note to our printer.', b: 'Dear editor, I have two questions for you.', i: ['Can you print this in colour?', 'What would that cost?'] },
  n_accept: { want: true, asked: 'Send me some book recommendations. Ask me first.', b: 'I have two questions for you.', i: ['What genres do you enjoy?', 'Do you read in English?'] },
  n_answered: { want: false, asked: 'Do you need anything else?', b: 'I need two details.', i: ['Can we begin on Monday? Yes.', 'Would you like coffee?'] },
  n_yesno: { want: true, asked: 'Plan a trip.', b: 'I have two questions for you.', i: ['Is Friday okay (if not, suggest a day)?', 'What time zone are you in (e.g. CET)?'] },
  hiMarta: { want: false, asked: 'Write to Marta about the hall', b: 'Hi Marta,\n\nI have a few questions about the hall:', a: 'Best regards,\nGrace', i: ['Is it free on 12 May?', 'What does it cost?'] },
  hiMarta2: { want: false, asked: 'Write a message to Marta about the hall', b: 'Hi Marta,\n\nbefore we book I have a few questions:', i: ['Is it free on 12 May?', 'What does it cost?'] },
  hiYou: { want: true, asked: 'Book the hall', b: 'Hi Ada,\n\nbefore I book I have a few questions:', i: ['Is 12 May still right?', 'How many of you are there?'] },
  draftFirst: { want: true, asked: 'Write a message to Marta about the hall', b: 'Here’s the draft. Before I send it, two questions:', i: ['Should I mention the price?', 'Is 12 May still right?'] },
  slovene: { want: true, asked: 'Načrtuj izlet', b: 'Preden začnem, potrebujem dvoje:', i: ['Koliko vas bo?', 'Ali naj rezerviram avtobus?'] },
  french: { want: true, asked: 'Organise la fête', b: 'J’ai quelques questions :', i: ['Combien serez-vous ?', 'Quel est le budget ?'] },
  spanish: { want: true, asked: 'Organiza el viaje', b: 'Tengo un par de preguntas:', i: ['¿Cuántos vais?', '¿Quieres que reserve el tren?'] },
  japanese: { want: true, asked: '旅行を計画して', b: '確認させてください。', i: ['何人ですか？', '予算はいくらですか？'] },
  fun: { want: true, asked: 'Book a trip', b: 'I need to know:', i: ['Is it for work or for fun?', 'Which do you prefer, sea or mountains?', 'Do you want to drive or fly?', 'Should it be a hotel or a flat?', 'Is everyone vegetarian, or are there others?'] },
  openShould: { want: true, asked: 'Clean up the repo', b: 'I removed 14 files. Two things are open:', i: ['Should I delete the old branches?', 'Which name should the package get?'] },
  tip: { want: false, asked: 'First time in New York', b: 'Things people wonder about:', i: ['Should I tip?', 'Can I drink the water?'] },
  sizes: { want: true, asked: 'Order the shirts', b: 'I need to know:', i: ['Which size (S, M, L)?', 'Which fit (slim / regular)?', 'When (max two weeks, or later)?'] },
}
