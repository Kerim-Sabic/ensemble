<a href="docs/media/the-switch.md">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/hero-still.png" />
    <img width="100%" src="docs/media/hero.webp" alt="Ensemble. One brief, a whole team. Four builders and four critics lead to a page you can try in chat. Open the 30-second launch film." />
  </picture>
</a>

<h1 align="center">Ensemble</h1>

<p align="center">
  <strong>Put Claude and ChatGPT on the same team.</strong><br/>
  Give the lead one task. Follow the handoffs. Try the result right in the reply.
</p>

<p align="center">
  <a href="https://github.com/Kerim-Sabic/ensemble/releases/latest"><strong>Windows download</strong></a> ·
  <a href="docs/GUIDE.md#on-a-mac-new-lightly-tested">macOS</a> ·
  <a href="docs/GUIDE.md">Guide</a><br/>
  <a href="docs/media/the-switch.md">Launch film · 30s</a> &nbsp; · &nbsp;
  <a href="docs/media/ensemble-vertical.md">Vertical · 14s</a>
</p>

Ensemble is a free, open-source desktop app. Start with one supported Claude or ChatGPT account, or connect several. One agent can trace a bug while another writes a test. A third can check whether the fix actually works. You can open any teammate’s conversation as it happens.

## Try the film’s demo

1. Install Ensemble and choose **Try the demo team** on the welcome screen. No sign-in or model allowance needed.
2. In a new chat, press **Alt+U** on Windows to pin **Max**. Send this request.

   > `/gocrazy` Design a landing page for Northwind with a yearly price switch.

3. Open **Team → Network** to follow the work. Back in chat, switch **Monthly** to **Yearly** in the winning page. Try **Preview a week** and pick Friday.

Northwind is fictional and the demo agents are scripted. You can try the controls yourself. Live results depend on your accounts, tools and brief.

[Explore the page’s source](src/main/providers/northwind.ts) · [Download the launch film with sound](https://raw.githubusercontent.com/Kerim-Sabic/ensemble/main/docs/media/the-switch.mp4)

## Two quick walkthroughs

<p align="center">
  <a href="docs/media/astra-max-persistent.md"><img src="docs/media/astra-cover.png" alt="Astra 6.3, Max or Persistent? Open the 16-second tutorial." width="49%"/></a>
  <a href="docs/media/run-details.md"><img src="docs/media/run-cover.png" alt="Is the model stuck? Open the 14-second Run details tutorial." width="49%"/></a>
</p>

**[Which Astra setting? · 16s](docs/media/astra-max-persistent.md)** For one hard question, try **Max reasoning**. For a longer job with checks, try **Persistent reasoning** if offered. Both can use more allowance. [Max mode](docs/GUIDE.md#using-astra) is a separate choice about how the lead uses the team.

**[Is it still working? · 14s](docs/media/run-details.md)** The bar above your message shows elapsed time and the last update. Open [Run details](docs/GUIDE.md#run-details) to check this computer without a model call. The check can tell you if the run is open locally. It can’t tell what the remote model is doing.

## Review the film in Studio

<a href="docs/media/studio-review.md">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/studio-still.png" />
    <img src="docs/media/studio.webp" width="100%" alt="Studio analyzing the Ensemble launch film locally. Select a cut on the measured timeline to jump to that moment." />
  </picture>
</a>

[Download the launch film](https://raw.githubusercontent.com/Kerim-Sabic/ensemble/main/docs/media/the-switch.mp4), open it in **Studio** and choose **Analyze**. Select a measured cut to jump there, then draft a time-stamped note. Local analysis needs FFmpeg and FFprobe. Review the results by eye, especially fades and intentional pauses.

[Studio walkthrough · 16s](docs/media/studio-review.md) · [All films and transcripts](docs/media/README.md)

## Bring a real project

**Fix a bug**<br/>“Reproduce the checkout bug. Fix it in a branch and show me the regression test failing before the fix and passing after it.”

**Design a screen**<br/>“Build two directions for this sign-up page. Compare them at phone and desktop widths in light and dark. Let me try the stronger one.”

**Study a channel**<br/>“Analyze this YouTube channel. Compare breakouts with typical videos of similar age. Show the hook, story, palette and sound with timestamps. Say which clips you could actually watch.”

For a reusable channel study, type `/learn` followed by the channel URL. Supply dated counts and authorized clips when needed. [How comparisons work](docs/GUIDE.md#studying-a-youtube-channel)

## Before you connect an account

- **Windows 10 or 11, 64-bit.** The installer has no verified Windows publisher yet. [Check the download](docs/GUIDE.md#check-a-download). The macOS build has less testing and updates manually.
- **Live work uses your plan.** Messages and relevant files can go to your providers. Higher effort and bigger teams can use more allowance. [Costs](docs/GUIDE.md#what-it-costs) · [Data and permissions](docs/GUIDE.md#where-your-data-goes)
- **Start in a folder you trust.** Review the permissions for file changes and connected services. Use **Direct** when you want one account to handle the turn.

[Build from source](docs/GUIDE.md#build-from-source) · [What's new](CHANGELOG.md) · [Contribute](CONTRIBUTING.md) · [Security](docs/SECURITY.md) · [MIT](LICENSE) · [Brain mesh credits and licenses](src/renderer/src/components/cortex/graph/assets/brain/CREDITS.md)
