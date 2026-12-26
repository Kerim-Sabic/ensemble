// Thirty made-up requests with the shape a careful lead would give each. Written down BEFORE the reader in
// src/shared/shape.ts existed, from this rule alone:
//   alone    the default: one piece of work, steps that depend on each other, parts that share files, or parts too small
//   checked  one does it, somebody who did not do it checks: a mistake costs money, data, access or is hard to see
//   split    the request itself names parts that share no files and are each worth more than about ten minutes
// `parts` is how many may be at work at once. `room` is how many more agents the computer has room for (default 6).
export type Want = 'alone' | 'checked' | 'split'
export interface Asked { text: string; want: Want; parts?: number; room?: number; why: string }

export const REQUESTS: Asked[] = [
  // One piece of work.
  { text: 'Rename the button "Send" to "Post" on the contact page.', want: 'alone', why: 'a word' },
  { text: 'The date picker shows the wrong month after midnight. Find out why and fix it.', want: 'alone', why: 'one fault, one chain' },
  { text: 'Add a dark mode to the settings page and remember the choice.', want: 'alone', why: 'one page' },
  { text: 'What does the function parseOrder in src/orders.ts do?', want: 'alone', why: 'a question' },
  { text: 'Build a small web page where I can type a recipe and it gives me the shopping list.', want: 'alone', why: 'one small page' },
  { text: 'Napravi mi stranicu za rezervaciju stolova u restoranu, s kalendarom i potvrdom.', want: 'alone', why: 'one page, in Bosnian' },
  { text: 'Write a letter to my landlord about the broken heating, polite but firm.', want: 'alone', why: 'a letter' },
  { text: 'Refactor src/cart.ts: split the long function, rename the unclear variables, and remove the dead code.', want: 'alone', why: 'three things in one file' },
  // Lists that look like parts and are not.
  { text: 'Please do these:\n1. add a table for coupons to the database\n2. add the endpoint that reads it\n3. show the coupons on the checkout page', want: 'alone', why: 'layers of one change, each needs the one before' },
  { text: 'Three small things:\n- fix the typo in the footer\n- make the logo a bit bigger\n- change the phone number on the contact page', want: 'alone', why: 'three minutes each' },
  { text: 'In src/report.ts fix the wrong total, also in src/report.ts add a column for tax, and also sort the rows in src/report.ts by date.', want: 'alone', why: 'the same file three times' },
  { text: 'Clean the sales data in sales.csv, then calculate the monthly growth, then draw a chart of it.', want: 'alone', why: 'each step needs the one before' },
  { text: 'Write the introduction, the main part and the conclusion of an essay about bees for school, about two pages.', want: 'alone', why: 'one short text with one voice' },
  { text: 'Set up the project: install the linter, add a format script, and add a hook that runs both.', want: 'alone', why: 'the last uses the first two' },
  // A mistake is costly or hard to see.
  { text: 'Migrate the customers table in the production database to the new address format without losing data.', want: 'checked', why: 'data that cannot be got back' },
  { text: 'Change how refunds are calculated when an order was paid partly with a gift card.', want: 'checked', why: 'money' },
  { text: 'Sometimes two people get the same seat when they book at the same moment. Fix it for good.', want: 'checked', why: 'a race, hard to see' },
  { text: 'Rewrite the sign-in so that passwords are stored safely and old accounts keep working.', want: 'checked', why: 'access' },
  { text: 'Check this rental contract for clauses that are not legal in Germany and tell me which ones to strike.', want: 'checked', why: 'law' },
  { text: 'The tests pass on my computer but one of them fails about every tenth time in CI. I have tried everything, find the root cause.', want: 'checked', why: 'subtle, tried before' },
  // Truly separate parts.
  { text: 'Two separate things for the shop: build the product gallery page with filters and zoom, and also write the import that reads the supplier\'s price list from Excel every night.', want: 'split', parts: 2, why: 'a page and an import, no file in common' },
  { text: 'I need these four, they have nothing to do with each other:\n- a landing page for the bakery with pictures and opening hours\n- a script that renames and sorts ten years of photos by date\n- a budget calculator in the browser with charts\n- a help guide of ten pages for the till software', want: 'split', parts: 4, why: 'four products' },
  { text: 'Research the three biggest competitors of our app (Notion, Coda and Airtable) in depth: prices, limits, what users complain about, each with sources, and compare them in one table.', want: 'split', parts: 3, why: 'three subjects read side by side' },
  { text: 'Translate the whole handbook in docs/handbook (120 pages) into German, French and Italian.', want: 'split', parts: 3, why: 'three languages, three sets of files' },
  { text: 'Write full test suites for these modules, each on its own: src/billing/tax.ts, src/search/index.ts, src/mail/queue.ts and src/images/resize.ts.', want: 'split', parts: 4, why: 'four files, four test files' },
  { text: 'Build the iOS widget in ios/Widget, the Android widget in android/widget and the browser extension in extension/. They only share the finished API.', want: 'split', parts: 3, why: 'three folders' },
  // The same parts, but no room or no reason.
  { text: 'I need these four, they have nothing to do with each other:\n- a landing page for the bakery with pictures and opening hours\n- a script that renames and sorts ten years of photos by date\n- a budget calculator in the browser with charts\n- a help guide of ten pages for the till software', want: 'alone', room: 0, why: 'the computer has no room for a second one' },
  { text: 'Fix these bugs:\n- the search is slow with more than a thousand notes\n- the export to PDF cuts off the last line of every page\n- the calendar sync creates every event twice', want: 'split', parts: 3, why: 'three faults in three places, each to be tracked down' },
  { text: 'Build an online shop for my ceramics: product pages, a cart, checkout with card payment and an admin area.', want: 'checked', why: 'parts of one thing that share the same data, and payment' },
  { text: 'Danke, sieht gut aus!', want: 'alone', why: 'thanks' },
]
