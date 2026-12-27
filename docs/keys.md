# Keys and passwords

A program often needs a key: to ask a service for prices, to deploy, to sign a release. An agent that is given one in the chat has it for good, and so do the chat's records and the provider. So keys go into a safe of the app. An agent only ever knows the name.

## How it goes

1. A key is typed in once, in Settings, Keys, or on the card where an agent asks for it. That box is the only way in. It is never shown again.
2. The computer itself locks it: Windows with the account's own protection, a Mac with its keychain, a Linux desktop with its keyring. It lies locked in `keys.json` in the app's data folder.
3. An agent names it: `run` with `keys: ["SHOP_API_KEY"]`, or just `$SHOP_API_KEY` in the command.
4. The first time a chat wants a key for a program or an address, the person is asked. The answer holds for that chat, that key and that program or address (`npm run deploy`, `curl api.shop.example`). It can be taken back in Settings.
5. The app starts the program itself and puts the key into its environment, nowhere else: not on a command line, not in a file.
6. What the program says is blanked in the pipe, before it reaches the disk, the chat or a provider: `[SHOP_API_KEY]` stands there. When it is over, every file it wrote in the project, beside it, in the home folder and among the temporary files is looked through, also packed ones and the names of files and folders, and so is what it stored in Git. A commit with a key in it is written anew without it and has another number then. The answer names each place. What the command left running ends with it, and the files are looked at again after 1, 4 and 45 seconds.

An agent's own shell never gets a key. What a provider's program reads there it also writes down, and some of it cannot be changed any more afterwards: Claude's program keeps the output of a command that failed, ChatGPT's keeps all output in its own records on this computer. A command there that wants a key of the safe is not run, and the agent is told to use `run`.

If a key shows up all the same in what one of their own tools gives back (an old log, a file), Claude and ChatGPT get it without the key. Two gaps stay: ChatGPT's own records on this computer still have it, and what Claude gets of a command that failed cannot be changed.

## This is no wall against intent

It is for accidents: a key that is printed, logged, committed, or stands in an error. The app also knows a key that was turned round, written in other letters, in base64, in numbers, cut in pieces or packed, because programs do such things too. But whoever is given a key can send it away or lock it in a way nobody can see through. Allow a key only for programs you would give it to yourself.

## What it cannot do

- While a command runs, a file it writes holds the key until the command is over. Its logs are looked through every 30 seconds.
- What a command sends over the network is gone, also a `git push` in the same command as the commit.
- A command whose text puts a key into a word of a program (`curl -H "X: $KEY"`) shows it, while it runs, to other programs of the same account of this computer, as it would in any shell.
- Files packed as 7z or RAR, files with a password and Git bundles are not opened. The answer names them. A file larger than 1 GB is not looked through, and after 600 MB the rest is counted, not read.
- A login that a program keeps in the home folder (`npm login`, `docker login`) is blanked there as well. Do the login and what needs it in one command.
- On Linux the system does not say which files changed. The project and the home folder are walked instead, for four seconds each at most.
- A password of plain words is blanked only where it stands whole, or word by word with the same thing between the words. Cut in two it is not found.
- The public half of a private key is no secret. It is blanked only where it stands beside the secret half.
- A command with a key ends with the app. Other commands go on.
- A file that had the key before the command is the person's own. It stays as it is, and the answer says so. Outside the project the app cannot know what was there before: an older settings file, text or table there is taken for the person's own.
- The clipboard, the password store of the system and the registry of Windows are not looked through.
- A key that stands in the name of a file stays in the older commits of Git that knew the file by that name.
- For Gemini and Grok there is no second look at what their own tools give back. The chat shows it without the key, but they have read it.

## When the lock does not open

The lock belongs to this account of this computer. With another account, on a new computer, or without the keyring, the names are still there and each key has to be typed in again. Nothing else of the app depends on it. A Linux without a keyring keeps no keys at all, and Settings says so.

## Keys that lie open

Settings can look through the folders of the chats for keys in files. It shows the name, the file and the line, never the key. One click puts it into the safe, and out of the file if wanted: the name stays there with nothing behind it. If the safe has another key under this name, the name of the project's folder goes before it, so no key takes the place of another. If Git already keeps the file, the key is in its history too: then only a new key from the service helps.

## In the code

`src/main/keys`: `door.ts` is all that is read at the start. `index.ts` is the safe and who may use what, `blank.ts` finds a key in a text, `runner.ts` runs a command, `traces.ts` and `git.ts` look through what it left, `open.ts` finds keys that lie open. The checks are `scripts/checks/keys10.ts`. The proof goes through the whole app: `scripts/keys10/proof.ts`.
