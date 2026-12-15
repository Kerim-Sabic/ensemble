# Ensemble on film

### [Go crazy ? 12 seconds](go-crazy.mp4)

The three lights spin together, the visor opens and a squadron climbs past the planet. At 6 seconds the camera turns to follow the pilots through a tunnel. They regroup into the Ensemble mark. This is the animation that plays **on send**. The real task starts underneath it.

The original [soundtrack](../../scripts/visual/launch-score.py) uses synthesized tones and filtered noise. Run `python scripts/visual/launch-score.py` with NumPy, SciPy and FFmpeg to rebuild it. There are no third-party samples.

The [editable scene](../../src/renderer/src/components/ultra/launch.ts) draws every frame in Canvas. To render it, run `node_modules/electron/dist/electron.exe scripts/visual/launch.cjs` from the Windows checkout with FFmpeg on PATH. The renderer writes a 720p60 MP4 under `.shots`. Use `--openings` for two silent opening studies.

[Try the demo](../../README.md#try-the-films-demo) · [Guide](../GUIDE.md) · [Windows download](https://github.com/Kerim-Sabic/ensemble/releases/latest)

Open a cover for the full silent animation and a timed transcript. Choose **MP4** for HD with music and sound effects. With reduced motion enabled, each animation opens on a still cover.

[![Watch The switch, a one-line brief turned into a working page.](hero-still.png)](the-switch.md)

**[The switch · 30s](the-switch.md)** · [MP4](https://raw.githubusercontent.com/Kerim-Sabic/ensemble/main/docs/media/the-switch.mp4)<br/>
Follow four builders, four critics and three judges, then try the winning page in chat.

**[The switch, vertical cut · 14s](ensemble-vertical.md)** · [MP4](https://raw.githubusercontent.com/Kerim-Sabic/ensemble/main/docs/media/ensemble-vertical.mp4)<br/>
The same handoff in a cut for phones.

## Recreate the demo

[![Set up the Windows demo with Astra 6.3 as lead.](lead-banner.png)](lead-setup.md)

**[Let Astra 6.3 lead · 18s](lead-setup.md)** · [MP4](https://raw.githubusercontent.com/Kerim-Sabic/ensemble/main/docs/media/lead-setup.mp4)<br/>
Make ChatGPT the lead, choose a model and pin Max. [Copy the demo prompt](../../README.md#try-the-films-demo).

<p align="center">
  <a href="astra-max-persistent.md"><img src="astra-cover.png" alt="Astra 6.3. Max or Persistent?" width="49%"/></a>
  <a href="run-details.md"><img src="run-cover.png" alt="Is it stuck? Open Run details." width="49%"/></a>
</p>

**[Max or Persistent? · 16s](astra-max-persistent.md)** · [MP4](https://raw.githubusercontent.com/Kerim-Sabic/ensemble/main/docs/media/astra-max-persistent.mp4)<br/>
Choose reasoning effort for one account independently of team mode.

**[Is it stuck? · 14s](run-details.md)** · [MP4](https://raw.githubusercontent.com/Kerim-Sabic/ensemble/main/docs/media/run-details.mp4)<br/>
Find the last update and check whether a run is still open on this computer.

## Review the result

[![Watch Studio land on the moment the price switch appears.](studio-still.png)](studio-review.md)

**[Find the pause · 16s](studio-review.md)** · [MP4](https://raw.githubusercontent.com/Kerim-Sabic/ensemble/main/docs/media/studio-review.mp4)<br/>
Open the launch film in Studio, jump to a cut and draft a note about a hold.

## Production credits

The films use Ensemble’s desktop demo, real Studio measurements and close-ups of the same controls. The edits compress time and add captions, camera moves, pointer highlights and the three-light animation. Northwind is an original illustration built with SVG. The music and effects were synthesized for these films without recorded samples, narration or third-party footage.

The original illustrations, score and edits are included under the [repository license](../../LICENSE). The typefaces [Inter](https://github.com/rsms/inter/blob/master/LICENSE.txt) and [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono/blob/master/OFL.txt) use the SIL Open Font License. Product names and marks belong to their respective owners.
