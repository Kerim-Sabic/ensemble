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
