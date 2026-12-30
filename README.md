<a href="docs/media/the-switch.md">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/hero-still.png" />
    <img width="100%" src="docs/media/hero.webp" alt="Ensemble. One brief, a whole team. Four builders and four critics lead to a page you can try in chat. Open the 30-second launch film." />
  </picture>
</a>

<h1 align="center">Ensemble</h1>

<p align="center">
  <strong>Put Claude, ChatGPT and Gemini on the same team.</strong><br/>
  Give the lead one task. Follow the handoffs. Try the result right in the reply.
</p>

<p align="center">
  <a href="https://github.com/Kerim-Sabic/ensemble/releases/latest"><strong>Windows app</strong></a> ·
  <a href="docs/GUIDE.md#on-a-mac-new-lightly-tested">macOS</a> ·
  <a href="docs/GUIDE.md">Guide</a> · <a href="CHANGELOG.md">What’s new in 9</a><br/>
  <a href="CONTRIBUTING.md"><strong>Contributing to Ensemble</strong></a> · <a href="AGENTS.md">Rules for coding agents</a><br/>
  <a href="docs/media/the-switch.md">Launch · 30s</a> ·
  <a href="https://raw.githubusercontent.com/Kerim-Sabic/ensemble/main/docs/media/the-switch.mp4">With sound</a> ·
  <a href="docs/media/ensemble-vertical.md">14s cut</a>
</p>

Ensemble is a free, open-source desktop app. Start with one account or bring several. One agent can trace a bug while another writes a test. A third can check whether the fix actually works. You can open any teammate’s conversation as it happens.

[Watch your agents work](#follow-the-work) · [New in 9](#new-in-9) · [Connect Vercel, YouTube and more](#connect-a-service-in-ensemble-7) · [Use Brave or Chrome](docs/GUIDE.md#use-your-own-brave-or-chrome) · [Connect Google AI Pro](docs/GUIDE.md#using-gemini) · [Review posts and ads](docs/GUIDE.md#social-accounts-and-ads)

## Try the film’s demo

[Setup · 18s](docs/media/lead-setup.md) · [MP4 with sound](https://raw.githubusercontent.com/Kerim-Sabic/ensemble/main/docs/media/lead-setup.mp4)

<a href="docs/media/lead-setup.md">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/lead-banner.png" />
    <img width="100%" src="docs/media/lead-banner.webp" alt="Let Astra 6.3 lead. Make lead changes to Leading on the ChatGPT account. Open the Windows setup walkthrough." />
  </picture>
</a>

1. [Download the Windows installer](https://github.com/Kerim-Sabic/ensemble/releases/latest) and [check it](docs/GUIDE.md#check-a-download) before you run it. It has no verified Windows publisher yet.
2. Choose **Try the demo team** on the welcome screen. Ensemble restarts with scripted agents. No sign-in or model allowance needed.
3. Under **Accounts** at the **bottom left**, choose **ChatGPT**, scroll to **Team lead** and select **Make lead**. When you see **Leading**, press <kbd>Esc</kbd>.
4. Start a **New chat**. Press **+** beside the message box and open **Model**. It may still say **GPT-6.1-Sol**. Under **Astra 6.3**, choose **Persistent reasoning**.
5. If you don’t see **Max · pinned**, press <kbd>Alt</kbd> + <kbd>U</kbd>. Check under **+** then **Model** that it still says **GPT-6.3-Astra · Persistent**. Send this prompt.

```text
/gocrazy Design a landing
page for Northwind with
a yearly price switch.
```

Follow real handoffs in **Team** at the top. In a narrow window, open the **Chat** menu first to find **Team**.

Back in **Chat**, find **Version B, the winner**. Switch to **Yearly** to see the price drop from $12 to $10 a month. Try **Preview a week → Fri** to see what’s on the calendar.

Northwind and its prices are fictional. The controls work in the demo. Live model choices and results depend on your accounts, tools and brief. [Explore the page’s source](src/main/providers/northwind.ts)

## Use your own Brave or Chrome

The [desktop app](https://github.com/Kerim-Sabic/ensemble/releases/latest) includes the extension. Click **Set up extension** after an update, or open **Connectors → Browser extension** anytime. Pair once to use your browser with Claude, ChatGPT and Gemini. [See the three setup steps](docs/GUIDE.md#use-your-own-brave-or-chrome).

Try asking, “Open example.com in a new tab in my browser, read the heading, then close just that tab.” The tab shows which agent is working. Click **View tab** in the extension to follow that agent. **Stop** pauses all agents in that browser and leaves your tabs open. Keep **Ask first** on to review access to each chat and actions on each site.

## Two quick walkthroughs

<p align="center">
  <a href="docs/media/astra-max-persistent.md"><img src="docs/media/astra-cover.png" alt="Astra 6.3, Max or Persistent? Open the 16-second tutorial." width="49%"/></a>
  <a href="docs/media/run-details.md"><img src="docs/media/run-cover.png" alt="Is the model stuck? Open the 14-second Run details tutorial." width="49%"/></a>
</p>

**[Which Astra setting? · 16s](docs/media/astra-max-persistent.md)** For one hard question, try **Max reasoning**. For a longer job with checks, try **Persistent reasoning** if offered. Both can use more allowance. [Max mode](docs/GUIDE.md#using-astra) is a separate choice about how the lead uses the team.

**[Is it still working? · 14s](docs/media/run-details.md)** The line above your message shows who is at work and for how long. Click the time for [Run details](docs/GUIDE.md#run-details) to check this computer without a model call. The check can tell you if the run is open locally. It can’t tell what the remote model is doing.

## Review the film in Studio

<a href="docs/media/studio-review.md">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/studio-still.png" />
    <img src="docs/media/studio.webp" width="100%" alt="Studio analyzing the Ensemble launch film locally. Select a cut on the measured timeline to jump to that moment." />
  </picture>
</a>

[Download the launch film](https://raw.githubusercontent.com/Kerim-Sabic/ensemble/main/docs/media/the-switch.mp4), open it in **Studio** and choose **Analyze**. Select a measured cut to jump there, then draft a time-stamped note. Local analysis needs FFmpeg and FFprobe. Review the results by eye, especially fades and intentional pauses.

[Studio walkthrough · 16s](docs/media/studio-review.md) · [All six films and transcripts](docs/media/README.md)

## Follow the work

The work opens beside your chat. **Live** shows each agent as it goes: the file it is writing, the command it runs, the page it reads. Drag the timeline back to any earlier moment. When the work ends, **Summary** shows what changed, what passed and where the time went.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/live-view-dark.png" />
  <img width="100%" src="docs/screenshots/live-view.png" alt="The Live view with the demo team: one agent writes a file in the large window, another works in a smaller one, and a timeline below shows who did what" />
</picture>

*Windows demo with example project activity. [How to watch the work](docs/GUIDE.md#watch-it-work)*

## New in 9

**Point at what should change.** A page the team made opens beside the chat. Click a spot, say what should be different, and send several marks at once. [Change a result](docs/GUIDE.md#change-the-result-by-pointing)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/result-beside-dark.png" />
  <img width="100%" src="docs/screenshots/result-beside.png" alt="The demo team's pricing page beside the chat, with two numbered pins on it and a box asking what should change" />
</picture>

- **Take it back.** **Undo changes** under the answer takes back what agents and commands changed in your folder. [Undo and its limits](docs/GUIDE.md#take-back-what-a-request-changed)
- **Start where you left off.** A new chat says what matters most now, then what needs you, what is at work and next steps for your folder. [The start page](docs/GUIDE.md#the-start-page)
- **Check the sources.** Links the team opened are numbered. Links nobody opened say so. [Sources](docs/GUIDE.md#check-the-sources)
- **Ask without stopping anyone.** Ask on the side while the team works, or press <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>Space</kbd> over any program. [Ask anytime](docs/GUIDE.md#ask-without-stopping-anyone)
- **Less waiting.** Agents start with the files your request is likely about, and reports reach whoever asked at once.
- **One card at the end.** What was made, what passed or failed, and what nobody has verified yet.

## Bring a real project

**Fix a bug**<br/>“Reproduce the checkout bug. Fix it in a branch and show me the regression test failing before the fix and passing after it.”

**Design a screen**<br/>“Build two directions for this sign-up page. Compare them at phone and desktop widths in light and dark. Let me try the stronger one.”

**Study a channel**<br/>“Analyze this YouTube channel. Compare breakouts with typical videos of similar age. Show the hook, story, palette and sound with timestamps. Say which clips you could actually watch.”

For a reusable channel study, type `/learn` followed by the channel URL. Supply dated counts and authorized clips when needed. [How comparisons work](docs/GUIDE.md#studying-a-youtube-channel)

**Prepare a social campaign**<br/>“List the channels I connected in Buffer. Draft a post for each in this chat. Compare last week’s campaigns in Meta Ads and point out which creative to test next. Leave everything unpublished.”

[Connect Buffer or Meta Ads](docs/GUIDE.md#social-accounts-and-ads). New connections start read-only. Changes through these connectors need a one-time desktop approval.

## Connect a service in Ensemble 7

<img width="100%" src="docs/screenshots/connectors-7.png" alt="Explore services in the demo team, with setup options for Vercel, YouTube, Linear, Notion, Figma and more." />

Open **Connectors → Explore services**. Search for what you want to do, such as “hosting” or “subscribers”. Choose which accounts can use the connection, then test it. Keep credentials in setup fields and out of chat.

| Service | What to bring | Try asking |
| --- | --- | --- |
| Vercel | A [token](https://vercel.com/account/tokens) scoped to your team and an optional team ID | Which production deployment failed most recently? |
| YouTube Public | A [YouTube Data API key](https://developers.google.com/youtube/v3/getting-started) | Compare the latest uploads on this public channel by views and age. |
| YouTube | Enable YouTube Data API v3, choose your [Desktop OAuth client JSON](https://developers.google.com/youtube/v3/guides/auth/installed-apps), then sign in with Google | Show my channel’s latest uploads and flag unusually strong performers. |

These three connections only read data. They cannot deploy or publish. YouTube statistics use your Google project’s API quota. A Google subscription alone won’t set up the API.

For **Linear, Notion, Figma, Sentry or Atlassian**, select the service and review its permissions in your browser. Your workspace may require administrator approval. For another compatible MCP server, paste its HTTPS address into search and review the destination before connecting. Only connect servers you trust.

## Before you connect an account

- **Windows 10 or 11, 64-bit.** The [macOS build](docs/GUIDE.md#on-a-mac-new-lightly-tested) has less testing and updates manually.
- **Live work uses your plan.** Messages and relevant files can go to your providers. Higher effort and bigger teams can use more allowance. [Costs](docs/GUIDE.md#what-it-costs) · [Data and permissions](docs/GUIDE.md#where-your-data-goes)
- **Start in a folder you trust.** Review the permissions for file changes and connected services. Use **Direct** when you want one account to handle the turn.

[Build from source](docs/GUIDE.md#build-from-source) · [What's new](CHANGELOG.md) · [Contribute](CONTRIBUTING.md) · [Security](docs/SECURITY.md) · [MIT](LICENSE) · [Brain mesh credits and licenses](src/renderer/src/components/cortex/graph/assets/brain/CREDITS.md)
