# Shared spaces: two people, one project, no server

How `src/main/duo` works, what it relies on, and why. The checks are in `scripts/checks/duo10*.ts`; `scripts/visual/duo10-two.mjs` runs two copies of the app against each other.

**The idea in one sentence.** Two people who share a project already share a place both can reach: its Git remote. The space lives there, sealed, on refs of its own, so nobody has to run or pay for anything new.

## How it travels
- Each person writes only one ref of their own: `refs/ensemble/<space>/<person>`. It points to one commit without a parent: a sealed record (who, notes, list of work, messages, pieces) and the sealed pieces. No branch, tag or history of the project is touched, and an ordinary `git fetch` or `git clone` does not bring it.
- Nobody writes over anybody. The whole record is sent every time, so a step that was cut off is simply done again.
- A finished piece is the difference between what both know and what stands here now, as sealed Git objects. On the other side it is put together with their files in a copy first. It fits, or it says which file does not and why. Files change only when the person presses "Take it".
- Offline or asleep: everything waits on the remote, or here, and catches up by itself.

## How it is sealed
- The code carries the address, the space and a 256-bit key. Records and pieces are sealed with AES-256-GCM and records are signed (Ed25519); a person's id is the fingerprint of their signing key. A counter that only rises makes an old record put back worthless.
- Removing somebody, or somebody leaving: a new key, handed to each who stays (X25519). The old code opens nothing new. Ending takes all records off the remote; one word, "ended", stays.
- Readable on the remote for whoever has access: that a space exists, how many people, when they write and how much. Not: names, titles, files, text.

## Limits checked (27 Dec 2026; the pages carry no date unless given)
| What | Found | What we do |
|---|---|---|
| GitHub, pushes | 6 a minute per repository recommended; one push at most 2 GB ([limits](https://docs.github.com/en/repositories/creating-and-managing-repositories/repository-limits)) | At most one push in 30 s per person, unless pressed |
| GitHub, reads | 15 a second per repository recommended (same page) | One look every 45 s while somebody is here, else every 4 min |
| GitHub, one object | 1 MB recommended, 100 MB enforced (same page) | A piece at most 40 MB, a file at most 20 MB, 150 MB kept per person |
| GitLab.com | Free: 5,000 Git requests an hour ([rates](https://docs.gitlab.com/user/gitlab_com/rate_limits/)); push at most 5 GiB ([settings](https://docs.gitlab.com/user/gitlab_com/)) | Far below |
| Actions, webhooks | Pushes of commits and tags are described, refs of one's own are not mentioned ([events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)); the workflow file is looked for in the pushed commit ([how](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)) | Our commits hold no workflow file, and nothing ran. Tried on 27 Dec 2026 with a real ref on a public GitHub repository: accepted, listed by `ls-remote`, fetchable with our refspec, no Actions run, not shown as a branch, can be deleted. GitHub only; GitLab is untested |
| Deleting | Removed commits can stay reachable by their number ([page](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository)) | This is why everything is sealed |
| Prior use | git-bug keeps its data in refs of its own on ordinary remotes ([manual](https://man.archlinux.org/man/git-bug-push.1.en.txt), [article, 20 Aug 2026](https://nesbitt.io/2026/08/20/issues-in-the-repo.html)) | Same way |

**What it costs.** Nothing to rent. No allowance is spent by looking, sending or taking. A message from the other person does reach the lead here, as a teammate's would, and that is a turn of this person's allowance: at most 12 a minute per person come through.

## What cannot happen from the other side
- Their words are shown as another person's words. They start no command, change no setting, give no right.
- Paths out of the project, into `.git`, links, names Windows cannot hold, folders that are links to somewhere else, and files named like keys are refused on arrival, even from a changed app. Git hooks never run in what Ensemble does.
- A piece with files that can start something later (`package.json`, `.vscode`, `CLAUDE.md`, scripts) says so before it is taken, and looks at the earlier pieces that come with it too. A piece that was turned down never comes in behind another.
- Git goes to https and SSH addresses only; its other transports are switched off. No Git program runs in a folder others can write to, because a hook or a setting there would start on this computer.
- What Git ignores, or ignored here at any time since sharing began (whatever `.gitignore` says later, until the person lets that one file go), `.env`, keys by name or by content, files over 20 MB, links and what is behind linked folders stay here, and the screen names them.

## Choices
1. The project's Git remote, not a direct connection, is the main way: it also works when one computer is off. The direct line of 9.0 stays for notes and messages over one network.
2. Whoever is in needs their own access to the repository. Ensemble never hands on a sign-in.
3. No remote, or a remote that is itself a folder: one sentence, and the offer of a folder both can open (a network drive, a synced folder), or the direct line. In the folder lie closed files only (`<name>.ensemble/<space>/<person>/record` and `p-<piece>`), read as bytes into our own box (`folder.ts`); the project comes as a finished piece. It may have another path on the other computer. An address like `\\server\share` is refused, chosen or in a code: opening it alone tells that computer who is signed in here.
4. Only a person gives and takes a piece. What an agent hands over waits in the tray "Going out" with its files and every change; Send gives exactly what was shown, and when a file or the people changed since, nothing leaves and the new state is shown. "Hand over" pressed by the person goes at once. Messages, notes and the list of work go at once. One piece or one join at a time writes into a project folder; the next one waits. Agents may put their part on the list, write, and propose a version for a clash. When an agent edits a file the other person is at, it is told so with the answer of that edit, as information (Claude and ChatGPT agents).
5. The project as it stands is taken without asking only in the folder that was just made for it.
6. Up to 7 people, although it is made for two.
7. Presence is what was last heard ("here 3m ago"), not a promise: there is no server that could know better.

## Not there yet
A nudge over one network so news arrives in a second instead of up to 45 s; a try with GitLab; a Mac. Git older than 2.38 is told so in one sentence.
