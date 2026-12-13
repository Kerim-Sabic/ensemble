# Is it stuck?

**[MP4 with sound](https://raw.githubusercontent.com/Kerim-Sabic/ensemble/main/docs/media/run-details.mp4)** · [Films](README.md) · [Ensemble](../../README.md)

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="run-cover.png" />
    <img width="348" src="run-details.webp" alt="Run details shows the same run before and after a local check and the arrival of a new tool signal." />
  </picture>
</p>

This demo skips over a minute of waiting. The local check asks Ensemble whether the turn is still open. The 14-second loop is silent. [Open the animation directly](run-details.webp) if you see the still cover.

## On screen

- **00:00** A minute passes without output from a demo agent. The film skips ahead between recorded states.
- **00:02** The bar shows how long it has been quiet and the total time the turn has been open.
- **00:05** Open **Run details**. A local check uses no model call.
- **00:08** Ensemble finds the run open on this computer. The remote model can still be quiet.
- **00:10** A new tool event resets the time since the last update. Total elapsed time keeps counting.
- **00:12** “Open the bar above your message.”

[Reading the activity bar](../GUIDE.md#run-details)

[Next film · Find the pause](studio-review.md) · [Production credits](README.md#production-credits)
