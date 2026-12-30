# Changelog

What changed in each version of Ensemble. Earlier versions are described on the [releases page](https://github.com/Kerim-Sabic/ensemble/releases).

## 9.7.0 (2026-12-30)

**Decide in the reply itself.** Under a table of options, press **Help me choose**, then press what matters to you, most important first. Ensemble marks the option that comes first and says why, and what would change it. Where either end could be better, it asks you. Where a figure is missing, it says so. **Go with** puts your decision and its reasons in the message box. This works on ordinary tables from any of your agents.

**Answer questions where they stand.** When an agent asks you several things in a list, press **Answer here** and fill in each one. **Add to your message** puts your answers in the message box as one numbered passage.

**Calculators work back from a result.** Choose **Set a target**, type what it should come to, and see what each number would have to be. You can keep versions side by side, and your numbers are still there when you come back from another chat. A number past the end of a slider counts, and Ensemble says so.

**Clearer comparisons and forms.** A scored comparison says why one option leads and what would put another first. You can also rule options out. A form says what is wrong when you leave a field, and takes you to what is still needed.

**Ask for another view.** Point at a reply and choose **Show this as** to ask for a chart, a comparison or a calculator, among others. Before you write, **Answer as** under **+** does the same for the next answer.

**Your message stays yours.** These answers add to what you have already written and keep to one passage in it. Once you edit that passage, Ensemble leaves it alone. You send it when you are ready.

**Stay signed in to Claude for a year.** Claude ends its usual sign-in on a set date, however much you use it. It also gives out one that lasts a year. Set it up once for each account, and Ensemble changes to it by itself when the usual one ends. The reply that was interrupted goes on, and nobody has to sign in. Ensemble keeps it encrypted on your computer. You find it on the account, under **Sign-in**.

**Stay signed in to ChatGPT.** Agents that renewed a ChatGPT sign-in at the same moment could lose it, and you were signed out. Ensemble now renews each one days before it runs out, with one program that is left to finish. If OpenAI does not renew one, a card tells you days before it ends. Signing in again keeps the sign-in you have until the new one is finished; before, it was ended as soon as the page opened. If a reply is refused because of the sign-in, Ensemble renews it and sends the same again. There is nothing to set up. OpenAI can still end a sign-in itself, for example after a new password.

**Know before a Claude sign-in ends.** Ensemble now shows the date on the account, tells you from ten days before, and renews a sign-in with one button. The account goes on working while you renew, and if you cancel, the sign-in you have stays.

**Work goes on when a sign-in ends.** If a Claude or ChatGPT account turns out to be signed out, its tasks go to a teammate who is signed in. What nobody else can take waits, says so, and goes on by itself after you sign in again.

**Websites stay signed in.** Sites you sign in to in the built-in browser now stay signed in after you close Ensemble, also those a site would end with the browser. Ensemble keeps those encrypted with your Windows account (on a Mac, with the Keychain). **Forget** in Settings still signs the team out of a site, and a site can still end a sign-in itself.

**Fixed.** The chart and the order of a table now follow figures that change while a reply is still arriving. After a choice from the **+** menu, the keyboard is back in the message box. A review can name a file that does not exist yet in a folder reached through a link, as many are on a Mac.

## 9.6.0 (2026-12-29)

**A quieter workspace.** The Work sidebar reserves **Needs you** for decisions you can act on. Older failures stay available under **Did not finish**. New Ensemble agent conversations stay out of the usual ChatGPT desktop Recents list. Existing conversations are left alone.

**Independent reviews.** Ask the lead to hold a task until a teammate approves the work. Ensemble checks the reviewed files and reports again before starting that task. You can also require a specific revision, a capability or a local deliverable. Shortened reports preserve recognized warnings from the omitted section.

**Picture and sound.** In Studio, use **Inspect cut** to step through frames, play a selected interval and record what you saw and heard. Media reviews show gaps separately for picture and sound. After a blind comparison, you can keep your choice as a project example and decide when to include it in a revision.

**Project memory.** Choose which folders share notes. Current notes take priority over expired suggestions, and shared rooms exclude private recall.

## 9.5.0 (2026-12-28)

**Send work to Grok Bot.** Press **Ctrl+K** on Windows or **Command+K** on Mac, then choose **Send work to Grok Bot**. Write a task and choose **Open in Grok Bot** to review it in the Bot app before sending.

To send directly from Ensemble, connect a [Grok Bot routine with a webhook](https://docs.x.ai/grok-bot/routine-triggers#webhooks). Once connected, you can also start from an answer in a chat and edit the text before you send it. Grok Bot replies in its own app.

**Grok can also join your team.** Choose **Add account → Grok** to sign in to Grok Build. It can lead a chat or take a task while you are there. Each account has its own sign-in folder.

## 9.0.1 (2026-12-27)

Three repairs for long days with a big team.

- **Waiting no longer uses up a task's time.** In 9.0 a task was stopped after two hours on the clock, even when its agent had spent most of them waiting for you, for another agent or for a long command. Now only work counts, and one step counts for two minutes at most. The usual limit is four hours of work.
- **A question between agents no longer holds anyone up.** When the agent that is asked is in the middle of something, a copy of its conversation answers at once. The copy can only read, and it uses some of that account's allowance. An agent that asks waits two minutes at most. A later answer reaches it as a note.
- **Much less writing to your disk.** With many agents at work, Ensemble kept writing long chats out again in full. In our local test with 14 long chats it now writes less than a tenth of that. Each change is still saved as soon as before.

### Good to know
- If you set your own time for a task, it stays, and now means minutes of work. An agent that mostly waits can therefore stay on a task longer than before. You find it in **Settings** as **Time for one task**.
- A task that was under way in 9.0 starts its time anew.
- Gemini, the Operator and agents in a run that nobody is watching have no copy to answer for them. Their answer comes when they are free.
- If you go back to 8.7 or older, close Ensemble the normal way first. After a crash, an older version may not show the last part of a long chat.

## 9.0.0 (2026-12-25)

Faster, calmer, and you can watch it work. Point at a result to change it, and take back what a request changed.

### Watch it work
- On a wide window your chat stays on the left. **Live** opens beside it when work starts and shows each agent: the file being written, the command and what it prints. Drag the timeline back to any earlier moment.
- When the work ends, the **Result** or the **Sources** take its place. While the team works, the view does not jump around.
- Links the team opened are numbered, and a link nobody opened says **not verified**. **Sources** lists what an answer used.

### Change a result by pointing at it
- A page or a running program opens beside the chat. Click a spot, say what should change, and send several marks at once.
- Every version stays within reach: compare an older one, or choose **Bring this version back**. Select words in an answer to ask about them or have them changed.
- Before you look, Ensemble opens each page and program the team made, at desktop and phone width, and tells the agent what is broken. When it is not certain, it says nothing.

### Take back what a request changed
- **Undo changes** under the answer shows the files, who changed each, and takes back the ones you tick. Files that may hold your own changes start unticked. **Bring changes back** reverses it.
- Not covered: work you add from a task's own copy, files your `.gitignore` leaves out, and files over 5 MB. Very large folders, and the first request in a very large project, may have no undo.

### A calmer app
- Finished work closes with one card: what was made, how long it took, what passed or failed and what nobody has verified. The button beside an open point only writes your next request. You press Send.
- The message box shows **+**, the way of working and **Send**. The folder and permission stand under it.
- The start page says what matters most now, with one button. One number counts what needs you, everywhere.
- **While you were away** is a short note: **Needs you**, **Went wrong**, **Got done**.
- When finished work is not in your project yet, the card says so. The review is in plain words, and **Add all** takes everything in one go.
- When an agent wants your OK, you read its reason and the exact command, on your phone too.
- **The Operator asks before it spends money or sends messages in your name**, also at **Full access**. Turn either question off in **Settings → Permissions**.
- **What's new** is a tour now, with buttons that open the real thing.

### Ask without stopping anyone
- Press **Alt+Enter** while the team works, or type `/side`, to ask about the chat. **Take into the chat** brings the answer along.
- Press **Alt+Shift+Space** over any program for a small bar.

### Less waiting
- In our local test with 300 chats on a busy computer, the message box is ready 0.9 seconds after starting instead of 1.6 in 8.7.
- Agents start with the likely files and are told which commands take long, and **Live** shows what is usual, such as "usually 40 s". A finished report reaches the agent that asked at once.
- ChatGPT agents keep one program open and take your words while they work: 0.05 seconds instead of 0.57 in our local test. A faster mode in your plan shows under **Speed**.
- With a team at work, the window used 0.2 processor cores instead of 0.7 in our local test.
- Ensemble says how long work like yours usually takes, and how much is left, after a few similar jobs. Set **Ready in** to say when you need it.

### Changed
- The work opens beside the chat by itself. Turn off **Settings → General → Open the work beside the chat** to stop that.
- **Ctrl+1** to **Ctrl+5** are now Chat, Live, Result, Team and Sources.
- **Alt+Shift+Space** opens the small bar. It used to bring up the window.
- While the team works, **Alt+Enter** asks on the side, and so does **?** when you are not typing. To send after the reply, press **Alt+Shift+Enter**.
- Three things are on by default: **Keep a way back** (copies of your files stay on this computer for 14 days), **Know my projects** (a map of your files, made here) and **Notice when an agent goes in circles**.
- In Auto, a second agent checks only risky or hard work, and agents hand work on less often. **Max** works as before.
- The lead reads each report as it comes. **Read finished reports together** saves some allowance.
- **Settings** keeps rarer rows under **Advanced**, with plainer names. A search finds them all.
- The model name moved under **+** (**Model**), as did goals, loops, **Send to** and **Improve this message**. Your accounts are under **Accounts** in the sidebar, and **Team** has a **Map** and a **List**.
- **Mission control** now holds **Now**, **Inbox**, **Watches** and **Usage**.
- The recap box, the run line and the strip of agents at the top are gone. One line above the message box takes their place.

### Fixed
- After you stopped a reply, words it had already taken in could reach the agent a second time.
- A project folder can no longer start its own programs through a ChatGPT agent or have itself recorded as trusted.
- Two libraries the Operator uses have security fixes.

## 8.7.0 (2026-12-22)

- **Pictures open over the whole window.** A new viewer with a round close button that is easy to hit, and one row of buttons that shows how far you have zoomed in. Click a picture to go closer and drag to move around. **Esc** or a click beside the picture closes it.
- **Drop files anywhere.** Drag files, folders or pictures onto any page and they go into your message. Before, only the message box took them. You can also drag a picture from the chat into your message. Nothing is sent until you press Send.
- **Esc asks before it stops several agents.** When a stop would end the work of more than one agent, the first press only says so and the second one does it. A single reply still stops at once.
- **Your allowance in plain words.** Mission control says how much each account has left and when it refills, for example "81% left" and "refills in 3 h".
- **Easier on the eyes.** On dark pages, cards stand out from the background. Small grey text is easier to read. The sidebar, the search, the account window and lists to choose from are tidier.
- **Previews start where a sentence starts.** The last words on an agent's card could begin in the middle of a word or show code. The page about your time away no longer runs headings into the text.

## 8.6.0 (2026-12-22)

- **Restarting into an update takes seconds, not minutes.** Ensemble unpacks and checks the new version while you work, so **Restart now** only has to put it in place. In our test that took 16 seconds, where 8.5 took over four minutes. The card shows the size and the time left. This is for Windows, starts with the update after this one and needs about 2 GB of free space.
- **An update keeps the version you have until the new one is whole.** If the new one can't be unpacked, for example because the drive is full, nothing is installed and Ensemble tells you why. If it can't start on your computer, the one you had comes back by itself. If the power goes while the two change places, Windows puts your version back when you next sign in.
- **What's new, in the app.** After an update, Ensemble tells you what changed since the version you had. Open it any time from the logo's menu.
- **Use Google Colab.** Your agents can write and run code in a Colab notebook, for training a model or rendering on Google's computers. Set it up under **Connectors → Google Colab**. Ensemble asks before the first use in each chat, and again before a chat may use another chat's notebook. Only you can say yes. It uses your own Google sign-in and Colab plan.
- **Effort is easy to find.** The effort level is now always in view under the model list. Set it with one click, for one account or for all your accounts of the same kind.
- **See how much Gemini you have left.** Open your Gemini account to see what Google says is left, and what you used in Ensemble. If Google gives no clear number, Ensemble shows its words instead of guessing.
- **Time travel tells missing from deleted.** When a whole folder is missing, its notes are listed as not found, no longer as deleted. Deletions an earlier version already recorded stay in the timeline.

## 8.5.0 (2026-12-22)

- **See what happened while you were away.** Come back after a longer break and Ensemble offers one page: what finished, what needs you, what went wrong and how to go on, with the pictures and files the agents made. Answer and review right there. It uses only what Ensemble recorded, so it costs no allowance. Open it again any time from Mission control.
- **Answers you can use.** Say what matters most in a comparison and see it sorted for you. Ask about one point of a chart. A calculator's **Use these numbers** puts your figures in the message box. Money keeps its currency, and a question you have answered stays answered.
- **Bring back works in more cases.** If a branch you made later has taken the old name, the copy returns on a new branch. A failed try, or a project that was away on another drive, starts the 30 days again, so nothing is deleted before you had a fair chance. It also works when git was cut off while making a folder in the same project.
- **The faster start works on Macs.** 8.4 judged a Mac to be short of memory when it wasn't, so messages there set off no sooner than before.
- **Time travel dates new notes exactly.** Some new notes were shown as written "on or before" a moment, when Ensemble knew exactly when they came.

## 8.4.0 (2026-12-22)

- **Messages set off sooner.** Ensemble gets an agent ready while you type, and keeps its program open between messages. In our local test, a follow-up message reached it in about 0.1 seconds instead of 1, and the first message of a new chat in about 0.25 seconds instead of 1.8. The time a model spends thinking is not part of this.
- **Typing never runs a project's own scripts.** If a folder has its own Claude settings or tool servers, nothing starts there until you have sent a message in it. If those files change, Ensemble waits for you again.
- **Quick replies are on.** Greetings, small questions about code and well-known technical terms get a short answer in Auto, without the long thinking. The reply says **Quick reply**, and **Think longer** asks again the full way. Work, and questions about health, law, money or safety, keep full effort. Turn it off in **Settings → Team → Quick replies**.
- **The right method for the job.** Asking for an app with a video in it, or a film with a screen in it, is now read more accurately, so software keeps its tests and films keep their review.
- **Clean up old work copies, and get them back.** Each coding task works in its own copy of your project, and finished copies take up space. **Settings → On this computer** can now remove them. Files your project's history doesn't have are set aside for 30 days, and **Bring back** restores the copy with its staged and unsaved work. The same now goes for **Discard** and **Merge**. Nothing is cleaned up by itself until you turn that on.
- **A project can't slip in its own git.** On Windows, a program named `git.exe` lying in a downloaded folder could run when Ensemble opened a chat there. Ensemble now uses only the programs installed on your computer.
- **A clearer report near a limit.** When a task ends past its limit without saying that it is done, the lead is told why it isn't counted as finished.

## 8.3.0 (2026-12-22)

- **Travel through time in your notes.** The Cortex graph has a timeline. Drag it to any day to see the notes and links you had then, or press play and watch the graph grow. Each day lists what was new, changed, linked, moved and deleted.
- **See where a note came from.** Pick a note to see the day it was written and the chat, study or person behind it. Names from shared chats stay hidden.
- **Dates are never made up.** Ensemble says how it knows each day: it saw the change, the note says so, or the file was there by then. When it can't be sure of a total, it says "at least". Links are remembered from this version on, so earlier days are drawn from the notes and links that are still here.

## 8.2.0 (2026-12-22)

- **A question survives a crash.** When an agent asks for your OK, the request is saved before you see it. If Ensemble closes before you answer, the request is still there when you return, marked as closed, with one button to continue the work. Nothing is approved for you.
- **Work near its limit gets saved.** At 80% of a task limit, the agent is asked to save and report. If the task still reaches the limit, the lead gets Ensemble's own record of it: the last message, changed files, commands and checks with their results. Stopped work is never shown as finished. Gemini agents can only be told between steps that use a team tool.
- **See what kind of cost a figure is.** Amounts now say whether your plan covers the work, whether it was charged, or whether the billing isn't known. The Usage page opens with "An estimate, not a bill." Work recorded before this version may show as not known.
- **Your question stays above the answer.** In a short chat with a chart, your message could go missing until you scrolled. It now appears right away.
- **The Cortex graph releases its memory.** Each visit to a large graph kept about 30 MB. Memory now stays level.

## 8.1.0 (2026-12-22)

- **See your whole team at work.** The Team tab now shows the lead, everyone below and what each is doing. A bar at the top takes you to anything that needs your OK. Finished agents move out of the way, and larger teams group by the kind of work. This view replaces Groups, Map and Network.
- **Watch the team learn in Cortex.** Ask the team to learn something and choose **Watch in Cortex**. The map grows as agents report the pages they open, write the method and check it. Pages that ChatGPT requests without confirming are marked. Replay a study in the order it happened.
- **Keep what the team learns.** With automatic notes on, a study that passes its check is saved in your Cortex library with links to related notes. You can undo it. Shared chats always ask first.
- **The old worktree cleanup is gone.** The **Clean up** button in Settings could remove uncommitted work and unmerged branches from stopped tasks, so it has been removed. A safer version is in progress.

## 8.0.1 (2026-12-22)

- **See new models when you open the picker.** Chat and team settings refresh the list for your Claude, ChatGPT or Gemini account. You can retry without losing your selection.
- **See which Claude version you’re using.** The picker names the current version behind Opus and Sonnet. This release includes Claude Code 2.1.354 for Opus 5.6 and Sonnet 5.6 on eligible accounts. For a standard native installation, you can turn on **Keep Claude Code updated** in the account settings.

## 8.0.0 (2026-12-20)

- **Choose the result you need.** Open Auto and choose a quick reply, an answer without team tools, or a specific deliverable with checks. Type `/progress` to see how work is going without interrupting it.
- **Pick up interrupted video reviews.** Estimate a full pass locally before sending. Run details separate the latest picture and sound times. Optional checkpoints help you resume selected clips, even after reordering them. Native review still works in sections and requires fresh approval.
- **Find a setting by what you want to do.** Search across Settings, see which accounts are eligible for a handoff, and choose when to involve a signed-in Gemini. You can correct Gemini during a reply or queue a follow-up.
- **Review parallel changes before they land.** Opt into separate Git checkouts, inspect the proposed work and its checks, and recover a verified merge after an interruption. Uncertain results stay open for review.
- **Follow what the team learned.** Open a saved study in the Cortex learning map to see its sources, changes and linked notes.
- **See what a run used.** Usage separates API-price estimates from billing and shows which accounts and models contributed.

[What to try in Ensemble 8](https://github.com/Kerim-Sabic/ensemble/blob/v8.0.0/docs/ENSEMBLE-8.md) · [Measurements and limits](https://github.com/Kerim-Sabic/ensemble/blob/v8.0.0/docs/research/orchestration-8/README.md)

## 7.0.8 (2026-12-20)

- **Astra keeps reviewing large video pages.** Ensemble could mistake three shortened activity records in a row for empty results, even when the model received pictures and sound. Full timeline reviews now keep going and flag uncertain counts. Actual repeated cursors, empty results and rate limits still stop a loop.
- **Resume picture and sound separately.** When a review is incomplete, the report shows the latest picture and audio timestamps available from the connector. These labels can help you resume a review. They cannot confirm uninterrupted playback.
- **Check sound against the picture.** Astra is asked to review both together, then inspect overlapping timestamps around a sound cue or cut. A 30-second request that returns only a few seconds of labeled frames no longer hides the rest of the interval.
- **Keep media out of activity text.** Shortened audio and image results appear as summaries. Encoded media stays out of the chat.

## 7.0.7 (2026-12-20)

- **Review public YouTube links with sound.** In Connectors, set up Gemini media review with a Gemini API key. Select the links or recordings you want Gemini to inspect for one message. Your chat receives timestamped notes. Google API charges may apply. Video analysis samples pictures, so uninterrupted playback is unavailable.
- **Focus on a specific section.** A YouTube link with a start and end time requests just that interval. If Astra leaves part of a native review unfinished, Ensemble shows the time range when available. Adding another clip keeps its number consistent across the review.
- **Keep control of shared media.** Going offline cancels pending reviews and revokes sound and video permissions, including while a model starts. Going online again requires a fresh selection. If your chat restarts, it can reuse Gemini’s notes on the same account without requesting another review.
- **More reliable Cortex diagnostics on Windows.** Ensemble can match library reads when a long folder name was hidden in the activity log.

## 7.0.6 (2026-12-20)

- **Full timeline + sound.** On a compatible Astra account, approve an MP4 or WebM for native review and choose this option for a closer pass. Ensemble asks for consecutive sections and flags missing pictures, audio gaps and unfinished pages. The connector returns sections, so uninterrupted playback is unavailable. Full reviews can use significantly more allowance.
- **Choose which audio a model receives.** Use **Let it hear** for each sound file on supported models. Approval is tied to the message, account and model. A handoff or Stop ends that access.
- **Stop All clears the chat’s working indicators.** A late update from a stopped agent can no longer bring it back into the next reply. Other chats keep running.
- **YouTube playback respects offline instructions.** Say “work offline” to stop the player for everyone in that chat and “go online again” to allow it. Asking whether an app works offline affects only the current reply. YouTube links provide timestamped pictures and available captions. Sound requires an approved attachment.

## 7.0.5 (2026-12-20)

- **Get a message through to a busy teammate.** Send now lets you bring a queued request forward. If that means stopping a reply, Ensemble asks first. An unsent message keeps its attachments when you bring it back to edit.
- **Stop All can recover from an unresponsive agent.** A provider that fails to acknowledge a stop or exits mid-reply no longer leaves that reply open indefinitely.
- **Review footage with timestamps.** With the built-in browser enabled, teammates can sample pictures from public YouTube links and read available captions. The signed-out player does not send sound. For native picture and sound review, attach an MP4 or WebM and approve the clips on a compatible Astra account. Repeated requests and rate limits now have bounds.
- **Pick up where you left off.** Open a waiting question directly from Mission control, search chats by project and keep unsent drafts separate when switching folders.
- **More reliable setup.** Windows checks the files in the actual installer. A workspace that fails to open offers recovery options, including on Mac.

## 7.0.4 (2026-12-16)

- **The lead no longer does the heavy work on its own account.** Before bigger work reaches the lead, Ensemble compares how much allowance each account has left. When a teammate has clearly more, the lead hands it the work, the main part included, and keeps the plan, the check and the answer. So the accounts drain more evenly, and the lead keeps enough to lead. Quick, Direct and small changes stay with the lead.
- **Helpers spread over the whole team.** New agents and handed-out work go to the accounts with the most room, counting agents busy in other chats too, and the lead's own account only when the others are clearly busier.
- **Smarter model choice.** A model picked by hand for an account is now the most it uses: the lead always runs it, and work handed to it can run a step below when that has proven enough. What the team learns about models is used under "Save most" too, a model that fails on a task gets one more try a step up, and ChatGPT's middle step is Terra rather than its lightest model.
- An account whose allowance has not been read for a while no longer counts as having room, and a slow sign-in check no longer marks a working Claude account as signed out.

## 7.0.3 (2026-12-15)

- **Speech to text is far more accurate.** On a computer with a capable graphics card, voice now uses a much larger speech model (Whisper large-v3-turbo) on the graphics card. On our test recordings it wrote 98 of 100 product names right (75 before), misheard about half as many words of accented English, and Bosnian went from 81% of words wrong to 19%. It is faster too: about 1.6 seconds for 10 seconds of speech. The first use downloads it once (about 1.6 GB) and asks before it does. You can keep the small model instead (Settings, Voice, Speech model). Computers without such a card keep the small model.
- **"English or Bosnian (detected)".** A new voice language that tells the two apart from the speech itself.
- **Fewer words made up from noise.** Silence, typing and breathing around what you say no longer turn into text, and long dictation is read in pieces split at your pauses.

## 7.0.2 (2026-12-15)

- **Restart now shows the update while it installs, then opens Ensemble again.** Before, Ensemble closed and the update installed silently for a few minutes, so it looked as if it had quit. Now the installer window shows its progress and Ensemble opens again on its own when it's done. This already applies to this update.
- **An update can't be cancelled half-way.** If files are briefly locked during an update, the installer keeps trying and then checks every file, instead of offering a Cancel that left an incomplete app.

## 7.0.1 (2026-12-15)

- **An update can no longer leave Ensemble unable to start.** Before it touches anything, the installer checks for enough free disk space. If there isn't enough, Ensemble stays as it was, says how much space to free, and opens again. After copying, the installer checks that every file Ensemble needs to start is in place and repairs an incomplete copy on the spot. In 7.0.0, an update on a nearly full drive could leave Ensemble unable to open until it was reinstalled.
- **Restart now checks the disk first.** If there isn't room for the update, Ensemble stays open and names the drive, the space the update needs and the space that's free.

## 7.0.0 (2026-12-15)

- Explore connections by task, category or service. Paste an HTTPS MCP address into search to review a custom connection.
- Inspect Vercel projects and deployments with a scoped token. Read YouTube channel and upload statistics with a public API key or sign in with Google using a Desktop OAuth client. These tools are read-only.
- Start browser authorization for Notion, Linear, Figma, Sentry and Atlassian from the catalog. Workspace policies and provider approval still apply.

- Keep progress details inside the conversation and make it easier to jump back to the latest message.
- When a drive fills up, the updater explains what to do and stops repeating the download every few minutes.

## 6.5.3 (2026-12-15)

- In Brave and Chrome, a violet border shows which tab Ensemble is using. Each agent keeps its own coloured dot next to its name and the Stop button.
- Fixed a display issue when holding Enter to send a message.

## 6.5.2 (2026-12-15)

- **Set up your browser after updating.** Open the sidebar shortcut or find **Browser extension** in **Connectors**. Choose Brave or Chrome and copy the folder path and pairing code right from the setup window.
- **Pair once for your team.** Claude, ChatGPT and Gemini share one paired browser profile. A local adapter lets Gemini reach Ensemble tools when its CLI only accepts local servers. Your existing access choices still apply.
- **Jump to an agent’s tab.** Choose **View tab** in the extension. **Tabs agents opened** now lists open tabs even when idle or stopped. Inspecting a tab keeps agents stopped.
- **Windows restart.** **Restart now** launches the freshly installed program directly, even if a Start menu shortcut points to an older copy. An update installed on ordinary quit stays closed.

## 6.5.1 (2026-12-15)

- **Know what you’re allowing.** Browser approval buttons now distinguish access to a chat from permission to act on a site. The extension and Settings explain what happens when you press Stop. Tabs stay open, temporary approvals clear and Ask first prompts again after Resume. Always and Full access still skip those prompts.
- **Keep your browser connected through updates.** Opening the toolbar popup picks up the new wording without a forced extension reload. If an update changes the extension worker, Settings tells you when to reload it yourself.
- **See which tabs agents opened.** Settings counts the tabs agents opened, including ones left open after Stop. The browser tests now track the exact tab through closure and check that declining a site after Resume leaves the page untouched.

## 6.5.0 (2026-12-15)

- **Use your own Brave or Chrome.** Pair one browser profile from **Settings → Browser and computer**. Agents can open tabs in an Ensemble group, read pages and work with your sign-ins. See who is working on each tab and stop them from the page or toolbar. Keep **Ask first** on for chat and site approvals outside Full access.

- **Follow the work in chat.** On longer runs, **Done so far** groups completed steps and delegated tasks, separates failures and points to anything that needs your attention. Select a line to find the step or open the teammate. The bar above the composer still shows the last activity.
- **Bring Gemini to the team.** Use **Add an account → Gemini** to sign in through Google Antigravity CLI. Windows can download the helper and verify its checksum. Use one active Google sign-in, including Google AI Pro, and choose from the Gemini models that account offers. Gemini works in attended chats.
- **Connect social channels and ads.** In **Connectors → Social & ads**, choose Buffer for posts or Meta Ads for campaigns. Pick which agents have access. Connections start read-only. With **Ask before changes**, review each request on your computer before it goes out, including in Full access. Ads can spend money.
- **Try approvals without sending anything.** The demo team simulates social sign-in, account lookups and one-time approvals. It also supports a simulated Gemini lead. Live accounts require provider access and browser sign-in.

## 6.4.0 (2026-12-13)

- **See when an agent last responded.** The bar above the message box follows the active turn as you scroll. It shows elapsed time, the last update and any request for your attention. Open Run details to switch between teammates and check this computer without making a model call.
- **Understand quiet periods.** After a minute without output, Ensemble shows how long it has been quiet. Tool check-ins stay separate from new model output. Only the local session is checked, so a quiet period alone cannot tell you whether the remote model is stuck.
- **Compare more than the biggest hits.** Channel studies can pair timed observations beyond the five most viewed breakouts, count distinct comparison videos and show where observations are missing. The comparison depends on the supplied evidence.
- **Try a working result.** In the demo team, pin Max and ask `/gocrazy` to design a landing page. Switch the Northwind example between monthly and yearly pricing, open a sample week and explore it using the keyboard. The fictional demo needs no sign-in.
- **Follow along.** The [walkthroughs](docs/media/README.md) show the demo team, Astra effort choices, Run details and local Studio analysis. The [guide](docs/GUIDE.md) covers setup, permissions and building from source.

## 6.3.0 (2026-12-13)

- **Study a YouTube channel.** Type `/learn https://www.youtube.com/@HANDLE` with the channel link. Ensemble asks the team to compare popular and ordinary uploads, then map the hook, story, colors, editing, motion and sound to timestamps. For a report without a saved skill, ask to analyze the channel.
- **See what stands out.** The new channel study tool separates Shorts, regular videos and streams. It compares views against similar-age uploads and pairs observed techniques with a typical example. It works from supplied observations. Access to playback, audio and exact counts depends on the sources available. Attached clips require separate permission for native review.
- **Choose how hard Astra works.** Max reasoning selects the highest ordinary effort available on the featured Astra model. Persistent is a separate opt-in when available. Your account choice carries across chats, and the reply shows the requested effort. Higher effort can use more allowance.
- **Check a cut against your plan.** Analyze a local video in Studio with a saved shot plan. Jump to a timing difference or draft review notes from the measurements. Check any undetected cuts by eye. Analysis uses local FFmpeg and FFprobe.
- **Recover goals sooner.** The first transcript save includes the message and goal together. Ensemble also saves the active goal and completion criteria as soon as you set them.
- **Read setup more easily on Windows.** Larger text, clearer progress, high-DPI scaling and a screen reader label with the product, version and status.

## 6.2.0 (2026-12-13)

- **Edit beside the result.** Open Deliverables from the chat menu. Edit HTML, Markdown or text beside a live preview, switch a page to phone width and save a separate copy. Existing files are never overwritten by Save a copy.
- **Compare versions.** View your edit beside the original or a copy you saved in the project. Choose Edit this version to start a fresh draft. Ensemble keeps a local index of the last 30 project copies per chat and checks the file before showing it. Unsaved edits stay in memory.
- **Give precise feedback.** Pin a spot on an HTML preview. Add your note, preview dimensions and scroll position to the current chat draft. You decide when to send it.
- **Catch page problems early.** The offline preview checks for horizontal overflow, images that failed to load, missing image alt attributes and repeated element IDs. Only embedded assets load, so check external content in its intended environment.

## 6.1.0 (2026-12-13)

- **Resume interrupted work.** After an unexpected close, pick up independent tasks while teammates are offline. Tasks that need them stay paused. Add conditions when you continue, and see which tool results are still unknown.
- **Start coding with project context.** Auto and Max can recognize the package manager, common folders and available checks from local project markers. Switching folders stops queued requests from starting in the wrong project.
- **Choose models with more care.** Auto looks for evidence from similar work before using a lighter model for tasks such as database changes, payments and deployments.
- **Preview a film plan.** Play the camera moves, step through individual frames and see when sound cues land. Compare a scanned export with the plan for picture size, frame rate, duration and audio.
- **Set up and update on Windows.** Setup follows your theme. Track download progress from the logo, retry interrupted downloads and choose whether to restart now or install when you quit.

## 5.9.0 (2026-12-13)

- **A quicker start.** The three lights now appear while Ensemble opens. Reload the window if startup stalls, choose your accounts in two steps and return to recent projects from a new chat.
- **Plan a film.** Start from the composer, choose a format and visual direction, refine the timed shots and save a brief. New-chat plans stay with their project folder.
- **Review a cut.** In Studio on Windows, add notes at the playhead or compare two local videos blind. After you choose a cut, check both and draft revisions without sending them. Local picture and sound analysis uses FFmpeg and ffprobe when installed.
- **Find the right connector.** Search services and tools, filter by account and see who gains access before expanding it. Connection tests now follow paginated tool lists and discard stale results after an edit.
- **Catch up on work.** See what needs your attention, what is running and what finished while you were away.

## 5.6.0 (2026-12-12)

- **Auto, Direct and Max.** Let Auto organize the work, use Direct for one model, or choose Max for more independent attempts and checks. Find the other options in More ways.
- **Persistent reasoning.** On a supporting ChatGPT model, open the model menu and select Persistent reasoning. It can take longer and use more allowance. Your preference returns when you switch back to a supported model.
- **Video review.** Attach an MP4 or WebM and opt in to native review for that message on supported accounts. OpenAI may receive the video and audio. The agent is instructed to use only the clips you select.
- **Project memory and history.** Search what the team learned, retire outdated notes, and compare saved versions before restoring files.
- **Deliverables.** Open Deliverables from the chat menu or command palette. Preview self-contained HTML pages at desktop and phone widths, plus Markdown and text.
- **Clearer progress and recovery.** Follow the work on smaller screens, see when checks failed or became outdated, and resume interrupted requests.
- **Updates.** Check for updates manually, see download progress and retry failed checks. A release waits for all Windows and Mac installers to pass verification.

## 5.5.0 (2026-12-12)

- **Direct mode.** Pick Direct in the message menu or type `/direct` to work with your selected model for one full task without handing work off. The next message returns to your usual mode.
- **Team and Ultra.** The lead keeps related work together and can ask for independent help when useful. Ultra no longer interrupts a reply to assign idle teammates. Go crazy remains available for large parallel runs.
- **Task reports.** Empty reports and explicit partial or blocked outcomes stop dependent work. Long reports keep their conclusions. The task panel shows what finished, what is active and what needs attention.
- **New workspace.** A centered prompt, expandable shortcuts, updated light and dark themes, and a new Ensemble icon.
- **Recovery.** Small state files can keep a backup on disks that disallow hard links.

## 5.4.0 (2026-12-11)

### New

- **Full access never stops to ask you.** At Full access, every step that used to wait for your OK is now decided at once, in watched and unwatched work alike. A small, fast model on one of your connected accounts checks the step against what you asked, in a few seconds, and it goes ahead unless it clearly goes beyond your request. A step it stops is not done, and the team lead is told why. If that model cannot be reached, the step goes ahead and that is noted, except a step that cannot be undone (a payment, a message sent in your name, a deletion): it gets a second, longer try, and if there is still no answer it is held back for later instead of running unchecked. You are never asked.
- **"Approved for you" in the Inbox.** Every step decided for you is listed there with what it was, who decided and why: checked, stopped, held back or gone ahead unchecked. It is a record, not a to-do.
- **Settings › Permissions.** The level new chats start with now lives here, with two switches that are both off: at full access, ask me before spending money, and ask me before sending messages in my name. Turn one on and the Operator brings that kind of step to you again.
- **Cortex tabs and side-by-side notes.** Ctrl+click or middle-click opens a note in a new tab, Alt+click opens it to the right. Ctrl+T, Ctrl+W, Ctrl+Tab and Ctrl+\ work as you expect, each tab keeps its own Back, and your tabs come back when you start again. Ctrl+W closes a tab, never the window.
- **Find and replace in a note.** Ctrl+F finds in the note you are reading or writing, across bold text, links and code, with replace and replace all while editing.
- **Properties you edit as fields.** A note's properties (status, dates, tags, links) are fields you click and change; only the line you change is rewritten, the rest of the note stays exactly as it was.
- **A tags pane and a folder as a table.** See every tag with its count and open its notes, and see a folder's notes as a table of their properties that you can sort.

### Better

- **GPT-6.3-Astra on ChatGPT accounts.** Ensemble now runs Codex 0.177.3, which offers OpenAI's newest model (and makes it the default for a ChatGPT account that has not chosen one). The older Codex inside 5.3 was never offered it.
- **Diagnose finds two notes that disagree.** Two copies of the same checklist with different figures are found from your notes alone, with the figures side by side, and the verdict says "possibly in your notes" instead of claiming certainty.
- **The brain is easier to read.** One set of region names and colours everywhere, colour by topic, no dashed scratches across the whole brain (the note you select shows its three best possible links), plain words instead of anatomy terms on a note's card, and popovers that are no longer hidden under the side cards.
- **Rewire says why there is no one-click Apply** and what to do instead, and lists one row per brain region. Link suggestions show how well they match, and German, Spanish and Bosnian filler words no longer count as links.

### Fixed

- Colour codes such as `#f26b3a` no longer show up as tags.
- Tabs no longer shrink to two letters in a split; the tab strip scrolls sideways.
- In Settings, the section list scrolls each section fully into view below the search bar.

## 5.3.0 (2026-12-10)

### New

- **See what everything cost, in dollars.** Mission control › Usage now answers "what has all of this cost?" for every account together and each one, every model and every kind of token: fresh input, cache writes, cache reads, output and reasoning. Dollars are the official API list prices of Anthropic and OpenAI, each with the page it came from and the day it was read, so you can see what the same work would cost on the API next to what your plans cost ("Your plans cost $X a month; the same work on the API would be $Y"). Edit a plan's price if yours differs. It goes back before Ensemble started recording: the session files Claude Code and Codex keep on this computer are read once, only read, and every request is counted once. A model with no list price shows its tokens and is never counted as $0. Export the rows as CSV, and set a monthly budget to be warned before the month passes it.
- **Use Cortex in Claude Code.** Settings › Knowledge › "Use Cortex in Claude Code" connects your Cortex library to Claude Code (and to Claude Desktop, when it is installed), and it keeps working when Ensemble is closed. Claude gets the passages of your notes that answer a question within a token budget, search by words and meaning, reading, the links in and out of a note, related notes, recent changes and safe writing that refuses a note changed meanwhile, with instructions on when to use which. Before anything is written you see the exact entry and the file it goes in; the file is backed up first, and only Ensemble's own entry is ever added or removed.
- **Search finds the right note more often.** A small ranking model on this computer reads the best ten results again with the question. On our test of 50 questions the right note is now in the top five for 91% of them (86% before), and for 90% of the questions asked in other words (75% before). On a second test of 40 questions an agent asks mid-task, 96%. It is fetched the first time search by meaning runs (about 23 MB); until it is there, and if it cannot be fetched, search works as before.
- **Your agents get the passage, not the whole note.** A new `vault_context` tool hands an agent the parts of your notes that answer its question, with where each one is, in about 1,500 tokens where whole notes took about 22,000. The team is told to start there.
- **Cortex works the way you are used to, and better.**
  - **Ctrl+O opens any note** by a few letters of its name, shows recent notes first, then notes whose text has the words, and offers to make the note when there is none.
  - **Ctrl+P lists every command** with its keys: today's note, new note from a template, pin, copy link, show in graph, Rewire, Diagnose and more.
  - **Today's note and templates follow your Obsidian settings**, so the same folder, name format and template keep working.
  - **Unlinked mentions:** notes that name this one without linking to it, each with a one-click Link and Undo.
  - The side panel shows what a note links to, what links to it and what could, without repeats.

### Fixed

- **A [[link]] to a note that does not exist opened some other note.** Links now open exactly the note they name, at the heading they name, and a missing one offers to make it.
- **Making a new note could overwrite one with the same name.** It no longer does.
- **Diagnose's rewrite of a long note could drop its end.** The whole note is now sent, and a note too long to rewrite safely is refused.

## 5.2.0 (2026-12-10)

### New

- **Rewire your brain.** One button in Cortex's graph goes through every note and organises the brain for you. Every note is placed in a lobe from what it says (plans and decisions, knowledge and sources, data and systems, writing, journals and meetings, people, design and media, how-tos, admin, or "everything else" when it is honestly cross-cutting). Notes are grouped into topics, each named from the notes' own words and given its own colour, the same in light and dark and the same the next time you rewire. Rewire also finds the links your notes are missing, each with a one-line reason, gives notes that link to nothing their best one to three links, and lists notes that look like the same note twice and links that point at notes nobody wrote yet. It never edits a note by itself: links are written only when you say so ("Apply 23 strong links" shows exactly what will be added where), only ever added at the end of a note, and Undo takes them back out byte for byte. A note you changed in the meantime is left alone. A note's own `brain_region` always wins. It works by meaning when search by meaning is ready and by words until then, on this computer; a library of 1,500 notes takes about five seconds.
- **A better-wired brain finds more.** What Rewire learns about which notes belong together is used by search and by a note's Related list: a strong match brings up the notes it is wired to, next to it. On our search test this kept every held-out question's note in the top five and found one more of all 50.
- **Diagnose.** Say what is going wrong in your own words ("my models make bad animations"). Cortex looks at the chats where it went wrong and the notes the team actually read in them, and at notes about the subject that are outdated, contradict each other, are duplicated or too thin, or are wired to the wrong things. It marks the likely causes as tumors on the brain, each with its evidence and a plain reason, and says honestly when the cause is probably not in Cortex at all. For each one you can Rewrite it (you see the change before anything is saved), Rewire its links, Remove it (it moves to a folder you can restore from) or Dismiss it. Nothing changes without your yes. Its judgement and rewrites use the everyday model through the accounts you already have, at most 30 calls a day; without a model it goes by the evidence alone and says so.
- **A calmer graph.** Rewire and Diagnose are the two buttons at the top; the camera views, colours and filters live in one quiet View menu. Colour the brain by lobe, topic, folder, type or tag, and click a row of the legend to see which notes it holds.
- **Notes that are easier to use.** Titles wrap instead of being cut off, lists can be filtered by folder and sorted, a Today page shows what changed and what needs a look, each note shows its Related notes with a one-click link (and Undo), and Review groups what needs attention, open tumors included.
- **Minimise the team list.** The arrow beside "Team" in the sidebar folds the list to one row of lights; hover one to see who it is and what it is doing.

### Fixed

- **A folder in Cortex showed only its first 200 notes.** It now lists all of them.

## 5.1.1 (2026-12-10)

### Fixed

- **"The app stopped this task because the same FileChange edit was made 3 times" no longer stops work that was going fine.** ChatGPT teammates report a file change as a path and a kind ("update"), never the change itself, so editing one file three times in a turn looked like the same edit three times, and the task was stopped. A file change is now judged by what the file held afterwards: three different edits are ordinary work, and only the same contents three times counts as going round in circles.
- **Plain words when a task is stopped.** The message names the file ("Pricing.tsx was left with the same contents 3 times, so the edits were not getting anywhere") instead of the tool's own name, and says where to change the limit.
- **The limits can finally be changed.** The message told you to raise the limit in Settings, but there was nowhere to do it. Settings › Models and allowance now has Task limits: same step repeated, steps failing in a row, steps, time and cost for one task, with a Reset limits button.

## 5.1.0 (2026-12-08)

### New

- **See the limit resets your accounts hold.** ChatGPT and Claude give out free resets that restore an allowance when you choose, instead of waiting for its refill. Ensemble now shows them. For each ChatGPT account: how many resets it holds, what each restores, when it expires, and whether it is worth using now (ChatGPT only accepts one once more than 20% of a window is used). They appear in Mission control › Usage (a new "Resets you can use" card for every account), in each account's own settings under its allowance, and in the account's hover card in the team list. The lead sees them too, so it can tell you when one is about to expire. Claude does not share its resets with apps like Ensemble, so Claude accounts say that and link to the page where they are listed (claude.ai, Settings, Usage).

## 5.0.1 (2026-12-08)

### Fixed

- **A browser the team opened could stay open until you quit Ensemble.** An agent's browser closes by itself after 20 minutes unused, but not while someone is watching it. If the window reloaded or its page crashed (Ensemble reloads it by itself after a crash) while a live tile was showing the browser, the tile could never say it was gone, so the browser counted as watched for good and was never closed. The viewers are now cleared when the page reloads or dies, and tiles that come back count themselves in again.

## 5.0.0 (2026-12-08)

### New

- **Cortex, your knowledge in Ensemble.** Cortex replaces the Knowledge view: notes in plain Markdown that Obsidian can still open, an editor that shows the formatting as you type, search by words and by meaning (on this computer, nothing is uploaded), a review queue for broken links, orphans and notes worth a look, and a graph tab that shows your notes inside a 3D brain. The team's vault tools, memory and chat search all go through it.
- **Bring your notes from Obsidian.** Onboarding finds your Obsidian vaults, shows what is in one, then copies it into Cortex and checks every file byte for byte. The original vault is only read, never changed.
- **The Operator, a teammate that runs errands on the web.** It finds, compares, fills in forms and books, and asks you in the Inbox before it pays, sends, signs in or deletes anything. Watch it work in the live view. It runs on a computer of its own: a private Linux system on this PC (WSL 2), set up from Settings › Operator, that cannot see your files or your other programs. Connect a model in the same place. Built from n8n's Nod (Apache-2.0), with its LICENSE and NOTICE; no telemetry.
- **What the team has used.** Mission control has a Usage tab: cost and tokens by day, teammate, model and task, where the month is heading, and a monthly budget that warns before it is passed.
- **Each coding task in its own worktree.** A teammate's code changes land on a branch of their own. Review the diff, the checks and the commits, then merge, ask for changes or discard.

### Better

- The team spends less for the same work: a briefing that stays the same from turn to turn (so it is cached), fresh sessions when a chat grows long, a guard against loops, and a budget per task.
- Searching past chats is faster and finds messages by meaning as well as by words.

### Fixed

- Forget now also clears a chat's last-good copy and any save still waiting beside it. When a save was due at that moment, the forgotten words could stay in the chat's backup file.
- A brief that names pictures by a Mac or Linux path now sends them along. Only Windows drive paths were recognised.

## 4.1.0 (2026-11-29)

### New

- **Tell the team to learn, and it really does.** Type `/learn` and a topic, or say "learn how to…", "study…" or "nauči…". The team researches it from good sources, tries the method where it can, and writes what it learned as one focused skill. A model that did none of the study checks every claim against the sources before the skill is used; a skill that fails the check waits, with what to fix. From then on the team reads that skill before doing that kind of work, and each skill counts how often it was used and how the work turned out. "What I learned" has a Skills section where you read, turn off or remove them. Earlier versions are kept.
- **Better pictures.** A picture task now carries the reference pictures its brief names as real images, numbered, so the image agent can match them; before, it only got their file paths in words and never saw them. Picture work waits for an account that can make pictures instead of moving to one that would draw it. The image agent works as an art director: 3 or 4 variations of each asset that matters, each judged against the brief and the references, one change at a time, at the final size from the start (never enlarged afterwards). This method ships as the team's first built-in skill, "image-direction".

## 4.0.1 (2026-11-29)

### Fixed

- **Links in replies to files on your computer work.** "Open the gallery", "Download the zip", "Copy the captions" and links to a file or folder did nothing when clicked: only web addresses were followed. Now pictures and videos open in the picture viewer, pages, documents and folders open with their usual app, archives, installers and scripts are shown in their folder (a click never runs anything), "Copy …" puts the words of a text file on the clipboard, and a link to a file that is gone says so. Links written as drive paths, `file:` links, paths with a line number (`watches.ts:530`) and paths relative to the chat's folder all work.
- **Closing a picture no longer closes Ensemble.** The picture viewer covered the title bar, so its close button sat under Windows' own close button. The viewer now starts below the title bar.
- Work nobody is watching in a folder reached through a link, a junction or a short path no longer asks before editing its own files. A link inside the folder that points outside still asks.
- Try the demo team runs its full Go crazy team on a small computer. On a 4-core laptop it stopped at 24 agents.
- The automatic checks on GitHub pass on its smaller Windows and Mac machines.

## 4.0.0 (2026-11-20)

### New

- **Watches and an Inbox.** Ensemble keeps an eye on things by itself: a schedule, failed CI runs, new issues or pull requests, a web page, a folder. It says nothing when nothing changed and puts what it finds in your Inbox, next to the approvals and goals that wait for you. A look costs nothing unless something changed; then the cheapest model looks once. Make a watch in plain questions or with `/watch`. Daily limits keep this from using the allowance you need, and watches may start a team chat at most three times a day.
- **Rules for work nobody is watching.** A watch's run may read and change files in its own folder. It reaches the web only on sites you approve, from its first step, and each approval lasts for that run. Anything else that goes out or cannot be undone (a push, a post, a message, a delete outside the folder) waits for your approval, which covers exactly that action and lapses after 12 hours. Computer control is refused, and so are shell commands where there is no sandbox. The app enforces this, not the prompt, and every decision is written to a record that shows if it was altered.
- **Your phone, from anywhere.** Reach Ensemble on any network: over Tailscale, or through a relay you run on your own Cloudflare account. Everything between the phone and the computer is encrypted end to end, so the relay cannot read or change it. The phone has an Inbox (what needs you first, then what watches found) with approve and deny, Stop for any chat, and notifications that say only that something needs you, never what a chat is about.
- **What I learned.** Every note the team keeps says where it came from: your words, a passing check, or an agent's guess that waits for your yes. Undo any change, or Forget a note, which removes it everywhere. Each chat starts with a small memory chosen for it (at most 300 words); everything else, including the real messages of earlier chats, is searched when needed. After a chat goes quiet, the fastest model looks back and keeps only what a quote in the chat backs, up to 12 times a day, with a switch in Settings.
- **Use Ensemble from your phone.** Turn on Phone and remote in Settings, scan the code with your phone's camera, and from Safari or any phone browser you can follow chats live, message or steer the lead, stop the team, answer approvals and questions, and pick up work that was cut short. It works on the same Wi-Fi, or from anywhere over a private network such as Tailscale. It is off until you turn it on, it answers only the local network, and a paired phone cannot touch accounts, settings, permission levels or computer control.
- **Shared projects.** Share a chat's project with a join code: the other person's team gets the shared project notes and can message yours, directly between the two computers and sealed. The host can remove a member or stop sharing at once.
- **Evidence under every reply.** What changed, what ran, what passed, who reviewed it and what is still uncertain, built from a record the app keeps of every step. A met goal reads as met, and stopped or failed runs show what happened before they ended.
- **From GitHub.** Start from an open issue, a pull request or a failed CI run (or type `/github` with its address). The team reproduces, fixes or reviews it, a fresh checker confirms it from the evidence, and nothing is pushed or posted to GitHub. A closed issue or merged pull request asks before it starts.
- **Voice.** Speak into the message box (the microphone, or Alt+V). Speech becomes text on this computer and nothing leaves it; "send it", "stop", "new chat", "ultra on" and "make this a goal" work as spoken commands. The first use downloads the speech model and runtime once, about 105 MB, and the runtime runs only if it matches the copy Ensemble expects.
- **Quick, Team and Verified** are the main ways of working. Plan first, Council and Deep research are under More, and Ultra and Go crazy under Advanced. Each says what you get, not how many agents.
- **A first run that reaches real work.** Sign in, choose a project folder (or a recent project), and start one task picked for that folder, in two or three clicks. Without a folder the team works in a new Ensemble folder in Documents, never your home folder or a drive root.
- **macOS (new, lightly tested):** builds for Apple silicon and Intel. No computer control and no self-update on a Mac yet.

### Faster and lighter

- **Long chats stay smooth:** only what is on screen is drawn, so thousands of rows scroll like a short chat, and every message can be reached by scrolling.
- Typing and scrolling no longer stall while a big team works: updates that change nothing redraw nothing, and side panels catch up in the background.
- Idle agents' programs close after 4 minutes and reopen on their next turn, which frees their memory.
- Saving is lighter: transcripts are written at most every 10 seconds while an agent streams (your messages and approvals are still saved at once), and task lists once per burst.

### Goals that finish

- **A goal is checked when the whole team's work is in,** and the check sees everything since the last one. Waiting for the team no longer uses up rounds, and a goal is no longer stopped for "no work done" while the team was working.
- A task nobody is working on any more is closed and reported after two minutes, instead of keeping a goal and its lead waiting for ever.
- Changing the lead no longer pauses a goal: the new lead is told the goal and carries on. A lead that runs out of allowance makes the goal wait and carry on by itself when the allowance is back, and a reply that fails is tried again twice before you are asked.
- "You've hit your limit" replies are recognised as running out of allowance, so the work moves to another model or teammate instead of repeating the notice.
- An empty "finished" signal no longer closes a task with "left no report" while its agent is still working.
- The goal bar says what a goal is waiting for, such as "Waiting for the team".

### Safer and sturdier

- **Saves cannot leave a half-written file:** each save is checksummed, the last good copy is kept, and a crash at any point leaves either the old state or the new one.
- **Updates can be signed with the project's own key,** and installed copies then refuse an update whose signature does not check out. Releases carry checksums, a software bill of materials and a build-provenance attestation. (Signing is switched on once the keys are set up; until then updates work as before.)
- "Restart to update" picks up only the work it cut short, not chats you had left alone.
- The local tool server the agents talk through limits size, time, concurrency and origin.
- A watch's finding can never start a loop, a goal or Ultra by how it is worded. A run nobody is watching treats its folder, the vault, memory and earlier chats as text other people may have written, so it asks before any request to the web.
- How many agents this computer can carry is measured from the agents' real memory and processor use, not assumed.
- **Model choice learns from real evidence only:** independent reviews, checked goals, and test and build runs, not a task merely finishing. A change of model is confirmed on tasks held back for the purpose, and each choice comes with one sentence saying why, with the counts.

### Also in this release (prepared as 3.7.2)

- **Every account leads its own part in Ultra and Go crazy.** The lead now gives each teammate that has allowance a whole branch of the work: a version to build, a region to lead, a set of angles to research. That teammate runs its branch with agents of its own, and those can start theirs. Before, a lead could do everything with agents it started itself, so the other accounts' own agents never got a task, even while their allowance was being used. If a lead still leaves a teammate out, Ensemble sends it back once to hand that teammate a branch, also while a long first reply is still under way.
- **The Team tab shows each account's share.** A strip of accounts at the top says how many agents each one carries and how many are working right now. An account's card says "5 agents on this account · 3 working" instead of "Free" while agents run on its sign-in, and says why when it gets no new work: signed out, out of usage until a time, or nearly out and used last. Every agent's card names the account it runs on.
- **Chats that were already under way adopt an update.** On the first start after an update, agents that an older version had piled onto one account are shared out over the accounts that can take work, each carrying on with a summary of what it did. A chat that the update's own restart cut short is picked up again by itself.
- A teammate's branch stays on its own account while the accounts stay even. The even spread from 3.7.1 still decides when one account gets ahead.
- The allowance of ChatGPT accounts is looked at again whenever the lead gets a message, so an account that refilled is used right away.

## 3.7.1 (2026-11-18)

### Fixed

- **The whole team works in Ultra and Go crazy.** Agents are now spread evenly over every account that has allowance. Before, a lead could name its own account for every agent it started, which left the other accounts idle and ran that one dry. The app now counts the agents already living on each account when it places a new one, and an agent asked onto an account that already carries clearly more than another is placed on the other, with a line saying why. The lead is no longer told to choose accounts itself.

## 3.7.0 (2026-11-18)

### New
- **Automatic handover when an account runs out.** Ensemble watches every account's session and weekly allowance. When the lead runs out, the teammate best placed takes over by itself: the one with the most allowance left and the strongest model, from the same provider where possible. It is caught up on the chat and carries on with the work, the goal included. A lead that is about to run out hands over at the end of its reply. The chat shows one line saying who took over, why, and when the old account is back, and that line offers to hand back once it is. Tasks move to a teammate with room. Agents the team started move to another account with a summary of their work. When every account is out, you are told once when the work goes on, and the first account to refill picks it up. It can be turned off in Settings (*Hand over when an account runs out*).
- **The team panel shows each account's state:** running low, out until a time, or covered by the teammate who took over.
- **The brain view.** A chat running Go crazy with a goal shows the lead in the centre, ringed by the goal's rounds, with the regions (research, building, judging, memory) clustered around it and pulses along the handoffs. Above it are the goal, the round and the last check's verdict.
- **Go crazy at full scale.** The lead starts regions, each with a lead of its own and a team under it, linked to each other, with a memory region that keeps the board current. Teams go up to eight levels deep. There is no fixed number of agents: before each new agent, Ensemble checks the computer's free memory and processor cores and which accounts have allowance. A goal set in Go crazy keeps Go crazy for every round.
- **Steer while it works.** A message sent while an agent is working reaches that work at its next step. <kbd>Alt</kbd>+<kbd>Enter</kbd> waits for the reply instead, as before.
- **Design with real images.** With a ChatGPT account on the team, design requests get an image agent of their own: a moodboard of directions first, then the assets the builders need, and the judges see the screens with the images in place.

### Fixed and improved (since 3.6.0)
- A ChatGPT lead now starts its Ultra and Go crazy teams through Ensemble instead of through Codex's own built-in helpers, so every agent appears in the network and can work with the rest of the team.
- A lead that starts too few agents for a substantial Go crazy request is asked once to start the regions.
- An effort level a model doesn't have (for example "max" on a model that stops at "high") now runs at the nearest level below instead of being refused.
- New work skips accounts that are out of allowance or close to the end of their window while another account has room.
- A task can move to another teammate more than once, and to the other provider when its own has nobody free.

## 3.6.0 (2026-11-18)

### New
- **Deep teams.** Agents start agents of their own, deeper than before: two levels below the lead in an ordinary chat, three in Ultra, four in Go crazy. Ultra may now hold up to 20 extra agents and Go crazy up to 32. A task stays open until its helpers have reported, and sending an agent home takes its helpers with it.
- **Smarter Ultra.** The lead writes a rubric first, then picks the shape that fits the request: a tournament (each builder works with its own critic on another model, a tester and a fast researcher), divide and assemble (an architect, owners for each part, an integrator), or an investigation (scouts, a check at the primary source, a synthesis). Judges who did none of the work, evidence from running or rendering, rounds of refinement and the lead's own final check apply to every shape. Go crazy adds a round where the versions critique each other between its two judging rounds.
- **The network view.** Ultra and Go crazy teams show as a network that grows while the agents work: every node is an agent and every line a handoff. It opens by default for Ultra chats in the Team tab, and appears small in mission control and in the chat. Point at an agent to see its task, model and what it is doing; click to open its conversation.
- **Live answers.** Replies can carry charts, tables, comparisons, steps, checklists, tabs, diagrams, forms, choices and calculators, drawn by the app in light and dark. Picking a choice or submitting a form answers that agent. Agents can also write mini apps that run in a locked box with no network, no files and no access to the app.
- **A higher bar for every agent.** Every briefing now says what good design, code, research and writing look like.
- **Try the demo team.** On the first screen, "See it work first" restarts the app with a scripted demo team: no account, no allowance used, nothing sent anywhere, and a bar that says so. It is also in the command palette and Settings, for showing Ensemble to someone.

### Fixed and improved (since 3.5.0)
- A button, form or mini app in an answer can never run one of the app's commands: what it sends reaches the agent as plain words.
- In demo mode the engine's waits follow the demo speed.
- A team of ChatGPT accounts alone is a full team: the goal checker, chat titles and the message improver use ChatGPT when there is no Claude account, and ChatGPT models are chosen from the allowance like Claude ones.
- Ultra runs the lead on its strongest model at high effort, and nobody in an Ultra chat is stepped down to a cheaper model by default.
- ChatGPT agents no longer wait inside a turn for a teammate's report, so reports arrive sooner.
- Stopping the lead mid-reply also takes back the tasks that reply handed out.
- The model shown for a ChatGPT account is the one its own Codex settings name.
