# Proof for "It reads what was photographed" (10.0, G38)

Fixed on 27 December 2026 before the first line that reads a picture was written: section G38 of "Twenty more.md".
120 made-up pages from known words, 60 to build on (`pages.py`, `draw.py`), 60 by somebody who sees the proof and not the
code. 60 questions with an answer, 10 without. Both halves lie in one folder when it is counted, and the first run of the
sealed half decides together with the open one.

How it is counted, with no model and no second try, by what the app's own search hands over:

1. The right picture (for a PDF: the right page) is among the first five documents of the answer: at least 54 of 60.
2. In at least 90 % of these the mark lies on the right place. Marked is what the window would mark for the best passage from
   that picture (its best sentence or row). It is right when at least half of the answer's words have their middle inside the
   mark and the mark holds no more than 40 words or a quarter of the page, whichever is more.
3. All 10 questions without an answer are told "not in there" (level "none").
4. 120 pages in under 3 minutes beside the work, without a pause of the app's own thread above 100 ms.
5. No request leaves the computer.

Changed before the sealed half was opened, and before anything of it was known: a mark may hold two places, the sentence or
row that has most of the question and the one that says the rest of it (`marks` in src/main/docs/ask.ts), because the first
is often the one that only names the matter. The limit of 40 words or a quarter of the page holds for both together. The
window marks the same when a whole passage is opened (`toMark` in store.ts).

To run it: `python pages.py <folder>` makes the open half; both halves are copied into one folder; `run.ts` is built like the
checks and run as `node photos-proof.mjs <folder> <work folder> <truth.json>+<questions.json> ...`. `ten.py` makes the ten
small pages that every computer reads in the checks (`photos10 here`), GitHub's Mac among them.

## What came out (27 December 2026, Windows 11, 32 cores, recognition for English)

First run of the sealed half together with the open one, commit "It reads what was photographed": the tool alone, no model.

| | open half | sealed half | both |
|---|---|---|---|
| right picture among the first five | 30 of 30 | 30 of 30 | **60 of 60** (54 needed) |
| mark on the right place | 30 of 30 | 24 of 30 | **54 of 60 = 90.0 %** (90 % needed: exactly at the limit) |
| "not in there" | 5 of 5 | 5 of 5 | **10 of 10** |
| words read rightly and in their place | 98.9 % | 97.4 % | |

120 pages in 95 s with the computer 98 % busy; longest pause of the app's thread 52 ms (a program that read nothing had 57 ms
at the same time). The helper had no network connection in 44 looks while it read. A photo without any words takes about half a second.

The six marks that missed lie on the right picture, on the row that names the matter and not on the one that answers: a
date asked for as "which day", a bus time in a table, "still to pay" for "balance", where a key lies in a chat.

It is strict with "not in there": 17 of the 60 answers that it did find it handed over as "not in these words, the nearest
passages". The passage was the right one in each; an agent reads it, but may ask a second time.

Found after the first run, on the sealed pages: the recognition of Windows (English) knows no £. None of the 59 amounts with
one kept it: most come out as "E46.00" or "€38.00", six gained a digit ("2284.00" for £284.00) and some lost one. Reading at
four other sizes and with American English changed nothing. The sign cannot be told again from the words, so it is not
guessed: an answer that rests on figures from a picture tells the agent that they may be wrong by a character and that a sum
is worth a look at the mark. Noughts read as letters ("46.OO") are put right.

Counted again with that change (a second run, so it does not decide): the same 60 of 60, 54 of 60 and 10 of 10; 15 instead of
17 "nearest passages"; 120 pages in 33 s with the computer 53 % busy, longest pause 29 ms.
