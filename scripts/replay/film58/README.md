# Blind film benchmark: Ensemble's Director against HyperFrames or Remotion

A fair, blind way to compare **finished cuts** made by different tools from the **same brief and the same budget**,
judged by people who do not know which tool made which clip. It reads and writes files only: no model is called, nothing
is spent, and **it produces no results by itself**. Every number in a report comes from review forms that people filled in.

    npx rolldown scripts/replay/film58/cli.ts --external electron --platform node --format esm --no-codeSplitting --file out/film58.mjs

## Try it first, with placeholders

`fixtures` writes **placeholder files that are not films**, an invented brief (`brief.txt` is the same launch brief), made-up
scan facts and a manifest, so every command can be run before any real cut exists:

    node out/film58.mjs fixtures try/fx
    node out/film58.mjs prepare try/fx/manifest.json --out try/run --reviewers 3 --seed 42

## The steps

1. **Supply the cuts.** One MP4/MOV/WEBM/MKV per tool per brief, all made from the same brief text and within the same budget,
   and a manifest that says so (below). Never use a cut that was edited by hand after the tool made it, unless every tool's
   cut got the same treatment.
2. **Prepare.** `prepare` checks the cuts can be compared, shuffles them, copies each to an anonymous name, and writes one
   blank form per reviewer:

       node out/film58.mjs prepare manifest.json --out run1 [--reviewers 3] [--seed N] [--key <new-file>] [--allow-metadata]

   - `run1/review/` is what reviewers get: `clips/<code>.mp4`, `forms/reviewer-N.json`, `README.md`. **Give them only this folder.**
   - `run1/key/key.json` says which tool made which clip. **Keep it apart** (or choose where with `--key <new-file>`).
   - Each reviewer's form lists the cases and clips in their **own shuffled order**, and carries the brief.
   - The output folder must not exist: nothing is ever written into an existing folder, nothing is overwritten, and the
     original cuts are only read (the clips are copies).
3. **Review.** Each person watches all the clips of a case, then fills in **their own form**:
   - a score from 1 to 5 for every clip on the shared questions (`filmCriteria`: Opening, Story and product clarity, Motion
     and transitions, Legibility, Sound and timing, Ending);
   - for each question, **a reason that says what they saw and when** ("00:03 the product name is cut off on the title card");
     a score with no reason is not counted;
   - the clip they would send (its code) or `"tie"`, with a reason.
4. **Count.** Give the key and each returned form once:

       node out/film58.mjs aggregate --key run1/key/key.json returned/r1.json returned/r2.json returned/r3.json --json report.json

   It prints a Markdown report and, with `--json`, saves the same numbers to a **new** file.

## The manifest

    {
      "name": "Northwind Notes 2.0 launch, round 1",
      "cases": [
        {
          "id": "launch-film",
          "brief": "brief.txt",
          "budget": { "minutes": 45, "usd": 3, "revisions": 2 },
          "targetSeconds": 45,
          "aspect": "16:9",
          "cuts": [
            { "system": "Ensemble", "file": "cuts/ensemble.mp4", "briefSha256": "<sha256 of brief.txt>", "budget": { "minutes": 45, "usd": 3, "revisions": 2 }, "scan": { "...": "optional, Ensemble's film scan (src/shared/film-scan.ts)" } },
            { "system": "HyperFrames", "file": "cuts/hyperframes.mp4", "briefSha256": "<same hash>", "budget": { "minutes": 45, "usd": 3, "revisions": 2 } }
          ]
        }
      ]
    }

Paths are relative to the manifest. Get the brief's hash with `(Get-FileHash brief.txt -Algorithm SHA256).Hash.ToLower()`
(PowerShell) or `sha256sum brief.txt`. `targetSeconds` and `aspect` are optional; when given, any cut that has a `scan` is
checked against them.

## What is refused (the whole set, with the reason, before anything is written)

- two cuts of one tool in a case, or **the same file twice** (byte for byte, across all cases);
- a cut made from **another brief** (its `briefSha256` differs) or declaring **another budget**;
- a cut that is the wrong shape for the brief (aspect off by more than 2%, length more than 10% off), when a scan says so;
- not a video file, an empty file, fewer than two or more than six cuts in a case, an unsafe case id, a repeated case;
- a clip whose own bytes (first and last 128 KB) **name a tool** ("Remotion", "HyperFrames", "Ensemble", or a system you
  named): a blind comparison needs clips without it. Re-export without metadata, or pass `--allow-metadata` to go on knowingly.
  This does not stop a clip from *looking* like its tool.

When counting: a form for another benchmark or key, one that names a clip or case that is not in the key, the same form or
the same reviewer twice, a reviewer id with odd characters. A **question that is not answered properly** (no reason, a score
that is not a whole number 1 to 5, a clip not scored, a case not reviewed) is **left out and listed**, never guessed and
never counted as a win.

## What the report says

- Per pair of tools and per question: wins for each side, **ties**, the mean score gap, an exact two-sided **sign test** on
  each reviewer's majority preference across cases. A **call** needs at least 3 decisive reviewers, p below 0.05 and agreement with the case totals. Even a unanimous panel needs six people to reach that threshold.
- The overall choice counts for the pairs that include the clip chosen (a "tie" counts as a tie for every pair).
- Mean score by tool, **measured facts** (from the scans, kept apart from the votes), what was **left out**, and the limits.

## What is never printed

File paths, the key's file name, and anything a reviewer wrote: only tool names, case ids, reviewer ids and counts.

## Limits

- Each person contributes at most one vote to a sign test. Even splits drop out. The tests assume independent reviewers and do not adjust for multiple comparisons. Treat results as exploratory for these specific briefs.
- A clip can show its tool by its look (a watermark, a typeface, a transition style); ask reviewers to say if they recognised one.
- Fairness depends on what the people who supply the cuts declare (brief, budget); the tool checks the declarations agree
  and the files differ, not that they are true.
- Fixture files and the synthetic reviewers in `scripts/checks/filmlab58.ts` are invented to test the rules. They are not data
  about any real tool.
