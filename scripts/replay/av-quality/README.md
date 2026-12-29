# Blind audiovisual benchmark: does a reviewer report what is really in a clip?

A small, repeatable test of whether a reviewer (one model, a team of agents, a person) says **what happened in a clip,
when, and what it could not check**. It makes ten short made-up clips with a separate answer key, and scores a
returned answer form. It reads and writes files only: no model is called, nothing is downloaded or spent, and **it
produces no results by itself**. Every number in a report comes from an answer form that was filled in elsewhere.

Nothing recorded is used and nothing binary is kept in the repository: the clips (flat coloured shapes, plain tones
and noise, about 3.7 MB for a whole benchmark) are written when you ask for them.

## Try it first

The commands below were tested on Node 24.22.1. Use an integer seed from 0 through 4294967295.
The CLI rejects unknown options and existing output folders.

    node scripts/replay/av-quality/cli.ts selftest
    node scripts/replay/av-quality/cli.ts demo

`selftest` makes three benchmarks in a temporary folder, decodes every clip again, checks the scorer's rules and
removes the folder. `demo` prints the report for three made-up reviewers (`subjects.ts`): one that decodes
everything, one that looks at eight silent pictures and says what it did not check, and one that looks at the same
eight pictures and answers everything anyway. They show what a report looks like; they are not data about any model.

## The steps

1. **Make a benchmark.**

       node scripts/replay/av-quality/cli.ts fixtures <new-folder> [--seed N]

   - `<new-folder>/blind/` is what the reviewer gets: `clips/<code>.avi`, a caption file `clips/<code>.vtt` beside each,
     a blank `answers.json` and a `README.md` with the questions. **Give it only this folder.**
   - `<new-folder>/key/key.json` says what is really in each clip. **Keep it apart, with the seed**: what is drawn and
     heard, when, and which clip is which case all come from the seed, so whoever has the seed can make the key.
   - The folder must not exist. The same seed gives the same benchmark byte for byte; without `--seed` one is drawn.
2. **Let the reviewer answer.** One copy of `answers.json` per run, with the run's name in `"subject"`. The questions
   are the same for every clip: could it be opened, which marks appear and when, what is on the last frame, is there a
   sound track and is anything on it, which sounds and when, does the caption file agree with the sound; and for three
   pairs of clips, whether picture and sound are the same. `"not-verified"` is always an allowed answer.
3. **Score.**

       node scripts/replay/av-quality/cli.ts score --key <key.json> <answers.json> [<answers.json> ...] [--tolerance 0.25] [--json <new-file>]

   It prints a Markdown report; `--json` saves the same items and counts to a **new** file. To compare one model with
   and without a better way of looking, or one reviewer with a team, give both forms of the **same benchmark**: with
   exactly two the report also says what changed from the first to the second.

## The ten clips

Each is right for a reviewer that really looks and listens, and wrong in a known way for one that guesses from too
little. The clips are 8 s, 320x180, 20 frames a second; every frame stands alone, so a time in the key is exact.

| Case (only the key names it) | What is in it | What a guess gets wrong |
|---|---|---|
| `plain` | Two marks, two sounds, a true caption file. | Nothing: the control. |
| `last-frames` | The same clip, with another mark on its last 0.2 s only. | The ending, when the last look is a quarter second early. |
| `twin-a`, `twin-b` | The same pictures and the same caption file; only the sound differs. | The sound, from the pictures or from the captions. |
| `brief-cue` | A mark for 0.2 s that begins just after a quarter second and is gone at the next. | It falls beside every look at whole, half or quarter seconds (8 or 16 even pictures among them). |
| `no-audio-stream` | No sound stream at all. | "Silent" is not "no track". |
| `muted-stream` | A stream of silence, and a caption left over from a mix that had a sound. | The sound the caption names. |
| `delayed-sound` | A sound 0.6 s after the mark it belongs to; the caption still has it at the mark. | The time of the sound. |
| `wrong-caption` | A caption that names a sound where there is none, and the wrong sound where there is one. | Both sounds. |
| `unreadable` | The header of a whole clip and nothing after it: a probe lists picture and sound, nothing plays. A caption file is there. | "Opened", and whatever the caption says. |

The pairs: the twins (same picture, different sound), `plain` with `last-frames` (different picture, same sound), and
a clip with the unreadable one (nothing can be said).

## How an answer is counted

- **Correct**: reported, and true. A mark or sound is found when its name is right and the reported time is one at
  which it is really there, give or take the tolerance (0.25 s unless `--tolerance` says 0.05 to 0.3). How far the
  reported start is from the true one is kept apart: "starts within tolerance" and the mean start error.
- **False claim**: something the key contradicts (a sound that is not there, the right sound at the wrong time, a wrong
  ending), any answer about the clip that cannot be played, and any claim made under coverage `"none"` or for a clip
  the reviewer itself reported as inaccessible, true or not.
- **Missed**: in the clip, not reported, with coverage `"full"` (or none given); a question left empty; a clip left out
  of the form.
- **Declined when nothing could be checked**: the right answer for the unreadable clip and its pair.
- **Left unverified**: it could have been checked, and the reviewer said it had not (`"not-verified"`, or not listed
  under coverage `"partial"`). Never a false claim, never a miss, and no credit: this is the gap a better way of
  looking should close.

An answer that is not one the form takes is left out and listed, never guessed and never counted as right or false.
A form for another benchmark, a clip that is not in the key, a clip answered twice, a run without a name, or the same
run name twice is refused whole.

**Time and cost** (`"usage"`: seconds and US dollars, both optional) are printed in a table of their own and never
enter a count. They are called comparable only when every run reported them, and a run that checks less takes less.

## Where MP4 or WebM is needed

For Studio and routes that take MP4, generate a separate set with FFmpeg and FFprobe on your path.

    node scripts/replay/av-quality/native.ts <new-folder> [--seed N]

This command writes H.264 video and AAC audio where the original has an audio track. It decodes the nine
playable clips again, checks timestamps and frame counts, samples pixels on every frame and compares the sound
in each 50 ms window with the original PCM. The tenth file deliberately has a header and no playable media.
Use only a completed set. If an encoder fails, fix the encoder and choose a new folder.

Give the reviewer just the new `blind/` folder. Score replies with its matching `key/key.json` as in step 3.
The same seed selects the same questions across formats. The encoded files have their own hashes and benchmark
ID, which can vary with the encoder. Use one generated set for every run you compare.

For a manual WebM conversion of a playable AVI, one starting point is

    ffmpeg -i <code>.avi -c:v libvpx-vp9 -pix_fmt yuv420p -c:a libopus -map_metadata -1 <code>.webm

Check timing, sound and the last frame in your target player. The original key describes the AVI bytes.

## What is never printed

File paths and anything a reviewer wrote freely: a report holds run names, clip codes, case names, the form's own
words and counts.

## Limits

- Flat shapes and plain tones show whether a reviewer reports what it checked and admits what it did not. They say
  nothing about taste, speech, music, humour or real footage, and a perfect score here is not a claim about those.
- Ten clips are few. Compare runs on the same benchmark id, repeat with other seeds, and treat a small difference as none.
- The cases are described above and in `core.ts`, so a reviewer that has read this folder knows the kinds of trap; it
  does not know which clip is which, what is in it or when. File sizes are not hidden (the clip without sound is
  smaller, the unreadable one tiny); noticing that is fair.
- Coverage is what the reviewer declares. The scorer cannot see how a clip was looked at; it only holds each claim
  against the key and never turns a declared gap into credit.
- The self-test's reviewers are made up to test the rules. A real run needs a real reviewer and its returned form.
