# Fidelity run: a real 1.5k-note Obsidian vault (2026-12-07)

The vault was only read. It was copied with `robocopy /E` into a scratch folder and the importer ran from that
copy into a fresh Cortex library, so the original was never open for writing. Sizes and counts below are rounded
on purpose.

| Check | Result |
|---|---|
| Size | about 1.5k notes, a few hundred attachments, about 230 MB, a few thousand files in all (including the Obsidian settings files) |
| Skipped | one file, the volatile `.obsidian/workspace.json` |
| Hash match, by the importer (read-back vs hash taken from the source) | every file matched |
| Hash match, `verify` (SHA-1 of both trees) | every file identical: 0 missing, 0 changed, 0 not imported |
| Hash match, independent (PowerShell `Get-FileHash -Algorithm SHA1`) | every file matched, 0 mismatches |
| Link resolution before and after | identical digest; about 20k links (nearly all to notes, a few hundred to files), 4 unresolved before and 4 after |
| `run` (copy + read-back + link parity) | about 10 s on a cold disk cache, about 2.4 s warm |
| `verify` (hash both sides + links) | about 4 s cold, about 1.6 s warm |
| `preview` | about 2.4 s cold (1.6 s of it the scan), under 1 s warm; it estimated 8 s for a run that took 9.6 s the first time |
| Peak memory (RSS, sampled every 100 ms) | about 120 MB |
| 1 GB single file (separate run) | 7.5 s, peak 85 MB, SHA-1 identical |

What the preview found in that vault: a hundred-odd images, some documents, a few archives, one PDF and one audio
file; 3 canvases and about 30 bases; a few hundred tags; over a hundred folders; 21 core plugins and no community plugins;
no Dataview blocks and no Templater tags (one inline Dataview-style query). No file-name problems, no case clashes,
longest path 213 characters. The 4 unresolved links were all in text that is not a real link (a template
placeholder, an example path, an ellipsis path, a math expression).

## Second run (after the scratch folder was deleted by someone else and had to be rebuilt)

A fresh copy of the vault (it had grown a little), the same steps, with the metrics the Cortex window needs. Same day.

| Check | Result |
|---|---|
| Read-back by the importer | every file matched; `verify` found every file identical |
| Notes, attachments, canvases and bases | all checked, all copied |
| Link resolution before and after | identical; 4 unresolved before and after |
| Vault untouched (fingerprint before and after the run) | true |
| `preview` / `run` / `verify` | 0.7 s / 2.4 s / 1.6 s (warm disk cache; the first run took 9.6 s) |
| Peak memory | about 120 MB |
| Orphan notes, notes over 256 KB, distinct unresolved targets | under 100, one (largest about 330 KB), 4 |
