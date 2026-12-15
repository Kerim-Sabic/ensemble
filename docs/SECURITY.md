# Security

Ensemble runs AI agents on your computer with your own sign-ins, so a security problem in it can matter. Thank you for reporting one.

## Your browser

Pair only a profile you intend to share. Agents can see tab titles and addresses and use signed-in websites. A separate browser profile limits what is exposed. **Ask first** requests access for the chat and asks again before actions on each new site. **Always allow** and **Full access** skip those questions. A redirect can load a different site. Inspect the address and account before approving a change.

Use the extension toolbar to stop agents even if a page covers the on-page control. Stop clears the current chat and site approvals. It cannot undo actions already taken. Disconnect in Settings to forget the pairing. These controls apply to the extension. Other browser sessions and shell commands have separate permissions.

## Reporting a problem

Please report it privately, not in a public issue: on this repository's **Security** tab, choose **Report a vulnerability** ([direct link](https://github.com/Kerim-Sabic/ensemble/security/advisories/new)). Describe what an attacker could do, and the steps to show it if you have them.

You should hear back within a week. Fixes ship as a new release, which every installed copy picks up on its own.

## What is in scope

- The app itself: the window, the engine in the main process, the bridge between them.
- The locked box that Live answers mini apps run in (no network, no files, no access to the app).
- How the app stores connector keys and its own data in `%APPDATA%\Ensemble`.
- The release and update path (GitHub releases).
- The rules for work nobody is watching (below), and the phone relay in `relay/`.

Report problems in Claude Code, Codex, Google Antigravity CLI or their models to the respective provider. What an agent does inside a folder you gave it full access to is outside this policy.

## Provider sign-in and social access

Gemini uses the Google sign-in shared with Antigravity CLI. Ensemble uses the CLI's account status and requests models over its local agent protocol. Gemini and the built-in social tools are limited to attended chats.

The built-in Buffer and Meta Ads connections keep credentials in the main process. The desktop app checks the acting account, the current connection and the requested operation. Known reads may run without a prompt. Other operations require both **Ask before changes** and a fresh review of that request on the computer. A general tool approval, a phone response or Full access cannot approve a social change. A Buffer or Meta Ads server found in the account's own Claude Code or Codex settings files is switched off for Ensemble's runs, so it cannot be used around the review. Connectors turned on in the claude.ai or ChatGPT account itself, servers added by a plugin, Gemini's own settings, separate browser sessions and shell commands are outside this control.

The review card remains in the transcript. Keep secrets out of the request. After an interruption, check the service for an existing post or campaign before trying again.

## Work nobody is watching

Watches and other runs that start without you present are held to rules that **the app enforces in code**, not rules written in a prompt. The app does not try to tell honest text from injected text on a web page or in an issue, because detection keeps being bypassed. It limits what a run can do after reading anything. The idea is that a run may read untrusted text, may hold private data and may change things inside its own folder, but anything that reaches outward or cannot be undone waits for you.

The principle, which is what stays true as the details are tightened:

- **Allowed:** reading inside the run's folder, changing files inside it, and the team's own tools. Reading your notes or other chats is allowed too. Every such run is treated, from its first step, as having read text other people wrote, because the files in a folder often are.
- **Asks you first:** every request to the web (you approve the site, and that lasts for the run), every connector call, saving to memory or the vault, and anything outward or irreversible: sending, posting, pushing, publishing, writing or deleting outside the folder, a connector tool that changes something, acting on a web page, starting a goal or a loop.
- **Refused outright:** control of the computer, reading sign-in and key folders, questions to a user who is not there, and shell commands unless they run inside an operating-system sandbox. For Claude on Windows that means an unattended run gets **no shell tool at all**. For ChatGPT (Codex) the shell stays inside Codex's own sandbox: writes limited to the folder, network off.
- **Approvals are exact.** An approval covers one call, with the same tool and the same input, once. Anything else asks again. It lapses after 12 hours, and Stop revokes open ones. A run that was stopped takes nothing more until you write to it.
- **A record that shows tampering.** Every step and every guard decision is written to a log in which each line carries a fingerprint of the line before, so an edit or a deletion breaks the chain at that line.
- **Limits on use.** Daily caps on runs, and no unattended run is started on an account that is low on allowance or whose allowance is not known. Known limit: that check covers the account that leads the run. Agents the lead brings in on other accounts are held by the same rules above, the team's size cap and the run's own limit (three rounds, 30 minutes), but not yet by the allowance check.

What is not claimed: these rules have been checked by the app's automated tests and an internal attack review, not by an outside audit. A bypass is a security problem; please report it as above.

**The phone relay.** If you run the optional relay on your own Cloudflare account, traffic between your phone and your computer is end-to-end encrypted and the relay cannot read or change it. It does serve the phone's page, so a relay you do not control could serve a changed page. That is why Ensemble has no shared relay. Details: [relay/README.md](../relay/README.md).

## Supported versions

Only the latest release. Ensemble updates itself, so please check that a problem is still there in the newest version.
