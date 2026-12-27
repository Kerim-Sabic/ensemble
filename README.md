# Ensemble

Ensemble is a free desktop app that takes something you want finished and lets AI work on it where you can see it: the page, letter, plan or fix takes shape beside the chat. What fails is repaired before it is called done. It uses accounts you already have with Claude, ChatGPT, Gemini or Grok, one alone or several as a team, and the work counts toward your plan there.

<img width="100%" src="docs/screenshots/grows.png" alt="Ensemble with the demo team: on the left the request and the lead's messages, on the right a pricing page under the heading Your pricing page is taking shape" />

<sub>The demo team, with a made-up shop.</sub>

[**Download for Windows**](https://github.com/Kerim-Sabic/ensemble/releases/latest) · [Guide](docs/GUIDE.md) · [What's new in 10](CHANGELOG.md)

## Install

1. [Download the installer](https://github.com/Kerim-Sabic/ensemble/releases/latest) for 64-bit Windows 10 or 11. It has no verified Windows publisher yet, so [check your download](docs/GUIDE.md#check-a-download) first.
2. Open it and answer one question: **What do you want finished today?** If Claude's or ChatGPT's own program is already signed in on this computer, it is used. Otherwise you sign in on that company's own page. With Claude you need Claude Pro or higher.
3. No account yet? The first screen can show you an example, and **Try the demo team** runs scripted agents at no cost.

There is a [macOS build](docs/GUIDE.md#on-a-mac-new-lightly-tested) too, for Apple silicon and Intel. It is newer, less tested and updates by hand.

## What stays on your computer

- Your chats, notes and settings, and the copies that let you go back. There is no Ensemble sign-up and no Ensemble server.
- The AI does not run on your computer. The company behind each account receives what its agent needs for the work: your messages, files and results. Its terms apply. [Where your data goes](docs/GUIDE.md#where-your-data-goes)
- A mail or a message the team wants to send through a connected service waits until you press.
- Work counts toward the plan of the account that does it. [What it costs](docs/GUIDE.md#what-it-costs)

Grok is new and has not been tried with a real account. [Honest limits](docs/GUIDE.md#honest-limits)

---

[Build from source](docs/GUIDE.md#build-from-source) · [Contribute](CONTRIBUTING.md) · [Security](docs/SECURITY.md) · [MIT license](LICENSE) · [Brain mesh credits and licenses](src/renderer/src/components/cortex/graph/assets/brain/CREDITS.md)
