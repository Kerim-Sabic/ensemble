import type { Asked } from './lead10-requests'
// Sixteen more, written after the reader and never used to tune it: the first run's score stands in Lead.md.
export const FRESH: Asked[] = [
  { text: 'Make the header sticky when I scroll down on my phone.', want: 'alone', why: 'one small change' },
  { text: 'Can you explain how the login works in this project?', want: 'alone', why: 'a question about sign-in is still a question' },
  { text: 'Add the ability to upload a profile photo and crop it.', want: 'alone', why: 'one feature' },
  { text: 'Write a blog post about how we handle payments safely.', want: 'alone', why: 'a text about payments touches no payment' },
  { text: 'Our nightly backup has silently stopped working, restore the last good state and make sure it never fails quietly again.', want: 'checked', why: 'backups' },
  { text: 'Calculate the payroll for December from hours.csv and produce the bank file.', want: 'checked', why: 'money' },
  { text: 'Users keep getting logged out at random. It still happens after two fixes.', want: 'checked', why: 'hidden, fixed twice already' },
  { text: 'Delete all user accounts that have not signed in for three years.', want: 'checked', why: 'cannot be taken back' },
  { text: 'Do these two, they are unrelated:\n1. a landing page for my yoga class with a booking form\n2. a Python script that downloads my bank statements as PDF and sorts them into folders', want: 'split', parts: 2, why: 'a page and a script' },
  { text: 'Analyse these three towns for opening a cafe (Graz, Linz and Salzburg): rents, foot traffic, competitors, with sources.', want: 'split', parts: 3, why: 'three towns' },
  { text: 'Port the drivers in drivers/lcd, drivers/audio and drivers/touch from C to Rust.', want: 'split', parts: 3, why: 'three folders' },
  { text: 'Dodaj filter po cijeni, zatim sortiranje po datumu, i zatim spremi izbor korisnika.', want: 'alone', why: 'steps on one list, in Bosnian' },
  { text: '- change the title to "Welcome"\n- rename the menu entry Home to Start', want: 'alone', why: 'two words' },
  { text: 'Upgrade the project from React 17 to React 19 and fix everything that breaks.', want: 'alone', why: 'one chain' },
  { text: 'Make a short film for our product, with music, captions and a voice.', want: 'alone', why: 'one film in one head' },
  { text: 'Build a dashboard for the sales team, also write an importer for the old CRM\'s export files, and also create a Slack bot that posts the daily numbers.', want: 'split', parts: 3, why: 'a page, an importer, a bot' },
]
