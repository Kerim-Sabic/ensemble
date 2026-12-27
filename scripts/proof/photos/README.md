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
