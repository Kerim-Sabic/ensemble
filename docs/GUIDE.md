# The Ensemble guide

[Ensemble](../README.md) · [Films](media/README.md) · [Download](https://github.com/Kerim-Sabic/ensemble/releases/latest)

Some older screenshots show Max mode under its previous name, Ultra.

[Start here](#get-started) · [Start page](#the-start-page) · [Ways to work](#ways-to-work) · [Watch it work](#watch-it-work) · [Change a result](#change-the-result-by-pointing) · [Undo](#take-back-what-a-request-changed) · [Sources](#check-the-sources) · [Ask anytime](#ask-without-stopping-anyone) · [Gemini](#using-gemini) · [Astra](#using-astra) · [Run details](#run-details) · [Social & ads](#social-accounts-and-ads) · [Studio](#review-a-cut-in-studio) · [Study a channel](#studying-a-youtube-channel) · [Inbox](#watches-and-the-inbox) · [Phone](#your-phone-from-anywhere) · [Memory](#what-i-learned) · [Cost](#what-it-costs) · [Data](#where-your-data-goes) · [Limits](#honest-limits) · [FAQ](#faq) · [Build](#build-from-source)

## What it does

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/ultra-answer-dark.png" /><img width="49%" src="screenshots/ultra-answer.png" alt="The lead's final answer: which version won both judging rounds, the score table, what was merged and what was checked" /></picture>
  <img width="49%" src="screenshots/mission-control.png" alt="Mission control: every chat the team is working in, who is busy, and each account's allowance" />
</p>

**An answer you can check.** In the demo, the lead explains which version won and what the team verified.

**Mission control** (**Ctrl+0**) holds four tabs. **Now** shows what waits for you, the chats at work and each account's allowance. **Inbox** holds everything that needs you and what your watches found. **Watches** lists what is being watched, and **Usage** what the team has used.

<p align="center">
  <img width="49%" src="screenshots/voices.png" alt="Choosing between voice samples inside a question" />
  <img width="49%" src="screenshots/connectors.png" alt="Connectors" />
</p>

**Preview the work.** Play a voice sample or compare images and videos inside the conversation.

**Connectors.** Search by service or tool, test the connection and check which accounts have access. A list of named accounts stays fixed. Choosing all accounts includes future connections.

It also has memory in your Obsidian vault, a browser for every agent, computer control with your OK, a way to take back what a request changed, and approvals as cards that show the exact command. [More below](#everything-else).

## How it works

```mermaid
flowchart LR
  you(["You"]) -- "one message" --> lead
  subgraph pc ["Ensemble, on your computer"]
    lead["Lead<br/>plans, hands out, checks"] -- "task" --> agents["Agents<br/>research, build, judge"]
    agents -- "task" --> helpers["Helpers<br/>critic, tester, fact-checker"]
    helpers -. "report" .-> agents
    agents -. "report" .-> lead
  end
  pc ==> cloud[("Models at Anthropic, OpenAI and Google<br/>via Claude Code, Codex and Antigravity CLI")]
```

Claude accounts use the [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview) and Claude Code. ChatGPT accounts use Codex. Gemini uses [Google Antigravity CLI](https://antigravity.google/docs/ide/extensions/acp/). Ensemble routes briefs and reports between accounts and gives the team a shared board. The lead can ask a teammate a question, hand off a task or bring in a reviewer. The providers receive the context needed for their work. See [where your data goes](#where-your-data-goes).

## Get started

1. **[Download the installer](https://github.com/Kerim-Sabic/ensemble/releases/latest)** for Windows. It has no verified Windows publisher yet. [Check your download](#check-a-download) before you run it.
2. **Try the demo team** for a scripted walkthrough with no account. For live work, sign in with Claude, ChatGPT or [Gemini](#using-gemini). You can select supported accounts already on the computer. Windows setup can install the Claude and Gemini helpers when needed.
3. **Start a chat** in a project folder you trust. Open **Team** at the top to follow the handoffs. In a narrow window, find **Team** in the **Chat** menu. Try a small task first, such as finding the command that runs your tests. Check the permission level before asking for changes.

Use 64-bit Windows 10 or 11. [Git for Windows](https://git-scm.com/downloads/win) helps Claude run commands. On Windows the app can download updates in the background. The logo and **Settings → Software updates** show progress. When ready, choose **Restart now** to install and reopen Ensemble, or choose **Later**. Later hides the card for that version and leaves installation for when you quit.

While you keep working, Ensemble unpacks the new version beside the one you use and starts it once out of sight, so the restart takes seconds. This needs about 2 GB of free space until the update is in; with less, the update installs at the restart as before. A version that cannot start on your computer is not installed. If one still fails to open after a restart, the version you had comes back by itself. If the new version can't be unpacked whole, or another program holds Ensemble's folder, nothing is installed: the version you have stays, and Ensemble tells you why. When you open Ensemble again while an update from your last quit is still being put in, the update waits for the next quit. Your chats and notes are kept elsewhere and are not touched. **What’s new** in the logo's menu shows a short tour of this version, with the full notes next to it.

### On a Mac (new, lightly tested)

The macOS build is available for Apple silicon and Intel. It has less testing than the Windows build.

1. From the [latest release](https://github.com/Kerim-Sabic/ensemble/releases/latest), download `Ensemble-<version>-arm64.dmg` for Apple silicon (M1 and later) or `Ensemble-<version>-x64.dmg` for an Intel Mac. [Verify the download](#check-a-download).
2. Open the disk image and drag Ensemble into Applications. The build is ad-hoc signed and lacks Apple notarization. macOS may ask you to approve it.
3. Sign in and ask, as above. Quick ask is <kbd>Option</kbd>+<kbd>Shift</kbd>+<kbd>Space</kbd> and Max is <kbd>Option</kbd>+<kbd>U</kbd>.

Computer control is available only on Windows. On a Mac, open **Settings → On this computer → Software updates**. **Mac downloads** opens the latest release. Choose the file ending shown for your Mac, quit Ensemble with **Command+Q**, open the disk image and drag Ensemble into Applications. Choose **Replace**, then reopen Ensemble. In older versions, use **Release notes** to reach the same page.

If the window stays grey, try **Reload window**. If a conversation keeps crashing the view, choose **Open without restoring a chat**. Your conversations stay in the sidebar.

If even the controls are missing, quit Ensemble with **Command+Q**. From Terminal, run `open -a Ensemble --args --disable-gpu` to try software graphics for one launch. If the window still stays blank, include your macOS version, Mac chip and any recent `window` or `child` errors from `~/Library/Application Support/Ensemble/data/ensemble.log` in your report. Remove personal information before sharing.

## The start page

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/start-page-dark.png" />
  <img src="screenshots/start-page.png" alt="The start page in the demo: the message box, a command that needs an OK and changes to review, and a chat at work" width="100%" />
</picture>

A new chat opens on one sentence that says what matters most right now, with one button for it. Below it is the message box, with the folder and how much the team may do under the box. Then comes what you can go on with. Each part appears only when there is something in it.

- **Needs you:** approvals, questions, changes to review and work that stopped. You can answer the first one right there.
- **At work now:** a small live window for each chat that is working.
- **Next steps:** ideas for the folder you picked, such as a check that still fails, a plan with steps left or changes not saved to Git. They come from facts on your computer. A step opens a chat or puts words in the message box, and you decide whether to send them.
- **Finished lately:** what came of recent chats, with new replies marked and a picture when there is one.

The **Inbox** lists what the start page counts across chats. An unread reply does not add to that count.

If you have no chats yet, the page offers **Three good ways to start**: get shown around, find what is unfinished, or get a second opinion. Each fills the message box with a request that changes nothing in your folder.

## Ways to work

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/goal-dark.png" /><img width="49%" src="screenshots/goal.png" alt="A goal met after two rounds, with the evidence: the tests that ran and the page that was opened" /></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/loop-dark.png" /><img width="49%" src="screenshots/loop.png" alt="A loop checking whether the deploy is live, with its next run counting down" /></picture>
</p>

**Goals** keep the team working toward a stated outcome. Try `/goal all tests pass and the build is green`. The goal history identifies who checked the report and records any file checks. A lead’s fallback report cannot earn credit for independent verification.

**Loops** repeat a request on a schedule or at intervals chosen by the agent. Give the loop a stopping point, for example `/loop 10m check whether the deploy is live`.

<p align="center">
  <img width="49%" src="screenshots/ways-of-working.png" alt="An older menu showing Auto, Quick, Plan first, Thorough, Council, Deep research, Ultra and Go crazy" />
  <picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/plan-first-dark.png" /><img width="49%" src="screenshots/plan-first.png" alt="Plan first: the lead's plan and a question, Go ahead with this plan?" /></picture>
</p>

**Choose how to work.** The message box has **+**, the way of working (it says **Auto**) and Send. Open the way of working for **Quick**, which keeps the answer short, **Max**, which uses more of the team, and **Ready in**. Under **More ways**, Thorough adds team review. Council gathers independent answers for the lead to compare. Deep research divides the question into angles and checks sources.

**Plan first** shows the proposed work and assignments for approval before the team carries them out.

**Steer while it works.** You don't have to wait for a reply to change course. A message you send while an agent is working reaches that work at its next step, and the agent carries on with it in mind. To wait for the reply instead, press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>Enter</kbd>. To ask something without changing the work, press <kbd>Alt</kbd>+<kbd>Enter</kbd> to [ask on the side](#ask-without-stopping-anyone).

**A message that is waiting.** Under a queued message, **Send now** puts it into the work under way, with its files. If that work cannot take it, Ensemble asks first. This happens when the work runs another model, or when the agent cannot read messages mid-reply. Then **Stop the reply and send** stops that work and starts your message at once. Files already written are kept. If you stop an agent while a message waits, the message is marked **Not sent**. It is never sent again on its own: choose **Send now**, **Edit** (its files come back too) or **Remove**.

Choose **Direct** under **More ways** or type `/direct` before a request for full-depth work by the selected account. Ensemble removes its delegation tools for that turn. Quick still favors short answers. Existing background tasks continue independently.

### Add files, folders and pictures

Drop files or folders anywhere in the window, whichever page is open. They go into your message in the current chat, and nothing is sent until you press Send. You can also press **+** and choose **Attach files**, or paste a picture with **Ctrl+V**. **+** also holds **Model**, goals, repeats, **Send to** and **Improve this message**. A folder is passed on as its path, so an agent can look inside it.

Click a picture to see it large. Click it again to go closer, or use the wheel. Drag to move around, and use **←** and **→** for the next one. **Esc**, the round button or a click beside the picture closes it.

### Stop the work

Press **Esc** to stop the reply you are waiting for. When that would stop more than one agent, Ensemble asks first: press **Esc** again to stop them. The stop button works at once.

### Ask for a short answer

Choose **Quick** for a single message. In Auto, greetings, small questions about code and well-known technical terms get a quick reply by themselves. The reply says so, and **Think longer** asks the same again the full way. Work, and questions about health, law, money or safety, keep full effort. You can turn this off in **Settings → Team → Advanced → Quick replies**. Type `/progress` to check local activity without interrupting the current reply.

### Ask for one specific result

Type a message to the lead in a private chat. Open the way of working, then **More ways**, then **Name the result**. If the app would add film instructions, you can see that before sending. For a crash in a video editor, choose **Build or fix software**. You can ask for a real workflow, restart, retry, invalid input, narrow screen or interaction check. Select **Keep it with one owner** to remove the delegation tools.

For a quick explanation, choose **Answer only**. The lead gets the message without Ensemble tools or connectors. The selected model can still use allowance. For production work, choose review, editing or creation. Media permissions stay separate.

The choice appears above your words. You can reopen it, clear it or send it once. Editing the message or changing files or accounts clears it. If a reply is in progress, the chosen result starts with the next reply. Commands, goals, loops, pinned Max and shared chats keep their existing controls.

### Require a review before the next step

Tell the lead which work can start when a task finishes and which work needs an independent acceptance. For example, “Draft the captions, then have a different teammate check them against the clip. Hold the export until that reviewer accepts this version of the caption file.”

For agents, `after` orders work by completion. An explicit `review` identifies the tasks and files to check. Its report needs a separate line reading `Verdict: accept`, `Verdict: needs changes` or `Verdict: unverified`. A completed review can request changes. A task using `afterApproval` stays on hold if acceptance is missing or the reviewed version changed. After a repair, request a new review that names the review it replaces. Permission to publish, spend money or access private material still requires a separate decision.

Name the deliverables in `review.files`, especially when a shell command created them. Without a file list, Ensemble checks the task reports and records files changed through recognized editing tools, including edits by helpers. If a file is missing, outside the workspace, or the set exceeds 40 files, name a specific set or split the review. A replacement must still cover the original files. A previous owner cannot independently approve their own work.

A teammate working from a shortened handoff can retrieve the stored report of a direct prerequisite with `task_status` and its task ID. For reports longer than 20,000 characters, the app keeps the beginning and end, shows the original length and quotes recognized warnings from the omitted section. Attaching media to a chat does not grant another reviewer access to that media.

When a task needs a particular capability, agents can state it with `needs`. Examples include `exact-revision` for a specific Git commit, `interactive-window` for operating a desktop app and `interactive-window:page` for a browser page. A task requiring `original-audio` needs both a compatible model and permission for that listener. If the assignment cannot carry that permission, send the audio directly to a compatible teammate and approve it there. A transcript can help with wording but cannot verify delivery or timing.

### Review a small team before work starts

Under **Settings → Team → Advanced**, **Save tasks in case of a crash** saves each new assignment before it starts. When the worker stops unexpectedly or runs out of allowance, check the files and any outside effects before you decide to continue.

**Ask before work runs side by side** lets the lead propose a group of independent coding tasks in a clean Git project where each task gets its own copy. Each proposed job shows its owner, files and requested check. Expand the suggested worker count for the timing assumptions. You can approve a smaller group or keep the job together. Each worker uses its own sign-in's allowance and a separate folder. The first group gets protected handoffs even when protection for ordinary assignments is off. Further work needs another decision.

Finished changes that wait for you are called out in the sidebar, in Mission control and under the answer. Open a finished task's review to read the exact changes and the evidence for the check you asked for. With several waiting, the arrows go from one to the next, and **Add all 3** takes them in order and stops at the first that does not fit. Git verifies the proposed file changes. Run the project tests to check behavior. **Ask for changes** keeps the same owner and folder. **Set aside** keeps the branch and files on disk. Press **Add to my project** only when you're satisfied with a change.

If the app closed while a change was being added, reopen its review. **Record existing merge** closes the record when Git confirms both original commits and the resulting file tree. This leaves your project untouched. If Git cannot confirm the result, compare the listed commits with the project's history, then choose **Check Git again**. Ensemble leaves the branch available and never repeats an uncertain merge.

### Clean up old work copies

Coding tasks work in their own copies of your project. Finished ones stay on disk until you remove them.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/set-aside-dark.png" />
  <img src="screenshots/set-aside.png" alt="Settings, On this computer, in the demo: removed work copies, what was set aside from each, until when it is kept, and the Delete now and Bring back buttons" width="100%" />
</picture>

Open **Settings → On this computer → Advanced**. Ensemble lists the copies it can remove and says why it keeps the others. A copy with uncommitted changes stays. The branch always stays.

What your project's history doesn't have, such as an `.env` file or a video, is set aside on the same drive for 30 days. **Bring back** makes the copy again with those files. After 30 days they are deleted. **Discard** and **Add to my project** in a task's review set files aside in the same way.

You can also let old copies go by themselves after 7, 14 or 30 days without use. This is off until you choose it. Bringing back a large copy can take a while: about 15 seconds for 3,000 files in our test on a busy computer. We have not tested a power cut, a network drive or an unplugged USB drive.

### Max, Go crazy and deep teams

<img src="media/ensemble-loop.webp" alt="One /gocrazy message: the network of agents forms, four versions are built and judged, and the winning page runs inside the answer. A 14-second loop, sped up" width="100%" />

<sub>One <code>/gocrazy</code> request with the demo team, sped up. <a href="media/README.md">See the newer walkthroughs</a>.</sub>

- **Max** lets the lead organize a team for harder work. Press **Alt+U** to pin it for the chat. The lead can keep tightly connected work together, hand independent pieces to specialists and check what comes back.
- **Go crazy** is available with Max pinned. Start a message with `/gocrazy` to let the lead organize larger groups of builders, critics and judges. Available accounts, allowance and computer resources limit the size of the team. A goal set with Go crazy keeps that setting for every round.
- **Deep teams.** A builder can ask for a separate test or review. An empty, partial or blocked report stops dependent tasks and sends the issue back to the assigning agent. A task stays open until its helpers have reported.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/team-stage-dark.png" />
  <img src="screenshots/team-stage.png" alt="The Team tab with the demo team: the lead at the top, teammates and their helpers below with what each is doing, one waiting for an OK, and three finished agents in a row" width="100%" />
</picture>

**Team** has two views. **Map** shows the lead at the top and everyone working below, with what each is doing and for how long. When someone needs your OK, **Review** takes you to the question. Finished agents move to a row at the bottom, or stay as one line under a teammate who is still working, and larger teams group by the kind of work. **List** shows the same team in rows. Open **Between them** for the messages, or **Replay** to watch the handoffs again.

### The brain view

When a chat runs Go crazy with a goal, the chat shows it as a brain. The lead sits in the centre, ringed by the goal's rounds, and the regions cluster around it: research, building, judging and memory, each with its own team. Pulses travel along the handoffs while agents work. Above the view you see the goal, the round, and what the last check said is still missing. When the goal is met, the view says so and points you to the lead's answer.

<img src="screenshots/brain-swarm-dark.png" alt="The brain view during a Go crazy goal with the demo team: the lead in the centre at round 2 of 6, regions for building, research, judging and memory around it, and the last check's verdict above" width="100%" />

<sub>The demo team's own Go crazy run with a goal: 33 agents, four levels deep.</sub>

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/brain-48-dark.png" /><img width="49%" src="screenshots/brain-48.png" alt="The brain view at larger scale: 51 agents in research, building, critique, verification and memory regions, 31 of them working, with the overall score over rounds" /></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/brain-met-dark.png" /><img width="49%" src="screenshots/brain-met.png" alt="The brain view when the goal is met: the lead marked Goal met after 2 rounds, the regions settled" /></picture>
</p>

**Follow a large team.** Each region shows how many agents are working. When a goal is met, the view points you to the answer.

<sub>These two pictures were filled with made-up agents and tasks to show the view at a larger scale.</sub>

## Watch it work

In the right sidebar, **Work → Needs you** lists questions, approvals, sign-ins and changes you can review in this chat. Select a row to answer or review it. Open **Did not finish** to read reports from failed or interrupted attempts. Long histories open six entries at a time.

On a wide window your chat stays on the left and the work opens on the right. **Live** opens once when work starts. When the work ends, the [**Result**](#change-the-result-by-pointing) takes its place, or after research the [**Sources**](#check-the-sources). While the team works, the view does not change by itself again, and it never takes away a view you picked.

The tabs at the top keep their places: **Chat**, **Live**, **Result**, **Team** and **Sources**, or **Ctrl+1** to **Ctrl+5**. A tab with nothing in it yet is dimmed. The same key again closes what it opened. Drag the edge to make the chat wider or narrower, or give the right side the whole window. On a narrow window they take turns. To open it only yourself, turn off **Settings → General → Open the work beside the chat**.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/live-view-dark.png" />
  <img src="screenshots/live-view.png" alt="The Live view with the demo team: one agent writes a file in the large window, another works in a smaller one, and a timeline below shows who did what" width="100%" />
</picture>

In **Live**, each window shows what one agent is doing at this moment: a file as it is written, an edit in place, a command and what it prints, the pages it opens or a picture in the making. The large window follows whoever has the most going on. Click a small window to stay with that agent, or make all windows the same size.

**Go back to any moment.** The timeline has a line for each agent, and threads show who handed work to whom. Click it to see what everyone was doing then, or press **Space** to play the job again. **Back to live** returns to now. A long stretch in which nobody worked is folded into a narrow strip with its length under it.

**See what came out.** When the work ends, **Summary** shows the pictures and files, the lines that changed, how the last run of each check went, what nobody has checked yet, and where the time went. **Timeline** at the bottom right opens the timeline.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/live-summary-dark.png" />
  <img src="screenshots/live-summary.png" alt="The Summary of a demo job: the pictures, 87 tests passed and seven changed files, and below them how the time was spent" width="100%" />
</picture>

In **Live**, **Side by side** puts the agents' conversations next to each other, so you can write to any of them. **Team** (**Ctrl+4**) shows who works for whom.

### One line above your message

While agents work, one line above the message box says who is on what, how far it is and how long it has taken. **Watch** opens the full view, and the arrow shows small windows of what they are doing. While Live is open, its heading says all of this. When an agent in another part of the chat needs your OK, its question appears here, and you can answer it without leaving your place.

An agent can end its reply while its own command is still running, for example a long test. The line then says what it waits for. The agent goes on by itself when the command is done, and you can write to it in the meantime. **Stop** ends the command too.

### Say when you need it

Open the way of working in the message box and choose a time under **Ready in**. The team is told, plans for it, does what matters most first and says what is left. Nothing is cut off when the time is over.

While it works you see the time left. Click it to change the time or choose **No time limit**. To give a time to work that is already under way, open **Run details** and choose one under **Need it sooner?**

### How long it usually takes

Before you send, a line under the message box can say **Usually** followed by a range. While the work runs, it says about how much is left. Both are estimates from similar work you have done, and they appear only after a few such jobs. Time spent waiting for you is not counted.

Ensemble also learns how long the commands in each project take. Agents are told which ones are slow, so they can start them and go on with other work. In **Live**, a running command says what is usual, for example **usually 40 s**.

### When an agent goes in circles

If an agent repeats the same failing step with nothing changed, Ensemble tells it once to step back. If it goes on, whoever gave it the work hears of it, or a teammate takes a second look. Waiting for a deploy or trying again after a network error does not count. The switch is **Settings → Team → Advanced → Notice when an agent goes in circles**.

### Know my projects

Agents start with the files your request is most likely about, so they spend less time looking around. For this Ensemble makes a map of the project's files. The map is made and kept on your computer. The files and names it points to go to your providers with the request, like anything else an agent reads. Turn it off in **Settings → Team → Advanced → Know my projects**.

### Choose the speed

If a connected ChatGPT plan includes a faster mode, **More ways** shows **Speed**. Your choice stays with the chat and uses more of your allowance. Ensemble never turns on a speed that costs extra money.

### One card at the end

Finished work closes with one card under the answer. It shows what was made, how long it took, what passed or failed, and what nobody has verified, in words. A button beside such a point puts the next request into the message box. Nothing is sent until you press Send. The arrow opens the record: every file, command and check.

## Change the result by pointing

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/result-beside-dark.png" />
  <img src="screenshots/result-beside.png" alt="The demo team's pricing page beside the chat, with two numbered pins on it and a box asking what should change" width="100%" />
</picture>

When the team makes a page, a program that runs on your computer, a picture or a document, it opens beside the chat, and a card with a picture of it sits under the answer. Agents are asked to put a first version on show early, so you can steer while they work.

- **Try the sizes.** Pages can be shown at phone, tablet or desktop width, or fill the space.
- **Point.** Choose **Point at what should change**, click a spot or drag over an area, and say what should be different. You can change size, weight, spacing, corners, colour or words on the page to try a look first. **Keep** holds the change, and **Send** (**Ctrl+Enter**) sends all your marks to the lead in one message.
- **Versions.** Pick an older version in the bar above the page. You can **Compare** it with the newest, or choose **Bring this version back**. Ensemble first says which files it would write. While the team works, you can ask the lead for it instead. A very large or old version may be kept only as a picture.
- **Compare.** Hold **B** to look at the version before.
- **Ask about words.** Select words in an answer and choose **Ask about this** or **Change this**. They go into your message as a quote.
- **Offline by default.** A page loads only its own files. If it needs something from the web, choose **Allow the web for this page** in its menu.
- **Take it elsewhere.** The same menu can open the page in your browser or show the file in its folder.

### Checked before you look

Ensemble opens every page and program the team puts on show, out of sight, at desktop and phone width. It tells the agent about script errors, missing files, an empty page, or a page too wide for a phone, so the agent can fix them. The card says what was found, and its button writes a request to fix it. When Ensemble is not certain, it says nothing. It does not judge how the page looks.

## Take back what a request changed

When a request changed files, **Undo changes** sits under the lead's answer. It covers what agents and commands changed in the chat's folder.

- **Look first.** You see the files and who changed each, and **What changed** shows the lines. Only files Ensemble saw the team write are ticked. The rest stay unticked, because the change may be yours, and a file changed since is left alone and named.
- **Take it back, or take that back.** **Undo** puts the ticked files back. **Bring changes back** under the answer reverses it. Later, **Time machine** has it too (press **Ctrl+K** and type its name). Wait until nobody is working in that folder.
- **The team is told**, so agents read the files again before they edit them.
- **The switch.** **Settings → Team → Advanced → Keep a way back**, on by default. Copies stay on your computer for 14 days, at most 1 GB. They go when you delete the folder's last chat, or when you switch this off. Nothing is written into your project's Git.
- **Not covered:** work you add from a task's own copy, files your `.gitignore` leaves out (such as `.env` and `node_modules`), files over 5 MB and Git projects inside your project. There is no undo for a home folder, a whole drive, or a folder without Git that holds more than 5,000 files or 200 MB. In a very large project the first request may have none either. The card can then say **No undo for this folder**.

## Check the sources

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/sources-dark.png" />
  <img src="screenshots/sources.png" alt="A demo answer with numbered links and two marked not verified, and beside it the Sources view with the pages behind the answer" width="100%" />
</picture>

A link in an answer that someone on the team opened gets a number. Point at the number for the site, who opened it and when, and the words from the page when Ensemble kept them. A link nobody opened says **not verified**: treat it as unchecked, or choose **Have it checked**. A number means the page was opened. It does not mean the page is right.

With two or more sources, a line under the answer opens **Sources**. While research runs it shows each line of inquiry. Afterwards it lists the sources the answer uses, what each backs, and the pages that were opened or found and not used. **Copy as references** puts the list on your clipboard.

## Ask without stopping anyone

**On the side.** While the team works, press **Alt+Enter**, press **?** when you are not typing, or type `/side`. A small sheet opens over the work. The lead answers from what it knows about this chat, and the work never sees the question, though the answer uses allowance. **Take into the chat** sends the answer along with your next message. **Esc** closes the sheet.

**From any program.** Press **Alt+Shift+Space** and a small bar opens over whatever you are doing. **Esc** or the same keys close it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/quick-ask-dark.png" />
  <img src="screenshots/quick-ask.png" alt="The quick ask bar, with a short question and its answer" width="680" />
</picture>

- **Enter** sends, **Shift+Enter** starts a new line. You can also speak, paste or drop files.
- Choose the folder and who answers.
- **Use what you copied** and **Show it my screen** attach them only when you choose.
- **Copy** takes the answer. **Go on in Ensemble** (**Ctrl+Enter** with an empty box) opens the chat in the app. **Arrow down** in an empty box brings back recent quick questions.

You can turn the shortcut off in **Settings** with **Ask from anywhere**. The bar is also in the tray menu as **Quick ask**.

## Live answers

Agents can include charts, tables, comparisons and controls in their replies. Use a calculator to change an assumption, or choose between proposed next steps without retyping the answer. **Use these numbers** under a calculator puts your inputs and its results in the message box, after anything you have already written, for you to send.

- **Choose from a table.** Under a table of options, press **Help me choose**, then press what matters to you, most important first. The table marks who comes first and says why, and what would change that. Where either end could be better, such as the size of a screen, it asks you. Rule an option out with its cross, or press a name to pick it yourself. **Go with** puts your decision and its reasons in the message box. **What speaks against it?** asks the agent first. On the keyboard, the arrow keys move what matters up or down, and **Escape** closes it.
- **Answer a list of questions.** When an agent asks you several things in a list, press **Answer here**. Each question gets a field, and buttons where the answer is a short one. **Enter** goes on to the next. **Add to your message** puts your answers in the message box as one numbered passage.
- **Work back from a result.** In a calculator, choose **Set a target** and type what it should come to. Every number then says what it would have to be. Press one to try it, and again to go back. **Keep to compare** holds versions side by side. A number past the end of a slider counts, and Ensemble says so.
- **Ask for another view.** Point at a reply and choose **Show this as** to ask for it as a comparison, chart, calculator, table, list of steps or diagram. Before you send a message, **Answer as** under **+** asks for the next answer in that form. Both write a plain sentence for you to send, so they work with every agent.
- **Ask about a figure.** Click a bar or a point (or use the arrow keys and Enter), then **Ask about** it. The question lands in the message box for you to finish.
- **Set what matters.** A scored comparison puts the highest first, and says why it leads and what would put another first. When it is scored row by row, say how much each row matters to you and the options change places. Rule out what is not for you. **Undo** goes back to the agent's own scores.
- **Answer a question.** Pick an option, then select **Send**. Picking alone sends nothing.
- **Change an answer.** A form says what is wrong when you leave a field, and what is still needed. What you type in a form is kept until you send it, also through a restart. If one answer is too long to keep, the form says which. After sending, **Change answers** sends only what you changed.
- **Take it along.** The **...** menu copies a chart or a comparison as a picture, and any chart, comparison or table as rows for a spreadsheet. Charts and tables can also be saved as files.

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/live-answers-choose-dark.png" /><img width="49%" src="screenshots/live-answers-choose.png" alt="A table of three places with cost and longest journey marked as what matters: Ljubljana comes first, with the reason and what would change it below" /></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/live-answers-questions-dark.png" /><img width="49%" src="screenshots/live-answers-questions.png" alt="Four questions from an agent, each with a field under it, filled in and added to the message" /></picture>
</p>

Tables, lists, calculators and comparisons keep to one passage in the message box, after anything you have already written. Once you edit that passage, Ensemble leaves it alone. Only a **Send** button sends anything. A table that holds no options, such as a schedule, stays an ordinary table.

Missing figures and scales that do not start at zero are said under the chart. A figure that can be read two ways, such as "1.200", is shown as the agent wrote it and is not drawn, ranked or sorted.

For anything else (a small game, a simulation, a one-off tool) an agent writes a **mini app**. It runs in a locked box with no network, no files and no access to the app or your computer. It can offer you a message to send, but never sends one itself. You see the whole message first, with line breaks and hidden characters marked, and can send it once you have reached its end. Try the [Northwind demo](../README.md#try-the-films-demo) to see how a page works inside the reply.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/live-answers-landing-dark.png" />
  <img src="screenshots/live-answers-landing.png" alt="The lead's answer after a Max request: the finished landing page running inside the reply as a mini app, and a What next? choice under it" width="100%" />
</picture>

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/live-answers-chart-dark.png" /><img width="49%" src="screenshots/live-answers-chart.png" alt="A reply with a bar chart of sign-ups by plan" /></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/live-answers-calc-dark.png" /><img width="49%" src="screenshots/live-answers-calc.png" alt="A loan calculator with a target of €400 a month: what the price, the money paid up front, the interest or the years would have to be, and a chart of the payment by interest" /></picture>
</p>

**Try a live answer.** The chart summarizes the data. The calculator changes as you adjust its inputs.

<sub>Pictures from the demo team and the app's own gallery of examples. The page, its product and the numbers in them are made up for the demonstration.</sub>

<a id="claude-chatgpt-or-both"></a>

## Choose a lead

Under **Accounts** at the bottom left, select an account and scroll to **Team lead**. Choose **Make lead**, close the card and start a **New chat**. In an existing chat, the account marked **Lead** at the top is the one you are talking to. **Model** under **+** shows what that account offers.

**Design work with real images.** When the team has a ChatGPT account, design requests get an image agent of their own. It makes a moodboard of clearly different directions first, then the pictures and assets the builders need. The builders put them in place, and the judges see the screens with the real images.

### Find new models

Open **+ → Model** beside the message box, or **Model** in the account’s card. Ensemble asks the signed-in provider for its latest list. **Refresh models** repeats the check without sending a message. If the check fails, the existing list stays available. Each account can have different access.

Claude shortcuts such as **Opus** follow the version Claude Code reports. The picker shows that version and keeps your chosen shortcut and effort. If an update changes the model during a reply, the current reply can finish before the next one uses the new version.

For a standard native Claude Code installation, **Keep Claude Code updated** in a Claude account’s card lets Ensemble run Claude’s updater on this computer. This optional setting is off by default. It checks when enabled, at startup and every 30 minutes while Ensemble is open with a Claude account enabled. It applies to all accounts using that installation. Manage custom installations separately. A provider can still roll out access at different times for different accounts.

### Using Gemini

1. Press the plus beside **Accounts** (**Add an account**) and choose **Gemini**. On a new installation you can also choose Gemini on the welcome screen.
2. Use the existing Google sign-in if offered. Otherwise follow the setup button. On supported Windows PCs Ensemble can download Google's Antigravity CLI and verify its checksum. On other platforms, [install the CLI](https://antigravity.google/docs/cli) and check again.
3. In your browser, sign in with the Google account that has your plan. Return to Ensemble and select **Make lead** on Gemini's account card if you want it to lead new chats. Try asking it to find the tests for one file without making changes.

![Gemini leading a Windows demo chat with the model menu open](screenshots/gemini-menu.png)

*The demo uses simulated models. Live choices and reasoning levels come from your account.*

While Gemini is busy, Enter queues the next message. To correct the current reply, type your correction, click **After the reply** so it reads **Steers now**, then press Enter. A queued text message can also join with **Send now**. The choice applies once. Files and commands wait for their own reply. If you see **Delivery unconfirmed**, check the response before trying again. The session may already have received your words.

To let Ensemble choose a free, signed-in Gemini for automatic work, open **Settings → Team → Use idle accounts** and review the eligible accounts. To make a direct request, choose Gemini in the chat itself. Neither requires the paid media connector.

Ensemble shares **one Google sign-in** with Antigravity CLI on this computer. Signing out here also signs out that CLI. Gemini can lead or help in attended chats. For unattended checks use a supported Claude or ChatGPT account.

[Google AI Pro](https://support.google.com/googleone/answer/14534406?hl=en) includes higher Antigravity limits for eligible accounts. The badge describes compatibility. It does not verify your subscription. Check quota and any extra credit settings with Google. Ensemble does not enable credit purchases.

Ensemble expects a personal Google sign-in (Google AI Pro or free). If the CLI is signed in with a Google Cloud project, usage is billed to that project. Ensemble cannot tell the two apart, so check which sign-in the CLI uses before you start.

Team tools need an Antigravity CLI that can connect to them. With a version that cannot, Gemini still answers and works in the folder, but alone: the chat says so once, other agents are told to give it self-contained work, and it is not made lead automatically. Update the CLI for teamwork.

### Using Astra

[Let Astra 6.3 lead · 18s](media/lead-setup.md) · [Max or Persistent? · 16s](media/astra-max-persistent.md)

In a chat with a ChatGPT lead, press **+** beside the message box and open **Model**. The **Max reasoning** and **Persistent reasoning** shortcuts target the featured Astra model. In the Windows demo, open this menu even if it says Sol. Under **Astra 6.3**, select **Persistent reasoning** to match the [launch film](media/the-switch.md). Open **+** again to check the name. It should read **GPT-6.3-Astra · Persistent**.

| Your task | What to choose |
|---|---|
| One hard question or a subtle bug | **Max reasoning** requests the highest ordinary effort available per step. |
| A long job with repeated checks | **Persistent reasoning**, if offered, is an explicit choice for longer attempts. |
| One model should do the work | **Direct** keeps delegation tools out of this turn. |
| A team can help | Choose **Max** as the way of working. Use **Alt+U** to pin it on Windows. |

The first two choices apply to that account across chats and can consume more allowance. A choice can stay saved when you select another model. If you see *default effort* by the model’s name, the current model does not offer that choice. The reply footer shows the effort requested. Check the output and evidence before relying on an answer.

### Reviewing clips with Astra

Attach MP4 or WebM clips and pick a ChatGPT model with video support, such as GPT-6.3-Astra. With several clips, **Review all N clips natively** approves every clip in one click. You can also tick **Native review** on each clip. The approval covers this one message on this account. Until you approve, nothing is uploaded and the agent inspects the clips with local tools. If your message asks for a native review and no clip is approved, the message box says so before you send. If an approval no longer holds when the message goes, the chat says why. This happens when the message went to another account, when the account ran out of allowance or signed out, or when the model is no longer offered.

Approval is bound to the selected files. Ensemble checks file identity before dispatch and again when the provider reports media activity. If a file changes during a review, discard the result and select the current version again. Stopping cannot recall data already sent. A Studio revision resets video, audio and Gemini selections.

Clips approved while Astra is already reviewing on the same model reach that review at once. Otherwise the review starts after the current reply, and **Send now** on the queued message starts it right away.

**Quick review** samples the timeline and checks key moments. For a closer pass, approve the clips and select **Full timeline + sound** before sending. Asking to inspect every frame or watch end to end suggests that choice in the message box. You can turn it off. The choice applies only to the clips you approve for that message. Full reviews can use considerably more allowance.

Full timeline asks OpenAI Video Understanding for consecutive windows of picture and sound at the source frame rate where supported. Both review modes request pictures and sound together for audiovisual analysis. When audio is missing, the agent is asked to request it separately for the same time range. For a sync check, ask about a particular cut or sound cue. The agent is asked to check the overlapping time range. If ffprobe is installed, Ensemble reads track lengths and frame counts locally to help plan the review. You can still request a review without ffprobe.

When timing data is available the report separates the requested interval from the frames and audio blocks actually returned. It accounts for delayed tracks, variable frame durations and known encoder padding. Unmatched references cannot fill gaps in another clip.

The connector returns pages of media. It cannot promise uninterrupted synchronized playback. The chat reports the pictures and audio blocks returned for each clip and flags gaps it can detect. If a page was left unfinished, the report names its requested time range when available. Use that range to ask for a closer pass. Counts alone cannot establish what the model saw or heard. If continuous playback is essential, keep that requirement explicit.

Large pages can reach the model even when the activity record is shortened. Ensemble uses the connector’s page count for pictures when available and marks uncertain counts as “at least” or “unknown”. A shortened record alone does not pause review. If a review stops, check the agent’s last confirmed picture and sound times separately. Approve the clip again, select **Full timeline + sound**, and specify where each stream should resume. A timestamp in the activity record identifies a returned block and cannot establish that the model inspected every earlier moment.

Repeated calls, empty results, rate limits and a finite page allowance can stop a review. A full review can use up to 2,048 productive pages per file, with a smaller limit based on the duration and frame count when known, and 4,096 across a reply. The agent is asked to name any gaps. You can request a narrower interval in another message. For public YouTube links with sound, see [Gemini media review](#gemini-media-review).

**Settings → Video review → Keep progress during review** adds a restart point to the next ordinary chat save during a new full review. Open **Run details** to see the latest picture label and sound end separately. A gap can precede either one. After an unexpected exit you can use the saved report, approve the same unchanged files again on the same account in this chat, and ask to resume at the gaps. The newest work may be missing if the app closed before a save completed. This option starts off. It saves the timing record without granting any future media access.

With **Keep progress during review** on, a shortened record can still give a usable restart point. Ensemble keeps times only for matching picture or sound blocks. New times can keep review moving even when the record omitted part of a page. The omitted portion stays uncertain. A repeated cursor or a real stall can still pause review.

### Sound files and what each model can take

Attach a WAV, MP3, M4A, AAC, OGG, Opus, FLAC or WebA file. The message box shows how the selected model can use it. Choose **Let it hear** on individual files or **Let it hear all** for the group. Leave all review options clear to keep the audio local. The table shows what each chat model can receive directly. You can also request a separate Gemini review below.

| Model | Pictures | Sound | Video |
|---|---|---|---|
| ChatGPT | When supported | Models that list audio input can request up to 60 seconds at a time with **listen_audio** | **Native review** for supported models and approved MP4 or WebM clips |
| Gemini | When the agent supports images | Approved files go with the message if the agent confirms audio support. Images and audio share a 20 MB limit. | Local tools only |
| Claude | Yes, and PDFs | Local tools only | Local tools only |
| Operator | No | No | No |

Approval covers one message on one account and model. Stop, a handoff or a new turn ends permission to retrieve audio. Reopen a stopped message with **Edit** and approve the files again. Asking to keep the work local or offline overrides the checkboxes. If your ChatGPT account offers **Hear it with GPT-6.3-Astra**, you can switch for just that message without changing the account’s usual model.

**listen_audio** normally sends 16 kHz mono WAV. This works well for speech and loses stereo placement and some high frequencies. To check a final mix, use the original recording. Without ffmpeg, the tool accepts supported WAV files and complete MP3s it can verify are at most one minute long.

### Gemini media review

You can stay in a chat with Astra, Claude or another teammate and ask Gemini to inspect [public YouTube videos with sound](https://ai.google.dev/gemini-api/docs/video-understanding#youtube), direct media links or recordings. Gemini receives the media. Your chat model gets timestamped notes and instructions to identify what Gemini could see and hear. Video analysis samples pictures and can miss fast cuts. Neither service guarantees uninterrupted playback.

1. Open **Connectors → Gemini media review**. Enter a Gemini API key, choose which accounts may offer the review and select **Connect**. This checks model access. A Gemini chat sign-in alone does not provide an API key.
2. In **Chat**, paste a public YouTube link or a direct HTTPS address ending in a supported audio or video extension. For links, leave the built-in browser enabled. You can also attach files.
3. For a precise check, choose **Add question or range**. For example, ask “Does the whistle start before the landing?” and enter a few seconds around the event. Leave the question empty for a general review. Check the destination and each numbered source, especially when two clips share a filename.
4. Select **Review with Gemini** or tick individual sources, then **Send**. The request runs once for this message. If the chat is busy, the review waits for its turn. Use **Don’t use Gemini** to clear the choice before sending. Check each item for missing pictures, sound or timestamps. Ensemble leaves unresolved items open without another paid request.

To review just the cut from 0:43 to 0:58, append `&t=43&end=58` to a YouTube watch link, or `?t=43&end=58` to a short link. With only a start time the review runs through the end. With no times it requests the entire video. Long videos can cost more or exceed the model’s limits.

Choose up to 10 items. Private or unlisted YouTube videos, other sites’ watch pages and signed download links are unsupported. Direct media links must be public and under 15 MB each. Ensemble accepts up to 64 MiB of local files combined. If Google rejects a large request, try a shorter clip or fewer items. The [file input guide](https://ai.google.dev/gemini-api/docs/file-input-methods) covers Google’s limits.

Google receives the selected links or **full file contents**, standard instructions, and any question or ranges you enter in the review controls. A time range guides inspection. To share only an excerpt, attach a separately trimmed copy. Your message, conversation history and local filenames stay out of the review unless you type them into the question. Your usual chat model still gets your message and the list of attachments. Check [Google’s API terms](https://ai.google.dev/gemini-api/terms) and [pricing](https://ai.google.dev/gemini-api/docs/pricing) before using private recordings. Google may use free-tier content to improve its products depending on your region.

**Stop** cancels pending work. Say *work offline* to revoke media permissions across the chat. Neither action can recall data already received by a service or reverse a charge. Going online again requires a fresh selection. A chat model restart can reuse the notes on that account without requesting another review.

### Watching a YouTube video

If you leave Gemini review off, agents with team tools, including Astra, can use the built-in browser’s **watch_video** tool on watch pages, Shorts, `youtu.be` links and live links. A timestamp such as `?t=43` starts the review there.

- **What you see.** A separate, signed-out player samples frames. A recorded video normally starts with eight pictures. Ask for precise moments to check a fast cut. Compare the requested times with the decoded frames and any unavailable moments. The chat keeps a preview after the player profile is cleared.
- **Sound and captions.** The link tool is muted. It can read captions when the player provides them. For native video and sound review on a compatible Astra account, attach an MP4 or WebM and approve the clips for that message.
- **Access.** The player never signs in, chooses cookies or saves a video file. If YouTube blocks playback, the tool reports the problem. Stop cancels the watch. Unattended runs have no access to this tool.
- **Keeping it local.** Say *work offline* or *local files only* to stop playback and block this tool for everyone in the chat. Say *Go online again* to allow it. A question like *Does this app work offline?* keeps the player off for that reply and leaves the chat setting alone.

### Run details

Click the time in the line above the message box to see the account, model, requested effort, last event and any available details. With several runs open, switch between them to find the one that needs attention.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/run-details-dark.png" />
  <img src="screenshots/run-details.png" alt="Run details of a demo run: the account and model, how long it has taken, the last signal and a way to give the work a time" width="100%" />
</picture>

The clock shows how long the turn has been open. After a minute without new output the line can show **No update for …**. Long reasoning or a command can go quiet.

**Check again** asks the local app whether it still has the same run open. It consumes no model allowance. It cannot confirm what the remote provider is doing. A tool can check in while there is still no new output. The two signals stay separate.

If the panel reports that the reply ended or a different one started, choose **Refresh status**. This updates the activity indicators from this computer without sending a message or stopping a newer reply.

## Connect your projects and channels

Open **Connectors → Explore services**. Search by task or pick a category. For a new Vercel or YouTube connection, select the accounts you want to share it with. **All, and new ones** includes future accounts. You can change access later through **My connections**. Use these connections outside the demo team.

- **Vercel** reads projects, deployments and selected build errors. Create a [token](https://vercel.com/account/tokens) for the smallest team you need. If a project is missing, verify the token’s scope and enter the team ID from Vercel. Try “Compare our last failed production deployment with the last successful one. Quote the first useful error and suggest a fix.”
- **YouTube Public** reads public channels and videos. [Enable YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com) and [create a key](https://console.cloud.google.com/apis/credentials) restricted to that API. Give your team a channel handle or URL.
- **YouTube** also reads your own channel. In the same Google Cloud project, configure consent and create an OAuth client of type **Desktop app**. If the consent screen is in testing, add your Google account as a test user. Download the client JSON, choose it in Ensemble and click **Sign in with Google**. Check that the selected channel is the one you intended to share. Authorized agents can see private upload metadata. Keep the JSON out of chat. The connection row shows the channel name. Signing out or removing a connection forgets it locally. To revoke the project’s grant at Google, use [Google account connections](https://myaccount.google.com/connections).

Both YouTube options consume project quota. Counts and dates can help identify strong performers. They cannot tell you audience retention or what a video sounds like. For a deeper comparison, see [Studying a YouTube channel](#studying-a-youtube-channel).

To add an MCP service, paste its HTTPS address in the search box. Check the domain, select accounts and review the provider’s consent page. Tools differ by service and workspace. If sign-in fails, check your workspace policy and try **Sign in** again.

### Train and render in Google Colab

Your agents can write and run code in a [Google Colab](https://colab.research.google.com) notebook: a computer at Google, with a GPU when your Colab has one available. Use it to train a model, render, or run something too heavy for this computer.

1. Install [uv](https://docs.astral.sh/uv/getting-started/installation/) if you do not have it. Then open **Connectors → Google Colab** and select **Connect**. The first time, [Google’s program](https://github.com/googlecolab/colab-mcp) is downloaded, which can take a few minutes.
2. Ask any agent: “Train this classifier in Colab and show me the loss curve.” It asks for your OK once in each chat, also at **Full access**. Then a notebook opens in your browser. Sign in to Google there if you are asked to.
3. For a GPU, choose **Runtime → Change runtime type** in the notebook.

Claude, ChatGPT and Gemini agents all work through the same connection, so the agents of a chat share one notebook. When another chat wants to use that notebook, you are asked again, because its agents could then read and change everything in it. Keep the notebook’s page open while they work. The notebook is a new one each time and is not saved by itself: choose **File → Save a copy in Drive**, or ask the agent to download the results, before you close it. Colab cannot see the files on this computer. It uses your own Colab plan and compute, and Colab decides when an idle notebook ends. If the page was closed, ask the agent to open Colab again.

## Social accounts and ads

1. Open **Connectors → Social & ads**. Choose [Buffer](https://developers.buffer.com/guides/integrations/mcp.html) for posts or [Meta Ads](https://www.facebook.com/business/tools/ads-mcp-server) for campaigns. Link your social channels in [Buffer](https://publish.buffer.com/settings/channels) first. Meta requires a Facebook login with access to the ad account.
2. Name the connection, select the Ensemble accounts that may use it, leave **Read only** selected and sign in through the service. The service controls which channels and ad accounts that login can reach. Separate labels in Ensemble do not restrict access within the service.
3. In an attended chat with a selected account, ask “List my Buffer channels and their IDs” or “List my Meta ad accounts”. Check the destination before asking for a draft. The operations available depend on the service and the access it granted.
4. To let an agent request a change, edit the connection and select **Ask before changes**. Try “Save this post as a Buffer draft for the channel I picked. Do not publish or schedule it.” Even saving a service-side draft requires a separate desktop approval.

![A simulated Meta Ads request for a paused campaign, showing the account, status, objective and approval controls](screenshots/social-review.png)

*The demo team uses simulated sign-ins. With changes enabled, try “Preview a Buffer post” or “Preview a Meta ad”. Nothing is sent to either service.*

**Check the exact request.** Review destination IDs, text, media links, timing and the action. Ads can spend money, even under an existing budget. Verify the units, currency, start and end dates in Ads Manager before approving. Decline any request you cannot verify. If the result is uncertain, check the service before retrying.

Each approval covers one request, expires after four minutes and must be given on this computer, even in Full access. These controls apply to the built-in social connections. A separately configured command, browser session or third-party connector has its own permissions.

## Use your own Brave or Chrome

Agents can open tabs, read pages, click and type using the sites you are already signed in to. Choose one profile at a time. Use a dedicated browser profile if only some of your tabs and accounts should be available. The built-in browser stays separate.

Choose **Set up extension** after updating, or open **Connectors → Browser extension**. You can also search for “Browser extension” in the command palette. The desktop app includes the files. Pair once for your Claude, ChatGPT and Gemini accounts.

1. Choose **Brave** or **Chrome**. Paste the address shown into that browser (`brave://extensions` or `chrome://extensions`) and turn on **Developer mode**. Your organization may restrict loading extensions.
2. Click **Copy folder path** in Ensemble. Choose **Load unpacked** in the browser, paste the path in the folder picker and select the folder. On Mac, press **Shift + Command + G** to paste the path. You can also choose **Show the folder** in Ensemble.
3. Click **Get a pairing code**. Open the Ensemble extension in the browser toolbar, then paste the code. A code works once and lasts 10 minutes.

The browser reconnects when opened. For a first run, try “Open a new tab in my browser, go to example.com, read the heading and close the tab you just opened.” The extension can see tab titles and addresses. The active model can receive page content and screenshots. Keep sensitive tabs closed.

**Let the team use your browser** defaults to **Ask first**. A chat asks before first access and again before acting on a new site. Chat approval allows reading pages across tabs. **Always** and chats with **Full access** skip these questions. **Off** disables the tool in all chats.

**What agents can and cannot do.** They open their own tabs in a tab group called **Ensemble**, read pages, click, type and take pictures of a page. They never type into password boxes. The extension only passes on a short list of page actions; the browser's cookie, storage and network controls are not on it. An agent sees what is on the pages it works in, as you would. While an agent works in a tab, the tab shows a soft glow and a small label with the agent's name, what it is doing and a **Stop** button.

Choose **View tab** next to an agent in the extension to follow its work. Expand **Tabs agents opened** to find a tab even after the agent finishes. You can inspect these tabs while stopped without resuming the agents.

Click **Stop** on the tab or choose **Stop agents in this browser** in the Ensemble extension. This stops all agents in that browser, leaves tabs open and clears temporary approvals. After **Resume**, agents must select a tab again or open a new one. With **Ask first**, approve each chat again and each site before an agent acts there. **Always** and **Full access** still skip those prompts.

To end the connection, click **Disconnect** in Settings or **Unpair this browser** in the extension.

If Settings asks you to reload the extension after an update, open `brave://extensions` or `chrome://extensions` and click the reload button on Ensemble.

## What it costs

Ensemble is free to use and has no separate account fee. Live work uses each connected account's provider allowance. Check your provider's plan and terms. Larger teams, deeper reasoning and repeated reviews can use it quickly. Start with Auto for routine work. Use Direct to keep a specific request with one account.

**Read a dollar figure.** Ensemble estimates what work would cost at API prices, even when a plan covers it. Task details and Usage say which one you are looking at:

- **Covered by your plan:** the figure is an estimate for comparison.
- **Charged to your API account** or **extra usage beyond your plan:** the work can add to your bill.
- **Billing not known:** Ensemble has no record of how it was paid for. Your provider's billing page has the actual charges.

**When a task reaches its limit.** Each task has a limit on steps, time and estimated cost, which you can change under *Settings, Models and allowance*. At 80% the agent is asked to save its work and report. If the task is stopped at the limit, the lead receives a record of what happened and can hand out the rest.

## When an account runs out

Where a provider reports session and weekly limits, the team panel shows each account as fine, **running low**, or **out until 19:32**. Gemini has no live allowance meter in Ensemble.

- **The lead runs out.** The teammate best placed takes over as lead by itself: the one with the most allowance left and the strongest model, from the same provider where possible. It is caught up on the chat and carries on with what was under way, including a goal. The chat shows one line: *"Hello took over as lead: Main ran out of usage. Main is back at 19:32."* When Main has allowance again, that line offers **Hand back to Main**. It never switches back on its own, because by then the new lead knows the chat.
- **The lead is about to run out.** It hands over at the end of its reply, never in the middle of one.
- **A teammate or an agent runs out.** Its task moves to someone with room. An agent the team started moves to another account and takes a summary of its work with it.
- **Everyone is out.** The work waits, you are told once when it goes on by itself, and the first account to refill picks it up.

Turn it off in Settings (*Hand over when an account runs out*) and you are offered the switch instead.

## Stay signed in to Claude for a year

Claude ends its usual sign-in on a set date. No app can move that date. For work that should not stop, [Claude also gives out a sign-in that lasts a year](https://code.claude.com/docs/en/authentication#generate-a-long-lived-token). It needs a Claude plan. Set it up once for each account:

1. Open the account and select **Set up** under **Sign-in**, then **Open Claude's window**. Your browser opens too. Approve it there with the account that is named, not with another one you may be signed in to.
2. Claude's window then shows a long line that starts with `sk-ant-oat01`. Select the whole line and copy it. Claude shows it only once.
3. Press **Paste** in Ensemble. Ensemble tries it with one very short question, keeps it encrypted with your Windows account (on a Mac, with the Keychain), and empties the clipboard. If you use the clipboard history of Windows, delete the line there too.

The usual sign-in stays in use for as long as it lasts. When Claude ends it, the account changes to the other one by itself, and the reply that was interrupted goes on. If something in that reply may already have taken effect, Ensemble asks you to check before you send it again. Ten days before the year is over, a card in the sidebar reminds you.

Two things are missing while an account works on its sign-in for a year: connectors you set up on claude.ai, and the allowance between replies. Sign in again whenever you like to have both back.

Anyone who has that line can use your Claude plan, so do not send it to anybody. **Remove** and **Sign out** delete it from this computer, and so does removing the account from the team. If the account is signed in with another address later, the sign-in for a year is not used, and the account says so. Ensemble offers this for Claude accounts only, because the others give out nothing like it for a personal plan.

## Stay signed in to ChatGPT

There is nothing to set up. A ChatGPT sign-in has to be renewed about every ten days, and the key for that works only once. When several agents renewed at the same moment, or a program was closed or its file was in use just then, the new sign-in was lost and you were signed out. Ensemble now renews it days ahead, with one program: from the fifth day while nobody works on the account, and from the seventh in any case. That also keeps accounts signed in that you rarely use, as long as Ensemble runs now and then.

- **Signing in again is safe.** The sign-in you have stays until you have finished the new one in the browser. Before 9.7 it was ended as soon as the page opened, so whoever closed that page was signed out.
- **If a reply is refused because of the sign-in,** Ensemble renews it once and sends the same again. If OpenAI does not accept it any more, the account counts as signed out right away and its work goes on elsewhere.
- **If OpenAI does not renew it,** the sign-in you have works on until it runs out. A card in the sidebar tells you days before that, so you can sign in again in time.
- **The account shows when it was last renewed,** under **Sign-in**.

OpenAI can still end a sign-in itself, for example when you change your password or sign out of all devices. A ChatGPT account that was already on this computer shares its sign-in with the ChatGPT app and Codex: signing out there, or running `codex login` in a terminal, ends it here too. An account you add in Ensemble has a sign-in of its own.

Gemini and Grok renew their sign-ins with their own programs, and those services decide when one ends.

## When a sign-in ends

Claude ends every usual sign-in on a set date, and using the account does not move it. Ensemble reads that date from Claude Code (2.1.318 or later). Open an account to see it, and select **Renew** at any time. From ten days before, a card in the sidebar says which sign-ins end soon and helps you keep them for a year, one after another. An account that already has one is not on it. The account goes on working while you renew. If you cancel, the sign-in you have stays. If your browser signs in with another address than before, Ensemble tells you both.

If a reply is refused because of the sign-in, Ensemble checks the account once. When it really is signed out and has no sign-in for a year, its tasks go to a teammate who is signed in. The lead hands over too, unless you have turned that off. What nobody else can take waits, and goes on by itself after you sign in again. ChatGPT gives no end date, so there is no warning ahead for those accounts; Ensemble renews them instead.

## Watches and the Inbox

Ensemble can keep an eye on things for you while you do something else: a schedule ("every weekday at 8"), failed CI runs, new issues or pull requests, a web page, a folder. Make one by asking in plain words, from **Watches** or the **Inbox** in Mission control, or with `/watch`.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/inbox-dark.png" />
  <img src="screenshots/inbox.png" alt="The Inbox: one approval that needs you, two things the watches found, and a watch that could not look because its sign-in expired" width="100%" />
</picture>

<sub>The demo team, with made-up projects and issues.</sub>

- **Silent unless something changed.** A look compares what it sees with the last time, without a model. Only a change is read, once, by the cheapest model, and most looks end in nothing and say nothing.
- **One place for what needs you.** The Inbox shows what waits for you first (an approval, a blocked goal), then what the watches found. Each item says where it came from.
- **Limits, so it never eats the allowance you need.** By default at most 60 looks a day, 30 per account, none on an account with less than 30% left, and a watch may start a team chat at most three times a day. You can change them from the Watches list.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/watches-dark.png" />
  <img src="screenshots/watches.png" alt="The list of watches: failed checks, new issues, a competitor's pricing page, and a paused morning summary, each with when it looks next and how many looks used a model" width="100%" />
</picture>

### Work nobody is watching

A run started by a watch is held to rules the app enforces itself, not rules written in a prompt. The details are in [docs/SECURITY.md](SECURITY.md); in short:

- It may read and change files inside its own folder.
- It reaches the web only on sites you approve, and each approval lasts for that run.
- Anything else that goes out or cannot be undone (a push, a post, a message, a delete outside the folder) waits for your approval. The approval covers exactly that one action and lapses after 12 hours.
- It cannot control your computer, and it gets no shell commands where there is no sandbox for them.
- Every decision goes into a record that shows if it was altered afterwards.

## Your phone, from anywhere

Turn on **Phone and remote** in Settings and scan the code with your phone's camera. From any phone browser you can follow chats live, message or steer the lead, stop the team, and approve or deny. It is off until you turn it on.

- **On the same Wi-Fi,** or **from anywhere over a private network such as Tailscale.**
- **From anywhere through a relay on your own Cloudflare account** (free plan). Everything between your phone and your computer is encrypted end to end and the relay cannot read or change it. It does serve the phone's page, which is why it must be your own and why there is no shared one. Steps: [relay/README.md](../relay/README.md).
- **The phone's Inbox:** what needs you first, then what watches found, with approve and deny, Stop for any chat, and notifications that say only that something needs you, never what a chat is about.

A paired phone cannot touch accounts, settings, permission levels or computer control. **Honest status:** the phone page has not been tried on a real iPhone yet, only in a desktop browser at phone size, and the Cloudflare version of the relay has only been run through a stand-in on a computer, not yet deployed.

## What I learned

Everything the team keeps between chats says where it came from, so you can check it and take it back.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/what-i-learned-dark.png" />
  <img src="screenshots/what-i-learned.png" alt="What I learned: notes the team keeps, each with the words they rest on, where they came from, and Open chat and Forget; one waiting for a yes" width="100%" />
</picture>

- **A source for every note:** your own words, a check that passed, or an agent's guess, which waits for your yes before it is used.
- **Project folders.** In **Cortex → What I learned**, choose a project folder, then add specific subfolders or choose **Share all subfolders**. A new group starts with just the selected folder. Removing a group leaves the notes in their original folders. Agent searches rank current notes ahead of expired suggestions and flag uncertain evidence. Shared rooms use their own memory and exclude private notebook tools, automatic project hints and automatic vault recall. Switching into or out of a room starts a fresh provider conversation. Local chat history remains visible.
- **Undo and Forget.** Undo restores a previous version. Forget removes the saved note and looks for matching text in app history and known, unedited Ensemble notebook exports. Check handwritten notes, edited copies, filenames, short fragments and external backups separately.
- **A small memory for each chat.** Each chat starts with at most 300 words chosen for it. Everything else, including the real messages of earlier chats, is searched when needed.
- **A look back after a chat goes quiet.** The fastest model keeps only what a quote in the chat backs, up to 12 times a day, with a switch in Settings.

### Follow a study in Cortex

Try `/learn how to test checkout flows`, then choose **Watch in Cortex** above the message box.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/learning-live-dark.png" />
  <img src="screenshots/learning-live.png" alt="A finished study in the demo: the topic in the middle, the pages its agents opened or requested on the left, the steps of the method on the right, and a list of what happened" width="100%" />
</picture>

The map grows from what the agents report: a page they open, a step of the method, the result of the check. Select anything to see where it came from. ChatGPT reports the pages it asks for but not whether they loaded, so those are marked **Requested, not confirmed**. An opened page isn't a verified fact. If the check sends a step back, you see it change. **Watch again** replays the study in the order it happened.

When the check passes and notes are set to automatic, the study is saved as a note in your library. Otherwise you choose. **Undo** removes that note while it's unchanged. In a shared chat, Ensemble always asks first.

You can also open a saved study from **Cortex → Learning map**, without creating a folder. Check its status first. A proposal needs review, and a pending update leaves the earlier checked method in use.

Use **Trace links** to reveal the sources, the steps that cite them and the connections to other studies and notes. Select a dot or use the lists below the diagram. The map shows a selection to keep labels readable. In a large library, use **Next** or **Previous** for more matches. Dotted lines follow explicit citations. A shared URL explains a connection. It does not establish that the claim is true. The sequence shows how the links fit together. Use the version menu to see actual saved changes.

**Preview as note** shows the exact Markdown and destination. **Create note** makes a separate copy of the current checked method, including links to up to 20 notes with a common source. If another note already uses the name, it stays untouched. Later edits to the skill leave your copy alone. Viewing the map itself runs locally and does not fetch the sources.

### Go back in time in Cortex

Open **Cortex → Graph**. The timeline runs along the bottom.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/time-travel-dark.png" />
  <img src="screenshots/time-travel.png" alt="The Cortex graph in the demo as it was on 24 July, with the timeline below and a list of the 25 notes that were new that day on the right" width="100%" />
</picture>

Drag the marker to a day, or press play to watch the graph grow. The panel lists what was new, changed, linked, moved and deleted that day, and the chat or study it came from. Select a note to see its own story. **Today** brings you back. With the keyboard, the arrow keys move by a day and Shift with an arrow jumps to the next day something happened.

**How sure are these days?** at the bottom of the panel says where the dates come from. Ensemble notices renames, deletions and new links itself only from this version on. Earlier days are drawn from the notes and links that are still here, so a total may say "at least". When a whole folder is missing, Ensemble can't tell whether it was moved, deleted or is on a drive that is away: its notes are listed as not found until they are back, never as deleted. Names from shared chats stay hidden.

### Studying a YouTube channel

Type `/learn https://www.youtube.com/@HANDLE` with the actual channel link. For a one-off report, use **Analyze this YouTube channel** followed by the link. Give the team a dated export if exact dates or counts are unavailable. Add authorized clips for close review. Native video review requires separate approval for the selected attachments.

Ensemble asks the model to compare popular and typical uploads within each format. The local `channel_study` tool calculates from supplied observations. A breakout has at least twice the median views of four or more other same-format uploads within a factor of 1.5 in age. All must be at least three days old. This is a comparison within the sample. It cannot establish what caused a video to perform well.

The team should say which videos it could watch and hear. It can group timed observations of storytelling, color, movement and sound across distinct videos. Ask for an original concept using the learned method. A guide becomes a team skill only after review. Access to playback, exact counts, sound and private analytics depends on the available sources.

An annotated comparison uses observations from **both** the breakout and the peer. Check how many uploads have notes and how many distinct peers were used. Reusing one comparison video does not create independent examples. A title or a transcript alone cannot establish the colors, camera moves, effects or sound mix.

Try asking the lead to compare the opening line, the time to the first payoff, palette, typical shot length, on-screen text, transitions, music and sound cues. Request a source and timestamp for each observation and a short original storyboard that tests one technique.

## Review a cut in Studio

[See Studio analyze the Ensemble launch film](media/studio-review.md)

Plan a film from a brief or a reference, then open the camera view to play the shot timing. The planning preview shows blocking and cue positions. A finished film needs its own rendered footage and audio.

Open a local cut in **Studio** and press **Analyze**. With FFmpeg and FFprobe available locally, Studio can measure cuts, black or static stretches, silence and audio levels. Select a mark to jump there and draft a note. With a saved plan in the same chat, compare the cut times with the planned shots. Compare two exports blind when the creative choice is hard.

**Inspect cut** opens a local review. Set the in and out points in seconds, step between source frames when timestamps are available, or play the selection with its original sound. The playhead and the last displayed frame can have different timestamps. Enter a reviewer name and save only the observations you made. To document sync, play the interval at normal speed with sound and describe a cue in both picture and sound. The panel lists gaps for each reviewer. It checks the file version again when you save. A changed file needs its own review. Playback alone cannot approve a cut.

**Keep a choice for future edits.** After revealing a blind comparison, turn on examples for this project. Mark the preferred moment, its alternative and why one worked better. For a future revision you can choose which examples to include and edit their text. The examples stay on this computer unless you include their text in a message. Choosing an example does not attach its media.

Review the flagged moments yourself. A static shot or silence can be intentional, edits can escape detection and incomplete scans can miss issues. Local measurements are separate from model review of an attachment.

To measure what a reviewer can identify, try the [blind audiovisual benchmark](../scripts/replay/av-quality/README.md). It generates short synthetic clips and a separate key for checking events, timing and unsupported claims. The optional MP4 version works with Studio. Generating and scoring the test set runs locally. Sending clips to a provider is a separate decision.

## Long chats and goals

- **Long chats.** Ensemble draws visible messages and can collapse tool details. The line above the message box stays in view when you scroll back.
- **A goal is checked when the whole team's work is in,** and waiting for the team no longer uses up rounds. A task nobody is working on is closed and reported after two minutes, and changing the lead no longer pauses a goal.
- **Require file** adds an output check to a goal. Enter a path relative to the chat folder, such as `exports/final.mp4`. Choose **Video with sound** when audio is required. If the local check cannot verify a required output, the goal stays unresolved. Check the verdict source as well. A file that decodes with sound still needs a listener to judge the mix.

## Pick up where you left off

### While you were away

Come back after a longer break, with work finished or waiting, and Ensemble offers one page. It appears as a small card and never takes over while you type. Dismiss it and it stays away. The page starts with a short note in three parts, **Needs you**, **Went wrong** and **Got done**, and below it you can decide what waits. You can open it again from **Mission control**, also for the last 24 hours.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/while-away-dark.png" />
  <img src="screenshots/while-away.png" alt="While you were away, in the demo: a short note of what needs you, what went wrong and what got done" width="100%" />
</picture>

Each chat counts once, as it stood when you came back. Work that was stopped is never called finished, and checks count as passed only when Ensemble saw them pass. The page uses what is already on your computer, so opening it costs no allowance. If you set your computer's clock by hand, the times can be wrong.

### Find what needs you

**Needs you** on the [start page](#the-start-page) brings together decisions, changes to review and interrupted work across projects. Click a row to open it. You decide whether to approve a request, resume work or send a reply. When there are more than fit, **See all in the Inbox** opens the full list. Press **Alt+J** to move through what is waiting.

**After a crash.** A request that was waiting for your OK is still in the chat, marked as closed. Nothing was approved. Choose **Continue where they left off** to resume the work, and the agent asks again if it still needs your OK.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/restored-question-dark.png" />
  <img src="screenshots/restored-question.png" alt="A demo chat after a restart: the request to run a deploy command is marked as closed, nothing was approved, and a button continues the work" width="100%" />
</picture>

**Find a chat.** Once you have four chats, you can search Mission control by chat name, project path, sidebar folder or the last message preview. Chats that need you appear first. Press **Esc** to clear the search.

**Resume a draft.** Each chat has its own draft. Before you start a chat, the draft belongs to the project folder. **Continue working** lets you return to recent drafts from other projects. If you pick a different folder while writing, the current message moves with you. Any draft already there stays separate above the box.

**Recover a failed send.** Return to the original project or, if the send created a chat, open that chat in the sidebar. An empty box can restore the message automatically. If you've already typed something else, choose **Swap with the box** to switch between the two drafts. Files and options stay with each message. Review it and press Send when you're ready.

Ensemble saves drafts locally for up to 60 chats and projects. Each can keep up to five messages aside in addition to the current draft. If local storage is full or disabled, copy important drafts before closing the window.

## Where your data goes

- **There is no Ensemble sign-up.** You use your own provider accounts.
- **ChatGPT Recents.** New Ensemble agent conversations stay out of the ChatGPT desktop app’s ordinary Recents list. Codex still saves local history so you can continue in Ensemble. This change leaves existing conversations and your account settings alone. It does not change what the provider receives or retains.
- **It runs on your computer with your own sign-ins.** Your chats, memory and settings are stored there, in `%APPDATA%\Ensemble`, and your notes in the vault you choose. Connector keys are encrypted with your Windows account (on a Mac, with the Keychain). On a Mac the folder is `~/Library/Application Support/Ensemble`.
- **Models run at Anthropic, OpenAI or Google.** The provider for each agent can receive messages, files, tool results and pages needed for its work. The provider's terms apply.
- **Connected services receive requests.** Social tools send your queries and approved changes to Buffer or Meta. Tool results can be included in the chat. Review cards retain the request in your transcript. Keep passwords and access tokens out of messages.
- **Watches, the Inbox and what the team learned** are stored on your computer too. A look at a web page, GitHub or a folder fetches only what you asked it to watch.
- **The phone relay,** if you set one up, runs on your own Cloudflare account and sees only encrypted traffic and when devices connect ([relay/README.md](../relay/README.md)).
- **Updates** come from this repository's releases.

### Check a download

Releases that list a `SHA256SUMS.txt` among their files can be checked before you run them:

- **Checksum.** Compare the file's SHA-256 with its line in `SHA256SUMS.txt`. Windows (PowerShell): `Get-FileHash .\Ensemble-Setup-<version>.exe`. macOS: `shasum -a 256 Ensemble-<version>-arm64.dmg`.
- **Where it was built.** Each file carries a build-provenance attestation from GitHub that says which workflow run, in this repository, made it. With the [GitHub CLI](https://cli.github.com): `gh attestation verify Ensemble-Setup-<version>.exe --repo Kerim-Sabic/ensemble`.
- **What is inside.** `ensemble-<version>.spdx.json` lists every package the release was built from.

How releases are signed, and what an installed copy checks before it updates: [docs/RELEASING.md](RELEASING.md).

## Honest limits

- **Windows first.** Windows 10 or 11, 64-bit. macOS is new and lightly tested; on a Mac there is no computer control and no self-update yet.
- **Plans have terms.** Ensemble uses each provider's own agent with your own sign-in, but how many accounts you may run, and how, is between you and each provider.
- **Max can use more allowance.** Start with Auto for everyday work and choose your model and effort deliberately.
- **Go crazy starts additional workers.** Expect more memory and processor use when many agents work at the same time.
- **Watches use allowance.** Looks are cheap and capped, and an unattended run keeps to the rules above, but a watch that hands work to the team uses the same plans as anything else.
- **Agents act in your folders.** You choose per chat how much they may do: ask first, edit freely, auto or full access.
- **Installer identity.** The Windows installer has no verified publisher certificate. The macOS builds are ad-hoc signed. See [Check a download](#check-a-download).

## FAQ

<details>
<summary><b>Do I need an API key?</b></summary>

No. Sign in with your supported Claude, ChatGPT or Google account using the provider's own sign-in flow.
</details>

<details>
<summary><b>Can I try it without signing in to anything?</b></summary>

Yes. Choose **Try the demo team** on the first screen, in the command palette or in Settings. Ensemble restarts with scripted agents in a fresh temporary workspace. It uses no account or model allowance. Each demo starts clean, so save anything you want to keep before leaving. **Sign in and use it for real** brings you back. [Try the landing page from the film](../README.md#try-the-films-demo).
</details>

<details>
<summary><b>Does it work with only ChatGPT, or only Claude?</b></summary>

Yes. Start with one account and add others when you want to share the work. See [Choose a lead](#choose-a-lead).
</details>

<details>
<summary><b>How is this different from sub-agents inside Claude Code or Codex?</b></summary>

Ensemble can bring several accounts and providers into one chat. Agents can message each other and share work. You can follow their conversations, set goals, request an independent review and keep memory across chats.
</details>

<details>
<summary><b>Will it burn through my plan?</b></summary>

A larger team or higher effort can use allowance more quickly. Choose Direct to keep a turn with one account. Look in the team view to see who handled the work.
</details>

<details>
<summary><b>Is a mini app safe to run?</b></summary>

It runs in a sandboxed frame with scripts only, under a content policy that allows nothing from outside: no network, no files, no popups, no access to the app or your computer. Found a way out? Please report it privately ([security policy](SECURITY.md)).
</details>

## Roadmap

Tell us about the workflow you want in [Issues](https://github.com/Kerim-Sabic/ensemble/issues).

- Publisher signing for Windows, Apple notarization and Mac updates.
- Restore more interactive state across restarts.

## Everything else

- **Memory.** Your Obsidian vault is searched before every request and every task, and each substantial chat leaves a note behind, so the next one starts from it. No Obsidian? Ensemble makes a vault for you.
- **Folder instructions.** File chats in folders and give a folder instructions, like a project's.
- **Bring your history.** Import your Claude Code conversations, with their sidebar sections as folders.
- **A browser for every agent**, shown live with every step recorded. When a site needs your sign-in, the agent asks and waits. Sites stay signed in after you close Ensemble, until you select **Forget** in Settings or the site ends it.
- **Computer control, with your OK**, for things that only exist in an app's window. Esc stops it.
- **Small things:** [take back what a request changed](#take-back-what-a-request-changed) · "Have it checked" by a fresh agent · approvals as cards with the exact command · tray and [quick ask](#ask-without-stopping-anyone) (Alt+Shift+Space) · notifications · light and dark · updates itself.

## Contributing

See [CONTRIBUTING.md](../CONTRIBUTING.md) to submit a bug, an idea or a pull request. Please follow [the security policy](SECURITY.md) to report security problems. See [the changelog](../CHANGELOG.md) for shipped changes.

### Build from source

```bash
git clone https://github.com/Kerim-Sabic/ensemble.git
cd ensemble
pnpm install
pnpm dev        # run with hot reload
pnpm dist       # build the installer into dist/
```

Set `ENSEMBLE_DEMO=1` to run the whole app with its scripted demo team, without touching any account. `pnpm auto-test` checks the engine against that team.

## License

[MIT](../LICENSE)

The brain mesh in Cortex’s graph view has its own CC BY-SA 4.0 license. Cortex after "Brain for Blender" by Anderson M. Winkler (brainder.org), CC BY-SA 3.0, as adapted by Z-Anatomy (CC BY-SA 4.0). Deep structures, brainstem and cerebellum from BodyParts3D, © The Database Center for Life Science, CC BY 4.0. See [brain model credits](../src/renderer/src/components/cortex/graph/assets/brain/CREDITS.md).
