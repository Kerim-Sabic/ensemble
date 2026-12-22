# Operator engine: how this copy differs from upstream

`vendor/operator` is Nod (n8n GmbH, Apache-2.0) vendored into Ensemble as a squashed git
subtree and rebranded as **Operator**. This file is the maintainers' map. Legal attribution
is in NOTICE and LICENSE, which stay as they are.

## Origin and pin

- Upstream: https://github.com/n8n-io/nod
- Pinned commit: `00e4727898e41bd68c40df047c93223558526bb5` (`nod-v0.10.9` plus one commit), 2026-12-06.
- Brought in with `git subtree add --prefix=vendor/operator <upstream> <commit> --squash`.

## Pulling a newer upstream (deliberate, never automatic)

```sh
git subtree pull --prefix=vendor/operator https://github.com/n8n-io/nod <tag-or-commit> --squash
pnpm install --dir vendor/operator --no-frozen-lockfile
node scripts/operator/check-strings.mjs      # no n8n / Nod / PostHog / Composio-proxy string
pnpm typecheck && pnpm operator-check && pnpm auto-test
```

Expect modify/delete conflicts for files this copy removed (see below): resolve them by
deleting the file again. Expect real conflicts in `src/server/composition.ts`, `src/server/index.ts`
and `src/shared/integrations.ts`, which are the files we changed in logic. A new upstream
telemetry or hosted-service call shows up in `check-strings.mjs` or in the live check's
"no connection to anything but this computer".

## What was removed (in code, not just switched off)

| Removed | Why |
|---|---|
| `src/web`, `public`, `index.html`, `vite.config.ts` | Ensemble draws its own screens; the engine serves its API only |
| `desktop/main`, `ui`, `preload`, `flatpak`, `rpm`, installers, release and signing scripts | Ensemble's main process replaces the desktop shell and its update check |
| `src/providers/posthog`, `src/ports` use of it | Product analytics. `src/server/analytics.ts` stays as an inert consent store with no provider |
| `src/providers/n8n` (traces, feedback, onboarding email), `src/server/feedback-delivery.ts` | n8n-hosted delivery |
| `src/providers/otlp` | OTLP exporter (env-configured telemetry) |
| `src/providers/composio`, `defaultConnectionService` | n8n's hosted Composio proxy. Replaced by `src/providers/none/integrations.ts`; app connections come from Ensemble's MCP connectors (phase 5) |
| `src/providers/local-speech` (phonemizer, worker), `@spelling-creator/spellophone`, `@pedrobef/vozz` | GPL-3.0 speech. Replaced by `src/providers/none/speech.ts`; cloud voices still work. The audio decoder was kept as `src/providers/audio/decode.ts` |
| `src/providers/chat-sdk`, Telegram and WhatsApp channels, `@whiskeysockets/baileys`, `chat`, `@chat-adapter/*` | Ensemble's phone page replaces them |
| `src/apps/n8n`, docs search tool, `docs/`, `evals/`, `.github/`, `deployment/`, `tests/`, `scripts/`, `.claude/`, `.agents/` | n8n product content, upstream CI and dev tooling. Ensemble's checks live in `scripts/checks/operator.ts` |
| `bun`, `lefthook`, UI and test devDependencies | Not needed to run the engine |

## What was changed

- **Names.** Every user-visible "Nod" became "Operator" (system prompt, skills, errors, notices); every
  n8n name, link, e-mail address and host is gone from `src/`. The app-plugin folder `io.n8n.nod`
  is `operator`; schema ids are `urn:ensemble-operator:schemas:apps:v1:*`; the dummy host is `operator.invalid`.
- **Kept on purpose (internal wire names, so upstream merges stay cheap).** Environment variables `NOD_*`,
  the header `x-nod-desktop-token`, message types `nod-ready`/`nod-starting`/`nod-runtime`, the tool name
  `nod`, `.nod/` paths, database and container names. None is shown to a user.
- **`ensemble-entry.mjs`** (new) replaces `desktop/main/engine.mjs`: registers tsx, makes `process.parentPort`
  work for a plain child process (Ensemble's checks), and stops gracefully on `{type:'ensemble-stop'}`.
- **`src/server/index.ts`**: no Vite or static web serving.
- **`src/server/composition.ts`**: no analytics, trace, feedback, onboarding-email, OTLP, channel or Composio
  adapter is created.
- **`desktop/runtime/*`** is kept (not run in phase 1): `database.mjs` runs the bundled PostgreSQL; the rest
  (`windows.mjs`, `guest-config.mjs`, `assets.mjs`) is the WSL 2 computer for phase 4. `windowsPublisher` in
  `windows.mjs` no longer names n8n; phase 4 sets Ensemble's signing identity.
- **`package.json`, `pnpm-workspace.yaml`, `tsconfig.json`**: dependency and script lists cut to what the engine needs.
- **Security overrides (2026-12-07).** `pnpm audit --prod --audit-level high` on this folder reported 28
  advisories at the pin. `pnpm-workspace.yaml` now overrides `cross-spawn` (7.1.2), `minimatch` (11.0.10) and
  `ws` (8.23.1), and `package.json` takes `tar` 8.1.4 (used only by `desktop/scripts/runtime-pack.mjs`, which
  Ensemble does not run). The audit is clean; the lockfile changed with it, so the Operator's computer
  rebuilds its images once. Drop an override when upstream's own lockfile carries the fixed version.
- **2026-12-20.** The production lock now resolves both HTML readers to `css-what` 8.1.0
  and updates `semver` to 7.8.6. After a frozen production install, run
  `node --test scripts/operator/selector-deps.test.mjs` from the repository root.
  Release builds check the engine lock separately from the desktop app.

Files that cannot carry a comment and were changed: `package.json`, `tsconfig.json`, `pnpm-workspace.yaml`,
`src/apps/*/plugin.json` and `app.json`/`contract.json`, `src/runtime/skills/**/*.md`,
`desktop/licenses/postgresql.md`, `NOTICE`.

## Kept from upstream and still reachable

- `src/providers/decisions.ts` can call `https://api.typesafe.ai` and OpenRouter for the safety check, only
  when the owner supplies a key (`TYPESAFE_API_KEY`) or connects OpenRouter. It is a model provider, not telemetry.
- Model providers the owner connects (OpenAI, Anthropic, ... and the pi model catalog at `radius.pi.dev`,
  read when a model list is refreshed) are real outbound calls the owner asked for. Phase 1 connects none.

## How Ensemble runs it

`src/main/operator/` starts it in an Electron utility process, with the bundled PostgreSQL
(`scripts/operator/fetch-postgres.mjs`), a random port and a random launch token. See the "Operator API"
board note and `src/shared/operator-api.ts`.

## The Operator's computer (phase 4)

Upstream ships a ready-made WSL guest (`guest.tar.gz`, built with Docker on their build machine and
downloaded from their release server). Ensemble hosts no such file and must not need Docker Desktop, so
`src/main/operator/sandbox.ts` **builds the guest on the person's PC**, from pinned parts:

1. Downloads, each checked against a size and SHA-256 in `sandbox-guest.ts` (`GUEST_DOWNLOADS`): the
   official Ubuntu 24.04 base rootfs, Docker's static binaries, the buildx plugin. About 0.2 GB.
2. `wsl --import ensemble-operator-<12 hex> <root>\disk <rootfs> --version 2`. The 12 hex are a hash of the
   install folder (`D:\Ensemble\operator-computer` when there is a D:, else the Operator's data folder), so
   one folder is one guest and a second profile shares it.
3. Provisioning inside the guest (`GUEST_PROVISION`): apt packages, Docker, its settings
   (`"bridge":"none"`), the guest program, and a `wsl.conf` that mounts no Windows drive and starts no
   Windows program. Adapted from upstream's `desktop/runtime/Dockerfile.windows` and `windows-guest.py`.
4. The two images are built **inside the guest** from this folder's `Dockerfile.workspace` and
   `Dockerfile.browser`; the build context (`IMAGE_CONTEXT`) goes in as a tar on standard input, so the
   guest never reads a Windows folder. Each image is tagged with a hash of its context and rebuilt only
   when that changes. This is why the Dockerfiles, `patches/`, `pnpm-lock.yaml` and `pnpm-workspace.yaml`
   ship in the installer (`electron-builder.yml`).
5. Networks, the firewall (`GUEST_FIREWALL`, upstream's `protectNetworks` without the database network),
   volumes and the two containers, with upstream's own run settings (`containerArgs`).

The engine reaches the guest through `resources/operator-bin/docker.exe`, built from
`native/operator-docker.cs` with the C# compiler Windows ships (upstream's is Go: `wsl-docker_windows.go`).
It passes a `docker ...` call to `wsl.exe --distribution <guest> --exec /usr/local/bin/operator-docker` and
refuses any guest whose name is not `ensemble-operator-<12 hex>`. The engine gets that folder as its PATH
in the `nod-runtime` message, and the container names (`nod-workspace-<id>`, `nod-browser-<id>`) as
`WORKSPACE_CONTAINER` / `BROWSER_CONTAINER` at launch.

Rules the code keeps: every `wsl.exe` call names that one guest; `wsl --shutdown` is never used; Docker
Desktop and other WSL systems are never read or changed (`scripts/checks/operator-computer.ts`).

**`Dockerfile.browser` was changed:** `corepack prepare pnpm@10.34.5 --activate` before `pnpm install`.
Upstream pinned that version through `packageManager` in `package.json`, which this copy's cut-down
`package.json` no longer has; without a pin corepack fetches the newest pnpm, which refuses the install
(`ERR_PNPM_IGNORED_BUILDS`). Keep the pin in step with upstream's `packageManager` when pulling.

From a terminal: `pnpm operator:computer status | setup | engine | tools | stop | remove`
(`scripts/operator-check-computer.ts`).

Safety rules added after an independent review (2026-12-07), each with a check in
`scripts/checks/operator-computer.ts`: "the guest is not there" is never guessed (a `wsl --list` that fails
stops the setup instead); a guest is begun anew only when nothing is there or this code's own unfinished
import is; a guest with lost notes is taken back, never overwritten; the install folder must be named
`operator-computer` (or `computer`) and only files named by the code are deleted in it; one copy of
Ensemble uses the guest at a time (`in-use.json` with a process id); the firewall rules go in before the
guest's Docker starts; and the guest is checked to see no Windows drive before it is used.

The guest's disk is not sparse (WSL calls sparse disks unsafe, and will not switch one while another Linux system
is running). When a recipe changes and an image is rebuilt, the space the old image took stays in the disk file:
on this PC the disk went from 7.3 GB to 10.3 GB after one rebuild of both images. Remove and set up again gives it back.
