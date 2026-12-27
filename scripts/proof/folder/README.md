# Proof for "Ask your folder" (10.0, G21)

Fixed on 27 December 2026, before anything that reads documents was written.

`make.py` makes 200 invented documents, German and English mixed: PDFs from four different makers (ReportLab, PyMuPDF,
Chromium, scans that are only pictures), Word, Excel, PowerPoint, mails (plain, HTML, with an attachment), Markdown, HTML,
text and CSV. Beside them lie files that must never be read: `.env`, `credentials.txt`, and what `.gitignore` leaves out.
`questions.json` holds 60 questions and the right place for each: 50 with an answer (16 of them asked in the other
language than the document), 10 without. PDF pages were found with PyMuPDF, not with the app's reader.

What counts, asked in the question's own words, with no model and no second try:

1. The right document is among the first five documents of the answer: at least 48 of 50 (95 %).
2. The first passage shown from the right document names the right place (page; sheet and rows, at most 25; slide; heading;
   mail or attachment and page): at least 45 of 50 (90 %).
3. All 10 questions without an answer are told "not in there". A question with an answer that is told so counts as a miss in 1.
4. The first look at the 200 documents takes less than a minute.
5. The app's own thread never stands still for more than 50 ms meanwhile.
6. Nothing from the files that must never be read is in the store or in an answer.

## What came out (27 December 2026)

By the rules above, the tool alone: document 50 of 50, place 46 of 50 (92 %), "not in there" **9 of 10**, so rule 3 is
missed by one: "What does Brightwell pay when it delivers late?" is answered with the passage on late payment, which has
the same words and another meaning. First look 1.0 to 1.5 s, 1.7 MB; longest standstill 15 to 49 ms in three runs on a busy
computer; nothing of the files that must stay out.

These 60 were known while the search was built. `blind.json` is 40 questions (30 with an answer, 10 without) by somebody
who never saw the search, asked once when it was finished. The tool alone: document 18 of 30, place 16 of 30, "not in
there" 4 of 10. Matching words cannot tell a paraphrase from something absent. That is why a doubtful answer is handed over
as "not in these words", with the nearest passages, and the agent is asked to try once more in the words a document would use.

What a person gets, the final answers of agents that had find_code and nothing else, counted by the links in them:

| | document | place | "not in there" |
|---|---|---|---|
| 60 fixed, Sonnet 5.6 | 50 of 50 | 50 of 50 | 10 of 10 |
| 40 unseen, Sonnet 5.6 | 29 of 30 | 29 of 30 | 10 of 10 |
| 40 unseen, Opus 5.6 | 30 of 30 | 30 of 30 | 10 of 10 |

About 8 seconds and 1 to 2 searches a question. The one miss ("Wie oft werden unsere Rolltore überprüft?") led to a
change in the word forms afterwards; the numbers here are from before it.
