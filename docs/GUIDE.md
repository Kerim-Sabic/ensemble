# The Ensemble guide

[Ensemble](../README.md) · [What's new](../CHANGELOG.md) · [Download](https://github.com/Kerim-Sabic/ensemble/releases/latest)

[Start](#get-started) · [While it works](#watch-it-work) · [When it is done](#one-card-at-the-end) · [Change it](#change-the-result-by-pointing) · [Go back](#take-back-what-a-request-changed) · [What leaves](#what-leaves-your-computer) · [Your drive](#a-full-drive) · [Your team](#your-team) · [Cost](#what-it-costs) · [Data](#where-your-data-goes) · [Limits](#honest-limits) · [FAQ](#faq)

## What it does

You hand something over in your own words: a page, a letter, a plan, a fix in your project. The result opens beside the chat while it is still being made, and you watch it get better. If something fails on the way, it is repaired before anything is called done, and when that cannot be done you hear exactly what is missing.

Ensemble works with accounts you already have: Claude, ChatGPT, Gemini and Grok. One is enough. With more than one, they work as a team: one leads, hands pieces to the others and checks what comes back.

The app is free and runs on your computer. The AI itself runs at the company whose account you use: the work counts toward your plan there (with Claude you need Claude Pro or higher), and what you give it to work on, including what stands in your files, is sent to that company.

<picture>
  <img width="100%" src="screenshots/grows.png" alt="The demo team at work: the request and the lead's messages on the left, and on the right a pricing page under the heading Your pricing page is taking shape" />
</picture>

## Get started

1. **[Download the installer](https://github.com/Kerim-Sabic/ensemble/releases/latest)** for 64-bit Windows 10 or 11. It has no verified Windows publisher yet, so [check your download](#check-a-download) before you run it.
2. **Say what you want finished.** The first screen asks one question. Write one sentence, or press one of the examples, and press **Make it**.
3. **Read what it made,** beside the chat. Press **Change something** and click what should be different, or say it in the box below.

<img width="100%" src="screenshots/first-minute.png" alt="The first screen: What do you want finished today?, one box with a Make it button, and three examples beside it" />

**Which account does it?** If Claude’s or ChatGPT’s own program is already signed in on this computer (a tab open in your browser does not count), the screen names it and says what it counts toward. Otherwise it asks who should do it and takes you to that company's sign-in page. Your sentence is kept if the sign-in is broken off, the plan is used up or there is no network. Your first files are saved in **Documents**, in a folder named **Ensemble**, unless you choose another.

**No account yet?** The first screen can show you an example, marked as written beforehand. **Try the demo team** (in the **Ctrl+K** search) restarts Ensemble with scripted agents, with no sign-in and no cost.

If you work on programs, [Git for Windows](https://git-scm.com/downloads/win) helps Claude run commands. Otherwise you can skip it.

**Updates** download in the background. **Restart now** takes seconds. While agents work, choose **When the team is done** and Ensemble restarts by itself once nobody works and no question is open. A version that cannot start on your computer is not installed, and if one fails after a restart, the one you had comes back. To remove Ensemble, use **Windows Settings → Apps → Installed apps**. Your chats, notes and settings stay in `%APPDATA%\Ensemble` until you delete that folder.

### On a Mac (new, lightly tested)

1. From the [latest release](https://github.com/Kerim-Sabic/ensemble/releases/latest), download `Ensemble-<version>-arm64.dmg` for Apple silicon or `Ensemble-<version>-x64.dmg` for an Intel Mac. [Verify the download](#check-a-download).
2. Open the disk image and drag Ensemble into Applications. The build lacks Apple notarization, so macOS may ask you to approve it.

A Mac has no computer control and no automatic updates. **Settings → General → Software updates → Mac downloads** opens the latest release. Where this guide says **Alt**, press **Option**. If the window stays grey, try **Reload window**, or quit and run `open -a Ensemble --args --disable-gpu` once. If it is still blank, include your macOS version, chip and the recent lines of `~/Library/Application Support/Ensemble/data/ensemble.log` in your report, without personal information.

<a id="the-start-page"></a>

## The start page

Ensemble has four places. **Home** is where you start, and where you see everything at once. **The work** is a chat with what it makes beside it. **Memory** is what the team keeps. **Settings** is the rest. [Where everything went](four-places.md) lists every place, page, key and command of before.

Home opens with what was made last, large, and one button for what to do with it. Under it stand what **needs you** and what is **at work now**, each only when there is something in it. An OK that is waiting stands beside the thing it is about, and a job that was cut short offers to carry on. Under the message box you see the folder and how much the team may do. Just start typing: the letters land in the box.

At the top right are the three pages of Home. **Today** is this one. **Running** (**Ctrl+0**) shows every chat at work and what runs by itself, with **Stop everything**. **Made** holds everything the team has made, by day, with a search.

**What you started elsewhere** is here too. **Go on with something from another app** lists your conversations from Claude Code, Codex, Gemini and Grok on this computer, by project. Choose one and **Go on here**. Nothing is changed in the other app, and nothing comes in unless you choose it.

**Add files** by dropping them anywhere in the window, pasting a picture, or **+** → **Attach files**. Nothing is sent until you press **Send**.

<a id="watch-it-work"></a>

## While it works

The result opens beside your chat as soon as there is a first version, and improves in place. Its heading says it is taking shape and who is on what. The chat stays short meanwhile.

At the top right stand **Result**, **Live** and **Sources**, each only when there is something to see. **Ctrl+1** is the chat alone, **Ctrl+2** Live, **Ctrl+3** the Result, **Ctrl+4** the team and **Ctrl+5** the Sources. Ensemble does not take away a view you picked. To open the work only yourself, turn off **Settings → General → Open the work beside the chat**.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/live-view-dark.png" />
  <img width="100%" src="screenshots/live-view.png" alt="The Live view with the demo team: one agent writes a file in the large window, another works in a smaller one, and a timeline below shows who did what" />
</picture>

**Live** shows each agent as it goes: the file being written, the command and what it prints, the page it reads. **Team**, in Live, shows who works for whom, as a **Map**, a **List** or side by side.

<a id="choices"></a>

**Choices while it works.** When a job could go two ways, a small card shows both and which one the team goes on with. It never waits for you. Pick the other one now or later, and the team changes what rests on it. What cannot be undone is never offered this way: it is asked first.

**When it needs your OK,** you see the reason and the exact command, on your phone too. Where there is a simple question, one press or the keys **1** to **4** answer it, and you have 5 seconds to take that back. A soft sound tells you when you are needed and when work is finished; **Settings → General → Notice sounds** turns it off. The taskbar shows how far the work is.

**Say something at any time.** A message you send while an agent works reaches that work at its next step. To wait for the reply instead, press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>Enter</kbd>. Under a waiting message, **Send now** puts it into the work under way.

**Stop** with the stop button or <kbd>Esc</kbd>. When that would stop more than one agent, Ensemble asks first. Files already written are kept.

<a id="run-details"></a>

**Is it still working?** The line above your message says who is on what and how long it has taken. Click the time for **Run details**: the account, the model, the last sign of life and **Check again**, which costs no allowance. If an agent repeats the same failing step with nothing changed, it is told once to step back, and then somebody else takes a look.

**Say when you need it.** Open the way of working (it says **Auto**) and choose a time under **Ready in**. The team does what matters most first and says what is left.

<!-- open: hand it over and sleep (Compose): what goes on after a restart, sleep or an outage, and the page in the morning -->
<!-- open: what is running (Hello): everything that runs, in one place, with "Go on without waiting" and "Stop" -->
<!-- open: honest about use and time (GraphFix): who has room before the start, steps instead of arrival times -->
<!-- open: "You decide" (Eye): work to the end without a question, and the list of choices at the end -->
<!-- open: much smarter orchestration (Main): how the shape of the work is chosen, steering while it runs -->

<a id="one-card-at-the-end"></a>

## When it is done

The thing that was made is put in front of you: the page, the document, the picture. The start page, the page about your time away and your phone show the thing itself.

Under the answer, one card says what was made, how long it took, what passed or failed, and what nobody has verified. A button beside such a point writes the next request into the box. You press **Send**.

**What fails is repaired first.** When the lead has answered, Ensemble looks at its own record of the request. A failed test, a broken page or an unfinished part sends the team back before anything is called done. It goes on while it gets somewhere, changes its way once when it does not, and then ends with what still fails, what was tried and what it needs from you. To stop it, say "leave it". Repairs use allowance.

Pages and programs the team shows are also opened out of sight, at phone and desktop width, and the agent is told what is broken. This does not judge how a page looks.

**Take it with you.** Drag a result out to the desktop, a folder or a mail. A copied answer comes clean.

<!-- open: do it once and keep it as a button (Saver) -->

<a id="change-the-result-by-pointing"></a>

## Change it by pointing

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/result-beside-dark.png" />
  <img width="100%" src="screenshots/result-beside.png" alt="The finished pricing page beside the chat, with a Change something button above it and the card under the answer" />
</picture>

Press **Change something**, then click a spot or drag over an area, and say what should be different. You can try a size, a colour or other words on the page first. **Keep** holds a change, and **Ctrl+Enter** sends all your marks in one message. In an answer, select words and choose **Ask about this** or **Change this**.

A page loads only its own files unless you allow the web for it in its menu. The same menu opens it in your browser or shows the file in its folder.

**Point and talk.** While you point, press **Speak** (**Alt+V**), click one thing after the other and say what should change. What you say after a click belongs to that thing, and you can correct it by typing. **Escape** switches the microphone off. Nothing is sent until you press **Send**, and your voice never leaves this computer.

<a id="take-back-what-a-request-changed"></a>

## One line of time

<img width="100%" src="screenshots/line-of-time.png" alt="A letter beside the chat, and under it one line with three moments: before you began, the letter, and one change to it" />

Under the result, every moment stands on one line: before you began, and after each thing you asked for. Click a moment to see the thing as it was then. **Go back to here** first says what it would do and what it would leave alone, and writes nothing until you agree. What came after stays on the line, so you can go forward again. **What changed, as text** shows every line. **The team's work** widens the line to show who did what. **Go back** under an answer leads to the moment just before that request.

- Files that may hold your own changes are not touched unless you tick them.
- Wait until nobody is working in that folder.
- **Not covered:** files your `.gitignore` leaves out (such as `.env` and `node_modules`), files over 5 MB, work you add from a task's own copy, and what a command changed somewhere else, such as at a service. A home folder, a whole drive, or a very large folder without Git has no way back. The card then says so.
- Copies stay on your computer for 14 days. The switch is **Settings → Memory and storage → Keep a way back**, on by default.

## What leaves your computer

**Going out.** A mail, a message or a post that the team wants to send through a connected service waits in a tray, exactly as it will leave: to whom, what, and what goes with it. **Let it send this** or **Don't send**. **Always let this kind go** stops asking for that one kind. The sidebar says how many things wait; **Going out** is also in the **Ctrl+K** search. This holds also at **Full access**.

<img width="100%" src="screenshots/going-out.png" alt="The Going out tray in the demo: a mail and a message, each shown whole with Let it send this and Don't send" />

**Commands that reach far.** Before a command that would delete outside the job's folder, change the system, rewrite shared history or send files away, you are asked in one sentence.

**Copies first.** A file that the line of time could not bring back is copied before an agent changes it, and can be put back with one press. Under **Settings → Memory and storage → Always keep these folders**, add folders whose files are always copied first and where deleting always asks.

This is a safety net, not a wall. What a program changes or sends while it runs by itself is not always seen.

## Answers you can use

Replies can hold charts, tables, comparisons, calculators and forms. The buttons under an answer are next messages you may want to send, and what a button says is exactly what is sent.

- A chart made from a file says which file and when it last changed, and **Bring up to date** reads it again.
- Move a slider or tick a list, and **Goes along** above the box shows what your next message tells the team. The **x** leaves it out.
- Click a bar and **Ask about** it. The **...** menu copies a chart as a picture or as rows for a spreadsheet.
- A small tool or game runs in a locked box with no network and no files. It can suggest a message, and you decide whether to send it.

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/live-answers-chart-dark.png" /><img width="49%" src="screenshots/live-answers-chart.png" alt="A reply with a bar chart of sign-ups by plan" /></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/live-answers-calc-dark.png" /><img width="49%" src="screenshots/live-answers-calc.png" alt="A reply with a mortgage calculator and a chart of the monthly payment by rate" /></picture>
</p>

<a id="check-the-sources"></a>

**Check the sources.** A link someone on the team opened gets a number; point at it to see who opened it and when. A link nobody opened says **not verified**. A number means the page was opened, not that it is right. **Sources** lists what an answer used.

<a id="ask-without-stopping-anyone"></a>

## Ask without stopping anyone

While the team works, press <kbd>Alt</kbd>+<kbd>Enter</kbd> or type `/side` to ask about the chat. The work never sees the question, though the answer uses allowance. **Take into the chat** brings it along.

Over any program, <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>Space</kbd> opens a small bar. You can speak, paste or drop files, and **Show it my screen** attaches the screen only when you choose. Turn the key off in **Settings** with **Ask from anywhere**.

## A full drive

Ensemble keeps an eye on the free space. When a drive runs low, it clears its own finished leftovers so that work can go on, and says so in one sentence. When a new project or a big download is about to start, it looks for room first.

<img width="100%" src="screenshots/on-this-computer.png" alt="Settings, Memory and storage, in the demo: how full each drive is, what other programs keep that comes back by itself, and what is yours to decide" />

**Settings → Memory and storage** says what fills your drives, in three groups. What other programs keep and can fetch again is cleaned with their own commands, when you press **Clean** or switch on **Always**. What is **yours to decide**, such as large files or a project's installed packages, Ensemble never touches by itself. Ensemble's own copies and records stay within one limit, and the oldest go first.

Coding tasks work in their own copies of your project. Removed copies keep what your project's history does not have, such as an `.env` file, for 30 days, and **Bring back** restores it.

<a id="choose-a-lead"></a>
<a id="claude-chatgpt-or-both"></a>

## Your team

Under **Accounts** at the bottom left, **+** adds an account. Open one and choose **Make lead** under **Team lead**; the lead is who you talk to in a new chat. **+** → **Model** beside the message box shows what that account offers, and **Refresh models** asks again. A choice of model also holds for Claude's hidden helpers, and you are warned before a change that costs a lot.

| Account | Runs through | Good to know |
|---|---|---|
| **Claude** | Claude Code | Claude Pro or higher. Reads pictures and PDFs. |
| **ChatGPT** | Codex | Can make pictures. Models with video and sound support can review clips. |
| **Gemini** | Google's Antigravity CLI | Shares one Google sign-in with that program. Takes films and PDFs of up to 20 MB each, where its program says it can. |
| **Grok** | Grok Build | **New and not yet tried with a real account.** SuperGrok or X Premium+. |

<a id="using-gemini"></a>

**Using Gemini.** Choose **Gemini** when you add an account and follow the setup. On supported Windows PCs Ensemble can download Google's program and check it. Signing out here also signs that program out. A Google Cloud project as its sign-in is billed to that project, so check which one it uses. Gemini leads or helps only in chats you attend.

**Using Grok.** Choose **Sign in with Grok** and follow the page that opens. Grok needs a project folder, and asks before risky edits. It works only in chats you attend. **Send work to Grok Bot** is the other way: your words are passed to your Bot's app.

<a id="using-astra"></a>

**Using Astra.** In a chat with a ChatGPT lead, open **+** → **Model** and pick **Max reasoning** for one hard question or **Persistent reasoning**, if offered, for a long job with checks. Both use more allowance. **Direct** under **More ways** keeps one model on the work.

### Ways to work

- **Auto** fits most requests. **Quick** keeps the answer short. **Max** uses more of the team (<kbd>Alt</kbd>+<kbd>U</kbd> keeps it for the chat).
- Under **More ways**: **Plan first** shows the plan for your OK, **Thorough** adds a review, **Council** compares independent answers, **Deep research** checks sources.
- **Goals** work until a stated outcome is checked: `/goal all tests pass and the build is green`.
- **Loops** repeat a request: `/loop 10m check whether the deploy is live`.
- **Go crazy**, with Max pinned, starts a message with `/gocrazy` and lets larger groups build, criticise and judge.

<a id="what-it-costs"></a>

### What it costs

Ensemble has no fee. Work counts toward the plan of the account that does it. Ensemble gives agents less to read at the start and keeps long output out of the conversation: six made-up jobs used about a quarter less allowance than in 9.0.1 (10 to 52%, depending on the job), with results just as good. A large Claude conversation that rests is kept at hand with one tiny question before the hour is over, at most three times, and only on a plan with room to spare: taking it up later then costs a fraction. A larger team and higher effort still use more.

A dollar figure is what the work would cost at API prices. **Covered by your plan** means it is only for comparison; **extra usage** or **API** means it can add to your bill.

**When an account runs out,** another with room takes over: a teammate's task moves, and a lead hands over at the end of a reply and offers **Hand back** later. When nobody has room, the work waits and goes on by itself. The switch is **Hand over when an account runs out**.

## Connect things

**Settings → Connected apps → Explore more** searches by what you want to do. New connections start with only the accounts you choose.

- **Vercel** reads projects and deployments. It needs a [token](https://vercel.com/account/tokens) for your team.
- **YouTube Public** needs a [YouTube Data API key](https://developers.google.com/youtube/v3/getting-started). **YouTube** (your own channel) needs a Google [desktop OAuth client](https://developers.google.com/youtube/v3/guides/auth/installed-apps) and a sign-in.
- Other MCP services: paste the HTTPS address, check the domain and review the consent page.

<a id="train-and-render-in-google-colab"></a>

**Google Colab.** Agents can run code in a notebook at Google, with a GPU when your Colab has one. Install [uv](https://docs.astral.sh/uv/getting-started/installation/), then **Connected apps → Google Colab**. You are asked once in each chat. Save the notebook to Drive before you close it.

<a id="social-accounts-and-ads"></a>

### Social accounts and ads

**Connected apps → Social & ads** connects [Buffer](https://developers.buffer.com/guides/integrations/mcp.html) or [Meta Ads](https://www.facebook.com/business/tools/ads-mcp-server). Leave **Read only** on, or choose **Ask before changes**: each change then needs your OK on this computer, also at Full access. Ads can spend money. Check amounts, currency and dates before you approve.

<a id="use-your-own-brave-or-chrome"></a>

### Your own Brave or Chrome

Agents have a browser of their own. To let them use yours, with your sign-ins:

1. **Settings → Permissions → Your browser** → choose Brave or Chrome, open `brave://extensions` or `chrome://extensions` and turn on **Developer mode**.
2. **Copy folder path**, then **Load unpacked** in the browser and paste it.
3. **Get a pairing code** and paste it into the extension.

**Let the team use your browser** starts at **Ask first**: once per chat and again for each new site. **Always** and **Full access** skip that. Agents never type into password boxes. They see what is on the pages they work in, so close tabs that are private. **Stop** on a tab stops all agents in that browser.

**Computer control** (Windows only), for what exists only in an app's window, asks first, and <kbd>Esc</kbd> stops it.

## Memory

Ensemble searches your notes before a request, and a chat that had substance leaves a note behind. It uses your Obsidian vault, or makes one. **Memory**, in the sidebar, has three pages: **Remembered** is what the team keeps from one chat to the next, **Notes** are the notes themselves, and the **Map** shows how they hang together and what was studied.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/what-i-learned-dark.png" />
  <img width="100%" src="screenshots/what-i-learned.png" alt="Remembered: what the team keeps, each with where it came from and a way to forget it" />
</picture>

Every note says where it came from: your own words, a check that passed, or an agent's guess, which waits for your yes. **Forget** removes it everywhere. `/learn how to …` studies a topic; **Watch in Memory** shows the pages it opens, and nothing becomes a skill without its check. The timeline under **Memory → Map** shows what changed on which day.

<a id="watches-and-the-inbox"></a>

## Watches and your phone

**Watches** look for you: on a schedule, at failed builds, new issues, a web page or a folder. Ask in plain words or type `/watch`. A look uses no model unless something changed. Unattended runs keep to [stricter rules](SECURITY.md): their own folder, sites you approve, and nothing goes out without your OK. They stand under **Home → Running**, with what they found.

**While you were away** is one short page: **Needs you**, **Went wrong**, **Got done**.

**Your phone:** turn on **Phone and remote** in Settings and scan the code. Follow chats, write to the lead, stop, approve or deny. It works on the same Wi-Fi, over a private network such as Tailscale, or through [a relay on your own Cloudflare account](../relay/README.md), encrypted end to end. It has not been tried on a real iPhone, and the Cloudflare relay only through a stand-in.

<!-- open: two people on one project (Duo) -->

## Video, sound and channels

<a id="review-a-cut-in-studio"></a>

**Studio.** Open a local cut and press **Analyze**. With FFmpeg and FFprobe it measures cuts, still and black stretches, silence and levels. Check the marks yourself. [See it](media/studio-review.md).

**Clips and sound.** Attach a file. Nothing is uploaded until you approve it for that message: **Native review** for MP4 or WebM with a ChatGPT model that supports video, **Let it hear** for sound. **Full timeline + sound** looks closer and uses much more. No review promises uninterrupted playback, and the reply names gaps it can detect.

<a id="gemini-media-review"></a>

**Gemini media review.** **Connected apps → Gemini media review** takes a Gemini API key and lets any chat ask about public YouTube links, direct media links and recordings. What you select goes to Google under [its terms](https://ai.google.dev/gemini-api/terms) and [prices](https://ai.google.dev/gemini-api/docs/pricing).

**Watching a YouTube link.** Without that key, agents can sample frames and read captions in a separate, signed-out, muted player. Say *work offline* to keep everything local.

<a id="studying-a-youtube-channel"></a>

**Study a channel.** `/learn https://www.youtube.com/@HANDLE` compares popular and typical uploads of the same kind and age. It cannot prove why a video did well, and the team should say what it could actually watch.

<a id="where-your-data-goes"></a>

## Where your data goes

- There is no Ensemble sign-up and no Ensemble server.
- Chats, memory and settings stay on your computer, in `%APPDATA%\Ensemble` (on a Mac `~/Library/Application Support/Ensemble`). Connector keys are encrypted with your account.
- The company behind each agent receives what that agent needs for its work: your messages, files, results and pages. Its terms apply.
- A connected service receives what is asked of it and what you let go out.
- Updates come from this repository's releases.

<a id="check-a-download"></a>

### Check a download

- **Checksum:** compare with the line in `SHA256SUMS.txt`. Windows: `Get-FileHash .\Ensemble-Setup-<version>.exe`. macOS: `shasum -a 256 Ensemble-<version>-arm64.dmg`.
- **Where it was built:** `gh attestation verify Ensemble-Setup-<version>.exe --repo Kerim-Sabic/ensemble`.
- **What is inside:** `ensemble-<version>.spdx.json` lists every package.

[How releases are signed](RELEASING.md).

## Honest limits

- Windows first. The Mac version is new and lightly tested.
- Grok has not been tried with a real account. Much of 10.0 was tested with a stand-in for the AI.
- AI makes mistakes. **Tests passed** means the tests that ran passed.
- Agents act in your folders. You choose per chat how much they may do.
- The installers carry no verified publisher.
- How many accounts you may run, and how, is between you and each company.

## FAQ

**Do I need an API key?** No. You sign in with each company's own sign-in. Only Gemini media review and YouTube Public ask for a key.

**Does it work with only one account?** Yes.

**Can I try it without an account?** Yes: an example on the first screen, or **Try the demo team**.

**Will it use up my plan?** A large team uses more. Start with **Auto**, and choose **Direct** to keep a request with one account.

Ideas and problems are welcome in [Issues](https://github.com/Kerim-Sabic/ensemble/issues). Report security problems [privately](SECURITY.md).

## Build from source

```bash
git clone https://github.com/Kerim-Sabic/ensemble.git
cd ensemble
pnpm install
pnpm dev        # run with hot reload
pnpm dist       # build the installer into dist/
```

`ENSEMBLE_DEMO=1` runs the app with its scripted demo team. `pnpm auto-test` checks the engine against it. See [CONTRIBUTING.md](../CONTRIBUTING.md).

## License

[MIT](../LICENSE)

The brain mesh on the Map in Memory has its own CC BY-SA 4.0 license. Cortex after "Brain for Blender" by Anderson M. Winkler (brainder.org), CC BY-SA 3.0, as adapted by Z-Anatomy (CC BY-SA 4.0). Deep structures, brainstem and cerebellum from BodyParts3D, © The Database Center for Life Science, CC BY 4.0. See [brain model credits](../src/renderer/src/components/cortex/graph/assets/brain/CREDITS.md).
