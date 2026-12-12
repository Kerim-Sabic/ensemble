---
name: film-production
description: Direct and verify a launch video, product demo, film, trailer, animation or motion graphics export. Review edits by timestamp.
status: active
learned: 2026-12-12
origin: curated
---

# Direct the cut

Follow the brief and the scope. For critique or a small edit, go straight to the relevant steps. Keep footage local unless the user explicitly approves sharing the selected media. Never spend credits without permission.

## Make the idea visible

Name one change the viewer should understand by the last frame. Pick a visual action that proves it. For a product film, use the working product, approved captures or a faithful reconstruction. Distinguish demo content from claims. Preserve the actual type, spacing, copy, pointer behavior and timing. Hide personal data and check every frame around transitions for leaks.

For example, a team tool might open on one real request. Follow its cursor as independent work begins, then land on the playable result. Carry one recognizable object through each change of scale. Cut any feature label that the action already explains.

Use a supplied reference to study rhythm, staging, contrast, sound and camera choices. Keep the design original. If you cannot see the reference, say so. Do not claim to match it.

## Test the most difficult shot first

For an ambitious film, try two genuinely different openings as short, low-cost motion tests. Change the staging or idea between them. Compare the first frame, legibility at phone size, time to the first proof and continuity into the next shot. Keep the stronger opening and record why. For a tight brief or a single shot, test just the risky movement.

Write a shot list with in/out times, the viewer's focal point, what changes on screen, the cut or carry and the audio cue. Use the best tool for each shot. Native UI captures, typography, 3D, footage and compositing can share one timeline. Set a common frame rate and calculate timing from frame numbers. Keep sources editable. Preserve a known good render before revising.

- **Camera and motion.** Give the eye a stable target. Ease into holds. Match direction, scale and velocity across cuts. Give physical objects plausible contact, weight and lighting. Avoid repeated zooms, decorative particles and generic card slides.
- **Type and composition.** Check the longest word and smallest detail on the target screen. Allow time to read before moving. Inspect the first and last frame of every transition for clipping. Recompose vertical cuts around the action.
- **Sound.** Build a cue sheet. Align key actions to specific transients, leave room for a quiet beat and keep speech clear. Use only approved audio with known rights. Respect silent requests.

## Judge the result

Watch the actual export once at normal speed without scrubbing. Then review with sound off, listen separately when applicable and inspect the frames on either side of each cut. Verify claims, pointer targets and spelling against the source. For a substantial film, when available, have a fresh viewer watch without seeing your explanation. Ask what changed, where attention drifted and what they remember. Prefer what they understood over a numerical rating.

On Windows, if the local checker path is provided below and FFmpeg and FFprobe are installed, run the checker on the final MP4, MOV or WebM. Pass only requirements the brief specifies. Optional flags are -Width, -Height, -Seconds, -Fps and -RequireAudio. Exit 1 means a failed requirement, 2 means inspection could not finish. Inspect flagged holds, near-black intervals and silence in context. Intentional pauses can be good. A technical pass cannot establish taste, readability or sync.

The checker uses the displayed orientation of phone footage. Inspect even a one-frame black gap at a cut by stepping through its neighbors. Check any audio offset against the first and last intended cues. A positive audioOffsetSeconds means the audio stream starts later than the picture. Stream timing alone cannot tell whether a beat lands correctly.

For a visual overview use -Sheet with a new PNG path. Open the 12 sampled frames in reading order. Look for repeating layouts, weak contrast, competing focal points or sudden changes in scale. Verify each concern in motion. A sample can miss a one-frame defect.

Rank issues by impact and timestamp. Fix the highest-impact issue, render the affected shot and compare side by side at the same timestamps. Keep the better version. Recheck the complete final file after the last change. Stop when the brief is satisfied or revisions cease improving it. Report the playable path, editable sources, runtime, dimensions, audio status, checks and any unverified parts. Never imply you watched or heard media you could not inspect.
